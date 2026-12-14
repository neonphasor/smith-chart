// S11 (dB) vs frequency plot below the chart.
import { rhoToDb, zToG } from '../rf/complex.js';
import { s11Canvas, s11Ctx, sparamFmaxIn, sparamFminIn } from './dom.js';
import { getFreq } from './params.js';
import { COL, S } from './state.js';

export function drawS11Plot() {
  if (!s11Ctx || !s11Canvas) return;
  const rect = s11Canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  
  const dpr = window.devicePixelRatio || 1;
  s11Canvas.width = rect.width * dpr;
  s11Canvas.height = rect.height * dpr;
  s11Ctx.scale(dpr, dpr);
  
  const w = rect.width;
  const h = rect.height;
  const pad = { top: 14, right: 28, bottom: 24, left: 48 };
  const wPlot = w - pad.left - pad.right;
  const hPlot = h - pad.top - pad.bottom;
  
  s11Ctx.clearRect(0, 0, w, h);
  
  if (!S.sParamTracePts || S.sParamTracePts.length === 0) {
    s11Ctx.fillStyle = COL.textSecondary || '#666';
    s11Ctx.font = '12px system-ui, sans-serif';
    s11Ctx.textAlign = 'center';
    s11Ctx.textBaseline = 'middle';
    s11Ctx.fillText('No S-parameter trace data', w / 2, h / 2);
    return;
  }
  
  const f_d = getFreq();
  const fmin = parseFloat(sparamFminIn.value) * 1e9 || 0;
  const fmaxIn = parseFloat(sparamFmaxIn.value) * 1e9;
  const fmax = isFinite(fmaxIn) && fmaxIn > 0 ? fmaxIn : (fmin > 0 ? fmin * 2 : (f_d > 0 ? f_d * 2 : 2e9));
  
  if (fmin >= fmax) return;
  
  const yMin = S.s11YMin;
  const yMax = S.s11YMax;
  
  const mapX = f => pad.left + wPlot * ((f - fmin) / (fmax - fmin));
  const mapY = y => pad.top + hPlot * (1 - (y - yMin) / (yMax - yMin));
  
  // Draw Grid
  s11Ctx.strokeStyle = 'rgba(100,100,100,0.2)';
  s11Ctx.lineWidth = 1;
  s11Ctx.beginPath();
  
  s11Ctx.fillStyle = COL.textSecondary || '#666';
  s11Ctx.font = '10px "JetBrains Mono", monospace';
  
  // Y-axis grid
  s11Ctx.textAlign = 'right';
  s11Ctx.textBaseline = 'middle';
  const yStep = Math.max(1, Math.floor((yMax - yMin) / 5 / 10) * 10 || 10);
  const startY = Math.ceil(yMin / yStep) * yStep;
  for (let y = startY; y <= yMax; y += yStep) {
    const py = mapY(y);
    if (py >= pad.top && py <= h - pad.bottom) {
      s11Ctx.moveTo(pad.left, py);
      s11Ctx.lineTo(w - pad.right, py);
      s11Ctx.fillText(y + ' dB', pad.left - 5, py);
    }
  }
  
  // X-axis grid
  s11Ctx.textAlign = 'center';
  s11Ctx.textBaseline = 'top';
  const fRange = fmax - fmin;
  for (let i = 0; i <= 5; i++) {
    const f = fmin + fRange * (i / 5);
    const px = mapX(f);
    s11Ctx.moveTo(px, pad.top);
    s11Ctx.lineTo(px, h - pad.bottom);
    
    const f_GHz = f / 1e9;
    let fLabel;
    if (f === 0) fLabel = '0';
    else if (f_GHz >= 1) fLabel = Number(f_GHz.toFixed(2)) + 'G';
    else fLabel = Number((f_GHz * 1000).toFixed(1)) + 'M';
    
    s11Ctx.fillText(fLabel, px, h - pad.bottom + 5);
  }
  s11Ctx.stroke();
  
  // Axes outlines
  s11Ctx.strokeStyle = COL.axis || '#333';
  s11Ctx.lineWidth = 1.5;
  s11Ctx.strokeRect(pad.left, pad.top, wPlot, hPlot);
  
  // Draw Trace
  s11Ctx.save();
  s11Ctx.beginPath();
  s11Ctx.rect(pad.left, pad.top, wPlot, hPlot);
  s11Ctx.clip();

  // optimizer: the band being matched (shaded) and the return-loss limit (dashed)
  if (S.optBand) {
    const b = S.optBand;
    if (b.fb > b.fa) {
      s11Ctx.fillStyle = 'rgba(42,124,111,0.12)';
      s11Ctx.fillRect(mapX(b.fa), pad.top, mapX(b.fb) - mapX(b.fa), hPlot);
    }
    if (b.db != null && isFinite(b.db)) {
      s11Ctx.strokeStyle = COL.preview;
      s11Ctx.lineWidth = 1;
      s11Ctx.setLineDash([4, 3]);
      s11Ctx.beginPath();
      s11Ctx.moveTo(pad.left, mapY(b.db));
      s11Ctx.lineTo(w - pad.right, mapY(b.db));
      s11Ctx.stroke();
      s11Ctx.setLineDash([]);
    }
  }
  
  s11Ctx.beginPath();
  s11Ctx.strokeStyle = '#c0392b';
  s11Ctx.lineWidth = 2;
  s11Ctx.lineJoin = 'round';
  
  let first = true;
  for (let i = 0; i < S.sParamTracePts.length; i++) {
    const pt = S.sParamTracePts[i];
    if (pt.f < fmin || pt.f > fmax) continue;
    
    const g = zToG(pt.z);
    const rho = Math.hypot(g.re, g.im);
    const db = rhoToDb(rho);
    
    const px = mapX(pt.f);
    const py = mapY(db);
    
    if (first) {
      s11Ctx.moveTo(px, py);
      first = false;
    } else {
      s11Ctx.lineTo(px, py);
    }
  }
  s11Ctx.stroke();
  s11Ctx.restore();
}

// component index whose trace polyline passes within `tol` px of the mouse, else -1
