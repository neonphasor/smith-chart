// Matching-network elements: their definitions, how each one moves an
// impedance, how its value scales with frequency, and how a pointer position
// maps to its value. Pure functions only: every reference impedance (z0) and
// frequency is passed in explicitly.
import { cAdd, cDiv, cInv, gToZ } from './complex.js';

// domain: which plane the element adds to (z=impedance, y=admittance)
// part:   're' (R/G) or 'im' (X/B) ; dir: sign of the allowed change
export const COMPONENTS = {
  sL: { type: 'series', kind: 'L', domain: 'z', part: 'im', dir: +1, name: 'Series inductor' },
  sC: { type: 'series', kind: 'C', domain: 'z', part: 'im', dir: -1, name: 'Series capacitor' },
  sR: { type: 'series', kind: 'R', domain: 'z', part: 're', dir: +1, name: 'Series resistor' },
  pL: { type: 'shunt',  kind: 'L', domain: 'y', part: 'im', dir: -1, name: 'Shunt inductor' },
  pC: { type: 'shunt',  kind: 'C', domain: 'y', part: 'im', dir: +1, name: 'Shunt capacitor' },
  pR: { type: 'shunt',  kind: 'R', domain: 'y', part: 're', dir: +1, name: 'Shunt resistor' },
  // Transmission-line stubs — add susceptance like a reactive element,
  // but the value is realized by a line of impedance Zc and some length. dir:0 → move both ways.
  tpo: { type: 'shunt',  kind: 'TL', domain: 'y', part: 'im', dir: 0, stub: true, term: 'open',  name: 'Shunt open stub' },
  tps: { type: 'shunt',  kind: 'TL', domain: 'y', part: 'im', dir: 0, stub: true, term: 'short', name: 'Shunt short stub' },
  tso: { type: 'series', kind: 'TL', domain: 'z', part: 'im', dir: 0, stub: true, term: 'open',  name: 'Series open stub' },
  tss: { type: 'series', kind: 'TL', domain: 'z', part: 'im', dir: 0, stub: true, term: 'short', name: 'Series short stub' },
  // Cascaded (through) series line — rotates Γ on a circle centred at (Zc−Z0)/(Zc+Z0)
  line:{ type: 'series', kind: 'TL', line: true, name: 'Series line (through)' },
};
export const CONSTRAINT_NAME = {
  'z.im': 'constant-resistance', 'z.re': 'constant-reactance',
  'y.im': 'constant-conductance', 'y.re': 'constant-susceptance',
};

// apply a lumped/stub component (signed normalized delta dv) to impedance z -> new z
export function applyComp(z, comp, dv) {
  if (comp.domain === 'z') {
    return comp.part === 're' ? { re: z.re + dv, im: z.im } : { re: z.re, im: z.im + dv };
  }
  let y = cInv(z);
  y = comp.part === 're' ? { re: y.re + dv, im: y.im } : { re: y.re, im: y.im + dv };
  return cInv(y);
}

// Cascaded (through) transmission line of normalized char. impedance zcn and
// electrical length θ:  z_in = zcn (z + j zcn tanθ) / (zcn + j z tanθ)
export function lineTransform(z, theta, zcn) {
  const t = Math.tan(theta);
  const num = cAdd(z, { re: 0, im: zcn * t });
  const den = cAdd({ re: zcn, im: 0 }, { re: -z.im * t, im: z.re * t });
  const ratio = cDiv(num, den);
  return { re: zcn * ratio.re, im: zcn * ratio.im };
}

// electrical length θ ∈ [0, π) that realizes delta dv for the given stub
export function stubTheta(comp, dv, zc, z0) {
  let t;
  if (comp.domain === 'z') {                 // series stub: reactance X = dv * z0
    const X = dv * z0;
    t = comp.term === 'short' ? X / zc : -zc / X;      // tanθ
  } else {                                   // shunt stub: susceptance B = dv / z0
    const B = dv / z0;
    t = comp.term === 'open' ? B * zc : -1 / (B * zc); // tanθ
  }
  let th = Math.atan(t);
  return ((th % Math.PI) + Math.PI) % Math.PI;
}

// apply any chain entry (dispatches lumped/stub vs through-line) to z
export function applyEntry(z, entry, z0) {
  const comp = COMPONENTS[entry.id];
  if (comp.line) return lineTransform(z, entry.theta, entry.zc / z0);
  return applyComp(z, comp, entry.dv);
}

// effective normalized delta (same units as entry.dv: reactance/susceptance/
// resistance/conductance) for a lumped or stub component at frequency f,
// given it was solved to realize entry.dv at f_design. Shared by the chain
// impedance sweep and the ABCD-based S-parameter export.
export function entryDeltaAtFreq(comp, entry, f, f_design, z0) {
  const Rf = f / f_design;
  if (comp.stub) {
    const theta = stubTheta(comp, entry.dv, entry.zc, z0);
    const theta_f = theta * Rf;
    if (comp.domain === 'z') {                 // series stub: reactance X = dv * z0
      const X_f = comp.term === 'short' ? entry.zc * Math.tan(theta_f) : -entry.zc / Math.tan(theta_f);
      return X_f / z0;
    }
    const B_f = comp.term === 'open' ? Math.tan(theta_f) / entry.zc : -1 / (entry.zc * Math.tan(theta_f)); // shunt stub: susceptance B = dv / z0
    return B_f * z0;
  }
  if (comp.domain === 'z') {
    if (comp.part === 'im') {
      if (comp.kind === 'L') return entry.dv * Rf;
      if (comp.kind === 'C') return entry.dv / Rf;
    }
  } else if (comp.part === 'im') {
    if (comp.kind === 'C') return entry.dv * Rf;
    if (comp.kind === 'L') return entry.dv / Rf;
  }
  return entry.dv; // series R / shunt G: frequency independent
}

// apply any chain entry at frequency f, where entry was designed for f_design
export function applyEntryAtFreq(z, entry, f, f_design, z0) {
  if (f_design <= 0) return applyEntry(z, entry, z0);
  const comp = COMPONENTS[entry.id];
  if (comp.line) {
    const Rf = f / f_design;
    return lineTransform(z, entry.theta * Rf, entry.zc / z0);
  }
  return applyComp(z, comp, entryDeltaAtFreq(comp, entry, f, f_design, z0));
}

// ---------- Constraint circles (where a component can move the point) ----------
export function constraintOf(comp, zc) {
  if (comp.domain === 'z') {
    if (comp.part === 'im') { const r = zc.re; return { kind: 'circle', cx: r / (1 + r), cy: 0, rad: 1 / (1 + r) }; }
    const x = zc.im;
    if (Math.abs(x) < 1e-6) return { kind: 'line' };
    return { kind: 'circle', cx: 1, cy: 1 / x, rad: 1 / Math.abs(x) };
  }
  const yc = cInv(zc);
  if (comp.part === 'im') { const g = yc.re; return { kind: 'circle', cx: -g / (1 + g), cy: 0, rad: 1 / (1 + g) }; }
  const b = yc.im;
  if (Math.abs(b) < 1e-6) return { kind: 'line' };
  return { kind: 'circle', cx: -1, cy: -1 / b, rad: 1 / Math.abs(b) };
}
export function projectOnto(g, con) {
  if (con.kind === 'line') return { re: g.re, im: 0 };
  let dx = g.re - con.cx, dy = g.im - con.cy, d = Math.hypot(dx, dy) || 1e-9;
  return { re: con.cx + dx / d * con.rad, im: con.cy + dy / d * con.rad };
}
export function variedValue(comp, z) {
  if (comp.domain === 'z') return comp.part === 're' ? z.re : z.im;
  const y = cInv(z);
  return comp.part === 're' ? y.re : y.im;
}

// Given the impedance feeding a component (zIn), the pointer position as a
// reflection coefficient gm, and (for a line) its Zc, solve the component's
// parameter. Returns { dv, con } for lumped/stub parts or { theta } for a line.
export function solveParam(comp, zIn, gm, z0, zcForLine) {
  if (comp.line) {
    const zcn = (zcForLine || z0) / z0;
    const rho = (zcn - 1) / (zcn + 1);
    const wc = cDiv({ re: zIn.re - zcn, im: zIn.im }, { re: zIn.re + zcn, im: zIn.im });
    const wm = cDiv({ re: gm.re - rho, im: gm.im }, { re: 1 - rho * gm.re, im: -rho * gm.im });
    let d = Math.atan2(wc.im, wc.re) - Math.atan2(wm.im, wm.re);
    d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    return { theta: d / 2 };
  }
  const con = constraintOf(comp, zIn);
  const proj = projectOnto(gm, con);
  let dv = variedValue(comp, gToZ(proj)) - variedValue(comp, zIn);
  if (comp.dir > 0) dv = Math.max(0, dv);
  else if (comp.dir < 0) dv = Math.min(0, dv);
  return { dv: dv, con: con };
}

// ---------- Physical values of placed parts (for the part editor) ----------
// A chain entry stores a normalized delta (dv). These convert between that and
// the value a person types: henries, farads or ohms for lumped parts, and the
// electrical length θ (radians) for stubs.

// Physical value (H, F or Ω) of a lumped part with normalized delta dv at
// frequency f. NaN when it has no finite value (L/C at f = 0, or dv = 0).
export function lumpedValue(comp, dv, z0, f) {
  const w = 2 * Math.PI * f;
  if (comp.part === 're') return comp.domain === 'z' ? dv * z0 : (dv > 0 ? z0 / dv : NaN);
  if (!(f > 0) || dv === 0) return NaN;
  if (comp.domain === 'z') return comp.kind === 'L' ? dv * z0 / w : 1 / (w * Math.abs(dv) * z0);
  return comp.kind === 'C' ? dv / (z0 * w) : z0 / (w * Math.abs(dv));
}

// Inverse of lumpedValue: the normalized delta for a value in H, F or Ω.
// NaN for values that aren't positive and finite, or L/C at f = 0.
export function lumpedDv(comp, value, z0, f) {
  if (!(value > 0) || !isFinite(value)) return NaN;
  const w = 2 * Math.PI * f;
  if (comp.part === 're') return comp.domain === 'z' ? value / z0 : z0 / value;
  if (!(f > 0)) return NaN;
  if (comp.domain === 'z') return comp.kind === 'L' ? w * value / z0 : -1 / (w * value * z0);
  return comp.kind === 'C' ? w * value * z0 : -z0 / (w * value);
}

// Normalized delta of a stub of characteristic impedance zc and electrical
// length theta (radians). Inverse of stubTheta for theta in (0, π).
export function stubDv(comp, theta, zc, z0) {
  const t = Math.tan(theta);
  if (comp.domain === 'z') {
    const X = comp.term === 'short' ? zc * t : -zc / t;
    return X / z0;
  }
  const B = comp.term === 'open' ? t / zc : -1 / (zc * t);
  return B * z0;
}
