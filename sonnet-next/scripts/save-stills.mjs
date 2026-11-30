// Saves a full-resolution still from the middle of each film segment into stills/.   node scripts/save-stills.mjs
import { launch, openFilm, root } from './lib.mjs';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = path.join(root, 'stills'); mkdirSync(out, { recursive: true });
const browser = await launch(); const { page } = await openFilm(browser, 1920, 1080);
const shots = await page.evaluate(() => window.golden.shots.map((s) => ({ t0: s.t0, dur: s.dur, name: s.name, type: s.type })));
let i = 0;
for (const s of shots) {
  const slug = s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const file = `${String(++i).padStart(2, '0')}-${slug}.png`;
  await page.evaluate((t) => window.golden.renderFilmFrame(t), s.t0 + s.dur * (s.type === 'tunnel' ? 0.52 : 0.5));
  await page.screenshot({ path: path.join(out, file) }); console.log(file);
}
await browser.close();
