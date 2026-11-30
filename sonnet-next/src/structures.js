// Railway structures built from the track function: bed, viaduct, tunnel, station, poles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { trackX, trackY, trackHeading, terrainH, bridgeInfo, tunnelInfo, townInfo, BRIDGE, segmentType, featureCenter, segmentIndex } from './track.js';
import { part, merge, makeSleeper, makePole, gable } from './models.js';
import { hash3, clamp } from './rng.js';
import { patch } from './globals.js';

import { RAIL_TOP } from './train.js';
export { RAIL_TOP };
export const GAUGE = 1.435;
const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const right = (s) => { const y = trackHeading(s); return [Math.cos(y), Math.sin(y)]; };
/** World position of track point (s) at lateral u and height offset dy (relative to track level). */
const P = (s, u, dy) => { const r = right(s); return [trackX(s) + r[0] * u, trackY(s) + dy, -s + r[1] * u]; };

/** Sweep a 2D cross-section (u,dy pairs, closed loop optional) along the track from s0..s1. Returns indexed geometry w/ colours. */
export function sweep(s0, s1, step, section, colorFn, { closed = false, flipNormals = false, local = null } = {}) {
  const n = Math.max(1, Math.ceil((s1 - s0) / step)), m = section.length;
  const pos = [], col = [], idx = [];
  const org = local ?? 0;                  // positions stay absolute unless the caller localises them
  for (let i = 0; i <= n; i++) {
    const s = s0 + ((s1 - s0) * i) / n;
    for (let j = 0; j < m; j++) {
      const p = P(s, section[j][0], section[j][1]); pos.push(p[0], p[1], p[2] + (org));
      const c = colorFn(s, j, section[j]); col.push(lin(c[0]), lin(c[1]), lin(c[2]));
    }
  }
  const segs = closed ? m : m - 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < segs; j++) {
    const a = i * m + j, b = i * m + ((j + 1) % m), c = (i + 1) * m + j, d = (i + 1) * m + ((j + 1) % m);
    if (flipNormals) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const withTerrainAttrs = (g) => {
  const n = g.attributes.position.count, a = new Float32Array(n * 2), m = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a[i * 2] = g.attributes.position.getX(i); a[i * 2 + 1] = -g.attributes.position.getZ(i); }
  g.setAttribute('aAbs', new THREE.BufferAttribute(a, 2)); g.setAttribute('aMat', new THREE.BufferAttribute(m, 2));
  return g;
};

// ------------------------------------------------------------------ track bed
/** Everything for one chunk of line. Geometry positions are in chunk-local z (z = -(s - s0)). */
export function buildTrackChunk(s0, len) {
  const s1 = s0 + len, step = 3;
  const gray = (s, j) => { const n = hash3(Math.floor(s / 3), j, 5); return [0.31 + 0.07 * n, 0.26 + 0.06 * n, 0.2 + 0.05 * n]; };
  const ballast = withTerrainAttrs(sweep(s0, s1, step, [[-3.7, -0.55], [-2.2, -0.04], [2.2, -0.04], [3.7, -0.55]], gray, { local: -s0 * 0 }));
  // convert absolute z to chunk-local z: sweep wrote z = -s; shift by +s0
  shiftZ(ballast, s0);
  const railSection = (u) => [[u - 0.04, 0.2], [u - 0.04, RAIL_TOP], [u + 0.04, RAIL_TOP], [u + 0.04, 0.2]];
  const railGeos = [];
  for (const side of [-1, 1]) {
    const sec = railSection(side * GAUGE / 2);
    const g = sweep(s0, s1, step, sec, () => [0.55, 0.5, 0.46], { closed: true });
    shiftZ(g, s0); railGeos.push(g);
  }
  const rails = mergeGeometries(railGeos.map((g) => g.toNonIndexed()), false);
  // sleepers as instance matrices (chunk-local)
  const sleeper = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let s = s0 + 0.2; s < s1; s += 0.62) {
    const p = P(s, 0, 0); e.set(0, -trackHeading(s), 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(p[0], p[1] - 0.02, p[2] + s0), q, new THREE.Vector3(1, 1, 1));
    sleeper.push(m.clone());
  }
  return { ballast, rails, sleeperMatrices: sleeper };
}
function shiftZ(g, s0) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + s0); p.needsUpdate = true; g.computeBoundingSphere(); }

// ------------------------------------------------------------------- viaduct
export function buildBridge(k) {
  const b = bridgeInfo(k), N = 14, bayW = (BRIDGE.half * 2) / N;
  const stone = (sd) => [0.74 + 0.05 * hash3(sd, 1, k), 0.66 + 0.05 * hash3(sd, 2, k), 0.53 + 0.04 * hash3(sd, 3, k)];
  const parts = [];
  const archH = 12.5, holeR = bayW * 0.5 - 2.7;
  // deck + parapets swept along the (slightly curving) line, absolute z; caller offsets via origin
  const deckSec = [[-4.2, -1.1], [-4.2, -0.04], [4.2, -0.04], [4.2, -1.1]];
  const deck = sweep(b.s0, b.s1, 4, deckSec, (s) => stone(Math.floor(s / 4)), { closed: true });
  parts.push(deck.toNonIndexed());
  for (const side of [-1, 1]) {
    const par = sweep(b.s0, b.s1, 4, [[side * 4.2 - 0.3, -0.04], [side * 4.2 - 0.3, 1.05], [side * 4.2 + 0.3, 1.05], [side * 4.2 + 0.3, -0.04]], (s) => stone(Math.floor(s / 4) + 40), { closed: true });
    parts.push(par.toNonIndexed());
  }
  for (let i = 0; i < N; i++) {
    const sc = b.s0 + (i + 0.5) * bayW, yaw = trackHeading(sc);
    const c = P(sc, 0, -1.1), spring = c[1] - archH;
    // arch spandrel module (extruded rect with arched hole)
    const shape = new THREE.Shape(); shape.moveTo(-bayW / 2, 0); shape.lineTo(bayW / 2, 0); shape.lineTo(bayW / 2, -archH); shape.lineTo(-bayW / 2, -archH); shape.closePath();
    const hole = new THREE.Path(); hole.moveTo(-holeR, -archH); hole.absarc(0, -archH, holeR, Math.PI, 0, true); hole.lineTo(-holeR, -archH); shape.holes.push(hole);
    const eg = new THREE.ExtrudeGeometry(shape, { depth: 5.8, bevelEnabled: false, curveSegments: 14 });
    eg.translate(0, 0, -2.9);
    parts.push(part(eg, { pos: [c[0], c[1], c[2]], rot: [0, Math.PI / 2 - yaw, 0], color: stone(i), grad: [0.75, 1.05], jitter: 0.1, seed: i + 1 }));
    // pier at the far boundary of this bay
    const sp = b.s0 + (i + 1) * bayW; if (i < N - 1) {
      const pc = P(sp, 0, 0), ground = Math.min(terrainH(pc[0], sp), terrainH(pc[0] + 2.8, sp), terrainH(pc[0] - 2.8, sp)) - 1.5;
      const hgt = Math.max(2, spring - ground), py = yaw;
      parts.push(part(new THREE.BoxGeometry(5.3 * 0.99, hgt, 5.6), { pos: [pc[0], ground + hgt / 2, pc[2]], rot: [0, Math.PI / 2 - py, 0], color: stone(i + 99), grad: [0.62, 1.0], jitter: 0.1, seed: 40 + i }));
      parts.push(part(new THREE.BoxGeometry(6.4, 1.6, 6.8), { pos: [pc[0], ground + 0.8, pc[2]], rot: [0, Math.PI / 2 - py, 0], color: stone(i + 7), grad: [0.6, 0.9] }));
    }
  }
  // abutments
  for (const e of [b.s0, b.s1]) {
    const pc = P(e, 0, -3), g = terrainH(pc[0], e) - 3;
    parts.push(part(new THREE.BoxGeometry(5.5, 9, 9), { pos: [pc[0], g + 1, pc[2]], rot: [0, Math.PI / 2 - trackHeading(e), 0], color: stone(200), grad: [0.7, 1] }));
  }
  return merge(parts.map((g) => (g.attributes.normal ? g : g)));
}

// -------------------------------------------------------------------- tunnel
export function buildTunnel(k) {
  const ti = tunnelInfo(k);
  const sec = []; // arch profile (u, dy relative to track): walls then semicircle crown
  sec.push([-3.6, -0.5], [-3.6, 0.2], [-3.6, 2.4]);
  for (let a = 0; a <= 12; a++) { const t = Math.PI - (a / 12) * Math.PI; sec.push([Math.cos(t) * 3.6, 2.4 + Math.sin(t) * 3.7]); }
  sec.push([3.6, 0.2], [3.6, -0.5]);
  const baked = (s, j) => {
    const d = Math.min(Math.abs(s - ti.s0), Math.abs(s - ti.s1));
    const l = 0.05 + 1.5 * Math.exp(-d / 22);
    const n = 0.85 + 0.3 * hash3(Math.floor(s / 5), j, 3);
    return [0.12 * l * n, 0.1 * l * n, 0.075 * l * n];
  };
  const tube = sweep(ti.s0 - 1, ti.s1 + 1, 6, sec, baked, { flipNormals: true });
  // portals: dressed-stone facings with an arched opening, set into the hillside
  const portals = [];
  for (const [s, dir] of [[ti.s0, 1], [ti.s1, -1]]) {
    const shape = new THREE.Shape(); shape.moveTo(-8, -3); shape.lineTo(8, -3); shape.lineTo(8, 13); shape.lineTo(-8, 13); shape.closePath();
    const hole = new THREE.Path(); hole.moveTo(-4.3, -3.0); hole.lineTo(-4.3, 2.4); hole.absarc(0, 2.4, 4.3, Math.PI, 0, true); hole.lineTo(4.3, -3); hole.lineTo(-4.3, -3);
    shape.holes.push(hole);
    const eg = new THREE.ExtrudeGeometry(shape, { depth: 2.4, bevelEnabled: false, curveSegments: 14 }); eg.translate(0, 0, -1.2);
    const c = P(s, 0, 0);
    portals.push(part(eg, { pos: [c[0], c[1], c[2]], rot: [0, -trackHeading(s), 0], color: [0.55, 0.5, 0.42], grad: [0.7, 1.05], jitter: 0.16, seed: 7 }));
  }
  return { tube, portals: merge(portals), info: ti };
}

// ------------------------------------------------------------------- station
function nameTexture(name) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#1b3b34'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#e9dcc0'; g.lineWidth = 5; g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#efe4c8'; g.font = '600 64px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 256, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function buildStation(k) {
  const T = townInfo(k), s = T.stationS, parts = [];
  const brick = [0.62, 0.34, 0.26], cream = [0.86, 0.8, 0.66], dark = [0.22, 0.2, 0.2];
  const yaw = trackHeading(s), rot = [0, Math.PI / 2 - yaw, 0];
  const at = (ds, u, dy) => P(s + ds, u, dy);
  const add = (geo, ds, u, dy, o = {}) => { const p = at(ds, u, dy); parts.push(part(geo, { pos: p, rot, ...o })); };
  add(new THREE.BoxGeometry(80, 1.35, 5.4), 0, -4.9, 0.325, { color: [0.55, 0.52, 0.47], grad: [0.8, 1] });             // platform
  add(new THREE.BoxGeometry(80, 0.1, 5.4), 0, -4.9, 1.0, { color: [0.7, 0.66, 0.58] });
  add(new THREE.BoxGeometry(24, 6.2, 7), -1, -13.2, 2.8, { color: brick, grad: [0.8, 1.0], jitter: 0.1 });                                       // building
  add(gable(25.5, 8.4, 3.2, true), -1, -13.2, 5.85, { color: [0.3, 0.25, 0.24], jitter: 0.12 });
  add(new THREE.BoxGeometry(1.6, 3, 1.6), 6, -13.2, 9.7, { color: [0.45, 0.32, 0.28] });
  add(new THREE.BoxGeometry(46, 0.3, 5.6), 3, -4.9, 4.7, { color: dark });                                                                       // canopy
  for (let i = -4; i <= 4; i++) add(new THREE.CylinderGeometry(0.11, 0.11, 3.5, 6), 3 + i * 5.5, -2.7, 2.8, { color: [0.1, 0.22, 0.17] });
  const lamps = [];
  for (let i = -3; i <= 3; i++) { const p = at(3 + i * 6.5, -2.9, 3.4); lamps.push(part(new THREE.BoxGeometry(0.5, 0.35, 0.5), { pos: p, color: [1, 0.78, 0.4] })); }
  const g = merge(parts);
  // name boards (two planes, facing the track and facing along)
  const tex = nameTexture(T.name), signs = [];
  const signMat = new THREE.MeshBasicMaterial({ map: tex });
  const sg = new THREE.PlaneGeometry(6.4, 1.6);
  const sp = at(-1, -9.62, 3.7), s1 = new THREE.Mesh(sg, signMat); s1.position.set(sp[0], sp[1], sp[2]); s1.rotation.y = Math.PI / 2 - yaw + Math.PI / 2; signs.push(s1);
  for (const ds of [-18, 20]) { const bp = at(ds, -2.3, 1.9); const m = new THREE.Mesh(sg, signMat); m.scale.setScalar(0.45); m.position.set(bp[0], bp[1] + 0.5, bp[2]); m.rotation.y = Math.PI / 2 - yaw + Math.PI / 2; signs.push(m); }
  return { geometry: g, lamps: merge(lamps), signs, signMat };
}

// ---------------------------------------------------------- poles + wires
/** Telegraph poles every 50 m on the right-hand side, with sagging wires. Positions absolute. */
export function buildPoles(sStart, sEnd, s0, matrices) {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const first = Math.ceil(sStart / 50) * 50, pts = [];
  for (let s = first; s < sEnd; s += 50) {
    const p = P(s, 7.4, -0.3); p[1] = Math.max(terrainH(p[0], s), p[1]);
    e.set(0, Math.PI / 2 - trackHeading(s), 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(p[0], p[1], p[2] + s0), q, new THREE.Vector3(1, 1, 1)); matrices.push(m.clone());
    pts.push([s, p]);
  }
  const lines = [];
  const arms = [[-1.1, 7.6], [0, 7.6], [1.1, 7.6], [-0.8, 6.8], [0.8, 6.8]];
  const ends = (sP, p) => arms.map(([u, y]) => { const r = right(sP); return [p[0] + r[0] * u, p[1] + y, p[2] + r[1] * u]; });
  for (let i = 0; i < pts.length; i++) {
    const a = ends(pts[i][0], pts[i][1]);
    const sNext = pts[i][0] + 50, pn = P(sNext, 7.4, -0.3); pn[1] = Math.max(terrainH(pn[0], sNext), pn[1]);
    const b = ends(sNext, pn);
    for (let w = 0; w < a.length; w++) {
      let prev = a[w];
      for (let sg = 1; sg <= 6; sg++) {
        const t = sg / 6, sag = 1.0 * 4 * t * (1 - t);
        const cur = [a[w][0] + (b[w][0] - a[w][0]) * t, a[w][1] + (b[w][1] - a[w][1]) * t - sag, a[w][2] + (b[w][2] - a[w][2]) * t];
        lines.push(prev[0], prev[1], prev[2] + s0, cur[0], cur[1], cur[2] + s0); prev = cur;
      }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  return g;
}
