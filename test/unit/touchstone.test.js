import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  touchstoneComplex, inferPorts, parseTouchstone, interpolateSParam, loadZAtFreq, toS1P, toS2P, freqOutOfRange,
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

// Regression: the noise block of an amplifier .s2p used to be read as extra
// S-parameter records.
test('a v1 2-port noise-parameter block ends the network data', () => {
  const text = [
    '# GHz S RI R 50',
    '1 0.1 0 0.9 0 0.9 0 0.2 0',
    '2 0.15 0 0.9 0 0.9 0 0.25 0',
    '! noise parameters: f NFmin |Γopt| ∠Γopt Rn',
    '1 0.5 0.3 40 0.2',
    '2 0.6 0.3 50 0.2',
  ].join('\n');
  const r = parseTouchstone(text, 2);
  assert.deepEqual(r.data.map((d) => d.f), [1e9, 2e9]);
  closeC(r.data[1].diag[1], { re: 0.25, im: 0 });
});

test('a v2.0 [Noise Data] section ends the network data', () => {
  const text = [
    '[Version] 2.0', '# GHz S RI R 50', '[Number of Ports] 2', '[Two-Port Data Order] 12_21',
    '[Number of Frequencies] 1', '[Network Data]',
    '1 0.1 0 0.9 0 0.9 0 0.2 0',
    '[Noise Data]', '1 0.5 0.3 40 0.2', '[End]',
  ].join('\n');
  const r = parseTouchstone(text, 0);
  assert.equal(r.nPorts, 2);
  assert.equal(r.data.length, 1);
  closeC(r.data[0].diag[1], { re: 0.2, im: 0 });
});

// Regression: Y- and Z-parameter files used to be read as if they were S.
test('1-port Z and Y files are converted to S (v1 values are normalized to R)', () => {
  // z = 2 → Γ = 1/3 ; y = 0.5 → z = 2 → Γ = 1/3
  closeC(parseTouchstone('# GHz Z RI R 50\n1 2 0\n', 1).data[0].diag[0], { re: 1 / 3, im: 0 }, 1e-12);
  closeC(parseTouchstone('# GHz Y RI R 50\n1 0.5 0\n', 1).data[0].diag[0], { re: 1 / 3, im: 0 }, 1e-12);
  // z = j1 → Γ = j
  closeC(parseTouchstone('# GHz Z RI R 50\n1 0 1\n', 1).data[0].diag[0], { re: 0, im: 1 }, 1e-12);
  assert.equal(parseTouchstone('# GHz Z RI R 50\n1 2 0\n', 1).param, 'Z');
});

test('v2.0 Z and Y values are in ohms / siemens, not normalized', () => {
  const z = parseTouchstone('[Version] 2.0\n# GHz Z RI R 50\n[Number of Ports] 1\n[Network Data]\n1 100 0\n[End]\n', 0);
  closeC(z.data[0].diag[0], { re: 1 / 3, im: 0 }, 1e-12);
  const y = parseTouchstone('[Version] 2.0\n# GHz Y RI R 50\n[Number of Ports] 1\n[Network Data]\n1 0.01 0\n[End]\n', 0);
  closeC(y.data[0].diag[0], { re: 1 / 3, im: 0 }, 1e-12);
});

test('2-port Z file uses the whole matrix: shunt 50 Ω resistor gives S11 = S22 = −1/3', () => {
  // Z of a shunt R to ground: [[R, R], [R, R]], normalized to 1
  const r = parseTouchstone('# GHz Z RI R 50\n1  1 0  1 0  1 0  1 0\n', 2);
  closeC(r.data[0].diag[0], { re: -1 / 3, im: 0 }, 1e-12);
  closeC(r.data[0].diag[1], { re: -1 / 3, im: 0 }, 1e-12);
});

test('2-port files: diagonal terms are read correctly in either column order', () => {
  // v1 order is 11 21 12 22; v2.0 may declare 12_21 (11 12 21 22). Swapping
  // the off-diagonal terms transposes the matrix, which leaves S11/S22 (and the
  // diagonal of an S matrix converted from Y/Z) unchanged.
  const v1 = parseTouchstone('# GHz S RI R 50\n1  0.11 0  0.21 0  0.12 0  0.22 0\n', 2);
  closeC(v1.data[0].diag[1], { re: 0.22, im: 0 });
  const v2 = parseTouchstone('[Version] 2.0\n# GHz S RI R 50\n[Number of Ports] 2\n[Two-Port Data Order] 12_21\n' +
    '[Network Data]\n1  0.11 0  0.12 0  0.21 0  0.22 0\n[End]\n', 0);
  closeC(v2.data[0].diag[0], { re: 0.11, im: 0 });
  closeC(v2.data[0].diag[1], { re: 0.22, im: 0 });
  // series 50 Ω resistor as a normalized Y matrix → textbook S11 = S22 = 1/3
  const yr = parseTouchstone('# GHz Y RI R 50\n1  1 0  -1 0  -1 0  1 0\n', 2);
  closeC(yr.data[0].diag[0], { re: 1 / 3, im: 0 }, 1e-12);
  closeC(yr.data[0].diag[1], { re: 1 / 3, im: 0 }, 1e-12);
});

test('H and G parameter files are rejected with a message', () => {
  const r = parseTouchstone('# GHz H RI R 50\n1  1 0  1 0  1 0  1 0\n', 2);
  assert.equal(r.data.length, 0);
  assert.match(r.error, /H-parameter files are not supported/);
});

test('design frequency outside the file range is detected', () => {
  const data = [{ f: 1e9 }, { f: 3e9 }];
  assert.equal(freqOutOfRange(data, 2e9), null);
  assert.equal(freqOutOfRange(data, 1e9), null);
  assert.deepEqual(freqOutOfRange(data, 0.5e9), { fmin: 1e9, fmax: 3e9 });
  assert.deepEqual(freqOutOfRange(data, 4e9), { fmin: 1e9, fmax: 3e9 });
  assert.equal(freqOutOfRange(null, 4e9), null);
});

test('typed-in load model: R + L/C scales X with frequency, fixed does not', async () => {
  const { modelLoadAtFreq, loadZAtFreq } = await import('../../js/smith/rf/touchstone.js');
  const cap = { re: 0.5, im: -0.6 }, ind = { re: 0.5, im: 0.8 };
  assert.deepEqual(modelLoadAtFreq(cap, 4e9, 2e9, 'rlc'), { re: 0.5, im: -0.3 });   // C: X ∝ 1/f
  assert.deepEqual(modelLoadAtFreq(ind, 4e9, 2e9, 'rlc'), { re: 0.5, im: 1.6 });    // L: X ∝ f
  assert.deepEqual(modelLoadAtFreq(cap, 4e9, 2e9, 'fixed'), cap);
  assert.deepEqual(modelLoadAtFreq(cap, 4e9, 0, 'rlc'), cap);                     // no design frequency
  assert.deepEqual(modelLoadAtFreq({ re: 2, im: 0 }, 4e9, 2e9, 'rlc'), { re: 2, im: 0 });
  assert.deepEqual(loadZAtFreq(1e9, null, 0, 50, 50, cap, 2e9, 'rlc'), { re: 0.5, im: -1.2 });
  assert.deepEqual(loadZAtFreq(1e9, null, 0, 50, 50, cap), cap);                  // old signature: fixed
});
