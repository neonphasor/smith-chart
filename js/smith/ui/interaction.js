// Arming and placing parts, dwell-to-grab Q and target circles, target resizing.
import { COMPONENTS } from '../rf/components.js';
import { armHint, chkQ, compBtns, hoverCanvas } from './dom.js';
import { parseQ } from './grid.js';
import { renderOverlay } from './overlay.js';
import { compUsesZc, currentStubParams } from './params.js';
import { hideTip, refreshTip, updateArmHint } from './readout.js';
import { renderCircuitInfo, renderSchematic, setSchematicHot } from './schematic.js';
import { commit, updateHistoryButtons } from './design.js';
import { dismissHint } from './hint.js';
import { renderMatcher } from './matcher.js';
import { renderOptimizer } from './optimizer.js';
import { S, V, tolPx } from './state.js';
import { cToG } from './view.js';

export function refreshAll() {
  renderSchematic();
  renderCircuitInfo();
  renderOverlay(null);
  renderMatcher();
  renderOptimizer();
  updateHistoryButtons();
}

// ---------- Arming ----------
export function setArmed(id) {
  S.armedId = id;
  S.preview = null;
  if (id) clearQHot();
  if (!compUsesZc(id)) hideTip();
  compBtns.forEach(function (b) {
    b.classList.toggle('active', b.dataset.comp === id);
    b.setAttribute('aria-pressed', String(b.dataset.comp === id));
  });
  hoverCanvas.classList.toggle('armed', !!id);
  if (id) {
    const comp = COMPONENTS[id];
    updateArmHint(comp);
    armHint.classList.add('show');
  } else {
    armHint.classList.remove('show');
    S.preview = null;
    renderOverlay(null);
  }
}

export function commitPreview() {
  if (!S.armedId || !S.preview) return;
  const comp = COMPONENTS[S.armedId];
  if (comp.line) {
    if (!(S.preview.theta > 1e-3)) return;
    const p = currentStubParams();
    S.comps.push({ id: S.armedId, theta: S.preview.theta, zc: p.zc, eeff: p.eeff });
  } else {
    // also refuses a non-finite value (the pointer projected onto Γ = ±1)
    if (!(Math.abs(S.preview.dv) >= 1e-4) || !isFinite(S.preview.dv)) return;
    const entry = { id: S.armedId, dv: S.preview.dv };
    if (comp.stub) { const p = currentStubParams(); entry.zc = p.zc; entry.eeff = p.eeff; }
    S.comps.push(entry);
  }
  dismissHint();                                 // they've got the idea
  setArmed(null);
  refreshAll();
  commit();
}

// ---------- Constant-Q hover dwell ----------
export function qUnderCursor(mouse) {
  if (!chkQ.checked) return -1;
  const g = cToG(mouse.x, mouse.y);
  if (Math.hypot(g[0], g[1]) > 1) return -1;
  const qs = parseQ();
  let best = -1, bestD = tolPx(8) / V.R;                 // tolerance in Γ units (~8 px)
  qs.forEach(function (Q, i) {
    const rad = Math.sqrt(1 + 1 / (Q * Q));
    [-1 / Q, 1 / Q].forEach(function (cyv) {
      const d = Math.abs(Math.hypot(g[0], g[1] - cyv) - rad);
      if (d < bestD) { bestD = d; best = i; }
    });
  });
  return best;
}
// Hover dwell before a circle becomes grabbable — shared by the constant-Q
// circles and the matching-target circles so both feel the same.
export const DWELL_MS = 500;
export function clearQHot() {
  if (S.qHotTimer) { clearTimeout(S.qHotTimer); S.qHotTimer = null; }
  S.qHoverIndex = -1; S.qHotIndex = -1;
}
export function handleQDwell(mouse) {
  const idx = qUnderCursor(mouse);
  if (idx === S.qHoverIndex) return;              // still on the same circle → keep counting
  S.qHoverIndex = idx;
  if (S.qHotTimer) { clearTimeout(S.qHotTimer); S.qHotTimer = null; }
  if (idx !== S.qHotIndex) S.qHotIndex = -1;        // moved off the grabbed circle
  if (idx >= 0) {
    S.qHotTimer = setTimeout(function () {
      S.qHotIndex = S.qHoverIndex;                  // grab after the dwell
      renderOverlay(S.lastMouse);
      if (S.lastClient) refreshTip(S.lastClient.x, S.lastClient.y);
    }, DWELL_MS);
  }
}

// ---------- Matching-target circles: hover dwell, drag, value edit ----------
// A target is a constant-|Γ| circle centred on the origin, so hit-testing is
// just "is the cursor's radius close to the circle's radius".
export function targetAt(mouse, tol) {
  const marks = S.markedByPort[S.activePort];
  if (!marks || !marks.length) return -1;
  const g = cToG(mouse.x, mouse.y);
  const rho = Math.hypot(g[0], g[1]);
  let best = -1, bestD = (tol || 8) / V.R;        // tolerance in Γ units
  marks.forEach(function (m, i) {
    const d = Math.abs(rho - m.rho);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}
export function clearTargetHot() {
  if (S.tgtHotTimer) { clearTimeout(S.tgtHotTimer); S.tgtHotTimer = null; }
  S.tgtHoverIndex = -1; S.tgtHotIndex = -1;
}
export function handleTargetDwell(mouse) {
  const idx = targetAt(mouse, tolPx(8));
  if (idx === S.tgtHoverIndex) return;              // still on the same circle → keep counting
  S.tgtHoverIndex = idx;
  if (S.tgtHotTimer) { clearTimeout(S.tgtHotTimer); S.tgtHotTimer = null; }
  if (idx !== S.tgtHotIndex) S.tgtHotIndex = -1;      // moved off the grabbed circle
  if (idx >= 0) {
    S.tgtHotTimer = setTimeout(function () {
      S.tgtHotIndex = S.tgtHoverIndex;                // grab after the dwell
      renderOverlay(S.lastMouse);
      if (S.lastClient) refreshTip(S.lastClient.x, S.lastClient.y);
    }, DWELL_MS);
  }
}
// Resize a target, preserving the angle of its marker dot.
export function setTargetRho(i, rho) {
  const m = S.markedByPort[S.activePort][i];
  if (!m) return;
  m.rho = Math.max(0.001, Math.min(1, rho));
  const ang = Math.atan2(m.im, m.re);
  m.re = m.rho * Math.cos(ang);
  m.im = m.rho * Math.sin(ang);
}

export function setTraceHot(idx) {
  if (idx === S.traceHotIndex) return;
  S.traceHotIndex = idx;
  setSchematicHot(S.editIndex >= 0 ? S.editIndex : idx);   // the part being edited stays lit
}

// active port's list of marked matching-target circles
export function markedCircles() {
  if (!S.markedByPort[S.activePort]) S.markedByPort[S.activePort] = [];
  return S.markedByPort[S.activePort];
}
