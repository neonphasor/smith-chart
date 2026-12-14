// The design ↔ URL fragment codec behind shareable links. Pure functions only.
//
// A design is what's needed to rebuild the chart:
//   { z0, f, unit, zl: { r, x }, trace: { fmin, fmax }, parts, targets, ts }
//   z0       reference impedance, Ω
//   f, unit  design frequency as typed, and its unit ('kHz' | 'MHz' | 'GHz')
//   zl       load impedance, Ω
//   trace    S11 trace range, GHz (fmax may be NaN for "auto")
//   parts    chain entries, load side first: { id, dv } for lumped parts,
//            { id, dv, zc, eeff } for stubs, { id, theta, zc, eeff } for lines
//   targets  matching-target circles as Γ points ({ re, im }; |Γ| is the radius)
//   ts       name of the Touchstone file the load came from, or null
//   loadModel 'rlc' (default: X from the L or C that gives it at f) or 'fixed'
//            (the same R + jX at every frequency); written only when 'fixed'
//
// Parts keep their normalized values, so with the stored Z0 and frequency the
// network comes back exactly as it was drawn.
//
// The fragment is readable and uses only characters that are legal in a URL
// fragment, so it survives being pasted around:
//   v=1&z0=50&f=2&u=GHz&zl=25,-30&tr=0,10&p=sL:0.6;pC:1.2;line:0.785:50:1&t=0.1:0.2
import { COMPONENTS } from './components.js';

export const DESIGN_VERSION = 1;
export const FREQ_UNIT_NAMES = { 1e3: 'kHz', 1e6: 'MHz', 1e9: 'GHz' };
const UNIT_MULT = { kHz: 1e3, MHz: 1e6, GHz: 1e9 };

// 7 significant digits, without trailing zeros or exponent noise for plain values
function num(v) {
  if (!isFinite(v)) return '';
  const s = String(Number(v.toPrecision(7)));
  return s === '-0' ? '0' : s;
}
function parseNum(s) {
  if (s == null || s === '') return NaN;
  return Number(s);
}

function encodePart(p) {
  const c = COMPONENTS[p.id];
  if (c.line) return [p.id, num(p.theta), num(p.zc), num(p.eeff || 1)].join(':');
  if (c.stub) return [p.id, num(p.dv), num(p.zc), num(p.eeff || 1)].join(':');
  return [p.id, num(p.dv)].join(':');
}
function decodePart(s) {
  const f = s.split(':');
  const c = COMPONENTS[f[0]];
  if (!c) return null;
  const a = parseNum(f[1]);
  if (!isFinite(a)) return null;
  if (c.line || c.stub) {
    const zc = parseNum(f[2]), eeff = f[3] == null ? 1 : parseNum(f[3]);
    if (!(zc > 0) || !(eeff >= 1)) return null;
    return c.line ? { id: f[0], theta: a, zc: zc, eeff: eeff } : { id: f[0], dv: a, zc: zc, eeff: eeff };
  }
  return { id: f[0], dv: a };
}

export function encodeDesign(d) {
  const kv = [
    ['v', String(DESIGN_VERSION)],
    ['z0', num(d.z0)],
    ['f', num(d.f)],
    ['u', d.unit],
    ['zl', num(d.zl.r) + ',' + num(d.zl.x)],
    ['tr', num(d.trace.fmin) + ',' + num(d.trace.fmax)],
  ];
  if (d.parts.length) kv.push(['p', d.parts.map(encodePart).join(';')]);
  if (d.targets.length) kv.push(['t', d.targets.map(function (t) { return num(t.re) + ':' + num(t.im); }).join(';')]);
  if (d.ts) kv.push(['ts', encodeURIComponent(d.ts)]);
  if (d.loadModel === 'fixed') kv.push(['lm', 'fixed']);
  return kv.map(function (p) { return p[0] + '=' + p[1]; }).join('&');
}

// Returns the design, or null if the fragment isn't a design this version can
// read. Anything malformed rejects the whole link rather than half-loading it.
export function decodeDesign(fragment) {
  let s = String(fragment || '');
  if (s[0] === '#') s = s.slice(1);
  if (!s) return null;
  const m = {};
  s.split('&').forEach(function (pair) {
    const i = pair.indexOf('=');
    if (i <= 0) return;
    let v = pair.slice(i + 1);
    try { v = decodeURIComponent(v); } catch { /* keep as typed */ }
    m[pair.slice(0, i)] = v;
  });
  if (m.v !== String(DESIGN_VERSION)) return null;

  const z0 = parseNum(m.z0), f = parseNum(m.f);
  if (!(z0 > 0) || !(f >= 0)) return null;
  const unit = UNIT_MULT[m.u] ? m.u : null;
  if (!unit) return null;
  const zl = (m.zl || '').split(',').map(parseNum);
  if (zl.length !== 2 || !isFinite(zl[0]) || !isFinite(zl[1])) return null;
  const tr = (m.tr || '0,').split(',').map(parseNum);
  if (!(tr[0] >= 0)) return null;

  const parts = [];
  if (m.p) {
    const list = m.p.split(';');
    for (let i = 0; i < list.length; i++) {
      const p = decodePart(list[i]);
      if (!p) return null;
      parts.push(p);
    }
  }
  const targets = [];
  if (m.t) {
    const list = m.t.split(';');
    for (let i = 0; i < list.length; i++) {
      const g = list[i].split(':').map(parseNum);
      const rho = Math.hypot(g[0], g[1]);
      if (g.length !== 2 || !(rho > 0) || rho > 1 + 1e-9) return null;
      targets.push({ re: g[0], im: g[1], rho: Math.min(1, rho) });
    }
  }
  return {
    z0: z0, f: f, unit: unit, zl: { r: zl[0], x: zl[1] },
    trace: { fmin: tr[0], fmax: tr[1] }, parts: parts, targets: targets,
    ts: m.ts || null,
    loadModel: m.lm === 'fixed' ? 'fixed' : 'rlc',
  };
}

export function unitMultiplier(name) { return UNIT_MULT[name]; }
