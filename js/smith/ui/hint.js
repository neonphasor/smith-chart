// First-run tip in the parts toolbar. Shown until the user dismisses it or
// places their first part; remembered in localStorage.
import { btnDismissHint, firstRunHint } from './dom.js';

const KEY = 'smith-chart-hint-dismissed';

function remembered() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function initHint() {
  if (!firstRunHint) return;
  firstRunHint.classList.toggle('show', !remembered());
  btnDismissHint.addEventListener('click', dismissHint);
}

export function dismissHint() {
  if (!firstRunHint || !firstRunHint.classList.contains('show')) return;
  firstRunHint.classList.remove('show');
  try { localStorage.setItem(KEY, '1'); } catch { /* private mode: just hide it */ }
}
