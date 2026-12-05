import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zToG, gToZ } from '../../js/smith/rf/complex.js';
import {
  COMPONENTS, applyComp, lineTransform, stubTheta, applyEntry, entryDeltaAtFreq,
  applyEntryAtFreq, constraintOf, projectOnto, solveParam,
} from '../../js/smith/rf/components.js';
import { close, closeC } from './helpers.js';

const Z0 = 50;
const z = { re: 0.5, im: -0.6 };

test('series parts add to z, shunt parts add to y', () => {
  closeC(applyComp(z, COMPONENTS.sL, 0.4), { re: 0.5, im: -0.2 });
  closeC(applyComp(z, COMPONENTS.sR, 0.5), { re: 1.0, im: -0.6 });
  // shunt C: y = 1/z, add +jb, invert back
  const y = { re: 0.5 / 0.61, im: 0.6 / 0.61 };
  const zNew = applyComp(z, COMPONENTS.pC, 0.3);
  const d = y.re * y.re + (y.im + 0.3) ** 2;
  closeC(zNew, { re: y.re / d, im: -(y.im + 0.3) / d }, 1e-12);
});

test('quarter-wave line inverts impedance, half-wave line is transparent', () => {
  const zcn = 1.4;
  const q = lineTransform(z, Math.PI / 2 - 1e-9, zcn);
  const expected = { re: zcn * zcn * z.re / (z.re ** 2 + z.im ** 2), im: -zcn * zcn * z.im / (z.re ** 2 + z.im ** 2) };
  closeC(q, expected, 1e-6, 'λ/4');
  closeC(lineTransform(z, Math.PI, zcn), z, 1e-9, 'λ/2');
});

test('a Z0 line only rotates Γ (|Γ| preserved)', () => {
  const g0 = zToG(z);
  for (const th of [0.1, 0.7, 1.3, 2.9]) {
    const g = zToG(lineTransform(z, th, 1));
    close(Math.hypot(g.re, g.im), Math.hypot(g0.re, g0.im), 1e-12);
    // rotation toward generator is clockwise by 2θ
    let dAng = Math.atan2(g0.im, g0.re) - Math.atan2(g.im, g.re);
    dAng = ((dAng % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    close(dAng, (2 * th) % (2 * Math.PI), 1e-9);
  }
});

test('stub lengths', () => {
  // shunt open stub: B = tanθ / Zc. B = 1/Zc → θ = 45°
  close(stubTheta(COMPONENTS.tpo, Z0 / 50, 50, Z0), Math.PI / 4, 1e-12);
  // shunt short stub: B = -1/(Zc tanθ). B = -1/Zc → θ = 45°
  close(stubTheta(COMPONENTS.tps, -Z0 / 50, 50, Z0), Math.PI / 4, 1e-12);
  // series short stub: X = Zc tanθ. X = Zc → 45°
  close(stubTheta(COMPONENTS.tss, 1, 50, Z0), Math.PI / 4, 1e-12);
  // series open stub: X = -Zc/tanθ. Positive X needs θ in (90°, 180°)
  const th = stubTheta(COMPONENTS.tso, 1, 50, Z0);
  assert.ok(th > Math.PI / 2 && th < Math.PI);
  close(-50 / Math.tan(th), 50, 1e-9);
});

test('lumped values scale with frequency the right way', () => {
  const f0 = 1e9, f = 2e9;
  close(entryDeltaAtFreq(COMPONENTS.sL, { dv: 0.5 }, f, f0, Z0), 1.0);   // X_L ∝ f
  close(entryDeltaAtFreq(COMPONENTS.sC, { dv: -0.5 }, f, f0, Z0), -0.25); // X_C ∝ 1/f
  close(entryDeltaAtFreq(COMPONENTS.pC, { dv: 0.5 }, f, f0, Z0), 1.0);   // B_C ∝ f
  close(entryDeltaAtFreq(COMPONENTS.pL, { dv: -0.5 }, f, f0, Z0), -0.25); // B_L ∝ 1/f
  close(entryDeltaAtFreq(COMPONENTS.sR, { dv: 0.7 }, f, f0, Z0), 0.7);   // R flat
});

test('stubs reproduce their design value at the design frequency', () => {
  for (const id of ['tpo', 'tps', 'tso', 'tss']) {
    for (const dv of [-1.3, -0.2, 0.4, 2.5]) {
      close(entryDeltaAtFreq(COMPONENTS[id], { dv, zc: 70 }, 1e9, 1e9, Z0), dv, 1e-9, id + ' dv=' + dv);
    }
  }
});

test('applyEntryAtFreq equals applyEntry at the design frequency', () => {
  const entries = [
    { id: 'sL', dv: 0.3 }, { id: 'pC', dv: 0.8 }, { id: 'tps', dv: -0.6, zc: 35 },
    { id: 'line', theta: 0.9, zc: 75 },
  ];
  for (const e of entries) closeC(applyEntryAtFreq(z, e, 2e9, 2e9, Z0), applyEntry(z, e, Z0), 1e-9, e.id);
  // f_design ≤ 0 falls back to the frequency-independent value
  closeC(applyEntryAtFreq(z, entries[0], 5e9, 0, Z0), applyEntry(z, entries[0], Z0), 0, 'no design freq');
});

test('constraint circles pass through the starting point', () => {
  for (const id of ['sL', 'sR', 'pC', 'pR']) {
    const con = constraintOf(COMPONENTS[id], z);
    const g = zToG(z);
    if (con.kind === 'circle') close(Math.hypot(g.re - con.cx, g.im - con.cy), con.rad, 1e-12, id);
    closeC(projectOnto(g, con), g, 1e-12, id + ' projection is a no-op on the circle');
  }
});

test('solveParam keeps a series L on its constant-r circle and clamps direction', () => {
  const gm = { re: -0.1, im: 0.4 };
  const { dv } = solveParam(COMPONENTS.sL, z, gm, Z0);
  assert.ok(dv > 0);
  const zNew = applyComp(z, COMPONENTS.sL, dv);
  close(zNew.re, z.re, 1e-12, 'r unchanged');
  // a series C asked to move the same (inductive) way is clamped to zero
  assert.equal(solveParam(COMPONENTS.sC, z, gm, Z0).dv, 0);
});

test('solveParam for a through line lands on the pointer angle', () => {
  const gm = zToG({ re: 1.2, im: 0.9 });
  const { theta } = solveParam(COMPONENTS.line, z, gm, Z0, 50);
  const g = zToG(lineTransform(z, theta, 1));
  const g0 = zToG(z);
  close(Math.hypot(g.re, g.im), Math.hypot(g0.re, g0.im), 1e-12, '|Γ| kept');
  close(Math.atan2(g.im, g.re), Math.atan2(gm.im, gm.re), 1e-9, 'angle follows pointer');
  assert.ok(gToZ(g).re > 0);
});
