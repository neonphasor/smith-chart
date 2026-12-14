// Everything drawn on the hover canvas: chain, traces, previews, target circles, inspect cursor.
import { cDiv, gToZ, rhoToDb, zToG } from '../rf/complex.js';
import { COMPONENTS, applyComp, lineTransform } from '../rf/components.js';
import { cplx, engFmt, fmtN, fmtZc } from '../rf/format.js';
import { currentZ, pathEntry, pathGamma, pathLine, prefixNode } from './chain.js';
import { armHint, chkQ, freqIn, freqUnit, hctx, hoverCanvas, loadRIn, loadXIn, sparamFmaxIn, sparamFminIn } from './dom.js';
import { clipUnit, gArc, parseQ } from './grid.js';
import { applyEntry, applyEntryAtFreq, compUsesZc, compValue, currentStubParams, getFreq, getLoadModel, getZ0, loadZAtFreq, portRefl, solveParam } from './params.js';
import { updateArmHint, updateReadout } from './readout.js';
import { drawS11Plot } from './s11plot.js';
import { renderCircuitInfo, renderSchematic } from './schematic.js';
import { syncLoad } from './sparams.js';
import { COL, S, V, colorFor } from './state.js';
import { cToG, gToC } from './view.js';

export function drawConstraintCircle(con) {
  hctx.save();
  hctx.strokeStyle = COL.constraint; hctx.lineWidth = 1; hctx.setLineDash([3, 3]);
  if (con.kind === 'line') { hctx.beginPath(); hctx.moveTo(V.cx - V.R, V.cy); hctx.lineTo(V.cx + V.R, V.cy); hctx.stroke(); }
  else gArc(hctx, con.cx, con.cy, con.rad, 'in');   // no clip: see gArc
  hctx.restore();
}

// ---------- Overlay (chain + armed preview or inspect) ----------
export function clearHover() { hctx.clearRect(0, 0, hoverCanvas.width, hoverCanvas.height); }

export function polyline(gpts, style, width, dash) {
  hctx.save();
  hctx.strokeStyle = style; hctx.lineWidth = width;
  hctx.setLineDash(dash || []);
  hctx.beginPath();
  gpts.forEach(function (g, i) {
    const [px, py] = gToC(g.re, g.im);
    if (i === 0) hctx.moveTo(px, py); else hctx.lineTo(px, py);
  });
  hctx.stroke();
  hctx.restore();
}
export function dot(g, color, r) {
  const [px, py] = gToC(g.re, g.im);
  hctx.save();
  hctx.fillStyle = color; hctx.beginPath(); hctx.arc(px, py, r, 0, 2 * Math.PI); hctx.fill();
  hctx.strokeStyle = '#fff'; hctx.lineWidth = 1.2; hctx.stroke();
  hctx.restore();
}

export function drawChain() {
  let z = { re: S.load.re, im: S.load.im };
  dot(zToG(z), COL.load, 5);                       // load
  S.comps.forEach(function (c, i) {
    const col = colorFor(i);
    const hot = i === S.traceHotIndex || i === S.editIndex;
    polyline(pathEntry(z, c), col, hot ? 4 : 2);   // trace + its ending node share a colour
    z = applyEntry(z, c);
    dot(zToG(z), col, hot ? 6 : 4);
  });
}

export function drawSParamTrace() {
  S.sParamTracePts = [];
  const extra = S.matchPreview || [];
  const isTransformed = S.comps.length > 0 || (S.armedId && S.preview) || extra.length > 0;
  const f_d = getFreq();
  const fmin = parseFloat(sparamFminIn.value) * 1e9 || 0;
  const fmaxIn = parseFloat(sparamFmaxIn.value) * 1e9;
  const fmax = isNaN(fmaxIn) ? Infinity : fmaxIn;

  let sweepData = S.sParamData;
  if (!sweepData || sweepData.length === 0) {
    if (!isTransformed) {
      if (typeof drawS11Plot === 'function') drawS11Plot();
      return;
    }
    sweepData = [];
    const numPts = 101;
    const actualFmax = isFinite(fmax) ? fmax : (fmin > 0 ? fmin * 2 : (f_d > 0 ? f_d * 2 : 2e9));
    for (let i = 0; i < numPts; i++) {
      const f = fmin + (actualFmax - fmin) * (i / (numPts - 1));
      sweepData.push({ f: f, isSynthetic: true });
    }
  }

  const z0 = getZ0();
  const gpts = [];
  const rawGpts = [];
  
  sweepData.forEach(function(dp) {
    if (dp.f < fmin || dp.f > fmax) return;
    // At 0 Hz a series C / shunt L / shorted stub is infinite and the
    // transformed point is NaN, so leave DC out once a network is applied.
    if (isTransformed && dp.f <= 0) return;
    
    let zNorm;
    let rawG;
    let rawPx, rawPy;
    
    if (dp.isSynthetic) {
      zNorm = loadZAtFreq(dp.f);
      rawG = zToG(zNorm);
      const pt = gToC(rawG.re, rawG.im);
      rawPx = pt[0]; rawPy = pt[1];
    } else {
      const s11 = portRefl(dp);
      const num = { re: 1 + s11.re, im: s11.im };
      const den = { re: 1 - s11.re, im: -s11.im };
      let zUnnorm = cDiv(num, den);
      zUnnorm = { re: zUnnorm.re * S.sParamZ0, im: zUnnorm.im * S.sParamZ0 };
      zNorm = { re: zUnnorm.re / z0, im: zUnnorm.im / z0 };
      rawG = zToG(zNorm);
      const pt = gToC(rawG.re, rawG.im);
      rawPx = pt[0]; rawPy = pt[1];
    }
    
    if (isTransformed && (!dp.isSynthetic || getLoadModel() === 'rlc')) rawGpts.push(rawG);

    for (let i = 0; i < S.comps.length; i++) {
      zNorm = applyEntryAtFreq(zNorm, S.comps[i], dp.f, f_d);
    }
    if (S.armedId && S.preview) {
      zNorm = applyEntryAtFreq(zNorm, S.preview, dp.f, f_d);
    }
    for (let i = 0; i < extra.length; i++) zNorm = applyEntryAtFreq(zNorm, extra[i], dp.f, f_d);
    const g = zToG(zNorm);
    gpts.push(g);
    const [px, py] = gToC(g.re, g.im);
    S.sParamTracePts.push({ f: dp.f, z: zNorm, px: px, py: py, rawPx: rawPx, rawPy: rawPy });
  });
  if (isTransformed) {
    polyline(rawGpts, 'rgba(100,100,100,0.3)', 1.5, [4, 4]);
  }
  polyline(gpts, 'rgba(100,100,100,0.6)', 2);
  
  if (typeof drawS11Plot === 'function') drawS11Plot();
}

// Persistent constant-|Γ| target circles for the active port. A user marks
// one from the right-click menu; the matching goal is to land the input
// reflection (end of the chain) inside the smallest marked circle.
export function drawMarkedCircles() {
  const marks = S.markedByPort[S.activePort];
  if (!marks || !marks.length) return;
  hctx.save(); clipUnit(hctx);
  hctx.strokeStyle = COL.target; hctx.lineWidth = 1.5; hctx.setLineDash([5, 3]);
  marks.forEach(function (m) {
    hctx.beginPath(); hctx.arc(V.cx, V.cy, m.rho * V.R, 0, 2 * Math.PI); hctx.stroke();
  });
  hctx.restore();
  marks.forEach(drawTargetRlLabel);
}

// Return-loss label set along the circle's own circumference, each glyph
// rotated to the local tangent. Drawn from the live rho, so it tracks a drag.
export const TGT_LABEL_BEARING = -2.36;                 // ~upper-left, clear of the
                                                 // dense right-hand grid
export function drawTargetRlLabel(m) {
  const rad = m.rho * V.R;
  if (rad < 22) return;                          // too tight to seat text on
  const text = rhoToDb(m.rho).toFixed(1) + ' dB';
  hctx.save();
  hctx.font = '600 11px "JetBrains Mono", "Fira Code", monospace';
  hctx.fillStyle = COL.targetLabel;
  hctx.textAlign = 'center';
  hctx.textBaseline = 'middle';
  const chars = text.split('');
  const widths = chars.map(function (c) { return hctx.measureText(c).width; });
  let total = 0;
  widths.forEach(function (w) { total += w; });
  // sit the string centred on the bearing; letters advance along the arc, and
  // an outward offset keeps the glyphs off the stroke itself
  const rText = rad + 8;
  let a = TGT_LABEL_BEARING - (total / 2) / rText;
  chars.forEach(function (c, i) {
    a += (widths[i] / 2) / rText;
    hctx.save();
    hctx.translate(V.cx + rText * Math.cos(a), V.cy + rText * Math.sin(a));
    hctx.rotate(a + Math.PI / 2);                // align baseline to tangent
    hctx.fillText(c, 0, 0);
    hctx.restore();
    a += (widths[i] / 2) / rText;
  });
  hctx.restore();
}

// bright overlay of the target circle currently "grabbed" (after dwell), so
// it's obvious which one a drag will resize.
export function drawTargetHighlight() {
  const marks = S.markedByPort[S.activePort];
  const m = marks && marks[S.tgtHotIndex];
  if (!m) return;
  hctx.save(); clipUnit(hctx);
  hctx.strokeStyle = COL.targetHot; hctx.lineWidth = 3; hctx.setLineDash([]);
  hctx.beginPath(); hctx.arc(V.cx, V.cy, m.rho * V.R, 0, 2 * Math.PI); hctx.stroke();
  hctx.restore();
}

export function renderOverlay(mouse) {
  clearHover();
  drawMarkedCircles();                            // persistent matching targets (under everything)
  drawTargetHighlight();

  // Resizing a target or Q circle: keep the normal chart drawn underneath so the
  // user can see the chain/trace they're sizing the circle against.
  if (S.dragging && (S.dragging.target != null || S.dragging.qIndex != null)) {
    drawSParamTrace();
    drawChain();
    if (mouse) drawInspect(mouse);
    return;
  }

  if (S.dragging && mouse) { drawEditing(mouse); return; }

  S.preview = null;
  if (S.armedId && mouse) calcPreview(mouse);

  drawSParamTrace();
  drawChain();
  if (S.matchPreview) drawMatchPreview();

  if (S.armedId && mouse) { drawArmedVisuals(mouse); return; }
  if (!S.armedId && mouse) { drawInspect(mouse); drawQHighlight(); return; }

  drawQHighlight();
  // idle: show the current input point values
  updateReadout(currentZ(), false);
}

// dashed preview of an L-network solution, continuing from the current input point
export function drawMatchPreview() {
  let z = currentZ();
  S.matchPreview.forEach(function (p) {
    polyline(pathEntry(z, p), COL.preview, 2.5, [6, 4]);
    z = applyEntry(z, p);
    dot(zToG(z), COL.preview, 5);
  });
}

// bright overlay of the constant-Q circle currently "grabbed" (after 3s dwell)
export function drawQHighlight() {
  if (S.qHotIndex < 0 || !chkQ.checked) return;
  const qs = parseQ(); const Q = qs[S.qHotIndex];
  if (Q == null) return;
  const rad = Math.sqrt(1 + 1 / (Q * Q));
  hctx.save();
  hctx.strokeStyle = COL.qHot; hctx.lineWidth = 3; hctx.setLineDash([]);
  [-1 / Q, 1 / Q].forEach(function (cyv) { gArc(hctx, 0, cyv, rad, 'in'); });
  hctx.restore();
}

// full rotation locus of a through line (θ: 0→π sweeps the whole circle)
export function drawLineLocus(zStart, zcn) {
  hctx.save(); clipUnit(hctx);
  hctx.strokeStyle = COL.constraint; hctx.lineWidth = 1; hctx.setLineDash([3, 3]);
  hctx.beginPath();
  pathLine(zStart, Math.PI, zcn).forEach(function (g, i) {
    const [px, py] = gToC(g.re, g.im);
    if (i === 0) hctx.moveTo(px, py); else hctx.lineTo(px, py);
  });
  hctx.stroke(); hctx.restore();
}

// ---------- Armed placement (append a new component) ----------
export function calcPreview(mouse) {
  if (!S.armedId) return;
  const comp = COMPONENTS[S.armedId];
  const zc = currentZ();
  if (comp.line) {
    const zcn = currentStubParams().zc / getZ0();
    const sol = solveParam(comp, zc, mouse, currentStubParams().zc);
    const zNew = lineTransform(zc, sol.theta, zcn);
    S.preview = { id: S.armedId, line: true, theta: sol.theta, zNew: zNew, sol: sol, zcn: zcn, zc_val: zc, zc: currentStubParams().zc };
  } else {
    const sol = solveParam(comp, zc, mouse);
    const zNew = applyComp(zc, comp, sol.dv);
    S.preview = { id: S.armedId, dv: sol.dv, zNew: zNew, sol: sol, zc_val: zc };
  }
}

export function drawArmedVisuals(mouse) {
  if (!S.armedId || !S.preview) return;
  const comp = COMPONENTS[S.armedId];
  if (comp.line) {
    drawLineLocus(S.preview.zc_val, S.preview.zcn);
    polyline(pathLine(S.preview.zc_val, S.preview.theta, S.preview.zcn), COL.preview, 2.5);
    dot(zToG(S.preview.zNew), COL.preview, 5);
  } else {
    drawConstraintCircle(S.preview.sol.con);
    polyline(pathGamma(S.preview.zc_val, comp, S.preview.dv), COL.preview, 2.5);
    dot(zToG(S.preview.zNew), COL.preview, 5);
  }
  updateReadout(S.preview.zNew, true);
  updateArmHint(comp);
}

// ---------- Editing a placed component by dragging its node ----------
export function drawEditing(mouse) {
  if (S.dragging.load) { drawEditingLoad(mouse); return; }
  const index = S.dragging.index;
  const entry = S.comps[index];
  if (!entry) return;                            // pan/target drags land here too
  const comp = COMPONENTS[entry.id];
  const zIn = prefixNode(index);
  const sol = solveParam(comp, zIn, mouse, entry.zc);

  if (comp.line) entry.theta = sol.theta;
  else entry.dv = sol.dv;

  drawSParamTrace();

  drawChain();                                   // reflects the edited value
  if (comp.line) drawLineLocus(zIn, entry.zc / getZ0());
  else drawConstraintCircle(sol.con);

  const zOut = applyEntry(zIn, entry);
  dot(zToG(zOut), COL.preview, 6);               // the node being dragged
  updateReadout(zOut, true);

  armHint.classList.add('show');
  const cv = compValue(comp, entry.dv, entry);
  let head = '<b>Editing ' + comp.name + '</b>';
  if (compUsesZc(entry.id)) head += ' · Z<sub>c</sub>=' + fmtZc(entry.zc) + 'Ω';
  armHint.innerHTML = head + ' · drag to change · <b>' + cv.text + '</b>';

  renderSchematic();
  renderCircuitInfo();
}

// Frequency at the point on the trace polyline nearest the cursor. Projecting
// onto each segment (rather than snapping to the sampled points) keeps the
// drag continuous, so a coarsely-sampled file doesn't quantise the frequency.
export function freqAtTrace(mouse, useRaw) {
  const pts = S.sParamTracePts;
  if (!pts || pts.length === 0) return null;
  if (pts.length === 1) return pts[0].f;
  let bestD = Infinity, bestF = pts[0].f;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const ax = useRaw ? a.rawPx : a.px;
    const ay = useRaw ? a.rawPy : a.py;
    const bx = useRaw ? b.rawPx : b.px;
    const by = useRaw ? b.rawPy : b.py;
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    let t = L2 ? ((mouse.x - ax) * dx + (mouse.y - ay) * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(mouse.x - (ax + t * dx), mouse.y - (ay + t * dy));
    if (d < bestD) { bestD = d; bestF = a.f + t * (b.f - a.f); }
  }
  return bestF;
}
export function setDesignFreq(f) {
  const mult = parseFloat(freqUnit.value) || 1;
  // 6 dp in the displayed unit — fine enough that dragging reads as smooth
  freqIn.value = String(Math.round((f / mult) * 1e6) / 1e6);
  syncLoad();
}
// With a touchstone file loaded the load isn't free — it's whatever the file
// says at the design frequency. So dragging its marker walks the design
// frequency along the imported trace instead of setting an arbitrary Z_L.
export function dragLoadAlongTrace(mouse) {
  const f = freqAtTrace(mouse, true);                 // from the cached trace points
  if (f == null) return;
  setDesignFreq(f);
  drawSParamTrace();                            // redraw curve + refresh cache
  drawChain();
  dot(zToG(S.load), COL.preview, 6);
  updateReadout(S.load, true, f);
  armHint.classList.add('show');
  armHint.innerHTML = '<b>Design frequency</b> · drag along trace · <b>'
    + engFmt(f, [[1e9, 1e9, 'GHz'], [1e6, 1e6, 'MHz'], [1e3, 1e3, 'kHz'], [0, 1, 'Hz']]) + '</b>';
  renderSchematic();
  renderCircuitInfo();
}

// dragging the load node: set Z_L directly from the cursor (clamped inside |Γ|=1)
export function drawEditingLoad(mouse) {
  if (S.sParamData) { dragLoadAlongTrace(mouse); return; }
  let g = cToG(mouse.x, mouse.y);
  let gre = g[0], gim = g[1];
  const rho = Math.hypot(gre, gim);
  if (rho > 0.999) { gre = gre / rho * 0.999; gim = gim / rho * 0.999; }
  const z = gToZ({ re: gre, im: gim });
  S.load = { re: z.re, im: z.im };
  const z0 = getZ0();
  loadRIn.value = fmtN(S.load.re * z0);
  loadXIn.value = fmtN(S.load.im * z0);

  drawChain();
  dot(zToG(S.load), COL.preview, 6);
  updateReadout(S.load, true);

  armHint.classList.add('show');
  armHint.innerHTML = '<b>Editing load Z<sub>L</sub></b> · drag to set · <b>' + cplx(S.load.re * z0, S.load.im * z0) + ' Ω</b>';

  renderSchematic();
  renderCircuitInfo();
}

// ---------- Inspect (nothing armed) ----------
export function snapToTrace(mouse) {
  if (!S.sParamTracePts || S.sParamTracePts.length === 0) return null;
  let best = null, bestD = 10;
  for (let i = 0; i < S.sParamTracePts.length; i++) {
    const p = S.sParamTracePts[i];
    const d = Math.hypot(p.px - mouse.x, p.py - mouse.y);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

export function drawInspect(mouse) {
  const snap = snapToTrace(mouse);
  let z, gre, gim, rho, f = null;
  if (snap) {
    z = snap.z;
    f = snap.f;
    const g = zToG(z);
    gre = g.re; gim = g.im;
    rho = Math.hypot(gre, gim);
  } else {
    const gc = cToG(mouse.x, mouse.y);
    gre = gc[0]; gim = gc[1];
    rho = Math.hypot(gre, gim);
    if (rho > 1.0001) { updateReadout(null, false, null); return; }
    z = gToZ({ re: gre, im: gim });
  }

  const [sx, sy] = gToC(gre, gim);
  hctx.save(); clipUnit(hctx);
  hctx.strokeStyle = COL.vswr; hctx.lineWidth = 1; hctx.setLineDash([2, 3]);
  hctx.beginPath(); hctx.arc(V.cx, V.cy, rho * V.R, 0, 2 * Math.PI); hctx.stroke();
  hctx.restore();

  hctx.save();
  hctx.strokeStyle = COL.crosshair; hctx.lineWidth = 1;
  hctx.beginPath(); hctx.moveTo(V.cx, V.cy); hctx.lineTo(sx, sy); hctx.stroke();
  hctx.restore();
  dot({ re: gre, im: gim }, snap ? COL.preview : COL.point, snap ? 5 : 3.5);

  updateReadout(z, true, f);
}

// Coalesce repaints to one per animation frame. A full overlay redraw costs
// tens of ms once a large touchstone trace is loaded, while a mouse emits a
// move every ~8ms — redrawing per event saturates the main thread, so the
// canvas visibly stops updating until the drag ends and the queue drains.
export let pendingFrame = 0;
export function scheduleRender() {
  if (pendingFrame) return;
  pendingFrame = requestAnimationFrame(function () {
    pendingFrame = 0;
    renderOverlay(S.lastMouse);
  });
}
export function cancelScheduledRender() {
  if (pendingFrame) { cancelAnimationFrame(pendingFrame); pendingFrame = 0; }
}
