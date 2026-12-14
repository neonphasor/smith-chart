// A scripted session that drives the whole app through the real UI: it places
// every component type, drags nodes, marks target circles, zooms, imports
// Touchstone files, switches ports and exports S1P/S2P files. After each step
// it records what the user would see.
//
// The same scenario serves two purposes:
//   - test/e2e/app.spec.js compares the text observations (readouts, schematic,
//     exported files) against a committed golden file, in CI.
//   - test/e2e/compare.js runs it against two copies of the app and also
//     compares canvas pixels, to prove a refactor changed nothing visible.

import crypto from 'node:crypto';

export const VIEWPORT = { width: 1280, height: 1000 };

// Deterministic synthetic Touchstone files (generated, so no fixtures to rot).
function synthS2P() {
  const lines = ['! synthetic 2-port, RI', '# GHz S RI R 50'];
  for (let i = 0; i <= 40; i++) {
    const f = 0.5 + i * 0.1;                       // 0.5 .. 4.5 GHz
    const a = -1.1 * f, m1 = 0.6 + 0.05 * Math.sin(f), m2 = 0.4 + 0.1 * Math.cos(2 * f);
    const s11 = [m1 * Math.cos(a), m1 * Math.sin(a)];
    const s22 = [m2 * Math.cos(-0.7 * f + 1), m2 * Math.sin(-0.7 * f + 1)];
    const s21 = [0.5 * Math.cos(-2 * f), 0.5 * Math.sin(-2 * f)];
    lines.push([f.toFixed(3), ...s11, ...s21, ...s21, ...s22].map(function (v) {
      return typeof v === 'number' ? v.toFixed(6) : v;
    }).join(' '));
  }
  return lines.join('\n') + '\n';
}
function synthS3P() {
  // dB/angle format, 3 ports, Touchstone v1 wrapping (one matrix row per line)
  const lines = ['! synthetic 3-port, DB', '# MHz S DB R 75'];
  for (let i = 0; i <= 20; i++) {
    const f = 800 + i * 50;
    const row = function (k) {
      const out = [];
      for (let j = 0; j < 3; j++) {
        const db = k === j ? -3 - 0.2 * i - k : -20 - j;
        const ang = (k === j ? -40 - 6 * i + 30 * k : 90 - 10 * j);
        out.push(db.toFixed(3), ang.toFixed(3));
      }
      return out.join(' ');
    };
    lines.push(f + ' ' + row(0));
    lines.push(row(1));
    lines.push(row(2));
  }
  return lines.join('\n') + '\n';
}
function synthS1P() {
  const lines = ['! synthetic 1-port, MA', '# Hz S MA R 50'];
  for (let i = 0; i <= 30; i++) {
    const f = 1e9 + i * 1e8;
    lines.push(f + ' ' + (0.3 + 0.01 * i).toFixed(4) + ' ' + (-30 - 5 * i).toFixed(2));
  }
  return lines.join('\n') + '\n';
}

function hash(s) { return crypto.createHash('sha256').update(s).digest('hex').slice(0, 16); }

export async function runScenario(page, baseURL) {
  const obs = [];          // text observations (stable across machines)
  const pixels = [];       // canvas pixel hashes (stable on one machine/browser)
  const exportsSeen = [];

  // Fonts come from Google Fonts; block them so text metrics don't depend on
  // the network. Everything falls back to local fonts deterministically.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, function (r) { return r.abort(); });

  // Capture downloads: the app builds a Blob and clicks a temporary <a>.
  await page.addInitScript(function () {
    window.__exports = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      const p = blob.text().then(function (t) { window.__exports.push(t); });
      window.__pendingExports = (window.__pendingExports || []).concat([p]);
      return orig.call(URL, blob);
    };
    HTMLAnchorElement.prototype.click = function () {};   // don't navigate/download
    window.alert = function (m) { window.__alerts = (window.__alerts || []).concat([String(m)]); };
  });

  await page.goto(baseURL);
  // The page fades in with a CSS transform animation, which moves the chart
  // while it plays. Turn animations off so pointer positions are exact.
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  await page.waitForFunction(function () {
    const c = document.getElementById('grid-canvas');
    return c && c.width > 0;
  });

  // Γ → client coordinates using the chart's current (unzoomed) geometry.
  async function chartBox() {
    await page.evaluate(function () { window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); });   // chart sits at the top
    return page.locator('#hover-canvas').boundingBox();
  }
  async function at(gre, gim) {
    const b = await chartBox();
    const size = b.width, R = size / 2 - 26;
    return { x: b.x + size / 2 + gre * R, y: b.y + size / 2 - gim * R };
  }
  // Open a collapsible panel. A click on its summary would close it again
  // where the layout shows it open from the start.
  async function openPanel(id) {
    await page.evaluate(function (id) {
      const d = document.getElementById(id);
      if (!d.open) d.open = true;
      d.dispatchEvent(new Event('toggle'));
    }, id);
  }
  async function move(gre, gim) { const p = await at(gre, gim); await page.mouse.move(p.x, p.y); }
  async function rightClick(gre, gim) {
    const p = await at(gre, gim);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y, { button: 'right' });
  }
  // top-left pixel of the canvas: far outside every circle at any zoom, so a
  // right-click there always opens the component palette
  async function rightClickCorner() {
    const b = await chartBox();
    await page.mouse.move(b.x + 3, b.y + 3);
    await page.mouse.click(b.x + 3, b.y + 3, { button: 'right' });
    if (process.env.DEBUG_SCENARIO) console.log('corner', JSON.stringify(b), await page.evaluate(function (p) {
      const e = document.elementFromPoint(p.x, p.y);
      const m = document.getElementById('smith-context-menu');
      return (e && (e.id || e.tagName)) + ' menu=' + m.style.display + ' comps=' + document.getElementById('cm-components').style.display + ' scrollY=' + window.scrollY;
    }, { x: b.x + 3, y: b.y + 3 }));
  }
  async function frame() {
    await page.evaluate(function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); });
  }

  // `extra` adds fields to this one observation only, so steps that existed
  // before keep the same shape (compare.js diffs them against older copies).
  async function snap(name, extra) {
    if (process.env.DEBUG_SCENARIO) console.log('step:', name);
    await frame();
    const o = await page.evaluate(function () {
      function vis(id) { const e = document.getElementById(id); return e && getComputedStyle(e).display !== 'none'; }
      // textContent, not innerText: the circuit panel is a collapsed <details>
      function txt(id) { const e = document.getElementById(id); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }
      const val = function (id) { return document.getElementById(id).value; };
      return {
        zin: txt('zin-summary'),
        schematic: document.getElementById('schematic').innerHTML,
        armHint: vis('arm-hint') ? document.getElementById('arm-hint').innerHTML : null,
        // innerText: hidden rows (f, z/y when a grid is off) keep stale text
        readout: vis('hover-readout') ? document.getElementById('hover-readout').innerText.replace(/\s+/g, ' ').trim() : null,
        tip: vis('zc-tip') ? document.getElementById('zc-tip').innerHTML : null,
        menu: vis('smith-context-menu'),
        inputs: {
          loadR: val('load-r'), loadX: val('load-x'), loadDisabled: document.getElementById('load-r').disabled,
          freq: val('freq'), qval: val('opt-qval'), port: val('sparam-port'),
        },
        undoDisabled: document.getElementById('btn-undo').disabled,
        alerts: window.__alerts || [],
      };
    });
    const px = await page.evaluate(function () {
      function d(id) { const c = document.getElementById(id); return c ? c.toDataURL() : ''; }
      return { grid: d('grid-canvas'), hover: d('hover-canvas'), s11: d('s11-canvas') };
    });
    o.schematic = hash(o.schematic);     // keep the golden file small
    if (extra) Object.assign(o, await page.evaluate(extra));
    obs.push({ step: name, ...o });
    pixels.push({ step: name, grid: hash(px.grid), hover: hash(px.hover), s11: hash(px.s11) });
  }

  async function exportBoth(name) {
    await page.click('#btn-export-s1p');
    await page.click('#btn-export-s2p');
    const files = await page.evaluate(async function () {
      await Promise.all(window.__pendingExports || []);
      const out = window.__exports.slice();
      window.__exports.length = 0; window.__pendingExports = [];
      return out;
    });
    // drop the timestamp comment line, which differs on every run
    const clean = files.map(function (t) { return t.split('\n').filter(function (l) { return !/^! \d{4}-/.test(l); }).join('\n'); });
    exportsSeen.push({ step: name, s1p: clean[0], s2p: clean[1] });
    obs.push({ step: name + ':exports', s1p: hash(clean[0]), s2p: hash(clean[1]) });
  }

  // Arm `comp` from the palette and click it into place. Lumped parts can only
  // move one way along their circle, so try the given point first and then a
  // ring of fallbacks until the preview shows a non-zero change.
  const FALLBACKS = [[0, -0.6], [0.6, 0], [0, 0.6], [-0.6, 0], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4], [-0.4, -0.4],
    [-0.95, -0.15], [-0.95, 0.15], [-0.75, -0.6], [-0.75, 0.6], [0.9, -0.3], [0.9, 0.3]];
  async function place(comp, gre, gim) {
    await rightClickCorner();
    await page.click('#smith-context-menu [data-comp="' + comp + '"]');
    let target = [gre, gim];
    for (const cand of [[gre, gim]].concat(FALLBACKS)) {
      await move(cand[0], cand[1]);
      await frame();
      const hint = await page.locator('#arm-hint').innerText();
      target = cand;
      if (!/[+−]0\.0000/.test(hint)) break;
    }
    await snap('armed ' + comp);
    const p = await at(target[0], target[1]);
    await page.mouse.click(p.x, p.y);
    // Nudge the pointer so the post-click redraw always comes from a mousemove
    // (otherwise it races the click handler's own redraw).
    await page.mouse.move(p.x + 1, p.y);
    await snap('placed ' + comp);
  }

  // ---- 1. initial state and hover readout ----
  await snap('init');
  await move(0.3, 0.2);
  await snap('hover inside');
  await move(1.2, 0.0);
  await snap('hover outside unit circle');

  // ---- 2. place every component type ----
  await place('sL', -0.2, -0.3);
  await place('pC', 0.1, 0.2);
  await place('line', 0.3, -0.4);
  await place('tps', -0.3, 0.1);
  await place('tso', 0.2, 0.3);
  await place('sC', 0.0, -0.5);
  await place('pL', -0.4, -0.2);
  await place('sR', 0.4, 0.1);
  await place('pR', -0.5, 0.0);
  await place('tpo', 0.1, -0.1);
  await place('tss', -0.1, 0.4);
  await exportBoth('ten components');

  // armed then cancelled with Escape
  await rightClickCorner();
  await page.click('#smith-context-menu [data-comp="sL"]');
  await move(0.2, 0.2);
  await page.keyboard.press('Escape');
  await snap('escape cancels arm');

  // ---- 3. drag the load node ----
  const load = await page.evaluate(function () {
    const r = parseFloat(document.getElementById('load-r').value), x = parseFloat(document.getElementById('load-x').value);
    const z0 = parseFloat(document.getElementById('opt-z0').value);
    const zr = r / z0, zi = x / z0, d = (zr + 1) * (zr + 1) + zi * zi;
    return { re: (zr * zr - 1 + zi * zi) / d, im: (2 * zi) / d };
  });
  {
    const p = await at(load.re, load.im);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await move(0.1, -0.3);
    await move(0.15, -0.35);
    await snap('dragging load');
    await page.mouse.up();
    await snap('load dropped');
  }
  await exportBoth('after load drag');

  // ---- 4. display options ----
  await openPanel('display-options');
  await page.check('#opt-admittance');
  await snap('admittance on');
  await page.check('#opt-q');
  await page.locator('#opt-resolution').fill('5');
  await snap('Q circles + dense grid');
  await page.uncheck('#opt-impedance');
  await move(0.25, -0.25);
  await snap('impedance off hover');
  await page.check('#opt-impedance');
  await page.uncheck('#opt-readout');
  await move(0.2, 0.2);
  await snap('readout off');
  await page.check('#opt-readout');

  // ---- 5. matching-target circles ----
  await rightClick(0.3, 0.1);
  await page.click('#btn-mark-target');
  await snap('target marked');
  {
    const rho = Math.hypot(0.3, 0.1);
    await rightClick(rho, 0);                      // right-click on the circle → editor
    await snap('target editor');
    await page.locator('#tgt-rl').fill('-15');
    await snap('target RL -15');
    await page.locator('#tgt-vswr').fill('1.5');
    await snap('target VSWR 1.5');
    await page.click('#btn-target-close');
  }
  await rightClick(-0.5, -0.5);
  await page.click('#btn-mark-target');
  await snap('second target');

  // ---- 6. zoom, pan, reset view ----
  {
    const p = await at(0.2, 0.1);
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(0, -300);
    await page.mouse.wheel(0, -300);
    await snap('zoomed in');
    const q = await at(0.95, -0.95);
    await page.mouse.move(q.x, q.y);
    await page.mouse.down();
    await page.mouse.move(q.x - 60, q.y - 40);
    await page.mouse.up();
    await snap('panned');
    await rightClickCorner();
    await page.click('#btn-reset-view');
    await snap('view reset');
  }

  // ---- 7. undo and parameters ----
  await rightClickCorner();
  await page.click('#btn-undo');
  await snap('undo');
  await page.locator('#opt-z0').fill('75');
  await snap('z0 75');
  await page.locator('#freq').fill('1.5');
  await page.selectOption('#freq-unit', '1e6');
  await snap('1.5 MHz');
  await page.locator('#sparam-fmin').fill('0.001');
  await page.locator('#sparam-fmax').fill('0.003');
  await exportBoth('MHz design, kHz-range sweep');
  await page.locator('#freq').fill('2');
  await page.selectOption('#freq-unit', '1e9');
  await page.locator('#opt-z0').fill('50');
  await page.locator('#sparam-fmin').fill('0');
  await page.locator('#sparam-fmax').fill('10');
  await page.locator('#load-r').fill('30');
  await page.locator('#load-x').fill('40');
  await snap('load typed');
  await rightClickCorner();
  await page.click('#btn-reset');
  await snap('reset network');

  // ---- 8. S11 plot ----
  await place('sC', 0.1, -0.1);
  await openPanel('s11-panel');
  await snap('s11 panel open');
  {
    await page.locator('#s11-canvas').scrollIntoViewIfNeeded();
    const b = await page.locator('#s11-canvas').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.wheel(0, 200);
    await snap('s11 zoomed');
  }

  // ---- 9. Touchstone import (2-port, RI) ----
  await page.setInputFiles('#sparam-file', { name: 'amp.s2p', mimeType: 'text/plain', buffer: Buffer.from(synthS2P()) });
  await snap('s2p loaded');
  await move(0.0, 0.0);
  await snap('s2p hover centre');
  // hover along the imported trace to read frequency
  {
    const pts = [[0.5, 0.3], [-0.3, 0.5], [0.0, -0.6], [0.6, -0.2]];
    for (const [a, b] of pts) { await move(a, b); await snap('trace hover ' + a + ',' + b); }
  }

  // drag the load marker: walks the design frequency along the trace
  {
    const lg = await page.evaluate(function () {
      const r = parseFloat(document.getElementById('load-r').value), x = parseFloat(document.getElementById('load-x').value);
      const zr = r / 50, zi = x / 50, d = (zr + 1) * (zr + 1) + zi * zi;
      return { re: (zr * zr - 1 + zi * zi) / d, im: (2 * zi) / d };
    });
    const p = await at(lg.re, lg.im);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await move(lg.re - 0.1, lg.im + 0.1);
    await move(lg.re - 0.2, lg.im + 0.15);
    await snap('dragging load along trace');
    await page.mouse.up();
    await snap('design freq moved');
  }

  await place('pC', 0.2, 0.4);
  await place('sL', -0.2, 0.0);
  await exportBoth('s2p port 1');
  await page.selectOption('#sparam-port', '1');
  await snap('port 2 selected');
  await place('line', 0.4, 0.2);
  await exportBoth('s2p port 2');
  await page.selectOption('#sparam-port', '0');
  await snap('back to port 1');
  await page.locator('#sparam-fmin').fill('1');
  await page.locator('#sparam-fmax').fill('3');
  await snap('trace limited 1-3 GHz');
  await exportBoth('s2p port 1 limited');

  // ---- 10. 3-port (dB, MHz, 75 Ω) and 1-port (MA, Hz) ----
  await page.setInputFiles('#sparam-file', { name: 'coupler.s3p', mimeType: 'text/plain', buffer: Buffer.from(synthS3P()) });
  await page.locator('#freq').fill('1');
  await page.locator('#sparam-fmin').fill('0.5');
  await page.locator('#sparam-fmax').fill('2');
  await snap('s3p loaded');
  await page.selectOption('#sparam-port', '2');
  await place('pL', 0.3, 0.3);
  await exportBoth('s3p port 3');

  await page.setInputFiles('#sparam-file', { name: 'ant.s1p', mimeType: 'text/plain', buffer: Buffer.from(synthS1P()) });
  await page.locator('#freq').fill('2');
  await page.locator('#sparam-fmin').fill('0');
  await page.locator('#sparam-fmax').fill('10');
  await snap('s1p loaded');
  await place('tps', 0.0, 0.3);
  await exportBoth('s1p matched');

  // a file that can't be parsed shows an alert and leaves state alone
  await page.setInputFiles('#sparam-file', { name: 'junk.txt', mimeType: 'text/plain', buffer: Buffer.from('hello world\n') });
  await snap('junk file');

  await page.click('#btn-clear-sparam');
  await snap('s-params cleared');

  // ---- 11. added with the 0 Hz / Zc-scroll / Touchstone fixes ----
  const warningInfo = function () {
    const w = document.getElementById('sparam-warning');
    return { warning: w && getComputedStyle(w).display !== 'none' ? w.textContent : null };
  };
  // wheel over the chart while a line is armed changes its Zc instead of zooming
  await rightClickCorner();
  await page.click('#smith-context-menu [data-comp="line"]');
  await move(0.3, -0.2);
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await snap('wheel while line armed', function () { return { stubZc: document.getElementById('stub-zc').value }; });
  await page.keyboard.press('Escape');

  // design frequency outside the imported file's range shows a warning
  await page.setInputFiles('#sparam-file', { name: 'amp.s2p', mimeType: 'text/plain', buffer: Buffer.from(synthS2P()) });
  await page.locator('#freq').fill('2');
  await snap('design freq inside file range', warningInfo);
  await page.locator('#freq').fill('6');
  await snap('design freq above file range', warningInfo);
  await page.click('#btn-clear-sparam');
  await snap('warning cleared with file', warningInfo);
  await page.locator('#freq').fill('2');

  // amplifier .s2p with a noise block, a Z-parameter .s1p, and an H-parameter file
  const noisy = synthS2P() + '! noise\n0.5 0.6 0.3 40 0.2\n1.0 0.7 0.3 50 0.2\n';
  await page.setInputFiles('#sparam-file', { name: 'lna.s2p', mimeType: 'text/plain', buffer: Buffer.from(noisy) });
  await snap('s2p with noise block');
  await page.setInputFiles('#sparam-file', { name: 'zload.s1p', mimeType: 'text/plain', buffer: Buffer.from('# GHz Z RI R 50\n1 2 0\n3 2 0\n') });
  await snap('Z-parameter file');
  await page.setInputFiles('#sparam-file', { name: 'h.s2p', mimeType: 'text/plain', buffer: Buffer.from('# GHz H RI R 50\n1 1 0 1 0 1 0 1 0\n') });
  await snap('H-parameter file');
  await page.click('#btn-clear-sparam');

  // wheel over a grabbed constant-Q circle changes Q (Q circles are still on)
  await move(0.05, 0.3);
  await move(0, Math.SQRT2 - 1);                    // apex of the Q = 1 circle
  await page.waitForTimeout(800);                   // hover dwell (500 ms) grabs it
  await page.mouse.wheel(0, -100);
  await snap('wheel on grabbed Q circle');

  // ---- 12. parts toolbar and first-run hint ----
  // Feature-detected, so compare.js can still run this scenario against an
  // older copy of the app that has no toolbar (it records one marker step).
  if (await page.locator('#parts-toolbar').count() === 0) {
    obs.push({ step: 'parts toolbar: not present in this version' });
  } else {
    const uiInfo = function () {
      const hint = document.getElementById('first-run-hint');
      const pressed = Array.from(document.querySelectorAll('#parts-toolbar .comp-btn[aria-pressed="true"]')).map(function (b) { return b.dataset.comp; });
      return {
        hintShown: !!hint && getComputedStyle(hint).display !== 'none',
        tbUndoDisabled: document.getElementById('tb-undo').disabled,
        tbResetDisabled: document.getElementById('tb-reset').disabled,
        pressed: pressed,
      };
    };
    await page.evaluate(function () { localStorage.clear(); });
    await page.goto(baseURL);   // not reload(): that would keep the design saved in the URL
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    await snap('fresh visit', uiInfo);
    await page.click('#btn-dismiss-hint');
    await snap('hint dismissed', uiInfo);
    await page.goto(baseURL);   // not reload(): that would keep the design saved in the URL
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    await snap('reload after dismissing', uiInfo);

    // place parts from the toolbar, no right-click involved
    await page.click('#parts-toolbar [data-comp="sL"]');
    await move(-0.2, -0.2);
    await snap('toolbar armed sL', uiInfo);
    {
      const p = await at(-0.2, -0.2);
      await page.mouse.click(p.x, p.y);
      await page.mouse.move(p.x + 1, p.y);
    }
    await snap('toolbar placed sL', uiInfo);
    await page.click('#parts-toolbar [data-comp="tps"]');
    await page.click('#parts-toolbar [data-comp="tps"]');      // second click disarms
    await snap('toolbar toggled off', uiInfo);
    await page.click('#parts-toolbar [data-comp="pC"]');
    for (const cand of [[0.3, -0.5], [0.5, -0.2], [0, -0.7]]) { await move(cand[0], cand[1]); }
    {
      const p = await at(0, -0.7);
      await page.mouse.click(p.x, p.y);
      await page.mouse.move(p.x + 1, p.y);
    }
    await snap('toolbar placed pC', uiInfo);
    await page.click('#tb-undo');
    await snap('toolbar undo', uiInfo);
    await page.click('#tb-reset');
    await snap('toolbar reset', uiInfo);

    // a first-time visitor's hint also goes away once they place a part
    await page.evaluate(function () { localStorage.clear(); });
    await page.goto(baseURL);   // not reload(): that would keep the design saved in the URL
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    await page.click('#parts-toolbar [data-comp="sR"]');
    {
      const p = await at(0.5, -0.4);
      await page.mouse.move(p.x, p.y);
      await page.mouse.click(p.x, p.y);
    }
    await snap('hint gone after first part', uiInfo);
  }

  // ---- 13. undo/redo of any change, editing and deleting parts, the link, the L-matcher ----
  if (await page.locator('#tb-redo').count() === 0) {
    obs.push({ step: 'design history: not present in this version' });
  } else {
    const designInfo = function () {
      const vis = function (id) { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' && !e.hidden; };
      return {
        hash: location.hash,
        tbUndoDisabled: document.getElementById('tb-undo').disabled,
        tbRedoDisabled: document.getElementById('tb-redo').disabled,
        editor: vis('cm-part-edit') && document.getElementById('smith-context-menu').style.display === 'block' ? {
          title: document.getElementById('pe-title').textContent,
          value: document.getElementById('pe-value').value,
          unit: document.getElementById('pe-value-unit').textContent,
          note: document.getElementById('pe-note').textContent,
        } : null,
        matcher: vis('lmatch-panel') ? document.getElementById('lmatch-panel').innerText.replace(/\s+/g, ' ').trim() : null,
        linkNote: vis('link-note') ? document.getElementById('link-note').textContent : null,
      };
    };
    const fresh = async function () {
      await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
      await page.waitForFunction(function () { const c = document.getElementById('grid-canvas'); return c && c.width > 0; });
    };
    await page.goto(baseURL);
    await fresh();
    await snap('design: fresh', designInfo);

    await page.click('#tb-lmatch');
    await snap('matcher open', designInfo);
    await page.locator('#lmatch-panel .lm-sol').first().hover();
    await snap('matcher preview', designInfo);
    await page.locator('#lmatch-panel .lm-sol').first().click();
    await snap('matcher added', designInfo);

    // click (without dragging) the first part's node: opens its editor, value untouched
    const n1 = await page.evaluate(function () {
      return import('./js/smith/ui/chain.js').then(function (m) {
        const z = m.chainNodes()[1].z, d = (z.re + 1) * (z.re + 1) + z.im * z.im;
        return { re: (z.re * z.re - 1 + z.im * z.im) / d, im: 2 * z.im / d };
      });
    });
    {
      const p = await at(n1.re, n1.im);
      await page.mouse.move(p.x, p.y);
      await page.mouse.click(p.x, p.y);
    }
    await snap('part editor', designInfo);
    await page.locator('#pe-value').fill('2');
    await page.locator('#pe-value').press('Enter');
    await snap('part edited', designInfo);
    await page.click('#btn-delete-part');
    await snap('part deleted', designInfo);
    await page.click('#tb-undo');
    await snap('undo delete', designInfo);
    await page.click('#tb-undo');
    await snap('undo edit', designInfo);
    await page.click('#tb-redo');
    await snap('redo edit', designInfo);
    await page.locator('body').click({ position: { x: 5, y: 300 } });
    await page.keyboard.press('Control+z');
    await snap('ctrl+z', designInfo);
    await page.keyboard.press('Control+Shift+z');
    await snap('ctrl+shift+z', designInfo);

    // the link: open it fresh (the fragment alone changes → hashchange), then reload
    const link = await page.evaluate(function () { return location.hash; });
    await page.goto(baseURL);
    await fresh();
    await snap('link: blank page', designInfo);
    await page.goto(baseURL + link);
    await snap('link: pasted', designInfo);
    await page.reload();
    await fresh();
    await snap('link: reloaded', designInfo);
    await page.click('#tb-reset');
    await snap('link: reset', designInfo);

    // a link saved with a Touchstone file freezes the load and names the file;
    // importing that file again keeps the network
    await page.setInputFiles('#sparam-file', { name: 'amp.s2p', mimeType: 'text/plain', buffer: Buffer.from(synthS2P()) });
    await place('line', 0.3, -0.4);
    const tsLink = await page.evaluate(function () { return location.hash; });
    await page.goto(baseURL);
    await page.goto(baseURL + tsLink);
    await page.reload();
    await fresh();
    await snap('link from file', designInfo);
    await page.setInputFiles('#sparam-file', { name: 'amp.s2p', mimeType: 'text/plain', buffer: Buffer.from(synthS2P()) });
    await snap('file re-imported', designInfo);
    await page.click('#btn-clear-sparam');
  }

  // matching optimizer: search the L-sections and Pi/T networks, preview one, add it
  if (await page.locator('#tb-optimize').count() === 0) {
    obs.push({ step: 'optimizer: not present in this version' });
  } else {
    const optInfo = function () {
      const panel = document.getElementById('mo-panel');
      return {
        open: !panel.hidden,
        status: document.getElementById('mo-status').textContent,
        rows: Array.prototype.map.call(document.querySelectorAll('#mo-results .mo-row__main'), function (b) { return b.innerText.replace(/\s+/g, ' ').trim(); }),
        hash: location.hash,
      };
    };
    await page.goto(baseURL);
    await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
    await page.click('#tb-optimize');
    await page.selectOption('#mo-max', '3');
    await snap('optimizer open', optInfo);
    await page.click('#mo-run');
    await page.waitForFunction(function () { return document.getElementById('mo-run').textContent === 'Run' && document.querySelector('#mo-results .mo-row__main'); }, null, { timeout: 60000 });
    await snap('optimizer results', optInfo);
    await page.locator('#mo-results .mo-row__main').first().hover();
    await snap('optimizer preview', optInfo);
    await page.locator('#mo-results .mo-row__add').first().click();
    await snap('optimizer added', optInfo);
    await page.click('#tb-undo');
    await page.click('#tb-optimize');
    await snap('optimizer reopened after undo', optInfo);
  }

  return { obs, pixels, exports: exportsSeen };
}
