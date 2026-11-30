// Land cover as pure functions: which crop, how dense the forest is, where water stands.
import { hash3, fbm, smoothstep, clamp, lerp } from './rng.js';
import {
  SEED, SEG_LEN, segmentType, segmentIndex, featureCenter, trackX, trackY, terrainH,
  lakeInfo, riverX, riverWidth, riverY, bridgeInfo, BRIDGE,
} from './track.js';

/** Weight of a segment type's character at position s, blended smoothly over borders. */
export function typeWeight(type, s, width = 260) {
  const k = segmentIndex(s), f = s / SEG_LEN - k; // 0..1 inside segment
  let w = segmentType(k) === type ? 1 : 0;
  const edge = width / SEG_LEN;
  if (f < edge) w = lerp(w, (segmentType(k - 1) === type ? 1 : 0), 0.5 * (1 - f / edge) * 1.0);
  if (f > 1 - edge) w = lerp(w, (segmentType(k + 1) === type ? 1 : 0), 0.5 * (1 - (1 - f) / edge));
  return w;
}

export const CROPS = [
  { name: 'green wheat', color: [0.42, 0.52, 0.17], row: 0.9 },
  { name: 'golden wheat', color: [0.86, 0.66, 0.23], row: 1.0 },
  { name: 'ripe amber', color: [0.90, 0.56, 0.18], row: 1.0 },
  { name: 'stubble', color: [0.66, 0.54, 0.30], row: 0.6 },
  { name: 'plough', color: [0.34, 0.22, 0.14], row: 0.7 },
  { name: 'meadow', color: [0.40, 0.48, 0.17], row: 0.0 },
];
const CROP_BAG = [0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 4, 5];

/** Voronoi field at (x,s): { crop, edge (metres to border), angle }. */
export function fieldAt(x, s) {
  const th = 0.38, c = Math.cos(th), sn = Math.sin(th);
  const u = (x * c - s * sn) / 140, v = (x * sn + s * c) / 95;
  const iu = Math.floor(u), iv = Math.floor(v);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = iu + i, cy = iv + j;
    const px = cx + 0.15 + 0.7 * hash3(cx, cy, 31), py = cy + 0.15 + 0.7 * hash3(cx, cy, 32);
    const d = Math.hypot(px - u, py - v);
    if (d < d1) { d2 = d1; d1 = d; id = hash3(cx, cy, 33); } else if (d < d2) d2 = d;
  }
  const crop = CROP_BAG[Math.floor(id * CROP_BAG.length)];
  return { crop, edge: (d2 - d1) * 95, angle: id * 3.14159 + th, id };
}

export function forestDensity(x, s) {
  const dx = Math.abs(x - trackX(s));
  const wF = typeWeight('forest', s, 300);
  const base = 0.1 + 0.9 * wF;
  const n = fbm(x / 120, s / 120, 3, SEED + 20);
  let d = smoothstep(0.62 - 0.28 * wF, 0.78 - 0.28 * wF, n) * base + 0.88 * wF * smoothstep(0.3, 0.5, n);
  d *= smoothstep(12, 26, dx);                                 // clear the line
  d *= 1 - 0.8 * typeWeight('town', s, 200) * smoothstep(250, 40, dx);
  return clamp(d, 0, 1);
}

/** Standing-water surface height at (x,s), or null. `margin` widens the footprint (for keeping trees dry). */
export function waterLevelAt(x, s, margin = 1) {
  const k = segmentIndex(s);
  for (let kk = k - 1; kk <= k + 1; kk++) {
    const t = segmentType(kk);
    if (t === 'lake') {
      const L = lakeInfo(kk);
      if (Math.hypot((x - L.cx) / L.rx, (s - L.c) / L.rs) < 0.97 * margin) return L.y;
    } else if (t === 'wheat') {
      const w = riverWidth(kk, s);
      if (w > 0.6 && Math.abs(x - riverX(kk, s)) < w * margin) return riverY(kk, s);
    } else if (t === 'bridge') {
      const b = bridgeInfo(kk);
      const sr = b.c + 34 * Math.sin(x / 95 + kk);
      if (Math.abs(x - trackX(b.c)) < 480 && Math.abs(s - sr) < 26 * margin && Math.abs(s - b.c) < 260) return b.valleyY - 0.35;
    }
  }
  return null;
}
