// Cameras, the live director, and the fixed video plan. Everything here is a pure function of time,
// so a renderer can ask "what does the world look like at t = 12.37s?" in any order.
import { hash3, clamp, lerp, smoothstep } from './rng.js';
import {
  SEG_LEN, segmentType, segmentIndex, featureCenter, trackX, trackY, trackHeading, terrainH,
  bridgeInfo, tunnelInfo, townInfo, BRIDGE,
} from './track.js';
import { TRAIN, pieceCentreOffset, swayAt, RAIL_TOP } from './train.js';
import { SUN_AZIMUTH } from './timeofday.js';

export const TRAIN_SPEED = 22.5; // m/s  (81 km/h)
export const SHOT_TYPES = ['drone', 'trackside', 'bridge', 'window', 'tunnel'];
export const CYCLE = { golden: 600, hold: 40, fade: 3 };

// ------------------------------------------------------------ track frame helpers
export function frame(s) {
  const yaw = trackHeading(s);
  return { fwd: [Math.sin(yaw), 0, -Math.cos(yaw)], right: [Math.cos(yaw), 0, Math.sin(yaw)], yaw };
}
export function trackPoint(s, lateral = 0, up = 0) {
  const { right } = frame(s);
  return [trackX(s) + right[0] * lateral, trackY(s) + up, -s + right[2] * lateral];
}
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const drift = (t, seed, f = 0.23) => Math.sin(t * f + seed * 6.1) * 0.6 + Math.sin(t * f * 2.31 + seed * 3.3) * 0.4;
const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const groundAt = (p) => terrainH(p[0], -p[2]);
const keepAbove = (p, min) => { const g = groundAt(p) + min; if (p[1] < g) p[1] = g; return p; };

// ---------------------------------------------------------------- feature search
/** Centre of the next feature of `type` beyond `fromS` (at least `minAhead` metres away). */
export function nextFeature(type, fromS, minAhead = 0) {
  for (let k = Math.max(0, segmentIndex(fromS)); k < segmentIndex(fromS) + 500; k++) {
    if (segmentType(k) === type && featureCenter(k) > fromS + minAhead) return { k, s: featureCenter(k) };
  }
  return { k: 0, s: featureCenter(0) };
}

// ----------------------------------------------------------------------- shots
/**
 * A shot places the train so something interesting happens during it, then lets it run at constant speed.
 * { type, dur, headS0, k, seed, side } — headS0 = loco head position along the track at shot start.
 */
export function makeShot(type, anchorK, dur, seed = 1, v = TRAIN_SPEED) {
  const k = anchorK;
  const sh = { type, dur, k, seed, v, headS0: featureCenter(k) - v * dur * 0.5, side: 1 };
  switch (type) {
    case 'bridge': {
      const b = bridgeInfo(k);
      sh.headS0 = b.s0 - 1.6 * v + 12;
      Object.assign(sh, pickBridgeVantage(k, seed));
      break;
    }
    case 'tunnel': {
      const ti = tunnelInfo(k);
      sh.headS0 = ti.s1 + 20.4 - v * Math.min(3.6, dur * 0.45);   // the camera clears the portal about 3.6 s in
      break;
    }
    case 'trackside': {
      sh.tPass = 2.5;
      sh.camS = featureCenter(k);
      sh.headS0 = sh.camS - v * sh.tPass;
      break;
    }
    case 'fields': {
      sh.camS = featureCenter(k) + 60;
      sh.headS0 = sh.camS + 125 - v * 2.6;                           // loco enters frame left-of-centre, steaming off toward the sun
      break;
    }
    case 'window': sh.headS0 = featureCenter(k) - v * dur * 0.5; break;
    default: break; // drone
  }
  return sh;
}

/** Choose the side/distance of the bridge-wide vantage with clear line of sight over the valley. */
export function pickBridgeVantage(k, seed = 1) {
  const b = bridgeInfo(k);
  const mid = trackPoint(b.c, 0, 1);
  let best = { side: 1, dist: 340, score: -1e9 };
  for (const side of [1, -1]) for (const dist of [300, 340, 390, 440]) {
    const fr = frame(b.c);
    const cam = [mid[0] + fr.right[0] * side * dist, 0, mid[2] + fr.right[2] * side * dist];
    cam[1] = Math.max(b.deckY + 22, groundAt(cam) + 9);
    let blocked = 0;
    for (let i = 1; i < 24; i++) { // line of sight to the deck and to both ends of the bridge
      for (const ds of [-150, 0, 150]) {
        const tgt = trackPoint(b.c + ds, 0, 1.5);
        const p = [lerp(cam[0], tgt[0], i / 24), lerp(cam[1], tgt[1], i / 24), lerp(cam[2], tgt[2], i / 24)];
        if (groundAt(p) > p[1] - 1) blocked++;
      }
    }
    const sunSide = side === 1 ? 0.2 : 0; // slight preference for the right (backlit) side
    const score = -blocked * 10 - Math.abs(dist - 310) * 0.02 + sunSide + hash3(k, side, seed) * 0.01;
    if (score > best.score) best = { side, dist, score };
  }
  return { side: best.side, vantageDist: best.dist };
}

/** The train's loco-head position at time t within the shot. */
export const headSAt = (shot, t) => shot.headS0 + shot.v * t;

/**
 * Camera for `shot` at local time t (seconds from the shot's start).
 * Returns { pos, look, fov, roll, interior, shadowSize, anchorS }.
 */
export function shotCamera(shot, t, headSOverride) {
  const v = shot.v, headS = headSOverride ?? headSAt(shot, t), d = clamp(t / shot.dur, 0, 1);
  const sd = shot.seed;
  switch (shot.type) {
    case 'drone': {
      const sc = headS - 46;
      const ang = -0.5 + (hash3(sd, 1, 2) - 0.5) * 0.3 + 0.06 * t;            // slow orbit forward
      const R = 112 - 10 * d + 4 * drift(t, sd, 0.4), H = 30 + 4 * Math.sin(t * 0.37) - 3 * d;
      const c = trackPoint(sc, 0, 0), fr = frame(sc);
      const off = [fr.right[0] * Math.cos(ang) + fr.fwd[0] * Math.sin(ang), 0, fr.right[2] * Math.cos(ang) + fr.fwd[2] * Math.sin(ang)];
      const pos = keepAbove([c[0] + off[0] * R, c[1] + H, c[2] + off[2] * R], 7);
      const look = add(trackPoint(sc + 10, 0, 2.2), [drift(t, sd, 0.3) * 1.5, drift(t, sd + 2, 0.27) * 0.8, 0]);
      return { pos, look, fov: lerp(36, 31, ease(d)), roll: 0.012 * drift(t, sd, 0.2), interior: false, shadowSize: 300, anchorS: sc };
    }
    case 'trackside': {
      const sCam = shot.camS, lat = shot.lat ?? -4.9, fr = frame(sCam);
      const pos = trackPoint(sCam, lat, 0.88);
      pos[1] = Math.max(pos[1], groundAt(pos) + 0.8) + 0.0;
      // pan from looking down the line towards the oncoming loco, round to follow the carriages
      const psi = lerp(0.2, 1.05, ease((d - 0.1) / 0.8)) * (shot.lat && Math.abs(shot.lat) > 7 ? 0.72 : 1);
      const dirAng = fr.yaw + psi;                                  // yaw measured so + turns right (towards the track)
      const dir = [Math.sin(dirAng), 0.02 + 0.015 * Math.sin(t * 1.3), -Math.cos(dirAng)];
      return { pos: add(pos, [0, 0.03 * Math.sin(t * 17) * Math.min(1, Math.abs(headS - sCam) < 90 ? 1 : 0), 0]), look: add(pos, dir, 40), fov: lerp(52, 46, d), roll: 0.004 * Math.sin(t * 9) * (Math.abs(headS - sCam) < 60 ? 1 : 0), interior: false, shadowSize: 120, anchorS: sCam };
    }
    case 'fields': {
      const sCam = shot.camS, lat = 58 + 5 * d, fr = frame(sCam);
      const pos = trackPoint(sCam, lat, 0);
      pos[1] = groundAt(pos) + 2.2 + 0.4 * d;
      const aim = SUN_AZIMUTH;                                      // sun azimuth in world (x = cos, z = sin)
      const dirH = [Math.cos(aim), 0, Math.sin(aim)];
      const dir = [dirH[0] * 0.985, 0.055 + 0.01 * d, dirH[2] * 0.985];
      return { pos, look: add(pos, dir, 60), fov: lerp(40, 34, d), roll: 0, interior: false, shadowSize: 360, anchorS: sCam };
    }
    case 'bridge': {
      const b = bridgeInfo(shot.k), fr = frame(b.c), side = shot.side, dist = shot.vantageDist;
      const mid = trackPoint(b.c, 0, 0);
      const slide = (d - 0.5) * 26;
      const pos = [mid[0] + fr.right[0] * side * dist + fr.fwd[0] * slide, 0, mid[2] + fr.right[2] * side * dist + fr.fwd[2] * slide];
      pos[1] = Math.max(b.deckY + 21 - 3 * d, groundAt(pos) + 9);
      const look = trackPoint(b.c - 8 + 18 * d, 0, -9);
      return { pos, look, fov: lerp(28, 25, ease(d)), roll: 0, interior: false, shadowSize: 520, anchorS: b.c };
    }
    case 'window': {
      const car = 2, sC = headS - pieceCentreOffset(car), sw = swayAt(sC);
      const c = trackPoint(sC, 0, 0), fr = frame(sC);
      // seated at a right-hand window seat, looking diagonally forward across the table at the opposite windows
      const lat = 0.9, lon = 0.06 + 0.06 * drift(t, sd, 0.2);    // right-hand window seat, between table and seat back
      const pos = [c[0] + fr.right[0] * lat + fr.fwd[0] * lon, c[1] + RAIL_TOP + TRAIN.floorY + 1.12 + sw.bob, c[2] + fr.right[2] * lat + fr.fwd[2] * lon];
      const turn = -0.22 - 0.62 * ease(d) + 0.08 * drift(t, sd + 1, 0.17);   // radians left of forward: a slow pan across the aisle toward the sun-filled windows
      const dir = [fr.fwd[0] * Math.cos(turn) + fr.right[0] * Math.sin(turn), -0.05 + 0.03 * drift(t, sd, 0.3), fr.fwd[2] * Math.cos(turn) + fr.right[2] * Math.sin(turn)];
      return { pos, look: add(pos, dir, 10), fov: 52, roll: sw.roll * 1.2, interior: true, shadowSize: 70, anchorS: sC, carIndex: car };
    }
    case 'tunnel': {
      const sCam = headS - 20.4;                                  // perched at the back of the tender, looking over the loco
      const pos = trackPoint(sCam, 0.15, 5.4 + 0.05 * Math.sin(t * 0.8));
      const sw = swayAt(sCam);
      const look = trackPoint(sCam + 90, drift(t, sd, 0.3) * 1.0, 2.7 + 1.0 * d);
      return { pos, look, fov: lerp(50, 42, d), roll: sw.roll * 0.6, interior: false, shadowSize: 150, anchorS: sCam, tunnelK: shot.k };
    }
    default: throw new Error('unknown shot type ' + shot.type);
  }
}

// ------------------------------------------------------------------- time of day
/** Live progression: golden hour -> dusk over ~10 minutes, hold, dip to black, start again. */
export function liveTod(t) {
  const total = CYCLE.golden + CYCLE.hold + CYCLE.fade * 2, tt = t % total;
  if (tt < CYCLE.golden) return { u: tt / CYCLE.golden, fade: tt < CYCLE.fade ? smoothstep(0, CYCLE.fade, tt) : 1 };
  if (tt < CYCLE.golden + CYCLE.hold - CYCLE.fade) return { u: 1, fade: 1 };
  if (tt < CYCLE.golden + CYCLE.hold) return { u: 1, fade: 1 - smoothstep(CYCLE.golden + CYCLE.hold - CYCLE.fade, CYCLE.golden + CYCLE.hold, tt) };
  return { u: 0, fade: smoothstep(CYCLE.golden + CYCLE.hold, CYCLE.golden + CYCLE.hold + CYCLE.fade, tt) };
}

// ---------------------------------------------------------------------- director
/** Endless live director: cuts every 6-10 s, never the same shot twice in a row, always a flattering place. */
export class Director {
  constructor(seed = 1, startS = 0) { this.seed = seed; this.shots = []; this.cursor = startS; this.tEnd = 0; this.last = ''; this.bag = []; }
  _nextType() {
    if (this.shots.length === 0) return 'drone';          // open on the golden-hour chase, always
    if (!this.bag.length) {
      const b = SHOT_TYPES.slice();
      for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(hash3(this.shots.length, i, this.seed) * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
      if (b[0] === this.last) b.push(b.shift());
      this.bag = b;
    }
    return this.bag.shift();
  }
  _extend() {
    const n = this.shots.length, type = this._nextType();
    const dur = 6 + Math.round(hash3(n, 77, this.seed) * 4 * 2) / 2;          // 6..10 s in half-second steps
    const want = { drone: ['wheat', 'lake', 'forest', 'town'], trackside: ['wheat', 'forest', 'lake'], bridge: ['bridge'], window: ['forest', 'town', 'wheat'], tunnel: ['tunnel'] }[type];
    let best = null;
    for (const w of want) { const f = nextFeature(w, this.cursor, 500); if (!best || f.s < best.s) best = f; }
    const shot = makeShot(type, best.k, dur, hash3(n, 5, this.seed) * 100 | 0);
    shot.t0 = this.tEnd;
    this.tEnd += dur; this.cursor = shot.headS0 + shot.v * dur + 400; this.last = type;
    this.shots.push(shot);
    return shot;
  }
  /** Shot active at global time t >= 0 and the time within it. */
  at(t) {
    while (this.tEnd <= t) this._extend();
    let lo = 0, hi = this.shots.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.shots[m].t0 <= t) lo = m; else hi = m - 1; }
    const shot = this.shots[lo];
    return { shot, t: t - shot.t0, index: lo };
  }
}

// ------------------------------------------------------------------- video plan
/** Seven-plus clean segments, hard cuts, golden hour -> dusk. Each entry: type, anchor segment, duration, tod range. */
export const VIDEO_PLAN = [
  { name: 'Drone chase over the wheat, golden hour', type: 'drone', k: 0, dur: 8, u0: 0.02, u1: 0.1, seed: 4 },
  { name: 'Window seat', type: 'window', k: 2, dur: 8, u0: 0.14, u1: 0.22, seed: 3 },
  { name: 'Wide on the viaduct', type: 'bridge', k: 1, dur: 8, u0: 0.26, u1: 0.35, seed: 2 },
  { name: 'Trackside', type: 'trackside', k: 2, dur: 7, u0: 0.39, u1: 0.46, seed: 5 },
  { name: 'Out of the tunnel into the sun', type: 'tunnel', k: 3, dur: 8, u0: 0.5, u1: 0.58, seed: 6 },
  { name: 'Sunset in the fields', type: 'fields', k: 0, dur: 7, u0: 0.64, u1: 0.72, seed: 7 },
  { name: 'Dusk, lights on, trackside', type: 'trackside', k: 0, dur: 7, u0: 0.78, u1: 0.86, seed: 8, lat: -9.5 },
  { name: 'Dusk, viaduct wide, lights on', type: 'bridge', k: 1, dur: 7, u0: 0.9, u1: 0.99, seed: 9 },
];
export function buildVideoShots(plan = VIDEO_PLAN) {
  let t0 = 0;
  return plan.map((p) => { const sh = makeShot(p.type, p.k, p.dur, p.seed); Object.assign(sh, { t0, name: p.name, u0: p.u0, u1: p.u1 }); if (p.lat) sh.lat = p.lat; t0 += p.dur; return sh; });
}
export const videoDuration = (shots) => shots.reduce((a, s) => a + s.dur, 0);
/** Everything needed to draw the frame at video time t. */
export function videoStateAt(shots, t) {
  let sh = shots[shots.length - 1];
  for (const s of shots) if (t < s.t0 + s.dur) { sh = s; break; }
  const lt = clamp(t - sh.t0, 0, sh.dur);
  return { shot: sh, t: lt, u: lerp(sh.u0, sh.u1, lt / sh.dur), headS: headSAt(sh, lt), cam: shotCamera(sh, lt) };
}
