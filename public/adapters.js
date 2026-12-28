// Outside world: Pi SDK (real or demo) and the API (HTTP or in-browser demo).
import { route } from './core/router.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const params = new URLSearchParams(location.search);
export const DEMO = params.get('demo') === '1';

// ---------- Pi SDK ----------
function loadSdk() {
  if (window.Pi) return Promise.resolve(window.Pi);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://sdk.minepi.com/pi-sdk.js';
    s.onload = () => (window.Pi ? res(window.Pi) : rej(new Error('no_sdk')));
    s.onerror = () => rej(new Error('no_sdk'));
    document.head.appendChild(s);
  });
}
const timeout = (p, ms) => Promise.race([p, wait(ms).then(() => { throw new Error('timeout'); })]);

export function realPi() {
  let inited = null;
  const inPiBrowser = /PiBrowser/i.test(navigator.userAgent);
  const framed = (() => { try { return window.self !== window.top; } catch { return true; } })();
  async function sdk(sandbox) {
    const Pi = await loadSdk();
    if (!inited) { Pi.init({ version: '2.0', sandbox: !!sandbox }); inited = true; }
    return Pi;
  }
  return {
    // Pi Browser, or framed by Pi (sandbox / PiNet). Plain browsers get the "open in Pi Browser" sheet.
    canSignIn: () => inPiBrowser || framed,
    async authenticate(sandbox, onIncomplete) {
      const Pi = await sdk(sandbox);
      return timeout(Pi.authenticate(['username', 'payments'], onIncomplete), 15000);
    },
    // Asked for only when a winner chooses to tell the host where to send the prize.
    async walletAddress(sandbox, onIncomplete) {
      const Pi = await sdk(sandbox);
      const r = await timeout(Pi.authenticate(['username', 'payments', 'wallet_address'], onIncomplete), 60000);
      return { accessToken: r.accessToken, address: r.user.wallet_address || '' };
    },
    async createPayment(sandbox, data, cb) { (await sdk(sandbox)).createPayment(data, cb); },
    openUrl(url) {
      if (window.Pi && window.Pi.openUrlInSystemBrowser && inPiBrowser) window.Pi.openUrlInSystemBrowser(url).catch(() => window.open(url, '_blank', 'noopener'));
      else window.open(url, '_blank', 'noopener');
    },
  };
}

// Demo Pi: same callbacks, no wallet. ?demo=1 [&pay=cancel|fail] [&outside=1] [&user=name]
export function demoPi() {
  let n = 0;
  return {
    canSignIn: () => params.get('outside') !== '1',
    async authenticate(_s, onIncomplete) {
      await wait(350);
      const username = params.get('user') || 'kim_tae';
      if (params.get('incomplete') === '1') onIncomplete({ identifier: 'demo-old', transaction: { txid: 'demo0000old0000tx' } });
      return { accessToken: 'demo:' + username, user: { uid: 'demo-' + username, username } };
    },
    async walletAddress() { await wait(350); const u = params.get('user') || 'kim_tae'; return { accessToken: 'demo:' + u, address: 'GDEMO'.padEnd(56, 'A') }; },
    async createPayment(_s, data, cb) {
      const id = `demo-${Date.now().toString(36)}-${++n}`;
      window.__demoPayments ||= {};
      window.__demoPayments[id] = { identifier: id, user_uid: 'demo-' + (params.get('user') || 'kim_tae'), amount: data.amount, memo: data.memo, metadata: data.metadata, status: {}, transaction: null };
      await wait(400);
      if (params.get('pay') === 'cancel') return cb.onCancel(id);
      if (params.get('pay') === 'fail') return cb.onError(new Error('demo error'), { identifier: id });
      cb.onReadyForServerApproval(id);
      await wait(900);
      const tx = '7f3a' + Math.random().toString(16).slice(2, 14) + 'c91e';
      window.__demoPayments[id].transaction = { txid: tx };
      cb.onReadyForServerCompletion(id, tx);
    },
    openUrl(url) { window.open(url, '_blank', 'noopener'); },
  };
}

// ---------- API ----------
async function asJson(r) {
  const j = await r.json().catch(() => ({}));
  if (!r.ok && r.status !== 202) throw Object.assign(new Error(j.error || 'http_' + r.status), { status: r.status, code: j.error });
  return { status: r.status, ...j };
}
// Every call the screens can make. get(path, query) and send(method, path, body) decide where it goes.
const endpoints = (get, send) => ({
  config: () => get('config'),
  listings: () => get('listings'),
  me: () => get('me'),
  putState: (state, seq) => send('PUT', 'me', { state, seq, tz: new Date().getTimezoneOffset() }),
  past: () => get('past'),
  reviews: (c) => get('reviews', { c }),
  postReview: (b) => send('POST', 'reviews', b),
  approve: (paymentId) => send('POST', 'payments/approve', { paymentId }),
  complete: (paymentId, txid) => send('POST', 'payments/complete', { paymentId, txid }),
  // Contests inside the app (core/rounds.js)
  rounds: () => get('rounds'),
  round: (id) => get('round', { id }),
  results: (from = 0) => get('results', { from }),
  mine: () => get('mine'),
  submitEntry: (roundId, text, replace = false) => send('POST', 'entries', { roundId, text, replace }),
  pickWinner: (roundId, entryId) => send('POST', 'pick', { roundId, entryId }),
  shareWallet: (roundId, address) => send('POST', 'wallet', { roundId, address }),
  markSent: (roundId) => send('POST', 'sent', { roundId }),
  answerReceived: (roundId, answer) => send('POST', 'received', { roundId, answer }), // 'yes' | 'no'
  report: (roundId, entryId, why) => send('POST', 'reports', { roundId, entryId, why }), // entryId null = the contest itself
});
export function httpApi() {
  let token = '';
  const h = () => ({ 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) });
  const get = (p, q) => fetch('/api/' + p + (q ? '?' + new URLSearchParams(q) : ''), { headers: h(), cache: 'no-store' }).then(asJson);
  const send = (m, p, b) => fetch('/api/' + p, { method: m, headers: h(), body: JSON.stringify(b) }).then(asJson);
  return { setToken(t) { token = t; }, ...endpoints(get, send) };
}

// Demo only: a made-up contest with made-up reviews. Never on the real list, never on a real contest.
export const DEMO_CONTEST = { id: 'sample-hack-day', name: 'Sample Hack Day', kind: 'hackathon', due: '2026-11-28', timeKnown: false, prizeUsd: 0, src: 'example.org', url: 'https://example.org/sample-hack-day', pi: false };
const DEMO_REVIEWS = {
  'reviews/sample-hack-day/made-up-1.json': { uid: 'made-up-1', stars: 5, paid: 'yes', replied: 'yes', text: 'Judges replied on Discord within a day. Prize arrived 3 weeks after results.', at: Date.UTC(2026, 11, 21, 3) },
  'reviews/sample-hack-day/made-up-2.json': { uid: 'made-up-2', stars: 4, paid: 'na', replied: 'yes', text: 'Clear rules and a fair timeline. Mentors were around on weekends.', at: Date.UTC(2026, 11, 14, 3) },
};

// Demo only: made-up contests by made-up people (sample_...). ?rounds=one keeps the first-day one, ?rounds=none starts empty.
function demoRounds(now) {
  const night = (days) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(21, 0, 0, 0); return days ? d.getTime() : Math.max(now + 3600000, d.setHours(23, 30)); };
  const CART = 'I sell espresso from a blue cargo bike outside the station, weekdays from 6 to 10. It should be easy to shout across a street and short enough to paint on the side. Coffee puns are welcome.';
  const all = [
    ['late', 'Best excuse for being late', '', 3, '#C4EF4C', 0, 'sample_joon', ['My bed filed an appeal', 'The bus was early', 'I left on time, the time left me']],
    ['cart', 'Name my coffee cart', CART, 5, '#84C5FF', 2, 'sample_mira', ['Second Cup', 'Wheelie Good Coffee', 'Slow Drip', 'Cart Blanche', 'Bean There', 'Stop & Sip']],
    ['club', 'A slogan for our running club', '', 10, '#45DBA0', 5, 'sample_ana', ['Late but moving', 'Run now, brunch later']],
    ['first', 'Your prize is a week late. What do you text the host?', '', 0, '#FF7352', 6, 'Duesoon', []],
  ].filter(([id]) => ({ one: id === 'first', none: false }[params.get('rounds')] ?? true));
  const rounds = {}, lines = {};
  for (const [id, prompt, details, prize, color, days, host, texts] of all) {
    const rid = `r-sample-${id}`;
    rounds[`rounds/${rid}/round.json`] = { id: rid, uid: `made-up-host-${id}`, host, prompt, details, prize, color, closes: night(days), at: now - 86400000, txid: '' };
    texts.forEach((text, i) => { lines[`rounds/${rid}/entry/made-up-${i}.json`] = { id: `sample-${id}-${i}`, uid: `made-up-${i}`, username: `sample_${i}`, text, at: now - 3600000 * (i + 1), edited: now }; });
  }
  return { rounds, lines };
}

// Demo API runs the same server router in the browser, stored in localStorage.
// ?fail=save makes saving fail, ?fail=reviews makes reading reviews fail, ?offline=1 makes the contests call fail, ?fail=entry makes sending a line fail, ?slow=ms adds latency.
export function demoApi(contests) {
  const KEY = 'duesoon-demo-store';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const sample = demoRounds(Date.now());
  const db = { ...DEMO_REVIEWS, ...sample.lines, ...load(), ...sample.rounds }; // closing times count from today, every time
  const persist = () => localStorage.setItem(KEY, JSON.stringify(db));
  const store = {
    async get(k) { return k in db ? structuredClone(db[k]) : null; },
    async put(k, v) { db[k] = structuredClone(v); persist(); },
    async create(k, v) { if (k in db) return false; await this.put(k, v); return true; },
    async entries(prefix) { return Object.keys(db).filter((k) => k.startsWith(prefix)).map((k) => [k, structuredClone(db[k])]); },
    async list(prefix) { return (await this.entries(prefix)).map(([, v]) => v); },
  };
  const pi = {
    async me(t) { const m = /^demo:(.+)$/.exec(t || ''); return m ? { uid: 'demo-' + m[1], username: m[1] } : null; },
    async getPayment(id) {
      if (id === 'demo-old') return { identifier: id, user_uid: 'demo-' + (params.get('user') || 'kim_tae'), amount: 1, metadata: { type: 'reminders' }, status: { developer_approved: true }, transaction: { txid: 'demo0000old0000tx' } };
      return structuredClone(window.__demoPayments?.[id]);
    },
    async approve(id) { window.__demoPayments[id].status.developer_approved = true; },
    async complete(id) { await wait(900); if (window.__demoPayments?.[id]) window.__demoPayments[id].status.developer_completed = true; },
  };
  const deps = { pi, store, contests, now: () => Date.now(), sandbox: true, piReady: true };
  let token = '';
  const slow = +(params.get('slow') || 250);
  async function call(method, path, body = {}, query = {}) {
    await wait(slow);
    if (params.get('offline') === '1' && ['listings', 'rounds'].includes(path)) throw Object.assign(new Error('offline'), { status: 0 });
    if (params.get('fail') === 'reviews' && method === 'GET' && ['past', 'reviews'].includes(path)) throw Object.assign(new Error('server_error'), { status: 500 });
    if (params.get('fail') === 'save' && method === 'PUT') throw Object.assign(new Error('server_error'), { status: 500 });
    if ((params.get('fail') === 'entry' || window.__failEntry) && method === 'POST' && path === 'entries') throw Object.assign(new Error('server_error'), { status: 500 });
    // Tests flip these mid-flow: window.__failMe fails sign-in, window.__failReviewsSigned fails reading reviews once signed in.
    if (window.__failMe && path === 'me' && method === 'GET') throw Object.assign(new Error('server_error'), { status: 500 });
    if (window.__failReviewsSigned && token && method === 'GET' && path === 'reviews') throw Object.assign(new Error('server_error'), { status: 500 });
    const [status, json] = await route(deps, { method, path, token, body, query });
    if (status >= 400) throw Object.assign(new Error(json.error), { status, code: json.error });
    return { status, ...json };
  }
  return { setToken(t) { token = t; }, ...endpoints((p, q) => call('GET', p, {}, q), (m, p, b) => call(m, p, b)) };
}
