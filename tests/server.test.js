import test from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../public/core/router.js';
import { memoryStore } from '../lib/store.js';

const NOW = Date.UTC(2026, 11, 26, 0, 0);
function fakePi() {
  const payments = {};
  const calls = [];
  return {
    payments, calls,
    async me(t) { return { alice: { uid: 'u-a', username: 'alice' }, bob: { uid: 'u-b', username: 'bob' } }[t] || null; },
    async getPayment(id) { if (!payments[id]) throw Object.assign(new Error('x'), { status: 502, code: 'pi_error' }); return structuredClone(payments[id]); },
    async approve(id) { calls.push(['approve', id]); payments[id].status.developer_approved = true; },
    async complete(id, tx) { calls.push(['complete', id, tx]); payments[id].status.developer_completed = true; payments[id].transaction = { txid: tx }; },
  };
}
const contests = [
  { id: 'old', name: 'Old Hack', kind: 'hackathon', due: '2026-12-20', src: 'Devpost', url: 'https://o.devpost.com' },
  { id: 'open', name: 'Open Hack', kind: 'hackathon', due: '2027-01-20', src: 'Devpost', url: 'https://p.devpost.com' },
];
const mk = () => { const pi = fakePi(); return { pi, store: memoryStore(), contests, now: () => NOW, sandbox: true, piReady: true }; };
const call = (deps, method, path, token, body = {}, query = {}) => route(deps, { method, path, token, body, query });
const draft = { title: 'Open Source Grants', url: 'https://example.org/g', deadline: '2027-01-18T14:59:00.000Z', kind: 'grant', prize: 'Up to $10,000' };

test('state needs sign-in, saves, and enforces 3 free reminders', async () => {
  const d = mk();
  assert.equal((await call(d, 'GET', 'me', ''))[0], 401);
  const snap = (id) => ({ id, name: id, due: '2027-01-20', url: 'https://x.org' });
  const saved = { a: snap('a'), b: snap('b'), c: snap('c'), e: snap('e') };
  let [s, r] = await call(d, 'PUT', 'me', 'alice', { state: { saved, reminders: { a: 1, b: 3, c: 1 }, unlimited: true }, seq: 4 });
  assert.equal(s, 200); assert.equal(r.seq, 4); assert.equal(r.state.unlimited, false, 'client cannot unlock itself');
  [s] = await call(d, 'PUT', 'me', 'alice', { state: { saved, reminders: { a: 1, b: 3, c: 1, e: 1 } } });
  assert.equal(s, 402);
  [s, r] = await call(d, 'GET', 'me', 'alice');
  assert.equal(Object.keys(r.state.saved).length, 4);
});

test('A13 server: spent reminders free their slot, in the viewer timezone', async () => {
  const d = mk();
  const snap = (id, due = '2027-01-20') => ({ id, name: id, due, url: 'https://x.org' });
  const saved = { t: snap('t', '2026-12-26'), a: snap('a'), b: snap('b'), c: snap('c'), e: snap('e') };
  const put = (reminders, tz = -540) => call(d, 'PUT', 'me', 'alice', { state: { saved, reminders }, tz });
  assert.equal((await put({ t: 1, a: 1, b: 1 }))[0], 200);
  assert.equal((await put({ t: 1, a: 1, b: 1, c: 1 }))[0], 200, 'the one closing today does not count');
  assert.equal((await put({ t: 1, a: 1, b: 1, c: 1, e: 1 }))[0], 402);
  // Travelling west makes "today" "tomorrow" again: saving must keep working, only adding is refused.
  assert.equal((await put({ t: 1, a: 1, b: 1, c: 1 }, 600))[0], 200);
  assert.equal((await put({ t: 1, a: 1, b: 1, c: 1, e: 1 }, 600))[0], 402);
});

test('A7/A8 reviews: closed only, one per account, uid hidden', async () => {
  const d = mk();
  const rv = { contestId: 'old', stars: 4, paid: 'yes', replied: 'na', text: 'ok' };
  assert.equal((await call(d, 'POST', 'reviews', 'alice', { ...rv, contestId: 'open' }))[0], 409);
  assert.equal((await call(d, 'POST', 'reviews', 'alice', { ...rv, stars: 0 }))[0], 400);
  assert.equal((await call(d, 'POST', 'reviews', '', rv))[0], 401);
  await call(d, 'POST', 'reviews', 'alice', rv);
  await call(d, 'POST', 'reviews', 'alice', { ...rv, stars: 2 });
  await call(d, 'POST', 'reviews', 'bob', { ...rv, stars: 5 });
  const [, r] = await call(d, 'GET', 'reviews', 'alice', {}, { c: 'old' });
  assert.equal(r.reviews.length, 2);
  assert.ok(r.reviews.every((x) => !('uid' in x)));
  assert.equal(r.reviews.find((x) => x.mine).stars, 2);
});

test('A10 listing payment: approve checks user and amount, complete publishes', async () => {
  const d = mk();
  d.pi.payments.p1 = { identifier: 'p1', user_uid: 'u-a', amount: 1, metadata: { type: 'listing', draft }, status: {}, transaction: null };
  assert.equal((await call(d, 'POST', 'payments/approve', 'bob', { paymentId: 'p1' }))[0], 403);
  d.pi.payments.p2 = { ...structuredClone(d.pi.payments.p1), identifier: 'p2', amount: 0.1 };
  assert.equal((await call(d, 'POST', 'payments/approve', 'alice', { paymentId: 'p2' }))[0], 400);
  assert.equal((await call(d, 'POST', 'payments/approve', 'alice', { paymentId: 'p1' }))[0], 200);
  const [s, r] = await call(d, 'POST', 'payments/complete', 'alice', { paymentId: 'p1', txid: 'tx123456789abc' });
  assert.equal(s, 200); assert.equal(r.listing.host, true); assert.equal(r.listing.name, 'Open Source Grants');
  const [, l] = await call(d, 'GET', 'listings');
  assert.equal(l.listings.length, 1);
  // idempotent complete (incomplete payment found on next sign-in)
  assert.equal((await call(d, 'POST', 'payments/complete', 'alice', { paymentId: 'p1' }))[0], 200);
  assert.equal(d.pi.calls.filter((c) => c[0] === 'complete').length, 1);
});

test('reminders unlock payment sets unlimited server-side', async () => {
  const d = mk();
  d.pi.payments.r1 = { identifier: 'r1', user_uid: 'u-a', amount: 1, metadata: { type: 'reminders' }, status: { developer_approved: true }, transaction: { txid: 'tx' } };
  await call(d, 'POST', 'payments/complete', 'alice', { paymentId: 'r1' });
  const [, r] = await call(d, 'GET', 'me', 'alice');
  assert.equal(r.state.unlimited, true);
});

test('paid but store fails -> 202 queued', async () => {
  const d = mk();
  d.pi.payments.p1 = { identifier: 'p1', user_uid: 'u-a', amount: 1, metadata: { type: 'listing', draft }, status: { developer_approved: true }, transaction: null };
  d.store.put = async () => { throw new Error('down'); };
  const [s, r] = await call(d, 'POST', 'payments/complete', 'alice', { paymentId: 'p1', txid: 'tx' });
  assert.equal(s, 202); assert.equal(r.queued, true);
});

test('architecture: domain imports nothing', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/core/domain.js', import.meta.url), 'utf8');
  assert.ok(!/^import /m.test(src));
});
