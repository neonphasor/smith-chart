import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cAdd, cSub, cMul, cDiv, cInv, zToG, gToZ, rhoToVswr, vswrToRho, rhoToDb, dbToRho } from '../../js/smith/rf/complex.js';
import { close, closeC } from './helpers.js';

test('complex arithmetic', () => {
  const a = { re: 3, im: -2 }, b = { re: -1, im: 4 };
  assert.deepEqual(cAdd(a, b), { re: 2, im: 2 });
  assert.deepEqual(cSub(a, b), { re: 4, im: -6 });
  assert.deepEqual(cMul(a, b), { re: 5, im: 14 });
  closeC(cMul(cDiv(a, b), b), a, 1e-12, 'div∘mul');
  closeC(cMul(cInv(a), a), { re: 1, im: 0 }, 1e-12, 'inv');
});

test('Γ of landmark impedances', () => {
  closeC(zToG({ re: 1, im: 0 }), { re: 0, im: 0 }, 1e-15, 'matched');
  closeC(zToG({ re: 0, im: 0 }), { re: -1, im: 0 }, 1e-15, 'short');
  closeC(zToG({ re: 1e12, im: 0 }), { re: 1, im: 0 }, 1e-9, 'open');
  closeC(zToG({ re: 0, im: 1 }), { re: 0, im: 1 }, 1e-15, '+j1 sits at the top');
  closeC(zToG({ re: 0, im: -1 }), { re: 0, im: -1 }, 1e-15, '-j1 sits at the bottom');
  closeC(zToG({ re: 2, im: 0 }), { re: 1 / 3, im: 0 }, 1e-15, 'z=2');
});

test('zToG and gToZ are inverses', () => {
  for (const z of [{ re: 0.5, im: -0.6 }, { re: 3, im: 2 }, { re: 0.01, im: 10 }]) {
    closeC(gToZ(zToG(z)), z, 1e-9);
  }
});

test('|Γ| ↔ VSWR ↔ return loss', () => {
  close(rhoToVswr(1 / 3), 2, 1e-12);
  close(vswrToRho(2), 1 / 3, 1e-12);
  assert.equal(rhoToVswr(1), Infinity);
  assert.equal(vswrToRho(0.5), 0);              // VSWR < 1 clamps to a perfect match
  close(rhoToDb(0.1), -20, 1e-12);
  close(dbToRho(-20), 0.1, 1e-12);
  assert.equal(rhoToDb(0), -Infinity);
});
