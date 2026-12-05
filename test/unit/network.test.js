import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abcdToS, networkABCD, computeS11Sweep, computeS2PSweep, sweepFrequencies } from '../../js/smith/rf/network.js';
import { close, closeC } from './helpers.js';

const Z0 = 50, FD = 2e9;
// a lossless network that touches every element type
const LOSSLESS = [
  { id: 'sL', dv: 0.4 }, { id: 'pC', dv: 0.7 }, { id: 'line', theta: 0.6, zc: 70 },
  { id: 'tps', dv: -0.5, zc: 50 }, { id: 'tso', dv: 0.8, zc: 60 }, { id: 'sC', dv: -1.1 },
  { id: 'pL', dv: -0.3 }, { id: 'tpo', dv: 0.2, zc: 45 }, { id: 'tss', dv: -0.4, zc: 55 },
];

test('empty network is a perfect through', () => {
  const s = abcdToS(networkABCD([], FD, FD, Z0), Z0);
  closeC(s.s11, { re: 0, im: 0 }); closeC(s.s22, { re: 0, im: 0 });
  closeC(s.s21, { re: 1, im: 0 }); closeC(s.s12, { re: 1, im: 0 });
});

test('series 50 Ω resistor in a 50 Ω system: S11 = 1/3, S21 = 2/3', () => {
  const s = abcdToS(networkABCD([{ id: 'sR', dv: 1 }], FD, FD, Z0), Z0);
  closeC(s.s11, { re: 1 / 3, im: 0 }, 1e-12);
  closeC(s.s21, { re: 2 / 3, im: 0 }, 1e-12);
});

test('lossless network is reciprocal and conserves power at every frequency', () => {
  for (const f of [0.5e9, 1.3e9, 2e9, 3.7e9]) {
    const s = abcdToS(networkABCD(LOSSLESS, f, FD, Z0), Z0);
    closeC(s.s12, s.s21, 1e-9, 'reciprocal @' + f);
    const p1 = s.s11.re ** 2 + s.s11.im ** 2 + s.s21.re ** 2 + s.s21.im ** 2;
    const p2 = s.s22.re ** 2 + s.s22.im ** 2 + s.s12.re ** 2 + s.s12.im ** 2;
    close(p1, 1, 1e-9, 'port 1 power @' + f);
    close(p2, 1, 1e-9, 'port 2 power @' + f);
  }
});

test('S1P (chain + load) and S2P (network alone) agree for a matched load', () => {
  // two independent code paths: impedance chaining vs ABCD matrices
  const freqs = [0.4e9, 1e9, 2e9, 2.6e9, 4e9];
  const s1 = computeS11Sweep(freqs, () => ({ re: 1, im: 0 }), LOSSLESS, FD, Z0);
  const s2 = computeS2PSweep(freqs, LOSSLESS, FD, Z0);
  for (let i = 0; i < freqs.length; i++) closeC(s1[i].s11, s2[i].s11, 1e-9, 'f=' + freqs[i]);
});

test('sweep frequencies: linear by default, measured points when a file is loaded', () => {
  const f = sweepFrequencies(1e9, 3e9, FD, null);
  assert.equal(f.length, 401);
  assert.equal(f[0], 1e9); assert.equal(f[400], 3e9);
  // no usable Fmax → 0..2×design frequency, with the 0 Hz point left out
  const g = sweepFrequencies(0, NaN, FD, null);
  assert.equal(g.length, 400);
  assert.equal(g[0], 2 * FD / 400);
  assert.equal(g[399], 2 * FD);
  const measured = [{ f: 0.5e9 }, { f: 1e9 }, { f: 2e9 }, { f: 4e9 }];
  assert.deepEqual(sweepFrequencies(0.8e9, 3e9, FD, measured), [1e9, 2e9]);
  assert.deepEqual(sweepFrequencies(0.8e9, NaN, FD, measured), [1e9, 2e9, 4e9]);
});

// Regression: Fmin defaults to 0, and a series C / shunt L / shorted stub is
// infinite at DC, so the first exported row used to be "0 NaN NaN".
test('exports never contain a 0 Hz point or NaN values', () => {
  const freqs = sweepFrequencies(0, 10e9, FD, null);
  assert.ok(freqs.every((f) => f > 0), 'no DC point');
  const nasty = [{ id: 'sC', dv: -1 }, { id: 'pL', dv: -0.5 }, { id: 'tps', dv: -0.4, zc: 50 }, { id: 'tso', dv: 0.6, zc: 50 }];
  const s1 = computeS11Sweep(freqs, () => ({ re: 0.5, im: -0.6 }), nasty, FD, Z0);
  const s2 = computeS2PSweep(freqs, nasty, FD, Z0);
  for (const p of s1) assert.ok(Number.isFinite(p.s11.re) && Number.isFinite(p.s11.im), 's1p @' + p.f);
  for (const p of s2) {
    for (const k of ['s11', 's21', 's12', 's22']) assert.ok(Number.isFinite(p[k].re) && Number.isFinite(p[k].im), k + ' @' + p.f);
  }
  // a measured file that includes a DC row: that row is dropped too
  assert.deepEqual(sweepFrequencies(0, NaN, FD, [{ f: 0 }, { f: 1e9 }]), [1e9]);
});
