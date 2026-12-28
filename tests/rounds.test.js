// B1–B8: contests opened, entered, picked and finished inside the app. Each rule: what works, and what the server must refuse.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { route } from '../public/core/router.js';
import * as R from '../public/core/rounds.js';
import { createPayments } from '../public/core/payments.js';
import { memoryStore, blobStore } from '../lib/store.js';

const HOUR = 3600000, DAY = 24 * HOUR, T0 = Date.UTC(2027, 0, 1);
const ADDR = 'G' + 'A'.repeat(55), ADDR2 = 'G' + 'B'.repeat(55);
const names = ['mira', 'leo', 'ana', 'joon', 'noor', 'boss'];
const draft = (o = {}) => ({ prompt: 'Name my food cart', details: 'It sells coffee.', prize: 5, color: '#FF7352', closes: T0 + 7 * DAY, ...o });

function rig(store = memoryStore()) {
  const payments = {}, calls = [];
  const d = {
    t: T0, store, contests: [], sandbox: true, piReady: true, admins: ['u-boss'], now: () => d.t, payments, calls,
    pi: {
      async me(t) { return names.includes(t) ? { uid: 'u-' + t, username: 'sample_' + t } : null; },
      async getPayment(id) { return structuredClone(payments[id]); },
      async approve(id) { calls.push('approve'); payments[id].status.developer_approved = true; },
      async complete(id, txid) { calls.push('complete'); payments[id].status.developer_completed = true; payments[id].transaction = { txid }; },
    },
  };
  d.call = (method, path, token, body = {}, query = {}) => route(d, { method, path, token, body, query });
  d.post = (path, token, body) => d.call('POST', path, token, body);
  d.pay = (id, o, who = 'mira', amount = 1) => { payments[id] = { identifier: id, user_uid: 'u-' + who, amount, metadata: { type: 'contest', draft: draft(o) }, status: {}, transaction: null }; };
  d.open = async (o, id = 'p1') => { d.pay(id, o); await d.post('payments/approve', 'mira', { paymentId: id }); const [s, r] = await d.post('payments/complete', 'mira', { paymentId: id, txid: 'tx' + id }); assert.equal(s, 200); return r.round.id; };
  d.enter = (id, who, text, more) => d.post('entries', who, { roundId: id, text, ...more });
  d.see = async (id, who = '') => (await d.call('GET', 'round', who, {}, { id }))[1].round;
  d.entryOf = async (id, text) => (await d.see(id)).entries.find((e) => e.text === text).id;
  return d;
}
// A closed contest where leo's line was picked.
async function picked(o) {
  const d = rig(), id = await d.open(o);
  await d.enter(id, 'leo', 'Cart Blanche'); await d.enter(id, 'ana', 'Second Cup');
  d.t = T0 + 8 * DAY;
  assert.equal((await d.post('pick', 'mira', { roundId: id, entryId: await d.entryOf(id, 'Cart Blanche') }))[0], 200);
  return { d, id };
}
const err = (r) => [r[0], r[1].error];

test('B1 a contest opens only after its 1 Pi payment is complete, and only once', async () => {
  const d = rig();
  d.pay('p1');
  const rounds = async () => (await d.call('GET', 'rounds', ''))[1].rounds;
  assert.equal((await d.post('payments/approve', 'mira', { paymentId: 'p1' }))[0], 200);
  assert.equal((await rounds()).length, 0, 'approved is not paid');
  assert.deepEqual(err(await d.post('payments/complete', 'mira', { paymentId: 'p1' })), [409, 'no_transaction']);
  assert.equal((await rounds()).length, 0);
  const [s, r] = await d.post('payments/complete', 'mira', { paymentId: 'p1', txid: 'tx1' });
  assert.equal(s, 200); assert.equal(r.type, 'contest'); assert.equal(r.round.host, 'sample_mira');
  await d.enter(r.round.id, 'leo', 'Cart Blanche');
  d.t += DAY;
  assert.equal((await d.post('payments/complete', 'mira', { paymentId: 'p1', txid: 'tx1' }))[0], 200, 'told twice');
  const list = await rounds();
  assert.equal(list.length, 1); assert.equal(list[0].count, 1); assert.equal(list[0].closes, T0 + 7 * DAY);
  assert.equal(d.calls.filter((c) => c === 'complete').length, 1);
});

test('B1 refused: someone else\'s payment, wrong amount, a complete that Pi refuses, bad drafts, posting without paying', async () => {
  const d = rig();
  d.pay('p1'); d.pay('p2', {}, 'mira', 0.5);
  assert.equal((await d.post('payments/approve', 'leo', { paymentId: 'p1' }))[0], 403);
  assert.equal((await d.post('payments/complete', 'leo', { paymentId: 'p1', txid: 'x' }))[0], 403);
  assert.deepEqual(err(await d.post('payments/approve', 'mira', { paymentId: 'p2' })), [400, 'wrong_amount']);
  assert.deepEqual(err(await d.post('payments/complete', 'mira', { paymentId: 'p2', txid: 'x' })), [400, 'wrong_amount']);
  const ok = d.pi.complete; d.pi.complete = async () => { throw Object.assign(new Error('no'), { status: 502, code: 'pi_error' }); };
  assert.equal((await d.post('payments/complete', 'mira', { paymentId: 'p1', txid: 'made-up' }))[0], 502);
  d.pi.complete = ok;
  const bad = [{ prompt: ' ' }, { prompt: 'x'.repeat(81) }, { details: 'x'.repeat(301) }, { prize: 1.5 }, { prize: -1 }, { prize: '5' }, { color: 'red' }, { closes: T0 + 10 * 60000 }, { closes: T0 + 31 * DAY }, { closes: 'soon' }];
  for (const [i, o] of bad.entries()) { d.pay('b' + i, o); assert.deepEqual(err(await d.post('payments/approve', 'mira', { paymentId: 'b' + i })), [400, 'bad_contest'], JSON.stringify(o)); }
  assert.equal((await d.post('rounds', 'mira', draft()))[0], 404);
  assert.equal((await d.call('GET', 'rounds', ''))[1].rounds.length, 0);
});

test('B1 paid but not saved: told as queued, opens on the next try, and a late one still has an hour', async () => {
  const d = rig(), put = d.store.create;
  d.pay('p1');
  d.store.create = async () => { throw new Error('down'); };
  assert.equal((await d.post('payments/complete', 'mira', { paymentId: 'p1', txid: 'tx' }))[0], 202);
  d.store.create = put; d.t = T0 + 9 * DAY;
  const [s, r] = await d.post('payments/complete', 'mira', { paymentId: 'p1' });
  assert.equal(s, 200); assert.equal(r.round.closes, d.t + HOUR);
});

test('B1 through the payment flow: cancel opens nothing, a lost answer opens one', async () => {
  const d = rig(); let cb, box = [], down = true;
  const flow = createPayments({
    create: async (data, c) => { cb = c; }, now: () => d.t, wait: async () => {},
    approve: async (id) => { const r = await d.post('payments/approve', 'mira', { paymentId: id }); if (r[0] >= 400) throw new Error(); },
    complete: async (id, txid) => { const [s, r] = await d.post('payments/complete', 'mira', { paymentId: id, txid }); if (down) { down = false; throw new Error('answer lost'); } if (s >= 400) throw new Error(); return r; },
    box: { read: () => box, write: (v) => { box = v; } },
  });
  const seen = []; let finish; const done = new Promise((r) => { finish = r; });
  const on = { cancel: () => seen.push('cancel'), fail: () => seen.push('fail'), confirming() {}, queued: () => seen.push('queued'), done: (r) => { seen.push(r.type); finish(); } };
  flow.start({ type: 'contest', uid: 'u-mira', data: {} }, on); cb.onCancel();
  d.pay('p1'); flow.start({ type: 'contest', uid: 'u-mira', data: {} }, on);
  cb.onReadyForServerCompletion('p1', 'tx'); await done;
  assert.deepEqual(seen, ['cancel', 'queued', 'contest']);
  assert.equal((await d.call('GET', 'rounds', ''))[1].rounds.length, 1);
  assert.equal(flow.adopt({ identifier: 'p9', transaction: { txid: 't' }, metadata: { type: 'contest' } }, 'u-mira'), true, 'one the wallet remembers is kept too');
});

test('B2 one line per account, editable until it closes', async () => {
  const d = rig(), id = await d.open();
  assert.equal((await d.enter(id, 'leo', '  Cart\nBlanche '))[1].mine.text, 'Cart Blanche');
  assert.equal((await d.enter(id, 'leo', 'Cart Blanche'))[0], 200, 'sent again after a lost answer');
  assert.deepEqual(err(await d.enter(id, 'leo', 'Other')), [409, 'already_entered']);
  assert.equal((await d.enter(id, 'leo', 'Bean Me Up', { replace: true }))[0], 200);
  assert.equal((await d.see(id, 'leo')).mine.text, 'Bean Me Up');
  assert.equal((await d.see(id)).count, 1);
  await Promise.all([d.enter(id, 'ana', 'One'), d.enter(id, 'ana', 'Two')]);
  assert.equal((await d.see(id)).count, 2, 'two phones at once still leave one');
});

test('B2 refused: signed out, after the deadline, the host, empty or long lines, no such contest', async () => {
  const d = rig(), id = await d.open();
  assert.equal((await d.enter(id, '', 'x'))[0], 401);
  assert.deepEqual(err(await d.enter(id, 'mira', 'mine')), [403, 'you_are_host']);
  for (const t of ['', ' \n ', '\u200b', 'x'.repeat(141), 7, null]) assert.deepEqual(err(await d.enter(id, 'leo', t)), [400, 'invalid'], String(t));
  assert.equal((await d.enter(id, 'leo', 'x'.repeat(140)))[0], 200);
  for (const bad of ['r-nope', '../x', '', undefined]) assert.equal((await d.enter(bad, 'leo', 'x'))[0], 404);
  d.t = T0 + 7 * DAY - 1; assert.equal((await d.enter(id, 'ana', 'just in time'))[0], 200);
  d.t = T0 + 7 * DAY;
  assert.deepEqual(err(await d.enter(id, 'joon', 'late')), [409, 'closed']);
  assert.deepEqual(err(await d.enter(id, 'ana', 'late edit', { replace: true })), [409, 'closed']);
  assert.equal((await d.enter(id, 'ana', 'just in time'))[0], 200, 'already in: a repeat is not an error');
});

test('B2 sealed: before it closes nobody else sees a line, not even the host; after, everyone', async () => {
  const d = rig(), id = await d.open();
  await d.enter(id, 'leo', 'Cart Blanche');
  for (const who of ['mira', 'ana', '', 'boss']) for (const p of ['round', 'rounds', 'mine', 'results']) {
    const all = JSON.stringify(await d.call('GET', p, who, {}, { id }));
    assert.ok(!all.includes('Blanche') && !all.includes('sample_leo'), `${who} ${p}`);
  }
  assert.equal((await d.see(id, 'mira')).count, 1);
  assert.equal((await d.see(id, 'leo')).mine.text, 'Cart Blanche');
  d.t = T0 + 7 * DAY;
  const v = await d.see(id);
  assert.deepEqual([v.entries[0].text, v.entries[0].username, v.stage], ['Cart Blanche', 'sample_leo', 'picking']);
  assert.ok(!JSON.stringify(v).includes('u-'), 'no account ids');
});

test('B3 the host picks after the deadline, once', async () => {
  const { d, id } = await picked();
  const v = await d.see(id);
  assert.deepEqual([v.picked.text, v.picked.username, v.stage], ['Cart Blanche', 'sample_leo', 'unconfirmed']);
  assert.equal((await d.post('pick', 'mira', { roundId: id, entryId: await d.entryOf(id, 'Cart Blanche') }))[0], 200, 'same pick again');
  assert.deepEqual(err(await d.post('pick', 'mira', { roundId: id, entryId: await d.entryOf(id, 'Second Cup') })), [409, 'already_picked']);
});

test('B3 refused: before the deadline, not the host, unknown or hidden line; two picks at once keep one', async () => {
  const d = rig(), id = await d.open();
  await d.enter(id, 'leo', 'A'); await d.enter(id, 'ana', 'B');
  const e = (await d.see(id, 'leo')).mine.id;
  assert.deepEqual(err(await d.post('pick', 'mira', { roundId: id, entryId: e })), [409, 'still_open']);
  d.t = T0 + 8 * DAY;
  assert.deepEqual(err(await d.post('pick', 'leo', { roundId: id, entryId: e })), [403, 'not_host']);
  assert.equal((await d.post('pick', '', { roundId: id, entryId: e }))[0], 401);
  assert.deepEqual(err(await d.post('pick', 'mira', { roundId: id, entryId: 'nope' })), [404, 'no_entry']);
  const r = await Promise.all(['A', 'B'].map(async (t) => d.post('pick', 'mira', { roundId: id, entryId: await d.entryOf(id, t) })));
  assert.deepEqual(r.map((x) => x[0]).sort(), [200, 409]);
});

test('B4 address, sent, received: each by the right person, and only the winner makes it received', async () => {
  const { d, id } = await picked();
  const b = { roundId: id };
  assert.deepEqual(err(await d.post('sent', 'mira', b)), [409, 'no_address']);
  assert.equal((await d.post('wallet', 'leo', { ...b, address: ADDR }))[0], 200);
  assert.equal((await d.see(id, 'mira')).wallet, ADDR);
  for (const who of ['ana', '', 'boss']) assert.ok(!JSON.stringify(await d.call('GET', 'round', who, {}, { id })).includes(ADDR), 'address is for the host only');
  assert.equal((await d.post('sent', 'mira', b))[0], 200);
  let v = await d.see(id);
  assert.equal(v.stage, 'unconfirmed'); assert.equal(v.sentAt, d.t); assert.equal(v.receivedAt, null, 'the host saying so is not enough');
  assert.equal((await d.post('received', 'leo', { ...b, answer: 'no' }))[0], 200);
  assert.equal((await d.see(id, 'mira')).stage, 'notyet'); assert.equal((await d.see(id)).stage, 'unconfirmed', 'others are not told who said what');
  assert.equal((await d.post('received', 'leo', { ...b, answer: 'yes' }))[0], 200);
  v = await d.see(id); assert.equal(v.stage, 'received'); assert.equal(v.receivedAt, d.t);
  const res = (await d.call('GET', 'results', ''))[1];
  assert.equal(res.items[0].stage, 'received'); assert.equal(res.counts.received, 1); assert.ok(!JSON.stringify(res).includes(ADDR));
});

test('B4 refused: host, other entrants or nobody saying received; taking it back; changing the address late; no prize', async () => {
  const { d, id } = await picked();
  const b = { roundId: id }, yes = { ...b, answer: 'yes' };
  for (const who of ['mira', 'ana', 'joon']) assert.deepEqual(err(await d.post('received', who, yes)), [403, 'not_winner'], who);
  assert.equal((await d.post('received', '', yes))[0], 401);
  assert.equal((await d.see(id)).stage, 'unconfirmed');
  assert.deepEqual(err(await d.post('received', 'leo', { ...b, answer: 'maybe' })), [400, 'invalid']);
  assert.deepEqual(err(await d.post('received', 'leo', { ...b, answer: 'no' })), [409, 'not_sent']);
  assert.equal((await d.post('wallet', 'ana', { ...b, address: ADDR }))[0], 403);
  assert.equal((await d.post('wallet', 'leo', { ...b, address: 'SECRETSEED' }))[0], 400);
  assert.equal((await d.post('wallet', 'leo', { ...b, address: 'S' + 'A'.repeat(55) }))[0], 400, 'a secret seed is never taken for an address');
  await d.post('wallet', 'leo', { ...b, address: ADDR2 });
  assert.equal((await d.post('wallet', 'leo', { ...b, address: ADDR }))[0], 200, 'can be corrected before it is sent');
  assert.equal((await d.post('sent', 'leo', b))[0], 403);
  await d.post('sent', 'mira', b);
  assert.deepEqual(err(await d.post('wallet', 'leo', { ...b, address: ADDR2 })), [409, 'already_sent']);
  await d.post('received', 'leo', yes);
  assert.deepEqual(err(await d.post('received', 'leo', { ...b, answer: 'no' })), [409, 'already_received']);
  const fun = await picked({ prize: 0 });
  assert.equal((await fun.d.see(fun.id)).stage, 'done');
  assert.deepEqual(err(await fun.d.post('received', 'leo', { roundId: fun.id, answer: 'yes' })), [409, 'no_prize']);
  assert.deepEqual(err(await fun.d.post('wallet', 'leo', { roundId: fun.id, address: ADDR })), [409, 'no_prize']);
  const open = rig(), oid = await open.open(); await open.enter(oid, 'leo', 'A');
  assert.deepEqual(err(await open.post('received', 'leo', { roundId: oid, answer: 'yes' })), [403, 'not_winner'], 'before any pick');
});

test('B4 the winner can finish it even if the host forgot to mark it sent', async () => {
  const { d, id } = await picked();
  await d.post('wallet', 'leo', { roundId: id, address: ADDR });
  assert.equal((await d.post('received', 'leo', { roundId: id, answer: 'yes' }))[0], 200);
  const v = await d.see(id); assert.equal(v.stage, 'received'); assert.equal(v.sentAt, null);
});

test('B24 a review here keeps only what its writer can know: the prize from its winner, never replies', async () => {
  const d = rig(), id = await d.open({ prize: 5 }); await d.enter(id, 'leo', 'A'); await d.enter(id, 'ana', 'B');
  d.t = T0 + 8 * DAY;
  const rv = { contestId: id, stars: 4, paid: 'yes', replied: 'no', text: '' }, kept = async (who) => { const r = (await d.call('GET', 'reviews', who, {}, { c: id }))[1].reviews.find((x) => x.mine); return [r.paid, r.replied]; };
  for (const who of ['leo', 'ana']) { assert.equal((await d.post('reviews', who, rv))[0], 200); assert.deepEqual(await kept(who), ['na', 'na'], who); }
  await d.post('pick', 'mira', { roundId: id, entryId: (await d.see(id, 'mira')).entries.find((e) => e.text === 'A').id });
  for (const who of ['leo', 'ana']) assert.equal((await d.post('reviews', who, { ...rv, replace: true }))[0], 200);
  assert.deepEqual(await kept('leo'), ['yes', 'na'], 'the winner'); assert.deepEqual(await kept('ana'), ['na', 'na'], 'someone else');
});

test('B27 the contest itself says whether I reviewed it, only to someone who entered, with one read and no extra list', async () => {
  const { d, id } = await picked(), rv = { contestId: id, stars: 4, paid: 'yes', text: '' };
  assert.equal((await d.see(id, 'leo')).reviewed, false);
  assert.equal((await d.post('reviews', 'leo', rv))[0], 200);
  assert.equal((await d.see(id, 'leo')).reviewed, true);
  assert.equal((await d.see(id, 'ana')).reviewed, false, 'someone else wrote it');
  for (const who of ['', 'mira', 'joon']) assert.ok(!('reviewed' in await d.see(id, who)), `not for ${who || 'signed out'}`);
  const { entries, get } = d.store, lists = [];
  d.store.entries = function (p) { lists.push(p); return entries.call(this, p); };
  await d.see(id, 'leo'); assert.deepEqual(lists, [`rounds/${id}/`]);
  d.store.get = async (k) => { if (k.startsWith('reviews/')) throw new Error('down'); return get.call(d.store, k); };
  const r = await d.see(id, 'leo'); assert.equal(r.id, id, 'the contest still opens'); assert.ok(!('reviewed' in r), 'unknown is not "no"');
});
test('B27 while a contest is open nobody is told about reviews', async () => {
  const d = rig(), id = await d.open(); await d.enter(id, 'leo', 'Cart Blanche');
  assert.ok(!('reviewed' in await d.see(id, 'leo')));
});
test('B5 only people who entered review it, after it closes, one each', async () => {
  const d = rig(), id = await d.open(); await d.enter(id, 'leo', 'A');
  const rv = { contestId: id, stars: 5, paid: 'yes', replied: 'yes', text: '' };
  assert.deepEqual(err(await d.post('reviews', 'leo', rv)), [409, 'still_open']);
  d.t = T0 + 8 * DAY;
  assert.equal((await d.post('reviews', 'leo', rv))[0], 200);
  assert.deepEqual(err(await d.post('reviews', 'leo', { ...rv, stars: 1 })), [409, 'already_reviewed']);
  for (const who of ['ana', 'mira']) assert.deepEqual(err(await d.post('reviews', who, rv)), [403, 'entrants_only'], who);
  assert.equal((await d.post('reviews', '', rv))[0], 401);
  assert.equal((await d.post('reviews', 'leo', { ...rv, contestId: 'r-nope' }))[0], 404);
  assert.equal((await d.call('GET', 'reviews', '', {}, { c: id }))[1].reviews.length, 1);
});

test('B6 a report hides it for the reporter, three accounts hide it for all, a hidden line cannot win', async () => {
  const d = rig(), id = await d.open();
  await d.enter(id, 'leo', 'Buy my course'); await d.enter(id, 'ana', 'Second Cup');
  d.t = T0 + 8 * DAY;
  const e = await d.entryOf(id, 'Buy my course'), rep = (who, why = 'spam') => d.post('reports', who, { roundId: id, entryId: e, why });
  const shown = async (who) => JSON.stringify((await d.see(id, who)).entries).includes('Buy my course');
  assert.equal((await rep('ana'))[0], 200); assert.equal((await rep('ana', 'other'))[0], 200);
  assert.equal(await shown('ana'), false); assert.equal(await shown('joon'), true, 'one account counts once');
  await rep('joon'); assert.equal(await shown(''), true);
  await rep('noor'); assert.equal(await shown(''), false);
  const v = await d.see(id); assert.equal(v.count, 1);
  assert.deepEqual(v.entries.find((x) => x.id === e), { id: e, hidden: true });
  const own = await d.see(id, 'leo'); assert.equal(own.mine.text, 'Buy my course'); assert.equal(own.mine.hidden, true);
  assert.deepEqual(err(await d.post('pick', 'mira', { roundId: id, entryId: e })), [409, 'hidden']);
  assert.ok(!JSON.stringify(own).includes('sample_joon') && !JSON.stringify(own).includes('u-'), 'the writer is not told who reported');
  assert.equal(own.mine.why, 'spam', 'the writer hears the reason most people gave'); assert.ok(!JSON.stringify(v).includes('"why"'), 'nobody else does');
});

test('B6 refused: own things, signed out, no reason, sealed lines; a picked line does not vanish; we can undo or hide', async () => {
  const d = rig(), id = await d.open(); await d.enter(id, 'leo', 'A'); await d.enter(id, 'ana', 'B');
  const mine = (await d.see(id, 'leo')).mine.id, rep = (who, o) => d.post('reports', who, { roundId: id, why: 'spam', ...o });
  assert.deepEqual(err(await rep('ana', { entryId: mine })), [404, 'no_entry'], 'sealed');
  assert.deepEqual(err(await rep('mira')), [403, 'own']);
  assert.equal((await rep(''))[0], 401);
  d.t = T0 + 8 * DAY;
  assert.deepEqual(err(await rep('leo', { entryId: mine })), [403, 'own']);
  assert.deepEqual(err(await rep('ana', { entryId: mine, why: 'meh' })), [400, 'invalid']);
  await d.post('pick', 'mira', { roundId: id, entryId: mine });
  for (const w of ['ana', 'joon', 'noor']) { await rep(w, { entryId: mine }); await rep(w); }
  assert.equal((await d.see(id)).picked.text, 'A');
  const mod = (who, o) => d.post('moderate', who, { roundId: id, ...o });
  assert.equal((await mod('mira', { entryId: mine, hidden: true }))[0], 403);
  assert.equal((await mod('boss', { entryId: mine, hidden: true }))[0], 200);
  assert.equal((await d.see(id)).picked.text, undefined);
  await mod('boss', { entryId: mine, hidden: false }); assert.equal((await d.see(id)).picked.text, 'A');
});

test('B6 a contest reported by three takes no more lines and leaves the lists; we can bring it back', async () => {
  const d = rig(), id = await d.open(); await d.enter(id, 'leo', 'A');
  const n = async (who) => (await d.call('GET', 'rounds', who))[1].rounds.length;
  await d.post('reports', 'ana', { roundId: id, why: 'private' });
  assert.equal(await n('ana'), 0); assert.equal(await n(''), 1);
  for (const w of ['joon', 'noor']) await d.post('reports', w, { roundId: id, why: 'spam' });
  assert.equal(await n(''), 0);
  assert.deepEqual(err(await d.enter(id, 'boss', 'x')), [410, 'hidden']);
  assert.deepEqual(err(await d.call('GET', 'round', '', {}, { id })), [410, 'hidden']);
  assert.equal((await d.see(id, 'leo')).stage, 'hidden', 'people in it still see what happened');
  d.t = T0 + 8 * DAY; assert.equal((await d.post('pick', 'mira', { roundId: id, entryId: 'x' }))[0], 410);
  await d.post('moderate', 'boss', { roundId: id, hidden: false });
  assert.equal((await d.see(id)).stage, 'picking');
});

test('B20 asking us to look again: only the writer, only when hidden; it shows up in what we have to look at', async () => {
  const d = rig(), id = await d.open(); await d.enter(id, 'leo', 'A'); await d.enter(id, 'ana', 'B'); d.t = T0 + 8 * DAY;
  const e = await d.entryOf(id, 'A'), ask = (who, o = {}) => d.post('appeals', who, { roundId: id, entryId: e, ...o });
  assert.deepEqual(err(await ask('leo')), [409, 'not_hidden']);
  for (const w of ['ana', 'joon', 'noor']) await d.post('reports', w, { roundId: id, entryId: e, why: 'spam' });
  assert.equal((await ask(''))[0], 401); assert.deepEqual(err(await ask('ana')), [403, 'not_yours']); assert.deepEqual(err(await ask('leo', { entryId: 'x' })), [404, 'no_entry']);
  assert.equal((await d.see(id, 'leo')).mine.asked, false);
  assert.equal((await ask('leo'))[1].round.mine.asked, true); assert.equal((await ask('leo'))[0], 200, 'twice is fine');
  const { flagged } = await import('../public/core/round-handlers.js');
  const f = await flagged(d); assert.equal(f.length, 1); assert.deepEqual([f[0].target, f[0].text, f[0].reports, f[0].asked], [e, 'A', 3, true]);
  d.t += 1; await d.post('moderate', 'boss', { roundId: id, entryId: e, hidden: false }); assert.equal((await flagged(d)).length, 0, 'looked at');
  for (const w of ['ana', 'joon', 'noor']) await d.post('reports', w, { roundId: id, why: 'hate' });
  assert.equal((await d.see(id, 'mira')).why, 'hate'); assert.equal((await ask('leo', { entryId: null }))[0], 403);
  assert.equal((await ask('mira', { entryId: null }))[1].round.asked, true);
});

test('B8 signed in, the open list brings Mine along (one read of the store); signed out it does not', async () => {
  const { d, id } = await picked();
  const r = (await d.call('GET', 'rounds', 'leo'))[1]; assert.deepEqual([r.mine.todo, r.mine.items[0].id, r.mine.items[0].todo], [1, id, 'address']);
  assert.equal((await d.call('GET', 'rounds', ''))[1].mine, null);
});

test('B7 nobody can change or delete what someone else wrote', async () => {
  const d = rig(), id = await d.open(); await d.enter(id, 'leo', 'A');
  const e = (await d.see(id, 'leo')).mine.id, round = await d.store.get(`rounds/${id}/round.json`), line = await d.store.get(`rounds/${id}/entry/u-leo.json`);
  // Naming someone else in the request changes nothing: who you are comes from Pi.
  await d.enter(id, 'ana', 'hijack', { uid: 'u-leo', id: e, entryId: e, username: 'sample_leo', replace: true });
  assert.equal((await d.see(id, 'ana')).mine.text, 'hijack');
  for (const m of ['PUT', 'DELETE', 'PATCH']) for (const p of ['rounds', 'round', 'entries', 'pick', 'received', 'reports']) assert.equal((await d.call(m, p, 'ana', { roundId: id, entryId: e, prompt: 'x' }, { id }))[0], 404, `${m} ${p}`);
  // Another payment, even with a clashing id in its draft, opens another contest and leaves this one alone.
  d.pay('p2', { prompt: 'Mine now', id }, 'ana');
  await d.post('payments/complete', 'ana', { paymentId: 'p2', txid: 't' });
  assert.deepEqual(await d.store.get(`rounds/${id}/round.json`), round);
  assert.deepEqual(await d.store.get(`rounds/${id}/entry/u-leo.json`), line);
});

test('B8 Mine: what waits for me, and results in order without the empty ones', async () => {
  const { d, id } = await picked();
  const todo = async (who) => { const r = (await d.call('GET', 'mine', who))[1]; return [r.todo, r.items.find((x) => x.id === id).todo, r.items.find((x) => x.id === id).role]; };
  assert.deepEqual(await todo('leo'), [1, 'address', 'winner']);
  assert.deepEqual(await todo('mira'), [0, null, 'host']);
  assert.deepEqual(await todo('ana'), [0, null, 'entrant']);
  await d.post('wallet', 'leo', { roundId: id, address: ADDR }); assert.deepEqual(await todo('mira'), [1, 'send', 'host']);
  await d.post('sent', 'mira', { roundId: id }); assert.deepEqual(await todo('leo'), [1, 'answer', 'winner']); assert.equal((await todo('mira'))[0], 0);
  await d.post('received', 'leo', { roundId: id, answer: 'no' }); assert.deepEqual(await todo('leo'), [0, null, 'winner']);
  assert.equal((await d.call('GET', 'mine', ''))[0], 401);
  d.t = T0; const empty = await d.open({}, 'p2'), two = await d.open({ prize: 0 }, 'p3'); await d.enter(two, 'leo', 'z');
  d.t = T0 + 8 * DAY;
  assert.equal((await d.call('GET', 'mine', 'mira'))[1].items.find((x) => x.id === two).todo, 'pick');
  assert.equal((await d.see(empty)).stage, 'empty');
  let res = (await d.call('GET', 'results', ''))[1];
  assert.deepEqual(res.items.map((x) => x.id), [id, two]); assert.deepEqual(res.counts, { received: 0, unconfirmed: 1, picking: 1, done: 0 }); assert.equal(res.next, null);
  d.t = T0; for (let i = 0; i < 21; i++) await d.enter(await d.open({}, 'q' + i), 'leo', 'z');
  d.t = T0 + 8 * DAY;
  res = (await d.call('GET', 'results', ''))[1]; assert.equal(res.items.length, 20); assert.equal(res.next, 20);
  const more = (await d.call('GET', 'results', '', {}, { from: '20' }))[1]; assert.equal(more.items.length, 3); assert.equal(more.next, null);
});

test('B8 a store that cannot be read is an error, never an empty list', async () => {
  const d = rig(), id = await d.open();
  d.store.entries = async () => { throw new Error('down'); };
  for (const [p, who] of [['rounds', ''], ['results', ''], ['mine', 'mira'], ['round', '']]) assert.equal((await d.call('GET', p, who, {}, { id }))[0], 500, p);
});

test('B3 blob store: create never replaces what is there, and other failures are errors', async () => {
  const files = new Map(); let down = false;
  const s = await blobStore({
    async put(k, v, o) { if (down) throw new Error('down'); if (files.has(k) && !o.allowOverwrite) throw new Error('already exists'); files.set(k, v); },
    async get(k) { return files.has(k) ? { stream: new Response(files.get(k)).body } : null; },
  });
  assert.equal(await s.create('a', 1), true); assert.equal(await s.create('a', 2), false); assert.equal(await s.get('a'), 1);
  down = true; await assert.rejects(s.create('b', 1));
});

test('architecture: the contest rules import nothing', () => {
  assert.ok(!/^import /m.test(readFileSync(new URL('../public/core/rounds.js', import.meta.url), 'utf8')));
  assert.equal(R.COLORS.length, 6);
});
