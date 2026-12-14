// Touchstone (.sNp) reading and writing, plus lookup of a port's reflection
// coefficient at an arbitrary frequency. Pure functions only.
import { cAdd, cDiv, cMul, cSub } from './complex.js';

// one (real, imag) Touchstone pair → complex, per the file's data format
export function touchstoneComplex(a, b, format) {
  if (format === 'RI') return { re: a, im: b };
  const ang = b * Math.PI / 180;
  const mag = format === 'DB' ? Math.pow(10, a / 20) : a;   // DB else MA
  return { re: mag * Math.cos(ang), im: mag * Math.sin(ang) };
}

// Infer the port count from a flat list of data numbers: an N-port record is
// 1 + 2·N² numbers, and frequencies are non-decreasing. Pick the smallest N
// that divides the stream evenly and yields a monotonic frequency column.
export function inferPorts(nums) {
  for (let N = 1; N <= 16; N++) {
    const recLen = 1 + 2 * N * N;
    if (nums.length < recLen || nums.length % recLen !== 0) continue;
    let ok = true, prev = -Infinity;
    for (let i = 0; i < nums.length; i += recLen) {
      if (nums[i] < prev) { ok = false; break; }
      prev = nums[i];
    }
    if (ok) return N;
  }
  return 0;
}

// ---------- small complex-matrix helpers (Y/Z → S conversion) ----------
function cmatIdentity(n) {
  const m = [];
  for (let r = 0; r < n; r++) { m.push([]); for (let c = 0; c < n; c++) m[r].push({ re: r === c ? 1 : 0, im: 0 }); }
  return m;
}
function cmatInverse(a) {
  const n = a.length, m = a.map(function (row) { return row.slice(); }), inv = cmatIdentity(n);
  for (let col = 0; col < n; col++) {
    let piv = col, best = -1;
    for (let r = col; r < n; r++) { const mag = Math.hypot(m[r][col].re, m[r][col].im); if (mag > best) { best = mag; piv = r; } }
    if (!(best > 0)) return null;                                   // singular
    [m[col], m[piv]] = [m[piv], m[col]]; [inv[col], inv[piv]] = [inv[piv], inv[col]];
    const p = m[col][col];
    for (let c = 0; c < n; c++) { m[col][c] = cDiv(m[col][c], p); inv[col][c] = cDiv(inv[col][c], p); }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col];
      for (let c = 0; c < n; c++) { m[r][c] = cSub(m[r][c], cMul(f, m[col][c])); inv[r][c] = cSub(inv[r][c], cMul(f, inv[col][c])); }
    }
  }
  return inv;
}
// S = (P − I)(P + I)⁻¹ for a normalized impedance matrix P = Z/R, and
// S = (I − P)(I + P)⁻¹ for a normalized admittance matrix P = Y·R.
export function normalizedToS(P, param) {
  const n = P.length, aSign = param === 'Y' ? -1 : 1;
  const A = [], B = [];
  for (let r = 0; r < n; r++) {
    A.push([]); B.push([]);
    for (let c = 0; c < n; c++) {
      const d = r === c ? 1 : 0;
      // Z: A = P − I, B = P + I.   Y: A = I − P, B = I + P.
      A[r].push({ re: aSign * (P[r][c].re - d), im: aSign * P[r][c].im });
      B[r].push({ re: P[r][c].re + d, im: P[r][c].im });
    }
  }
  const Bi = cmatInverse(B);
  if (!Bi) return null;
  const S = [];
  for (let r = 0; r < n; r++) {
    S.push([]);
    for (let c = 0; c < n; c++) {
      let acc = { re: 0, im: 0 };
      for (let k = 0; k < n; k++) acc = cAdd(acc, cMul(A[r][k], Bi[k][c]));
      S[r].push(acc);
    }
  }
  return S;
}

// Parse a 1..N-port Touchstone file (v1.x or v2.0). `nPortsHint` (from the
// .sNp extension) is used when present; otherwise the port count comes from
// [Number of Ports] or is inferred. Only the diagonal Skk of each frequency
// point is kept (off-diagonal terms describe coupling to other ports, which we
// treat as matched to Z0).
//   - S, Y and Z parameter files are supported; Y/Z data is converted to S
//     using the reference resistance R (v1 Y/Z values are normalized to R,
//     v2.0 values are not). H and G files are rejected.
//   - A 2-port noise-parameter block (v1: the first record whose frequency is
//     not above the last network frequency; v2.0: [Noise Data]) ends the data.
// Returns { nPorts, z0, param, data: [{ f, diag: [{re,im} per port]}] }, plus
// `error` (a message for the user) when the file can't be used.
export function parseTouchstone(text, nPortsHint) {
  const lines = text.split('\n');
  let freqMult = 1e9, format = 'MA', z0 = 50, nPorts = nPortsHint || 0, param = 'S';
  let v2 = false, order2121 = true;              // 2-port column order: 11 21 12 22
  const nums = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].split('!')[0].trim();          // strip inline comments
    if (!line) continue;
    if (line.charAt(0) === '#') {
      const parts = line.substring(1).trim().split(/\s+/).map(function (s) { return s.toUpperCase(); });
      if (parts.indexOf('HZ') >= 0) freqMult = 1;
      else if (parts.indexOf('KHZ') >= 0) freqMult = 1e3;
      else if (parts.indexOf('MHZ') >= 0) freqMult = 1e6;
      else if (parts.indexOf('GHZ') >= 0) freqMult = 1e9;
      if (parts.indexOf('MA') >= 0) format = 'MA';
      else if (parts.indexOf('DB') >= 0) format = 'DB';
      else if (parts.indexOf('RI') >= 0) format = 'RI';
      ['S', 'Y', 'Z', 'H', 'G'].forEach(function (p) { if (parts.indexOf(p) >= 0) param = p; });
      const rIdx = parts.indexOf('R');
      if (rIdx >= 0 && rIdx + 1 < parts.length) z0 = parseFloat(parts[rIdx + 1]);
      continue;
    }
    if (line.charAt(0) === '[') {                        // Touchstone 2.0 keyword
      const m = line.match(/\[Number of Ports\]\s*(\d+)/i);
      if (m) nPorts = parseInt(m[1], 10);
      if (/^\[Version\]\s*2/i.test(line)) v2 = true;
      const o = line.match(/\[Two-Port Data Order\]\s*(\d\d_\d\d)/i);
      if (o) order2121 = o[1] === '21_12';
      if (/^\[(Noise Data|End)\]/i.test(line)) break;
      continue;
    }
    const vals = [];
    line.split(/[\s,]+/).forEach(function (t) {
      if (t.length) { const v = parseFloat(t); if (!isNaN(v)) vals.push(v); }
    });
    // v1 2-port noise block: starts at a record boundary with a frequency that
    // is not above the last network-data frequency.
    if (nPorts === 2 && vals.length) {
      const recLen = 9;
      if (nums.length >= recLen && nums.length % recLen === 0 && vals[0] <= nums[nums.length - recLen]) break;
    }
    for (let k = 0; k < vals.length; k++) nums.push(vals[k]);
  }
  if (param === 'H' || param === 'G') {
    return { nPorts: 0, z0: z0, param: param, data: [], error: param + '-parameter files are not supported. Export S-parameters instead.' };
  }
  if (!nPorts) nPorts = inferPorts(nums);
  if (!nPorts) return { nPorts: 0, z0: z0, param: param, data: [] };

  // flat position of matrix element (r, c) within a record
  function flatIndex(r, c) {
    if (nPorts === 2 && order2121) return c * 2 + r;     // 11 21 12 22
    return r * nPorts + c;                               // row-major
  }
  const recLen = 1 + 2 * nPorts * nPorts;
  const data = [];
  for (let i = 0; i + recLen <= nums.length; i += recLen) {
    const f = nums[i] * freqMult;
    const diag = [];
    if (param === 'S') {
      for (let k = 0; k < nPorts; k++) {
        const pair = i + 1 + flatIndex(k, k) * 2;
        diag.push(touchstoneComplex(nums[pair], nums[pair + 1], format));
      }
    } else {
      // Y/Z: read the full matrix, normalize to R, convert to S, keep Skk
      const scale = v2 ? (param === 'Z' ? 1 / z0 : z0) : 1;
      const P = [];
      for (let r = 0; r < nPorts; r++) {
        P.push([]);
        for (let c = 0; c < nPorts; c++) {
          const pair = i + 1 + flatIndex(r, c) * 2;
          const v = touchstoneComplex(nums[pair], nums[pair + 1], format);
          P[r].push({ re: v.re * scale, im: v.im * scale });
        }
      }
      const Sm = normalizedToS(P, param);
      if (!Sm) continue;                                 // singular point: skip it
      for (let k = 0; k < nPorts; k++) diag.push(Sm[k][k]);
    }
    data.push({ f: f, diag: diag });
  }
  data.sort(function (a, b) { return a.f - b.f; });
  return { nPorts: nPorts, z0: z0, param: param, data: data };
}

// If f lies outside the file's frequency range, returns { fmin, fmax } (the
// load is then taken from the nearest end point); otherwise null.
export function freqOutOfRange(data, f) {
  if (!data || data.length === 0) return null;
  const fmin = data[0].f, fmax = data[data.length - 1].f;
  return f < fmin || f > fmax ? { fmin: fmin, fmax: fmax } : null;
}

// reflection coefficient of `port` (0-based) at a stored data point
export function portRefl(dp, port) { return dp.diag[port] || dp.diag[0]; }

// Linearly interpolate (in re/im) a port's reflection coefficient at freq.
// Outside the file's range the nearest end point is returned.
export function interpolateSParam(data, port, freq) {
  if (!data || data.length === 0) return null;
  if (freq <= data[0].f) return portRefl(data[0], port);
  const last = data.length - 1;
  if (freq >= data[last].f) return portRefl(data[last], port);
  for (let i = 0; i < last; i++) {
    if (freq >= data[i].f && freq <= data[i + 1].f) {
      const f0 = data[i].f, f1 = data[i + 1].f;
      const s0 = portRefl(data[i], port), s1 = portRefl(data[i + 1], port);
      const t = (freq - f0) / (f1 - f0);
      return { re: s0.re + t * (s1.re - s0.re), im: s0.im + t * (s1.im - s0.im) };
    }
  }
  return null;
}

// Normalized (to z0) load impedance at frequency f: from the S-parameter data
// (referenced to fileZ0) when a file is loaded, otherwise the fixed load.
// A typed-in load (normalized z at the design frequency f0) at frequency f.
// model 'rlc': R in series with the inductor (X > 0) or capacitor (X < 0)
// that gives X at f0, so the reactance scales as f/f0 or f0/f. 'fixed' (or
// no design frequency): the same z at every frequency.
export function modelLoadAtFreq(load, f, f0, model) {
  if (model !== 'rlc' || !(f0 > 0) || load.im === 0) return { re: load.re, im: load.im };
  if (!(f > 0)) return { re: load.re, im: load.im > 0 ? 0 : -1e12 };
  return { re: load.re, im: load.im > 0 ? load.im * f / f0 : load.im * f0 / f };
}

// f0, model: the typed-in load's frequency model (see modelLoadAtFreq);
// without them the typed-in load is the same at every frequency.
export function loadZAtFreq(f, data, port, fileZ0, z0, load, f0, model) {
  if (data && data.length > 0) {
    const s11 = interpolateSParam(data, port, f);
    const num = { re: 1 + s11.re, im: s11.im };
    const den = { re: 1 - s11.re, im: -s11.im };
    let zUnnorm = cDiv(num, den);
    zUnnorm = { re: zUnnorm.re * fileZ0, im: zUnnorm.im * fileZ0 };
    return { re: zUnnorm.re / z0, im: zUnnorm.im / z0 };
  }
  return modelLoadAtFreq(load, f, f0, model);
}

// Serialize a frequency sweep as a 1-port Touchstone (.s1p) file, RI format.
export function toS1P(sweep, z0, date) {
  const lines = [
    '! Exported from Smith Chart tool — S11 looking into the matching network + load',
    '! ' + (date || new Date()).toISOString(),
    '# HZ S RI R ' + z0,
  ];
  sweep.forEach(function (p) {
    lines.push(p.f.toPrecision(10) + ' ' + p.s11.re.toFixed(6) + ' ' + p.s11.im.toFixed(6));
  });
  return lines.join('\n') + '\n';
}

// Serialize a frequency sweep as a 2-port Touchstone (.s2p) file, RI format.
// Describes the matching network alone (load excluded), as an insertable
// 2-port referenced to Z0 on both ports.
export function toS2P(sweep, z0, date) {
  const lines = [
    '! Exported from Smith Chart tool — S-parameters of the matching network alone (load excluded)',
    '! ' + (date || new Date()).toISOString(),
    '# HZ S RI R ' + z0,
  ];
  sweep.forEach(function (p) {
    lines.push([
      p.f.toPrecision(10),
      p.s11.re.toFixed(6), p.s11.im.toFixed(6),
      p.s21.re.toFixed(6), p.s21.im.toFixed(6),
      p.s12.re.toFixed(6), p.s12.im.toFixed(6),
      p.s22.re.toFixed(6), p.s22.im.toFixed(6),
    ].join(' '));
  });
  return lines.join('\n') + '\n';
}
