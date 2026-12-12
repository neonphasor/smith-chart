// Touch input for the chart. Phones have no hover, no right button and no
// wheel, so this turns touches into the mouse events the rest of the page
// already understands, plus two gestures of its own:
//   one finger      = the mouse with its button held: drag a dot, slide an
//                     armed part along its circle and lift to place it, pan
//                     the chart, or tap a part to edit it
//   long press      = right-click (the chart menu, or a target circle's editor)
//   two fingers     = pinch to zoom and pan the chart
// A tap on empty chart leaves the readout showing the point that was tapped.
import { hoverCanvas, readout, wrap } from './dom.js';
import { clearQHot, clearTargetHot } from './interaction.js';
import { renderOverlay } from './overlay.js';
import { hideTip } from './readout.js';
import { S, V } from './state.js';
import { resize } from './view.js';

const LONG_PRESS_MS = 500;
const MOVE_SLOP = 8;          // px a finger may wander before a press becomes a drag

// Which kind of pointer the user is using right now. Page code reads
// S.touchInput (finger-sized hit areas, touch wording); CSS reads the class.
function setTouch(on) {
  S.touchInput = on;
  document.documentElement.classList.toggle('touch-ui', on);
}

function fire(type, x, y) {
  hoverCanvas.dispatchEvent(new MouseEvent(type, {
    clientX: x, clientY: y, button: 0, buttons: type === 'mouseup' ? 0 : 1,
    bubbles: type !== 'mouseenter' && type !== 'mouseleave', cancelable: true, view: window,
  }));
}

export function bindTouch() {
  setTouch(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  // A hybrid laptop can switch between mouse and finger at any time.
  document.addEventListener('pointerdown', function (e) {
    const on = e.pointerType === 'touch' || e.pointerType === 'pen';
    if (on !== S.touchInput) setTouch(on);
  }, true);

  let mode = null;            // 'one' | 'pinch' | 'menu' | 'done'
  let start = null;           // first finger: { x, y, moved }
  let last = null;            // last single-finger position
  let lpTimer = null;
  let pinch = null;

  function cancelLongPress() { if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; } }

  function hideInspect() {
    S.pointerOverCanvas = false;
    fire('mouseleave', 0, 0);
  }

  function longPress() {
    lpTimer = null;
    if (mode !== 'one' || start.moved) return;
    // drop the pan (or untouched circle grab) the press started; nothing moved
    S.dragging = null;
    mode = 'menu';
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch { /* not allowed */ } }
    hoverCanvas.dispatchEvent(new MouseEvent('contextmenu', {
      clientX: start.x, clientY: start.y, button: 2, bubbles: true, cancelable: true, view: window,
    }));
  }

  function startPinch(t0, t1) {
    const rect = hoverCanvas.getBoundingClientRect();
    const mx = (t0.clientX + t1.clientX) / 2 - rect.left;
    const my = (t0.clientY + t1.clientY) / 2 - rect.top;
    pinch = {
      dist: Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
      scale: S.zoomScale,
      gre: (mx - V.cx) / V.R,                    // Γ under the fingers stays under them
      gim: (V.cy - my) / V.R,
    };
  }

  function movePinch(t0, t1) {
    const rect = hoverCanvas.getBoundingClientRect();
    const mx = (t0.clientX + t1.clientX) / 2 - rect.left;
    const my = (t0.clientY + t1.clientY) / 2 - rect.top;
    const d = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
    S.zoomScale = Math.max(0.5, Math.min(50, pinch.scale * d / pinch.dist));
    const size = wrap.clientWidth;
    const newR = (size / 2 - 26) * S.zoomScale;  // same geometry as view.js resize()
    S.panX = mx - pinch.gre * newR - size / 2;
    S.panY = my + pinch.gim * newR - size / 2;
    resize();
  }

  hoverCanvas.addEventListener('touchstart', function (e) {
    e.preventDefault();                          // no scrolling, page zoom or emulated mouse events
    setTouch(true);
    if (e.touches.length === 1) {
      const t = e.touches[0];
      mode = 'one';
      start = { x: t.clientX, y: t.clientY, moved: false };
      last = { x: t.clientX, y: t.clientY };
      S.pointerOverCanvas = true;
      fire('mouseenter', t.clientX, t.clientY);
      fire('mousemove', t.clientX, t.clientY);
      fire('mousedown', t.clientX, t.clientY);
      // A long press opens the chart menu, except on a dot (that is a drag)
      // and while placing a part (the finger is choosing where).
      cancelLongPress();
      if (!S.armedId && !(S.dragging && (S.dragging.index != null || S.dragging.load)))
        lpTimer = setTimeout(longPress, LONG_PRESS_MS);
    } else if (e.touches.length === 2 && (mode === 'one' || mode === 'pinch')) {
      cancelLongPress();
      // A second finger turns the gesture into a pinch. A pan simply stops;
      // a dot or circle being dragged keeps what it got so far.
      if (S.dragging && S.dragging.pan) S.dragging = null;
      else if (S.dragging && last) fire('mouseup', last.x, last.y);
      mode = 'pinch';
      S.preview = null;
      clearQHot(); clearTargetHot(); hideTip();
      readout.box.style.display = 'none';
      startPinch(e.touches[0], e.touches[1]);
    }
  }, { passive: false });

  hoverCanvas.addEventListener('touchmove', function (e) {
    e.preventDefault();
    if (mode === 'one' && e.touches.length === 1) {
      const t = e.touches[0];
      last = { x: t.clientX, y: t.clientY };
      if (!start.moved && Math.hypot(t.clientX - start.x, t.clientY - start.y) > MOVE_SLOP) {
        start.moved = true;
        cancelLongPress();
      }
      fire('mousemove', t.clientX, t.clientY);
    } else if (mode === 'pinch' && e.touches.length >= 2) {
      movePinch(e.touches[0], e.touches[1]);
    }
  }, { passive: false });

  function end(e, cancelled) {
    e.preventDefault();
    cancelLongPress();
    if (e.touches.length > 0) {
      if (mode === 'pinch') mode = 'done';         // wait for every finger to lift
      return;
    }
    const was = mode;
    mode = null;
    if (was === 'one') {
      const p = last || start;
      const wasPan = !!(S.dragging && S.dragging.pan);
      fire('mouseup', p.x, p.y);
      if (!cancelled) fire('click', p.x, p.y);    // places an armed part, opens a tapped part's editor
      // A tap on empty chart keeps its readout up as an inspect point; after a
      // drag or a placement there is nothing left to show.
      const menuUp = document.getElementById('smith-context-menu').style.display === 'block';
      if (!menuUp && (cancelled || start.moved || !wasPan)) hideInspect();
      else if (!menuUp && !S.armedId) renderOverlay(S.lastMouse);   // the mouseup cleared it
    } else if (was === 'pinch' || was === 'done') {
      hideInspect();
    }
    // a tapped part's editor shows its own values: the readout would only cover the chart
    if (S.editIndex >= 0) readout.box.style.display = 'none';
    // 'menu': the long press opened the menu; leave it and its inspect point alone
  }
  hoverCanvas.addEventListener('touchend', function (e) { end(e, false); }, { passive: false });
  hoverCanvas.addEventListener('touchcancel', function (e) { end(e, true); }, { passive: false });
}
