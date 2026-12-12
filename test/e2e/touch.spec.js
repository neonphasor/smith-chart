// Phone smoke test: the same page in a touch-screen phone viewport, driven
// with real touch events (Chrome DevTools Protocol), not mouse events.
import { test, expect, devices } from '@playwright/test';

const phone = devices['Pixel 7'];
test.use({ viewport: phone.viewport, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: phone.userAgent });

test('place, edit, zoom and open the menu by touch', async ({ page, context, baseURL }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(baseURL);
  const cdp = await context.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: pts.map((p, id) => ({ x: p[0], y: p[1], id })),
  });
  // screen position of a reflection coefficient at the default zoom
  const at = (gr, gi) => page.evaluate(([gr, gi]) => {
    const r = document.getElementById('hover-canvas').getBoundingClientRect();
    const R = r.width / 2 - 26;
    return [r.left + r.width / 2 + gr * R, r.top + r.height / 2 - gi * R];
  }, [gr, gi]);
  const state = () => page.evaluate(async () => {
    const { S } = await import('/js/smith/ui/state.js');
    return { comps: S.comps.length, zoom: S.zoomScale, armed: S.armedId, touch: S.touchInput };
  });

  // the first-run tip is worded for a finger
  await expect(page.locator('.first-run-hint .for-touch')).toBeVisible();

  // arm a series L, slide up the constant-r circle from the load, lift to place
  await page.tap('[data-comp="sL"]');
  await touch('touchStart', [await at(-0.33, -0.45)]);
  for (let k = 1; k <= 10; k++) await touch('touchMove', [await at(-0.33 - k * 0.015, -0.45 + k * 0.07)]);
  await expect(page.locator('#arm-hint')).toContainText('lift to place');
  await touch('touchEnd', []);
  expect(await state()).toMatchObject({ comps: 1, armed: null, touch: true });

  // tapping the part's trace opens its editor as a sheet
  const tr = await at(-0.34, -0.12);
  await touch('touchStart', [tr]);
  await touch('touchEnd', []);
  await expect(page.locator('#cm-part-edit')).toBeVisible();
  await expect(page.locator('#smith-context-menu')).toHaveClass(/sheet/);
  await page.tap('#btn-part-close');

  // pinch out zooms in
  const c = await at(0, 0);
  await touch('touchStart', [[c[0] - 30, c[1]]]);
  await touch('touchStart', [[c[0] - 30, c[1]], [c[0] + 30, c[1]]]);
  for (let k = 1; k <= 5; k++) await touch('touchMove', [[c[0] - 30 - k * 6, c[1]], [c[0] + 30 + k * 6, c[1]]]);
  await touch('touchEnd', []);
  expect((await state()).zoom).toBeGreaterThan(1.5);

  // a long press opens the chart menu
  await touch('touchStart', [[c[0] + 20, c[1] + 20]]);
  await page.waitForTimeout(700);
  await touch('touchEnd', []);
  await expect(page.locator('#cm-components')).toBeVisible();

  expect(errors).toEqual([]);
});
