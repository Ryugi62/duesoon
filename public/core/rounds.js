// Rounds: contests opened, entered, picked and finished inside the app. Pure rules. No DOM, no network, no imports.
// A round's facts: { round, entries: {uid: entry}, pick, wallet, sent, notyet, received, reports: {target: {uid: report}}, appeal: {target: ask}, override: {target: {hidden}} }
export const PRICE_ROUND = 1;
export const PROMPT_MAX = 80;
export const DETAILS_MAX = 300;
export const ENTRY_MAX = 140;
export const PRIZE_MAX = 100000;
export const COLORS = ['#FF7352', '#84C5FF', '#C4EF4C', '#FFABC9', '#45DBA0', '#ECE9E2'];
export const REPORT_REASONS = ['hate', 'sexual', 'private', 'spam', 'other'];
export const REPORTS_TO_HIDE = 3;
export const RESULTS_PAGE = 20;
export const WHOLE = 'round'; // report target: the contest itself. Any other target is an entry id.
const MINUTE = 60000, HOUR = 60 * MINUTE;
export const MIN_OPEN = HOUR;
export const MAX_OPEN = 30 * 24 * HOUR;
const SLACK = 5 * MINUTE; // between choosing the time and the wallet asking us

export const isRoundId = (id) => typeof id === 'string' && /^r-[\w-]{1,80}$/.test(id);
export const cleanLine = (s) => (typeof s === 'string' ? s.replace(/[\s\p{Cc}]+/gu, ' ').trim() : '');
const fits = (s, max) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(s) && s.length <= max;
export const validLine = (s) => fits(cleanLine(s), ENTRY_MAX);
// The public part of a wallet address. A secret seed starts with S and never gets through.
export const validAddress = (a) => typeof a === 'string' && /^G[A-Z2-7]{55}$/.test(a);

// now = null: already paid, so only the shape counts, not how much time is left.
export function validateRound(d, now) {
  const errors = {};
  if (!fits(cleanLine(d?.prompt), PROMPT_MAX)) errors.prompt = 'Write a prompt first';
  if (d?.details != null && (typeof d.details !== 'string' || cleanLine(d.details).length > DETAILS_MAX)) errors.details = `Up to ${DETAILS_MAX} characters`;
  if (!(Number.isInteger(d?.prize) && d.prize >= 0 && d.prize <= PRIZE_MAX)) errors.prize = 'Use a whole number of Pi';
  if (!COLORS.includes(d?.color)) errors.color = 'Pick a color';
  const left = d?.closes - now;
  if (!Number.isInteger(d?.closes) || (now !== null && !(left >= MIN_OPEN - SLACK && left <= MAX_OPEN + SLACK))) errors.closes = 'Pick a time from 1 hour to 30 days ahead';
  return { ok: !Object.keys(errors).length, errors };
}
// A payment saved late still gives people an hour to write.
export function roundFromDraft(d, { id, uid, username, txid, now }) {
  return { id, uid, host: username || '', prompt: cleanLine(d.prompt), details: cleanLine(d.details), prize: d.prize, color: d.color, closes: Math.max(d.closes, now + MIN_OPEN), at: now, txid };
}

export const isOver = (f, now) => now >= f.round.closes;
// Hidden after three different accounts. A picked line, and a contest with a pick, never vanish by reports: we look at those.
export function isHidden(f, target) {
  if (f.override[target]) return f.override[target].hidden;
  if (f.pick && (target === WHOLE || target === f.pick.entryId)) return false;
  return Object.keys(f.reports[target] || {}).length >= REPORTS_TO_HIDE;
}
export const reportedBy = (f, target, uid) => !!uid && !!f.reports[target]?.[uid];
// The reason most people gave. Told only to the person whose thing is hidden, never who said it.
export function whyHidden(f, target) {
  const n = {};
  for (const r of Object.values(f.reports[target] || {})) n[r.why] = (n[r.why] || 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || 'other';
}
// Reported or asked about, and nobody of us has looked since.
export function toLookAt(f) {
  return [...new Set([...Object.keys(f.reports), ...Object.keys(f.appeal)])].filter((t) => {
    const last = Math.max(f.appeal[t]?.at ?? 0, ...Object.values(f.reports[t] || {}).map((r) => r.at));
    return !(f.override[t]?.at >= last);
  });
}
const visible = (f) => Object.values(f.entries).filter((e) => !isHidden(f, e.id));

export function roleOf(f, uid) {
  if (!uid) return null;
  if (f.round.uid === uid) return 'host';
  if (f.pick?.uid === uid) return 'winner';
  return f.entries[uid] ? 'entrant' : null;
}
// Only the winner of a prize can say whether it came.
export const asksPrize = (role, prize) => role === 'winner' && prize > 0;
// Where it stands, as the host and the winner see it.
export function stageOf(f, now) {
  if (isHidden(f, WHOLE)) return 'hidden';
  if (!isOver(f, now)) return 'open';
  if (!f.pick) return visible(f).length ? 'picking' : 'empty';
  if (!f.round.prize) return 'done';
  if (f.received) return 'received';
  if (f.notyet) return 'notyet';
  if (f.sent) return 'sent';
  return f.wallet ? 'sending' : 'address';
}
// Everyone else only hears whether the winner confirmed it.
export const publicStage = (s) => (['address', 'sending', 'sent', 'notyet'].includes(s) ? 'unconfirmed' : s);
// The one thing this person has to do, or null.
export function todoOf(role, stage) {
  if (role === 'winner') return { address: 'address', sent: 'answer' }[stage] || null;
  if (role === 'host') return { picking: 'pick', sending: 'send' }[stage] || null;
  return null;
}

// What one person may see. Lines stay sealed until it closes; the address is for the host and the winner; account ids never leave.
export function viewOf(f, uid, now, full = false) {
  const { round: r, pick } = f;
  const role = roleOf(f, uid), party = role === 'host' || role === 'winner', over = isOver(f, now), stage = stageOf(f, now);
  const v = {
    id: r.id, prompt: r.prompt, details: r.details, prize: r.prize, color: r.color, closes: r.closes, host: r.host,
    count: over ? visible(f).length : Object.keys(f.entries).length,
    stage: party ? stage : publicStage(stage), role, todo: todoOf(role, stage), mine: null,
    picked: null, sentAt: f.sent?.at ?? null, receivedAt: f.received?.at ?? null,
  };
  const mine = uid && f.entries[uid];
  if (mine) v.mine = { id: mine.id, text: mine.text, at: mine.at, hidden: isHidden(f, mine.id) };
  if (v.mine?.hidden) Object.assign(v.mine, { why: whyHidden(f, mine.id), asked: !!f.appeal[mine.id] });
  if (role === 'host' && stage === 'hidden') Object.assign(v, { why: whyHidden(f, WHOLE), asked: !!f.appeal[WHOLE] });
  if (pick) v.picked = { entryId: pick.entryId, at: pick.at, ...(isHidden(f, pick.entryId) ? { hidden: true } : { text: pick.text, username: pick.username }) };
  if (party) { v.wallet = f.wallet?.address ?? null; v.notYetAt = f.notyet?.at ?? null; }
  if (full) {
    v.entries = !over ? [] : Object.values(f.entries).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).map((e) => (
      isHidden(f, e.id) || reportedBy(f, e.id, uid) ? { id: e.id, hidden: true } : { id: e.id, text: e.text, username: e.username, at: e.at, mine: e === mine }));
  }
  return v;
}

// Lists
export const openRounds = (all, uid, now) => all.filter((f) => stageOf(f, now) === 'open' && !reportedBy(f, WHOLE, uid)).sort((a, b) => a.round.closes - b.round.closes || a.round.at - b.round.at);
const GROUPS = ['received', 'unconfirmed', 'picking', 'done'];
export function resultRounds(all, uid, now) {
  const when = (f) => f.received?.at ?? f.pick?.at ?? f.round.closes;
  const rows = all.filter((f) => !reportedBy(f, WHOLE, uid)).map((f) => ({ f, g: GROUPS.indexOf(publicStage(stageOf(f, now))) })).filter((x) => x.g >= 0)
    .sort((a, b) => a.g - b.g || when(b.f) - when(a.f));
  return { list: rows.map((x) => x.f), counts: Object.fromEntries(GROUPS.map((g, i) => [g, rows.filter((x) => x.g === i).length])) };
}
