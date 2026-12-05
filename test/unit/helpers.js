import assert from 'node:assert/strict';

export function close(actual, expected, tol = 1e-9, msg = '') {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg} expected ${expected}, got ${actual} (tol ${tol})`);
}
export function closeC(actual, expected, tol = 1e-9, msg = '') {
  close(actual.re, expected.re, tol, msg + ' re:');
  close(actual.im, expected.im, tol, msg + ' im:');
}
