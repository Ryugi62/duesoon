// Words, sizes and order of the poster screens. Pure: no DOM, no network.
import { leftText } from './domain.js';
import { COLORS, MAX_OPEN, MIN_OPEN, PRIZE_MAX, DETAILS_MAX, PROMPT_MAX } from './rounds.js';

export const dayText = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
export const whenText = (ms) => `${dayText(ms)}, ${new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
export function leftOf(r, now, tz) {
  if (now >= r.closes) return { text: `Closed ${dayText(r.closes)}`, hot: false };
  const day = (ms) => Math.floor((ms - (tz ?? new Date(ms).getTimezoneOffset()) * 60000) / 86400000);
  const n = day(r.closes) - day(now); // calendar days where the viewer is
  return { text: leftText(n), hot: n === 0 };
}
export const prizeLine = (n) => (n ? `${n.toLocaleString('en-US')} Pi prize` : 'For fun, no prize');
export const prizeShort = (n) => (n ? `${n.toLocaleString('en-US')} Pi` : 'For fun');
export const entriesText = (n) => (n ? `${n.toLocaleString('en-US')} ${n === 1 ? 'entry' : 'entries'}` : 'No entries yet');
export const promptSize = (s) => (s.length <= 20 ? 72 : s.length <= 30 ? 62 : s.length <= 40 ? 58 : s.length <= 60 ? 52 : 44);

// Soonest first, then the ones I wrote for or host. keep = ids already on screen: they stay where they are.
export function homeOrder(list, now, { keep = [], first = null } = {}) {
  const mine = (r) => !!r.mine || r.role === 'host';
  const open = list.filter((r) => r.closes > now).sort((a, b) => mine(a) - mine(b) || a.closes - b.closes);
  const at = (r) => { const k = keep.indexOf(r.id); return r.id === first ? -1 : k < 0 ? keep.length : k; };
  return open.map((r, i) => [r, i]).sort(([a, i], [b, j]) => at(a) - at(b) || i - j).map(([r]) => r);
}

export function defaultCloses(now) { const d = new Date(now); d.setDate(d.getDate() + 7); d.setHours(21, 0, 0, 0); return d.getTime(); }
export function newDraft(now, onScreen) {
  return { prompt: '', details: '', prize: 1, color: COLORS.find((c) => c !== onScreen[0]?.color), closes: defaultCloses(now) };
}
export const closesOk = (ms, now) => ms - now >= MIN_OPEN && ms - now <= MAX_OPEN;
export const stepPrize = (n, by) => Math.min(PRIZE_MAX, Math.max(0, n + by));
export function oneLine(s, max) {
  return String(s ?? '').replace(/\r\n|[\r\n\u2028\u2029]/g, ' ').slice(0, max).replace(/[\ud800-\udbff]$/, '');
}
// A draft kept on the device: everything typed stays, only a time that has gone by is replaced.
export function reviveDraft(d, now, onScreen) {
  const base = newDraft(now, onScreen);
  if (!d || typeof d !== 'object') return base;
  return {
    prompt: oneLine(d.prompt, PROMPT_MAX), details: oneLine(d.details, DETAILS_MAX),
    prize: Number.isInteger(d.prize) ? stepPrize(d.prize, 0) : base.prize,
    color: COLORS.includes(d.color) ? d.color : base.color,
    closes: closesOk(d.closes, now) ? d.closes : base.closes,
  };
}
