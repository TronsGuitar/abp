// Procedural geometry. Every model is a merged BufferGeometry with baked vertex colours
// (position + normal + color only), so thousands can be instanced in a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './rng.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

/** Apply transform + colour (sRGB triple) + optional vertical gradient and random jitter to a geometry. */
export function part(geo, o = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv'); if (g.attributes.uv1) g.deleteAttribute('uv1');
  const { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], color = [0.5, 0.5, 0.5], grad = [1, 1], jitter = 0, seed = 1, smooth = false } = o;
  M.compose(V.set(...pos), Q.setFromEuler(E.set(...rot)), S.set(...scale));
  g.applyMatrix4(M);
  const p = g.attributes.position, n = p.count, col = new Float32Array(n * 3), rnd = mulberry32(seed);
  g.computeBoundingBox(); const y0 = g.boundingBox.min.y, y1 = g.boundingBox.max.y;
  const r = lin(color[0]), gg = lin(color[1]), b = lin(color[2]);
  for (let i = 0; i < n; i++) {
    const t = y1 > y0 ? (p.getY(i) - y0) / (y1 - y0) : 0.5, m = grad[0] + (grad[1] - grad[0]) * t;
    col[i * 3] = r * m; col[i * 3 + 1] = gg * m; col[i * 3 + 2] = b * m;
  }
  if (jitter > 0) for (let i = 0; i < n; i += 3) { // jitter whole triangle colour for a faceted, hand-built look
    const j = 1 + (rnd() - 0.5) * jitter;
    for (let k = 0; k < 9; k++) col[i * 3 + k] *= j;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!smooth || !g.attributes.normal) g.computeVertexNormals();
  return g;
}
export const merge = (parts) => mergeGeometries(parts, false);

/** Triangular prism roof: apex up, base `w` wide, `len` long. Long axis is z, or x when alongX. */
export function gable(len, w, h, alongX = false) {
  const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(0, h); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false }); g.translate(0, 0, -len / 2);
  if (alongX) g.rotateY(Math.PI / 2);
  return g;
}
const cone = (r, h, seg = 7) => new THREE.ConeGeometry(r, h, seg, 1);
const cyl = (rt, rb, h, seg = 6) => new THREE.CylinderGeometry(rt, rb, h, seg, 1);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const ico = (r, d = 1) => new THREE.IcosahedronGeometry(r, d);

/** ~14 m pine. lod 0 = hero (~70 tris), lod 1 = distant (~20 tris). */
export function makePine(lod = 0) {
  if (lod === 1) return merge([part(cone(2.8, 9, 5), { pos: [0, 5.5, 0], color: [0.08, 0.22, 0.1], grad: [0.45, 1.1], jitter: 0.2, seed: 11 }), part(cone(1.6, 7, 5), { pos: [0, 11.5, 0], color: [0.09, 0.24, 0.11], grad: [0.6, 1.1], seed: 12 })]);
  const parts = [part(cyl(0.16, 0.32, 3.2, 5), { pos: [0, 1.6, 0], color: [0.24, 0.16, 0.1], grad: [0.7, 1] })];
  const tiers = [[3.0, 5.0, 3.0], [2.4, 4.6, 6.0], [1.8, 4.2, 8.8], [1.1, 3.8, 11.6]];
  tiers.forEach(([r, h, y], i) => parts.push(part(cone(r, h, 7), { pos: [0, y, 0], rot: [0, i * 0.7, 0], color: [0.07 + i * 0.012, 0.2 + i * 0.02, 0.1], grad: [0.45, 1.1], jitter: 0.22, seed: 11 + i })));
  return merge(parts);
}
/** Broadleaf tree with a round, lumpy crown, ~11 m. */
export function makeOak(seed = 3, lod = 0) {
  const rnd = mulberry32(seed), parts = [part(cyl(0.2, 0.45, 4.4, 5), { pos: [0, 2.2, 0], color: [0.27, 0.2, 0.14], grad: [0.7, 1] })];
  if (lod === 1) { parts.push(part(ico(3.6, 0), { pos: [0, 7.2, 0], scale: [1.15, 0.85, 1.15], color: [0.24, 0.38, 0.1], grad: [0.5, 1.15], jitter: 0.3, seed: 3 })); return merge(parts); }
  for (let i = 0; i < 3; i++) parts.push(part(ico(3.1 + rnd() * 1.3, 1), { pos: [(rnd() - 0.5) * 3.4, 6.4 + rnd() * 2.6, (rnd() - 0.5) * 3.4], scale: [1, 0.82, 1], color: [0.2 + rnd() * 0.08, 0.34 + rnd() * 0.08, 0.1], grad: [0.5, 1.15], jitter: 0.3, seed: seed * 7 + i }));
  return merge(parts);
}
/** Tall thin poplar, ~18 m. Lines the roadside and field edges. */
export function makePoplar(lod = 0) {
  return merge([
    part(cyl(0.12, 0.3, 3.0, 4), { pos: [0, 1.5, 0], color: [0.3, 0.24, 0.18] }),
    part(lod ? ico(1.7, 0) : ico(1.7, 1), { pos: [0, 9.5, 0], scale: [1, 5.0, 1], color: [0.2, 0.31, 0.1], grad: [0.55, 1.2], jitter: 0.28, seed: 4 }),
  ]);
}
export function makeBush() {
  return merge([part(ico(1.2, 1), { pos: [0, 0.7, 0], scale: [1.3, 0.8, 1.1], color: [0.28, 0.36, 0.12], grad: [0.5, 1.1], jitter: 0.3, seed: 2 })]);
}
/** Crossed-quad grass/wheat tuft for the near-field. */
export function makeTuft() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.PlaneGeometry(0.9, 1.0, 1, 2);
    const p = g.attributes.position; // taper to a point
    for (let k = 0; k < p.count; k++) { const y = p.getY(k) + 0.5; p.setX(k, p.getX(k) * (1 - y * 0.85)); p.setY(k, y * 1.0); }
    const pg = part(g, { rot: [0, (i * Math.PI) / 3, 0], color: [0.62, 0.5, 0.2], grad: [0.35, 1.25] });
    const nn = pg.attributes.normal; for (let k = 0; k < nn.count; k++) nn.setXYZ(k, 0, 1, 0);   // light like the ground it grows from
    parts.push(pg);
  }
  return merge(parts);
}

/** Three cottage variants: gable roof, chimney, plus a separate window geometry for night glow. */
export function makeHouse(variant = 0) {
  const w = [7.5, 9.5, 6.5][variant], d = [6.5, 7.5, 9][variant], h = [4.4, 5.6, 4.0][variant];
  const wall = [[0.86, 0.78, 0.62], [0.78, 0.55, 0.42], [0.9, 0.86, 0.76]][variant];
  const roof = [[0.45, 0.2, 0.15], [0.3, 0.3, 0.33], [0.5, 0.25, 0.16]][variant];
  const body = [part(box(w, h, d), { pos: [0, h / 2, 0], color: wall, grad: [0.85, 1] })];
  body.push(part(gable(d + 0.7, w + 0.9, w * 0.36), { pos: [0, h - 0.05, 0], color: roof, grad: [0.7, 1.05], jitter: 0.2, seed: 3 + variant }));
  body.push(part(box(0.7, 2.0, 0.7), { pos: [w * 0.25, h + w * 0.28, d * 0.1], color: [0.5, 0.36, 0.3] }));
  const win = [];
  const wy = h * 0.55;
  for (const sx of [-1, 1]) for (let i = -1; i <= 1; i += 2) win.push(part(box(0.06, 1.15, 0.9), { pos: [sx * (w / 2 + 0.03), wy, i * d * 0.22], color: [1, 0.75, 0.38] }));
  for (const sz of [-1, 1]) win.push(part(box(0.9, 1.15, 0.06), { pos: [0, wy, sz * (d / 2 + 0.03)], color: [1, 0.75, 0.38] }));
  return { body: merge(body), windows: merge(win), w, d, h };
}
export function makeChurch() {
  const parts = [part(box(8, 7, 16), { pos: [0, 3.5, 0], color: [0.82, 0.76, 0.64], grad: [0.85, 1] }), part(box(5, 22, 5), { pos: [0, 11, -9], color: [0.8, 0.74, 0.62], grad: [0.8, 1] }),
    part(cone(3.9, 9, 4), { pos: [0, 26.5, -9], rot: [0, Math.PI / 4, 0], color: [0.25, 0.27, 0.3], jitter: 0.12 })];
  parts.push(part(gable(16.6, 9.2, 4.4), { pos: [0, 6.9, 0], color: [0.4, 0.24, 0.18] }));
  return merge(parts);
}
export function makePole() {
  return merge([
    part(cyl(0.1, 0.16, 8.2), { pos: [0, 4.1, 0], color: [0.27, 0.2, 0.14], grad: [0.7, 1] }),
    part(box(2.6, 0.12, 0.14), { pos: [0, 7.6, 0], color: [0.25, 0.19, 0.13] }),
    part(box(1.9, 0.1, 0.12), { pos: [0, 6.8, 0], color: [0.25, 0.19, 0.13] }),
  ]);
}
export const makeSleeper = () => merge([part(box(2.7, 0.2, 0.26), { pos: [0, 0.1, 0], color: [0.33, 0.25, 0.18], jitter: 0.3, seed: 6 })]);
export function makeRock() { return merge([part(ico(1.6, 1), { pos: [0, 0.6, 0], scale: [1.3, 0.8, 1], color: [0.42, 0.38, 0.33], grad: [0.6, 1.1], jitter: 0.4, seed: 8 })]); }
