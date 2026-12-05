// Complex arithmetic on plain { re, im } objects, plus the Γ ↔ z mapping.
// Pure functions only: no DOM, no app state. Safe to import from Node.

export const C_ONE = { re: 1, im: 0 };
export const C_ZERO = { re: 0, im: 0 };

export function cAdd(a, b) { return { re: a.re + b.re, im: a.im + b.im }; }
export function cSub(a, b) { return { re: a.re - b.re, im: a.im - b.im }; }
export function cMul(a, b) { return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }; }
export function cInv(a) { const d = a.re * a.re + a.im * a.im; return { re: a.re / d, im: -a.im / d }; }
export function cDiv(a, b) {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
}

// normalized impedance z ↔ reflection coefficient Γ
export function zToG(z) { return cDiv({ re: z.re - 1, im: z.im }, { re: z.re + 1, im: z.im }); }
export function gToZ(g) { return cDiv({ re: 1 + g.re, im: g.im }, { re: 1 - g.re, im: -g.im }); }

// |Γ| ↔ VSWR ↔ return loss are the same quantity expressed three ways.
export function rhoToVswr(r) { return r >= 1 ? Infinity : (1 + r) / (1 - r); }
export function vswrToRho(v) { return v <= 1 ? 0 : (v - 1) / (v + 1); }
export function rhoToDb(r) { return r <= 0 ? -Infinity : 20 * Math.log10(r); }
export function dbToRho(d) { return Math.pow(10, d / 20); }
