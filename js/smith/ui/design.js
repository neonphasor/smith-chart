// The design as a whole: snapshots of everything that defines it, undo/redo
// history over those snapshots, and the shareable link in the URL fragment.
//
// A snapshot holds the load, Z0, design frequency, trace range, the imported
// Touchstone data (by reference), every port's parts and target circles, and
// the active port. It leaves out view state (zoom, pan), display options and
// the defaults for the next part (stub Zc, εeff).
//
// Any change that should be undoable calls commit() once it is complete (on
// drop, on a field's change event, after a click). commit() compares against
// the last snapshot and records nothing if the design didn't change, so it is
// safe to call liberally.
import { COMPONENTS } from '../rf/components.js';
import { FREQ_UNIT_NAMES, decodeDesign, encodeDesign } from '../rf/designurl.js';
import { btnClearSparam, loadModelSel, btnRedo, btnUndo, freqIn, freqUnit, linkNote, loadRIn, loadXIn, sparamFileIn, sparamFmaxIn, sparamFminIn, tbRedo, tbUndo, z0Input } from './dom.js';
import { clearTargetHot, refreshAll, setArmed } from './interaction.js';
import { getZ0 } from './params.js';
import { buildPortOptions, syncLoad, updatePortUI } from './sparams.js';
import { S } from './state.js';

const MAX_HISTORY = 200;
// the <option> values of the frequency-unit select
const UNIT_OPTION = { kHz: '1e3', MHz: '1e6', GHz: '1e9' };
let stack = [];
let index = -1;

// Imported files are compared by identity: each gets a small id the first
// time a snapshot sees it.
const dataIds = new WeakMap();
let nextDataId = 1;
function dataId(d) {
  if (!d) return 0;
  if (!dataIds.has(d)) dataIds.set(d, nextDataId++);
  return dataIds.get(d);
}

function clonePart(p) { return Object.assign({}, p); }
function cloneTarget(t) { return { re: t.re, im: t.im, rho: t.rho }; }

export function takeSnapshot() {
  const sp = S.sParamData ? { data: S.sParamData, z0: S.sParamZ0, nPorts: S.sParamNumPorts, name: S.sParamName } : null;
  const snap = {
    inputs: {
      loadR: loadRIn.value, loadX: loadXIn.value, z0: z0Input.value,
      freq: freqIn.value, freqUnit: freqUnit.value,
      fmin: sparamFminIn.value, fmax: sparamFmaxIn.value,
      loadModel: loadModelSel.value,
    },
    sp: sp,
    activePort: S.activePort,
    compsByPort: S.compsByPort.map(function (list) { return list.map(clonePart); }),
    markedByPort: S.markedByPort.map(function (list) { return (list || []).map(cloneTarget); }),
  };
  // What counts as "changed": the load fields are read back from the file
  // while one is loaded, and switching ports alone is not an edit.
  const inputs = Object.assign({}, snap.inputs);
  if (sp) { delete inputs.loadR; delete inputs.loadX; delete inputs.loadModel; }
  snap.key = JSON.stringify([inputs, dataId(sp && sp.data), snap.compsByPort, snap.markedByPort]);
  return snap;
}

// Put a snapshot back on the page. `port` overrides the snapshot's active
// port (undo shows the port where the undone change was made).
export function restoreSnapshot(snap, port) {
  const i = snap.inputs;
  loadRIn.value = i.loadR; loadXIn.value = i.loadX; z0Input.value = i.z0;
  freqIn.value = i.freq; freqUnit.value = i.freqUnit;
  sparamFminIn.value = i.fmin; sparamFmaxIn.value = i.fmax;
  loadModelSel.value = i.loadModel || 'rlc';

  if (snap.sp) {
    S.sParamData = snap.sp.data; S.sParamZ0 = snap.sp.z0;
    S.sParamNumPorts = snap.sp.nPorts; S.sParamName = snap.sp.name;
  } else {
    S.sParamData = null; S.sParamZ0 = 50; S.sParamNumPorts = 1; S.sParamName = null;
    sparamFileIn.value = '';
  }
  btnClearSparam.style.display = snap.sp ? 'inline-block' : 'none';

  S.compsByPort = snap.compsByPort.map(function (list) { return list.map(clonePart); });
  S.markedByPort = snap.markedByPort.map(function (list) { return list.map(cloneTarget); });
  while (S.compsByPort.length < S.sParamNumPorts) S.compsByPort.push([]);
  while (S.markedByPort.length < S.sParamNumPorts) S.markedByPort.push([]);
  const p = port == null ? snap.activePort : port;
  S.activePort = Math.max(0, Math.min(S.sParamNumPorts - 1, p));
  S.comps = S.compsByPort[S.activePort];

  clearTargetHot(); S.ctxTargetIndex = -1;
  setArmed(null);
  buildPortOptions();
  updatePortUI();
  syncLoad();
  refreshAll();
}

// ---------- History ----------
export function resetHistory() {
  stack = [takeSnapshot()];
  index = 0;
  updateHistoryButtons();
}

export function commit() {
  const snap = takeSnapshot();
  if (index >= 0 && stack[index].key === snap.key) return false;
  stack = stack.slice(0, index + 1);
  stack.push(snap);
  if (stack.length > MAX_HISTORY) stack.shift();
  index = stack.length - 1;
  updateHistoryButtons();
  writeUrl();
  return true;
}

export function canUndo() { return index > 0; }
export function canRedo() { return index < stack.length - 1; }

export function undo() {
  commit();                       // fold in any edit that hasn't been committed yet
  if (!canUndo()) return;
  const port = stack[index].activePort;
  index--;
  restoreSnapshot(stack[index], port);
  updateHistoryButtons();
  writeUrl();
}
export function redo() {
  if (!canRedo()) return;
  index++;
  restoreSnapshot(stack[index], stack[index].activePort);
  updateHistoryButtons();
  writeUrl();
}

export function updateHistoryButtons() {
  if (!btnUndo) return;
  btnUndo.disabled = tbUndo.disabled = !canUndo();
  btnRedo.disabled = tbRedo.disabled = !canRedo();
}

// ---------- Shareable link ----------
// The design is projected onto the active port: with a Touchstone file loaded
// the link carries the file's load at the design frequency as a fixed R + jX
// (the file itself is far too big for a URL) and the file's name.
export function currentDesign() {
  const z0 = getZ0();
  const unitName = FREQ_UNIT_NAMES[parseFloat(freqUnit.value)] || 'GHz';
  return {
    z0: z0,
    f: parseFloat(freqIn.value) || 0,
    unit: unitName,
    zl: S.sParamData
      ? { r: S.load.re * z0, x: S.load.im * z0 }
      : { r: parseFloat(loadRIn.value) || 0, x: parseFloat(loadXIn.value) || 0 },
    trace: { fmin: parseFloat(sparamFminIn.value) || 0, fmax: parseFloat(sparamFmaxIn.value) },
    parts: S.comps.filter(function (p) { return COMPONENTS[p.id]; }),
    targets: (S.markedByPort[S.activePort] || []),
    ts: S.sParamData ? (S.sParamName || 'file') : null,
    loadModel: S.sParamData ? 'fixed' : loadModelSel.value,
  };
}

export function designHash() { return '#' + encodeDesign(currentDesign()); }

export function writeUrl() {
  try {
    history.replaceState(history.state, '', location.pathname + location.search + designHash());
  } catch { /* sandboxed iframes may refuse; the app works without the link */ }
}

// Turn a decoded design into a snapshot and show it. A note says when the
// load was frozen from a Touchstone file.
function applyDesign(d) {
  const snap = {
    inputs: {
      loadR: String(round(d.zl.r)), loadX: String(round(d.zl.x)), z0: String(d.z0),
      freq: String(d.f), freqUnit: UNIT_OPTION[d.unit],
      fmin: String(d.trace.fmin), fmax: isFinite(d.trace.fmax) ? String(d.trace.fmax) : '',
      loadModel: d.loadModel,
    },
    sp: null,
    activePort: 0,
    compsByPort: [d.parts],
    markedByPort: [d.targets],
  };
  restoreSnapshot(snap, 0);
  S.linkTs = d.ts;
  showLinkNote(d.ts);
}
function round(v) { return Math.round(v * 1e6) / 1e6; }

export function showLinkNote(tsName) {
  if (!linkNote) return;
  if (tsName) {
    linkNote.textContent = 'Opened from a link: the load is fixed at its value from ' + tsName +
      ' at the design frequency. Import ' + tsName + ' again to bring back its full trace; the network is kept.';
  } else {
    linkNote.textContent = '';
  }
  linkNote.classList.toggle('show', !!tsName);
}

// On page load: restore the design in the URL fragment, if there is one.
// Returns true when a design was restored.
export function restoreFromUrl() {
  const d = decodeDesign(location.hash);
  if (!d) return false;
  applyDesign(d);
  return true;
}
