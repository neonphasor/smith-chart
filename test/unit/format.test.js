import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMPONENTS } from '../../js/smith/rf/components.js';
import { fmt, cplx, fmtN, fmtZc, engFmt, compValue, deltaText, L_UNITS, C_UNITS } from '../../js/smith/rf/format.js';

test('number formatting', () => {
  assert.equal(fmt(1234.5), '1235');
  assert.equal(fmt(123.45), '123.5');
  assert.equal(fmt(1.23456), '1.235');
  assert.equal(fmt(0.123456), '0.1235');
  assert.equal(fmt(Infinity), '∞');
  assert.equal(cplx(25, -30), '25.000 − j30.000');
  assert.equal(cplx(0.5, 0.25), '0.5000 + j0.2500');
  assert.equal(fmtN(12.345), '12.35');
  assert.equal(fmtZc(50), '50');
  assert.equal(fmtZc(70.71), '70.7');
});

test('engineering units', () => {
  assert.equal(engFmt(7.9577e-9, L_UNITS), '7.96 nH');
  assert.equal(engFmt(1.5e-12, C_UNITS), '1.50 pF');
  assert.equal(engFmt(250e-12, C_UNITS), '250.0 pF');
});

test('component values at 1 GHz in a 50 Ω system', () => {
  const f = 1e9, z0 = 50;
  // series L with x = +1 → X = 50 Ω → L = 50 / (2π·1e9) = 7.96 nH
  assert.equal(compValue(COMPONENTS.sL, 1, null, z0, f).text, '7.96 nH');
  // series C with x = −1 → C = 1 / (2π·1e9·50) = 3.18 pF
  assert.equal(compValue(COMPONENTS.sC, -1, null, z0, f).text, '3.18 pF');
  // shunt C with b = +1 → B = 20 mS → C = 3.18 pF
  assert.equal(compValue(COMPONENTS.pC, 1, null, z0, f).text, '3.18 pF');
  // resistors don't need a frequency
  assert.equal(compValue(COMPONENTS.sR, 0.5, null, z0, 0).text, '25.00 Ω');
  assert.equal(compValue(COMPONENTS.pR, 0.5, null, z0, 0).text, '100.0 Ω');
  // reactive parts do
  assert.deepEqual(compValue(COMPONENTS.sL, 1, null, z0, 0), { text: '— (set frequency)', ok: false });
});

test('line and stub lengths', () => {
  const line = compValue(COMPONENTS.line, 0, { theta: Math.PI / 2, zc: 50, eeff: 1 }, 50, 1e9);
  assert.equal(line.text, '0.250λ · 90.0° · 7.49 cm');
  // shunt open stub, b = 1 with Zc = Z0 → 45°; falls back to stub defaults when inst is null
  const stub = compValue(COMPONENTS.tpo, 1, null, 50, 1e9, { zc: 50, eeff: 4 });
  assert.equal(stub.text, '0.125λ · 45.0° · 1.87 cm');
});

test('delta text', () => {
  assert.equal(deltaText(COMPONENTS.sL, 0.25), 'Δx = +0.2500');
  assert.equal(deltaText(COMPONENTS.pL, -1.5), 'Δb = −1.500');
  assert.equal(deltaText(COMPONENTS.sR, 2), 'Δr = +2.000');
});
