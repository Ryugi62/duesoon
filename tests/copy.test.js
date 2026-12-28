// A25: the app only says what our server or list can back up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as D from '../public/core/domain.js';
import { OUTSIDE, outsideAt } from '../public/core/switches.js';

const root = new URL('..', import.meta.url).pathname;
const files = ['public', 'api', 'lib', 'scripts', 'tests'].flatMap((d) => readdirSync(join(root, d), { recursive: true }).map((f) => join(d, f)))
  .concat('README.md', 'SPEC.md', 'package.json').filter((f) => /\.(js|py|html|css|md|sh)$|package\.json$/.test(f) && !/data\.js$/.test(f));
// Written with a gap so this file does not match itself.
const UNTRUE = ['verified ~pioneer', 'added ~daily', 'past ~entrant', 'world~wide', 'real ~people', 'k~yc', 'not_~verified', 'in ~seconds'].map((w) => w.replace('~', ''));

test('A25 no claim we cannot check, anywhere in the code', () => {
  const hits = files.flatMap((f) => { const t = readFileSync(join(root, f), 'utf8').toLowerCase(); return UNTRUE.filter((w) => t.includes(w)).map((w) => `${f}: ${w}`); });
  assert.deepEqual(hits, []);
});
test('A25 ready review bar says one per Pi account', () => {
  assert.equal(D.reviewBarText({ stars: 3, paid: 'yes', replied: 'na' }), 'One review per Pi account. You can edit it later.');
});

test('C1 contests on other sites: off, and no address turns them on at the real site', () => {
  assert.equal(OUTSIDE, false);
  const at = (hostname, search) => outsideAt({ hostname, search });
  for (const h of ['duesoon-radar.vercel.app', 'duesoon.pinet.com', 'localhost.example.org']) assert.equal(at(h, '?demo=1&elsewhere=1'), false, h);
  assert.equal(at('localhost', '?demo=1'), false);
  assert.equal(at('localhost', '?demo=1&elsewhere=1'), true);
});
test('C3 what people read before opening the app is about one-line contests only', () => {
  const OLD = ['deadline', 'reminder', 'hackathon', 'saved contest', 'devpost', 'listing or'];
  for (const f of ['public/index.html', 'public/privacy.html', 'public/terms.html', 'README.md', 'package.json']) {
    const t = readFileSync(join(root, f), 'utf8').toLowerCase();
    assert.deepEqual(OLD.filter((w) => t.includes(w)), [], f);
  }
});
