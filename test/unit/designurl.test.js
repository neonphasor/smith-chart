import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeDesign, encodeDesign } from '../../js/smith/rf/designurl.js';
import { COMPONENTS, lumpedDv, lumpedValue, stubDv, stubTheta } from '../../js/smith/rf/components.js';
import { close } from './helpers.js';

const design = {
  z0: 50, f: 2, unit: 'GHz', zl: { r: 25, x: -30 }, trace: { fmin: 0, fmax: 10 },
  parts: [
    { id: 'sL', dv: 0.4690416 }, { id: 'pC', dv: 1.2 },
    { id: 'line', theta: 0.785398, zc: 75, eeff: 2.2 }, { id: 'tpo', dv: -0.5, zc: 50, eeff: 1 },
  ],
  targets: [{ re: 0.1, im: 0.2 }],
  ts: null,
};

test('a design survives the round trip through the URL fragment', () => {
  const hash = encodeDesign(design);
  assert.match(hash, /^v=1&z0=50&f=2&u=GHz&zl=25,-30&tr=0,10&p=sL:0.4690416;pC:1.2;line:0.785398:75:2.2;tpo:-0.5:50:1&t=0.1:0.2$/);
  const d = decodeDesign('#' + hash);
  assert.deepEqual(d.parts, design.parts);
  assert.equal(d.z0, 50); assert.equal(d.f, 2); assert.equal(d.unit, 'GHz');
  assert.deepEqual(d.zl, { r: 25, x: -30 });
  close(d.targets[0].rho, Math.hypot(0.1, 0.2), 1e-12);
});

test('file name is carried and escaped', () => {
  const d = decodeDesign(encodeDesign({ ...design, ts: 'my amp & co.s2p' }));
  assert.equal(d.ts, 'my amp & co.s2p');
});

test('malformed or foreign fragments are rejected whole', () => {
  for (const bad of ['', '#', '#section-2', '#v=2&z0=50', '#v=1&z0=-1&f=2&u=GHz&zl=1,1',
    '#v=1&z0=50&f=2&u=THz&zl=1,1', '#v=1&z0=50&f=2&u=GHz&zl=1',
    '#v=1&z0=50&f=2&u=GHz&zl=1,1&p=xX:1', '#v=1&z0=50&f=2&u=GHz&zl=1,1&p=sL:abc',
    '#v=1&z0=50&f=2&u=GHz&zl=1,1&t=2:0']) {
    assert.equal(decodeDesign(bad), null, bad);
  }
});

test('lumped values convert both ways', () => {
  const f = 2e9;
  for (const id of ['sL', 'sC', 'sR', 'pL', 'pC', 'pR']) {
    const c = COMPONENTS[id];
    const dv = (c.dir || 1) * 0.37;
    const v = lumpedValue(c, dv, 50, f);
    assert.ok(v > 0, id);
    close(lumpedDv(c, v, 50, f), dv, 1e-12, id);
  }
  close(lumpedValue(COMPONENTS.sL, 1, 50, 1e9), 50 / (2 * Math.PI * 1e9), 1e-20);   // X = 50 Ω at 1 GHz ≈ 7.96 nH
  assert.ok(Number.isNaN(lumpedValue(COMPONENTS.sL, 1, 50, 0)));
  assert.ok(Number.isNaN(lumpedDv(COMPONENTS.pC, -1, 50, 1e9)));
});

test('stub length converts both ways', () => {
  for (const id of ['tpo', 'tps', 'tso', 'tss']) {
    const c = COMPONENTS[id];
    for (const dv of [-1.3, -0.2, 0.4, 2.5]) {
      const th = stubTheta(c, dv, 70, 50);
      close(stubDv(c, th, 70, 50), dv, 1e-9, id);
    }
  }
});

test('load model: written only when fixed, links without it read as R + L/C', () => {
  const base = { z0: 50, f: 2, unit: 'GHz', zl: { r: 25, x: -30 }, trace: { fmin: 0, fmax: 10 }, parts: [], targets: [], ts: null };
  const fixed = encodeDesign({ ...base, loadModel: 'fixed' });
  assert.match(fixed, /&lm=fixed/);
  assert.equal(decodeDesign(fixed).loadModel, 'fixed');
  const rlc = encodeDesign({ ...base, loadModel: 'rlc' });
  assert.doesNotMatch(rlc, /lm=/);
  assert.equal(decodeDesign(rlc).loadModel, 'rlc');
});
