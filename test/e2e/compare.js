// Refactor safety net: run the scripted scenario against two copies of the app
// and report any difference in readouts, exported files or canvas pixels.
//
//   node test/e2e/compare.js <dirA> <dirB>
//
// Pixel hashes are only comparable on one machine with one browser build, so
// this is a local check (CI uses the text golden in app.spec.js instead).
// Set CHROME_PATH to use an installed Chrome rather than Playwright's.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScenario, VIEWPORT } from './scenario.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const [dirA, dirB] = process.argv.slice(2).map(function (d) { return path.resolve(d); });
if (!dirA || !dirB) { console.error('usage: node test/e2e/compare.js <dirA> <dirB>'); process.exit(2); }

function serve(root, port) {
  const p = spawn(process.execPath, [path.join(here, '..', 'serve.js')], { env: { ...process.env, ROOT: root, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise(function (resolve) { p.stdout.once('data', function () { resolve(p); }); });
}

async function run(root, port) {
  const server = await serve(root, port);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', function (e) { errors.push(String(e)); });
  page.on('console', function (m) { if (m.type() === 'error' && !/fonts\.g|ERR_FAILED/.test(m.text())) errors.push(m.text()); });
  try {
    const res = await runScenario(page, 'http://localhost:' + port + '/');
    res.errors = errors;
    return res;
  } finally {
    await browser.close();
    server.kill();
  }
}

// Exit codes: 0 = identical, 1 = differences found, 3 = the comparison itself failed.
let a, b;
try {
  a = await run(dirA, 8091);
  b = await run(dirB, 8092);
} catch (e) {
  console.error('Comparison could not run: ' + (e && e.stack || e));
  process.exit(3);
}

let diffs = 0;
function cmp(label, x, y) {
  const sx = String(JSON.stringify(x)), sy = String(JSON.stringify(y));
  if (sx !== sy) { diffs++; console.log('DIFF ' + label + '\n  A: ' + sx.slice(0, 600) + '\n  B: ' + sy.slice(0, 600)); }
}
cmp('step count', a.obs.length, b.obs.length);
for (let i = 0; i < Math.max(a.obs.length, b.obs.length); i++) cmp('obs[' + i + '] ' + (a.obs[i] || b.obs[i]).step, a.obs[i], b.obs[i]);
for (let i = 0; i < Math.max(a.pixels.length, b.pixels.length); i++) cmp('pixels[' + i + '] ' + (a.pixels[i] || b.pixels[i]).step, a.pixels[i], b.pixels[i]);
for (let i = 0; i < Math.max(a.exports.length, b.exports.length); i++) cmp('exports[' + i + ']', a.exports[i], b.exports[i]);
cmp('page errors', a.errors, b.errors);

console.log(a.obs.length + ' steps, ' + a.exports.length + ' export pairs compared; ' + diffs + ' difference(s).');
if (a.errors.length) console.log('Page errors in A: ' + a.errors.join(' | '));
process.exit(diffs ? 1 : 0);
