// Duesoon domain: pure rules. No DOM, no network.
export const FREE_REMINDERS = 3;
export const PRICE_LISTING = 1;
export const PRICE_REMINDERS = 1;
export const BIG_PRIZE_USD = 10000;
export const PI_SECTION_MAX = 2;
export const REVIEW_MAX = 500;
const DAY = 86400000;
const KST = 9 * 60; // minutes

// Deadline instant in ms. due is "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" in GMT+9 (source timezone).
export function deadlineMs(c) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?/.exec(c.due || '');
  if (!m) return NaN;
  const [, y, mo, d, h = '23', mi = '59'] = m;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi) - KST * 60000;
}

// Local calendar day number (days since epoch in the viewer's timezone).
function localDay(ms, tzOffsetMin) {
  return Math.floor((ms - tzOffsetMin * 60000) / DAY);
}

// tzOffsetMin follows Date#getTimezoneOffset sign (KST = -540).
export function daysLeft(c, now, tzOffsetMin = new Date(now).getTimezoneOffset()) {
  const d = deadlineMs(c);
  if (!(d >= now)) return -1;
  return localDay(d, tzOffsetMin) - localDay(now, tzOffsetMin);
}

export const isClosed = (c, now) => !(deadlineMs(c) >= now);
export const isHot = (n) => n >= 0 && n <= 3;

export function leftText(n) {
  if (n < 0) return 'Closed';
  if (n === 0) return 'Closes today';
  return n === 1 ? '1 day left' : `${n} days left`;
}
export function closesInText(n) {
  if (n < 0) return 'Closed';
  if (n === 0) return 'Closes today';
  return n === 1 ? 'Closes in 1 day' : `Closes in ${n} days`;
}
export const pillText = (n) => (n < 0 ? 'Closed' : n === 0 ? 'Today' : `${n}d`);

export function prizeText(c) {
  if (c.prizeText) return c.prizeText;
  if (c.prizeUsd > 0) return '$' + Math.round(c.prizeUsd).toLocaleString('en-US');
  return '';
}
export const kindLabel = (k) => ({ hackathon: 'Hackathon', grant: 'Grant' }[k] || 'Contest');

// Subline parts, in order. narrow = viewport < 360.
export function sublineParts(c, now, narrow, tz) {
  const n = daysLeft(c, now, tz);
  const parts = [{ text: leftText(n), hot: isHot(n) }];
  const p = prizeText(c);
  if (p) parts.push({ text: p });
  if (!narrow) parts.push({ text: c.host ? kindLabel(c.kind) : c.src });
  return parts;
}

export function sectionOf(c, now, tz) {
  const n = daysLeft(c, now, tz);
  if (c.pi) return 'pi';
  if (n <= 7) return 'week';
  if (n <= 30) return 'month';
  return 'later';
}
export const SECTION_TITLES = { pi: 'Built for Pi apps', week: 'Closing this week', month: 'This month', later: 'Later' };

export function matches(c, f) {
  if (f.kind === 'hackathon' && c.kind !== 'hackathon') return false;
  if (f.kind === 'grant' && c.kind !== 'grant') return false;
  if (f.big && !(c.prizeUsd >= BIG_PRIZE_USD)) return false;
  return true;
}

// Open contests sorted by deadline and grouped. Pi section keeps at most 2; overflow goes to its time section.
export function buildSections(list, now, filter = {}, tz) {
  const open = list.filter((c) => !isClosed(c, now) && matches(c, filter))
    .sort(bySoonest);
  const out = { pi: [], week: [], month: [], later: [] };
  for (const c of open) {
    let s = sectionOf(c, now, tz);
    if (s === 'pi' && out.pi.length >= PI_SECTION_MAX) s = sectionOf({ ...c, pi: false }, now, tz);
    out[s].push(c);
  }
  return ['pi', 'week', 'month', 'later'].filter((k) => out[k].length).map((k) => ({ key: k, title: SECTION_TITLES[k], items: out[k] }));
}

export function emptyFilterText(f) {
  const what = f.kind === 'grant' ? 'grants' : f.kind === 'hackathon' ? 'hackathons' : 'contests';
  return `No ${what}${f.big ? ' over $10k' : ''} right now`;
}

// Soonest first; same deadline falls back to name and id so a row put back by Undo returns to its place.
export const bySoonest = (a, b) => deadlineMs(a) - deadlineMs(b) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);
export const byLatest = (a, b) => deadlineMs(b) - deadlineMs(a) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1);

// Past contests: reviewed ones by newest review, then the rest by closing date. summaries = null when unknown.
export function pastSections(list, now, filter = {}, query = '', summaries = {}) {
  const q = query.trim().toLowerCase();
  const past = list.filter((c) => isClosed(c, now) && matches(c, filter) && (!q || `${c.name}\n${c.src || ''}`.toLowerCase().includes(q))).sort(byLatest);
  if (!summaries) return past.length ? [{ key: 'closed', title: 'Closed', items: past }] : [];
  const has = (c) => summaries[c.id]?.count > 0;
  const reviewed = past.filter(has).sort((a, b) => summaries[b.id].last - summaries[a.id].last);
  return [{ key: 'reviewed', title: 'Reviewed', items: reviewed }, { key: 'none', title: 'No reviews yet', items: past.filter((c) => !has(c)) }].filter((s) => s.items.length);
}
export function pastParts(c, sum, narrow) {
  if (!sum?.count) return [closedText(c), narrow ? '' : c.src].filter(Boolean);
  const parts = [`★ ${sum.avg.toFixed(1)}`, `${sum.count} review${sum.count > 1 ? 's' : ''}`];
  if (!narrow && sum.decided) parts.push(`${sum.paid} of ${sum.decided} paid on time`);
  return parts;
}
export function emptyPastText(f) {
  const what = f.kind === 'grant' ? 'grants' : f.kind === 'hackathon' ? 'hackathons' : 'contests';
  return `No past ${what}${f.big ? ' over $10k' : ''} yet`;
}

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
// Date tile in the viewer's local time.
export function tile(c) {
  const d = new Date(deadlineMs(c));
  return { mon: MON[d.getMonth()], day: String(d.getDate()).padStart(2, '0') };
}

export function tzLabel(tzOffsetMin) {
  const h = -tzOffsetMin / 60;
  const s = h >= 0 ? '+' : '-';
  const a = Math.abs(h);
  return `GMT${s}${Number.isInteger(a) ? a : a.toFixed(1)}`;
}

export function deadlineText(c, tzOffsetMin = new Date().getTimezoneOffset()) {
  const ms = deadlineMs(c);
  const d = new Date(ms);
  const mon = MON[d.getMonth()];
  const date = `${mon[0]}${mon.slice(1).toLowerCase()} ${d.getDate()}`;
  if (!c.timeKnown) return { main: date, sub: 'Time not listed. Check the official page.' };
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return { main: `${date}, ${hh}:${mm}`, sub: `your time (${tzLabel(tzOffsetMin)})` };
}

export function closedText(c) {
  const t = deadlineText({ ...c, timeKnown: false });
  return `Closed ${t.main}`;
}

// Reviews
export function reviewSummary(reviews) {
  const n = reviews.length;
  if (!n) return { count: 0 };
  const avg = Math.round((reviews.reduce((s, r) => s + r.stars, 0) / n) * 10) / 10;
  const paid = reviews.filter((r) => r.paid === 'yes').length;
  const decided = reviews.filter((r) => r.paid === 'yes' || r.paid === 'no').length;
  return { count: n, avg, paid, decided };
}
export const starsText = (n) => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));

export function validateReview(r) {
  const errors = {};
  if (!(Number.isInteger(r.stars) && r.stars >= 1 && r.stars <= 5)) errors.stars = 'Choose 1 to 5 stars';
  if (!['yes', 'no', 'na'].includes(r.paid)) errors.paid = 'Pick one';
  if (!['yes', 'no', 'na'].includes(r.replied)) errors.replied = 'Pick one';
  if ((r.text || '').length > REVIEW_MAX) errors.text = `Up to ${REVIEW_MAX} characters`;
  return { ok: !Object.keys(errors).length, errors };
}
// What the review form still waits for, in screen order.
export const REVIEW_FIELDS = [['stars', 'stars'], ['paid', 'prizes'], ['replied', 'replies']];
// replaces: an earlier review by this person exists and posting would replace it. What is missing still comes first.
export const REPLACE_TEXT = 'You reviewed this before. Posting replaces it.';
// prize: what the prize question is called on this form.
export function reviewBarText(f, replaces = false, prize = 'prizes') {
  const { errors } = validateReview(f);
  const left = REVIEW_FIELDS.filter(([k]) => errors[k]).map(([k, word]) => (k === 'paid' ? prize : word));
  if (left.length) return `Still needed: ${left.join(', ')}`;
  return replaces ? REPLACE_TEXT : 'One review per Pi account. You can edit it later.';
}
// Reviews only after the contest closes.
export const canReview = (c, now) => isClosed(c, now);

// One review per user per contest: replace by uid.
export function upsertReview(list, review) {
  return [...list.filter((r) => r.uid !== review.uid), review];
}

// Post form
export function validatePost(d, now) {
  const errors = {};
  if (!d.title || d.title.trim().length < 3) errors.title = 'Add a title';
  else if (d.title.length > 120) errors.title = 'Keep it under 120 characters';
  if (!/^https:\/\/[^\s/]+\.[^\s]+$/.test(d.url || '')) errors.url = 'Add the https:// link to the official page';
  const ms = d.deadline ? Date.parse(d.deadline) : NaN;
  if (!(ms > now)) errors.deadline = d.deadline ? 'Pick a time in the future' : 'Pick the deadline';
  if (!['hackathon', 'grant', 'contest'].includes(d.kind)) errors.kind = 'Pick a kind';
  if ((d.prize || '').length > 40) errors.prize = 'Keep it under 40 characters';
  return { ok: !Object.keys(errors).length, errors };
}

// Draft (deadline as ISO instant) -> listing in Contest shape. due stored in GMT+9 like the rest.
export function listingFromDraft(d, id) {
  const ms = Date.parse(d.deadline);
  const k = new Date(ms + KST * 60000);
  const due = k.toISOString().slice(0, 16);
  let src = '';
  try { src = new URL(d.url).hostname.replace(/^www\./, ''); } catch { /* invalid url filtered by validatePost */ }
  return { id, name: d.title.trim(), kind: d.kind, due, timeKnown: true, prizeUsd: 0, prizeText: (d.prize || '').trim(), src, url: d.url, pi: false, host: true };
}

// Reminders
// The earliest reminder is one day before, so a contest closing today (or closed) has nothing left to ring.
export const canRemind = (c, now, tz) => daysLeft(c, now, tz) > 0;
// Reminders that can still ring. Ones whose day has come give their free slot back.
export function remindersOn(state, now, tz) {
  return Object.keys(state.reminders || {}).filter((id) => {
    const c = state.saved?.[id];
    return state.reminders[id] && (!c || canRemind(c, now, tz));
  }).length;
}
export function canTurnOnReminder(state, now, tz) {
  return state.unlimited || remindersOn(state, now, tz) < FREE_REMINDERS;
}
export const defaultReminderDays = (n) => (n > 3 ? 3 : 1);
export function reminderText(days) {
  if (!days) return 'Reminder off';
  return days === 1 ? 'Reminder 1 day before' : `Reminder ${days} days before`;
}
export const TOO_LATE_TEXT = 'Closes today, too late for a reminder';
// Line under an open saved contest.
export function savedText(c, days, now, tz) {
  if (canRemind(c, now, tz)) return reminderText(days);
  return days ? 'Closes today' : TOO_LATE_TEXT;
}
// Reminders due now: saved, on, open, within window.
export function dueReminders(state, contests, now, tz) {
  return contests.filter((c) => {
    const r = state.reminders?.[c.id];
    if (!r) return false;
    const n = daysLeft(c, now, tz);
    return n >= 0 && n <= r;
  });
}

// Saved state ops (pure). Each returns a new state.
export function applyOp(state, op) {
  const s = { saved: { ...(state.saved || {}) }, reminders: { ...(state.reminders || {}) }, unlimited: !!state.unlimited };
  if (op.type === 'save') s.saved[op.id] = op.snap;
  if (op.type === 'unsave') { delete s.saved[op.id]; delete s.reminders[op.id]; }
  if (op.type === 'remind') { if (op.days) s.reminders[op.id] = op.days; else delete s.reminders[op.id]; }
  return s;
}
export function inverseOp(prev, op) {
  if (op.type === 'save') return { type: 'unsave', id: op.id };
  if (op.type === 'unsave') return { type: 'restore', id: op.id, snap: prev.saved?.[op.id], days: prev.reminders?.[op.id] };
  if (op.type === 'remind') return { type: 'remind', id: op.id, days: prev.reminders?.[op.id] || 0 };
  return null;
}
export function applyAny(state, op) {
  if (op.type === 'restore') {
    let s = op.snap ? applyOp(state, { type: 'save', id: op.id, snap: op.snap }) : state;
    if (op.days) s = applyOp(s, { type: 'remind', id: op.id, days: op.days });
    return s;
  }
  return applyOp(state, op);
}

export const snapOf = (c) => ({ id: c.id, name: c.name, kind: c.kind, due: c.due, timeKnown: !!c.timeKnown, prizeUsd: c.prizeUsd || 0, prizeText: c.prizeText || '', src: c.src, url: c.url, host: !!c.host, pi: !!c.pi });

export const shortTx = (tx) => (tx && tx.length > 10 ? `${tx.slice(0, 4)}…${tx.slice(-4)}` : tx || '');

export function initials(name) {
  const parts = (name || '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] || '').slice(0, 2);
  return (s || '?').toUpperCase();
}
