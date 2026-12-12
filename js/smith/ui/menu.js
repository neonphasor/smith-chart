// The floating context menu: which of its sections is showing, where it sits,
// and closing it.
import { cmComponents, cmPartEdit, cmQEdit, cmTargetEdit, contextMenu } from './dom.js';
import { clearQHot, clearTargetHot, setTraceHot } from './interaction.js';
import { renderOverlay } from './overlay.js';
import { hideTip } from './readout.js';
import { S } from './state.js';

export function menuOpen() { return contextMenu.style.display === 'block'; }

// section: 'components' | 'target' | 'q' | 'part'
export function showMenuSection(section) {
  cmComponents.style.display = section === 'components' ? 'block' : 'none';
  cmTargetEdit.style.display = section === 'target' ? 'block' : 'none';
  cmQEdit.style.display = section === 'q' ? 'block' : 'none';
  cmPartEdit.style.display = section === 'part' ? 'block' : 'none';
}

export function showMenuAt(clientX, clientY) {
  contextMenu.style.display = 'block';
  // On a phone the menu is a sheet along the edge of the screen (see the CSS),
  // so it never lands under the finger or on top of the part being edited.
  contextMenu.classList.toggle('sheet', !!S.touchInput);
  if (S.touchInput) { contextMenu.style.left = contextMenu.style.top = ''; return; }
  contextMenu.style.left = clientX + 'px';
  contextMenu.style.top = clientY + 'px';
  // Keep it fully within the viewport (it also scrolls internally via
  // max-height + overflow-y in CSS, for when it's taller than the window).
  const menuRect = contextMenu.getBoundingClientRect();
  let left = clientX, top = clientY;
  if (left + menuRect.width > window.innerWidth) left = window.innerWidth - menuRect.width - 10;
  if (top + menuRect.height > window.innerHeight) top = window.innerHeight - menuRect.height - 10;
  contextMenu.style.left = Math.max(10, left) + 'px';
  contextMenu.style.top = Math.max(10, top) + 'px';
}

export function closeContextMenu() {
  const wasOpen = menuOpen();
  contextMenu.style.display = 'none';
  const wasEditing = S.editIndex >= 0;
  S.editIndex = -1;
  // The inspect visuals are frozen while the menu is open (see mouseleave).
  // Once it closes, drop them unless the cursor is genuinely back on the chart.
  if (wasOpen && !S.pointerOverCanvas) {
    S.lastMouse = null;
    clearQHot(); clearTargetHot(); setTraceHot(-1);
    renderOverlay(null); hideTip();
  } else if (wasEditing) {
    setTraceHot(-1);
    renderOverlay(S.lastMouse);
  }
}
