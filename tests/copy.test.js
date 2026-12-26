// A25: the app only says what our server or list can back up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as D from '../public/core/domain.js';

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
