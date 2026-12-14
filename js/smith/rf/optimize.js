// Matching-network optimizer. Pure functions only.
//
// It tries a list of topologies (lumped L/C ladders such as L, Pi, T and
// two-section ladders, and transmission-line networks such as a line plus a
// stub or a stepped-impedance transformer) and sizes the parts of each one for
// one of two goals:
//   'widest': the widest band around f0 where |Γ| stays at or below rhoMax
//   'band':   the lowest worst-case |Γ| over a given band f1..f2
//
// Like the L-network matcher, the parts are added after whatever the network
// already has: `zStart(f)` gives the normalized impedance at the input of the
// existing network (or the load itself) at frequency f. Parts are listed from
// the load side, as chain entries that can be pushed straight onto the network.
//
// The search: each part value is a free variable (log of its normalized
// reactance or susceptance at f0; electrical length and Zc for lines and
// stubs), and Nelder–Mead minimizes a p-norm of |Γ| over a frequency grid,
// which approaches the worst case as p grows. For 'widest' the band is widened
// step by step around f0 (each step starting from the last solution) and then
// bisected until the worst case just meets rhoMax. Every reported number is
// measured again on a fine grid through the app's own component models.
import { COMPONENTS, applyEntryAtFreq, stubDv } from './components.js';
import { matchBandwidth } from './match.js';

// ---------- Topologies ----------
// A slot is one part position. Lumped slots: sL, sC (series), pL, pC (shunt).
// Line slots: line (series through line), tpo / tps (shunt open / short stub).
const LUMPED_LABEL = { sL: 'L', sC: 'C', pL: 'L', pC: 'C' };

function ladderName(n, seriesFirst) {
  if (n === 2) return 'L-section';
  if (n === 3) return seriesFirst ? 'T' : 'Pi';
  return n % 2 ? n + '-part ladder' : (n / 2) + '-section ladder';
}
function ladderFamily(n, seriesFirst) {
  if (n === 2) return 'L';
  if (n === 3) return seriesFirst ? 'T' : 'Pi';
  return n + '-part ladder';
}

// Every alternating series/shunt L/C ladder with 2..maxParts parts (both
// orders, every L/C choice), plus the line networks when `lines` is set.
export function buildTopologies(opts) {
  const maxParts = Math.max(2, Math.min(6, (opts && opts.maxParts) || 4));
  const out = [];
  if (!opts || opts.lumped !== false) {
    for (let n = 2; n <= maxParts; n++) {
      [true, false].forEach(function (seriesFirst) {
        for (let mask = 0; mask < (1 << n); mask++) {
          const slots = [];
          for (let i = 0; i < n; i++) {
            const series = (i % 2 === 0) === seriesFirst;
            const isL = !!(mask & (1 << i));
            slots.push(series ? (isL ? 'sL' : 'sC') : (isL ? 'pL' : 'pC'));
          }
          out.push({ key: slots.join('-'), family: ladderFamily(n, seriesFirst), name: ladderName(n, seriesFirst), slots: slots });
        }
      });
    }
  }
  if (opts && opts.lines) {
    out.push({ key: 'line-tpo', family: 'Line + stub', name: 'Single stub (open)', slots: ['line', 'tpo'] });
    out.push({ key: 'line-tps', family: 'Line + stub', name: 'Single stub (short)', slots: ['line', 'tps'] });
    out.push({ key: 'line', family: 'Line', name: 'Line transformer', slots: ['line'] });
    out.push({ key: 'line-line', family: 'Line', name: 'Two-section transformer', slots: ['line', 'line'] });
    if (maxParts >= 3) out.push({ key: 'line-tpo-line-tpo', family: 'Line + stub', name: 'Double line + stub (open)', slots: ['line', 'tpo', 'line', 'tpo'] });
  }
  return out;
}

// "C∥ → L → C∥": the parts of a topology from the load side, ∥ marking shunt parts
export function topologyLabel(slots) {
  return slots.map(function (s) {
    if (LUMPED_LABEL[s]) return LUMPED_LABEL[s] + (s[0] === 'p' ? '∥' : '');
    if (s === 'line') return 'TL';
    return s === 'tpo' ? 'Open stub∥' : 'Short stub∥';
  }).join(' → ');
}

// "Low-pass" / "High-pass" for lumped ladders whose parts all agree, else ''
export function ladderStyle(slots) {
  if (slots.length < 2 || !slots.every(function (s) { return LUMPED_LABEL[s]; })) return '';
  if (slots.every(function (s) { return s === 'sL' || s === 'pC'; })) return 'Low-pass';
  if (slots.every(function (s) { return s === 'sC' || s === 'pL'; })) return 'High-pass';
  return '';
}

// ---------- Parameters ----------
const U_MIN = -7, U_MAX = 7;                       // log of a normalized value
const IDLE_M = 0.01;                               // below this a lumped part does ~nothing
const TH_MIN = 0.01, TH_MAX = Math.PI - 0.01;      // electrical length (rad)
function sig(a) { return 1 / (1 + Math.exp(-a)); }
function logit(p) { return Math.log(p / (1 - p)); }
function clampU(u) { return u < U_MIN ? U_MIN : (u > U_MAX ? U_MAX : u); }

function nParams(slots) {
  return slots.reduce(function (n, s) { return n + (LUMPED_LABEL[s] ? 1 : 2); }, 0);
}

// decode the free variables into per-slot values:
//   lumped: { m } (|normalized reactance or susceptance| at f0)
//   line/stub: { th, zcn } (electrical length at f0, Zc / z0)
export function decode(slots, x, ctx) {
  const vals = [];
  let k = 0;
  for (let i = 0; i < slots.length; i++) {
    if (LUMPED_LABEL[slots[i]]) { vals.push({ m: Math.exp(clampU(x[k++])) }); continue; }
    const th = TH_MIN + (TH_MAX - TH_MIN) * sig(x[k++]);
    const zc = ctx.zcMin + (ctx.zcMax - ctx.zcMin) * sig(x[k++]);
    vals.push({ th: th, zcn: zc / ctx.z0 });
  }
  return vals;
}

// chain entries ({ id, dv } / { id: 'line', theta, zc, eeff } / stub { id, dv, zc, eeff })
export function toEntries(slots, vals, z0, eeff) {
  return slots.map(function (s, i) {
    const v = vals[i];
    if (s === 'sL' || s === 'pC') return { id: s, dv: v.m };
    if (s === 'sC' || s === 'pL') return { id: s, dv: -v.m };
    const zc = v.zcn * z0;
    if (s === 'line') return { id: 'line', theta: v.th, zc: zc, eeff: eeff || 1 };
    return { id: s, dv: stubDv(COMPONENTS[s], v.th, zc, z0), zc: zc, eeff: eeff || 1 };
  });
}

// ---------- Fast evaluation on a frequency grid ----------
// grid: { r: [f/f0], zr: [Re zStart], zi: [Im zStart] }
export function rhoOnGrid(slots, vals, grid, out) {
  const n = grid.r.length;
  for (let k = 0; k < n; k++) {
    const r = grid.r[k];
    let zr = grid.zr[k], zi = grid.zi[k];
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i], v = vals[i];
      if (s === 'sL') zi += v.m * r;
      else if (s === 'sC') zi -= v.m / r;
      else if (s === 'line') {
        const t = Math.tan(v.th * r), zc = v.zcn;
        // zc (z + j zc t) / (zc + j z t)
        const nr = zr, ni = zi + zc * t;
        const dr = zc - zi * t, di = zr * t;
        const d = dr * dr + di * di;
        const qr = (nr * dr + ni * di) / d, qi = (ni * dr - nr * di) / d;
        zr = zc * qr; zi = zc * qi;
      } else {
        let B;
        if (s === 'pC') B = v.m * r;
        else if (s === 'pL') B = -v.m / r;
        else if (s === 'tpo') B = Math.tan(v.th * r) / v.zcn;
        else B = -1 / (v.zcn * Math.tan(v.th * r));
        const d = zr * zr + zi * zi;
        const yr = zr / d, yi = -zi / d + B;
        const e = yr * yr + yi * yi;
        zr = yr / e; zi = -yi / e;
      }
    }
    const ar = zr - 1, br = zr + 1;
    const rho = Math.sqrt((ar * ar + zi * zi) / (br * br + zi * zi));
    out[k] = rho === rho ? rho : 1;                 // NaN (a pole on the grid) counts as total mismatch
  }
  return out;
}

export function makeGrid(zStart, f0, fa, fb, n) {
  const g = { r: [], zr: [], zi: [], f: [] };
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? fa : fa + (fb - fa) * i / (n - 1);
    const z = zStart(f);
    g.f.push(f); g.r.push(f / f0); g.zr.push(z.re); g.zi.push(z.im);
  }
  return g;
}

// smooth stand-in for max |Γ|: the p-norm, which approaches the max as p grows
function pnorm(rhos, p) {
  let mx = 0;
  for (let i = 0; i < rhos.length; i++) if (rhos[i] > mx) mx = rhos[i];
  if (mx <= 0) return 0;
  let s = 0;
  for (let i = 0; i < rhos.length; i++) s += Math.pow(rhos[i] / mx, p);
  return mx * Math.pow(s / rhos.length, 1 / p);
}

// ---------- Nelder–Mead ----------
export function nelderMead(fn, x0, opts) {
  const n = x0.length, maxEvals = (opts && opts.maxEvals) || 400 * n, step = (opts && opts.step) || 0.6;
  const tol = (opts && opts.tol) || 1e-7;
  let evals = 0;
  function f(x) { evals++; return fn(x); }
  let simplex = [{ x: x0.slice(), v: f(x0) }];
  for (let i = 0; i < n; i++) {
    const x = x0.slice(); x[i] += step;
    simplex.push({ x: x, v: f(x) });
  }
  while (evals < maxEvals) {
    simplex.sort(function (a, b) { return a.v - b.v; });
    const best = simplex[0], worst = simplex[n];
    if (Math.abs(worst.v - best.v) <= tol * (Math.abs(best.v) + 1e-12)) {
      let spread = 0;
      for (let i = 1; i <= n; i++) for (let j = 0; j < n; j++) spread = Math.max(spread, Math.abs(simplex[i].x[j] - best.x[j]));
      if (spread < 1e-5) break;
    }
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i].x[j] / n;
    const pt = function (a) { return c.map(function (cj, j) { return cj + a * (worst.x[j] - cj); }); };
    const xr = pt(-1), vr = f(xr);
    if (vr < best.v) {
      const xe = pt(-2), ve = f(xe);
      simplex[n] = ve < vr ? { x: xe, v: ve } : { x: xr, v: vr };
    } else if (vr < simplex[n - 1].v) {
      simplex[n] = { x: xr, v: vr };
    } else {
      const outside = vr < worst.v;
      const xc = pt(outside ? -0.5 : 0.5), vc = f(xc);
      if (vc < (outside ? vr : worst.v)) simplex[n] = { x: xc, v: vc };
      else {
        for (let i = 1; i <= n; i++) {
          const x = simplex[i].x.map(function (xj, j) { return best.x[j] + 0.5 * (xj - best.x[j]); });
          simplex[i] = { x: x, v: f(x) };
        }
      }
    }
  }
  simplex.sort(function (a, b) { return a.v - b.v; });
  return { x: simplex[0].x, v: simplex[0].v, evals: evals };
}

// small deterministic PRNG so the same inputs always give the same answers
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Starting points taken from smaller networks already solved: this network
// with its first or last part removed. The extra part starts out at a value
// that does almost nothing (a tiny reactance, susceptance or length), so the
// search begins where the smaller network ended and can only improve on it.
//   known: { [topology key]: result with .x }
function seedsFromSmaller(slots, known) {
  if (!known || slots.length < 2) return [];
  const out = [];
  function idle(s) { return LUMPED_LABEL[s] ? [U_MIN + 1] : [-6, 0]; }
  [[slots.slice(1), 'first'], [slots.slice(0, -1), 'last']].forEach(function (pair) {
    const sub = known[pair[0].join('-')];
    if (!sub || !sub.x) return;
    const extra = idle(pair[1] === 'first' ? slots[0] : slots[slots.length - 1]);
    out.push(pair[1] === 'first' ? extra.concat(sub.x) : sub.x.concat(extra));
  });
  return out;
}

function randomStart(slots, rng) {
  const x = [];
  slots.forEach(function (s) {
    if (LUMPED_LABEL[s]) x.push(-2 + 4 * rng());          // 0.14 … 7.4 normalized
    else { x.push(logit(0.05 + 0.9 * rng())); x.push(-2 + 4 * rng()); }
  });
  return x;
}

// minimize the p-norm of |Γ| over the grid, from x0: a coarse then a sharp pass
function minimax(slots, grid, ctx, x0, evalBudget) {
  const buf = new Array(grid.r.length);
  function obj(p) {
    return function (x) {
      for (let i = 0; i < x.length; i++) if (!isFinite(x[i])) return 10;
      return pnorm(rhoOnGrid(slots, decode(slots, x, ctx), grid, buf), p);
    };
  }
  const n = x0.length;
  let r = nelderMead(obj(8), x0, { maxEvals: evalBudget * n, step: 0.6 });
  r = nelderMead(obj(40), r.x, { maxEvals: evalBudget * n, step: 0.15 });
  return r.x;
}

// ---------- Measuring a finished network with the app's own models ----------
// |Γ|(f) of the existing chain plus `parts`
export function rhoFunction(zStart, parts, f0, z0) {
  return function (f) {
    let z = zStart(f);
    for (let i = 0; i < parts.length; i++) z = applyEntryAtFreq(z, parts[i], f, f0, z0);
    const ar = z.re - 1, br = z.re + 1;
    const rho = Math.sqrt((ar * ar + z.im * z.im) / (br * br + z.im * z.im));
    return rho === rho ? rho : 1;
  };
}

function worstOver(rhoAt, fa, fb, n) {
  let w = 0;
  for (let i = 0; i < n; i++) w = Math.max(w, rhoAt(fa + (fb - fa) * i / (n - 1)));
  return w;
}

// ---------- One topology ----------
// problem: {
//   zStart(f) normalized impedance to match, f0 (Hz), z0 (Ω),
//   goal: 'widest' | 'band', rhoMax (|Γ| limit for 'widest' and for the
//   reported band), f1, f2 (Hz, the band for 'band'),
//   fMin, fMax (Hz, where the load is known: Touchstone range, optional),
//   zcMin, zcMax (Ω, Zc range for lines and stubs), eeff, seed, effort (0.5…2)
// }
// known: optional { [topology key]: earlier result }, used to start from the
// smaller networks inside this one.
// Returns { topo, parts, x, worst (|Γ| max over the target band), band (the
// contiguous band around f0 at rhoMax, from matchBandwidth, or null),
// score (bigger is better), feasible }.
export function optimizeTopology(topo, problem, known) {
  const ctx = { z0: problem.z0, zcMin: problem.zcMin || 20, zcMax: problem.zcMax || 120 };
  const f0 = problem.f0, effort = problem.effort || 1;
  const rng = mulberry32((problem.seed || 1) * 7919 + hashKey(topo.key));
  const slots = topo.slots, np = nParams(slots);
  const nStarts = Math.round((np <= 2 ? 4 : np <= 4 ? 6 : 8) * effort);
  const budget = Math.round(120 * effort);
  const NGRID = 25;
  const fMin = problem.fMin > 0 ? problem.fMin : 0, fMax = problem.fMax > 0 ? problem.fMax : Infinity;

  function bestOfStarts(grid, seeds) {
    let best = null, bestV = Infinity;
    const buf = new Array(grid.r.length);
    seeds.forEach(function (x0) {
      const x = minimax(slots, grid, ctx, x0, budget);
      const v = Math.max.apply(null, rhoOnGrid(slots, decode(slots, x, ctx), grid, buf));
      if (v < bestV) { bestV = v; best = x; }
    });
    return best;
  }
  const seeds = seedsFromSmaller(slots, known);
  for (let i = 0; i < nStarts; i++) seeds.push(randomStart(slots, rng));

  function finish(x, fa, fb) {
    const vals = decode(slots, x, ctx);
    // a part the search parked at a value that does next to nothing (a huge
    // series C, a tiny shunt C, …) is left out: the network needs fewer parts
    const parts = toEntries(slots, vals, problem.z0, problem.eeff).filter(function (p, i) {
      return LUMPED_LABEL[slots[i]] ? vals[i].m > IDLE_M : vals[i].th > 0.02;
    });
    const res = measure(topo, parts, problem, fa, fb);
    res.x = x;
    return res;
  }

  if (problem.goal === 'band') {
    const fa = Math.max(problem.f1, fMin, 1e-9), fb = Math.min(problem.f2, fMax);
    const grid = makeGrid(problem.zStart, f0, fa, fb, NGRID);
    return finish(bestOfStarts(grid, seeds), fa, fb);
  }

  // 'widest': widen a band around f0 until the worst case passes rhoMax
  function bandAt(w) {
    return [Math.max(fMin, f0 * (1 - w / 2), f0 * 0.02), Math.min(fMax, f0 * (1 + w / 2))];
  }
  function tryWidth(w, starts) {
    const b = bandAt(w);
    const grid = makeGrid(problem.zStart, f0, b[0], b[1], NGRID);
    const x = bestOfStarts(grid, starts);
    const vals = decode(slots, x, ctx);
    const parts = toEntries(slots, vals, problem.z0, problem.eeff);
    const worst = worstOver(rhoFunction(problem.zStart, parts, f0, problem.z0), b[0], b[1], 121);
    return { x: x, ok: worst <= problem.rhoMax, band: b };
  }
  const W_MAX = 1.9;
  let w = 0.04;
  let t = tryWidth(w, seeds);
  if (!t.ok) { w = 0.005; t = tryWidth(w, seeds); }
  if (!t.ok) {
    // can't reach the limit even over a sliver: report the best it can do at f0
    const res = finish(t.x, t.band[0], t.band[1]);
    res.feasible = false;
    return res;
  }
  let good = t, wGood = w, wBad = null;
  while (wGood < W_MAX) {
    const wNext = Math.min(W_MAX, wGood * 1.5);
    const prevBand = bandAt(wGood), nextBand = bandAt(wNext);
    if (nextBand[0] === prevBand[0] && nextBand[1] === prevBand[1]) break;   // clipped by the data range
    // warm start from the last good point, plus a fresh random start
    const r = tryWidth(wNext, [good.x, randomStart(slots, rng)].concat(seedsFromSmaller(slots, known)));
    if (r.ok) { good = r; wGood = wNext; } else { wBad = wNext; break; }
  }
  if (wBad != null) {
    for (let i = 0; i < 5; i++) {
      const wm = (wGood + wBad) / 2;
      const r = tryWidth(wm, [good.x]);
      if (r.ok) { good = r; wGood = wm; } else wBad = wm;
    }
  }
  return finish(good.x, good.band[0], good.band[1]);
}

function hashKey(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

// Measure a network: worst |Γ| over the target band fa..fb, the contiguous
// band around f0 at rhoMax, and the score for the problem's goal.
export function measure(topo, parts, problem, fa, fb) {
  const f0 = problem.f0;
  const rhoAt = rhoFunction(problem.zStart, parts, f0, problem.z0);
  const worst = worstOver(rhoAt, fa, fb, 201);
  // measured out to 4·f0 above (or the end of the data) and down to DC
  const span = Math.min(3, problem.fMax > 0 ? Math.max(0, problem.fMax / f0 - 1) : 3);
  const band = matchBandwidth(rhoAt, f0, problem.rhoMax, { step: 0.002, span: Math.max(span, 0.002) });
  const width = band ? (band.fhi - band.flo) / f0 : 0;
  const score = problem.goal === 'band' ? -worst : width;
  return { topo: topo, parts: parts, worst: worst, rhoF0: rhoAt(f0), band: band, width: width, score: score, feasible: !!band, fa: fa, fb: fb };
}

// ---------- Standard part values ----------
export const E_SERIES = {
  E6: [1.0, 1.5, 2.2, 3.3, 4.7, 6.8],
  E12: [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2],
  E24: [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1],
};

// the standard values just below and just above v (or v itself twice when it is one)
export function eNeighbours(v, series) {
  const list = E_SERIES[series];
  const dec = Math.floor(Math.log10(v) + 1e-12), p = Math.pow(10, dec);
  const m = v / p;
  let lo = list[list.length - 1] / 10, hi = list[0] * 10;
  for (let i = 0; i < list.length; i++) {
    if (list[i] <= m * (1 + 1e-9)) lo = list[i];
    if (list[i] >= m * (1 - 1e-9)) { hi = list[i]; break; }
  }
  return [lo * p, hi * p];
}

function physical(id, dv, z0, w) {      // H or F of a lumped part, at ω
  if (id === 'sL') return dv * z0 / w;
  if (id === 'sC') return 1 / (w * Math.abs(dv) * z0);
  if (id === 'pC') return dv / (z0 * w);
  return z0 / (w * Math.abs(dv));       // pL
}
function normalized(id, v, z0, w) {
  if (id === 'sL') return w * v / z0;
  if (id === 'sC') return -1 / (w * v * z0);
  if (id === 'pC') return w * v * z0;
  return -z0 / (w * v);                 // pL
}

// Round every L and C of a result to the series' standard values, trying
// each part's value just below and just above and keeping the combination
// that scores best. Lines and stubs are left as they are.
export function snapToSeries(result, problem, series) {
  const w = 2 * Math.PI * problem.f0, z0 = problem.z0;
  const parts = result.parts;
  const choices = parts.map(function (p) {
    if (!LUMPED_LABEL[p.id]) return [p];
    return eNeighbours(physical(p.id, p.dv, z0, w), series).map(function (v) {
      return { id: p.id, dv: normalized(p.id, v, z0, w), value: v };
    });
  });
  let best = null;
  const n = choices.length;
  const total = choices.reduce(function (t, c) { return t * c.length; }, 1);
  for (let k = 0; k < total; k++) {
    let rem = k;
    const pick = choices.map(function (c) { const i = rem % c.length; rem = Math.floor(rem / c.length); return c[i]; });
    const m = measure(result.topo, pick.map(function (p) { const q = Object.assign({}, p); delete q.value; return q; }), problem, result.fa, result.fb);
    if (!best || m.score > best.score + 1e-12) best = m;
  }
  if (n === 0) return result;
  best.snapped = series;
  return best;
}

// name of a network from its parts: "Single shunt L", "L-section", "Pi", …
function partsName(parts) {
  if (!parts.length) return 'No parts';
  if (parts.length === 1) {
    const c = COMPONENTS[parts[0].id];
    return 'Single ' + (c.type === 'series' ? 'series ' : 'shunt ') + (c.line ? 'line' : c.stub ? 'stub' : c.kind);
  }
  if (parts.every(function (p) { return LUMPED_LABEL[p.id]; })) return ladderName(parts.length, parts[0].id[0] === 's');
  return parts.length + '-part line network';
}

// The best result of each topology (by name: L-section, Pi, T, …, Single
// stub (open), …), best first. `results` must already be sorted best first.
export function bestPerTopology(results) {
  const seen = {};
  return results.filter(function (r) {
    const name = r.name || r.topo.name;
    if (seen[name]) return false;
    seen[name] = true;
    return true;
  });
}

// Sort results best first (feasible ones first) and flag as `redundant` the
// ones that a network with fewer parts already matches or beats (an extra
// part that does nothing).
export function rankResults(results, goal) {
  const ok = results.slice().sort(function (a, b) {
    if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
    return (b.score - a.score) || (a.parts.length - b.parts.length);
  });
  // Bigger topologies can collapse onto smaller ones (a part parked at a value
  // that does nothing is dropped). Keep one result per sequence of parts:
  // the best, and the one that uses its whole topology on a tie.
  const bySig = {};
  ok.forEach(function (r) {
    const full = r.parts.length === r.topo.slots.length;
    r.name = full ? r.topo.name : partsName(r.parts);
    const sig = r.parts.map(function (p) { return p.id; }).join('-');
    const k = bySig[sig];
    if (!k || r.score > k.score + 1e-9 || (Math.abs(r.score - k.score) <= 1e-9 && full && k.parts.length < k.topo.slots.length)) bySig[sig] = r;
  });
  ok.forEach(function (r) {
    r.duplicate = bySig[r.parts.map(function (p) { return p.id; }).join('-')] !== r;
    r.redundant = ok.some(function (k) {
      if (k === r || !k.feasible || k.parts.length >= r.parts.length) return false;
      return goal === 'band' ? (k.worst <= r.worst * 1.02) : (k.width >= r.width * 0.99);
    });
  });
  return ok.filter(function (r) { return !r.duplicate; });
}
