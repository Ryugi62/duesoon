// Use cases for rounds. One file per person and act, so nobody's write can touch another's:
// rounds/<id>/round.json, entry/<uid>, pick, wallet, sent, notyet, received, report/<target>/<uid>, appeal/<target>, override/<target>
import * as R from './rounds.js';
import { HttpError, me, maybeMe } from './auth.js';

const key = (id, ...rest) => `rounds/${id}/${rest.join('/')}.json`;

// All files under a prefix -> facts per round.
async function load(deps, prefix = 'rounds/') {
  const by = {};
  for (const [path, v] of await deps.store.entries(prefix)) {
    if (!v) continue;
    const [, id, kind, a, b] = path.replace(/\.json$/, '').split('/');
    const f = (by[id] ||= { entries: {}, reports: {}, appeal: {}, override: {} });
    if (kind === 'entry') f.entries[a] = v;
    else if (kind === 'report') (f.reports[a] ||= {})[b] = v;
    else if (kind === 'override' || kind === 'appeal') f[kind][a] = v;
    else f[kind] = v;
  }
  return Object.values(by).filter((f) => f.round);
}
async function one(deps, id) {
  const f = R.isRoundId(id) ? (await load(deps, `rounds/${id}/`))[0] : null;
  if (!f) throw new HttpError(404, 'no_contest');
  return f;
}
const refuseHidden = (f) => { if (R.isHidden(f, R.WHOLE)) throw new HttpError(410, 'hidden'); };
const entryById = (f, id) => Object.values(f.entries).find((e) => e.id === id);
async function answer(deps, id, uid) { return { ok: true, round: R.viewOf(await one(deps, id), uid, deps.now(), true) }; }

// ---------- reading ----------
export async function listRounds(deps, token) {
  const [uid, all] = await Promise.all([maybeMe(deps, token), load(deps)]);
  return { mineKnown: !token || !!uid, rounds: R.openRounds(all, uid, deps.now()).map((f) => R.viewOf(f, uid, deps.now())), mine: uid ? mineOf(deps, all, uid) : null };
}
export async function listResults(deps, token, from) {
  const [uid, all] = await Promise.all([maybeMe(deps, token), load(deps)]);
  const { list, counts } = R.resultRounds(all, uid, deps.now());
  const start = Math.max(0, Math.floor(Number(from)) || 0), end = start + R.RESULTS_PAGE;
  return { items: list.slice(start, end).map((f) => R.viewOf(f, uid, deps.now())), counts, next: end < list.length ? end : null };
}
export async function getRound(deps, token, id) {
  const [uid, f] = await Promise.all([maybeMe(deps, token), one(deps, id)]);
  if (!R.roleOf(f, uid)) refuseHidden(f);
  const round = R.viewOf(f, uid, deps.now(), true);
  // One file read, not a list. If it fails the contest still opens, without saying either way.
  if (uid && f.entries[uid] && R.isOver(f, deps.now())) {
    try { round.reviewed = !!(await deps.store.get(`reviews/${id}/${uid}.json`)); } catch { /* unknown */ }
  }
  return { mineKnown: !token || !!uid, round };
}
function mineOf(deps, all, uid) {
  const items = all.filter((f) => R.roleOf(f, uid)).map((f) => R.viewOf(f, uid, deps.now())).sort((a, b) => b.closes - a.closes);
  return { todo: items.filter((x) => x.todo).length, items };
}
export async function listMine(deps, token) {
  const u = await me(deps, token);
  return mineOf(deps, await load(deps), u.uid);
}

// ---------- opening: only from a completed payment ----------
export async function openRound(deps, u, paymentId, draft, txid) {
  const id = `r-${paymentId}`.slice(0, 82);
  const round = R.roundFromDraft(draft, { id, uid: u.uid, username: u.username, txid, now: deps.now() });
  await deps.store.create(key(id, 'round'), round); // told twice: the first one stays as it is
  return R.viewOf(await one(deps, id), u.uid, deps.now(), true);
}

// ---------- entering ----------
export async function submitEntry(deps, token, body) {
  const u = await me(deps, token);
  const f = await one(deps, body?.roundId);
  refuseHidden(f);
  if (f.round.uid === u.uid) throw new HttpError(403, 'you_are_host');
  if (!R.validLine(body.text)) throw new HttpError(400, 'invalid');
  const text = R.cleanLine(body.text), prev = f.entries[u.uid];
  if (prev?.text !== text) { // the same line again is a retry after a lost answer
    if (R.isOver(f, deps.now())) throw new HttpError(409, 'closed');
    if (prev && body.replace !== true) throw new HttpError(409, 'already_entered');
    await deps.store.put(key(f.round.id, 'entry', u.uid), { id: prev?.id || crypto.randomUUID(), uid: u.uid, username: u.username || '', text, at: prev?.at ?? deps.now(), edited: deps.now() });
  }
  const { round } = await answer(deps, f.round.id, u.uid);
  return { ok: true, round, mine: round.mine };
}

// ---------- picking and the prize ----------
export async function pickWinner(deps, token, body) {
  const u = await me(deps, token);
  const f = await one(deps, body?.roundId);
  if (f.round.uid !== u.uid) throw new HttpError(403, 'not_host');
  refuseHidden(f);
  if (!R.isOver(f, deps.now())) throw new HttpError(409, 'still_open');
  const e = entryById(f, body.entryId);
  if (!e) throw new HttpError(404, 'no_entry');
  if (R.isHidden(f, e.id)) throw new HttpError(409, 'hidden');
  const where = key(f.round.id, 'pick');
  const first = await deps.store.create(where, { entryId: e.id, uid: e.uid, username: e.username, text: e.text, at: deps.now() });
  if (!first && (await deps.store.get(where)).entryId !== e.id) throw new HttpError(409, 'already_picked');
  return answer(deps, f.round.id, u.uid);
}
async function asWinner(deps, token, body) {
  const u = await me(deps, token);
  const f = await one(deps, body?.roundId);
  if (f.pick?.uid !== u.uid) throw new HttpError(403, 'not_winner');
  if (!f.round.prize) throw new HttpError(409, 'no_prize');
  return { u, f, id: f.round.id };
}
export async function shareWallet(deps, token, body) {
  const { u, f, id } = await asWinner(deps, token, body);
  if (!R.validAddress(body.address)) throw new HttpError(400, 'invalid');
  if (f.wallet?.address !== body.address) {
    if (f.received) throw new HttpError(409, 'already_received');
    if (f.sent) throw new HttpError(409, 'already_sent');
    await deps.store.put(key(id, 'wallet'), { address: body.address, at: deps.now() });
  }
  return answer(deps, id, u.uid);
}
export async function markSent(deps, token, body) {
  const u = await me(deps, token);
  const f = await one(deps, body?.roundId);
  if (f.round.uid !== u.uid) throw new HttpError(403, 'not_host');
  if (!f.pick) throw new HttpError(409, 'not_picked');
  if (!f.round.prize) throw new HttpError(409, 'no_prize');
  if (!f.wallet) throw new HttpError(409, 'no_address');
  await deps.store.create(key(f.round.id, 'sent'), { at: deps.now() });
  return answer(deps, f.round.id, u.uid);
}
// yes lives in its own file and is never overwritten, so a late "not yet" cannot undo it.
export async function answerReceived(deps, token, body) {
  const { u, f, id } = await asWinner(deps, token, body);
  if (body.answer === 'yes') await deps.store.create(key(id, 'received'), { at: deps.now() });
  else if (body.answer !== 'no') throw new HttpError(400, 'invalid');
  else if (f.received) throw new HttpError(409, 'already_received');
  else if (!f.sent) throw new HttpError(409, 'not_sent');
  else await deps.store.put(key(id, 'notyet'), { at: deps.now() });
  return answer(deps, id, u.uid);
}

// ---------- reviews: only people who entered ----------
export async function checkReviewer(deps, u, id) {
  const f = await one(deps, id);
  refuseHidden(f);
  if (!f.entries[u.uid]) throw new HttpError(403, 'entrants_only');
  if (!R.isOver(f, deps.now())) throw new HttpError(409, 'still_open');
  return { asksPrize: R.asksPrize(R.roleOf(f, u.uid), f.round.prize) };
}

// ---------- reports ----------
export async function report(deps, token, body) {
  const u = await me(deps, token);
  const f = await one(deps, body?.roundId);
  let target = R.WHOLE, owner = f.round.uid;
  if (body.entryId != null) {
    const e = R.isOver(f, deps.now()) && entryById(f, body.entryId); // sealed lines are not there yet for anyone else
    if (!e) throw new HttpError(404, 'no_entry');
    target = e.id; owner = e.uid;
  }
  if (owner === u.uid) throw new HttpError(403, 'own');
  if (!R.REPORT_REASONS.includes(body.why)) throw new HttpError(400, 'invalid');
  await deps.store.put(key(f.round.id, 'report', target, u.uid), { why: body.why, at: deps.now() });
  return { ok: true };
}
// The person whose line or contest is hidden asks us to look again.
export async function appeal(deps, token, body) {
  const u = await me(deps, token);
  const f = await one(deps, body?.roundId);
  const e = body.entryId == null ? null : entryById(f, body.entryId);
  if (body.entryId != null && !e) throw new HttpError(404, 'no_entry');
  if ((e || f.round).uid !== u.uid) throw new HttpError(403, 'not_yours');
  const target = e ? e.id : R.WHOLE;
  if (!R.isHidden(f, target)) throw new HttpError(409, 'not_hidden');
  await deps.store.create(key(f.round.id, 'appeal', target), { at: deps.now() });
  return answer(deps, f.round.id, u.uid);
}
// What we still have to look at (scripts/flagged.mjs). Not reachable from outside.
export async function flagged(deps) {
  return (await load(deps)).flatMap((f) => R.toLookAt(f).map((t) => ({
    roundId: f.round.id, target: t, text: t === R.WHOLE ? f.round.prompt : entryById(f, t)?.text, why: R.whyHidden(f, t),
    reports: Object.keys(f.reports[t] || {}).length, asked: !!f.appeal[t], hidden: R.isHidden(f, t),
  })));
}
// Us, after looking at a report: hide or bring back. deps.admins comes from the server's settings; empty = nobody.
export async function moderate(deps, token, body) {
  const u = await me(deps, token);
  if (!deps.admins?.includes(u.uid)) throw new HttpError(403, 'not_allowed');
  const f = await one(deps, body?.roundId);
  if (body.entryId != null && !entryById(f, body.entryId)) throw new HttpError(404, 'no_entry');
  if (typeof body.hidden !== 'boolean') throw new HttpError(400, 'invalid');
  await deps.store.put(key(f.round.id, 'override', body.entryId ?? R.WHOLE), { hidden: body.hidden, at: deps.now() });
  return { ok: true };
}
