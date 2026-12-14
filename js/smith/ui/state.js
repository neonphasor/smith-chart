// Shared mutable app state. ES module bindings can't be reassigned by the
// modules that import them, so everything that changes at runtime lives on
// these two objects instead of in loose variables.
//   S: what's on the chart (load, networks, S-parameter data) and pointer/UI state
//   V: the chart's current geometry in canvas pixels

export const S = {
  load: { re: 0.5, im: -0.6 },   // normalized load impedance
  sParamData: null,              // [{f, diag: [{re,im} per port]}] — diagonal Skk
  sParamZ0: 50,                  // reference impedance of the touchstone file
  sParamNumPorts: 1,             // number of ports in the loaded file
  sParamName: null,              // file name of the loaded Touchstone file
  linkTs: null,                  // Touchstone file named by the link the page was opened from
  activePort: 0,                 // 0-based port currently being matched
  sParamTracePts: [],            // [{f, z, px, py}] cached trace points
  // One independent matching network per port. `comps` always aliases the
  // active port's array; push/pop mutate it in place so the alias stays valid.
  compsByPort: null,             // compsByPort[port] = [{ id, dv, theta, zc }] (set below)
  comps: null,
  // Per-port constant-|Γ| matching-target circles: markedByPort[port] = [{ re, im, rho }]
  markedByPort: [[]],
  ctxMenuTarget: null,           // Γ under the cursor when the menu was opened
  armedId: null,                 // component id currently armed for placement
  preview: null,                 // { id, dv, theta, zNew, sol, zc_val, zc, zcn }
  dragging: null,                // null or { load:true } or { index:i } or { pan } / { target } / { qIndex }
  lastMouse: null,               // {x,y} in canvas coords
  lastClient: null,              // {x,y} screen coords for tooltip
  traceHotIndex: -1,             // hovered trace index
  qHoverIndex: -1,               // hovered Q circle index
  qHotIndex: -1,                 // clicked/grabbed Q circle index
  zoomScale: 1,
  panX: 0, panY: 0,              // chart pan offset in canvas pixels
  qHotTimer: null,               // dwell timer handle
  tgtHoverIndex: -1,             // marked-target circle under the cursor
  tgtHotIndex: -1,               // marked-target circle grabbed after dwell
  tgtHotTimer: null,             // dwell timer handle
  ctxTargetIndex: -1,            // marked circle the context menu was opened on
  ctxQIndex: -1,                 // Q circle the context menu was opened on
  editIndex: -1,                 // placed part open in the part editor
  matchPreview: null,            // matcher/optimizer solution being previewed: [chain entries]
  optBand: null,                 // optimizer band/limit on the |S11| plot: { fa, fb (Hz, NaN = none), db (limit line or null) }
  pointerOverCanvas: false,      // cursor genuinely on the chart (not the menu)
  touchInput: false,             // the last pointer was a finger (see touch.js)
  s11YMin: -40,                  // lower bound of the S11 plot, dB
  s11YMax: 0,                    // upper bound
};
S.compsByPort = [[]];
S.comps = S.compsByPort[0];

export const V = { cx: 0, cy: 0, R: 0, dpr: 1 };

// Hit-test tolerance in px: a fingertip needs a much bigger target than a cursor.
export function tolPx(px) { return S.touchInput ? Math.round(px * 2.2) : px; }

// ---------- Colours ----------
export const COL = {
  axis: '#333', outer: '#222',
  imped: '#c0392b', impedMinor: '#e8b4ad',
  admit: '#2166ac', admitMinor: '#aecbe5',
  crosshair: 'rgba(40,40,40,0.35)', vswr: 'rgba(180,80,20,0.5)',
  point: '#111', q: 'rgba(124,58,237,0.35)', qHot: '#7c3aed', qLabel: '#7c3aed',
  load: '#d97706', constraint: 'rgba(42,124,111,0.35)', preview: '#2A7C6F',
  target: 'rgba(22,163,74,0.35)', targetHot: '#16a34a', targetLabel: '#22c55e',   // label a shade lighter than the circle
};
// Per-component colours: each component's trace arc, its ending node, and its
// schematic symbol share one colour, cycling through this palette.
export const PALETTE = ['#0d9488', '#db2777', '#ca8a04', '#0891b2', '#65a30d', '#9d174d', '#4338ca', '#c2410c'];
export function colorFor(i) { return PALETTE[i % PALETTE.length]; }

