// Touchstone (.sNp) reading and writing, plus lookup of a port's reflection
// coefficient at an arbitrary frequency. Pure functions only.
import { cDiv } from './complex.js';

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

// Parse a 1..N-port Touchstone file. `nPortsHint` (from the .sNp extension)
// is used when present; otherwise the port count is inferred. Only the
// diagonal Skk of each frequency point is retained (all off-diagonal terms
// describe coupling to other ports, which we treat as matched to Z0).
// Returns { nPorts, z0, data: [{ f, diag: [{re,im} per port] }] }.
export function parseTouchstone(text, nPortsHint) {
  const lines = text.split('\n');
  let freqMult = 1e9, format = 'MA', z0 = 50, nPorts = nPortsHint || 0;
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
      const rIdx = parts.indexOf('R');
      if (rIdx >= 0 && rIdx + 1 < parts.length) z0 = parseFloat(parts[rIdx + 1]);
      continue;
    }
    if (line.charAt(0) === '[') {                        // Touchstone 2.0 keyword
      const m = line.match(/\[Number of Ports\]\s*(\d+)/i);
      if (m) nPorts = parseInt(m[1], 10);
      continue;
    }
    line.split(/[\s,]+/).forEach(function (t) {
      if (t.length) { const v = parseFloat(t); if (!isNaN(v)) nums.push(v); }
    });
  }
  if (!nPorts) nPorts = inferPorts(nums);
  if (!nPorts) return { nPorts: 0, z0: z0, data: [] };

  const recLen = 1 + 2 * nPorts * nPorts;
  const data = [];
  for (let i = 0; i + recLen <= nums.length; i += recLen) {
    const f = nums[i] * freqMult;
    const diag = [];
    for (let k = 0; k < nPorts; k++) {
      // Diagonal Skk sits at flat matrix index k·N+k for every N (this also
      // matches the special 2-port S11 S21 S12 S22 column ordering).
      const pair = i + 1 + (k * nPorts + k) * 2;
      diag.push(touchstoneComplex(nums[pair], nums[pair + 1], format));
    }
    data.push({ f: f, diag: diag });
  }
  data.sort(function (a, b) { return a.f - b.f; });
  return { nPorts: nPorts, z0: z0, data: data };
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
export function loadZAtFreq(f, data, port, fileZ0, z0, load) {
  if (data && data.length > 0) {
    const s11 = interpolateSParam(data, port, f);
    const num = { re: 1 + s11.re, im: s11.im };
    const den = { re: 1 - s11.re, im: -s11.im };
    let zUnnorm = cDiv(num, den);
    zUnnorm = { re: zUnnorm.re * fileZ0, im: zUnnorm.im * fileZ0 };
    return { re: zUnnorm.re / z0, im: zUnnorm.im / z0 };
  }
  return { re: load.re, im: load.im };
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
