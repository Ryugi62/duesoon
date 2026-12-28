import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../public/core/domain.js';

const KST = -540;
const now = Date.UTC(2026, 11, 26, 0, 0); // Dec 26 09:00 KST
const c = (o) => ({ id: 'x', name: 'X', kind: 'hackathon', due: '2027-01-30', timeKnown: false, prizeUsd: 0, src: 'Devpost', url: 'https://a.devpost.com', ...o });

test('A1 sections, pi max 2, closed hidden', () => {
  const list = [
    c({ id: 'p1', pi: true, due: '2027-01-06T16:59' }), c({ id: 'p2', pi: true, due: '2027-02-01' }), c({ id: 'p3', pi: true, due: '2026-12-28' }),
    c({ id: 'w', due: '2026-12-31' }), c({ id: 'm', due: '2027-01-20' }), c({ id: 'l', due: '2027-04-01' }), c({ id: 'old', due: '2026-12-20' }),
  ];
  const s = D.buildSections(list, now, {}, KST);
  assert.deepEqual(s.map((x) => x.key), ['pi', 'week', 'month', 'later']);
  assert.deepEqual(s[0].items.map((x) => x.id), ['p3', 'p1']);
  assert.deepEqual(s[1].items.map((x) => x.id), ['w']);
  assert.ok(s[3].items.some((x) => x.id === 'p2'));
  assert.ok(!s.flatMap((x) => x.items).some((x) => x.id === 'old'));
});

test('A2 days left and hot', () => {
  assert.equal(D.daysLeft(c({ due: '2026-12-26' }), now, KST), 0);
  assert.equal(D.leftText(0), 'Closes today');
  assert.equal(D.leftText(1), '1 day left');
  assert.equal(D.leftText(5), '5 days left');
  assert.equal(D.daysLeft(c({ due: '2026-12-27' }), now, KST), 1);
  assert.ok(D.isHot(3) && !D.isHot(4));
  assert.equal(D.daysLeft(c({ due: '2026-12-25' }), now, KST), -1);
  assert.equal(D.daysLeft(c({ due: '2026-12-26T08:00', timeKnown: true }), now, KST), -1);
});

test('A3 subline drops prize when none and source when narrow', () => {
  assert.equal(D.sublineParts(c({}), now, false, KST).length, 2);
  const p = D.sublineParts(c({ prizeUsd: 25000 }), now, true, KST);
  assert.deepEqual(p.map((x) => x.text), ['35 days left', '$25,000']);
});

test('A6 reminder quota', () => {
  const s = { saved: {}, reminders: { a: 1, b: 3, c: 1 } };
  assert.equal(D.canTurnOnReminder(s, now, KST), false);
  assert.equal(D.canTurnOnReminder({ ...s, unlimited: true }, now, KST), true);
  assert.equal(D.canTurnOnReminder({ reminders: { a: 1 } }, now, KST), true);
});

test('A13 a contest closing today cannot hold a reminder', () => {
  const today = c({ id: 't', due: '2026-12-26' }), old = c({ id: 'o', due: '2026-12-20' }), next = c({ id: 'n', due: '2026-12-27' });
  assert.equal(D.canRemind(today, now, KST), false);
  assert.equal(D.canRemind(old, now, KST), false);
  assert.equal(D.canRemind(next, now, KST), true);
  // reminders whose day has come (or gone) give their free slot back
  const s = { saved: { t: today, o: old, n: next }, reminders: { t: 1, o: 3, n: 1 } };
  assert.equal(D.remindersOn(s, now, KST), 1);
  assert.equal(D.canTurnOnReminder(s, now, KST), true);
  assert.equal(D.savedText(today, 0, now, KST), 'Closes today, too late for a reminder');
  assert.equal(D.savedText(today, 1, now, KST), 'Closes today');
  assert.equal(D.savedText(next, 1, now, KST), 'Reminder 1 day before');
  assert.equal(D.savedText(next, 0, now, KST), 'Reminder off');
});

test('A7 review only after close; stars required', () => {
  assert.equal(D.canReview(c({ due: '2026-12-20' }), now), true);
  assert.equal(D.canReview(c({ due: '2027-01-20' }), now), false);
  assert.equal(D.validateReview({ stars: 0, paid: 'yes', replied: 'na' }).ok, false);
  assert.equal(D.validateReview({ stars: 4, paid: 'yes', replied: 'na', text: '' }).ok, true);
  assert.equal(D.validateReview({ stars: 4, paid: 'yes', replied: 'na', text: 'a'.repeat(501) }).ok, false);
});

test('A8 one review per uid', () => {
  let l = D.upsertReview([], { uid: 'u', stars: 2 });
  l = D.upsertReview(l, { uid: 'v', stars: 5 });
  l = D.upsertReview(l, { uid: 'u', stars: 4 });
  assert.equal(l.length, 2);
  assert.equal(l.find((r) => r.uid === 'u').stars, 4);
  const s = D.reviewSummary([{ stars: 5, paid: 'yes' }, { stars: 4, paid: 'no' }, { stars: 4, paid: 'na' }]);
  assert.deepEqual(s, { count: 3, avg: 4.3, paid: 1, decided: 2 });
});

test('A9 post validation', () => {
  const ok = { title: 'Open Grants', url: 'https://example.org/g', deadline: '2027-01-18T14:59:00.000Z', kind: 'grant', prize: 'Up to $10,000' };
  assert.equal(D.validatePost(ok, now).ok, true);
  assert.ok(D.validatePost({ ...ok, url: 'http://x' }, now).errors.url);
  assert.ok(D.validatePost({ ...ok, deadline: '2026-01-01T00:00:00Z' }, now).errors.deadline);
  assert.ok(D.validatePost({ ...ok, title: '' }, now).errors.title);
  const l = D.listingFromDraft(ok, 'h1');
  assert.equal(l.due, '2027-01-18T23:59');
  assert.equal(l.src, 'example.org');
  assert.equal(D.deadlineMs(l), Date.parse(ok.deadline) - 0);
});

test('A12 filters and empty text', () => {
  const list = [c({ id: 'g', kind: 'grant', prizeUsd: 5000 }), c({ id: 'h', prizeUsd: 20000 })];
  assert.equal(D.buildSections(list, now, { kind: 'grant', big: true }, KST).length, 0);
  assert.equal(D.emptyFilterText({ kind: 'grant', big: true }), 'No grants over $10k right now');
  assert.equal(D.buildSections(list, now, { big: true }, KST)[0].items[0].id, 'h');
});

test('state ops and inverse', () => {
  const s0 = { saved: { a: { id: 'a' } }, reminders: { a: 3 } };
  const op = { type: 'unsave', id: 'a' };
  const s1 = D.applyOp(s0, op);
  assert.deepEqual(s1.saved, {});
  const back = D.applyAny(s1, D.inverseOp(s0, op));
  assert.deepEqual(back.saved, s0.saved);
  assert.deepEqual(back.reminders, s0.reminders);
});

test('misc text', () => {
  assert.equal(D.shortTx('7f3a0000000000c91e'), '7f3a…c91e');
  assert.equal(D.tzLabel(-540), 'GMT+9');
  assert.equal(D.initials('kim_tae'), 'KT');
  assert.equal(D.initials('pioneer_kim'), 'PK');
  assert.equal(D.initials('ana'), 'AN');
});

test('A18 past sections: reviewed by newest review, then by closing date; search and filters', () => {
  const now = Date.UTC(2026, 11, 26);
  const c = (id, due, x = {}) => ({ id, name: id, kind: 'hackathon', due, src: 'Unstop', ...x });
  const list = [c('a', '2026-12-01'), c('b', '2026-12-20'), c('z', '2026-12-10'), c('open', '2027-01-20'), c('g', '2026-12-02', { kind: 'contest', src: 'Devpost' })];
  const sum = { a: { count: 1, avg: 4, paid: 0, decided: 0, last: 5 }, z: { count: 2, avg: 4.5, paid: 1, decided: 1, last: 9 } };
  const ids = (s) => s.map((x) => [x.title, x.items.map((i) => i.id)]);
  assert.deepEqual(ids(D.pastSections(list, now, {}, '', sum)), [['Reviewed', ['z', 'a']], ['No reviews yet', ['b', 'g']]]);
  assert.deepEqual(ids(D.pastSections(list, now, {}, ' DEVP ', sum)), [['No reviews yet', ['g']]]);
  assert.deepEqual(ids(D.pastSections(list, now, {}, '', {}))[0][0], 'No reviews yet');
  assert.deepEqual(ids(D.pastSections(list, now, {}, '', null))[0][0], 'Closed');
  assert.deepEqual(D.pastSections(list, now, { kind: 'grant' }, '', sum), []);
  assert.deepEqual(D.pastParts(list[2], sum.z, false), ['★ 4.5', '2 reviews', '1 of 1 paid on time']);
  assert.deepEqual(D.pastParts(list[0], sum.a, false), ['★ 4.0', '1 review']);
  assert.deepEqual(D.pastParts(list[2], sum.z, true), ['★ 4.5', '2 reviews']);
  assert.equal(D.emptyPastText({ kind: 'grant' }), 'No past grants yet');
  assert.equal(D.emptyPastText({ kind: 'all', big: true }), 'No past contests over $10k yet');
});

test('A19 review bar says what is missing', () => {
  assert.equal(D.reviewBarText({}), 'Still needed: stars, prizes, replies');
  assert.equal(D.reviewBarText({ stars: 3, paid: 'yes' }), 'Still needed: replies');
  assert.match(D.reviewBarText({ stars: 3, paid: 'yes', replied: 'na' }), /^One review per/);
  assert.equal(D.reviewBarText({ stars: 3, paid: 'yes', replied: 'na' }, true), 'You reviewed this before. Posting replaces it.');
  assert.equal(D.reviewBarText({ stars: 3 }, true), 'Still needed: prizes, replies');
});

test('same-day contests keep their order after Undo', () => {
  const a = { id: '1', name: 'A', due: '2027-01-01' }, b = { id: '2', name: 'B', due: '2027-01-01' };
  assert.deepEqual([b, a].sort(D.bySoonest), [a, b]);
});

test('B24 the bar names the one prize of a contest held here', () => {
  assert.equal(D.reviewBarText({ replied: 'na' }, false, 'prize'), 'Still needed: stars, prize');
  assert.equal(D.reviewBarText({ paid: 'na', replied: 'na' }, false, 'prize'), 'Still needed: stars');
});
