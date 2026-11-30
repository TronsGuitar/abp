// Offline soundtrack for the film: the same synth + mix model as live, rendered to a buffer.
import { TrainAudio, axleLayout } from './audio.js';
import { mixAt, attenuate } from './audiomix.js';
import { TRAIN, pieceCentreOffset } from './train.js';
import { tunnelInfo } from './track.js';

const AXLES = axleLayout(TRAIN, pieceCentreOffset);

export async function renderFilmAudio(shots, plan, sampleRate = 48000) {
  const total = shots.reduce((a, s) => a + s.dur, 0), ctx = new OfflineAudioContext(2, Math.ceil(total * sampleRate), sampleRate), a = new TrainAudio(ctx);
  a.master.gain.setValueAtTime(0, 0); a.master.gain.linearRampToValueAtTime(1, 0.5); a.master.gain.setValueAtTime(1, total - 1.6); a.master.gain.linearRampToValueAtTime(0, total - 0.05);
  shots.forEach((sh, i) => {
    const p = plan[i], uAt = (lt) => p.u0 + (p.u1 - p.u0) * (lt / sh.dur);
    const step = 1 / 30;
    for (let lt = 0; lt <= sh.dur + 1e-6; lt += step) {
      const { mix } = mixAt(sh, Math.min(lt, sh.dur), uAt(lt));
      const m = { ...mix }; delete m.master;
      a.setMix(m, sh.t0 + lt, 0, false);
    }
    const { listener: L } = mixAt(sh, 0, uAt(0)), moving = ['drone', 'window', 'tunnel'].includes(sh.type), near = L.interior ? 4 : 14, v = sh.v;
    const lis = (t) => ({ s: L.s + (moving ? v * (t - sh.t0) : 0), lat: L.lat });
    const headAt = (t) => sh.headS0 + v * (t - sh.t0);
    a.scheduleRun(sh.t0, sh.t0 + sh.dur, sh.headS0, v, AXLES,
      (ax, t) => attenuate(lis(t), headAt(t) - ax.d, near, (L.interior ? 1.0 : sh.type === 'trackside' ? 1.1 : 0.55) * ax.w),
      (t) => attenuate(lis(t), headAt(t) - 6, near * 1.6, L.interior ? 0.2 : 0.55), sh.seed || 1);
    // punctuation: distant horn in valleys / at the tunnel mouth, birds in daylight
    if (sh.type === 'bridge') a.horn(sh.t0 + 2.4, 2.4, i === 2 ? 0.55 : 0.4, 1);
    if (sh.type === 'tunnel') a.horn(sh.t0 + Math.max(0.4, (tunnelInfo(sh.k).s1 + 20.4 - sh.headS0) / v - 1.4), 1.8, 0.5, 0.6);
    if (sh.type === 'drone' || sh.type === 'fields') for (let k = 0; k < 3; k++) a.bird(sh.t0 + 1 + k * 2.3 + (k * 0.37), 0.03, sh.seed * 10 + k);
  });
  const buf = await ctx.startRendering();
  // normalise: bring integrated level to about -17 dBFS RMS then soft-limit peaks
  const L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length;
  let sum = 0, peak = 0; for (let i = 0; i < n; i++) { sum += L[i] * L[i] + R[i] * R[i]; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
  const rms = Math.sqrt(sum / (2 * n)) || 1e-6, gain = Math.min(Math.pow(10, -17 / 20) / rms, 0.97 / (peak || 1) * 3);
  const out = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) { for (const [c, ch] of [[0, L], [1, R]]) { const v = Math.tanh(ch[i] * gain); out[i * 2 + c] = Math.max(-32767, Math.min(32767, Math.round(v * 30000))); } }
  let bin = ''; const bytes = new Uint8Array(out.buffer);
  const CH = 0x8000; const parts = []; for (let i = 0; i < bytes.length; i += CH) parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + CH)));
  return { sampleRate, channels: 2, frames: n, rms, peak, gain, b64: btoa(parts.join('')) };
}
