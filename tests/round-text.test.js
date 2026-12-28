// Words and order of the poster screens (B10-B13).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/core/round-text.js';
import { validateRound, COLORS } from '../public/core/rounds.js';

const KST = -540, now = Date.UTC(2026, 11, 29, 3); // Dec 29, 12:00 in Seoul
const H = 3600000, r = (o) => ({ id: 'r-1', prompt: 'Name it', details: '', prize: 5, color: COLORS[0], closes: now + 50 * H, host: 'sample_mira', count: 6, stage: 'open', role: null, mine: null, ...o });

test('B10 words on a poster', () => {
  assert.equal(T.leftOf(r({ closes: now + H }), now, KST).text, 'Closes today');
  assert.equal(T.leftOf(r({ closes: now + H }), now, KST).hot, true);
  assert.deepEqual(T.leftOf(r(), now, KST), { text: '2 days left', hot: false });
  assert.equal(T.leftOf(r({ closes: now + 13 * H }), now, KST).text, '1 day left'); // past midnight there
  assert.equal(T.leftOf(r({ closes: now - 1 }), now, KST).text, 'Closed Dec 29');
  assert.equal(T.prizeLine(0), 'For fun, no prize');
  assert.equal(T.prizeLine(1000), '1,000 Pi prize');
  assert.deepEqual([0, 1, 1204].map(T.entriesText), ['No entries yet', '1 entry', '1,204 entries']);
});
test('B10 start size follows the length, long ones start smaller', () => {
  assert.deepEqual([20, 30, 40, 60, 80].map((n) => T.promptSize('x'.repeat(n))), [72, 62, 58, 52, 44]);
});
test('B11 order: soonest first, mine last, the one just opened on top', () => {
  const list = [r({ id: 'c', closes: now + 9 * H }), r({ id: 'mine', closes: now + H, mine: { id: 'e', text: 'x' } }), r({ id: 'host', closes: now + 2 * H, role: 'host' }), r({ id: 'a', closes: now + 3 * H }), r({ id: 'gone', closes: now - 1 })];
  assert.deepEqual(T.homeOrder(list, now).map((x) => x.id), ['a', 'c', 'mine', 'host']);
  assert.equal(T.homeOrder(list, now, { first: 'host' })[0].id, 'host');
});
test('B11 what someone is looking at does not move under them; new ones come after', () => {
  const list = [r({ id: 'a', mine: { id: 'e', text: 'x' } }), r({ id: 'b', closes: now + 60 * H }), r({ id: 'new', closes: now + H })];
  assert.deepEqual(T.homeOrder(list, now, { keep: ['a', 'gone', 'b'] }).map((x) => x.id), ['a', 'b', 'new']);
});
test('B12 a fresh contest closes 7 days from now at 21:00 and is valid', () => {
  const at = T.defaultCloses(now), d = new Date(at);
  assert.equal(d.getHours(), 21); assert.equal(d.getMinutes(), 0);
  const days = Math.round((at - new Date(now).setHours(21, 0, 0, 0)) / 86400000);
  assert.equal(days, 7);
  const draft = T.newDraft(now, []);
  assert.deepEqual(Object.keys(validateRound(draft, now).errors), ['prompt']);
});
test('B12 color differs from the contest on top; a kept draft with a time gone by gets a new time', () => {
  assert.notEqual(T.newDraft(now, [r({ color: COLORS[0] })]).color, COLORS[0]);
  const old = { prompt: 'Keep me', details: 'd', prize: 3, color: COLORS[2], closes: now - H };
  const d = T.reviveDraft(old, now, []);
  assert.equal(d.prompt, 'Keep me'); assert.equal(d.prize, 3); assert.equal(d.closes, T.defaultCloses(now));
  assert.equal(T.reviveDraft({ ...old, closes: now + 5 * H }, now, []).closes, now + 5 * H);
  assert.equal(T.reviveDraft('broken', now, []).prompt, '');
});
test('B12 prize steps stay whole and inside the limits', () => {
  assert.equal(T.stepPrize(0, -1), 0); assert.equal(T.stepPrize(1, 1), 2); assert.equal(T.stepPrize(100000, 1), 100000);
});
test('B13 one line: breaks become spaces, too long is cut, half a character never stays', () => {
  assert.equal(T.oneLine('a\nb\r\nc', 80), 'a b c');
  assert.equal(T.oneLine('x'.repeat(90), 80).length, 80);
  assert.equal(T.oneLine('x'.repeat(79) + '😀', 80), 'x'.repeat(79));
});

const D = 24 * H, won = (o) => r({ role: 'winner', stage: 'sent', closes: now - 3 * D, mine: { id: 'e', text: 'Cart Blanche' }, picked: { entryId: 'e', at: now - 2 * D, text: 'Cart Blanche', username: 'sample_leo' }, sentAt: now - H, ...o });
test('B17 the prize I wait for: said sent first, then where to send, then waiting; oldest first; for fun never', () => {
  const l = [won({ id: 'w', stage: 'sending' }), won({ id: 'a', stage: 'address' }), won({ id: 's2' }), won({ id: 's1', picked: { at: now - 5 * D, text: 'x' } }), won({ id: 'f', stage: 'done', prize: 0 }), won({ id: 'h', role: 'host' }), won({ id: 'g', stage: 'received' })];
  const order = []; for (let k = l; k.length;) { const f = T.frontRound(k); if (!f) break; order.push(f.id); k = k.filter((x) => x !== f); }
  assert.deepEqual(order, ['s1', 's2', 'a', 'w']);
});
test('B17 what the winner and the host read', () => {
  const w = T.winnerAsk(won(), now); assert.equal(w.ask, 'Did 5 Pi arrive from sample_mira?'); assert.match(w.sub, /^Marked sent .*\d\.$/); assert.deepEqual([w.first[1], w.more[1]], ['I got my 5 Pi', 'Not yet']);
  assert.equal(T.winnerAsk(won({ stage: 'address' }), now).ask, 'Tell sample_mira where to send 5 Pi');
  assert.equal(T.winnerAsk(won({ stage: 'received' }), now), null);
  assert.equal(T.hostAsk(won({ stage: 'address' }), now).first, undefined, 'no address yet: nothing to press');
  assert.equal(T.hostAsk(won({ stage: 'sending' }), now).ask, 'Send 5 Pi to sample_leo');
  assert.equal(T.hostAsk(won({ stage: 'notyet' }), now).ask, 'The winner hasn’t received it yet');
});
test('B18 the mark: received only by the winner; everything in between is just not confirmed', () => {
  assert.deepEqual(T.stampOf(won({ stage: 'received', receivedAt: Date.UTC(2027, 0, 9, 3) }), true), { ok: true, title: '5 Pi received', text: 'From sample_mira. The winner confirmed it Jan 9' });
  for (const s of ['address', 'sending', 'sent', 'notyet', 'unconfirmed']) assert.equal(T.stampOf(won({ stage: s })).title, '5 Pi not confirmed', s);
  assert.equal(T.stampOf(won({ stage: 'unconfirmed', sentAt: null })).text, 'Not marked sent yet. Waiting for the winner.');
  assert.equal(T.stampOf(won({ stage: 'done', prize: 0 })), null);
  assert.equal(T.pickingText(r({ closes: now - 6 * D }), now), 'Being picked'); assert.equal(T.pickingText(r({ closes: now - 7 * D }), now), 'Waiting for the host to pick');
});
test('B19 Mine: my turn first (winner before host), then waiting, open, done; every row has words', () => {
  const all = [];
  for (const [role, stages] of [['host', { picking: 'pick', empty: null, address: null, sending: 'send', sent: null, notyet: null, received: null, done: null, open: null, hidden: null }], ['winner', { address: 'address', sending: null, sent: 'answer', notyet: null, received: null, done: null }], ['entrant', { open: null, picking: null, unconfirmed: null, received: null, done: null, hidden: null }]])
    for (const [stage, todo] of Object.entries(stages)) all.push(won({ id: `${role}-${stage}`, role, stage, todo, prize: stage === 'done' ? 0 : 5, receivedAt: stage === 'received' ? now : null, closes: stage === 'open' ? now + D : now - 3 * D }));
  const g = T.mineGroups(all, now), ids = (k) => g[k].map((x) => x.id).sort();
  assert.deepEqual(g.todo.map((x) => x.role), ['winner', 'winner', 'host', 'host']);
  assert.deepEqual(ids('waiting'), ['entrant-picking', 'host-address', 'host-notyet', 'host-sent', 'winner-notyet', 'winner-sending']);
  assert.deepEqual(ids('open'), ['entrant-open', 'host-open']);
  assert.equal(Object.values(g).flat().length, all.length);
  for (const x of all) { const t = x.todo ? T.todoCard(x) : T.mineRow(x, now, KST); assert.ok(!/undefined|null|NaN/.test(JSON.stringify(t)), `${x.id} ${JSON.stringify(t)}`); }
  assert.equal(T.mineRow(all.find((x) => x.id === 'winner-done'), now).sub, 'You won · For fun');
  assert.equal(T.mineRow(all.find((x) => x.id === 'entrant-unconfirmed'), now).sub, 'Not picked · See the winner');
});

test('B25 Reviews show once a line is picked, or after seven days without a pick', () => {
  const at = Date.UTC(2027, 0, 20), day = 86400000, r = (days, picked = null) => ({ closes: at - days * day, picked });
  assert.equal(T.reviewsShown(r(0, { entryId: 'e' }), at), true);
  assert.equal(T.reviewsShown(r(6.9), at), false); assert.equal(T.reviewsShown(r(7), at), true);
});

test('B26 a list row says the same as the contest it opens', () => {
  const at = Date.UTC(2027, 0, 20), day = 86400000, r = (days) => ({ closes: at - days * day, count: 4, picked: null });
  assert.match(T.unpickedText(r(2), at), /^Closed Jan 1[78] · 4 entries$/);
  assert.match(T.unpickedText(r(8), at), /^Closed Jan 1[12] · Waiting for the host to pick$/);
});
