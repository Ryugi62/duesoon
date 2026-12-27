import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../public/core/domain.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const server = JSON.parse(read('../lib/contests.json'));

test('Pi Next shows the whole prize pool as the official page says, and stays in $10k+', () => {
  const pi = server.contests.find((c) => c.id === 'opp-11127');
  assert.equal(D.prizeText(pi), '200,000 USDT total');
  assert.ok(pi.prizeUsd >= 10000);
});

test('app and server carry the same list', () => {
  const app = JSON.parse(read('../public/data.js').replace(/^window\.DUESOON_DATA=/, '').replace(/;\s*$/, ''));
  assert.deepEqual(app, server);
});
