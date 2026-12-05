import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  touchstoneComplex, inferPorts, parseTouchstone, interpolateSParam, loadZAtFreq, toS1P, toS2P,
} from '../../js/smith/rf/touchstone.js';
import { close, closeC } from './helpers.js';

test('number formats: RI, MA, DB', () => {
  closeC(touchstoneComplex(0.3, -0.4, 'RI'), { re: 0.3, im: -0.4 });
  closeC(touchstoneComplex(0.5, 90, 'MA'), { re: 0, im: 0.5 }, 1e-12);
  closeC(touchstoneComplex(-6.0206, 180, 'DB'), { re: -0.5, im: 0 }, 1e-4);
});

test('1-port file: units, reference impedance, comments', () => {
  const r = parseTouchstone([
    '! a comment',
    '# MHz S MA R 75',
    '100 0.5 0   ! inline comment',
    '200 0.5 90',
  ].join('\n'), 1);
  assert.equal(r.nPorts, 1);
  assert.equal(r.z0, 75);
  assert.deepEqual(r.data.map((d) => d.f), [100e6, 200e6]);
  closeC(r.data[1].diag[0], { re: 0, im: 0.5 }, 1e-12);
});

test('defaults per the spec: GHz, MA, 50 Ω', () => {
  const r = parseTouchstone('# \n1 0.2 0\n', 1);
  assert.equal(r.data[0].f, 1e9);
  assert.equal(r.z0, 50);
  closeC(r.data[0].diag[0], { re: 0.2, im: 0 });
});

test('2-port column order S11 S21 S12 S22 picks S22 for port 2', () => {
  const r = parseTouchstone('# GHz S RI R 50\n1  0.11 0.12  0.21 0.22  0.31 0.32  0.41 0.42\n', 2);
  closeC(r.data[0].diag[0], { re: 0.11, im: 0.12 });
  closeC(r.data[0].diag[1], { re: 0.41, im: 0.42 });
});

test('3-port file wrapped over several lines (row-major)', () => {
  const row = (k) => [0, 1, 2].map((j) => `${k}${j}.5 0`).join(' ');
  const text = '# Hz S RI R 50\n1e9 ' + row(1) + '\n' + row(2) + '\n' + row(3) + '\n';
  const r = parseTouchstone(text, 3);
  assert.equal(r.nPorts, 3);
  assert.deepEqual(r.data[0].diag.map((c) => c.re), [10.5, 21.5, 32.5]);
});

test('port count inferred when there is no extension hint', () => {
  assert.equal(inferPorts([1, 0.1, 0.2, 2, 0.1, 0.2]), 1);
  const twoPort = [1, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(inferPorts(twoPort), 2);
  assert.equal(parseTouchstone('[Number of Ports] 2\n# GHz S RI R 50\n' + twoPort.join(' '), 0).nPorts, 2);
  assert.equal(parseTouchstone('not a touchstone file', 0).nPorts, 0);
});

test('data is sorted by frequency', () => {
  const r = parseTouchstone('# GHz S RI\n2 0.2 0\n1 0.1 0\n', 1);
  assert.deepEqual(r.data.map((d) => d.f), [1e9, 2e9]);
});

test('interpolation is linear in re/im and clamps outside the data', () => {
  const data = [{ f: 1, diag: [{ re: 0, im: 0 }] }, { f: 3, diag: [{ re: 1, im: -1 }] }];
  closeC(interpolateSParam(data, 0, 2), { re: 0.5, im: -0.5 });
  closeC(interpolateSParam(data, 0, 0), { re: 0, im: 0 });
  closeC(interpolateSParam(data, 0, 9), { re: 1, im: -1 });
  assert.equal(interpolateSParam(null, 0, 1), null);
});

test('load impedance from S-parameters is renormalised to the chart Z0', () => {
  // Γ = 1/3 in a 50 Ω file → 100 Ω → z = 2 at Z0 = 50, z = 1 at Z0 = 100
  const data = [{ f: 1e9, diag: [{ re: 1 / 3, im: 0 }] }];
  closeC(loadZAtFreq(1e9, data, 0, 50, 50, null), { re: 2, im: 0 }, 1e-12);
  closeC(loadZAtFreq(1e9, data, 0, 50, 100, null), { re: 1, im: 0 }, 1e-12);
  // no file → the fixed load
  assert.deepEqual(loadZAtFreq(1e9, null, 0, 50, 50, { re: 0.5, im: -0.6 }), { re: 0.5, im: -0.6 });
});

test('S1P and S2P writers round-trip through the parser', () => {
  const date = new Date('2026-01-01T00:00:00Z');
  const sweep = [
    { f: 1e9, s11: { re: 0.1, im: -0.2 }, s21: { re: 0.9, im: 0.1 }, s12: { re: 0.9, im: 0.1 }, s22: { re: -0.3, im: 0.05 } },
    { f: 2e9, s11: { re: 0.15, im: -0.25 }, s21: { re: 0.8, im: 0.2 }, s12: { re: 0.8, im: 0.2 }, s22: { re: -0.35, im: 0.1 } },
  ];
  const s1 = toS1P(sweep, 50, date);
  assert.match(s1, /^! 2026-01-01T00:00:00.000Z$/m);
  const r1 = parseTouchstone(s1, 1);
  assert.equal(r1.data.length, 2);
  closeC(r1.data[1].diag[0], sweep[1].s11, 1e-6);
  const r2 = parseTouchstone(toS2P(sweep, 75, date), 2);
  assert.equal(r2.z0, 75);
  closeC(r2.data[0].diag[1], sweep[0].s22, 1e-6);
  close(r2.data[1].f, 2e9, 0);
});

// ---- Known bugs, pinned so the fix is a deliberate, visible change ----
test('KNOWN BUG: a noise-parameter block after 2-port data is read as S-data', () => {
  const text = [
    '# GHz S RI R 50',
    '1 0.1 0 0.9 0 0.9 0 0.2 0',
    '2 0.1 0 0.9 0 0.9 0 0.2 0',
    '! noise parameters: f NFmin |Γopt| ∠Γopt Rn',
    '1 0.5 0.3 40 0.2',
    '2 0.6 0.3 50 0.2',
  ].join('\n');
  const r = parseTouchstone(text, 2);
  assert.equal(r.data.length, 3, 'today the 10 noise numbers become a bogus third record');
});
