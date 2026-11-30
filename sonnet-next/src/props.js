// Instance placement per chunk: trees, bushes, grass tufts, houses. Pure data out (Float32Array matrices),
// built as a resumable generator so the world can spread the work over frames.
import { hash3, fbm, smoothstep, clamp, lerp } from './rng.js';
import { trackX, trackY, trackHeading, terrainH, segmentType, segmentIndex, townInfo, featureCenter, SEED } from './track.js';
import { forestDensity, waterLevelAt, fieldAt, CROPS, typeWeight } from './land.js';
import { CHUNK, NEAR_HALF } from './terrain.js';

const TUFTS = false;   // flat grass cards read as dark cones at this scale; the terrain shader carries the crop instead
const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
class Inst {
  constructor() { this.m = []; this.c = []; }
  push(x, y, z, yaw, sc, tint = [1, 1, 1], scy = sc) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    this.m.push(cs * sc, 0, -sn * sc, 0, 0, scy, 0, 0, sn * sc, 0, cs * sc, 0, x, y, z, 1);
    this.c.push(tint[0], tint[1], tint[2]);
  }
  get count() { return this.c.length / 3; }
  matrices() { return new Float32Array(this.m); }
  colors() { return new Float32Array(this.c); }
}

/** Trees + tufts + houses for chunk `ci`. Positions are chunk-local (z = -(s - s0)). */
export function* propsJob(ci) {
  const s0 = ci * CHUNK, out = { pine: new Inst(), oak: new Inst(), poplar: new Inst(), bush: new Inst(), tuft: new Inst(), house: [new Inst(), new Inst(), new Inst()], church: new Inst() };
  let work = 0;
  const CELL = 6.4;
  // ---- trees on a jittered grid in (u, s)
  const rows = Math.ceil(CHUNK / CELL), halfCols = Math.floor((NEAR_HALF - 10) / CELL);
  for (let r = 0; r < rows; r++) {
    for (let c = -halfCols; c <= halfCols; c++) {
      if (++work % 500 === 0) yield;
      const gs = Math.floor(s0 / CELL) + r, h0 = hash3(gs, c, SEED + 1);
      const s = gs * CELL + hash3(gs, c, 2) * CELL, u = c * CELL + hash3(gs, c, 3) * CELL;
      if (s < s0 || s >= s0 + CHUNK) continue;
      const x = trackX(s) + u;
      const d = forestDensity(x, s);
      if (d < 0.02 || h0 > d) continue;
      if (waterLevelAt(x, s, 1.4) !== null) continue;
      const h = terrainH(x, s);
      if (h > 200) continue;
      if (Math.abs(terrainH(x + 2.5, s) - h) + Math.abs(terrainH(x, s + 2.5) - h) > 4.2) continue;   // steep ground
      const wForest = typeWeight('forest', s, 300), pick = hash3(gs, c, 4), z = -(s - s0), yaw = hash3(gs, c, 5) * 6.283, sc = 0.75 + hash3(gs, c, 6) * 0.75;
      const tint = [0.85 + 0.3 * hash3(gs, c, 7), 0.9 + 0.2 * hash3(gs, c, 8), 0.9 + 0.2 * hash3(gs, c, 9)];
      if (h > 110 || pick < 0.22 + 0.58 * wForest) out.pine.push(x, h - 0.2, z, yaw, sc * (h > 110 ? 1.0 : 1.1), tint);
      else if (pick < 0.8) out.oak.push(x, h - 0.2, z, yaw, sc * 0.95, [0.9 + 0.5 * hash3(gs, c, 10), 0.9 + 0.2 * hash3(gs, c, 11), 0.8]);
      else if (pick < 0.92) out.poplar.push(x, h - 0.2, z, yaw, sc * 0.9, tint);
      else out.bush.push(x, h - 0.1, z, yaw, sc * 0.9, tint);
    }
  }
  // ---- hedgerow poplars + lone oaks along field edges (wheat country)
  for (let s = Math.ceil(s0 / 9) * 9; s < s0 + CHUNK; s += 9) {
    for (const side of [-1, 1]) {
      if (++work % 200 === 0) yield;
      const w = typeWeight('wheat', s, 260); if (w < 0.3) continue;
      const u = side * (48 + 40 * hash3(s | 0, side, 12)), x = trackX(s) + u;
      if (hash3((s / 9) | 0, side, 13) > 0.16 * w) continue;
      if (waterLevelAt(x, s, 1.5) !== null) continue;
      const h = terrainH(x, s);
      out.poplar.push(x, h - 0.2, -(s - s0), hash3(s | 0, side, 14) * 6.28, 0.8 + 0.5 * hash3(s | 0, side, 15), [1, 1, 1]);
    }
  }
  // ---- near-field tufts: grass / wheat clumps close to the line for foreground depth
  for (let s = Math.ceil(s0 / 1.9) * 1.9; TUFTS && s < s0 + CHUNK; s += 1.9) {
    if (++work % 60 === 0) yield;
    const gs = Math.floor(s / 1.9);
    for (let j = 0; j < 22; j++) {
      const u0 = 6.5 + j * 2.2 + hash3(gs, j, 21) * 2.1, side = hash3(gs, j, 22) < 0.5 ? -1 : 1, u = side * u0;
      if (hash3(gs, j, 23) > 0.78 - u0 / 60) continue;
      const ss = s + hash3(gs, j, 24) * 1.9, x = trackX(ss) + u;
      if (forestDensity(x, ss) > 0.5) continue;
      const wl = waterLevelAt(x, ss, 1.6); if (wl !== null) continue;
      const f = fieldAt(x, ss), wheat = typeWeight('wheat', ss, 240) > 0.3 && f.crop <= 3;
      const cc = wheat ? CROPS[f.crop].color : [0.42, 0.48, 0.2];
      const k = 0.85 + 0.3 * hash3(gs, j, 25), hgt = wheat ? 1.0 + 0.5 * hash3(gs, j, 26) : 0.6 + 0.4 * hash3(gs, j, 26);
      out.tuft.push(x, terrainH(x, ss) - 0.05, -(ss - s0), hash3(gs, j, 27) * 6.28, 0.9 + 0.5 * hash3(gs, j, 28), [lin(cc[0]) * k * 1.12, lin(cc[1]) * k * 1.12, lin(cc[2]) * k * 1.12], hgt * 0.9);
    }
  }
  // ---- towns
  const k = segmentIndex(s0 + CHUNK / 2);
  for (let kk = k - 1; kk <= k + 1; kk++) {
    if (segmentType(kk) !== 'town') continue;
    const T = townInfo(kk);
    if (T.s1 < s0 || T.s0 > s0 + CHUNK) continue;
    for (let ps = Math.ceil((T.s0) / 24) * 24; ps < T.s1; ps += 24) {
      if (ps < s0 || ps >= s0 + CHUNK) continue;
      if (++work % 20 === 0) yield;
      for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
        const key = (ps / 24) | 0, hh = hash3(key, side * 3 + row, 61);
        if (hh > 0.74) continue;
        const u = side * (30 + row * 28 + hh * 14), s = ps + (hash3(key, row, 62) - 0.5) * 8, x = trackX(s) + u;
        if (Math.abs(s - T.stationS) < 60 && side < 0 && row === 0) continue;
        if (waterLevelAt(x, s, 2) !== null) continue;
        const yaw = Math.PI - trackHeading(s) + (side < 0 ? 0 : Math.PI) + (hash3(key, row, 63) - 0.5) * 0.25;
        out.house[Math.floor(hash3(key, row + 7, 64) * 3)].push(x, terrainH(x, s) - 0.3, -(s - s0), yaw, 0.95 + 0.2 * hash3(key, row, 65));
      }
    }
    const cs = T.c + 125;
    if (cs >= s0 && cs < s0 + CHUNK) { const x = trackX(cs) + 62; out.church.push(x, terrainH(x, cs) - 0.3, -(cs - s0), -trackHeading(cs), 1.0); }
  }
  return out;
}
