// Emulates a touchscreen phone (portrait + landscape), taps the on-screen buttons and saves screenshots.   node scripts/phone-check.mjs [outDir]
import { launch, pageUrl, root } from './lib.mjs';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const { devices } = createRequire(import.meta.url)('playwright');
const out = path.resolve(process.argv[2] ?? path.join(root, '.cache/phone')); mkdirSync(out, { recursive: true });
const browser = await launch();
const errors = [];
for (const [label, device] of [['portrait', devices['iPhone 13']], ['landscape', devices['iPhone 13 landscape']]]) {
  const ctx = await browser.newContext({ ...device }); const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(pageUrl(''));
  await page.waitForFunction(() => window.golden && window.golden.app.hud, null, { timeout: 120000 });
  const st = () => page.evaluate(() => { const a = window.golden.app; return { coarse: a.coarse, touchClass: document.body.classList.contains('touch'), mode: a.mode, cam: a.manual.type, speedKmh: Math.round(a.targetSpeed * 3.6), photo: a.photo, scale: a.scale, shadow: a.shadowRes, buttons: document.querySelectorAll('#touch button').length }; });
  await page.waitForTimeout(4000);
  console.log(label, 'start', JSON.stringify(await st()));
  await page.screenshot({ path: path.join(out, `${label}-1-start.png`) });
  // hold "faster" for a moment
  const faster = page.locator('[data-hold="w"]'), box = await faster.boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.evaluate(() => window.golden.app.keys.add('w')); await page.waitForTimeout(1500); await page.evaluate(() => window.golden.app.keys.delete('w'));
  console.log(label, 'after faster', JSON.stringify((await st()).speedKmh), 'km/h target');
  await page.locator('[data-cam="window"]').tap(); await page.waitForTimeout(3500);
  console.log(label, 'tap Window', JSON.stringify(await st()));
  await page.screenshot({ path: path.join(out, `${label}-2-window.png`) });
  await page.locator('[data-cam="tunnel"]').tap(); await page.waitForTimeout(2500); console.log(label, 'tap Tunnel', (await st()).cam);
  // drag to look
  await page.touchscreen.tap(10, 10).catch(() => {});
  await page.locator('#h-director').tap(); await page.waitForTimeout(2500);
  console.log(label, 'director via button', JSON.stringify({ ...(await st()), exitVisibleBeforeTap: await page.locator('.t-exit').isVisible() }));
  await page.touchscreen.tap(device.viewport.width / 2, device.viewport.height / 2); await page.waitForTimeout(300);
  console.log(label, 'after tap: exit button visible', await page.locator('.t-exit').isVisible());
  await page.locator('.t-exit').tap({ timeout: 8000 }); await page.waitForTimeout(1500);
  console.log(label, 'exit director ->', (await st()).mode);
  await page.locator('#h-photo').tap(); await page.waitForTimeout(800); const p1 = (await st()).photo;
  await page.touchscreen.tap(device.viewport.width / 2, device.viewport.height / 2); await page.waitForTimeout(500);
  console.log(label, 'photo on then tap to leave ->', p1, (await st()).photo);
  await ctx.close();
}
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'no page errors');
await browser.close();
