import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zToG } from '../../js/smith/rf/complex.js';
import { COMPONENTS, applyEntry, applyEntryAtFreq } from '../../js/smith/rf/components.js';
import { lNetworks, lNetworkStyle, matchBandwidth } from '../../js/smith/rf/match.js';
import { close } from './helpers.js';

function endPoint(z, parts) { return parts.reduce((acc, p) => applyEntry(acc, p, 50), z); }

test('every L-network solution lands exactly on z = 1', () => {
  for (const z of [{ re: 0.5, im: -0.6 }, { re: 2.5, im: 1.2 }, { re: 0.2, im: 0.1 }, { re: 4, im: -3 }, { re: 1, im: 0.7 }]) {
    const sols = lNetworks(z);
    assert.ok(sols.length >= 2, 'at least two solutions for ' + JSON.stringify(z));
    for (const s of sols) {
      const zEnd = endPoint(z, s.parts);
      close(zEnd.re, 1, 1e-9, s.kind); close(zEnd.im, 0, 1e-9, s.kind);
      for (const p of s.parts) {
        const c = COMPONENTS[p.id];
        assert.ok(['sL', 'sC', 'pL', 'pC'].includes(p.id));
        assert.ok(c.dir * p.dv > 0, p.id + ' value has the sign its part allows');
      }
    }
  }
});

test('solution count follows which circles the point is inside', () => {
  assert.equal(lNetworks({ re: 0.5, im: -0.6 }).length, 4);     // r < 1 and g < 1
  assert.equal(lNetworks({ re: 3, im: 0 }).length, 2);          // r > 1: shunt-first only
  assert.ok(lNetworks({ re: 3, im: 0 }).every((s) => s.kind === 'shunt-first'));
  assert.equal(lNetworks({ re: 0.3, im: 0 }).length, 2);        // g > 1: series-first only
  // on the r = 1 circle a single series part does it
  assert.ok(lNetworks({ re: 1, im: 0.7 }).some((s) => s.parts.length === 1 && s.parts[0].id === 'sC'));
});

test('nothing to do for a matched or unmatchable point', () => {
  assert.deepEqual(lNetworks({ re: 1, im: 0 }), []);
  assert.deepEqual(lNetworks({ re: 0, im: 0.5 }), []);           // lossless: on the rim
  assert.deepEqual(lNetworks({ re: -0.2, im: 0.5 }), []);        // outside the chart
});

test('low-pass / high-pass naming', () => {
  assert.equal(lNetworkStyle([{ id: 'pC' }, { id: 'sL' }]), 'Low-pass');
  assert.equal(lNetworkStyle([{ id: 'sC' }, { id: 'pL' }]), 'High-pass');
  assert.equal(lNetworkStyle([{ id: 'sL' }, { id: 'pL' }]), '');
});

test('bandwidth edges of a real L-match sit on the threshold', () => {
  // 10 Ω → 50 Ω at 1 GHz: a finite band, and |Γ| at each reported edge is
  // exactly the threshold.
  const z = { re: 0.2, im: 0 }, f0 = 1e9, rhoMax = Math.pow(10, -10 / 20);
  const sol = lNetworks(z).find((s) => lNetworkStyle(s.parts) === 'Low-pass');
  assert.ok(sol);
  const rhoAt = (f) => { let zz = z; for (const p of sol.parts) zz = applyEntryAtFreq(zz, p, f, f0, 50); const g = zToG(zz); return Math.hypot(g.re, g.im); };
  const bw = matchBandwidth(rhoAt, f0, rhoMax);
  assert.ok(bw && !bw.loOpen && !bw.hiOpen);
  close(rhoAt(bw.flo), rhoMax, 1e-6); close(rhoAt(bw.fhi), rhoMax, 1e-6);
  assert.ok(bw.flo < f0 && bw.fhi > f0);
  assert.equal(matchBandwidth(() => 0.9, f0, rhoMax), null);    // not matched at f0
  const wide = matchBandwidth(() => 0, f0, rhoMax);
  assert.ok(wide.loOpen && wide.hiOpen);
});
