// Static chart grid: impedance/admittance families, labels and constant-Q circles.

// ---------- Resolution presets ----------
import { chkAdmit, chkImped, chkQ, gctx, gridCanvas, qValIn, resSlider } from './dom.js';
import { COL, V } from './state.js';
import { crispWidth, gToC } from './view.js';
export const RES_LEVELS = [
  [0.5, 1, 2],
  [0.2, 0.5, 1, 2, 5],
  [0.1, 0.2, 0.3, 0.5, 0.7, 1, 1.5, 2, 3, 5, 10],
  [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.2, 1.5, 2, 3, 4, 5, 10, 20],
  [0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1,
   1.2, 1.4, 1.6, 1.8, 2, 2.5, 3, 4, 5, 7, 10, 15, 20, 50],
];
export const RES_NAMES = ['Coarse', 'Standard', 'Fine', 'Finer', 'Dense'];
export const MAJOR = new Set([0.2, 0.5, 1, 2, 5]);
// ---------- Grid ----------
// Stroke only the part of a grid circle that lies inside (part 'in') or
// outside (part 'out') the unit circle, as one plain arc. The grid is drawn
// this way rather than by clipping whole circles to the unit circle: on
// iPhone (WebKit) clipped strokes of these large circles came out with
// pieces missing. Works in canvas pixels, so zoom and pan need nothing extra.
export function gArc(ctx, gcx, gcy, gr, part) {
  const [ccx, ccy] = gToC(gcx, gcy);
  const r = gr * V.R, R = V.R;
  const d = Math.hypot(V.cx - ccx, V.cy - ccy);
  const eps = 1e-6 * R;
  let inside;                                     // null = crosses the unit circle
  if (d + r <= R + eps) inside = true;            // within it (or touching it from inside)
  else if (d >= R + r - eps || d + R <= r + eps) inside = false;
  else inside = null;
  ctx.beginPath();
  if (inside !== null) {
    if (inside !== (part === 'in')) return;
    ctx.arc(ccx, ccy, r, 0, 2 * Math.PI);
  } else {
    // the arc facing the unit circle's centre is the inside part
    const phi = Math.atan2(V.cy - ccy, V.cx - ccx);
    const c = Math.max(-1, Math.min(1, (d * d + r * r - R * R) / (2 * d * r)));
    const a = Math.acos(c);
    if (part === 'in') ctx.arc(ccx, ccy, r, phi - a, phi + a);
    else ctx.arc(ccx, ccy, r, phi + a, phi - a + 2 * Math.PI);
  }
  ctx.stroke();
}
export function clipUnit(ctx) {
  ctx.beginPath(); ctx.arc(V.cx, V.cy, V.R, 0, 2 * Math.PI); ctx.clip();
}

export function drawGrid() {
  gctx.clearRect(0, 0, gridCanvas.width, gridCanvas.height);
  gctx.save();
  gctx.beginPath(); gctx.arc(V.cx, V.cy, V.R, 0, 2 * Math.PI);
  gctx.fillStyle = '#ffffff'; gctx.fill();
  gctx.restore();

  const vals = RES_LEVELS[parseInt(resSlider.value, 10) - 1];
  
  // Draw faint grid everywhere (outside included)
  if (chkAdmit.checked) drawFamily(vals, false, true);
  if (chkImped.checked) drawFamily(vals, true, true);
  
  // Draw normal grid inside unit circle (overwrites faint)
  if (chkAdmit.checked) drawFamily(vals, false, false);
  if (chkImped.checked) drawFamily(vals, true, false);
  
  if (chkQ.checked) drawQCircles();

  gctx.save();
  gctx.strokeStyle = COL.axis; gctx.lineWidth = crispWidth(1.1);
  gctx.beginPath(); gctx.moveTo(V.cx - V.R, V.cy); gctx.lineTo(V.cx + V.R, V.cy); gctx.stroke();
  gctx.restore();

  gctx.save();
  gctx.strokeStyle = COL.outer; gctx.lineWidth = crispWidth(1.6);
  gctx.beginPath(); gctx.arc(V.cx, V.cy, V.R, 0, 2 * Math.PI); gctx.stroke();
  gctx.restore();

  if (chkImped.checked) drawLabels(vals, true);
  if (chkAdmit.checked) drawLabels(vals, false);
}

export function drawFamily(vals, isImped, isFaint) {
  const sign = isImped ? 1 : -1;
  const major = isImped ? COL.imped : COL.admit;
  const minor = isImped ? COL.impedMinor : COL.admitMinor;
  gctx.save();
  
  // faint outside the unit circle, full strength inside it
  if (isFaint) gctx.globalAlpha = 0.15;
  const part = isFaint ? 'out' : 'in';

  vals.forEach(function (v) {
    const isMaj = MAJOR.has(v);
    gctx.strokeStyle = isMaj ? major : minor;
    gctx.lineWidth = crispWidth(isMaj ? 1.1 : 0.7);
    gArc(gctx, sign * (v / (1 + v)), 0, 1 / (1 + v), part);
    gArc(gctx, sign * 1, sign * (1 / v), 1 / v, part);
    gArc(gctx, sign * 1, sign * (-1 / v), 1 / v, part);
  });
  gctx.restore();
}

export function parseQ() {
  return qValIn.value.split(',')
    .map(function (s) { return parseFloat(s.trim()); })
    .filter(function (q) { return isFinite(q) && q > 0; });
}

export function setQValue(index, newQ) {
  const qs = parseQ();
  if (index >= 0 && index < qs.length) {
    qs[index] = newQ;
    qValIn.value = qs.join(', ');
    drawGrid();
  }
}
// constant-Q locus: circle centred at (0, ∓1/Q) with radius √(1+1/Q²), through Γ=±1
export function drawQCircles() {
  const qs = parseQ();
  gctx.save();
  gctx.strokeStyle = COL.q; gctx.lineWidth = crispWidth(1); gctx.setLineDash([4, 3]);
  qs.forEach(function (Q) {
    const rad = Math.sqrt(1 + 1 / (Q * Q));
    gArc(gctx, 0, -1 / Q, rad, 'in');   // upper (inductive)
    gArc(gctx, 0, 1 / Q, rad, 'in');    // lower (capacitive)
  });
  gctx.restore();
  // label each Q at the apex of its upper arc
  gctx.save();
  gctx.fillStyle = COL.qLabel;
  gctx.font = '600 11px "JetBrains Mono", "Fira Code", monospace';
  gctx.textAlign = 'center'; gctx.textBaseline = 'bottom';
  qs.forEach(function (Q) {
    const apex = -1 / Q + Math.sqrt(1 + 1 / (Q * Q));   // Γ imag at u=0
    const [px, py] = gToC(0, apex);
    gctx.fillText('Q=' + Q, px, py - 2);
  });
  gctx.restore();
}

export function drawLabels(vals, isImped) {
  const sign = isImped ? 1 : -1;
  gctx.save();
  gctx.font = '600 11px "JetBrains Mono", "Fira Code", monospace';
  gctx.textAlign = 'center'; gctx.textBaseline = 'middle';
  vals.forEach(function (v) {
    if (!MAJOR.has(v)) return;
    const axG = sign * ((v - 1) / (v + 1));
    const [ax, ay] = gToC(axG, 0);
    gctx.save();
    const txt = String(v);
    gctx.fillStyle = '#fff';
    const w = gctx.measureText(txt).width + 4;
    gctx.fillRect(ax - w / 2, ay + 3, w, 13);
    gctx.fillStyle = isImped ? COL.imped : COL.admit;
    gctx.textBaseline = 'top'; gctx.fillText(txt, ax, ay + 4);
    gctx.restore();
    [v, -v].forEach(function (xv) {
      const d = xv * xv + 1;
      let gre = (xv * xv - 1) / d, gim = (2 * xv) / d;
      gre *= sign; gim *= sign;
      const [px, py] = gToC(gre, gim);
      const nx = px - V.cx, ny = py - V.cy, len = Math.hypot(nx, ny) || 1;
      gctx.fillStyle = isImped ? COL.imped : COL.admit;
      gctx.textBaseline = 'middle';
      gctx.fillText((xv > 0 ? '' : '−') + Math.abs(xv), V.cx + nx / len * (V.R + 13), V.cy + ny / len * (V.R + 13));
    });
  });
  gctx.restore();
}
