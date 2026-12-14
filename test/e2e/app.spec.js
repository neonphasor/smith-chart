// End-to-end smoke test: drives the real page through the full scripted
// scenario (see scenario.js) and checks that everything a user does works.
// It asserts behaviour, not exact pixels or numbers, so it is stable across
// machines and browser builds. For "did my refactor change anything at all",
// use compare.js (CI runs it against the PR's base commit).
import { test, expect } from '@playwright/test';
import { runScenario } from './scenario.js';
import { parseTouchstone } from '../../js/smith/rf/touchstone.js';

test('full scripted session', async ({ page, baseURL }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.g|ERR_FAILED/.test(m.text())) errors.push(m.text());
  });

  const { obs, exports } = await runScenario(page, baseURL);
  const step = (name) => {
    const o = obs.find((x) => x.step === name);
    expect(o, 'step "' + name + '" ran').toBeTruthy();
    return o;
  };

  expect(errors, 'no uncaught errors or console errors').toEqual([]);

  // initial state: the default 25 − j30 Ω load, no network yet
  expect(step('init').zin).toContain('Zin = 25.000 − j30.000 Ω');
  expect(step('init').undoDisabled).toBe(true);

  // hover readout appears inside the chart, hides outside it, and obeys the toggle
  expect(step('hover inside').readout).toMatch(/VSWR/);
  expect(step('hover outside unit circle').readout).toBeNull();
  expect(step('readout off').readout).toBeNull();

  // every placement actually changed the input impedance
  const placed = obs.filter((o) => o.step.startsWith('placed '));
  expect(placed.length).toBeGreaterThanOrEqual(17);
  let prev = null;
  for (const o of obs) {
    if (o.step.startsWith('armed ')) prev = o.zin;
    if (o.step.startsWith('placed ')) {
      expect(o.zin, o.step + ' changed Zin').not.toBe(prev);
      expect(o.armHint, o.step + ' cleared the hint').toBeNull();
    }
  }
  // arming shows the constraint hint; Escape cancels it
  expect(step('armed sL').armHint).toContain('Series inductor');
  expect(step('escape cancels arm').armHint).toBeNull();
  expect(step('escape cancels arm').menu).toBe(false);

  // dragging the load writes the new value back into the inputs
  expect(step('load dropped').inputs.loadR).not.toBe(step('init').inputs.loadR);

  // right-clicking a marked circle opens its editor
  expect(step('target editor').menu).toBe(true);

  // undo / reset. Undo steps back through every change to the design, so
  // here it takes away the second target circle, not a part.
  expect(step('undo').zin).toBe(step('second target').zin);
  expect(step('reset network').zin).toContain('Zin = 30.000 + j40.000 Ω');
  expect(step('reset network').undoDisabled).toBe(false);          // a reset can be undone

  // Touchstone import: load inputs lock, ports appear, junk files are rejected
  expect(step('s2p loaded').inputs.loadDisabled).toBe(true);
  expect(step('port 2 selected').inputs.port).toBe('1');
  expect(step('trace hover 0.5,0.3').readout ?? step('trace hover -0.3,0.5').readout).toBeTruthy();
  expect(step('design freq moved').inputs.freq).not.toBe('2');
  expect(step('junk file').alerts.length).toBe(1);
  expect(step('s-params cleared').inputs.loadDisabled).toBe(false);

  // every export is a valid Touchstone file that parses back
  expect(exports.length).toBe(8);
  for (const e of exports) {
    const s1 = parseTouchstone(e.s1p, 1), s2 = parseTouchstone(e.s2p, 2);
    expect(s1.data.length, e.step + ' s1p points').toBeGreaterThan(0);
    expect(s2.data.length, e.step + ' s2p points').toBe(s1.data.length);
    // no 0 Hz row and no NaN anywhere (Fmin defaults to 0 and used to export "0 NaN NaN")
    expect(s1.data[0].f, e.step + ' starts above 0 Hz').toBeGreaterThan(0);
    for (const t of [e.s1p, e.s2p]) expect(t, e.step).not.toMatch(/NaN|Infinity/);
  }

  // the wheel changes Zc while a line is armed (the hint promised it; it used to zoom)
  expect(step('wheel while line armed').stubZc).toBe('65');
  expect(step('wheel while line armed').tip).toContain('65 Ω');

  // out-of-range design frequency is called out, and the warning goes with the file
  expect(step('design freq inside file range').warning).toBeNull();
  expect(step('design freq above file range').warning).toMatch(/outside the file's range \(500.0 MHz – 4.50 GHz\).*value at 4.50 GHz/);
  expect(step('warning cleared with file').warning).toBeNull();

  // noise block ignored, Z data converted (z = 2 → 100 Ω), H files refused
  expect(step('s2p with noise block').alerts.length).toBe(1);         // only the earlier junk file
  expect(step('s2p with noise block').inputs.loadDisabled).toBe(true);
  expect(step('Z-parameter file').inputs.loadR).toBe('100');
  expect(step('Z-parameter file').inputs.loadX).toBe('0');
  expect(step('H-parameter file').alerts.at(-1)).toMatch(/H-parameter files are not supported/);

  // and the wheel changes a grabbed Q circle instead of zooming
  expect(step('wheel on grabbed Q circle').inputs.qval).toBe('1.5');

  // first-run hint: shown on a fresh visit, dismissible, remembered
  expect(step('fresh visit').hintShown).toBe(true);
  expect(step('hint dismissed').hintShown).toBe(false);
  expect(step('reload after dismissing').hintShown).toBe(false);
  expect(step('hint gone after first part').hintShown).toBe(false);
  expect(step('hint gone after first part').zin).not.toBe(step('fresh visit').zin);

  // parts toolbar: arm, place, toggle off, undo, reset — no right-click needed
  expect(step('reload after dismissing').tbUndoDisabled).toBe(true);
  expect(step('toolbar armed sL').pressed).toEqual(['sL']);
  expect(step('toolbar armed sL').armHint).toContain('Series inductor');
  expect(step('toolbar placed sL').zin).not.toBe(step('reload after dismissing').zin);
  expect(step('toolbar placed sL').pressed).toEqual([]);
  expect(step('toolbar placed sL').tbUndoDisabled).toBe(false);
  expect(step('toolbar toggled off').pressed).toEqual([]);
  expect(step('toolbar toggled off').armHint).toBeNull();
  expect(step('toolbar placed pC').zin).not.toBe(step('toolbar placed sL').zin);
  expect(step('toolbar undo').zin).toBe(step('toolbar placed sL').zin);
  expect(step('toolbar reset').zin).toBe(step('reload after dismissing').zin);
  expect(step('toolbar reset').tbUndoDisabled).toBe(false);
  expect(step('toolbar reset').tbResetDisabled).toBe(true);

  // L-network matcher: four solutions for the default load, adding one matches it
  expect(step('matcher open').matcher).toContain('Match the load (25.000 − j30.000 Ω) to Z0 = 50 Ω at 2.00 GHz');
  expect(step('matcher open').matcher.match(/Add/g).length).toBe(4);
  expect(step('matcher open').matcher).toContain('Series L 4.38 nH → Shunt C 1.59 pF');
  // the typed load is R + C by default, so the band reflects the capacitor's reactance changing with frequency
  expect(step('matcher open').matcher).toMatch(/Low-pass · −10 dB: 1\.61 GHz – 2\.36 GHz \(38%\)/);
  expect(step('matcher added').zin).toContain('VSWR 1.000:1');
  expect(step('matcher added').matcher).toBeNull();

  // clicking a node opens its editor without moving it; edits and deletes apply
  expect(step('part editor').zin).toBe(step('matcher added').zin);
  expect(step('part editor').editor).toEqual({ title: 'Series inductor · part 1 from the load', value: '397.89', unit: 'pH', note: 'Δx = +0.1000' });
  expect(step('part edited').editor.note).toBe('Δx = +0.0005');
  expect(step('part edited').zin).not.toBe(step('part editor').zin);
  expect(step('part deleted').editor).toBeNull();
  expect(step('part deleted').hash).toMatch(/&p=pL:-[\d.]+$/);

  // undo/redo walk back and forth through delete and edit, buttons and keys
  expect(step('undo delete').zin).toBe(step('part edited').zin);
  expect(step('undo edit').zin).toBe(step('matcher added').zin);
  expect(step('redo edit').zin).toBe(step('part edited').zin);
  expect(step('ctrl+z').zin).toBe(step('matcher added').zin);
  expect(step('ctrl+shift+z').zin).toBe(step('part edited').zin);

  // the URL holds the design: pasting it or reloading brings it back
  expect(step('link: blank page').zin).toBe(step('design: fresh').zin);
  expect(step('link: pasted').zin).toBe(step('part edited').zin);
  expect(step('link: reloaded').zin).toBe(step('part edited').zin);
  expect(step('link: reloaded').tbUndoDisabled).toBe(true);        // history starts at the restored design
  expect(step('link: reset').hash).not.toContain('&p=');

  // a link made with a file freezes its load, and re-importing the file keeps the network
  expect(step('link from file').hash).toContain('&ts=amp.s2p');
  expect(step('link from file').linkNote).toContain('amp.s2p');
  expect(step('link from file').inputs.loadDisabled).toBe(false);
  expect(step('file re-imported').zin).toBe(step('link from file').zin);
  expect(step('file re-imported').inputs.loadDisabled).toBe(true);
  expect(step('file re-imported').linkNote).toBeNull();

  // matching optimizer: results ranked best first, Add places the parts (one undo step), results survive undo
  expect(step('optimizer open').open).toBe(true);
  const optRes = step('optimizer results');
  expect(optRes.status).toMatch(/Tried \d+ networks/);
  expect(optRes.rows.length).toBeGreaterThanOrEqual(3);
  const pcts = optRes.rows.map((r) => parseFloat((r.match(/(\d+(?:\.\d+)?)%/) || [])[1]));
  for (let i = 1; i < pcts.length; i++) expect(pcts[i]).toBeLessThanOrEqual(pcts[i - 1]);
  expect(step('optimizer added').open).toBe(false);
  expect(step('optimizer added').hash).toMatch(/&p=/);
  expect(step('optimizer reopened after undo').hash).not.toMatch(/&p=/);
  expect(step('optimizer reopened after undo').rows).toEqual(optRes.rows);
});
