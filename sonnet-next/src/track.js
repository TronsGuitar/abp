// The endless world as pure functions of (x, s). s = distance along the track,
// world z = -s. Everything the renderer builds (terrain, bridge, tunnel, town,
// lake, river, forest density) is derived from here, so it is deterministic
// and testable without a GPU.
import { hash3, fbm, vnoise, smoothstep, clamp, lerp, mulberry32 } from './rng.js';

export const SEED = 7;
export const SEG_LEN = 1500;
export const TYPES = ['wheat', 'bridge', 'forest', 'tunnel', 'town', 'lake'];
const INTRO = ['wheat', 'bridge', 'forest', 'tunnel', 'town', 'lake'];

/** Biome of segment k. First six are a fixed, hand-ordered intro; then pseudo-random, never repeating back to back.
 *  Iterative (walks back to the nearest known segment), so a lookup far from the origin cannot overflow the stack. */
const typeCache = new Map(INTRO.map((t, i) => [i, t]));
export function segmentType(k) {
  if (k < 0) return TYPES[((k % 6) + 6) % 6];
  const hit = typeCache.get(k); if (hit) return hit;
  let j = k; while (!typeCache.has(j - 1)) j--;
  for (let i = j; i <= k; i++) {
    const prev = typeCache.get(i - 1), r = mulberry32(hash3(i, 11, SEED) * 4294967296);
    const bag = ['wheat', 'wheat', 'forest', 'forest', 'bridge', 'tunnel', 'town', 'lake'].filter((x) => x !== prev);
    typeCache.set(i, bag[Math.floor(r() * bag.length)]);
  }
  return typeCache.get(k);
}

export const segmentIndex = (s) => Math.floor(s / SEG_LEN);
/** Centre of the feature in segment k (jittered so spacing is irregular). */
export function featureCenter(k) {
  return k * SEG_LEN + SEG_LEN * 0.5 + (hash3(k, 3, SEED) - 0.5) * 240;
}
/** Next segment index >= fromK whose type matches. */
export function findSegment(type, fromK) {
  for (let k = fromK; k < fromK + 400; k++) if (segmentType(k) === type) return k;
  return fromK;
}

// ---------------------------------------------------------------- the track
export const trackX = (s) => 70 * Math.sin(s / 520 + 1.1) + 38 * Math.sin(s / 187 + 0.4) + 22 * Math.sin(s / 1100);
export function trackHeading(s) { // yaw so that forward = (sin(yaw), 0, -cos(yaw))
  const dx = trackX(s + 1) - trackX(s - 1);
  return Math.atan2(dx, 2);
}
const macro = (x, s) => (fbm(x / 1100, s / 1100, 3, SEED) - 0.5) * 46;
/** Track-bed height: smoothed macro height at the centreline, flattened at bridge/tunnel sites. */
export function trackY(s) {
  let y = 0, w = 0;
  for (let i = -3; i <= 3; i++) { const ss = s + i * 60; y += macro(trackX(ss), ss) * (1 - Math.abs(i) / 4); w += 1 - Math.abs(i) / 4; }
  y = y / w + 14;
  const k = segmentIndex(s), c = featureCenter(k), type = segmentType(k);
  if (type === 'bridge' || type === 'tunnel') {
    const flat = trackYRaw(c);
    const e = smoothstep(430, 140, Math.abs(s - c));
    y = lerp(y, flat, e);
  }
  return y;
}
function trackYRaw(c) {
  let y = 0, w = 0;
  for (let i = -3; i <= 3; i++) { const ss = c + i * 60; y += macro(trackX(ss), ss) * (1 - Math.abs(i) / 4); w += 1 - Math.abs(i) / 4; }
  return y / w + 14;
}

// ------------------------------------------------------------ feature layout
export const BRIDGE = { half: 160, valleyDepth: 44, sigma: 105 };
export function bridgeInfo(k) {
  const c = featureCenter(k);
  return { c, s0: c - BRIDGE.half, s1: c + BRIDGE.half, deckY: trackY(c), valleyY: trackY(c) - BRIDGE.valleyDepth };
}
const TUN = { plateau: 120, ramp: 170, H: 58 };
const tunEnv = (d) => smoothstep(0, 1, clamp(1 - (d - TUN.plateau) / TUN.ramp, 0, 1));
export function tunnelInfo(k) {
  const c = featureCenter(k);
  let lo = TUN.plateau, hi = TUN.plateau + TUN.ramp; // distance from centre where hill height == 11m
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (tunEnv(m) * TUN.H > 11) lo = m; else hi = m; }
  return { c, s0: c - lo, s1: c + lo, half: lo, y: trackY(c) };
}
export function lakeInfo(k) {
  const c = featureCenter(k), side = hash3(k, 5, SEED) > 0.5 ? 1 : -1;
  return { c, side, cx: trackX(c) + side * 200, rx: 150, rs: 230, y: trackY(c) - 2.2 };
}
export function townInfo(k) {
  const c = featureCenter(k);
  return { c, s0: c - 260, s1: c + 260, stationS: c, name: stationName(k), y: trackY(c) };
}
export function stationName(k) {
  const A = ['Ash', 'Wren', 'Elm', 'Hollow', 'Mar', 'Kest', 'Aln', 'Brook', 'Thorn', 'Fen', 'Cald', 'Dun', 'Linden', 'Rowan', 'Sil'];
  const B = ['field', 'ford', 'mere', 'wick', 'ton', 'bridge', 'combe', 'holm', 'by', 'stead', 'vale', 'worth'];
  return A[Math.floor(hash3(k, 41, SEED) * A.length)] + B[Math.floor(hash3(k, 43, SEED) * B.length)];
}
/** River meander centreline x(s) for wheat segments; width tapers to 0 at the ends of its reach. */
export function riverInfo(k) {
  const c = featureCenter(k), side = hash3(k, 9, SEED) > 0.5 ? 1 : -1;
  return { c, side, reach: 620 };
}
export function riverX(k, s) { const r = riverInfo(k); return trackX(s) + r.side * (115 + 32 * Math.sin(s / 150 + k)); }
export function riverWidth(k, s) { const r = riverInfo(k); return 17 * smoothstep(r.reach, r.reach * 0.35, Math.abs(s - r.c)); }
export function riverY(k, s) { return macro(riverX(k, s), s) * 0.55 + 14 - 3.4; }

// --------------------------------------------------------------- terrain
function baseNatural(x, s, dx) {
  const open = smoothstep(25, 300, dx);
  let h = macro(x, s);
  h += (fbm(x / 95, s / 95, 4, SEED + 1) - 0.5) * 16 * (0.25 + 0.75 * open);
  h += (fbm(x / 21, s / 21, 2, SEED + 2) - 0.5) * 2.2 * open;
  // far mountain ranges
  const m = smoothstep(650, 2300, dx);
  if (m > 0) h += m * (60 + 360 * Math.pow(fbm(x / 1500, s / 1500, 4, SEED + 5), 1.6));
  return h + 14;
}

/** Terrain height at world position (x, s). Includes all carved features. */
export function terrainH(x, s) {
  const tx = trackX(s), dx = Math.abs(x - tx);
  const k = segmentIndex(s), type = segmentType(k);
  let h = baseNatural(x, s, dx);
  const ty = trackY(s);

  // Neighbouring segments' features overlap segment borders, so evaluate prev/this/next.
  for (let kk = k - 1; kk <= k + 1; kk++) {
    const t = segmentType(kk), c = featureCenter(kk);
    if (t === 'bridge') {
      const e = Math.exp(-Math.pow((s - c) / BRIDGE.sigma, 2));
      if (e > 0.003) {
        const vy = trackY(c) - BRIDGE.valleyDepth;
        const widen = 1 - 0.55 * smoothstep(0, 500, dx); // narrower far from track
        const carved = h - BRIDGE.valleyDepth * e * widen - (e > 0.5 ? 6 : 0) * (e - 0.5);
        const floorW = smoothstep(0.5, 0.88, e) * (1 - smoothstep(300, 600, dx));
        const sr = c + 34 * Math.sin(x / 95 + kk);
        const dr = Math.abs(s - sr);
        const bed = vy + 0.7 + 2.2 * fbm(x / 40, s / 40, 2, SEED + 8) - 3.4 * (1 - smoothstep(0, 24, dr));
        h = lerp(carved, bed, floorW);
      }
    } else if (t === 'tunnel') {
      // handled below (hill raises terrain; track-corridor logic differs)
    } else if (t === 'lake') {
      const L = lakeInfo(kk);
      const ex = (x - L.cx) / L.rx, es = (s - L.c) / L.rs;
      const d = Math.hypot(ex, es);
      if (d < 2.2) {
        const bowl = L.y - 5.5 * (1 - smoothstep(0.55, 0.96, d)) + 0.7 * smoothstep(0.96, 1.25, d);
        h = lerp(bowl, h, smoothstep(1.1, 2.1, d));
        if (d < 1.15) h = bowl;
      }
    } else if (t === 'wheat') {
      const w = riverWidth(kk, s);
      if (w > 0.4) {
        const rx = riverX(kk, s), dr = Math.abs(x - rx), ry = riverY(kk, s);
        const bank = ry + 1.3 * smoothstep(w * 0.8, w * 2.3, dr) + 0.5 * smoothstep(w * 2.3, w * 4.5, dr);
        const bed = ry - 2.4 * (1 - smoothstep(0, w * 0.85, dr));
        const prof = dr < w ? bed : bank;
        h = lerp(prof, h, smoothstep(w * 2, w * 7, dr));
        if (dr < w * 0.9) h = Math.min(h, prof);
      }
    }
  }

  // Tunnel hill
  if (type === 'tunnel' || segmentType(k - 1) === 'tunnel' || segmentType(k + 1) === 'tunnel') {
    for (let kk = k - 1; kk <= k + 1; kk++) {
      if (segmentType(kk) !== 'tunnel') continue;
      const c = featureCenter(kk), d = Math.abs(s - c);
      const env = tunEnv(d);
      const lat = Math.exp(-Math.pow(dx / 230, 2));
      const ti = tunnelInfo(kk);
      const crest = (fbm(x / 70, s / 70, 3, SEED + 9) - 0.5) * 8;
      const hillTop = ti.y + (TUN.H * lat + 5) * env + crest * env;
      h = lerp(h, hillTop, env * lat);
      if (d < ti.half && dx < 16) h = Math.max(h, ti.y + 12);
    }
  }

  // Corridor: embankment/cutting that carries the railway on its grade.
  let cw = smoothstep(7, 22, dx);                // 0 on the bed -> 1 away from the line
  const cut = smoothstep(0, 1, 1 - dx / 150);    // gentle graded shoulder
  let target = ty - 0.35;
  for (let kk = k - 1; kk <= k + 1; kk++) {
    if (segmentType(kk) === 'tunnel') {
      const ti = tunnelInfo(kk);
      if (Math.abs(s - featureCenter(kk)) < ti.half + 26) {
        const inside = smoothstep(ti.half + 26, ti.half - 4, Math.abs(s - featureCenter(kk)));
        cw = lerp(cw, 1, inside);             // inside the hill: leave the hill untouched
      }
    }
    if (segmentType(kk) === 'bridge') {
      const bi = bridgeInfo(kk);
      const onB = smoothstep(BRIDGE.half + 40, BRIDGE.half - 10, Math.abs(s - bi.c));
      if (onB > 0) cw = lerp(cw, 1, onB);   // no embankment on the span
    }
  }
  const shoulder = lerp(target, h, smoothstep(12, 70, dx));
  h = lerp(shoulder, h, cw);
  // Towns are flattened.
  for (let kk = k - 1; kk <= k + 1; kk++) {
    if (segmentType(kk) !== 'town') continue;
    const T = townInfo(kk);
    const e = smoothstep(330, 150, Math.abs(s - T.c)) * smoothstep(300, 70, dx);
    if (e > 0) h = lerp(h, ty - 0.9 + (fbm(x / 60, s / 60, 2, SEED + 12) - 0.5) * 1.2, e);   // town ground follows the line's grade
  }
  return h;
}
