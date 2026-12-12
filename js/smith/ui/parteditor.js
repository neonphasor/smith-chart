// Editing a placed part by value: opened by clicking a part's trace, its node
// or its symbol in the schematic. (Right-click keeps opening the parts menu.) Shows the value in
// physical units (or Zc and electrical length for lines and stubs) and can
// delete the part. Every edit is one undo step.
import { COMPONENTS, lumpedDv, lumpedValue, stubDv } from '../rf/components.js';
import { C_UNITS, L_UNITS, R_UNITS, deltaText } from '../rf/format.js';
import { commit } from './design.js';
import { btnDeletePart, btnPartClose, peLen, peNote, peTitle, peTlFields, peValue, peValueField, peValueLabel, peValueUnit, peZc } from './dom.js';
import { refreshAll, setArmed, setTraceHot } from './interaction.js';
import { closeContextMenu, showMenuAt, showMenuSection } from './menu.js';
import { renderOverlay } from './overlay.js';
import { compValue, getFreq, getZ0, stubTheta } from './params.js';
import { renderCircuitInfo, renderSchematic } from './schematic.js';
import { S } from './state.js';

let unit = null;              // [threshold, divisor, suffix] of the value field

function editing() { return S.editIndex >= 0 ? S.comps[S.editIndex] : null; }

function unitTable(comp) {
  if (comp.part === 're') return R_UNITS;
  return comp.kind === 'L' ? L_UNITS : C_UNITS;
}
function pickUnit(table, v) {
  for (let i = 0; i < table.length; i++) if (Math.abs(v) >= table[i][0] || i === table.length - 1) return table[i];
  return table[table.length - 1];
}
function sig(v) { return String(Number(v.toPrecision(5))); }

export function openPartEditor(i, clientX, clientY) {
  if (!S.comps[i]) return;
  setArmed(null);
  S.editIndex = i;
  unit = null;
  setTraceHot(i);
  syncPartEditor();
  showMenuSection('part');
  showMenuAt(clientX, clientY);
  renderOverlay(S.lastMouse);
}

// Write the part's values into the fields. `skip` is the field being typed
// in, left alone so the caret and half-typed numbers survive.
export function syncPartEditor(skip) {
  const e = editing();
  if (!e) return;
  const comp = COMPONENTS[e.id];
  peTitle.textContent = comp.name + ' · part ' + (S.editIndex + 1) + ' from the load';
  const tl = !!(comp.line || comp.stub);
  peTlFields.style.display = tl ? '' : 'none';
  peValueField.style.display = tl ? 'none' : '';

  if (tl) {
    const th = comp.line ? e.theta : stubTheta(comp, e.dv, e.zc);
    if (skip !== peZc) peZc.value = sig(e.zc);
    if (skip !== peLen) peLen.value = sig(th * 180 / Math.PI);
    peNote.textContent = compValue(comp, e.dv, e).text;
    return;
  }

  peValueLabel.textContent = comp.part === 're' ? 'Resistance' : comp.kind === 'L' ? 'Inductance' : 'Capacitance';
  const v = lumpedValue(comp, e.dv, getZ0(), getFreq());
  if (!unit) unit = pickUnit(unitTable(comp), isFinite(v) ? v : 0);
  peValueUnit.textContent = unit[2];
  peValue.disabled = !isFinite(v);
  if (skip !== peValue) peValue.value = isFinite(v) ? sig(v / unit[1]) : '';
  peNote.textContent = isFinite(v) ? deltaText(comp, e.dv) : 'Set a design frequency to edit this value.';
}

function changed(skip) {
  renderSchematic();
  renderCircuitInfo();
  renderOverlay(S.lastMouse);
  syncPartEditor(skip);
}

export function bindPartEditor() {
  peValue.addEventListener('input', function () {
    const e = editing();
    if (!e || !unit) return;
    const dv = lumpedDv(COMPONENTS[e.id], parseFloat(peValue.value) * unit[1], getZ0(), getFreq());
    if (!isFinite(dv)) return;
    e.dv = dv;
    changed(peValue);
  });
  peZc.addEventListener('input', function () {
    const e = editing();
    const zc = parseFloat(peZc.value);
    if (!e || !(zc >= 1 && zc <= 1000)) return;
    const comp = COMPONENTS[e.id];
    // a stub keeps its length, so its reactance follows the new Zc
    if (comp.stub) {
      const th = stubTheta(comp, e.dv, e.zc);
      const dv = stubDv(comp, th, zc, getZ0());
      if (!isFinite(dv)) return;
      e.dv = dv;
    }
    e.zc = zc;
    changed(peZc);
  });
  peLen.addEventListener('input', function () {
    const e = editing();
    const deg = parseFloat(peLen.value);
    if (!e || !(deg > 0)) return;
    const comp = COMPONENTS[e.id];
    const th = deg * Math.PI / 180;
    if (comp.line) {
      e.theta = th;
    } else {
      if (!(deg < 180)) return;                    // a stub's length repeats every 180°
      const dv = stubDv(comp, th, e.zc, getZ0());
      if (!isFinite(dv) || Math.abs(dv) > 1e6) return;
      e.dv = dv;
    }
    changed(peLen);
  });
  [peValue, peZc, peLen].forEach(function (inp) {
    inp.addEventListener('change', function () { commit(); syncPartEditor(); });
  });

  btnDeletePart.addEventListener('click', deleteEditedPart);
  btnPartClose.addEventListener('click', function () { closeContextMenu(); });
}

export function deleteEditedPart() {
  if (!editing()) return;
  S.comps.splice(S.editIndex, 1);
  closeContextMenu();
  setTraceHot(-1);
  refreshAll();
  commit();
}
