// Number and component-value formatting. Pure functions only.
import { stubTheta } from './components.js';

export function fmt(n) {
  if (!isFinite(n)) return '∞';
  const a = Math.abs(n);
  if (a >= 1000) return n.toFixed(0);
  if (a >= 100) return n.toFixed(1);
  if (a >= 1) return n.toFixed(3);
  return n.toFixed(4);
}
export function cplx(re, im) {
  if (!isFinite(re) || !isFinite(im)) return '∞';
  return fmt(re) + (im >= 0 ? ' + j' : ' − j') + fmt(Math.abs(im));
}
export function fmtN(n) { return !isFinite(n) ? '∞' : String(Math.round(n * 100) / 100); }
export function fmtZc(v) { return v % 1 === 0 ? String(v) : v.toFixed(1); }

// units: array of [threshold, divisor, suffix], descending
export function engFmt(val, units) {
  const a = Math.abs(val);
  for (let i = 0; i < units.length; i++) {
    if (a >= units[i][0] || i === units.length - 1) {
      const v = val / units[i][1];
      return (Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i][2];
    }
  }
  return val.toString();
}
export const L_UNITS = [[1, 1, 'H'], [1e-3, 1e-3, 'mH'], [1e-6, 1e-6, 'µH'], [1e-9, 1e-9, 'nH'], [0, 1e-12, 'pH']];
export const C_UNITS = [[1e-6, 1e-6, 'µF'], [1e-9, 1e-9, 'nF'], [1e-12, 1e-12, 'pF'], [0, 1e-15, 'fF']];
export const R_UNITS = [[1e6, 1e6, 'MΩ'], [1e3, 1e3, 'kΩ'], [0, 1, 'Ω']];
export const LEN_UNITS = [[1, 1, 'm'], [1e-2, 1e-2, 'cm'], [0, 1e-3, 'mm']];
export const FREQ_UNITS = [[1e9, 1e9, 'GHz'], [1e6, 1e6, 'MHz'], [1e3, 1e3, 'kHz'], [0, 1, 'Hz']];
export const C_LIGHT = 299792458;

// Physical value / length text for a component with normalized delta dv.
//   inst: the placed entry ({ theta, zc, eeff } for lines/stubs), may be null
//   stubDefaults: { zc, eeff } used for a stub when inst is null
// Returns { text, ok }.
export function compValue(comp, dv, inst, z0, f, stubDefaults) {
  const w = 2 * Math.PI * f;

  if (comp.line) {
    const th = inst.theta, eeff = inst.eeff || 1;
    const frac = th / (2 * Math.PI);
    let s = frac.toFixed(3) + 'λ · ' + (th * 180 / Math.PI).toFixed(1) + '°';
    if (f > 0) s += ' · ' + engFmt(frac * (C_LIGHT / f) / Math.sqrt(eeff), LEN_UNITS);
    return { text: s, ok: true };
  }

  if (comp.stub) {
    const p = inst || stubDefaults;
    const th = stubTheta(comp, dv, p.zc, z0);
    const frac = th / (2 * Math.PI);                 // length in wavelengths
    let s = frac.toFixed(3) + 'λ · ' + (th * 180 / Math.PI).toFixed(1) + '°';
    if (f > 0) s += ' · ' + engFmt(frac * (C_LIGHT / f) / Math.sqrt(p.eeff), LEN_UNITS);
    return { text: s, ok: true };
  }

  if (comp.domain === 'z' && comp.part === 're') return { text: engFmt(dv * z0, R_UNITS), ok: true };      // series R
  if (comp.domain === 'y' && comp.part === 're') return { text: engFmt(1 / (dv / z0), R_UNITS), ok: true }; // shunt R
  if (!f) return { text: '— (set frequency)', ok: false };
  if (comp.domain === 'z') {            // series reactance: X = dv * z0
    const X = dv * z0;
    if (comp.kind === 'L') return { text: engFmt(X / w, L_UNITS), ok: true };
    return { text: engFmt(1 / (w * Math.abs(X)), C_UNITS), ok: true };
  }
  // shunt susceptance: B = dv / z0
  const B = dv / z0;
  if (comp.kind === 'C') return { text: engFmt(B / w, C_UNITS), ok: true };
  return { text: engFmt(1 / (w * Math.abs(B)), L_UNITS), ok: true };
}

export function deltaText(comp, dv) {
  if (comp.domain === 'z') return (comp.part === 're' ? 'Δr = ' : 'Δx = ') + (dv >= 0 ? '+' : '−') + fmt(Math.abs(dv));
  return (comp.part === 're' ? 'Δg = ' : 'Δb = ') + (dv >= 0 ? '+' : '−') + fmt(Math.abs(dv));
}
