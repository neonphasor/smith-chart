// Chart geometry in canvas pixels: Γ ↔ pixel mapping, HiDPI sizing, zoom/pan reset.

// ---------- Geometry ----------
import { gridCanvas, hoverCanvas, wrap } from './dom.js';
import { drawGrid } from './grid.js';
import { renderOverlay } from './overlay.js';
import { S, V } from './state.js';
export function gToC(gre, gim) { return [V.cx + gre * V.R, V.cy - gim * V.R]; }
export function cToG(px, py)   { return [(px - V.cx) / V.R, (V.cy - py) / V.R]; }

// Canvas lineWidth is specified in CSS-pixel units but gets multiplied by
// dpr when rasterized. On a standard-DPI (dpr=1) monitor a sub-1px width
// (e.g. the 0.7 minor-grid lines) rasterizes as an inconsistently
// anti-aliased arc — solid where it happens to align to a pixel row, faint
// where it's split across two. Floor every stroke at ~1 physical pixel so
// thin grid lines look the same regardless of the monitor's dpr.
export function crispWidth(base) { return Math.max(base, 1 / V.dpr); }

// ---------- Sizing / HiDPI ----------
export function resize() {
  const size = wrap.clientWidth;
  V.dpr = window.devicePixelRatio || 1;
  [gridCanvas, hoverCanvas].forEach(function (c) {
    c.width = Math.round(size * V.dpr);
    c.height = Math.round(size * V.dpr);
    c.style.width = size + 'px';
    c.style.height = size + 'px';
    c.getContext('2d').setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  });
  const pad = 26;
  const baseR = size / 2 - pad;
  const baseCx = size / 2;
  const baseCy = size / 2;
  
  V.R = baseR * S.zoomScale;
  V.cx = baseCx + S.panX;
  V.cy = baseCy + S.panY;
  
  drawGrid();
  renderOverlay(null);
}

export function resetView() {
  S.zoomScale = 1;
  S.panX = 0;
  S.panY = 0;
  resize();
}
