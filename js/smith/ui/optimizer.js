// Matching optimizer panel: searches many topologies (L, Pi, T, ladders and,
// optionally, line and stub networks) for the widest band at a return-loss
// limit or the best worst-case return loss over a band, and lists the results
// best first. Like the L-network matcher it matches the current input point
// (the load plus whatever is already placed), so its parts are added after the
// existing ones. Hover or tap a result to preview it on the chart and the |S11|
// plot; Add places its parts as one undo step.
import { COMPONENTS } from '../rf/components.js';
import { FREQ_UNITS, engFmt } from '../rf/format.js';
import { bestPerTopology, buildTopologies, ladderStyle, optimizeTopology, rankResults, snapToSeries, topologyLabel } from '../rf/optimize.js';
import { commit } from './design.js';
import { moClose, moF1, moF2, moGoal, moLines, moLumped, moMax, moPanel, moResults, moRl, moRun, moStatus, moValues, moZcMax, moZcMin, stubEeffIn, tbOptimize } from './dom.js';
import { dismissHint } from './hint.js';
import { refreshAll, setArmed } from './interaction.js';
import { setMatcherOpen } from './matcher.js';
import { renderOverlay } from './overlay.js';
import { applyEntryAtFreq, compValue, getFreq, getLoadModel, getZ0, loadZAtFreq } from './params.js';
import { S } from './state.js';

const SHOW_MAX = 30;           // results listed in the "all variants" view
let showAll = false;           // false: the best of each topology; true: every useful variant
let run = null;                // { cancelled } while a search runs
let last = null;               // { key, goal, rlDb, results, fa, fb }
let selected = -1;             // result kept previewed (clicked / tapped)

export function optimizerOpen() { return !moPanel.hidden; }

export function setOptimizerOpen(open) {
  moPanel.hidden = !open;
  tbOptimize.classList.toggle('active', open);
  tbOptimize.setAttribute('aria-expanded', String(open));
  if (open) {
    setArmed(null);
    setMatcherOpen(false);
    fillBandDefaults(false);
    syncForm();
    renderOptimizer();
  } else {
    if (run) run.cancelled = true;
    selected = -1;
    if (S.matchPreview) S.matchPreview = null;
    S.optBand = null;
    renderOverlay(S.lastMouse);
  }
}

// F1/F2 default to ±10 % around the design frequency
function fillBandDefaults(force) {
  const f0 = getFreq();
  if (!(f0 > 0)) return;
  if (force || !(parseFloat(moF1.value) > 0)) moF1.value = +(f0 * 0.9 / 1e9).toPrecision(4);
  if (force || !(parseFloat(moF2.value) > 0)) moF2.value = +(f0 * 1.1 / 1e9).toPrecision(4);
}

function syncForm() {
  const band = moGoal.value === 'band';
  moPanel.querySelectorAll('.mo-for-band').forEach(function (e) { e.hidden = !band; });
  moPanel.querySelectorAll('.mo-for-widest').forEach(function (e) { e.hidden = band; });
  moPanel.querySelectorAll('.mo-for-lines').forEach(function (e) { e.hidden = !moLines.checked; });
  showTargetBand();
}

// Everything the results depend on: when it changes, they are out of date.
function inputsKey() {
  return JSON.stringify([getZ0(), getFreq(), getLoadModel(), S.load, S.activePort, S.sParamName, S.sParamData ? S.sParamData.length : 0, S.comps]);
}

function settings() {
  const f0 = getFreq();
  const rlDb = Math.abs(parseFloat(moRl.value)) || 10;
  const s = {
    goal: moGoal.value,
    rlDb: rlDb,
    rhoMax: Math.pow(10, -rlDb / 20),
    f1: parseFloat(moF1.value) * 1e9,
    f2: parseFloat(moF2.value) * 1e9,
    maxParts: parseInt(moMax.value, 10) || 4,
    series: moValues.value,
    lumped: moLumped.checked,
    lines: moLines.checked,
    zcMin: parseFloat(moZcMin.value) || 20,
    zcMax: parseFloat(moZcMax.value) || 120,
    f0: f0,
  };
  if (s.zcMax < s.zcMin) { const t = s.zcMax; s.zcMax = s.zcMin; s.zcMin = t; }
  return s;
}

// the band shown on the |S11| plot: the target band, or the selected result's
function showTargetBand() {
  if (!optimizerOpen()) { S.optBand = null; return; }
  const s = settings();
  if (s.goal === 'band' && s.f2 > s.f1) S.optBand = { fa: s.f1, fb: s.f2, db: null };
  else S.optBand = { fa: NaN, fb: NaN, db: -s.rlDb };
}

function problemFor(s) {
  const z0 = getZ0(), f0 = s.f0;
  const existing = S.comps.slice();
  let fMin = 0, fMax = 0;
  if (S.sParamData && S.sParamData.length) {
    fMin = S.sParamData[0].f;
    fMax = S.sParamData[S.sParamData.length - 1].f;
  }
  return {
    zStart: function (f) {
      let z = loadZAtFreq(f);
      for (let i = 0; i < existing.length; i++) z = applyEntryAtFreq(z, existing[i], f, f0);
      return z;
    },
    f0: f0, z0: z0, goal: s.goal, rhoMax: s.rhoMax, f1: s.f1, f2: s.f2,
    fMin: fMin, fMax: fMax, zcMin: s.zcMin, zcMax: s.zcMax,
    eeff: parseFloat(stubEeffIn.value) || 1, seed: 1,
  };
}

function setStatus(text) { moStatus.textContent = text; }

async function runSearch() {
  if (run) { run.cancelled = true; return; }
  const s = settings();
  if (!(s.f0 > 0)) { setStatus('Set a design frequency above 0 first.'); return; }
  if (s.goal === 'band' && !(s.f2 > s.f1 && s.f1 > 0)) { setStatus('F2 must be above F1.'); return; }
  if (s.goal === 'band' && !(s.f1 <= s.f0 && s.f0 <= s.f2)) { setStatus('The band must contain the design frequency.'); return; }
  if (!s.lumped && !s.lines) { setStatus('Pick at least one kind of network.'); return; }
  const problem = problemFor(s);
  if (problem.fMax > 0 && (s.f0 < problem.fMin || s.f0 > problem.fMax)) {
    setStatus('The design frequency is outside the Touchstone data.'); return;
  }
  const topos = buildTopologies({ maxParts: s.maxParts, lumped: s.lumped, lines: s.lines });
  const key = inputsKey();
  const me = { cancelled: false };
  run = me;
  selected = -1;
  S.matchPreview = null;
  moRun.textContent = 'Stop';
  const t0 = performance.now();
  const results = [], known = {};
  for (let i = 0; i < topos.length; i++) {
    if (me.cancelled) break;
    setStatus('Searching ' + (i + 1) + ' / ' + topos.length + '…');
    await new Promise(function (r) { setTimeout(r, 0); });   // let the page paint and take a Stop
    if (me.cancelled) break;
    let r = optimizeTopology(topos[i], problem, known);
    known[topos[i].key] = r;
    if (s.series && r.feasible !== false) r = snapToSeries(r, problem, s.series);
    results.push(r);
  }
  run = null;
  moRun.textContent = 'Run';
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  if (me.cancelled && !optimizerOpen()) return;
  last = { key: key, goal: s.goal, rlDb: s.rlDb, f0: s.f0, results: rankResults(results, s.goal), tried: results.length, of: topos.length, series: s.series };
  setStatus((me.cancelled ? 'Stopped after ' + results.length + ' of ' + topos.length : 'Tried ' + topos.length) + ' networks in ' + secs + ' s.');
  renderOptimizer();
}

// "L∥ 21.4 nH", "C 1.2 pF", "TL 0.125λ 70.7 Ω", "Open∥ 0.08λ 50 Ω" (∥ marks a shunt part)
function partText(p) {
  const c = COMPONENTS[p.id];
  const sh = c.type === 'shunt' ? '∥' : '';
  if (c.line || c.stub) {
    const what = c.line ? 'TL' : (c.term === 'open' ? 'Open' : 'Short');
    return what + sh + ' ' + compValue(c, p.dv, p).text.split(' · ')[0] + ' ' + p.zc.toFixed(1) + ' Ω';
  }
  return c.kind + sh + ' ' + compValue(c, p.dv, null).text;
}

function bandText(r, f0, rlDb) {
  if (!r.band) return 'never reaches ' + rlDb + ' dB RL';
  const lo = (r.band.loOpen ? '<' : '') + engFmt(r.band.flo, FREQ_UNITS);
  const hi = (r.band.hiOpen ? '>' : '') + engFmt(r.band.fhi, FREQ_UNITS);
  return lo + ' – ' + hi;
}

function dbText(rho) { return rho > 0 ? (20 * Math.log10(rho)).toFixed(1).replace('-', '−') + ' dB' : '−∞ dB'; }

export function renderOptimizer() {
  if (!optimizerOpen()) return;
  showTargetBand();
  moResults.innerHTML = '';
  if (!last) {
    const p = document.createElement('p');
    p.className = 'mo-note';
    p.textContent = 'Press Run to try every topology above and size its parts. ' +
      'Parts are added after the network you already have.';
    moResults.appendChild(p);
    return;
  }
  const stale = last.key !== inputsKey();
  moResults.classList.toggle('mo-results--stale', stale);
  if (stale) {
    const p = document.createElement('p');
    p.className = 'mo-note mo-note--warn';
    p.textContent = 'The design changed since this run. Run again for current results.';
    moResults.appendChild(p);
  }
  const f0 = last.f0;
  const head = document.createElement('div');
  head.className = 'mo-row mo-row--head';
  const band = last.goal === 'band';
  head.innerHTML = '<span>#</span><span>Network, parts from the load</span>' +
    '<span title="Fractional band around the design frequency where RL ≥ ' + last.rlDb + ' dB">BW</span>' +
    (band ? '<span title="Worst |S11| over the target band">Worst</span>' : '<span title="|S11| at the design frequency">at f₀</span>') + '<span></span>';
  moResults.appendChild(head);
  const okResults = last.results.filter(function (r) { return r.feasible; });
  const failed = last.results.length - okResults.length;
  const variants = okResults.filter(function (r) { return !r.redundant; });
  const list = showAll ? variants.slice(0, SHOW_MAX) : bestPerTopology(okResults);
  list.forEach(function (r, i) {
    const row = document.createElement('div');
    row.className = 'mo-row' + (i === selected ? ' mo-row--sel' : '') + (r.redundant ? ' mo-row--weak' : '');
    row.dataset.i = String(i);
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'mo-row__main';
    const pct = r.band ? ((r.band.loOpen || r.band.hiOpen) ? '>' : '') + (r.width * 100).toFixed(r.width < 0.1 ? 1 : 0) + '%' : '—';
    main.innerHTML = '<span class="mo-rank"></span><span class="mo-topo"></span><span class="mo-num mo-bw"></span><span class="mo-num mo-worst"></span>' +
      '<span class="mo-vals"></span><span class="mo-band"></span>';
    main.querySelector('.mo-rank').textContent = String(i + 1);
    const style2 = ladderStyle(r.parts.map(function (p) { return p.id; }));
    main.querySelector('.mo-topo').textContent = (r.name || r.topo.name) + (style2 ? ' · ' + style2 : '');
    main.querySelector('.mo-vals').textContent = r.parts.map(partText).join(' → ');
    main.title = (r.name || r.topo.name) + ': ' + topologyLabel(r.parts.map(function (p) { return p.id; })) + '\n' + r.parts.map(partText).join(' → ');
    main.querySelector('.mo-band').textContent = 'RL ≥ ' + last.rlDb + ' dB: ' + bandText(r, f0, last.rlDb) +
      (band ? ' · at f₀ ' + dbText(r.rhoF0) : '') + (r.snapped ? ' · ' + r.snapped + ' values' : '') +
      (r.redundant ? ' · no better than a network with fewer parts' : '');
    main.querySelector('.mo-bw').textContent = pct;
    main.querySelector('.mo-worst').textContent = dbText(band ? r.worst : r.rhoF0);
    main.addEventListener('mouseenter', function () { if (selected < 0) preview(r); });
    main.addEventListener('mouseleave', function () { if (selected < 0) preview(null); });
    main.addEventListener('click', function () {
      selected = selected === i ? -1 : i;
      preview(selected < 0 ? null : r);
      moResults.querySelectorAll('.mo-row').forEach(function (e) { e.classList.toggle('mo-row--sel', e.dataset.i === String(selected)); });
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'mo-row__add';
    add.textContent = 'Add';
    add.title = 'Add these parts to the network';
    add.addEventListener('click', function () { addResult(r); });
    row.appendChild(main);
    row.appendChild(add);
    moResults.appendChild(row);
  });
  if (!list.length) {
    const p = document.createElement('p');
    p.className = 'mo-note';
    p.textContent = 'No network was found.';
    moResults.appendChild(p);
  }
  const foot = document.createElement('p');
  foot.className = 'mo-note';
  foot.textContent = (showAll
    ? 'Every L/C choice of each topology, best first; ones that a smaller network matches are left out. '
    : 'The best L/C choice of each topology. ') +
    (failed > 0 ? failed + ' variants can’t reach ' + last.rlDb + ' dB RL anywhere. ' : '') +
    (last.goal === 'widest' ? 'Bands are grown around the design frequency. ' : '');
  const tog = document.createElement('button');
  tog.type = 'button';
  tog.className = 'mo-toggle';
  tog.textContent = showAll ? 'Show the best of each topology' : 'Show all ' + variants.length + ' useful variants';
  tog.addEventListener('click', function () { showAll = !showAll; selected = -1; preview(null); renderOptimizer(); });
  foot.appendChild(tog);
  moResults.appendChild(foot);
}

function preview(r) {
  S.matchPreview = r && last && last.key === inputsKey() ? r.parts : null;
  if (r && S.matchPreview) {
    S.optBand = last.goal === 'band'
      ? { fa: r.fa, fb: r.fb, db: r.worst > 0 ? 20 * Math.log10(r.worst) : null }
      : { fa: r.band ? r.band.flo : NaN, fb: r.band ? r.band.fhi : NaN, db: -last.rlDb };
  } else showTargetBand();
  renderOverlay(S.lastMouse);
}

function addResult(r) {
  if (!last || last.key !== inputsKey()) { setStatus('The design changed: run again first.'); return; }
  r.parts.forEach(function (p) { S.comps.push(Object.assign({}, p)); });
  S.matchPreview = null;
  selected = -1;
  dismissHint();
  setOptimizerOpen(false);
  refreshAll();
  commit();
}

export function bindOptimizer() {
  tbOptimize.addEventListener('click', function () { setOptimizerOpen(!optimizerOpen()); });
  moClose.addEventListener('click', function () { setOptimizerOpen(false); });
  moRun.addEventListener('click', runSearch);
  [moGoal, moLines, moRl, moF1, moF2].forEach(function (el) {
    el.addEventListener('change', function () { syncForm(); renderOverlay(S.lastMouse); });
  });
}
