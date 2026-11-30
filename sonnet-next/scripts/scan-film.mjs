// Quick look at the film: three frames per segment, tiled into one sheet. Usage: node scripts/scan-film.mjs [outDir]
import { launch, openFilm, root } from './lib.mjs';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const out = path.resolve(process.argv[2] ?? path.join(root, '.cache/scan')); mkdirSync(out, { recursive: true });
const browser = await launch(); const { page, errors } = await openFilm(browser, 640, 360);
const shots = await page.evaluate(() => window.golden.shots.map((s) => ({ t0: s.t0, dur: s.dur, name: s.name })));
let n = 0;
for (const s of shots) for (const f of [0.08, 0.5, 0.93]) {
  const t = s.t0 + s.dur * f, info = await page.evaluate((t) => window.golden.renderFilmFrame(t), t);
  await page.screenshot({ path: path.join(out, `f${String(n++).padStart(2, '0')}.png`) });
}
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(out, 'f%02d.png'), '-vf', 'tile=3x8', '-frames:v', '1', path.join(out, 'sheet.png')]);
console.log(errors.length ? [...new Set(errors)].filter((e) => !/GPU stall/.test(e)).join('\n') || 'no errors' : 'no errors');
await browser.close();
