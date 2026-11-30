// Frame-by-frame film render: 1920x1080, 60 fps, H.264 + AAC, ~60 s. No screen recording: every frame is a pure
// function of film time t, rendered in headless Chromium, so it is perfectly smooth and reproducible.
//   node scripts/render-video.mjs                    full film -> sonnet-next-train.mp4
//   WORKERS=3 PARTLEN=300 node scripts/render-video.mjs
//   RANGE=0:30 OUT=.cache/test.mp4 node scripts/render-video.mjs   quick smoke test (frames 0..29)
// Parts are resumable: finished parts in .cache/parts are reused.
import { launch, openFilm, root } from './lib.mjs';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, existsSync, writeFileSync, readFileSync, appendFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const W = 1920, H = 1080, FPS = 60;
const WORKERS = +(process.env.WORKERS ?? 3), PARTLEN = +(process.env.PARTLEN ?? 300);
const OUT = path.resolve(process.env.OUT ?? path.join(root, 'sonnet-next-train.mp4'));
const cache = path.join(root, '.cache', process.env.RANGE ? 'parts-test' : 'parts'); mkdirSync(cache, { recursive: true });
const log = (m) => { const line = `[${new Date().toISOString().slice(11, 19)}] ${m}`; console.log(line); appendFileSync(path.join(root, '.cache', 'render.log'), line + '\n'); };

async function main() {
  const probe = await launch(); const { page: p0 } = await openFilm(probe, 640, 360);
  const meta = await p0.evaluate(() => ({ duration: window.golden.duration, shots: window.golden.shots.map((s) => ({ name: s.name, type: s.type, start: s.t0, end: s.t0 + s.dur })) }));
  await probe.close();
  let total = Math.round(meta.duration * FPS), first = 0;
  if (process.env.RANGE) { const [a, b] = process.env.RANGE.split(':').map(Number); first = a; total = b; }
  log(`film: ${meta.duration}s, ${meta.shots.length} segments, frames ${first}..${total - 1}`);

  // ---- video parts
  const parts = []; for (let a = first; a < total; a += PARTLEN) parts.push({ id: parts.length, a, b: Math.min(total, a + PARTLEN) });
  const queue = parts.filter((p) => !existsSync(path.join(cache, `part-${String(p.id).padStart(3, '0')}.done`)));
  log(`${parts.length} parts, ${queue.length} to render, ${WORKERS} workers`);
  const started = Date.now(); let doneFrames = 0; const todo = queue.reduce((n, p) => n + p.b - p.a, 0);
  const worker = async (wid) => {
    const browser = await launch(); const { page, errors } = await openFilm(browser, W, H);
    while (queue.length) {
      const part = queue.shift(), file = path.join(cache, `part-${String(part.id).padStart(3, '0')}.mp4`);
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
        '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-r', String(FPS), '-g', String(FPS), '-bf', '2',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-an', file], { stdio: ['pipe', 'inherit', 'inherit'] });
      const closed = new Promise((res, rej) => { ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exited ' + c)))); ff.stdin.on('error', () => {}); });
      for (let f = part.a; f < part.b; f++) {
        let png; for (let attempt = 0; ; attempt++) {
          try { await page.evaluate((t) => window.golden.renderFilmFrame(t), f / FPS); png = await page.screenshot({ type: 'png' }); break; }
          catch (e) { if (attempt >= 2) throw e; log(`w${wid} retry frame ${f}: ${e.message.slice(0, 80)}`); }
        }
        if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r));
        doneFrames++;
        if (doneFrames % 30 === 0) { const el = (Date.now() - started) / 1000, rate = doneFrames / el; log(`${doneFrames}/${todo} frames  ${(rate).toFixed(2)} fps  eta ${(((todo - doneFrames) / rate) / 60).toFixed(0)} min`); }
      }
      ff.stdin.end(); await closed; writeFileSync(path.join(cache, `part-${String(part.id).padStart(3, '0')}.done`), String(Date.now()));
    }
    const bad = [...new Set(errors)].filter((e) => !/GPU stall|ReadPixels/.test(e)); if (bad.length) log(`w${wid} page messages: ${bad.slice(0, 3).join(' | ')}`);
    await browser.close();
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length || 1) }, (_, i) => (queue.length ? worker(i) : null)));

  // ---- soundtrack
  const wav = path.join(cache, 'audio.wav');
  if (!existsSync(wav) || process.env.REAUDIO) {
    log('rendering soundtrack (offline audio)'); const b = await launch(); const { page } = await openFilm(b, 640, 360);
    const a = await page.evaluate(() => window.golden.renderAudio()); await b.close();
    const pcm = Buffer.from(a.b64, 'base64'), hdr = Buffer.alloc(44);
    hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVEfmt ', 8); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(a.sampleRate, 24);
    hdr.writeUInt32LE(a.sampleRate * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
    writeFileSync(wav, Buffer.concat([hdr, pcm])); log(`soundtrack: ${(a.frames / a.sampleRate).toFixed(1)}s, rms ${(20 * Math.log10(a.rms)).toFixed(1)} dBFS pre-gain, gain x${a.gain.toFixed(1)}`);
  }

  // ---- join + mux
  const list = path.join(cache, 'list.txt'); writeFileSync(list, parts.map((p) => `file '${path.join(cache, `part-${String(p.id).padStart(3, '0')}.mp4`)}'`).join('\n'));
  const audioArgs = process.env.RANGE ? ['-an'] : ['-i', wav, '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-shortest'];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, ...audioArgs, '-c:v', 'copy', '-movflags', '+faststart', OUT], { stdio: 'inherit' });
  if (!process.env.RANGE) writeFileSync(OUT.replace(/\.mp4$/, '.segments.json'), JSON.stringify({ file: path.basename(OUT), fps: FPS, width: W, height: H, note: 'Each segment is a hard cut; trim by start/end seconds.', segments: meta.shots }, null, 2));
  log(`wrote ${OUT}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
