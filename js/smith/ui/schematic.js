// SVG schematic of the matching network and the Zin summary.

// ---------- Schematic ----------
import { zToG } from '../rf/complex.js';
import { COMPONENTS } from '../rf/components.js';
import { cplx, fmt, fmtN, fmtZc } from '../rf/format.js';
import { currentZ } from './chain.js';
import { btnReset, btnUndo, gctx, schematic, tbReset, tbUndo, zinEl } from './dom.js';
import { compValue, getZ0, stubTheta } from './params.js';
import { S, colorFor } from './state.js';
export function el(tag, attrs, children) {
  const NS = 'http://www.w3.org/2000/svg';
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  (children || []).forEach(function (c) { e.appendChild(c); });
  return e;
}
// horizontal symbol path (0,0)->(len,0), centered vertically on y=0
export function symbolPath(kind, len) {
  const m = 6;
  if (kind === 'R') {
    const z = 'M0,0 h' + m + ' l3,-6 l6,12 l6,-12 l6,12 l3,-6 h' + (len - m - 24);
    return z;
  }
  if (kind === 'C') {
    const g = 5, mid = len / 2;
    return 'M0,0 H' + (mid - g) + ' M' + (mid - g) + ',-7 V7 M' + (mid + g) + ',-7 V7 M' + (mid + g) + ',0 H' + len;
  }
  // L: three bumps
  const b = (len - 12) / 3;
  return 'M0,0 h6 a' + (b / 2) + ',' + (b / 2) + ' 0 0 1 ' + b + ',0 a' + (b / 2) + ',' + (b / 2) +
    ' 0 0 1 ' + b + ',0 a' + (b / 2) + ',' + (b / 2) + ' 0 0 1 ' + b + ',0 h6';
}

// compact schematic labels (kept short so cells never collide)
export function schLabels(comp, inst) {
  if (comp.line || comp.stub) {
    const th = comp.line ? inst.theta : stubTheta(comp, inst.dv, inst.zc);
    return ['Zc=' + fmtZc(inst.zc) + 'Ω', (th / (2 * Math.PI)).toFixed(3) + 'λ'];
  }
  return [compValue(comp, inst.dv, inst).text];
}

export function renderSchematic() {
  schematic.innerHTML = '';
  const railY = 46, gndY = 122, symLen = 40, leftPad = 34, rightPad = 20, baseSlot = 70;
  const z0 = getZ0();

  const order = [];                       // left(source) -> right(load), keep comps index
  for (let i = S.comps.length - 1; i >= 0; i--) order.push({ i: i, comp: COMPONENTS[S.comps[i].id], inst: S.comps[i] });
  order.forEach(function (o) { o.labels = schLabels(o.comp, o.inst); });
  const loadLbl = fmtN(S.load.re * z0) + (S.load.im >= 0 ? '+j' : '−j') + fmtN(Math.abs(S.load.im * z0)) + 'Ω';

  // size the slot to the widest label so nothing overlaps horizontally
  gctx.save(); gctx.font = '11px "JetBrains Mono", "Fira Code", monospace';
  let maxW = gctx.measureText(loadLbl).width;
  order.forEach(function (o) { o.labels.forEach(function (s) { maxW = Math.max(maxW, gctx.measureText(s).width); }); });
  gctx.restore();
  const slot = Math.max(baseSlot, Math.ceil(maxW) + 16);

  const labelY0 = gndY + 16, labelDY = 12, svgH = labelY0 + labelDY * 2 + 6;
  const cells = order.length + 1;
  const width = leftPad + cells * slot + rightPad;
  const svg = el('svg', { width: width, height: svgH, viewBox: '0 0 ' + width + ' ' + svgH });

  // ground rail + ground symbol + input terminal
  svg.appendChild(el('line', { x1: leftPad - 10, y1: gndY, x2: width - rightPad, y2: gndY, class: 'sch-wire' }));
  const gx = leftPad - 6;
  svg.appendChild(el('line', { x1: gx, y1: gndY, x2: gx, y2: gndY + 8, class: 'sch-wire' }));
  svg.appendChild(el('line', { x1: gx - 7, y1: gndY + 8, x2: gx + 7, y2: gndY + 8, class: 'sch-wire' }));
  svg.appendChild(el('line', { x1: gx - 4, y1: gndY + 11, x2: gx + 4, y2: gndY + 11, class: 'sch-wire' }));
  svg.appendChild(el('circle', { cx: leftPad - 12, cy: railY, r: 3, class: 'sch-wire' }));
  svg.appendChild(el('line', { x1: leftPad - 12, y1: railY, x2: leftPad, y2: railY, class: 'sch-wire' }));
  svg.appendChild(el('text', { x: leftPad - 16, y: railY - 8, class: 'sch-label' }, [txt('IN')]));

  // one <g> per component: highlight rect + coloured symbol + labels
  let x = leftPad;
  order.forEach(function (o) {
    const g = el('g', { class: 'sch-item', 'data-ci': o.i });
    const xc = x + slot / 2, col = colorFor(o.i), s = x + (slot - symLen) / 2;
    g.appendChild(el('rect', { x: x + 1, y: railY - 26, width: slot - 2, height: (labelY0 + labelDY * 2) - (railY - 26), rx: 5, fill: col, class: 'sch-hilite' }));

    if (o.comp.line) {
      g.appendChild(el('line', { x1: x, y1: railY, x2: s, y2: railY, class: 'sch-wire' }));
      tlBox(g, s, railY, symLen, col);
      g.appendChild(el('line', { x1: s + symLen, y1: railY, x2: x + slot, y2: railY, class: 'sch-wire' }));
    } else if (o.comp.stub && o.comp.type === 'shunt') {
      g.appendChild(el('line', { x1: x, y1: railY, x2: x + slot, y2: railY, class: 'sch-wire' }));
      g.appendChild(el('circle', { cx: xc, cy: railY, r: 2.5, class: 'sch-wire', fill: 'currentColor' }));
      g.appendChild(el('line', { x1: xc, y1: railY, x2: xc, y2: railY + 10, class: 'sch-wire' }));
      const bot = railY + 44;
      g.appendChild(el('line', { x1: xc - 4, y1: railY + 10, x2: xc - 4, y2: bot, stroke: col, class: 'sch-comp' }));
      g.appendChild(el('line', { x1: xc + 4, y1: railY + 10, x2: xc + 4, y2: bot, stroke: col, class: 'sch-comp' }));
      termSymbol(g, xc, bot, o.comp.term, +1);
    } else if (o.comp.stub) {
      // series stub: inline twin-line body (like a through line) capped
      // with an open/short glyph above it to show it's a dead-end stub.
      g.appendChild(el('line', { x1: x, y1: railY, x2: s, y2: railY, class: 'sch-wire' }));
      tlBox(g, s, railY, symLen, col);
      termSymbol(g, s + symLen / 2, railY - 4, o.comp.term, -1);
      g.appendChild(el('line', { x1: s + symLen, y1: railY, x2: x + slot, y2: railY, class: 'sch-wire' }));
    } else if (o.comp.type === 'series') {
      g.appendChild(el('line', { x1: x, y1: railY, x2: s, y2: railY, class: 'sch-wire' }));
      g.appendChild(el('path', { d: symbolPath(o.comp.kind, symLen), stroke: col, class: 'sch-comp', transform: 'translate(' + s + ',' + railY + ')' }));
      g.appendChild(el('line', { x1: s + symLen, y1: railY, x2: x + slot, y2: railY, class: 'sch-wire' }));
    } else {
      g.appendChild(el('line', { x1: x, y1: railY, x2: x + slot, y2: railY, class: 'sch-wire' }));
      g.appendChild(el('circle', { cx: xc, cy: railY, r: 2.5, class: 'sch-wire', fill: 'currentColor' }));
      const top = railY + 12;
      g.appendChild(el('line', { x1: xc, y1: railY, x2: xc, y2: top, class: 'sch-wire' }));
      g.appendChild(el('path', { d: symbolPath(o.comp.kind, symLen), stroke: col, class: 'sch-comp', transform: 'translate(' + xc + ',' + top + ') rotate(90)' }));
      g.appendChild(el('line', { x1: xc, y1: top + symLen, x2: xc, y2: gndY, class: 'sch-wire' }));
    }
    o.labels.forEach(function (str, k) {
      g.appendChild(el('text', { x: xc, y: labelY0 + k * labelDY, 'text-anchor': 'middle', class: 'sch-label' + (k === 0 ? ' sch-label--val' : '') }, [txt(str)]));
    });
    svg.appendChild(g);
    x += slot;
  });

  // Load cell (shunt box to ground)
  const lg = el('g', { class: 'sch-item', 'data-ci': 'load' });
  const lx = x + slot / 2;
  lg.appendChild(el('line', { x1: x, y1: railY, x2: lx, y2: railY, class: 'sch-wire' }));
  lg.appendChild(el('line', { x1: lx, y1: railY, x2: lx, y2: railY + 12, class: 'sch-wire' }));
  lg.appendChild(el('rect', { x: lx - 14, y: railY + 12, width: 28, height: 32, rx: 3, class: 'sch-load' }));
  lg.appendChild(el('line', { x1: lx, y1: railY + 44, x2: lx, y2: gndY, class: 'sch-wire' }));
  const loadName = (S.sParamData && S.sParamNumPorts > 1) ? 'P' + (S.activePort + 1) : 'Z_L';
  lg.appendChild(el('text', { x: lx, y: railY + 32, 'text-anchor': 'middle', class: 'sch-load-lbl' }, [txt(loadName)]));
  lg.appendChild(el('text', { x: lx, y: labelY0, 'text-anchor': 'middle', class: 'sch-load-lbl' }, [txt(loadLbl)]));
  svg.appendChild(lg);

  schematic.appendChild(svg);
  if (S.traceHotIndex >= 0) setSchematicHot(S.traceHotIndex);
}
// inline double-line transmission-line body from (s,y)..(s+len,y)
export function tlBox(g, s, y, len, col) {
  g.appendChild(el('line', { x1: s, y1: y - 4, x2: s + len, y2: y - 4, stroke: col, class: 'sch-comp' }));
  g.appendChild(el('line', { x1: s, y1: y + 4, x2: s + len, y2: y + 4, stroke: col, class: 'sch-comp' }));
  g.appendChild(el('line', { x1: s, y1: y - 4, x2: s, y2: y + 4, stroke: col, class: 'sch-comp' }));
  g.appendChild(el('line', { x1: s + len, y1: y - 4, x2: s + len, y2: y + 4, stroke: col, class: 'sch-comp' }));
}
export function setSchematicHot(index) {
  const items = schematic.querySelectorAll('.sch-item');
  for (let i = 0; i < items.length; i++) {
    items[i].classList.toggle('sch-item--hot', items[i].getAttribute('data-ci') === String(index));
  }
}
export function txt(s) { return document.createTextNode(s); }

// termination glyph at (x,y); dir = +1 extends downward, -1 upward
export function termSymbol(svg, x, y, term, dir) {
  if (term === 'open') {
    svg.appendChild(el('circle', { cx: x, cy: y + dir * 4, r: 3, class: 'sch-wire', fill: 'none' }));
  } else {
    [[8, 0], [5, 3], [2, 6]].forEach(function (b) {
      svg.appendChild(el('line', { x1: x - b[0], y1: y + dir * b[1], x2: x + b[0], y2: y + dir * b[1], class: 'sch-wire' }));
    });
  }
}

// ---------- Input impedance summary ----------
export function renderCircuitInfo() {
  const z0 = getZ0();
  const zin = currentZ();
  const g = zToG(zin);
  const rho = Math.hypot(g.re, g.im);
  const vswr = rho >= 1 ? Infinity : (1 + rho) / (1 - rho);
  zinEl.innerHTML =
    '<div>Z<sub>in</sub> = <span class="big">' + cplx(zin.re * z0, zin.im * z0) + ' Ω</span></div>' +
    '<div style="color:var(--text-secondary); margin-top:4px;">z = ' + cplx(zin.re, zin.im) +
    ' &nbsp;·&nbsp; VSWR ' + (isFinite(vswr) ? fmt(vswr) + ':1' : '∞:1') + '</div>';

  btnUndo.disabled = tbUndo.disabled = S.comps.length === 0;
  btnReset.disabled = tbReset.disabled = S.comps.length === 0;
}
