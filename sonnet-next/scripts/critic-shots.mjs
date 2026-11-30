// Renders one still per camera (and per time of day) for the critic to review. Usage: node scripts/critic-shots.mjs [outDir] [WxH]
import { launch, openFilm, root } from './lib.mjs';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] ?? path.join(root, '.cache/critic')), [W, H] = (process.argv[3] ?? '1280x720').split('x').map(Number);
mkdirSync(out, { recursive: true });
const SHOTS = [
  ['01-drone-golden', { type: 'drone', k: 0, tLocal: 3, u: 0.04, seed: 4, dur: 8 }],
  ['02-trackside-golden', { type: 'trackside', k: 2, tLocal: 3.1, u: 0.4, seed: 5, dur: 7 }],
  ['03-bridge-wide', { type: 'bridge', k: 1, tLocal: 4.5, u: 0.28, seed: 2, dur: 8 }],
  ['04-window-seat', { type: 'window', k: 2, tLocal: 3, u: 0.16, seed: 3, dur: 8 }],
  ['05a-tunnel-inside', { type: 'tunnel', k: 3, tLocal: 2.2, u: 0.5, seed: 6, dur: 8 }],
  ['05b-tunnel-exit', { type: 'tunnel', k: 3, tLocal: 3.7, u: 0.5, seed: 6, dur: 8 }],
  ['05c-tunnel-out', { type: 'tunnel', k: 3, tLocal: 5.6, u: 0.5, seed: 6, dur: 8 }],
  ['06-sunset-fields', { type: 'fields', k: 0, tLocal: 3, u: 0.66, seed: 7, dur: 7 }],
  ['07-dusk-trackside', { type: 'trackside', k: 0, tLocal: 3.2, u: 0.84, seed: 8, dur: 7, lat: -9.5 }],
  ['08-dusk-bridge', { type: 'bridge', k: 1, tLocal: 4.5, u: 0.95, seed: 9, dur: 7 }],
];
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const browser = await launch();
const { page, errors } = await openFilm(browser, W, H);
for (const [name, args] of SHOTS) {
  if (only && !only.some((o) => name.startsWith(o))) continue;
  const t0 = Date.now();
  await page.evaluate((a) => window.golden.renderStill(a), args);
  await page.screenshot({ path: path.join(out, name + '.png') });
  console.log(name, `${Date.now() - t0} ms`, JSON.stringify(await page.evaluate(() => window.golden.info())));
}
if (errors.length) console.log('PAGE ERRORS:\n' + [...new Set(errors)].slice(0, 12).join('\n'));
await browser.close();
