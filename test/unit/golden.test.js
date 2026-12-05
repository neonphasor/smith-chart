// Exact-output regression test for the export path: a fixed network and load
// are swept and written as S1P/S2P, and the text must match the committed
// fixtures byte for byte. If you change the math on purpose, regenerate with
//   UPDATE_FIXTURES=1 npm test
// and review the fixture diff in the PR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeS11Sweep, computeS2PSweep, sweepFrequencies } from '../../js/smith/rf/network.js';
import { loadZAtFreq, parseTouchstone, toS1P, toS2P } from '../../js/smith/rf/touchstone.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const DATE = new Date('2026-01-01T00:00:00Z');
const Z0 = 50, FD = 2.4e9;
const NETWORK = [
  { id: 'sC', dv: -0.8 }, { id: 'pL', dv: -0.6 }, { id: 'line', theta: 0.45, zc: 65, eeff: 2.2 },
  { id: 'tpo', dv: 0.5, zc: 40, eeff: 1 }, { id: 'sR', dv: 0.05 }, { id: 'pC', dv: 0.3 },
];

function check(name, text) {
  const file = path.join(dir, name);
  if (process.env.UPDATE_FIXTURES) fs.writeFileSync(file, text);
  assert.equal(text, fs.readFileSync(file, 'utf8'), name + ' differs from the committed fixture');
}

test('S1P export of a fixed network and load (linear sweep)', () => {
  const freqs = sweepFrequencies(0.1e9, 5e9, FD, null);
  const load = { re: 0.4, im: -0.9 };
  check('network.s1p', toS1P(computeS11Sweep(freqs, () => load, NETWORK, FD, Z0), Z0, DATE));
});

test('S2P export of the same network (network alone)', () => {
  const freqs = sweepFrequencies(0.1e9, 5e9, FD, null);
  check('network.s2p', toS2P(computeS2PSweep(freqs, NETWORK, FD, Z0), Z0, DATE));
});

test('S1P export with a measured load renormalised from 75 Ω', () => {
  const measured = parseTouchstone(fs.readFileSync(path.join(dir, 'measured-75ohm.s1p'), 'utf8'), 1);
  const freqs = sweepFrequencies(0, NaN, FD, measured.data);
  const at = (f) => loadZAtFreq(f, measured.data, 0, measured.z0, Z0, null);
  check('measured-matched.s1p', toS1P(computeS11Sweep(freqs, at, NETWORK, FD, Z0), Z0, DATE));
});
