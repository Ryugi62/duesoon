// Server use cases. Pure apart from injected deps: { pi, store, contests, now, outside }.
import * as D from './domain.js';
import * as R from './rounds.js';
import { checkReviewer, openRound } from './round-handlers.js';
import { HttpError, me, maybeMe } from './auth.js';

const PRICES = { listing: D.PRICE_LISTING, reminders: D.PRICE_REMINDERS, contest: R.PRICE_ROUND };

function cleanState(input, prev) {
  const saved = {};
  for (const [id, snap] of Object.entries(input?.saved || {}).slice(0, 500)) {
    if (typeof id !== 'string' || id.length > 80 || !snap) continue;
    const s = D.snapOf({ ...snap, id });
    if (typeof s.name !== 'string' || s.name.length > 200 || !/^https?:\/\//.test(s.url || '')) continue;
    saved[id] = s;
  }
  const reminders = {};
  for (const [id, days] of Object.entries(input?.reminders || {})) if (saved[id] && [1, 3].includes(days)) reminders[id] = days;
  return { saved, reminders, unlimited: !!prev.unlimited, updated: 0 };
}

export async function getState(deps, token) {
  const u = await me(deps, token);
  const state = (await deps.store.get(`state/${u.uid}.json`)) || { saved: {}, reminders: {}, unlimited: false };
  return { user: { uid: u.uid, username: u.username }, state };
}

export async function putState(deps, token, body) {
  const u = await me(deps, token);
  const prev = (await deps.store.get(`state/${u.uid}.json`)) || {};
  const next = cleanState(body?.state, prev);
  // "Today" depends on where the viewer is. Refuse only adding past the free ones, never a plain save.
  const tz = Number.isFinite(body?.tz) && Math.abs(body.tz) <= 840 ? body.tz : 0;
  const on = D.remindersOn(next, deps.now(), tz);
  if (!next.unlimited && on > D.FREE_REMINDERS && on > D.remindersOn(prev, deps.now(), tz)) throw new HttpError(402, 'reminders_need_unlock');
  next.updated = deps.now();
  await deps.store.put(`state/${u.uid}.json`, next);
  return { state: next, seq: body?.seq ?? null };
}

export async function listListings(deps) {
  const all = await deps.store.list('listings/');
  return { listings: all.filter((l) => l && !D.isClosed(l, deps.now())) };
}

async function findContest(deps, id) {
  const c = deps.contests.find((x) => x.id === id);
  if (c) return c;
  if (/^h-[\w-]{1,80}$/.test(id)) return deps.store.get(`listings/${id}.json`);
  return null;
}

export async function getReviews(deps, cid, token) {
  const uid = await maybeMe(deps, token);
  const all = (await deps.store.list(`reviews/${cid}/`)).filter(Boolean).sort((a, b) => b.at - a.at);
  // mineKnown: false = signed in, but we could not tell who this is. That is not the same as "no review of yours".
  return { mineKnown: !token || !!uid, reviews: all.map(({ uid: u, username, ...r }) => ({ ...r, mine: !!uid && u === uid })) };
}

// Every contest's review numbers in one answer, plus host listings that already closed (the open list leaves them out).
export async function getPast(deps, token) {
  const uid = await maybeMe(deps, token);
  const [entries, listings] = await Promise.all([deps.store.entries('reviews/'), deps.store.list('listings/')]);
  const by = {};
  for (const [key, r] of entries) if (r) (by[key.split('/')[1]] ||= []).push(r);
  const summaries = {};
  for (const [id, list] of Object.entries(by)) {
    const mine = uid && list.find((r) => r.uid === uid);
    summaries[id] = { ...D.reviewSummary(list), last: Math.max(...list.map((r) => r.at || 0)), ...(mine ? { mine: mine.stars } : {}) };
  }
  return { summaries, listings: listings.filter((l) => l && D.isClosed(l, deps.now())) };
}

export async function postReview(deps, token, body) {
  const u = await me(deps, token);
  const id = body?.contestId;
  let here = null; // a contest held here: replies are never asked, the prize only of its winner
  if (R.isRoundId(id)) here = await checkReviewer(deps, u, id);
  else {
    const c = await findContest(deps, id);
    if (!c) throw new HttpError(404, 'no_contest');
    if (!D.canReview(c, deps.now())) throw new HttpError(409, 'still_open');
  }
  const r = { stars: body.stars, paid: here && !here.asksPrize ? 'na' : body.paid, replied: here ? 'na' : body.replied, text: (body.text || '').trim() };
  const v = D.validateReview(r);
  if (!v.ok) throw new HttpError(400, 'invalid', JSON.stringify(v.errors));
  const key = `reviews/${id}/${u.uid}.json`; // one file per account = one review each
  const prev = await deps.store.get(key);
  // Replace an earlier review only when the writer was told about it. The same review again is a retry after a lost answer.
  if (prev && body.replace !== true && Object.keys(r).some((k) => r[k] !== prev[k])) throw new HttpError(409, 'already_reviewed');
  await deps.store.put(key, { ...r, uid: u.uid, at: deps.now() });
  return { ok: true };
}

// now = null: already paid, so a deadline that passed meanwhile must not block it.
function checkMetadata(meta, now) {
  if (!meta || !Object.hasOwn(PRICES, meta.type)) throw new HttpError(400, 'bad_metadata');
  if (meta.type === 'contest') {
    const v = R.validateRound(meta.draft, now);
    if (!v.ok) throw new HttpError(400, 'bad_contest', JSON.stringify(v.errors));
  }
  if (meta.type === 'listing') {
    const v = D.validatePost(meta.draft || {}, now ?? 0);
    if (!v.ok) throw new HttpError(400, 'bad_listing', JSON.stringify(v.errors));
  }
}

export async function approvePayment(deps, token, paymentId) {
  const u = await me(deps, token);
  const p = await deps.pi.getPayment(paymentId);
  if (p.user_uid !== u.uid) throw new HttpError(403, 'not_your_payment');
  checkMetadata(p.metadata, deps.now());
  if (Number(p.amount) !== PRICES[p.metadata.type]) throw new HttpError(400, 'wrong_amount');
  if (p.metadata.type !== 'contest' && !deps.outside) throw new HttpError(410, 'switched_off'); // no screen gives anything back for it
  if (p.status?.cancelled || p.status?.user_cancelled) throw new HttpError(409, 'cancelled');
  if (p.metadata.type === 'reminders' && (await deps.store.get(`state/${u.uid}.json`))?.unlimited) throw new HttpError(409, 'already_unlocked'); // unlocked on another device
  if (!p.status?.developer_approved) await deps.pi.approve(paymentId);
  return { ok: true };
}

export async function completePayment(deps, token, paymentId, txid) {
  const u = await me(deps, token);
  const p = await deps.pi.getPayment(paymentId);
  if (p.user_uid !== u.uid) throw new HttpError(403, 'not_your_payment');
  const tx = txid || p.transaction?.txid;
  if (!tx) throw new HttpError(409, 'no_transaction');
  checkMetadata(p.metadata, null);
  if (Number(p.amount) !== PRICES[p.metadata.type]) throw new HttpError(400, 'wrong_amount');
  if (!p.status?.developer_completed) await deps.pi.complete(paymentId, tx);
  try {
    if (p.metadata.type === 'contest') return { ok: true, type: 'contest', round: await openRound(deps, u, paymentId, p.metadata.draft, tx), txid: tx };
    if (p.metadata.type === 'listing') {
      const id = `h-${paymentId}`.slice(0, 82);
      const listing = { ...D.listingFromDraft(p.metadata.draft, id), txid: tx, at: deps.now() };
      await deps.store.put(`listings/${id}.json`, listing);
      return { ok: true, type: 'listing', listing, txid: tx };
    }
    const key = `state/${u.uid}.json`;
    const s = (await deps.store.get(key)) || { saved: {}, reminders: {} };
    await deps.store.put(key, { ...s, unlimited: true, updated: deps.now() });
    return { ok: true, type: 'reminders', txid: tx };
  } catch {
    // Paid and completed on chain, but we could not save the effect. Client shows "within 10 minutes".
    return { ok: true, queued: true, type: p.metadata.type, txid: tx };
  }
}
