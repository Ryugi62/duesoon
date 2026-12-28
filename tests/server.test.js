import test from 'node:test';
import assert from 'node:assert/strict';
import { route, sharable } from '../public/core/router.js';
import { memoryStore, blobStore } from '../lib/store.js';
import { COLORS } from '../public/core/rounds.js';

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
const mk = () => { const pi = fakePi(); return { pi, store: memoryStore(), contests, now: () => NOW, sandbox: true, piReady: true, outside: true }; };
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
  await call(d, 'POST', 'reviews', 'alice', { ...rv, stars: 2, replace: true });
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
  d.pi.payments.r2 = { ...structuredClone(d.pi.payments.r1), identifier: 'r2', status: {}, transaction: null };
  assert.equal((await call(d, 'POST', 'payments/approve', 'alice', { paymentId: 'r2' }))[0], 409, 'A24 never paid for twice, also from another device');
});

test('C2 switched off: no new Pi for links or reminders, a contest in the app still opens, Pi already sent is still honoured', async () => {
  const d = { ...mk(), outside: undefined };
  const pay = (id, metadata, txid) => { d.pi.payments[id] = { identifier: id, user_uid: 'u-a', amount: 1, metadata, status: {}, transaction: txid ? { txid } : null }; };
  pay('l', { type: 'listing', draft }); pay('r', { type: 'reminders' });
  pay('c', { type: 'contest', draft: { prompt: 'Name my cart', color: COLORS[0], prize: 5, closes: NOW + 3 * 86400000, details: '' } });
  for (const id of ['l', 'r']) assert.deepEqual(await call(d, 'POST', 'payments/approve', 'alice', { paymentId: id }), [410, { error: 'switched_off' }]);
  assert.deepEqual(d.pi.calls, []);
  assert.equal((await call(d, 'POST', 'payments/approve', 'alice', { paymentId: 'c' }))[0], 200);
  pay('sent', { type: 'listing', draft }, 'tx');
  assert.equal((await call(d, 'POST', 'payments/complete', 'alice', { paymentId: 'sent' }))[0], 200);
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

test('A18 past: numbers per contest, my stars, closed host listings, no uid', async () => {
  const d = mk();
  const rv = { contestId: 'old', stars: 4, paid: 'yes', replied: 'na', text: '' };
  await call(d, 'POST', 'reviews', 'alice', rv);
  await call(d, 'POST', 'reviews', 'bob', { ...rv, stars: 5, paid: 'na' });
  await d.store.put('listings/h-x.json', { id: 'h-x', name: 'Gone', due: '2026-12-01T10:00', host: true });
  await d.store.put('listings/h-y.json', { id: 'h-y', name: 'Here', due: '2027-02-01T10:00', host: true });
  let [s, r] = await call(d, 'GET', 'past', 'alice');
  assert.equal(s, 200);
  assert.deepEqual(r.summaries.old, { count: 2, avg: 4.5, paid: 1, decided: 1, last: NOW, mine: 4 });
  assert.deepEqual(r.listings.map((l) => l.id), ['h-x']);
  [, r] = await call(d, 'GET', 'past', '');
  assert.ok(!('mine' in r.summaries.old) && !JSON.stringify(r).includes('u-a'));
});

test('A17 a paid listing completes even if its deadline passed meanwhile', async () => {
  const d = mk();
  d.pi.payments.p1 = { identifier: 'p1', user_uid: 'u-a', amount: 1, metadata: { type: 'listing', draft: { ...draft, deadline: '2026-12-25T00:00:00.000Z' } }, status: { developer_approved: true }, transaction: { txid: 'tx' } };
  assert.equal((await call(d, 'POST', 'payments/complete', 'alice', { paymentId: 'p1' }))[0], 200);
});

test('blob store counts past 300 files and rereads only what changed', async () => {
  const files = new Map(); let reads = 0;
  for (let i = 0; i < 1500; i++) files.set(`reviews/c/${i}.json`, { v: { stars: 5 }, at: 1 });
  const blob = {
    async list({ prefix, cursor = 0, limit }) { const all = [...files].filter(([k]) => k.startsWith(prefix)); const page = all.slice(cursor, cursor + limit); return { blobs: page.map(([pathname, f]) => ({ pathname, uploadedAt: new Date(f.at), size: 1 })), hasMore: cursor + limit < all.length, cursor: cursor + limit }; },
    async get(k) { reads++; return { stream: new Response(JSON.stringify(files.get(k).v)).body }; },
  };
  const s = await blobStore(blob);
  assert.equal((await s.list('reviews/')).length, 1500);
  files.set('reviews/c/7.json', { v: { stars: 1 }, at: 2 });
  reads = 0;
  assert.equal((await s.entries('reviews/')).find(([k]) => k === 'reviews/c/7.json')[1].stars, 1);
  assert.equal(reads, 1);
});

// A file store like Vercel Blob: get gives null when the file is missing and throws when it can't be read.
function fakeBlob() {
  const files = new Map(); let t = 0;
  const blob = {
    down: null,
    async get(k) { if (blob.down?.test(k)) throw new Error('down'); return files.has(k) ? { stream: new Response(files.get(k).v).body } : null; },
    async put(k, v) { files.set(k, { v, at: ++t }); },
    async list({ prefix }) { return { blobs: [...files].filter(([k]) => k.startsWith(prefix)).map(([pathname, f]) => ({ pathname, uploadedAt: new Date(f.at), size: f.v.length })), hasMore: false }; },
    value: (k) => JSON.parse(files.get(k).v),
  };
  return blob;
}

test('A23 a file that cannot be read is an error, never "nothing there"', async () => {
  const blob = fakeBlob(), d = { ...mk(), store: await blobStore(blob) };
  const rv = { contestId: 'old', stars: 2, paid: 'no', replied: 'no', text: 'old one' };
  assert.equal((await call(d, 'POST', 'reviews', 'alice', rv))[0], 200, 'a missing file is still just missing');
  const state = { saved: { a: { id: 'a', name: 'a', due: '2027-01-20', url: 'https://x.org' } }, reminders: {} };
  await call(d, 'PUT', 'me', 'alice', { state });
  await d.store.put('state/u-a.json', { ...blob.value('state/u-a.json'), unlimited: true });
  d.store = await blobStore(blob); // a server that just woke up remembers nothing
  blob.down = /./;
  assert.equal((await call(d, 'GET', 'reviews', 'alice', {}, { c: 'old' }))[0], 500);
  assert.equal((await call(d, 'GET', 'past', 'alice'))[0], 500);
  assert.equal((await call(d, 'POST', 'reviews', 'alice', { ...rv, stars: 5, text: '' }))[0], 500);
  assert.equal((await call(d, 'GET', 'me', 'alice'))[0], 500);
  assert.equal((await call(d, 'PUT', 'me', 'alice', { state: { saved: {}, reminders: {} } }))[0], 500);
  assert.equal(blob.value('reviews/old/u-a.json').text, 'old one');
  assert.equal(blob.value('state/u-a.json').unlimited, true, 'a paid unlock is not lost');
});

test('A23 server: an earlier review is replaced only when the writer knows about it', async () => {
  const d = mk();
  const rv = { contestId: 'old', stars: 2, paid: 'no', replied: 'no', text: 'old one' };
  await call(d, 'POST', 'reviews', 'alice', rv);
  assert.deepEqual(await call(d, 'POST', 'reviews', 'alice', { ...rv, stars: 5, text: '' }), [409, { error: 'already_reviewed' }]);
  assert.equal((await d.store.get('reviews/old/u-a.json')).text, 'old one');
  assert.equal((await call(d, 'POST', 'reviews', 'alice', rv))[0], 200, 'sending the same one again is fine (lost answer)');
  assert.equal((await call(d, 'POST', 'reviews', 'alice', { ...rv, stars: 5, replace: true }))[0], 200);
});

test('A23 reviews say when they could not tell which one is mine', async () => {
  const d = mk();
  await call(d, 'POST', 'reviews', 'alice', { contestId: 'old', stars: 2, paid: 'no', replied: 'no', text: '' });
  assert.equal((await call(d, 'GET', 'reviews', 'alice', {}, { c: 'old' }))[1].mineKnown, true);
  d.pi.me = async () => { throw new Error('pi down'); };
  const [s, r] = await call(d, 'GET', 'reviews', 'alice', {}, { c: 'old' });
  assert.equal(s, 200); assert.equal(r.reviews.length, 1); assert.equal(r.mineKnown, false);
});

test('B9 only signed-out lists may be kept by the front server', () => {
  for (const p of ['listings', 'past', 'rounds', 'results']) { assert.equal(sharable('GET', p, ''), true); assert.equal(sharable('GET', p, 'tok'), false); assert.equal(sharable('POST', p, ''), false); }
  for (const p of ['me', 'mine', 'round', 'reviews', 'config']) assert.equal(sharable('GET', p, ''), false, p);
});
