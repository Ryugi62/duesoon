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
