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
export function gCircle(ctx, gcx, gcy, gr) {
  const [ccx, ccy] = gToC(gcx, gcy);
  ctx.beginPath();
  ctx.arc(ccx, ccy, gr * V.R, 0, 2 * Math.PI);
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
  
  if (isFaint) {
    gctx.globalAlpha = 0.15;
  } else {
    clipUnit(gctx);
  }
  
  vals.forEach(function (v) {
    const isMaj = MAJOR.has(v);
    gctx.strokeStyle = isMaj ? major : minor;
    gctx.lineWidth = crispWidth(isMaj ? 1.1 : 0.7);
    gCircle(gctx, sign * (v / (1 + v)), 0, 1 / (1 + v));
    gCircle(gctx, sign * 1, sign * (1 / v), 1 / v);
    gCircle(gctx, sign * 1, sign * (-1 / v), 1 / v);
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
  gctx.save(); clipUnit(gctx);
  gctx.strokeStyle = COL.q; gctx.lineWidth = crispWidth(1); gctx.setLineDash([4, 3]);
  qs.forEach(function (Q) {
    const rad = Math.sqrt(1 + 1 / (Q * Q));
    gCircle(gctx, 0, -1 / Q, rad);   // upper (inductive)
    gCircle(gctx, 0, 1 / Q, rad);    // lower (capacitive)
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
