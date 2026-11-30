// What the listener hears, as pure functions of the shot state. Used live and for the film's offline soundtrack.
import { clamp, lerp, smoothstep } from './rng.js';
import { shotCamera, headSAt } from './shots.js';
import { TRAIN, trainLength } from './train.js';
import { tunnelInfo } from './track.js';

const LAT = { drone: 52, trackside: 5, bridge: 340, window: 1.4, tunnel: 1.2, fields: 58 };

/** Where the listener is along the track, how far to the side, and whether inside the coach. */
export function listener(shot, t) {
  const cam = shotCamera(shot, t);
  return { s: cam.anchorS, lat: LAT[shot.type] ?? 40, interior: !!cam.interior, cam };
}
/** Gap (m) between the listener and the nearest part of the train along the track. */
export function trainGap(headS, s) { const tail = headS - trainLength(); return s > headS ? s - headS : s < tail ? tail - s : 0; }

/** Attenuation for a sound source at track position sSrc heard by the listener. */
export function attenuate(l, sSrc, ref, base = 1) {
  const d = Math.hypot(sSrc - l.s, l.lat);
  return base / (1 + Math.pow(d / ref, 1.35));
}
/** Mix parameters at local time t of `shot`, time-of-day u. */
export function mixAt(shot, t, u, headS = headSAt(shot, t)) {
  const l = listener(shot, t), gap = trainGap(headS, l.s), prox = 1 / (1 + (gap + l.lat) / 28);
  let tun = 0;
  if (shot.type === 'tunnel') { const ti = tunnelInfo(shot.k); const camS = l.s; tun = camS > ti.s0 - 20 && camS < ti.s1 + 25 ? smoothstep(ti.s1 + 25, ti.s1 - 10, camS) * smoothstep(ti.s0 - 20, ti.s0 + 5, camS) : 0; }
  const m = { master: 1, lowpass: 9000, rumble: 0.16 + 0.5 * prox, rumbleFreq: 140 + 160 * prox, wind: 0.16, windFreq: 520, hiss: 0.0, reverb: 0.04 + 0.7 * tun, crickets: clamp((u - 0.58) / 0.35, 0, 1) * 0.06, pan: 0, chuffFreq: 700 + 600 * prox };
  switch (shot.type) {
    case 'window': Object.assign(m, { lowpass: 3600, rumble: 0.5, rumbleFreq: 230, wind: 0.09, windFreq: 380, hiss: 0.012, chuffFreq: 380 }); break;
    case 'trackside': {
      const pass = shot.tPass ?? 2.5; m.wind = 0.1 + 0.2 * prox; m.windFreq = 520 + 500 * prox; m.hiss = 0.06 * prox * prox;
      m.lowpass = lerp(6000, 9500, clamp(prox * 2, 0, 1)); m.pan = lerp(-0.45, 0.5, smoothstep(pass - 1.2, pass + 3.2, t)); break;
    }
    case 'drone': m.wind = 0.26; m.windFreq = 640; m.lowpass = 8000; break;
    case 'fields': m.wind = 0.2; m.windFreq = 560; break;
    case 'bridge': m.wind = 0.24; m.windFreq = 460; m.reverb = 0.28; m.lowpass = 7000; break;
    case 'tunnel': m.lowpass = lerp(9000, 4800, tun); m.rumble = 0.28 + 0.6 * tun; m.rumbleFreq = 160 + 100 * tun; m.wind = lerp(0.2, 0.05, tun); m.hiss = 0.02 * tun; break;
    default: break;
  }
  return { mix: m, listener: l };
}
