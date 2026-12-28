// Outside world: Pi SDK (real or demo) and the API (HTTP or in-browser demo).
import { route } from './core/router.js';
import { OUTSIDE } from './core/switches.js';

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
  appeal: (roundId, entryId = null) => send('POST', 'appeals', { roundId, entryId }), // look again at my hidden line, or my hidden contest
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
  const PEOPLE = ['sample_leo', 'sample_ana', 'sample_ivy', 'sample_tom', 'sample_noor', 'sample_kai'];
  const only = params.get('rounds');
  const all = [
    ['late', 'Best excuse for being late', '', 3, '#C4EF4C', 0, 'sample_joon', ['My bed filed an appeal', 'The bus was early', 'I left on time, the time left me']],
    ['cart', 'Name my coffee cart', CART, 5, '#84C5FF', 2, 'sample_mira', ['Second Cup', 'Wheelie Good Coffee', 'Slow Drip', 'Cart Blanche', 'Bean There', 'Stop & Sip']],
    ['club', 'A slogan for our running club', '', 10, '#45DBA0', 5, 'sample_ana', ['Late but moving', 'Run now, brunch later']],
    ['first', 'Your prize is a week late. What do you text the host?', '', 0, '#FF7352', 6, 'Duesoon', []],
    // Closed ones, for Results. The last value: which line was picked and how far its prize got.
    ['plant', 'Name our office plant', '', 5, '#84C5FF', -3, 'sample_mira', ['Leaf Erikson', 'Chlorophyll Collins', 'Planty of Time'], [0, 'received']],
    ['cat', 'Caption this: a cat in a meeting', '', 2, '#FFABC9', -6, 'sample_kai', ['Per my last meow', 'Let’s circle back to lunch', 'This could have been a nap'], [2, 'received']],
    ['banner', 'What goes on the finish line banner?', '', 10, '#45DBA0', -4, 'sample_joon', ['You may stop now', 'Snacks this way'], [0, 'sent']],
    ['robot', 'Name the school robot', '', 3, '#C4EF4C', -1, 'sample_ana', ['Beep Purple', 'Sir Clanks', 'Homework Eater']],
    ['town', 'Describe your town in one line', '', 0, '#FF7352', -7, 'Duesoon', ['Two traffic lights, both shy', 'Quiet, except for the geese'], [0, 'picked']],
  ].filter(([id]) => (only === 'one' ? id === 'first' : only !== 'none'));
  const rounds = {}, lines = {};
  for (const [id, prompt, details, prize, color, days, host, texts, end] of all) {
    const rid = `r-sample-${id}`, at = `rounds/${rid}/`, closes = night(days);
    rounds[`${at}round.json`] = { id: rid, uid: `made-up-host-${id}`, host, prompt, details, prize, color, closes, at: closes - 7 * 86400000, txid: '' };
    texts.forEach((text, i) => { lines[`${at}entry/made-up-${i}.json`] = { id: `sample-${id}-${i}`, uid: `made-up-${i}`, username: PEOPLE[i], text, at: Math.min(now, closes) - 3600000 * (i + 1), edited: now }; });
    if (!end) continue;
    const [i, stage] = end, k = ['picked', 'sent', 'received'].indexOf(stage);
    rounds[`${at}pick.json`] = { entryId: `sample-${id}-${i}`, uid: `made-up-${i}`, username: PEOPLE[i], text: texts[i], at: closes + 3600000 };
    if (k > 0) { rounds[`${at}wallet.json`] = { address: 'GDEMO'.padEnd(56, 'A'), at: closes + 7200000 }; rounds[`${at}sent.json`] = { at: closes + 10800000 }; }
    if (k > 1) rounds[`${at}received.json`] = { at: closes + 86400000 };
  }
  return { rounds, lines };
}

// Demo only: nobody else is there, so made-up people play their part once a contest was skipped to its closing time.
// They write lines, pick yours, share an address, send, and say it came. Yours is never pressed for you.
const DEMO_LINES = {
  first: ['Did my prize stop for coffee?', 'My wallet keeps asking about you', 'Day 7. I have named the empty space', 'No rush. I only check every minute'],
  name: ['Good Company', 'Sunny Side', 'Second Nature', 'Little Wonder'],
  slogan: ['Small start, big smile', 'Come for a minute, stay all day', 'Better with company', 'Made for Mondays too'],
  other: ['Nobody told me it was Monday', 'This was not in the plan', 'Worth every minute', 'Ask me again tomorrow'],
};
const demoLines = (id, prompt) => DEMO_LINES[id === 'r-sample-first' ? 'first' : /\bname\b/i.test(prompt) ? 'name' : /\b(slogan|motto|tagline)\b/i.test(prompt) ? 'slogan' : 'other'];
function madeUpPeople(db, now) {
  const isYou = (uid) => /^demo-/.test(uid || '');
  let moved = false;
  for (const key of Object.keys(db).filter((k) => k.startsWith('demo-skip/'))) {
    const id = key.slice(10), at = `rounds/${id}/`, get = (k) => db[`${at}${k}.json`], put = (k, v) => { db[`${at}${k}.json`] = v; moved = true; };
    const r = get('round'), pick = get('pick');
    if (!r) continue;
    const waited = (f, ms) => f && now - f.at > ms;
    if (!isYou(r.uid)) {
      const yours = Object.keys(db).filter((k) => k.startsWith(`${at}entry/demo-`)).map((k) => db[k]).sort((a, b) => b.edited - a.edited)[0];
      if (!pick && yours) put('pick', { entryId: yours.id, uid: yours.uid, username: yours.username, text: yours.text, at: now });
      if (r.prize && waited(get('wallet'), 2500) && !get('sent')) put('sent', { at: now });
    } else if (pick && !isYou(pick.uid) && r.prize) {
      if (!get('wallet') && waited(pick, 2000)) put('wallet', { address: 'GDEMO'.padEnd(56, 'A'), at: now });
      if (waited(get('sent'), 2500) && !get('received')) put('received', { at: now });
    }
  }
  return moved;
}

// Demo API runs the same server router in the browser, stored in localStorage.
// ?fail=save makes saving fail, ?fail=reviews makes reading reviews fail, ?offline=1 makes the contests call fail, ?fail=entry makes sending a line fail, ?slow=ms adds latency.
export function demoApi(contests) {
  const KEY = 'duesoon-demo-store';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const sample = demoRounds(Date.now());
  const db = { ...DEMO_REVIEWS, ...sample.lines, ...load(), ...sample.rounds }; // closing times count from today, every time
  for (const k of Object.keys(db)) if (k.startsWith('demo-skip/') && db[`rounds/${k.slice(10)}/round.json`]) db[`rounds/${k.slice(10)}/round.json`].closes = db[k];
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
  const deps = { pi, store, contests, now: () => Date.now(), sandbox: true, piReady: true, outside: OUTSIDE };
  let token = '';
  const slow = +(params.get('slow') || 250);
  async function call(method, path, body = {}, query = {}) {
    await wait(slow);
    if (madeUpPeople(db, Date.now())) persist();
    if (params.get('offline') === '1' && ['listings', 'rounds', 'results'].includes(path)) throw Object.assign(new Error('offline'), { status: 0 });
    if (params.get('fail') === 'reviews' && method === 'GET' && ['past', 'reviews'].includes(path)) throw Object.assign(new Error('server_error'), { status: 500 });
    if (params.get('fail') === 'save' && method === 'PUT') throw Object.assign(new Error('server_error'), { status: 500 });
    if ((params.get('fail') === 'entry' || window.__failEntry) && method === 'POST' && path === 'entries') throw Object.assign(new Error('server_error'), { status: 500 });
    if (window.__failPath === path) throw Object.assign(new Error('server_error'), { status: 500 }); // window.__failPath = 'pick', 'results', ...
    // Tests flip these mid-flow: window.__failMe fails sign-in, window.__failReviewsSigned fails reading reviews once signed in.
    if (window.__failMe && path === 'me' && method === 'GET') throw Object.assign(new Error('server_error'), { status: 500 });
    if (window.__failReviewsSigned && token && method === 'GET' && path === 'reviews') throw Object.assign(new Error('server_error'), { status: 500 });
    const [status, json] = await route(deps, { method, path, token, body, query });
    if (status >= 400) throw Object.assign(new Error(json.error), { status, code: json.error });
    return { status, ...json };
  }
  // Closes one of your contests now, so the rest can be tried without waiting for the day.
  async function skip(id) {
    const at = `rounds/${id}/`, r = db[`${at}round.json`], t = Date.now() - 1000;
    if (!r || r.closes <= t) return;
    r.closes = t; db[`demo-skip/${id}`] = t;
    const lines = Object.keys(db).filter((k) => k.startsWith(`${at}entry/`));
    if (lines.length < 3) demoLines(id, r.prompt).forEach((text, i) => { db[`${at}entry/made-up-${i}.json`] = { id: `sample-${id}-${i}`, uid: `made-up-${i}`, username: ['sample_leo', 'sample_ana', 'sample_ivy', 'sample_tom'][i], text, at: t - 60000 * (i + 1), edited: t }; });
    persist();
  }
  return { skip, setToken(t) { token = t; }, ...endpoints((p, q) => call('GET', p, {}, q), (m, p, b) => call(m, p, b)) };
}
