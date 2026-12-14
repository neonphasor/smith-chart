// All event listeners: pointer and wheel on the chart, context menu, buttons, inputs.
import { dbToRho, gToZ, rhoToDb, rhoToVswr, vswrToRho } from '../rf/complex.js';
import { parseTouchstone, toS1P, toS2P } from '../rf/touchstone.js';
import { hitNode, traceAt } from './chain.js';
import { armHint, btnCancel, btnClearSparam, btnClearTargets, btnCopyLink, btnDeleteTarget, btnMarkTarget, btnQClose, btnRedo, btnReset, btnTargetClose, btnUndo, chkAdmit, chkImped, chkQ, chkReadout, compBtns, contextMenu, freqIn, freqUnit, hoverCanvas, loadModelSel, loadRIn, loadXIn, qValIn, readout, resLabel, resSlider, s11Canvas, s11Panel, schematic, sparamFileIn, sparamFmaxIn, sparamFminIn, sparamPortSel, stubEeffIn, stubZcIn, tbRedo, tbReset, tbUndo, tgtGammaIn, tgtRlIn, tgtVswrIn, wrap, z0Input } from './dom.js';
import { RES_NAMES, drawGrid, parseQ, setQValue } from './grid.js';
import { clearQHot, clearTargetHot, commitPreview, handleQDwell, handleTargetDwell, markedCircles, qUnderCursor, refreshAll, setArmed, setTargetRho, setTraceHot, targetAt } from './interaction.js';
import { cancelScheduledRender, renderOverlay, scheduleRender } from './overlay.js';
import { compUsesZc, computeS11Sweep, computeS2PSweep, getZ0, sweepFrequencies } from './params.js';
import { hideTip, refreshTip } from './readout.js';
import { drawS11Plot } from './s11plot.js';
import { buildPortOptions, setActivePort, syncLoad, updatePortUI } from './sparams.js';
import { commit, designHash, redo, writeUrl, restoreFromUrl, restoreSnapshot, showLinkNote, takeSnapshot, undo } from './design.js';
import { bindMatcher } from './matcher.js';
import { bindOptimizer } from './optimizer.js';
import { closeContextMenu, menuOpen, showMenuAt, showMenuSection } from './menu.js';
import { bindPartEditor, deleteEditedPart, openPartEditor } from './parteditor.js';
import { S, V, tolPx } from './state.js';
import { bindTouch } from './touch.js';
import { cToG, resetView, resize } from './view.js';

export function bindEvents() {
  // ---------- Events ----------
  bindPartEditor();
  bindMatcher();
  bindOptimizer();
  bindTouch();

  document.addEventListener('click', function(e) {
    if (!contextMenu.contains(e.target)) {
      closeContextMenu();
    }
  });

  hoverCanvas.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    closeContextMenu();

    btnReset.disabled = S.comps.length === 0;

    // Reflection coefficient under the cursor → target circle radius. Only
    // valid (markable) if the click is inside the unit circle |Γ| ≤ 1.
    const rect = hoverCanvas.getBoundingClientRect();
    // Draw the inspect visuals at the click point before the menu covers the
    // cursor, so the |Γ| circle on screen is exactly what's about to be marked.
    S.pointerOverCanvas = true;
    S.lastMouse = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    S.lastClient = { x: e.clientX, y: e.clientY };

    // Right-clicking a target circle swaps the whole menu for that circle's
    // editor. Highlight it too, so it's obvious which one is being edited.
    S.ctxTargetIndex = targetAt(S.lastMouse, tolPx(8));
    const onTarget = S.ctxTargetIndex >= 0;
    if (onTarget) S.tgtHotIndex = S.tgtHoverIndex = S.ctxTargetIndex;

    S.ctxQIndex = qUnderCursor(S.lastMouse);
    const onQ = S.ctxQIndex >= 0;
    if (onQ) S.qHotIndex = S.qHoverIndex = S.ctxQIndex;

    if (!S.dragging) renderOverlay(S.lastMouse);      // never re-enter a drag render

    const g = cToG(e.clientX - rect.left, e.clientY - rect.top);
    const rho = Math.hypot(g[0], g[1]);
    S.ctxMenuTarget = rho <= 1.0001 ? { re: g[0], im: g[1], rho: rho } : null;
    btnMarkTarget.disabled = !S.ctxMenuTarget;
    btnClearTargets.disabled = markedCircles().length === 0;

    showMenuSection(onTarget ? 'target' : onQ ? 'q' : 'components');
    if (onTarget) syncTargetInputs(S.ctxTargetIndex);
    showMenuAt(e.clientX, e.clientY);
  });

  hoverCanvas.addEventListener('mousemove', function (e) {
    const rect = hoverCanvas.getBoundingClientRect();
    S.lastMouse = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    S.lastClient = { x: e.clientX, y: e.clientY };

    if (S.dragging && S.dragging.pan) {
      S.panX = S.dragging.startPanX + (S.lastMouse.x - S.dragging.startX);
      S.panY = S.dragging.startPanY + (S.lastMouse.y - S.dragging.startY);
      resize();
      return;
    }

    // resizing a target circle: its radius follows the cursor
    if (S.dragging && S.dragging.target != null) {
      const g = cToG(S.lastMouse.x, S.lastMouse.y);
      setTargetRho(S.dragging.target, Math.hypot(g[0], g[1]));
      // only worth writing the value fields back if they're actually on screen
      if (contextMenu.style.display === 'block') syncTargetInputs(S.dragging.target);
      scheduleRender();
      hoverCanvas.style.cursor = 'grabbing';
      refreshTip(e.clientX, e.clientY);
      return;
    }

    // resizing a Q circle: its Q value follows the cursor
    if (S.dragging && S.dragging.qIndex != null) {
      const g = cToG(S.lastMouse.x, S.lastMouse.y);
      const rho = Math.hypot(g[0], g[1]);
      if (rho < 0.999) {
        const z = gToZ({ re: g[0], im: g[1] });
        if (z.re > 0 && Math.abs(z.im) > 0.01) {
          let newQ = Math.abs(z.im) / z.re;
          newQ = Math.max(0.1, Math.round(newQ * 10) / 10);
          setQValue(S.dragging.qIndex, newQ);
          scheduleRender();
          hoverCanvas.style.cursor = 'grabbing';
          refreshTip(e.clientX, e.clientY);
        }
      }
      return;
    }

    if (!S.dragging && !S.armedId) { handleTargetDwell(S.lastMouse); handleQDwell(S.lastMouse); setTraceHot(traceAt(S.lastMouse, tolPx(6))); }
    else setTraceHot(-1);

    scheduleRender();
    hoverCanvas.style.cursor = (S.dragging && S.dragging.pan) ? 'grabbing' : S.dragging ? 'grabbing' : S.armedId ? 'pointer'
      : (hitNode(S.lastMouse) ? 'grab' : S.tgtHotIndex >= 0 ? 'grab' : S.traceHotIndex >= 0 ? 'pointer' : 'crosshair');
    refreshTip(e.clientX, e.clientY);
  });
  hoverCanvas.addEventListener('mouseenter', function () { S.pointerOverCanvas = true; });
  hoverCanvas.addEventListener('mouseleave', function () {
    S.pointerOverCanvas = false;
    // Opening the context menu puts the cursor over the menu, which fires this.
    // Keep the inspect circle frozen at the right-click point — it's the whole
    // reference for what you're about to mark.
    if (contextMenu.style.display === 'block') return;
    S.lastMouse = null;
    if (!S.dragging) { clearQHot(); clearTargetHot(); setTraceHot(-1); renderOverlay(null); hideTip(); }
  });
  hoverCanvas.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;                   // left button only — a right
                                                  // click must not start a pan
    pendingEdit = null;
    if (S.armedId) return;                          // arming uses click-to-place
    const rect = hoverCanvas.getBoundingClientRect();
    const m = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const hit = hitNode(m, tolPx(10));
    if (hit) {
      e.preventDefault();
      clearQHot();
      // A click on a node without moving opens the part's editor and must
      // leave its value alone, so remember the design as it was.
      hit.downAt = m;
      hit.before = takeSnapshot();
      S.dragging = hit;
      S.lastMouse = m; S.lastClient = { x: e.clientX, y: e.clientY };
      renderOverlay(m);
      refreshTip(e.clientX, e.clientY);
    } else if (targetAt(m, tolPx(8)) >= 0) {
      // Pressing on a target circle always grabs it. The dwell only decides
      // when the highlight appears — gating the grab on it too made the drag
      // fall through to a pan whenever the dwell had lapsed.
      e.preventDefault();
      clearQHot();
      S.tgtHotIndex = S.tgtHoverIndex = targetAt(m, tolPx(8));
      S.dragging = { target: S.tgtHotIndex };
      S.lastMouse = m; S.lastClient = { x: e.clientX, y: e.clientY };
      renderOverlay(m);
      refreshTip(e.clientX, e.clientY);
    } else if (qUnderCursor(m) >= 0) {
      e.preventDefault();
      clearTargetHot();
      S.qHotIndex = S.qHoverIndex = qUnderCursor(m);
      S.dragging = { qIndex: S.qHotIndex };
      S.lastMouse = m; S.lastClient = { x: e.clientX, y: e.clientY };
      renderOverlay(m);
      refreshTip(e.clientX, e.clientY);
    } else {
      // Initiate pan
      S.dragging = { pan: true, startX: m.x, startY: m.y, startPanX: S.panX, startPanY: S.panY, downAt: m };
      hoverCanvas.style.cursor = 'grabbing';
    }
  });
  // Set on mouseup when a press on a part didn't move; the click that
  // follows opens that part's editor.
  let pendingEdit = null;
  window.addEventListener('mouseup', function () {
    if (S.dragging) {
      const d = S.dragging;
      cancelScheduledRender();
      S.dragging = null;
      armHint.classList.remove('show');
      hoverCanvas.style.cursor = S.armedId ? 'pointer' : 'crosshair';
      hideTip();
      const still = d.downAt && !d.wheeled && S.lastMouse &&
        Math.hypot(S.lastMouse.x - d.downAt.x, S.lastMouse.y - d.downAt.y) < 3;
      if (still && d.before && takeSnapshot().key !== d.before.key) restoreSnapshot(d.before);
      if (still) {
        if (d.index != null) pendingEdit = d.index;
        else if (d.pan) { const t = traceAt(d.downAt, tolPx(6)); if (t >= 0) pendingEdit = t; }
      }
      refreshAll();
      commit();
    }
  });
  // Shift+double-click resets the view. Driven off 'click' with our own
  // timestamp check (rather than the native 'dblclick' event) so the
  // required speed is tighter than the browser's built-in double-click
  // threshold (~300-500ms) — the user has to click noticeably faster.
  let lastShiftClickTime = 0;
  const FAST_DBLCLICK_MS = 250;
  hoverCanvas.addEventListener('click', function (e) {
    if (pendingEdit != null) {
      const i = pendingEdit;
      pendingEdit = null;
      if (!S.armedId && !e.shiftKey) {
        e.stopPropagation();                        // the document handler would close it again
        openPartEditor(i, e.clientX, e.clientY);
        return;
      }
    }
    if (menuOpen()) return;
    if (S.armedId) { commitPreview(); return; }
    if (!e.shiftKey) { lastShiftClickTime = 0; return; }
    const now = performance.now();
    if (now - lastShiftClickTime < FAST_DBLCLICK_MS) {
      resetView();
      lastShiftClickTime = 0;
    } else {
      lastShiftClickTime = now;
    }
  });
  // Wheel over the chart while a line/stub is armed or being dragged changes
  // its Zc (±5 Ω, Shift ±1 Ω); over a grabbed constant-Q circle it changes Q
  // (±0.5, Shift ±0.1). Returns true if it adjusted something.
  function wheelAdjust(e) {
    const st = e.deltaY < 0 ? 1 : -1;
    // 1) dragging the node of a placed line/stub
    if (S.dragging && S.dragging.index != null && compUsesZc(S.comps[S.dragging.index].id)) {
      const entry = S.comps[S.dragging.index];
      entry.zc = Math.max(1, Math.min(1000, Math.round(entry.zc + st * (e.shiftKey ? 1 : 5))));
      S.dragging.wheeled = true;
      if (S.lastMouse) renderOverlay(S.lastMouse);
      refreshTip(e.clientX, e.clientY);
      return true;
    }
    // 2) a line/stub armed for placement
    if (S.armedId && compUsesZc(S.armedId)) {
      let zc = parseFloat(stubZcIn.value) || getZ0();
      zc = Math.max(1, Math.min(1000, Math.round(zc + st * (e.shiftKey ? 1 : 5))));
      stubZcIn.value = zc;
      if (S.lastMouse) renderOverlay(S.lastMouse);
      refreshTip(e.clientX, e.clientY);
      return true;
    }
    // 3) a grabbed constant-Q circle
    if (S.qHotIndex >= 0) {
      const qs = parseQ();
      if (qs[S.qHotIndex] != null) {
        const q = qs[S.qHotIndex] + st * (e.shiftKey ? 0.1 : 0.5);
        qs[S.qHotIndex] = Math.max(0.1, Math.round(q * 10) / 10);
        qValIn.value = qs.join(', ');
        drawGrid();
        if (S.lastMouse) renderOverlay(S.lastMouse);
        refreshTip(e.clientX, e.clientY);
      }
      return true;
    }
    return false;
  }

  hoverCanvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    // The wheel adjusts whatever the tooltip says it adjusts ("scroll to
    // change"), and only zooms the chart when nothing is being adjusted.
    if (wheelAdjust(e)) return;
    const zoomFactor = e.deltaY < 0 ? 1.1 : (1 / 1.1);
    
    const rect = hoverCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    
    const gre = (mx - V.cx) / V.R;
    const gim = (V.cy - my) / V.R;
    
    S.zoomScale *= zoomFactor;
    S.zoomScale = Math.max(0.5, Math.min(50, S.zoomScale));
    
    const size = wrap.clientWidth;
    const pad = 26;
    const baseR = size / 2 - pad;
    const baseCx = size / 2;
    const baseCy = size / 2;
    
    const newR = baseR * S.zoomScale;
    const newCx = mx - gre * newR;
    const newCy = my + gim * newR;
    
    S.panX = newCx - baseCx;
    S.panY = newCy - baseCy;
    
    resize();
  }, { passive: false });

  compBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      setArmed(S.armedId === b.dataset.comp ? null : b.dataset.comp);
      closeContextMenu();
    });
  });
  function typingIn(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { setArmed(null); closeContextMenu(); return; }
    // Fields keep the browser's own undo and Delete
    if (typingIn(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && !e.altKey && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); closeContextMenu(); return; }
    if (mod && !e.altKey && k === 'y') { e.preventDefault(); redo(); closeContextMenu(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.editIndex >= 0) { e.preventDefault(); deleteEditedPart(); }
  });

  // Undo / Redo / Reset live both in the context menu and in the parts toolbar.
  // Undo and Redo step through every change to the design, not only parts.
  [btnUndo, tbUndo].forEach(function (b) {
    b.addEventListener('click', function () { closeContextMenu(); undo(); });
  });
  [btnRedo, tbRedo].forEach(function (b) {
    b.addEventListener('click', function () { closeContextMenu(); redo(); });
  });
  [btnReset, tbReset].forEach(function (b) {
    b.addEventListener('click', function () { S.comps.length = 0; setArmed(null); refreshAll(); closeContextMenu(); commit(); });
  });

  // Clicking a part in the schematic opens its editor; hovering it lights up
  // its trace on the chart.
  schematic.addEventListener('click', function (e) {
    const item = e.target.closest && e.target.closest('.sch-item');
    if (!item) return;
    const i = parseInt(item.getAttribute('data-ci'), 10);
    if (isNaN(i)) return;
    e.stopPropagation();
    openPartEditor(i, e.clientX, e.clientY);
  });
  schematic.addEventListener('mouseover', function (e) {
    const item = e.target.closest && e.target.closest('.sch-item');
    const i = item ? parseInt(item.getAttribute('data-ci'), 10) : -1;
    if (S.editIndex >= 0 || S.dragging) return;
    setTraceHot(isNaN(i) ? -1 : i);
    renderOverlay(S.lastMouse);
  });
  schematic.addEventListener('mouseleave', function () {
    if (S.editIndex >= 0 || S.dragging) return;
    setTraceHot(-1);
    renderOverlay(S.lastMouse);
  });

  // The address bar always holds the design; this just copies it.
  btnCopyLink.addEventListener('click', function () {
    const url = location.href.split('#')[0] + designHash();
    try { history.replaceState(history.state, '', url); } catch { /* sandboxed */ }
    const label = btnCopyLink.textContent;
    function done(t) { btnCopyLink.textContent = t; setTimeout(function () { btnCopyLink.textContent = label; }, 1600); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done('Copied ✓'); }, function () { done('Copy the address bar'); });
    } else {
      done('Copy the address bar');
    }
  });
  // A link pasted into this tab's address bar (only the fragment changed)
  window.addEventListener('hashchange', function () {
    if (location.hash === designHash()) return;
    if (restoreFromUrl()) commit();
  });
  btnCancel.addEventListener('click', function () { setArmed(null); closeContextMenu(); });
  armHint.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-arm-cancel]')) setArmed(null);
  });

  btnMarkTarget.addEventListener('click', function () {
    if (S.ctxMenuTarget) { markedCircles().push(S.ctxMenuTarget); S.ctxMenuTarget = null; renderOverlay(S.lastMouse); }
    closeContextMenu();
    commit();
  });
  btnClearTargets.addEventListener('click', function () {
    markedCircles().length = 0; clearTargetHot(); renderOverlay(S.lastMouse); closeContextMenu(); commit();
  });

  // Keep the three equivalent value fields in step with the circle. `skip` is
  // the input the user is typing in — rewriting it under them would fight the
  // caret (and clobber half-typed values like "0.").
  function syncTargetInputs(i, skip) {
    const m = S.markedByPort[S.activePort] && S.markedByPort[S.activePort][i];
    if (!m) return;
    const v = rhoToVswr(m.rho);
    if (skip !== tgtGammaIn) tgtGammaIn.value = m.rho.toFixed(3);
    if (skip !== tgtVswrIn)  tgtVswrIn.value  = isFinite(v) ? v.toFixed(3) : '';
    if (skip !== tgtRlIn)    tgtRlIn.value    = rhoToDb(m.rho).toFixed(2);
  }
  function bindTargetInput(input, toRho) {
    input.addEventListener('input', function () {
      if (S.ctxTargetIndex < 0) return;
      const raw = parseFloat(input.value);
      if (isNaN(raw)) return;
      const rho = toRho(raw);
      if (isNaN(rho)) return;
      setTargetRho(S.ctxTargetIndex, rho);
      syncTargetInputs(S.ctxTargetIndex, input);
      renderOverlay(S.lastMouse);
    });
    input.addEventListener('change', function () { commit(); });
  }
  bindTargetInput(tgtGammaIn, function (v) { return v; });
  bindTargetInput(tgtVswrIn,  vswrToRho);
  bindTargetInput(tgtRlIn,    dbToRho);

  btnTargetClose.addEventListener('click', function () { closeContextMenu(); });
  btnQClose.addEventListener('click', function () { closeContextMenu(); });
  btnDeleteTarget.addEventListener('click', function () {
    if (S.ctxTargetIndex >= 0) {
      markedCircles().splice(S.ctxTargetIndex, 1);
      S.ctxTargetIndex = -1;
      clearTargetHot();
      renderOverlay(S.lastMouse);
    }
    closeContextMenu();
    commit();
  });
  function downloadText(text, filename, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  function exportSuffix() {
    return (S.sParamData && S.sParamNumPorts > 1) ? '_port' + (S.activePort + 1) : '';
  }
  document.getElementById('btn-export-s1p').addEventListener('click', function () {
    const freqs = sweepFrequencies();
    downloadText(toS1P(computeS11Sweep(freqs), getZ0()), 'smith_chart_network' + exportSuffix() + '.s1p');
  });
  document.getElementById('btn-export-s2p').addEventListener('click', function () {
    const freqs = sweepFrequencies();
    downloadText(toS2P(computeS2PSweep(freqs), getZ0()), 'smith_chart_network' + exportSuffix() + '.s2p');
  });
  document.getElementById('btn-reset-view').addEventListener('click', function () {
    resetView();
    closeContextMenu();
  });

  sparamPortSel.addEventListener('change', function () {
    setActivePort(parseInt(sparamPortSel.value, 10));
    writeUrl();                                     // the link carries the port on screen
  });

  sparamFileIn.addEventListener('change', function(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(ev) {
      const m = file.name.match(/\.s(\d+)p$/i);
      const res = parseTouchstone(ev.target.result, m ? parseInt(m[1], 10) : 0);
      if (res.data.length > 0 && res.nPorts > 0) {
        // Re-importing the file a link was saved from keeps that link's
        // network on port 1 (the link froze the load; this brings back the trace).
        const keep = S.linkTs && S.linkTs === file.name && !S.sParamData
          ? { comps: S.comps.slice(), marks: markedCircles().slice() } : null;
        S.linkTs = null; showLinkNote(null);
        S.sParamName = file.name;
        S.sParamZ0 = res.z0;
        S.sParamData = res.data;
        S.sParamNumPorts = res.nPorts;
        S.activePort = 0;
        S.compsByPort = [];                       // one empty network per port
        S.markedByPort = [];                      // and one independent target set per port
        for (let k = 0; k < S.sParamNumPorts; k++) { S.compsByPort.push([]); S.markedByPort.push([]); }
        if (keep) { S.compsByPort[0] = keep.comps; S.markedByPort[0] = keep.marks; }
        S.comps = S.compsByPort[0];
        clearTargetHot(); S.ctxTargetIndex = -1;
        setArmed(null);
        btnClearSparam.style.display = 'inline-block';
        buildPortOptions();
        updatePortUI();
        syncLoad();
        refreshAll();
        commit();
      } else {
        alert(res.error || 'Could not parse valid S-parameter data from this file.');
      }
    };
    reader.readAsText(file);
  });

  btnClearSparam.addEventListener('click', function() {
    S.sParamData = null;
    S.sParamName = null;
    S.sParamNumPorts = 1;
    S.activePort = 0;
    S.compsByPort = [[]];
    S.comps = S.compsByPort[0];
    S.markedByPort = [[]];
    clearTargetHot(); S.ctxTargetIndex = -1;
    sparamFileIn.value = '';
    btnClearSparam.style.display = 'none';
    setArmed(null);
    updatePortUI();
    syncLoad();
    refreshAll();
    commit();
  });

  [loadRIn, loadXIn].forEach(function (inp) {
    inp.addEventListener('input', function () { syncLoad(); refreshAll(); });
  });

  [sparamFminIn, sparamFmaxIn].forEach(function (inp) {
    inp.addEventListener('input', function () { refreshAll(); });
  });
  z0Input.addEventListener('input', function () { syncLoad(); refreshAll(); });
  [freqIn, freqUnit].forEach(function (inp) {
    inp.addEventListener('input', function () { syncLoad(); refreshAll(); });
    inp.addEventListener('change', function () { syncLoad(); refreshAll(); });
  });
  // a finished edit of any design field is one undo step (and updates the link)
  [loadRIn, loadXIn, z0Input, freqIn, freqUnit, sparamFminIn, sparamFmaxIn].forEach(function (inp) {
    inp.addEventListener('change', function () { commit(); });
  });
  loadModelSel.addEventListener('change', function () { refreshAll(); commit(); });
  [stubZcIn, stubEeffIn].forEach(function (inp) {
    inp.addEventListener('input', function () { refreshAll(); });
    inp.addEventListener('change', function () { refreshAll(); });
  });

  chkReadout.addEventListener('change', function () { if (!chkReadout.checked) readout.box.style.display = 'none'; });
  chkImped.addEventListener('change', function () { drawGrid(); renderOverlay(null); });
  chkAdmit.addEventListener('change', function () { drawGrid(); renderOverlay(null); });
  chkQ.addEventListener('change', function () { if (!chkQ.checked) clearQHot(); drawGrid(); renderOverlay(null); });
  qValIn.addEventListener('input', function () { if (chkQ.checked) { drawGrid(); renderOverlay(null); } });
  resSlider.addEventListener('input', function () {
    resLabel.textContent = RES_NAMES[parseInt(resSlider.value, 10) - 1];
    drawGrid(); renderOverlay(null);
  });

  let rt;
  window.addEventListener('resize', function () { 
    clearTimeout(rt); 
    rt = setTimeout(function() { resize(); if (typeof drawS11Plot === 'function') drawS11Plot(); }, 100); 
  });

  if (s11Canvas) {
    s11Canvas.addEventListener('wheel', function(e) {
      e.preventDefault();
      const zoomFactor = e.deltaY > 0 ? 1.1 : 0.9;
      const newMin = Math.min(-5, S.s11YMin * zoomFactor);
      S.s11YMin = Math.max(-200, newMin);
      drawS11Plot();
    });
  }
  if (s11Panel) {
    s11Panel.addEventListener('toggle', function() {
      if (s11Panel.open) drawS11Plot();
    });
  }

  // The chart and the S11 plot are sized by the layout, not just the window:
  // opening the Circuit or S11 panel shrinks the chart so the page still fits.
  // Redraw whenever either one's box changes size, once per frame at most.
  if (typeof ResizeObserver === 'function') {
    let lastChart = wrap.clientWidth, lastS11 = s11Canvas ? s11Canvas.clientWidth + 'x' + s11Canvas.clientHeight : '';
    let queued = false;
    const ro = new ResizeObserver(function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        if (wrap.clientWidth !== lastChart) { lastChart = wrap.clientWidth; resize(); }
        if (s11Canvas) {
          const s = s11Canvas.clientWidth + 'x' + s11Canvas.clientHeight;
          if (s !== lastS11) { lastS11 = s; drawS11Plot(); }
        }
      });
    });
    ro.observe(wrap);
    if (s11Canvas) ro.observe(s11Canvas);
  }
}
