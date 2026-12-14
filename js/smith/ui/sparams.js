// Touchstone-backed load: syncing the load from the file and switching ports.
import { cDiv } from '../rf/complex.js';
import { FREQ_UNITS, engFmt, fmtN } from '../rf/format.js';
import { freqOutOfRange } from '../rf/touchstone.js';
import { circuitPortLabel, loadRIn, loadXIn, sparamPortField, sparamPortSel, sparamWarning , loadModelSel } from './dom.js';
import { clearTargetHot, refreshAll, setArmed } from './interaction.js';
import { getFreq, getZ0, interpolateSParam } from './params.js';
import { S } from './state.js';

// Warn when the design frequency is outside the imported file's range: the
// load is then the file's nearest end point, not a measured value.
function updateRangeWarning() {
  const out = S.sParamData ? freqOutOfRange(S.sParamData, getFreq()) : null;
  if (out) {
    const atEnd = getFreq() < out.fmin ? out.fmin : out.fmax;
    sparamWarning.textContent = 'Design frequency ' + engFmt(getFreq(), FREQ_UNITS) +
      ' is outside the file\'s range (' + engFmt(out.fmin, FREQ_UNITS) + ' – ' + engFmt(out.fmax, FREQ_UNITS) +
      '). The load shown is the value at ' + engFmt(atEnd, FREQ_UNITS) + '.';
  } else {
    sparamWarning.textContent = '';
  }
  sparamWarning.classList.toggle('show', !!out);
}

export function syncLoad() {
  updateRangeWarning();
  const z0 = getZ0();
  if (S.sParamData && S.sParamData.length > 0) {
    const freq = getFreq();
    const s11 = interpolateSParam(freq);
    if (s11) {
      const num = { re: 1 + s11.re, im: s11.im };
      const den = { re: 1 - s11.re, im: -s11.im };
      let zUnnorm = cDiv(num, den);
      zUnnorm = { re: zUnnorm.re * S.sParamZ0, im: zUnnorm.im * S.sParamZ0 };
      S.load = { re: zUnnorm.re / z0, im: zUnnorm.im / z0 };
      loadRIn.value = fmtN(zUnnorm.re);
      loadXIn.value = fmtN(zUnnorm.im);
      loadRIn.disabled = true;
      loadXIn.disabled = true;
      if (loadModelSel) loadModelSel.disabled = true;
    }
  } else {
    const r = (parseFloat(loadRIn.value) || 0) / z0;
    const x = (parseFloat(loadXIn.value) || 0) / z0;
    S.load = { re: r, im: x };
    loadRIn.disabled = false;
    loadXIn.disabled = false;
    if (loadModelSel) loadModelSel.disabled = false;
  }
}

// ---------- Multi-port selection ----------
export function buildPortOptions() {
  sparamPortSel.innerHTML = '';
  for (let k = 0; k < S.sParamNumPorts; k++) {
    const opt = document.createElement('option');
    opt.value = String(k);
    opt.textContent = 'Port ' + (k + 1);
    sparamPortSel.appendChild(opt);
  }
}
export function updatePortUI() {
  const multi = !!S.sParamData && S.sParamNumPorts > 1;
  sparamPortField.style.display = multi ? '' : 'none';
  if (multi) sparamPortSel.value = String(S.activePort);
  circuitPortLabel.textContent = multi ? ' — matching Port ' + (S.activePort + 1) : '';
}
// switch the active port: swap in that port's independent component chain
export function setActivePort(p) {
  if (p < 0 || p >= S.sParamNumPorts || p === S.activePort) return;
  S.activePort = p;
  S.comps = S.compsByPort[p];
  clearTargetHot(); S.ctxTargetIndex = -1;   // indices refer to the old port's circles
  setArmed(null);
  updatePortUI();
  syncLoad();
  refreshAll();
}
