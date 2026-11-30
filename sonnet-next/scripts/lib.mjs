import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const pageUrl = (q = '') => pathToFileURL(path.join(root, 'index.html')).href + q;

export async function launch({ headless = true } = {}) {
  return chromium.launch({ headless, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling'] });
}
/** Open the page in film mode at a fixed resolution and wait until the world has built. */
export async function openFilm(browser, w, h, extra = '') {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  await page.goto(pageUrl('?film' + extra));
  await page.evaluate(() => window.golden.ready);
  await page.evaluate(([w, h]) => window.golden.setFilmSize(w, h), [w, h]);
  return { page, errors };
}
