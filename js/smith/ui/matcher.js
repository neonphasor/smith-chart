// Auto L-network matcher: lists every two-part L/C network that takes the
// current input point (the load plus whatever is already placed) to Z0 at the
// design frequency, with the −10 dB return-loss band each one gives. Hovering
// a solution previews it on the chart; clicking adds its parts to the network
// as one undo step.
import { zToG } from '../rf/complex.js';
import { COMPONENTS } from '../rf/components.js';
import { FREQ_UNITS, cplx, engFmt } from '../rf/format.js';
import { lNetworkStyle, lNetworks, matchBandwidth } from '../rf/match.js';
import { currentZ } from './chain.js';
import { commit } from './design.js';
import { lmatchPanel, tbLMatch } from './dom.js';
import { dismissHint } from './hint.js';
import { refreshAll, setArmed } from './interaction.js';
import { setOptimizerOpen } from './optimizer.js';
import { renderOverlay } from './overlay.js';
import { applyEntryAtFreq, compValue, getFreq, getZ0, loadZAtFreq } from './params.js';
import { S } from './state.js';

const RL_DB = -10;
const RL_TEXT = '−10 dB';
const RHO_MAX = Math.pow(10, RL_DB / 20);

export function matcherOpen() { return !lmatchPanel.hidden; }

export function setMatcherOpen(open) {
  lmatchPanel.hidden = !open;
  tbLMatch.classList.toggle('active', open);
  tbLMatch.setAttribute('aria-expanded', String(open));
  if (open) { setArmed(null); setOptimizerOpen(false); renderMatcher(); }
  else if (S.matchPreview) { S.matchPreview = null; renderOverlay(S.lastMouse); }
}

function shortName(id) {
  const c = COMPONENTS[id];
  return (c.type === 'series' ? 'Series ' : 'Shunt ') + c.kind;
}

// |Γ| of the whole chain (load, existing parts, then `extra`) at frequency f
function rhoWith(extra) {
  const f_d = getFreq();
  return function (f) {
    let z = loadZAtFreq(f);
    S.comps.concat(extra).forEach(function (e) { z = applyEntryAtFreq(z, e, f, f_d); });
    const g = zToG(z);
    return Math.hypot(g.re, g.im);
  };
}

function bandText(bw, f0) {
  if (!bw) return '';
  const lo = (bw.loOpen ? '<' : '') + engFmt(bw.flo, FREQ_UNITS);
  const hi = (bw.hiOpen ? '>' : '') + engFmt(bw.fhi, FREQ_UNITS);
  const pct = Math.round((bw.fhi - bw.flo) / f0 * 100);
  return RL_TEXT + ': ' + lo + ' – ' + hi + ' (' + (bw.loOpen || bw.hiOpen ? '>' : '') + pct + '%)';
}

export function renderMatcher() {
  if (!matcherOpen()) return;
  const z0 = getZ0(), f0 = getFreq(), z = currentZ();
  const g = zToG(z), rho = Math.hypot(g.re, g.im);
  lmatchPanel.innerHTML = '';

  const head = document.createElement('p');
  head.className = 'lm-head';
  const where = S.comps.length ? 'Z<sub>in</sub> of the network' : 'the load';
  head.innerHTML = 'Match ' + where + ' (' + cplx(z.re * z0, z.im * z0) + ' Ω) to Z<sub>0</sub> = ' + z0 + ' Ω' +
    (f0 > 0 ? ' at ' + engFmt(f0, FREQ_UNITS) : '') + '.';
  lmatchPanel.appendChild(head);

  const sols = lNetworks(z);
  if (!sols.length) {
    const p = document.createElement('p');
    p.className = 'lm-head';
    p.textContent = rho < 1e-6 ? 'Already matched.'
      : 'No L-network can match this point: it has no resistance (it sits on the edge of the chart or outside it).';
    lmatchPanel.appendChild(p);
    S.matchPreview = null;
    return;
  }

  sols.forEach(function (s) {
    s.bw = f0 > 0 ? matchBandwidth(rhoWith(s.parts), f0, RHO_MAX) : null;
    s.width = s.bw ? s.bw.fhi - s.bw.flo : 0;
  });
  // widest band first; ties keep the lNetworks order
  const order = sols.map(function (s, i) { return i; })
    .sort(function (a, b) { return (sols[b].width - sols[a].width) || (a - b); });

  const list = document.createElement('div');
  list.className = 'lm-sols';
  order.forEach(function (k, rank) {
    const s = sols[k];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lm-sol';
    btn.dataset.sol = String(k);
    const partsTxt = s.parts.map(function (p) {
      return shortName(p.id) + ' ' + compValue(COMPONENTS[p.id], p.dv, null).text;
    }).join(' → ');
    const meta = [lNetworkStyle(s.parts), bandText(s.bw, f0)].filter(Boolean).join(' · ');
    btn.innerHTML = '<span class="lm-sol__body"><span class="lm-sol__parts"></span>' +
      '<span class="lm-sol__meta" style="display:block"></span></span><span class="lm-sol__add">Add</span>';
    btn.querySelector('.lm-sol__parts').textContent = partsTxt;
    const metaEl = btn.querySelector('.lm-sol__meta');
    metaEl.textContent = meta;
    if (rank === 0 && sols.length > 1 && s.width > 0) {
      const best = document.createElement('span');
      best.className = 'lm-best';
      best.textContent = (meta ? ' · ' : '') + 'widest';
      metaEl.appendChild(best);
    }
    btn.addEventListener('mouseenter', function () { preview(s.parts); });
    btn.addEventListener('focus', function () { preview(s.parts); });
    btn.addEventListener('mouseleave', function () { preview(null); });
    btn.addEventListener('blur', function () { preview(null); });
    btn.addEventListener('click', function () { addSolution(s.parts); });
    list.appendChild(btn);
  });
  lmatchPanel.appendChild(list);

  const foot = document.createElement('p');
  foot.className = 'lm-head';
  foot.style.margin = '6px 0 0';
  foot.textContent = 'Parts are listed from the load side. ' +
    (S.touchInput ? 'Tap one to add it (Undo takes it back).' : 'Hover to preview, click to add.');
  lmatchPanel.appendChild(foot);
}

function preview(parts) {
  S.matchPreview = parts;
  renderOverlay(S.lastMouse);
}

function addSolution(parts) {
  parts.forEach(function (p) { S.comps.push({ id: p.id, dv: p.dv }); });
  S.matchPreview = null;
  dismissHint();
  setMatcherOpen(false);
  refreshAll();
  commit();
}

export function bindMatcher() {
  tbLMatch.addEventListener('click', function () { setMatcherOpen(!matcherOpen()); });
}
