// Two-element L-network matching. Pure functions only.
//
// The chain is built from the load toward the source, so a solution lists its
// parts in that order: parts[0] sits next to the load (or next to whatever the
// network already has), parts[1] toward the source. Each part is a chain entry
// ({ id, dv }) that can be pushed straight onto the network.
import { cInv } from './complex.js';

const EPS = 1e-9;

function seriesPart(x) { return { id: x > 0 ? 'sL' : 'sC', dv: x }; }
function shuntPart(b)  { return { id: b > 0 ? 'pC' : 'pL', dv: b }; }

// Every lumped L-network (series/shunt L and C) that moves the normalized
// impedance z to z = 1. Up to four solutions:
//   series-first: needs r ≤ 1; the series part lands on the g = 1 circle
//   shunt-first:  needs g ≤ 1; the shunt part lands on the r = 1 circle
// A part whose value would be zero is left out, so a point already on one of
// those circles gets a one-part solution. Returns [] when z is already matched
// or can't be matched (on or outside the unit circle: r ≤ 0).
export function lNetworks(z) {
  if (!(z.re > EPS) || !isFinite(z.re) || !isFinite(z.im)) return [];
  if (Math.abs(z.re - 1) < 1e-7 && Math.abs(z.im) < 1e-7) return [];
  const out = [], seen = {};
  function add(kind, parts) {
    parts = parts.filter(function (p) { return Math.abs(p.dv) > 1e-7; });
    if (!parts.length) return;
    const key = parts.map(function (p) { return p.id + ':' + p.dv.toFixed(9); }).join('|');
    if (seen[key]) return;
    seen[key] = true;
    out.push({ kind: kind, parts: parts });
  }
  const r = z.re, x = z.im;
  // series first: r + j(x + X) must have g = 1, i.e. (x + X)² = r − r²
  if (r <= 1 + EPS) {
    const s = Math.sqrt(Math.max(0, r - r * r));
    [s, -s].forEach(function (xNew) {
      const X = xNew - x;
      const y = cInv({ re: r, im: xNew });         // = 1 + j b'
      add('series-first', [seriesPart(X), shuntPart(-y.im)]);
    });
  }
  // shunt first: g + j(b + B) must have r = 1, i.e. (b + B)² = g − g²
  const y = cInv(z), g = y.re, b = y.im;
  if (g <= 1 + EPS) {
    const s = Math.sqrt(Math.max(0, g - g * g));
    [s, -s].forEach(function (bNew) {
      const B = bNew - b;
      const zNew = cInv({ re: g, im: bNew });      // = 1 + j x'
      add('shunt-first', [shuntPart(B), seriesPart(-zNew.im)]);
    });
  }
  return out;
}

// "Low-pass" (series L + shunt C), "High-pass" (series C + shunt L) or "" for
// the mixed and one-part solutions.
export function lNetworkStyle(parts) {
  const ids = parts.map(function (p) { return p.id; }).sort().join(',');
  if (ids === 'pC,sL') return 'Low-pass';
  if (ids === 'pL,sC') return 'High-pass';
  return '';
}

// Band around f0 where |Γ(f)| stays at or below rhoMax, found by stepping
// outward from f0 in steps of f0·step until |Γ| exceeds it or the search
// reaches f0·span on either side. rhoAt(f) gives |Γ| at f.
// Returns { flo, fhi, loOpen, hiOpen } (Hz); an *Open flag means the edge was
// not reached within the search range. null when f0 itself isn't matched.
export function matchBandwidth(rhoAt, f0, rhoMax, opts) {
  const step = (opts && opts.step) || 0.002, span = (opts && opts.span) || 1;
  if (!(f0 > 0) || !(rhoAt(f0) <= rhoMax)) return null;
  const n = Math.round(span / step);
  function edge(dir) {
    let prev = f0;
    for (let i = 1; i <= n; i++) {
      const f = f0 * (1 + dir * i * step);
      if (f <= 0) return { f: prev, open: true };
      if (!(rhoAt(f) <= rhoMax)) {
        // refine between prev (inside) and f (outside) by bisection
        let a = prev, b = f;
        for (let k = 0; k < 30; k++) {
          const m = (a + b) / 2;
          if (rhoAt(m) <= rhoMax) a = m; else b = m;
        }
        return { f: (a + b) / 2, open: false };
      }
      prev = f;
    }
    return { f: prev, open: true };
  }
  const lo = edge(-1), hi = edge(+1);
  return { flo: lo.f, fhi: hi.f, loOpen: lo.open, hiOpen: hi.open };
}
