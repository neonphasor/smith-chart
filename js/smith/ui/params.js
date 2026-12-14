// Bridges the pure RF modules to the page: reads the current inputs (Z0,
// design frequency, stub Zc) and app state, and exposes the calculations
// with the short signatures the UI code uses.
import * as comp from '../rf/components.js';
import * as net from '../rf/network.js';
import * as ts from '../rf/touchstone.js';
import { compValue as compValueRaw } from '../rf/format.js';
import { freqIn, freqUnit, loadModelSel, sparamFmaxIn, sparamFminIn, stubEeffIn, stubZcIn, z0Input } from './dom.js';
import { S } from './state.js';
import { cToG } from './view.js';

export function getZ0() { return parseFloat(z0Input.value) || 50; }
export function getFreq() { return (parseFloat(freqIn.value) || 0) * parseFloat(freqUnit.value); }

export function currentStubParams() {
  return { zc: parseFloat(stubZcIn.value) || getZ0(), eeff: parseFloat(stubEeffIn.value) || 1 };
}
export function compUsesZc(id) { const c = comp.COMPONENTS[id]; return !!(c && (c.line || c.stub)); }

export function stubTheta(c, dv, zc) { return comp.stubTheta(c, dv, zc, getZ0()); }
export function applyEntry(z, entry) { return comp.applyEntry(z, entry, getZ0()); }
export function applyEntryAtFreq(z, entry, f, f_design) { return comp.applyEntryAtFreq(z, entry, f, f_design, getZ0()); }

// Given the impedance feeding a component (zIn), the mouse (canvas px), and
// (for a line) its Zc, solve the component's parameter.
export function solveParam(c, zIn, mouse, zcForLine) {
  const gc = cToG(mouse.x, mouse.y);
  return comp.solveParam(c, zIn, { re: gc[0], im: gc[1] }, getZ0(), zcForLine);
}

// returns { text, ok } — physical value/length for delta dv
export function compValue(c, dv, inst) {
  return compValueRaw(c, dv, inst, getZ0(), getFreq(), currentStubParams());
}

// ---------- S-parameter data of the active port ----------
export function portRefl(dp) { return ts.portRefl(dp, S.activePort); }
export function interpolateSParam(freq) { return ts.interpolateSParam(S.sParamData, S.activePort, freq); }
export function getLoadModel() { return loadModelSel ? loadModelSel.value : 'fixed'; }
export function loadZAtFreq(f) { return ts.loadZAtFreq(f, S.sParamData, S.activePort, S.sParamZ0, getZ0(), S.load, getFreq(), getLoadModel()); }

// ---------- Export sweeps ----------
export function sweepFrequencies() {
  const fminField = parseFloat(sparamFminIn.value) * 1e9 || 0;
  const fmaxField = parseFloat(sparamFmaxIn.value) * 1e9;
  return net.sweepFrequencies(fminField, fmaxField, getFreq(), S.sParamData);
}
export function computeS11Sweep(freqs) { return net.computeS11Sweep(freqs, loadZAtFreq, S.comps, getFreq(), getZ0()); }
export function computeS2PSweep(freqs) { return net.computeS2PSweep(freqs, S.comps, getFreq(), getZ0()); }
