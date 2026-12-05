// Whole-network calculations: ABCD chain matrices, ABCD → S conversion and
// frequency sweeps used by the S11 trace and the S1P/S2P exports.
// Pure functions only: the component list, frequencies and z0 are arguments.
import { C_ONE, C_ZERO, cAdd, cDiv, cMul, cSub, zToG } from './complex.js';
import { COMPONENTS, applyEntryAtFreq, entryDeltaAtFreq } from './components.js';

export function matMul(m1, m2) {
  return {
    A: cAdd(cMul(m1.A, m2.A), cMul(m1.B, m2.C)),
    B: cAdd(cMul(m1.A, m2.B), cMul(m1.B, m2.D)),
    C: cAdd(cMul(m1.C, m2.A), cMul(m1.D, m2.C)),
    D: cAdd(cMul(m1.C, m2.B), cMul(m1.D, m2.D)),
  };
}

// ABCD matrix of one chain entry at frequency f (entry designed at f_design)
export function entryABCD(entry, f, f_design, z0) {
  const comp = COMPONENTS[entry.id];
  if (comp.line) {
    const Rf = f_design > 0 ? f / f_design : 1;
    const theta = entry.theta * Rf, zc = entry.zc;
    const cosT = Math.cos(theta), sinT = Math.sin(theta);
    return { A: { re: cosT, im: 0 }, B: { re: 0, im: zc * sinT }, C: { re: 0, im: sinT / zc }, D: { re: cosT, im: 0 } };
  }
  const dv_f = f_design > 0 ? entryDeltaAtFreq(comp, entry, f, f_design, z0) : entry.dv;
  if (comp.domain === 'z') {                  // series branch: Z = dv*z0 (real for R, reactive for L/C/stub)
    const Z = comp.part === 're' ? { re: dv_f * z0, im: 0 } : { re: 0, im: dv_f * z0 };
    return { A: C_ONE, B: Z, C: C_ZERO, D: C_ONE };
  }
  const Y = comp.part === 're' ? { re: dv_f / z0, im: 0 } : { re: 0, im: dv_f / z0 }; // shunt branch: Y = dv/z0
  return { A: C_ONE, B: C_ZERO, C: Y, D: C_ONE };
}

// Total ABCD of the matching network alone (source side -> load side),
// excluding the load itself. comps[0] sits next to the load.
export function networkABCD(comps, f, f_design, z0) {
  let m = { A: C_ONE, B: C_ZERO, C: C_ZERO, D: C_ONE };
  for (let i = comps.length - 1; i >= 0; i--) m = matMul(m, entryABCD(comps[i], f, f_design, z0));
  return m;
}

// ABCD → S (2-port, real reference Z0) for the matching network alone
// (load excluded — this describes the network as an insertable 2-port).
export function abcdToS(m, z0) {
  const Az0 = { re: m.A.re * z0, im: m.A.im * z0 };
  const Cz02 = { re: m.C.re * z0 * z0, im: m.C.im * z0 * z0 };
  const Dz0 = { re: m.D.re * z0, im: m.D.im * z0 };
  const denom = cAdd(cAdd(Az0, m.B), cAdd(Cz02, Dz0));               // A*Z0 + B + C*Z0^2 + D*Z0
  const detAD_BC = cSub(cMul(m.A, m.D), cMul(m.B, m.C));             // AD - BC
  const s11 = cDiv(cSub(cAdd(Az0, m.B), cAdd(Cz02, Dz0)), denom);    // (AZ0+B-CZ0^2-DZ0) / denom
  const s22 = cDiv(cAdd(cSub(m.B, Az0), cSub(Dz0, Cz02)), denom);    // (-AZ0+B-CZ0^2+DZ0) / denom
  const s21 = cDiv({ re: 2 * z0, im: 0 }, denom);
  const s12 = cDiv({ re: 2 * detAD_BC.re * z0, im: 2 * detAD_BC.im * z0 }, denom);
  return { s11: s11, s21: s21, s12: s12, s22: s22 };
}

// Frequency points for export sweeps: reuses the measured points when an
// S-parameter file is loaded, otherwise a linear sweep over the trace
// Fmin..Fmax range (defaulting to 0..2x the design frequency).
// 0 Hz (and below) is always left out: a series C, shunt L or shorted stub is
// infinite there, so the network has no finite value to export.
//   fminField, fmaxField: Hz (fmaxField may be NaN); measured: parsed file data or null
export function sweepFrequencies(fminField, fmaxField, f_d, measured) {
  let freqs;
  if (measured && measured.length > 0) {
    const fmax = isFinite(fmaxField) && fmaxField > fminField ? fmaxField : Infinity;
    freqs = measured.map(function (dp) { return dp.f; })
      .filter(function (f) { return f >= fminField && f <= fmax; });
  } else {
    const fmax = isFinite(fmaxField) && fmaxField > fminField ? fmaxField : (f_d > 0 ? f_d * 2 : 1e10);
    const N = 401;
    freqs = [];
    for (let i = 0; i < N; i++) freqs.push(fminField + (fmax - fminField) * i / (N - 1));
  }
  return freqs.filter(function (f) { return f > 0; });
}

// S11 of the complete network (matching chain + load) at each frequency,
// referenced to z0. loadZAtFreq(f) gives the normalized load impedance.
export function computeS11Sweep(freqs, loadZAtFreq, comps, f_d, z0) {
  return freqs.map(function (f) {
    let z = loadZAtFreq(f);
    for (let i = 0; i < comps.length; i++) z = applyEntryAtFreq(z, comps[i], f, f_d, z0);
    return { f: f, s11: zToG(z) };
  });
}

// 2-port S-parameters of the matching network alone (load excluded) at
// each frequency, referenced to z0.
export function computeS2PSweep(freqs, comps, f_d, z0) {
  return freqs.map(function (f) {
    return Object.assign({ f: f }, abcdToS(networkABCD(comps, f, f_d, z0), z0));
  });
}
