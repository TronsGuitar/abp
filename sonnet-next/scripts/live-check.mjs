// Drives the live page like a user would (keys, mouse, director, photo mode) and saves screenshots. Usage: node scripts/live-check.mjs [outDir]
import { launch, pageUrl, root } from './lib.mjs';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const out = path.resolve(process.argv[2] ?? path.join(root, '.cache/live')); mkdirSync(out, { recursive: true });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(pageUrl('?lowshadow'));
await page.waitForFunction(() => window.golden && window.golden.app.hud, null, { timeout: 120000 });
const wait = (ms) => page.waitForTimeout(ms);
const hudText = () => page.evaluate(() => ({ clock: document.getElementById('h-clock')?.textContent, period: document.getElementById('h-period')?.textContent, weather: document.getElementById('h-weather')?.textContent, station: document.getElementById('h-station')?.textContent, dist: document.getElementById('h-dist')?.textContent, speed: document.getElementById('h-speed')?.textContent, hidden: document.getElementById('hud').className }));
await wait(3500); await page.mouse.move(700, 300);
await page.screenshot({ path: path.join(out, '1-manual-drone-hud.png') });
console.log('manual HUD', JSON.stringify(await hudText()));
await page.keyboard.down('w'); await wait(2500); await page.keyboard.up('w');
console.log('after W', JSON.stringify((await hudText()).speed), 'km/h');
await page.keyboard.press('4'); await wait(3000); await page.screenshot({ path: path.join(out, '2-manual-window.png') });
await page.keyboard.press('p'); await wait(800); console.log('photo mode', (await hudText()).hidden); await page.screenshot({ path: path.join(out, '3-photo-mode.png') }); await page.keyboard.press('p');
await page.keyboard.press('c'); await wait(3500); console.log('director', JSON.stringify(await hudText()), 'body:', await page.evaluate(() => document.body.className));
await page.screenshot({ path: path.join(out, '4-director-no-ui.png') });
const info = await page.evaluate(() => ({ mode: window.golden.app.mode, scale: window.golden.app.scale, pending: window.golden.app.world.stats.pending }));
console.log('state', JSON.stringify(info));
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'no page errors');
await browser.close();
