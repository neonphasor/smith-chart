// The matching chain on the chart: node impedances, Γ paths of each part, and hit-testing.

// ---------- Chain ----------
import { zToG } from '../rf/complex.js';
import { COMPONENTS, applyComp, lineTransform } from '../rf/components.js';
import { applyEntry, getZ0 } from './params.js';
import { S } from './state.js';
import { gToC } from './view.js';
export function chainNodes() {
  let z = { re: S.load.re, im: S.load.im };
  const arr = [{ z: { re: z.re, im: z.im } }];
  S.comps.forEach(function (c) {
    z = applyEntry(z, c);
    arr.push({ z: { re: z.re, im: z.im } });
  });
  return arr;
}
export function currentZ() {
  const n = chainNodes();
  return n[n.length - 1].z;
}
// impedance feeding component `index` (state after components 0..index-1)
export function prefixNode(index) {
  let z = { re: S.load.re, im: S.load.im };
  for (let i = 0; i < index; i++) z = applyEntry(z, S.comps[i]);
  return z;
}
// nearest draggable node within `tol` px: { load:true } for the load, { index:i }
// for a component's output node, or null.
export function hitNode(mouse, tol) {
  let bestD = tol || 9, hit = null;
  const lg = zToG(S.load), lc = gToC(lg.re, lg.im);
  let d = Math.hypot(lc[0] - mouse.x, lc[1] - mouse.y);
  if (d < bestD) { bestD = d; hit = { load: true }; }
  let z = { re: S.load.re, im: S.load.im };
  for (let i = 0; i < S.comps.length; i++) {
    z = applyEntry(z, S.comps[i]);
    const g = zToG(z), c = gToC(g.re, g.im);
    d = Math.hypot(c[0] - mouse.x, c[1] - mouse.y);
    if (d < bestD) { bestD = d; hit = { index: i }; }
  }
  return hit;
}

// Adaptively sample a parametric Γ curve fΓ(t), t∈[0,1], subdividing until each
// segment is visually straight in canvas pixels. Guarantees smooth arcs regardless
// of how non-uniform the t→angle mapping is (fixes coarse/jagged circles).
export function adaptivePath(fG) {
  const TOL = 0.35, MAXSEG = 22, MAXDEPTH = 9;
  const g0 = fG(0), pts = [g0];
  (function recurse(t0, a, t1, b, depth) {
    const tm = (t0 + t1) / 2, gm = fG(tm);
    const pa = gToC(a.re, a.im), pb = gToC(b.re, b.im), pm = gToC(gm.re, gm.im);
    const dx = pb[0] - pa[0], dy = pb[1] - pa[1], L = Math.hypot(dx, dy) || 1e-9;
    const dev = Math.abs((pm[0] - pa[0]) * dy - (pm[1] - pa[1]) * dx) / L;
    if (depth < MAXDEPTH && (dev > TOL || L > MAXSEG)) {
      recurse(t0, a, tm, gm, depth + 1);
      recurse(tm, gm, t1, b, depth + 1);
    } else {
      pts.push(b);
    }
  })(0, g0, 1, fG(1), 0);
  return pts;
}
// Γ trajectory produced by applying `comp` with delta 0..dv
export function pathGamma(zStart, comp, dv) {
  return adaptivePath(function (t) { return zToG(applyComp(zStart, comp, dv * t)); });
}
// Γ trajectory of a through line, θ swept 0..theta
export function pathLine(zStart, theta, zcn) {
  return adaptivePath(function (t) { return zToG(lineTransform(zStart, theta * t, zcn)); });
}
// trajectory for any committed chain entry
export function pathEntry(zStart, entry) {
  const comp = COMPONENTS[entry.id];
  if (comp.line) return pathLine(zStart, entry.theta, entry.zc / getZ0());
  return pathGamma(zStart, comp, entry.dv);
}

export function traceAt(mouse, tol) {
  let z = { re: S.load.re, im: S.load.im }, best = -1, bestD = tol || 6;
  for (let i = 0; i < S.comps.length; i++) {
    const pts = pathEntry(z, S.comps[i]);
    for (let k = 1; k < pts.length; k++) {
      const a = gToC(pts[k - 1].re, pts[k - 1].im), b = gToC(pts[k].re, pts[k].im);
      const d = distToSeg(mouse.x, mouse.y, a[0], a[1], b[0], b[1]);
      if (d < bestD) { bestD = d; best = i; }
    }
    z = applyEntry(z, S.comps[i]);
  }
  return best;
}
export function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
