// Terrain chunks. A chunk covers CHUNK metres of track. Vertices live in track-relative coordinates
// (lateral offset u, distance s) so the mesh follows the meandering line; world x = trackX(s) + u.
import * as THREE from 'three';
import { terrainH, trackX, trackY, segmentIndex, segmentType } from './track.js';
import { fieldAt, CROPS, forestDensity, typeWeight, waterLevelAt } from './land.js';
import { fbm, smoothstep, clamp, lerp, hash3 } from './rng.js';
import { patch } from './globals.js';

export const CHUNK = 150;
export const NEAR_HALF = 480, NEAR_RES = 5;
export const FAR_HALF = 3400, FAR_RES = 34;

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const tmp = new THREE.Color();
const GRASS_A = [0.34, 0.46, 0.14], GRASS_B = [0.52, 0.56, 0.18], DRY = [0.66, 0.58, 0.26];
const FOREST_FLOOR = [0.13, 0.17, 0.07], ROCK = [0.42, 0.37, 0.31], ROCK_HI = [0.52, 0.49, 0.46], SAND = [0.55, 0.48, 0.34];
const BALLAST = [0.31, 0.26, 0.2];

/** Surface colour + crop-row info at a point. Returns [r,g,b (sRGB 0..1), rowAmount, rowAngle]. */
export function surfaceAt(x, s, h, slope, u) {
  const k = segmentIndex(s);
  const n1 = fbm(x / 38, s / 38, 3, 91), n2 = fbm(x / 9, s / 9, 2, 92);
  let c = [lerp(GRASS_A[0], GRASS_B[0], n1), lerp(GRASS_A[1], GRASS_B[1], n1), lerp(GRASS_A[2], GRASS_B[2], n1)];
  const dry = smoothstep(0.55, 0.85, fbm(x / 200, s / 200, 2, 93));
  c = c.map((v, i) => lerp(v, DRY[i], dry * 0.55));
  let row = 0, ang = 0;
  const wheat = typeWeight('wheat', s, 260), other = 0.16 + 0.3 * typeWeight('town', s, 200) + 0.35 * typeWeight('lake', s, 200);
  const fw = clamp(Math.max(wheat, other) * smoothstep(8, 34, Math.abs(u)), 0, 1);
  if (fw > 0.01) {
    const f = fieldAt(x, s), crop = CROPS[f.crop];
    const hedge = 1 - smoothstep(0.8, 3.2, f.edge);
    let fc = crop.color.map((v) => v * (0.92 + 0.16 * n2));
    fc = fc.map((v, i) => lerp(v, [0.14, 0.2, 0.07][i], hedge * 0.85));
    c = c.map((v, i) => lerp(v, fc[i], fw));
    row = crop.row * fw * (1 - hedge); ang = f.angle;
  }
  const ff = forestDensity(x, s);
  if (ff > 0.05) c = c.map((v, i) => lerp(v, FOREST_FLOOR[i], clamp(ff * 1.3, 0, 0.88)));
  const rock = smoothstep(0.42, 0.7, slope) * 0.9 + smoothstep(120, 260, h) * 0.5;
  if (rock > 0.01) { const rc = ROCK.map((v, i) => lerp(v, ROCK_HI[i], smoothstep(160, 330, h))); c = c.map((v, i) => lerp(v, rc[i], clamp(rock, 0, 1))); row *= 1 - clamp(rock, 0, 1); }
  const wl = waterLevelAt(x, s, 1.9);
  if (wl !== null) { const near = 1 - smoothstep(0.0, 2.2, h - wl); c = c.map((v, i) => lerp(v, SAND[i], near * 0.8)); row *= 1 - near; }
  const du = Math.abs(u);
  if (du < 6.5) { const g = 1 - smoothstep(3.6, 6.5, du); c = c.map((v, i) => lerp(v, BALLAST[i], g * 0.8)); row *= 1 - g; }
  return [c[0], c[1], c[2], row, ang];
}

/** Build one chunk mesh geometry. `mode`: 'near' | 'sides' | 'full'. Grid has a 1-cell pad for seamless normals. */
export function* terrainJob(ci, mode) {
  let work = 0;
  const s0 = ci * CHUNK;
  const res = mode === 'full' || mode === 'sides' ? FAR_RES : NEAR_RES;
  const half = mode === 'near' ? NEAR_HALF : FAR_HALF;
  const rows = Math.max(2, Math.round(CHUNK / (mode === 'near' ? NEAR_RES : FAR_RES * 0.8)));
  const dS = CHUNK / rows;
  // lateral columns (non-uniform: fine near the track, coarser far out for 'sides'/'full')
  const us = [];
  const push = (u) => { if (!us.length || u > us[us.length - 1] + 1e-6) us.push(u); };
  if (mode === 'near') for (let u = -half; u <= half + 1e-6; u += res) push(u);
  else if (mode === 'sides') { for (let u = -half; u < -NEAR_HALF + 1e-6; u += res) push(u); push(-NEAR_HALF); push(NEAR_HALF); for (let u = NEAR_HALF + res; u <= half + 1e-6; u += res) push(u); }
  else for (let u = -half; u <= half + 1e-6; u += res) push(u);
  const cols = us.length;

  const PR = rows + 3, PC = cols + 2;        // padded grid
  const H = new Float32Array(PR * PC);
  const X = new Float64Array(PR), Sx = new Float64Array(PR);
  for (let r = 0; r < PR; r++) { const s = s0 + (r - 1) * dS; Sx[r] = s; X[r] = trackX(s); }
  for (let r = 0; r < PR; r++) for (let c = 0; c < PC; c++) {
    const ci2 = clamp(c - 1, 0, cols - 1), extra = c === 0 ? -(us[1] - us[0]) : c === PC - 1 ? us[cols - 1] - us[cols - 2] : 0;
    H[r * PC + c] = terrainH(X[r] + us[ci2] + extra, Sx[r]);
    if (++work % 700 === 0) yield;
  }
  const nV = (rows + 1) * cols;
  const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), col = new Float32Array(nV * 3), absA = new Float32Array(nV * 2), mat = new Float32Array(nV * 2);
  let vi = 0;
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c < cols; c++, vi++) {
      const pr = r + 1, pc = c + 1, h = H[pr * PC + pc], u = us[c], s = s0 + r * dS, x = X[pr] + u;
      const du = (us[Math.min(cols - 1, c + 1)] - us[Math.max(0, c - 1)]) || 2 * res;
      const hx = H[pr * PC + pc + 1] - H[pr * PC + pc - 1], hz = H[(pr + 1) * PC + pc] - H[(pr - 1) * PC + pc];
      // dX in world: lateral spacing du; along s: 2*dS (ignoring tiny meander shear)
      let nx = -hx / du, nz = hz / (2 * dS), ny = 1;                  // world z = -s so dh/dz = -dh/ds
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      pos[vi * 3] = x; pos[vi * 3 + 1] = h; pos[vi * 3 + 2] = -(s - s0);
      nor[vi * 3] = nx; nor[vi * 3 + 1] = ny; nor[vi * 3 + 2] = nz;
      const slope = Math.sqrt(Math.max(0, 1 - ny * ny)) / Math.max(ny, 0.05);
      const sf = surfaceAt(x, s, h, slope, u);
      col[vi * 3] = lin(sf[0]); col[vi * 3 + 1] = lin(sf[1]); col[vi * 3 + 2] = lin(sf[2]);
      absA[vi * 2] = x; absA[vi * 2 + 1] = s; mat[vi * 2] = mode === 'near' ? sf[3] : 0; mat[vi * 2 + 1] = sf[4];
      if (++work % 260 === 0) yield;
    }
  }
  const idx = [];
  const hole = (c) => mode === 'sides' && Math.abs(us[c] + NEAR_HALF) < 1e-6 && Math.abs(us[c + 1] - NEAR_HALF) < 1e-6;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols - 1; c++) {
    if (hole(c)) continue;
    const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
    idx.push(a, b, d, b, e, d);                    // counter-clockwise seen from above (+y)
  }
  // Skirts: drop a curtain around every free edge so LOD seams never show sky through cracks.
  const edges = [];
  const colRun = (c) => { const run = []; for (let r = 0; r <= rows; r++) run.push(r * cols + c); return run; };
  const rowRun = (r, c0, c1) => { const run = []; for (let c = c0; c <= c1; c++) run.push(r * cols + c); return run; };
  if (mode === 'sides') {
    const iL = us.findIndex((u) => Math.abs(u + NEAR_HALF) < 1e-6);
    edges.push(colRun(0), colRun(cols - 1), colRun(iL), colRun(iL + 1), rowRun(0, 0, iL), rowRun(0, iL + 1, cols - 1), rowRun(rows, 0, iL), rowRun(rows, iL + 1, cols - 1));
  } else edges.push(colRun(0), colRun(cols - 1), rowRun(0, 0, cols - 1), rowRun(rows, 0, cols - 1));
  const skirtDrop = mode === 'near' ? 10 : 45;
  let extra = nV;
  const P = Array.from(pos), N = Array.from(nor), Cc = Array.from(col), A = Array.from(absA), M = Array.from(mat);
  for (const run of edges) {
    const base = extra;
    for (const i of run) {
      P.push(pos[i * 3], pos[i * 3 + 1] - skirtDrop, pos[i * 3 + 2]); N.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
      Cc.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); A.push(absA[i * 2], absA[i * 2 + 1]); M.push(0, mat[i * 2 + 1]); extra++;
    }
    for (let j = 0; j < run.length - 1; j++) { const t0 = run[j], t1 = run[j + 1], b0 = base + j, b1 = base + j + 1; idx.push(t0, b0, t1, t1, b0, b1, t0, t1, b0, t1, b1, b0); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  g.setAttribute('aAbs', new THREE.Float32BufferAttribute(A, 2));
  g.setAttribute('aMat', new THREE.Float32BufferAttribute(M, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.userData = { s0, mode };
  return g;
}

/** Run a generator job to completion (tests, offline rendering). */
export function drain(job) { let r = job.next(); while (!r.done) r = job.next(); return r.value; }
export const buildTerrainGeometry = (ci, mode) => drain(terrainJob(ci, mode));

const terrainMats = {};
export function terrainMaterial(side = THREE.FrontSide) {
  if (terrainMats[side]) return terrainMats[side];
  const terrainMat = terrainMats[side] = new THREE.MeshLambertMaterial({ vertexColors: true, side });
  patch(terrainMat, 'terrain' + side, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aAbs; attribute vec2 aMat; varying vec2 vAbs; varying vec2 vMat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAbs = aAbs; vMat = aMat;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vAbs; varying vec2 vMat; uniform float uTime; uniform vec2 uWind;
        float t_h(vec2 p){ p = fract(p*vec2(.1031,.1030)); p += dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
        float t_n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(t_h(i),t_h(i+vec2(1,0)),f.x),mix(t_h(i+vec2(0,1)),t_h(i+vec2(1,1)),f.x),f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float dist = length(vFogRel);
          float mid = t_n(vAbs * 0.9) * 0.5 + t_n(vAbs * 3.7) * 0.3 + t_n(vAbs * 14.0) * 0.2;
          diffuseColor.rgb *= 0.82 + 0.36 * mid;
          if (vMat.x > 0.01) {
            vec2 dir = vec2(cos(vMat.y), sin(vMat.y));
            float ph = dot(vAbs, dir) * 6.2831 / 0.75;
            float aa = 1.0 - smoothstep(0.5, 2.2, fwidth(ph));
            float row = (sin(ph) * 0.5 + 0.5);
            diffuseColor.rgb *= 1.0 - 0.16 * vMat.x * aa * (1.0 - row);
            // wind rolling across the crop
            float wave = t_n(vAbs * 0.06 + uWind * uTime * 0.45) * 0.7 + t_n(vAbs * 0.22 - uWind * uTime * 0.9) * 0.3;
            diffuseColor.rgb *= 1.0 + vMat.x * (wave - 0.5) * 0.34;
            diffuseColor.rgb *= 1.0 + vMat.x * (t_n(vAbs * 55.0) - 0.5) * 0.25 * (1.0 - smoothstep(30.0, 120.0, dist));
          } else {
            diffuseColor.rgb *= 1.0 + (t_n(vAbs * 28.0) - 0.5) * 0.22 * (1.0 - smoothstep(20.0, 110.0, dist));
          }
        }`);
  });
  return terrainMat;
}
