// Hover readout box, cursor tooltips and the hint bar under the build controls.

// ---------- Readout ----------
import { cInv, rhoToDb, rhoToVswr, zToG } from '../rf/complex.js';
import { CONSTRAINT_NAME } from '../rf/components.js';
import { cplx, deltaText, engFmt, fmt, fmtZc } from '../rf/format.js';
import { armHint, chkAdmit, chkImped, chkReadout, hoverCanvas, readout, zcTip } from './dom.js';
import { parseQ } from './grid.js';
import { compUsesZc, compValue, currentStubParams, getZ0 } from './params.js';
import { S } from './state.js';
export function updateReadout(z, active, f) {
  if (!z || !active || !chkReadout.checked) { readout.box.style.display = 'none'; return; }
  readout.box.style.display = 'block';
  positionReadout();

  const z0 = getZ0();
  const g = zToG(z);
  const rho = Math.hypot(g.re, g.im);
  const vswr = rho >= 1 ? Infinity : (1 + rho) / (1 - rho);
  const y = cInv(z);

  if (f != null && readout.fRow && readout.freq) {
    readout.fRow.style.display = '';
    readout.freq.style.display = '';
    readout.freq.textContent = engFmt(f, [[1e9, 1e9, 'GHz'], [1e6, 1e6, 'MHz'], [1e3, 1e3, 'kHz'], [0, 1, 'Hz']]);
  } else if (readout.fRow && readout.freq) {
    readout.fRow.style.display = 'none';
    readout.freq.style.display = 'none';
  }

  readout.gamma.textContent = fmt(rho) + ' ∠ ' + (Math.atan2(g.im, g.re) * 180 / Math.PI).toFixed(1) + '°';
  readout.vswr.textContent = isFinite(vswr) ? fmt(vswr) + ' : 1' : '∞ : 1';
  readout.rl.textContent = rhoToDb(rho).toFixed(2) + ' dB';

  const showZ = chkImped.checked, showY = chkAdmit.checked;
  setRow(readout.zRow, readout.z, showZ);
  setRow(readout.zRow2, readout.zOhm, showZ);
  setRow(readout.yRow, readout.y, showY);
  setRow(readout.yRow2, readout.yS, showY);
  if (showZ) { readout.z.textContent = cplx(z.re, z.im); readout.zOhm.textContent = cplx(z.re * z0, z.im * z0) + ' Ω'; }
  if (showY) { readout.y.textContent = cplx(y.re, y.im); readout.yS.textContent = cplx(y.re / z0 * 1000, y.im / z0 * 1000) + ' mS'; }
}
export function setRow(dt, dd, show) { dt.style.display = show ? '' : 'none'; dd.style.display = show ? '' : 'none'; }
export function positionReadout() {
  if (!S.lastClient) return;
  const el = readout.box, w = el.offsetWidth || 200, h = el.offsetHeight || 150;
  let x = S.lastClient.x + 18, y = S.lastClient.y + 18;
  if (S.touchInput) {
    // A fingertip hides everything around it, so the readout sits in the
    // chart's corner diagonally across from the finger.
    const r = hoverCanvas.getBoundingClientRect();
    const nav = document.querySelector('.toolbar');
    const top = Math.max(r.top, (nav ? nav.getBoundingClientRect().bottom : 0)) + 4;
    const left = S.lastClient.x > r.left + r.width / 2;
    const up = S.lastClient.y > (top + r.bottom) / 2;
    x = left ? r.left + 4 : r.right - 4 - w;
    y = up ? top : r.bottom - 4 - h;
    el.style.left = Math.max(4, x) + 'px';
    el.style.top = Math.max(4, Math.min(y, window.innerHeight - 4 - h)) + 'px';
    return;
  }
  if (x + w > window.innerWidth - 8) x = S.lastClient.x - 18 - w;
  if (y + h > window.innerHeight - 8) y = Math.max(8, window.innerHeight - 8 - h);
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

// The same instructions for a mouse and for a finger
function zcHow() { return S.touchInput ? 'set it under Parts' : 'scroll to change'; }
function placeHow() { return S.touchInput ? 'touch the chart and slide, lift to place' : 'click to place'; }
function scrollNote() { return S.touchInput ? '' : 'scroll to change'; }

export function updateArmHint(comp) {
  let head = '<b>' + comp.name + '</b>';
  if (comp.line) {
    const p = currentStubParams();
    const cv = compValue(comp, 0, { theta: S.preview ? S.preview.theta : 0, zc: p.zc, eeff: p.eeff });
    armHint.innerHTML = head + ' · Z<sub>c</sub>=' + fmtZc(p.zc) +
      'Ω (' + zcHow() + ') · rotate toward the generator on the constant-|Γ| circle about Z<sub>c</sub>, ' + placeHow() + '.<br>' +
      'line length &nbsp;→&nbsp; <b>' + cv.text + '</b>';
    addCancel();
    return;
  }
  const dv = S.preview ? S.preview.dv : 0;
  if (comp.stub) head += ' · Z<sub>c</sub>=' + fmtZc(currentStubParams().zc) + 'Ω (' + zcHow() + ')';
  const cv = compValue(comp, dv, comp.stub ? currentStubParams() : null);
  armHint.innerHTML = head + ' · move along the ' +
    CONSTRAINT_NAME[comp.domain + '.' + comp.part] + ' circle, ' + placeHow() + '.<br>' +
    deltaText(comp, dv) + ' &nbsp;→&nbsp; <b>' + cv.text + '</b>';
  addCancel();
}
// Phones have no Escape key: the placement banner carries its own way out
function addCancel() {
  if (S.touchInput) armHint.insertAdjacentHTML('beforeend', '<button type="button" class="arm-cancel" data-arm-cancel>Cancel</button>');
}

// ---------- Cursor tooltip ----------
export function showTip(clientX, clientY, html) {
  zcTip.innerHTML = html;
  zcTip.style.left = (clientX + 14) + 'px';
  zcTip.style.top = (clientY - 30) + 'px';   // above cursor (readout sits below)
  if (S.touchInput) {
    // clipped to the readout in its corner, away from the finger
    zcTip.style.display = 'block';
    const w = zcTip.offsetWidth || 160;
    const box = readout.box.style.display === 'block' ? readout.box.getBoundingClientRect() : null;
    const r = hoverCanvas.getBoundingClientRect();
    let left, top;
    if (box) { left = box.left; top = box.top < r.top + r.height / 2 ? box.bottom + 6 : box.top - 32; }
    else { left = clientX - w / 2; top = clientY - 90; }
    zcTip.style.left = Math.min(Math.max(8, left), window.innerWidth - 8 - w) + 'px';
    zcTip.style.top = Math.max(8, top) + 'px';
  }
  zcTip.style.display = 'block';
}
export function hideTip() { zcTip.style.display = 'none'; }
export function zcTipHtml(zc) { return 'Z<sub>c</sub> = ' + fmtZc(zc) + ' Ω' + (scrollNote() ? ' <small>· ' + scrollNote() + '</small>' : ''); }
export function qTipHtml(i, showHint) {
  const qs = parseQ();
  if (qs[i] == null) return null;
  const how = [showHint ? 'drag to resize' : '', scrollNote()].filter(Boolean).join(' · ');
  return 'Q = ' + qs[i] + (how ? ' <small>· ' + how + '</small>' : '');
}
export function targetTipHtml(i, showHint) {
  const m = S.markedByPort[S.activePort][i];
  if (!m) return null;
  const v = rhoToVswr(m.rho);
  return '|Γ| = ' + m.rho.toFixed(3)
    + ' <small>· VSWR ' + (isFinite(v) ? v.toFixed(2) : '∞')
    + ' · RL ' + rhoToDb(m.rho).toFixed(1) + ' dB'
    + (showHint ? ' · drag to resize' : '') + '</small>';
}
export function refreshTip(clientX, clientY) {
  if (clientX == null) { hideTip(); return; }
  let html = null;
  if (S.dragging && S.dragging.index != null && compUsesZc(S.comps[S.dragging.index].id)) html = zcTipHtml(S.comps[S.dragging.index].zc);
  else if (S.dragging && S.dragging.target != null) html = targetTipHtml(S.dragging.target, false);
  else if (S.dragging && S.dragging.qIndex != null) html = qTipHtml(S.dragging.qIndex, false);
  else if (S.tgtHotIndex >= 0) html = targetTipHtml(S.tgtHotIndex, true);
  else if (S.armedId && compUsesZc(S.armedId)) html = zcTipHtml(currentStubParams().zc);
  else if (S.qHotIndex >= 0) html = qTipHtml(S.qHotIndex, true);
  if (html) showTip(clientX, clientY, html); else hideTip();
}
