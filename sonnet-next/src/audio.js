// All sound is synthesised: wheels on rail joints, steam chuff, wind, a distant horn, a tunnel reverb, evening ambience.
// The same graph runs live (AudioContext) and offline (OfflineAudioContext) so the film's soundtrack matches the world.
import { mulberry32 } from './rng.js';

const JOINT = 18.29;                 // rail length (60 ft)

function noiseBuffer(ctx, seconds, kind = 'white', seed = 1) {
  const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate), rnd = mulberry32(seed);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c); let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < n; i++) {
      const w = rnd() * 2 - 1;
      if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
      else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else d[i] = w;
    }
  }
  return buf;
}
/** One rail-joint "tak": a short bright noise tick + a low thump. */
function clickBuffer(ctx) {
  const n = Math.floor(ctx.sampleRate * 0.16), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0), rnd = mulberry32(5);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / ctx.sampleRate;
    const tick = (rnd() * 2 - 1) * Math.exp(-t * 170); lp += (tick - lp) * 0.55;
    const ring = Math.sin(2 * Math.PI * 1650 * t) * Math.exp(-t * 90) * 0.35 + Math.sin(2 * Math.PI * 3100 * t) * Math.exp(-t * 140) * 0.18;
    const thump = Math.sin(2 * Math.PI * (88 - t * 160) * t) * Math.exp(-t * 38) * 0.9;
    d[i] = lp * 0.9 + ring + thump;
  }
  return buf;
}
function chuffBuffer(ctx) {
  const n = Math.floor(ctx.sampleRate * 0.14), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0), rnd = mulberry32(9);
  let lp = 0, lp2 = 0;
  for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate, w = rnd() * 2 - 1; lp += (w - lp) * 0.16; lp2 += (lp - lp2) * 0.3; d[i] = lp2 * Math.min(1, t * 400) * Math.exp(-t * 26) * 3 + Math.sin(2 * Math.PI * 62 * t) * Math.exp(-t * 30) * 0.5; }
  return buf;
}
function reverbIR(ctx, seconds = 2.6, decay = 2.2) {
  const n = Math.floor(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate), rnd = mulberry32(77);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { lp += ((rnd() * 2 - 1) - lp) * (0.25 + 0.5 * (1 - i / n)); d[i] = lp * Math.pow(1 - i / n, decay); } }
  return buf;
}

export class TrainAudio {
  /** @param ctx AudioContext | OfflineAudioContext */
  constructor(ctx) {
    this.ctx = ctx; const c = ctx;
    this.master = c.createGain(); this.master.gain.value = 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3.2; comp.attack.value = 0.01; comp.release.value = 0.25; comp.knee.value = 12;
    this.master.connect(comp); comp.connect(c.destination);
    this.bus = c.createGain(); this.busLP = c.createBiquadFilter(); this.busLP.type = 'lowpass'; this.busLP.frequency.value = 9000;
    this.pan = c.createStereoPanner ? c.createStereoPanner() : null;
    this.bus.connect(this.busLP); if (this.pan) { this.busLP.connect(this.pan); this.pan.connect(this.master); } else this.busLP.connect(this.master);
    // reverb send (tunnel + valleys)
    this.rev = c.createConvolver(); this.rev.buffer = reverbIR(c); this.revSend = c.createGain(); this.revSend.gain.value = 0.0; this.revOut = c.createGain(); this.revOut.gain.value = 0.9;
    this.busLP.connect(this.revSend); this.revSend.connect(this.rev); this.rev.connect(this.revOut); this.revOut.connect(this.master);
    this.click = clickBuffer(c); this.chuff = chuffBuffer(c);
    // wheel + chuff buses
    this.wheelGain = c.createGain(); this.wheelGain.gain.value = 1; this.wheelGain.connect(this.bus);
    this.chuffGain = c.createGain(); this.chuffGain.gain.value = 1; this.chuffLP = c.createBiquadFilter(); this.chuffLP.type = 'lowpass'; this.chuffLP.frequency.value = 900; this.chuffGain.connect(this.chuffLP); this.chuffLP.connect(this.bus);
    // continuous layers: rumble, wind, hiss
    this.rumble = this._loop(noiseBuffer(c, 4, 'brown', 3)); this.rumbleLP = c.createBiquadFilter(); this.rumbleLP.type = 'lowpass'; this.rumbleLP.frequency.value = 180; this.rumbleG = c.createGain(); this.rumbleG.gain.value = 0;
    this.rumble.connect(this.rumbleLP); this.rumbleLP.connect(this.rumbleG); this.rumbleG.connect(this.bus);
    this.wind = this._loop(noiseBuffer(c, 5, 'pink', 4)); this.windBP = c.createBiquadFilter(); this.windBP.type = 'bandpass'; this.windBP.frequency.value = 520; this.windBP.Q.value = 0.55; this.windG = c.createGain(); this.windG.gain.value = 0;
    this.wind.connect(this.windBP); this.windBP.connect(this.windG); this.windG.connect(this.bus);
    this.lfo = c.createOscillator(); this.lfo.frequency.value = 0.13; this.lfoG = c.createGain(); this.lfoG.gain.value = 140; this.lfo.connect(this.lfoG); this.lfoG.connect(this.windBP.frequency); this.lfo.start();
    this.hiss = this._loop(noiseBuffer(c, 3, 'white', 6)); this.hissHP = c.createBiquadFilter(); this.hissHP.type = 'highpass'; this.hissHP.frequency.value = 3800; this.hissG = c.createGain(); this.hissG.gain.value = 0;
    this.hiss.connect(this.hissHP); this.hissHP.connect(this.hissG); this.hissG.connect(this.bus);
    // evening: crickets
    this.cricketG = c.createGain(); this.cricketG.gain.value = 0; this.cricketG.connect(this.master);
    for (const [f, rate] of [[4180, 38], [4420, 43], [3900, 34]]) {
      const o = c.createOscillator(); o.frequency.value = f; const am = c.createGain(); am.gain.value = 0; const l = c.createOscillator(); l.frequency.value = rate; l.type = 'square';
      const lg = c.createGain(); lg.gain.value = 0.5; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 40; l.connect(lp); lp.connect(lg); lg.connect(am.gain); o.connect(am); am.connect(this.cricketG); o.start(); l.start();
      const slow = c.createOscillator(); slow.frequency.value = 0.21 + Math.random() * 0 + rate * 0.002; const sg = c.createGain(); sg.gain.value = 0.35; slow.connect(sg); sg.connect(am.gain); slow.start();
    }
    this.started = false;
  }
  _loop(buf) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; }
  get now() { return this.ctx.currentTime; }

  /** Ramp mix parameters toward targets at time t (seconds on the context clock). */
  setMix(m, t, tc = 0.15, live = true) {
    const set = (p, v) => { if (live) p.setTargetAtTime(v, t, tc); else p.linearRampToValueAtTime(v, t); };
    set(this.master.gain, m.master ?? 1); set(this.busLP.frequency, m.lowpass ?? 9000);
    set(this.rumbleG.gain, m.rumble ?? 0); set(this.rumbleLP.frequency, m.rumbleFreq ?? 180);
    set(this.windG.gain, m.wind ?? 0); set(this.windBP.frequency, m.windFreq ?? 520); set(this.hissG.gain, m.hiss ?? 0);
    set(this.wheelGain.gain, m.wheels ?? 1); set(this.chuffGain.gain, m.chuff ?? 0.4); set(this.chuffLP.frequency, m.chuffFreq ?? 900);
    set(this.revSend.gain, m.reverb ?? 0); set(this.cricketG.gain, m.crickets ?? 0);
    if (this.pan) set(this.pan.pan, m.pan ?? 0);
  }

  /**
   * Schedule rail-joint hits + chuffs for a stretch of constant-speed travel.
   * Position of the loco head at time t is headS0 + v (t - t0). gainFn(axle, t) -> 0..1; chuffFn(t) -> 0..1.
   */
  scheduleRun(t0, t1, headS0, v, axles, gainFn, chuffFn, jitterSeed = 1) {
    if (v <= 0.5) return;
    const rnd = mulberry32((jitterSeed * 7919 + Math.floor(t0 * 100)) >>> 0), c = this.ctx;
    for (const a of axles) {
      const sA0 = headS0 - a.d;                                   // axle position at t0
      for (let j = Math.ceil(sA0 / JOINT); ; j++) {
        const t = t0 + (j * JOINT - sA0) / v;
        if (t >= t1) break;
        if (t < t0) continue;
        const g = gainFn(a, t) * (0.75 + 0.5 * rnd());
        if (g < 0.004) continue;
        const src = c.createBufferSource(); src.buffer = this.click; src.playbackRate.value = 0.86 + rnd() * 0.3;
        const gn = c.createGain(); gn.gain.value = g; src.connect(gn); gn.connect(this.wheelGain); src.start(Math.max(0, t + (rnd() - 0.5) * 0.004));
      }
    }
    const wheelC = 2 * Math.PI * 0.98, rate = (4 * v) / wheelC;
    for (let t = t0 + rnd() / rate, n = 0; t < t1; t += 1 / rate, n++) {
      const lvl = chuffFn(t); if (lvl < 0.01) continue;
      const pulse = n % 4 === 0 ? 1.0 : 0.55;
      const src = c.createBufferSource(); src.buffer = this.chuff; src.playbackRate.value = 0.9 + rnd() * 0.2;
      const gn = c.createGain(); gn.gain.value = lvl * pulse * (0.8 + 0.4 * rnd()); src.connect(gn); gn.connect(this.chuffGain); src.start(t);
    }
  }

  /** A steam whistle heard from far away: three detuned reeds, slow swell, long echo. */
  horn(t, dur = 2.2, level = 0.5, far = 1) {
    const c = this.ctx, g = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500 - far * 500;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level * 0.8, t + 0.22); g.gain.setValueAtTime(level * 0.85, t + dur * 0.55); g.gain.linearRampToValueAtTime(level * 0.9, t + dur * 0.62); g.gain.exponentialRampToValueAtTime(0.0008, t + dur + 0.9);
    g.connect(lp); lp.connect(this.master);
    const echo = c.createDelay(2); echo.delayTime.value = 0.62; const fb = c.createGain(); fb.gain.value = 0.35 * far; const ew = c.createGain(); ew.gain.value = 0.5 * far;
    lp.connect(echo); echo.connect(fb); fb.connect(echo); echo.connect(ew); ew.connect(this.master); lp.connect(this.revSend);
    const chord = [[392, 1], [494, 0.8], [587, 0.55], [196.5, 0.6]];
    for (const [f, a] of chord) for (const det of [-0.7, 0.7]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * 0.97, t); o.frequency.linearRampToValueAtTime(f * (1 + det * 0.002), t + 0.3); o.detune.value = det * 6;
      const og = c.createGain(); og.gain.value = a * 0.09; o.connect(og); og.connect(g); o.start(t); o.stop(t + dur + 1);
    }
    const sh = this._loop2(noiseBuffer(c, 1, 'white', 8)); const sg = c.createGain(); sg.gain.value = 0.02; sh.connect(sg); sg.connect(g); sh.stop(t + dur + 1);
  }
  _loop2(buf) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; }
  /** A couple of evening birds (sine chirps). */
  bird(t, level = 0.05, seed = 1) {
    const c = this.ctx, rnd = mulberry32(seed * 131 + 7), n = 3 + Math.floor(rnd() * 4), base = 2600 + rnd() * 1800;
    for (let i = 0; i < n; i++) {
      const o = c.createOscillator(), g = c.createGain(), tt = t + i * (0.13 + rnd() * 0.05); o.type = 'sine';
      o.frequency.setValueAtTime(base * (0.9 + rnd() * 0.3), tt); o.frequency.exponentialRampToValueAtTime(base * (1.15 + rnd() * 0.5), tt + 0.09);
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(level, tt + 0.015); g.gain.exponentialRampToValueAtTime(0.0005, tt + 0.1);
      o.connect(g); g.connect(this.master); o.start(tt); o.stop(tt + 0.12);
    }
  }
}

/** Axle layout (offset behind the head, rough gain weight) for the whole train. */
export function axleLayout(TRAIN, pieceCentreOffset) {
  const out = [];
  let id = 0;
  for (const z of [-4.5, -3.5, -1.3, 0.55, 2.4]) out.push({ id: id++, d: TRAIN.locoLen / 2 + z, w: 1.0 });
  for (const z of [-2.2, 0, 2.2]) out.push({ id: id++, d: pieceCentreOffset(-1) + z, w: 0.9 });
  for (let i = 0; i < TRAIN.cars; i++) for (const bz of [-TRAIN.carLen / 2 + 3, TRAIN.carLen / 2 - 3]) for (const dz of [-0.9, 0.9]) out.push({ id: id++, d: pieceCentreOffset(i) + bz + dz, w: 1.0, car: i });
  return out;
}
