import test from 'node:test';
import assert from 'node:assert/strict';
import { createPayments, MAX_AGE } from '../public/core/payments.js';

const tick = () => new Promise((r) => setImmediate(r));
function rig({ approve = async () => {}, complete = async () => ({ ok: true }), items = [] } = {}) {
  const box = { items, read() { return structuredClone(this.items); }, write(v) { this.items = structuredClone(v); } };
  const wallets = [], waits = [], seen = [];
  const flow = createPayments({
    create: async (data, cb) => { wallets.push({ data, cb }); },
    approve, complete, box, now: () => 1000,
    wait: () => new Promise((r) => waits.push(r)),
  });
  const on = Object.fromEntries(['confirming', 'done', 'queued', 'cancel', 'fail'].map((k) => [k, () => seen.push(k)]));
  return { flow, box, wallets, waits, seen, on, start: (type = 'listing') => flow.start({ type, uid: 'u', data: { amount: 1 } }, on) };
}

test('A16 second tap while a payment is open starts nothing', async () => {
  const r = rig();
  assert.equal(r.start(), true);
  assert.equal(r.start(), false);
  assert.equal(r.start('reminders'), false);
  r.wallets[0].cb.onReadyForServerCompletion('p1', 'tx');
  assert.equal(r.start(), false, 'still locked while confirming');
  await tick();
  assert.deepEqual(r.seen, ['confirming', 'done']);
  assert.equal(r.wallets.length, 1);
  assert.equal(r.start(), true, 'free again after it is done');
});

test('A16 cancel and failure before money moved free the lock', async () => {
  const r = rig();
  r.start(); r.wallets[0].cb.onCancel('p1');
  assert.equal(r.start(), true);
  r.wallets[1].cb.onError(new Error('x'), { identifier: 'p2' });
  assert.deepEqual(r.seen, ['cancel', 'fail']);
  assert.equal(r.flow.busy(), false);
});

test('A17 once there is a tx it is never called failed, and it is retried until the server has it', async () => {
  let up = false;
  const r = rig({ complete: async () => { if (!up) throw new Error('500'); return { ok: true }; } });
  r.start('reminders');
  r.wallets[0].cb.onReadyForServerCompletion('p1', 'tx');
  await tick();
  r.wallets[0].cb.onError(new Error('late'));
  r.wallets[0].cb.onCancel('p1');
  assert.deepEqual(r.seen, ['confirming', 'queued']);
  assert.equal(r.flow.pending('reminders', 'u'), true);
  assert.equal(r.start('reminders'), false, 'no second unlock while the first is on its way');
  assert.equal(r.box.items.length, 1, 'kept for the next visit');
  up = true; r.waits.shift()(); await tick();
  assert.deepEqual(r.seen, ['confirming', 'queued', 'done']);
  assert.equal(r.box.items.length, 0);
  assert.equal(r.flow.pending('reminders', 'u'), false);
});

test('A17 server answered 202 queued counts as not there yet', async () => {
  let n = 0;
  const r = rig({ complete: async () => (++n === 1 ? { ok: true, queued: true } : { ok: true }) });
  r.start(); r.wallets[0].cb.onReadyForServerCompletion('p1', 'tx'); await tick();
  assert.deepEqual(r.seen, ['confirming', 'queued']);
  r.waits.shift()(); await tick();
  assert.equal(r.seen.at(-1), 'done');
});

test('A17 wallet error that carries a tx is a payment, not a failure', async () => {
  const r = rig();
  r.start(); r.wallets[0].cb.onError(new Error('x'), { identifier: 'p1', transaction: { txid: 'tx' } }); await tick();
  assert.deepEqual(r.seen, ['confirming', 'done']);
});

test('approve is retried when the answer is lost, refused at once on 4xx', async () => {
  let n = 0;
  const r = rig({ approve: async () => { if (++n < 2) throw new Error('net'); } });
  r.start(); r.wallets[0].cb.onReadyForServerApproval('p1'); await tick(); r.waits.shift()(); await tick();
  assert.equal(n, 2); assert.deepEqual(r.seen, []);
  const q = rig({ approve: async () => { throw Object.assign(new Error('no'), { status: 400 }); } });
  q.start(); q.wallets[0].cb.onReadyForServerApproval('p1'); await tick();
  assert.deepEqual(q.seen, ['fail']);
});

test('resume finishes only this account, drops old ones', async () => {
  const done = [];
  const r = rig({ complete: async (id) => { done.push(id); return { ok: true }; }, items: [{ id: 'a', txid: 't', type: 'listing', uid: 'u', at: 1000 }, { id: 'b', txid: 't', type: 'listing', uid: 'other', at: 1000 }, { id: 'c', txid: 't', type: 'listing', uid: 'u', at: 1000 - MAX_AGE - 1 }] });
  r.flow.resume('u', r.on); await tick();
  assert.deepEqual(done, ['a']);
  assert.deepEqual(r.box.items.map((x) => x.id), ['b']);
});

test('A24 money sent and not saved yet: the same thing is never paid for again, also after a reload', async () => {
  for (const type of ['listing', 'reminders']) {
    const r = rig({ complete: async () => { throw new Error('500'); }, items: [{ id: 'a', txid: 't', type, uid: 'u', at: 1000 }] });
    assert.equal(r.start(type), false, type);
    assert.equal(r.wallets.length, 0);
    const other = rig({ items: [{ id: 'a', txid: 't', type, uid: 'other', at: 1000 }] });
    assert.equal(other.start(type), true, "someone else's payment does not lock mine");
  }
});

test('A24 while the app is open the server keeps being told, so the lock always opens', async () => {
  let up = false;
  const r = rig({ complete: async () => { if (!up) throw new Error('500'); return { ok: true }; } });
  r.start(); r.wallets[0].cb.onReadyForServerCompletion('p1', 'tx'); await tick();
  for (let k = 0; k < 30; k++) { r.waits.shift()(); await tick(); }
  assert.equal(r.start(), false);
  up = true; r.waits.shift()(); await tick();
  assert.equal(r.start(), true);
});

test('A24 a sent payment only the wallet remembers is kept like our own; an unsent one is not', async () => {
  const r = rig();
  assert.equal(r.flow.adopt({ identifier: 'w', metadata: { type: 'listing' }, transaction: { txid: 'tx' } }, 'u'), true);
  assert.equal(r.flow.adopt({ identifier: 'w', metadata: { type: 'listing' }, transaction: { txid: 'tx' } }, 'u'), true);
  assert.deepEqual(r.box.items.map((x) => x.id), ['w']);
  assert.equal(r.start(), false);
  assert.equal(r.flow.adopt({ identifier: 'n', metadata: { type: 'listing' }, transaction: null }, 'u'), false);
  r.flow.resume('u', r.on); await tick();
  assert.deepEqual(r.seen, ['done']);
  assert.equal(r.start(), true);
});
