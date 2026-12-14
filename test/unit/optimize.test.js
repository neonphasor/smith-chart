import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lNetworks, matchBandwidth } from '../../js/smith/rf/match.js';
import {
  bestPerTopology, buildTopologies, decode, eNeighbours, E_SERIES, makeGrid, measure, nelderMead,
  optimizeTopology, rankResults, rhoFunction, rhoOnGrid, snapToSeries, toEntries,
} from '../../js/smith/rf/optimize.js';

const Z0 = 50, F0 = 2e9, RHO10 = Math.pow(10, -10 / 20);
// 10 Ω in series with the capacitor that is −30 Ω at F0
const rcLoad = (f) => ({ re: 0.2, im: -0.6 * F0 / f });
// 15 Ω + 5 nH + 1.5 pF in series (an antenna-like resonance)
const rlcLoad = (f) => { const w = 2 * Math.PI * f; return { re: 15 / Z0, im: (w * 5e-9 - 1 / (w * 1.5e-12)) / Z0 }; };
const db = (rho) => 20 * Math.log10(rho);

function solveAll(problem, opts) {
  const known = {};
  return buildTopologies(opts).map((t) => { const r = optimizeTopology(t, problem, known); known[t.key] = r; return r; });
}

test('topology list: every alternating L/C ladder, plus line networks on request', () => {
  const lumped = buildTopologies({ maxParts: 4 });
  assert.equal(lumped.length, 8 + 16 + 32);
  assert.equal(new Set(lumped.map((t) => t.key)).size, lumped.length);
  for (const t of lumped) {
    for (let i = 1; i < t.slots.length; i++) assert.notEqual(t.slots[i][0], t.slots[i - 1][0], 'series and shunt alternate: ' + t.key);
  }
  assert.deepEqual(lumped.filter((t) => t.slots.length === 3).map((t) => t.name).sort().filter((v, i, a) => a.indexOf(v) === i), ['Pi', 'T']);
  const withLines = buildTopologies({ maxParts: 4, lines: true });
  assert.equal(withLines.length, lumped.length + 5);
  assert.equal(buildTopologies({ maxParts: 4, lumped: false, lines: true }).length, 5);
});

test('Nelder–Mead finds the minimum of the Rosenbrock valley', () => {
  const r = nelderMead((x) => 100 * (x[1] - x[0] * x[0]) ** 2 + (1 - x[0]) ** 2, [-1.2, 1], { maxEvals: 4000, tol: 1e-14 });
  assert.ok(Math.abs(r.x[0] - 1) < 1e-3 && Math.abs(r.x[1] - 1) < 1e-3, JSON.stringify(r.x));
});

test('the fast grid evaluation agrees with the app\'s own component models', () => {
  const ctx = { z0: Z0, zcMin: 20, zcMax: 120 };
  const slots = ['line', 'tpo', 'sC', 'pL', 'sL', 'pC', 'tps'];
  const x = [0.3, -0.4, 0.2, 0.5, -0.7, 0.1, 1.1, 0.4, -0.2, 0.6];
  const vals = decode(slots, x, ctx);
  const parts = toEntries(slots, vals, Z0, 1);
  const grid = makeGrid(rlcLoad, F0, 1.2e9, 3.1e9, 23);
  const fast = rhoOnGrid(slots, vals, grid, []);
  const slow = rhoFunction(rlcLoad, parts, F0, Z0);
  grid.f.forEach((f, k) => assert.ok(Math.abs(fast[k] - slow(f)) < 1e-6, f + ': ' + fast[k] + ' vs ' + slow(f)));
});

test('a narrow band on a resistive load is matched almost perfectly by an L-section', () => {
  const problem = { zStart: () => ({ re: 4, im: 0 }), f0: F0, z0: Z0, goal: 'band', rhoMax: RHO10, f1: 1.99e9, f2: 2.01e9 };
  const r = optimizeTopology(buildTopologies({ maxParts: 2 }).find((t) => t.key === 'pC-sL'), problem);
  assert.ok(db(r.worst) < -35, 'worst ' + db(r.worst));
});

test('widest band: at least as wide as the best analytic L-network, more parts do better', () => {
  const problem = { zStart: rcLoad, f0: F0, z0: Z0, goal: 'widest', rhoMax: RHO10 };
  const ranked = rankResults(solveAll(problem, { maxParts: 4 }), 'widest');
  // the existing L-matcher's best band for the same load
  let lBest = 0;
  for (const s of lNetworks(rcLoad(F0))) {
    const bw = matchBandwidth(rhoFunction(rcLoad, s.parts, F0, Z0), F0, RHO10);
    lBest = Math.max(lBest, (bw.fhi - bw.flo) / F0);
  }
  const best = bestPerTopology(ranked.filter((r) => r.feasible));
  const width = (name) => best.find((r) => r.topo.name === name).width;
  assert.ok(width('L-section') >= lBest * 0.99, 'L ' + width('L-section') + ' vs analytic ' + lBest);
  assert.ok(width('2-section ladder') > width('L-section') * 1.5, 'ladder ' + width('2-section ladder'));
  for (const r of ranked.filter((r) => r.feasible)) {
    assert.ok(r.worst <= RHO10 * 1.01, r.topo.key + ' worst ' + db(r.worst));
    assert.ok(r.band.flo < F0 && r.band.fhi > F0);
  }
  // best first
  for (let i = 1; i < ranked.length; i++) if (ranked[i].feasible) assert.ok(ranked[i - 1].score >= ranked[i].score);
});

test('best worst-case RL over a band: a Pi beats an L-section, smaller networks seed bigger ones', () => {
  const problem = { zStart: rlcLoad, f0: F0, z0: Z0, goal: 'band', rhoMax: RHO10, f1: 1.8e9, f2: 2.3e9 };
  const res = solveAll(problem, { maxParts: 3 });
  const best = (name) => Math.min(...res.filter((r) => r.topo.name === name).map((r) => r.worst));
  assert.ok(db(best('Pi')) < db(best('L-section')) - 3, 'Pi ' + db(best('Pi')) + ' L ' + db(best('L-section')));
  // a 3-part network is never worse than the 2-part one inside it
  for (const r of res.filter((r) => r.parts.length === 3)) {
    for (const sub of [r.topo.slots.slice(1), r.topo.slots.slice(0, 2)]) {
      const s = res.find((q) => q.topo.key === sub.join('-'));
      assert.ok(r.worst <= s.worst * 1.001, r.topo.key + ' vs ' + s.topo.key);
    }
  }
});

test('results are reproducible', () => {
  const problem = { zStart: rcLoad, f0: F0, z0: Z0, goal: 'band', rhoMax: RHO10, f1: 1.8e9, f2: 2.2e9 };
  const t = buildTopologies({ maxParts: 3 }).find((q) => q.key === 'pL-sL-pC');
  assert.deepEqual(optimizeTopology(t, problem).parts, optimizeTopology(t, problem).parts);
});

test('E-series neighbours and snapping to standard values', () => {
  assert.deepEqual(eNeighbours(4.8e-9, 'E12').map((v) => +v.toPrecision(3)), [4.7e-9, 5.6e-9]);
  assert.deepEqual(eNeighbours(1e-12, 'E12').map((v) => +v.toPrecision(3)), [1e-12, 1e-12]);
  assert.deepEqual(eNeighbours(9.5e-12, 'E12').map((v) => +v.toPrecision(3)), [8.2e-12, 1e-11]);
  assert.deepEqual(eNeighbours(0.95, 'E6').map((v) => +v.toPrecision(3)), [0.68, 1]);

  const problem = { zStart: rcLoad, f0: F0, z0: Z0, goal: 'band', rhoMax: RHO10, f1: 1.8e9, f2: 2.2e9 };
  const t = buildTopologies({ maxParts: 3 }).find((q) => q.key === 'pL-sL-pC');
  const r = optimizeTopology(t, problem);
  const s = snapToSeries(r, problem, 'E12');
  assert.equal(s.snapped, 'E12');
  const w = 2 * Math.PI * F0;
  const phys = { pL: (dv) => Z0 / (w * -dv), sL: (dv) => dv * Z0 / w, pC: (dv) => dv / (Z0 * w) };
  for (const p of s.parts) {
    const v = phys[p.id](p.dv), m = v / Math.pow(10, Math.floor(Math.log10(v) + 1e-9));
    assert.ok(E_SERIES.E12.some((e) => Math.abs(e - m) < 1e-6) || Math.abs(m - 10) < 1e-6, p.id + ' ' + v);
  }
  assert.ok(s.worst >= r.worst - 1e-9, 'rounding never beats the ideal values');
  assert.equal(measure(t, s.parts, problem, s.fa, s.fb).worst, s.worst);
});

test('a network that cannot reach the limit is flagged and sorted last', () => {
  // a single line can't cancel a reactance this large at a 75 % band
  const problem = { zStart: rcLoad, f0: F0, z0: Z0, goal: 'widest', rhoMax: Math.pow(10, -30 / 20) };
  const r = optimizeTopology(buildTopologies({ lumped: false, lines: true }).find((t) => t.key === 'line'), problem);
  assert.equal(r.feasible, false);
  const ranked = rankResults([r, optimizeTopology(buildTopologies({ maxParts: 2 }).find((t) => t.key === 'pL-sL'), { ...problem, rhoMax: RHO10 })], 'widest');
  assert.equal(ranked[1], r);
});
