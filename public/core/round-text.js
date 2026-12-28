// Words, sizes and order of the poster screens. Pure: no DOM, no network.
import { leftText } from './domain.js';
import { publicStage, COLORS, MAX_OPEN, MIN_OPEN, PRIZE_MAX, DETAILS_MAX, PROMPT_MAX } from './rounds.js';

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

// ---------- after it closes ----------
const pi = (n) => `${n.toLocaleString('en-US')} Pi`;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const atText = (ms, now) => (sameDay(ms, now) ? `today, ${clock(ms)}` : dayText(ms));
export const closedText = (r, now) => (sameDay(r.closes, now) ? 'Closed today' : `Closed ${dayText(r.closes)}`);
export const linesText = (n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'line' : 'lines'}`;
export const shortAddress = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const hostOf = (r) => r.host || 'the host';
export const winnerOf = (r) => r.picked?.username || 'the winner';
export const WAIT_DAYS = 7;
const WHY = { hate: 'as hateful or threatening', sexual: 'as sexual content', private: 'for private info', spam: 'as spam' };
export const whyText = (why) => (WHY[why] ? `It was reported ${WHY[why]}.` : 'It was reported.');

// What the winner reads and can press: [action, words]. first = main button, more = the one beside it, line = a single outlined one.
const CHECK = 'Check your Pi Wallet first. Everyone will see that the prize was received.';
export function winnerAsk(r, now) {
  const host = hostOf(r), p = pi(r.prize);
  switch (r.stage) {
    case 'address': return { ask: `Tell ${host} where to send ${p}`, sub: 'Only the host sees your wallet address.', first: ['r-wallet', 'Share my wallet address'], foot: 'Never share your wallet passphrase. Nobody here will ask for it.' };
    case 'sending': return { ask: `Waiting for ${p} from ${host}`, sub: `Picked ${dayText(r.picked.at)}. Not marked sent yet.`, line: ['r-got', 'It already came'], foot: CHECK };
    case 'sent': return { ask: `Did ${p} arrive from ${host}?`, sub: `Marked sent ${atText(r.sentAt, now)}.`, first: ['r-got', `I got my ${p}`], more: ['r-notyet', 'Not yet'], foot: CHECK };
    case 'notyet': return { ask: `You said ${p} hasn’t arrived`, sub: `${host} can see that.`, line: ['r-got', 'I got it now'], foot: CHECK };
    default: return null;
  }
}
export function hostAsk(r, now) {
  const who = winnerOf(r), p = pi(r.prize), marked = r.sentAt ? `You marked ${p} sent ${atText(r.sentAt, now)}.` : '';
  switch (r.stage) {
    case 'address': return { ask: 'Waiting for the winner’s wallet address', sub: `You send ${p} to ${who} yourself.`, foot: 'You’ll see the address here once the winner shares it.' };
    case 'sending': return { ask: `Send ${p} to ${who}`, address: true, first: ['r-sent', `I sent ${p}`], foot: 'Send it from your Pi Wallet, then come back. Duesoon can’t send it or return it.' };
    case 'sent': return { ask: `Waiting for ${who} to confirm`, sub: marked, address: true, foot: 'Only the winner can confirm that a prize arrived.' };
    case 'notyet': return { ask: 'The winner hasn’t received it yet', sub: marked, address: true, foot: 'Check the payment in your Pi Wallet. Only the winner can confirm that it arrived.' };
    default: return null;
  }
}
// The mark on a result. short = in the Results list.
export function stampOf(r, short = false) {
  const s = publicStage(r.stage), p = pi(r.prize), sent = r.sentAt ? `Marked sent ${dayText(r.sentAt)}` : 'Not marked sent yet';
  if (s === 'received') return { ok: true, title: `${p} received`, text: short ? `From ${hostOf(r)}. The winner confirmed it ${dayText(r.receivedAt)}` : `The winner confirmed it on ${dayText(r.receivedAt)}` };
  if (s === 'unconfirmed') return { ok: false, title: `${p} not confirmed`, text: short ? sent : `${sent}. Waiting for the winner.` };
  return null;
}
// Seven days without a pick: everyone is told what it waits for.
const overdue = (r, now) => now - r.closes >= WAIT_DAYS * 86400000;
export const pickingText = (r, now) => (overdue(r, now) ? 'Waiting for the host to pick' : 'Being picked');
export const unpickedText = (r, now) => `${closedText(r, now)} · ${overdue(r, now) ? pickingText(r, now) : entriesText(r.count)}`;
// Reviews wait for a pick, but a host who never picks can still be reviewed.
export const reviewsShown = (r, now) => !!r.picked || overdue(r, now);

// ---------- the prize someone waits for comes first ----------
const FRONT = ['sent', 'address', 'sending', 'notyet'];
const rank = (r) => Math.min(FRONT.indexOf(r.stage), 2);
export const isWaiting = (r) => r.role === 'winner' && r.prize > 0 && FRONT.includes(r.stage) && !!r.picked?.text;
export const frontRound = (mine) => mine.filter(isWaiting).sort((a, b) => rank(a) - rank(b) || a.picked.at - b.picked.at)[0] || null;

// ---------- Mine ----------
const since = (r) => ({ address: r.picked?.at, answer: r.sentAt, pick: r.closes, send: r.picked?.at }[r.todo] ?? 0);
const hiddenMine = (r) => r.stage === 'hidden' || (r.role === 'entrant' && !!r.mine?.hidden);
function groupOf(r, now) {
  if (r.todo) return 'todo';
  if (r.stage === 'open') return now < r.closes ? 'open' : 'waiting';
  if (hiddenMine(r)) return 'done';
  const waits = { winner: ['sending', 'notyet'], host: ['address', 'sent', 'notyet'], entrant: ['picking'] }[r.role];
  return waits.includes(r.stage) ? 'waiting' : 'done';
}
export function mineGroups(items, now) {
  const g = { todo: [], waiting: [], open: [], done: [] };
  for (const r of items) g[groupOf(r, now)].push(r);
  const last = (r) => r.receivedAt ?? r.picked?.at ?? r.closes;
  g.todo.sort((a, b) => (a.role === 'host') - (b.role === 'host') || since(a) - since(b));
  g.waiting.sort((a, b) => last(b) - last(a));
  g.open.sort((a, b) => a.closes - b.closes);
  g.done.sort((a, b) => last(b) - last(a));
  return g;
}
export function todoCard(r) {
  switch (r.todo) {
    case 'address': return { h: `Tell ${hostOf(r)} where to send ${pi(r.prize)}`, btn: 'Share my wallet address' };
    case 'answer': return { h: `Did ${pi(r.prize)} arrive from ${hostOf(r)}?`, btn: 'Answer' };
    case 'pick': return { h: `Closed. ${linesText(r.count)} to read`, btn: 'Pick a winner' };
    default: return { h: `Send ${pi(r.prize)} to ${winnerOf(r)}`, btn: 'See the address' };
  }
}
export function mineRow(r, now, tz) {
  const host = r.role === 'host', title = host || !r.mine ? r.prompt : r.mine.text;
  const sub = () => {
    if (hiddenMine(r)) return 'Hidden';
    if (r.stage === 'open') {
      const left = leftOf(r, now, tz).text;
      return host ? `${left} · You’re the host · ${entriesText(r.count)}` : `${left} · ${r.prompt}`;
    }
    if (host) return `You’re the host · ${{ address: 'Waiting for the winner’s wallet address', sent: 'Waiting for the winner to confirm', notyet: 'The winner hasn’t received it yet', received: `Winner got ${pi(r.prize)}`, done: 'Winner picked', empty: 'Nobody wrote in' }[r.stage]}`;
    if (r.role === 'winner') return { sending: `You won · ${hostOf(r)} hasn’t marked it sent`, notyet: 'You said not yet · I got it later', received: `${pi(r.prize)} received ${r.receivedAt ? dayText(r.receivedAt) : ''}`, done: 'You won · For fun' }[r.stage];
    return r.stage === 'picking' ? `${closedText(r, now)} · ${pickingText(r, now)}` : 'Not picked · See the winner';
  };
  return { title, sub: sub() };
}
export const tileText = (n) => (n ? [n.toLocaleString('en-US'), 'Pi'] : ['Fun', '']);
