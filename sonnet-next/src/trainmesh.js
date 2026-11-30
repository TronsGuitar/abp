// The train, built entirely from primitives: a green steam locomotive, tender, and six crimson-and-cream coaches
// with real window openings and furnished interiors. update() poses every piece on the track each frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { part, merge } from './models.js';
import { TRAIN, pieceCentreOffset, swayAt } from './train.js';
import { trackX, trackY, trackHeading } from './track.js';
import { RAIL_TOP } from './structures.js';
import { G, patch } from './globals.js';

const T = THREE;
const GREEN = [0.06, 0.2, 0.12], BLACK = [0.045, 0.045, 0.05], BRASS = [0.82, 0.58, 0.2], RED = [0.5, 0.07, 0.07], CREAM = [0.9, 0.82, 0.62], CRIMSON = [0.36, 0.06, 0.09];
const cyl = (rt, rb, h, seg = 20) => new T.CylinderGeometry(rt, rb, h, seg, 1);
const box = (w, h, d) => new T.BoxGeometry(w, h, d);

function wheelGeometry(r, width = 0.14, colorTire = [0.14, 0.14, 0.15], colorBody = GREEN, counter = true) {
  const rimFace = (x, flip) => { const g = new T.RingGeometry(r * 0.78, r * 0.985, 28, 1); g.rotateY(flip ? -Math.PI / 2 : Math.PI / 2); return part(g, { pos: [x, 0, 0], color: colorBody, smooth: true }); };
  const parts = [part(cyl(r, r, width, 28), { rot: [0, 0, Math.PI / 2], color: colorTire, smooth: true }),     // tyre
    part(new T.CylinderGeometry(r * 0.9, r * 0.9, width * 0.6, 28, 1, true), { rot: [0, 0, Math.PI / 2], color: colorBody, smooth: true }), // rim flange (open: spokes show)
    part(cyl(r * 0.21, r * 0.21, width * 1.7, 12), { rot: [0, 0, Math.PI / 2], color: BRASS, smooth: true }),   // hub
    rimFace(width / 2 + 0.002, false), rimFace(-width / 2 - 0.002, true)];
  for (let i = 0; i < 7; i++) parts.push(part(box(width * 0.55, r * 1.62, 0.055), { rot: [(i * Math.PI) / 7, 0, 0], color: colorBody }));
  if (counter) parts.push(part(new T.CylinderGeometry(r * 0.7, r * 0.7, width * 0.9, 16, 1, false, 0, Math.PI * 0.8), { pos: [0, 0, 0], rot: [0, 0, Math.PI / 2], color: [0.09, 0.09, 0.1], smooth: true }));
  return merge(parts);
}
const stdMat = (extra = {}) => patch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.06, envMapIntensity: 0.7, ...extra }), 'train');
const brassMat = () => patch(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.95 }), 'brass');

/** Emissive material whose brightness follows the shared lightsOn value. */
function glowMat(color, k = 4) {
  const m = patch(new T.MeshBasicMaterial({ color: new T.Color(color) }), 'glow');
  m.userData = { base: new T.Color(color), k };
  return m;
}

// ----------------------------------------------------------------- locomotive
function buildLoco(mats) {
  const g = new T.Group(), body = [], brass = [];
  const zf = -TRAIN.locoLen / 2;                       // front (negative z is forward)
  body.push(part(box(2.5, 0.34, 11.4), { pos: [0, 0.96, 0.2], color: BLACK }));                                    // frame
  body.push(part(cyl(0.95, 0.95, 6.6, 32), { pos: [0, 2.35, -2.1], rot: [Math.PI / 2, 0, 0], color: GREEN, smooth: true })); // boiler
  body.push(part(cyl(0.98, 0.98, 1.55, 32), { pos: [0, 2.35, -5.2], rot: [Math.PI / 2, 0, 0], color: BLACK, smooth: true })); // smokebox
  for (const z of [-4.2, -2.9, -1.6, -0.4]) brass.push(part(cyl(0.965, 0.965, 0.1, 32), { pos: [0, 2.35, z], rot: [Math.PI / 2, 0, 0], color: BRASS, smooth: true }));
  body.push(part(cyl(0.9, 0.9, 0.12, 24), { pos: [0, 2.35, zf + 0.12], rot: [Math.PI / 2, 0, 0], color: [0.08, 0.08, 0.09], smooth: true })); // smokebox door
  brass.push(part(cyl(0.2, 0.2, 0.05, 16), { pos: [0, 2.35, zf + 0.01], rot: [Math.PI / 2, 0, 0], color: BRASS, smooth: true }));
  body.push(part(box(0.5, 0.2, 0.04), { pos: [0, 1.5, zf + 0.05], color: [0.8, 0.75, 0.6] }));                      // number plate
  const chim = new T.LatheGeometry([[0.2, 0], [0.22, 0.3], [0.24, 0.55], [0.36, 0.85], [0.42, 0.9], [0.4, 0.94], [0.26, 0.94]].map(([x, y]) => new T.Vector2(x, y)), 20);
  body.push(part(chim, { pos: [0, 3.25, -5.2], color: BLACK, smooth: true }));
  brass.push(part(cyl(0.425, 0.425, 0.05, 20), { pos: [0, 4.1, -5.2], color: BRASS, smooth: true }));
  const dome = new T.SphereGeometry(0.46, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  brass.push(part(dome, { pos: [0, 3.25, -2.9], scale: [1, 0.9, 1], color: BRASS, smooth: true }));
  brass.push(part(cyl(0.46, 0.5, 0.2, 20), { pos: [0, 3.2, -2.9], color: BRASS, smooth: true }));
  body.push(part(new T.SphereGeometry(0.4, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), { pos: [0, 3.27, -1.2], scale: [1, 0.8, 1], color: GREEN, smooth: true }));
  brass.push(part(cyl(0.1, 0.12, 0.35, 10), { pos: [0, 3.5, -0.5], color: BRASS, smooth: true }));
  // running boards + splashers + buffer beam
  body.push(part(box(0.24, 0.07, 9.2), { pos: [1.2, 1.55, -0.6], color: BLACK }));
  body.push(part(box(0.24, 0.07, 9.2), { pos: [-1.2, 1.55, -0.6], color: BLACK }));
  body.push(part(box(2.85, 0.5, 0.2), { pos: [0, 1.0, zf + 0.1], color: RED }));
  for (const sx of [-1, 1]) { brass.push(part(cyl(0.11, 0.11, 0.25, 10), { pos: [sx * 0.95, 1.0, zf - 0.1], rot: [Math.PI / 2, 0, 0], color: [0.6, 0.6, 0.6], smooth: true })); brass.push(part(cyl(0.2, 0.2, 0.04, 14), { pos: [sx * 0.95, 1.0, zf - 0.24], rot: [Math.PI / 2, 0, 0], color: [0.75, 0.75, 0.75], smooth: true })); }
  // cylinders
  for (const sx of [-1, 1]) body.push(part(cyl(0.21, 0.21, 1.15, 16), { pos: [sx * 1.15, 1.0, -4.4], rot: [Math.PI / 2, 0, 0], color: BLACK, smooth: true }));
  // cab
  const cabZ = 3.65;
  body.push(part(box(2.75, 2.0, 0.1), { pos: [0, 2.45, cabZ - 1.4], color: GREEN }));                              // front wall
  body.push(part(box(0.1, 1.2, 2.8), { pos: [1.37, 2.15, cabZ], color: GREEN })); body.push(part(box(0.1, 1.2, 2.8), { pos: [-1.37, 2.15, cabZ], color: GREEN }));
  body.push(part(box(0.1, 0.5, 2.8), { pos: [1.37, 3.55, cabZ], color: GREEN })); body.push(part(box(0.1, 0.5, 2.8), { pos: [-1.37, 3.55, cabZ], color: GREEN }));
  body.push(part(box(0.1, 0.9, 0.7), { pos: [1.37, 2.95, cabZ - 1.05], color: GREEN })); body.push(part(box(0.1, 0.9, 0.7), { pos: [-1.37, 2.95, cabZ - 1.05], color: GREEN }));
  body.push(part(box(0.1, 0.9, 0.5), { pos: [1.37, 2.95, cabZ + 1.15], color: GREEN })); body.push(part(box(0.1, 0.9, 0.5), { pos: [-1.37, 2.95, cabZ + 1.15], color: GREEN }));
  body.push(part(new T.BoxGeometry(2.95, 0.12, 3.2), { pos: [0, 3.95, cabZ], color: [0.12, 0.12, 0.12] }));
  body.push(part(box(2.6, 0.12, 2.8), { pos: [0, 1.5, cabZ], color: BLACK }));                                  // cab floor
  body.push(part(box(2.4, 0.5, 1.0), { pos: [0, 1.95, cabZ - 0.7], color: [0.07, 0.07, 0.07] }));                  // firebox backhead
  // wheels (rotating) built separately
  const bodyG = merge(body), brassG = merge(brass);
  g.add(Object.assign(new T.Mesh(bodyG, mats.std), { castShadow: true, receiveShadow: true }));
  g.add(Object.assign(new T.Mesh(brassG, mats.brass), { castShadow: true }));
  // lamp + cab glow
  const lamp = new T.Mesh(new T.SphereGeometry(0.17, 12, 8), mats.lamp); lamp.position.set(0, 3.3, zf - 0.02); g.add(lamp);
  const lampBody = new T.Mesh(cyl(0.22, 0.22, 0.3, 14), mats.std); lampBody.geometry = merge([part(cyl(0.23, 0.23, 0.3, 14), { rot: [Math.PI / 2, 0, 0], color: BLACK, smooth: true })]); lampBody.position.set(0, 3.3, zf + 0.1); g.add(lampBody);
  for (const sx of [-1, 1]) { const gl = new T.Mesh(new T.PlaneGeometry(1.1, 0.6), mats.cabGlow); gl.position.set(sx * 1.43, 2.95, cabZ); gl.rotation.y = sx * Math.PI / 2; g.add(gl); }
  const fire = new T.Mesh(new T.PlaneGeometry(0.7, 0.4), mats.fire); fire.position.set(0, 1.85, cabZ - 1.17); fire.rotation.y = 0; g.add(fire);
  // headlamp spot
  const spot = new T.SpotLight(0xffd8a0, 0, 160, 0.34, 0.55, 1.2); spot.position.set(0, 3.3, zf - 0.2); const tgt = new T.Object3D(); tgt.position.set(0, 1.2, zf - 60); g.add(spot, tgt); spot.target = tgt;
  // wheels
  const drive = { r: 0.98, zs: [-1.3, 0.55, 2.4] }, lead = { r: 0.5, zs: [-4.5, -3.5] };
  const wheels = [];
  const dG = wheelGeometry(drive.r, 0.16, [0.16, 0.16, 0.17], GREEN), lG = wheelGeometry(lead.r, 0.12, [0.16, 0.16, 0.17], GREEN, false);
  const mk = (geo, x, y, z, r) => { const m = new T.Mesh(geo, mats.std); m.position.set(x, y, z); m.castShadow = true; g.add(m); wheels.push({ m, r }); };
  for (const z of drive.zs) for (const sx of [-1, 1]) mk(dG, sx * 0.72, drive.r, z, drive.r);
  for (const z of lead.zs) for (const sx of [-1, 1]) mk(lG, sx * 0.72, lead.r, z, lead.r);
  // rods: coupling rod joins the three driver pins, main rod runs from the crosshead to the middle driver
  const rods = [];
  const rodGeo = merge([part(box(0.07, 0.11, 1), { pos: [0, 0, 0.5], color: [0.55, 0.56, 0.58] })]);
  for (const sx of [-1, 1]) {
    const couple = new T.Mesh(rodGeo, mats.steel); couple.scale.z = drive.zs[2] - drive.zs[0]; couple.position.x = sx * 0.9; g.add(couple);
    const main = new T.Mesh(rodGeo, mats.steel); main.position.x = sx * 0.92; g.add(main);
    const piston = new T.Mesh(merge([part(cyl(0.035, 0.035, 1, 8), { rot: [Math.PI / 2, 0, 0], pos: [0, 0, 0.5], color: [0.7, 0.7, 0.72], smooth: true })]), mats.steel); piston.position.x = sx * 1.15; g.add(piston);
    const cross = new T.Mesh(merge([part(box(0.12, 0.14, 0.3), { color: [0.4, 0.4, 0.42] })]), mats.steel); cross.position.x = sx * 0.92; g.add(cross);
    rods.push({ sx, couple, main, piston, cross, phase: sx > 0 ? 0 : Math.PI / 2 });
  }
  g.userData = { wheels, rods, drive, zf };
  return g;
}

// -------------------------------------------------------------------- tender
function buildTender(mats) {
  const g = new T.Group(), L = TRAIN.tenderLen, body = [], brass = [];
  body.push(part(box(2.55, 0.3, L), { pos: [0, 0.96, 0], color: BLACK }));
  body.push(part(box(2.7, 1.55, L - 0.3), { pos: [0, 1.95, 0], color: GREEN, grad: [0.85, 1] }));
  body.push(part(box(2.7, 0.14, L - 0.3), { pos: [0, 2.78, 0], color: [0.08, 0.1, 0.09] }));
  body.push(part(new T.SphereGeometry(1.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), { pos: [0, 2.8, 0.3], scale: [1.0, 0.7, 2.1], color: [0.04, 0.04, 0.045], jitter: 0.5, seed: 5 })); // coal
  brass.push(part(cyl(0.07, 0.07, 0.8, 8), { pos: [0.9, 3.0, -1.8], color: BRASS, smooth: true }));
  body.push(part(box(2.95, 0.4, 0.18), { pos: [0, 1.0, L / 2 - 0.1], color: RED }));
  g.add(Object.assign(new T.Mesh(merge(body), mats.std), { castShadow: true, receiveShadow: true }), Object.assign(new T.Mesh(merge(brass), mats.brass), { castShadow: true }));
  // livery lettering
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#d9b45c'; x.font = '600 76px Georgia, "Times New Roman", serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('THE GOLDEN LINE', 256, 66);
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  const lm = patch(new T.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, metalness: 0.5 }), 'lettering');
  for (const sx of [-1, 1]) { const p = new T.Mesh(new T.PlaneGeometry(4.6, 1.0), lm); p.position.set(sx * 1.36, 2.0, 0); p.rotation.y = sx * Math.PI / 2; g.add(p); }
  const wheels = [], wg = wheelGeometry(0.55, 0.12, [0.15, 0.15, 0.16], BLACK, false);
  for (const z of [-2.2, 0, 2.2]) for (const sx of [-1, 1]) { const m = new T.Mesh(wg, mats.std); m.position.set(sx * 0.72, 0.55, z); g.add(m); wheels.push({ m, r: 0.55 }); }
  g.userData = { wheels };
  return g;
}

// ------------------------------------------------------------------ coaches
let coachShared = null;
function coachGeometries() {
  if (coachShared) return coachShared;
  const L = TRAIN.carLen, W = TRAIN.bodyW, hw = W / 2, y0 = 0.9, y1 = 3.45;
  // side wall with window openings, extruded 0.1 thick
  const wall = new T.Shape(); wall.moveTo(-L / 2 + 0.1, y0); wall.lineTo(L / 2 - 0.1, y0); wall.lineTo(L / 2 - 0.1, y1); wall.lineTo(-L / 2 + 0.1, y1); wall.closePath();
  const bays = 8, pitch = (L - 2.2) / bays;
  for (let i = 0; i < bays; i++) {
    const cz = -L / 2 + 1.5 + pitch * (i + 0.5), w = pitch * 0.64, h = new T.Path();
    h.moveTo(cz - w / 2, 1.95); h.lineTo(cz + w / 2, 1.95); h.lineTo(cz + w / 2, 3.0); h.lineTo(cz - w / 2, 3.0); h.closePath(); wall.holes.push(h);
  }
  const eg = new T.ExtrudeGeometry(wall, { depth: 0.1, bevelEnabled: false });
  eg.rotateY(-Math.PI / 2);          // wall plane -> y/z, thickness along x
  eg.translate(0.05, 0, 0);
  const colorByY = (g, lower, upper) => { // lower panel crimson, upper cream, gold waist lining
    const p = g.attributes.position, col = new Float32Array(p.count * 3), lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i); let c = y < 1.9 ? lower : upper; if (y > 1.86 && y < 1.99) c = BRASS; if (y > 3.35) c = [0.82, 0.74, 0.55];
      const sh = 0.92 + 0.08 * Math.sin(p.getZ(i) * 3.1);
      col[i * 3] = lin(c[0]) * sh; col[i * 3 + 1] = lin(c[1]) * sh; col[i * 3 + 2] = lin(c[2]) * sh;
    }
    g.setAttribute('color', new T.BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
  };
  const wallR = colorByY(eg.clone().translate(hw - 0.12, 0, 0), CRIMSON, CREAM), wallL = colorByY(eg.clone().translate(-hw - 0.0, 0, 0), CRIMSON, CREAM);
  [wallR, wallL].forEach((g) => { g.deleteAttribute('uv'); });
  // roof: arched
  const hh = 0.62, prof = new T.Shape(), steps = 14; // roof cross-section: shallow arch
  prof.moveTo(-hw, 0);
  for (let i = 0; i <= steps; i++) { const t = -1 + (2 * i) / steps; prof.lineTo(t * hw, hh * (1 - t * t)); }
  prof.lineTo(hw, -0.12); prof.lineTo(-hw, -0.12); prof.closePath();
  const roofG = new T.ExtrudeGeometry(prof, { depth: L, bevelEnabled: false }); roofG.translate(0, y1 - 0.05, -L / 2);
  const shell = [wallR, wallL,
    part(roofG, { color: [0.74, 0.73, 0.68], grad: [0.8, 1.1] }),
    part(box(W - 0.04, 0.12, L), { pos: [0, 0.98, 0], color: [0.28, 0.2, 0.14] }),                              // floor
    part(box(W, 2.5, 0.14), { pos: [0, 2.15, L / 2 - 0.07], color: CRIMSON }), part(box(W, 2.5, 0.14), { pos: [0, 2.15, -L / 2 + 0.07], color: CRIMSON }),
    part(box(W - 0.2, 0.2, L - 0.3), { pos: [0, 3.46, 0], color: [0.82, 0.76, 0.6] }),                           // ceiling
  ];
  const under = [part(box(2.5, 0.55, L - 3.2), { pos: [0, 0.62, 0], color: [0.07, 0.07, 0.08] }), part(box(2.9, 0.12, L), { pos: [0, 0.86, 0], color: [0.1, 0.09, 0.09] }),
    part(box(3.0, 0.1, 0.3), { pos: [0, 0.6, L / 2], color: [0.1, 0.1, 0.1] }), part(box(3.0, 0.1, 0.3), { pos: [0, 0.6, -L / 2], color: [0.1, 0.1, 0.1] })];
  for (const bz of [-L / 2 + 3.0, L / 2 - 3.0]) for (const sx of [-1, 1]) under.push(part(box(0.1, 0.4, 2.8), { pos: [sx * 0.78, 0.58, bz], color: [0.08, 0.08, 0.09] }));
  // interior: 2+2 bays of facing benches around tables, luggage racks, lamp stems
  const inter = [], lamps = [], velvet = [0.5, 0.12, 0.1], wood = [0.34, 0.22, 0.12];
  for (let i = 0; i < bays; i++) {
    const cz = -L / 2 + 1.5 + pitch * (i + 0.5);
    for (const sx of [-1, 1]) {
      const xc = sx * 1.0;
      for (const f of [-1, 1]) {
        const zc = cz + f * 0.72;
        inter.push(part(box(0.96, 0.14, 0.62), { pos: [xc, 1.53, zc], color: velvet, grad: [0.9, 1.1] }));            // cushion
        inter.push(part(box(0.96, 0.4, 0.5), { pos: [xc, 1.28, zc], color: wood }));                                  // seat box
        inter.push(part(box(0.96, 0.95, 0.12), { pos: [xc, 2.0, cz + f * 0.98], color: velvet, grad: [0.85, 1.15] })); // back
        inter.push(part(box(0.98, 0.12, 0.16), { pos: [xc, 2.5, cz + f * 0.98], color: wood }));
        inter.push(part(box(0.5, 0.2, 0.04), { pos: [xc, 2.28, cz + f * 0.915], color: [0.9, 0.86, 0.76] }));   // lace headrest cover
      }
      inter.push(part(box(0.85, 0.05, 0.62), { pos: [sx * 1.15, 1.9, cz], color: [0.4, 0.26, 0.14] }));                // table
      inter.push(part(box(0.06, 0.88, 0.06), { pos: [sx * 1.15, 1.46, cz], color: [0.2, 0.15, 0.1] }));
      inter.push(part(box(0.7, 0.04, pitch * 0.95), { pos: [sx * 0.95, 3.12, cz], color: BRASS }));                   // luggage rack
      inter.push(part(box(0.04, 0.3, 0.04), { pos: [sx * 0.62, 3.28, cz], color: BRASS }));
    }
    lamps.push(part(new T.SphereGeometry(0.11, 10, 8), { pos: [0, 3.34, cz], color: [1, 0.8, 0.45] }));
    inter.push(part(box(0.05, 0.14, 0.05), { pos: [0, 3.4, cz], color: BRASS }));
  }
  for (const sx of [-1, 1]) {
    inter.push(part(box(0.05, 0.85, L - 1.0), { pos: [sx * (hw - 0.17), 1.47, 0], color: [0.3, 0.19, 0.1], grad: [0.8, 1.05] }));               // wainscot
    inter.push(part(box(0.06, 0.07, L - 1.0), { pos: [sx * (hw - 0.17), 1.93, 0], color: BRASS }));                                                // brass beading
    inter.push(part(box(0.06, 0.1, L - 1.0), { pos: [sx * (hw - 0.17), 3.05, 0], color: [0.3, 0.19, 0.1] }));
    for (let i = 0; i < bays; i++) {
      const cz = -L / 2 + 1.5 + pitch * (i + 0.5), w = pitch * 0.64;
      for (const e of [-1, 1]) {
        inter.push(part(box(0.07, 1.12, 0.07), { pos: [sx * (hw - 0.15), 2.5, cz + e * (w / 2 + 0.035)], color: [0.3, 0.19, 0.1] }));              // window jambs
        inter.push(part(box(0.05, 1.05, 0.2), { pos: [sx * (hw - 0.2), 2.52, cz + e * (w / 2 + 0.16)], color: [0.86, 0.74, 0.52], grad: [0.8, 1] })); // curtain
      }
      lamps.push(part(new T.SphereGeometry(0.075, 8, 6), { pos: [sx * 1.15, 2.05, cz], scale: [1, 1.3, 1], color: [1, 0.78, 0.4] }));            // table lamp shade
      inter.push(part(box(0.1, 0.1, 0.1), { pos: [sx * 1.15, 1.95, cz], color: BRASS }));
    }
  }
  inter.push(part(box(0.68, 0.02, L - 1.2), { pos: [0, 1.05, 0], color: [0.34, 0.1, 0.1] }));                        // aisle runner
  const bogieWheels = wheelGeometry(0.5, 0.12, [0.15, 0.15, 0.16], BLACK, false);
  coachShared = { shell: merge(shell.map((g) => g.index ? g.toNonIndexed() : g)), under: merge(under), interior: merge(inter), lamps: merge(lamps), wheel: bogieWheels };
  return coachShared;
}

function buildCoach(mats, idx) {
  const G_ = coachGeometries(), g = new T.Group(), L = TRAIN.carLen;
  g.add(Object.assign(new T.Mesh(G_.shell, mats.std), { castShadow: true, receiveShadow: true }));
  g.add(Object.assign(new T.Mesh(G_.under, mats.std), { castShadow: true }));
  g.add(Object.assign(new T.Mesh(G_.interior, mats.interior), { castShadow: true, receiveShadow: true }));
  g.add(new T.Mesh(G_.lamps, mats.interiorLamp));
  const wheels = [];
  for (const bz of [-L / 2 + 3.0, L / 2 - 3.0]) for (const dz of [-0.9, 0.9]) for (const sx of [-1, 1]) { const m = new T.Mesh(G_.wheel, mats.std); m.position.set(sx * 0.72, 0.5, bz + dz); g.add(m); wheels.push({ m, r: 0.5 }); }
  if (idx === 2) { g.userData.lamps = []; for (const z of [-2.8, 2.8]) { const pl = new T.PointLight(0xffb468, 0, 8, 1.6); pl.position.set(0, 3.1, z); g.add(pl); g.userData.lamps.push(pl); } }
  g.userData.wheels = wheels; g.userData.index = idx;
  return g;
}

// ------------------------------------------------------------------ the train
export function createTrain() {
  const mats = {
    std: stdMat(), interior: stdMat({ emissive: new T.Color(1, 0.62, 0.3), emissiveIntensity: 0 }), brass: brassMat(), steel: patch(new T.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.35, metalness: 0.9 }), 'steel'),
    lamp: glowMat(0xfff0c8, 14), cabGlow: glowMat(0xff9a40, 6), fire: glowMat(0xff5a14, 8), interiorLamp: glowMat(0xffc878, 6),
  };
  const root = new T.Group(), pieces = [];
  const loco = buildLoco(mats); loco.userData.offset = pieceCentreOffset(-2); loco.userData.len = TRAIN.locoLen; root.add(loco); pieces.push(loco);
  const tender = buildTender(mats); tender.userData.offset = pieceCentreOffset(-1); tender.userData.len = TRAIN.tenderLen; root.add(tender); pieces.push(tender);
  const coaches = [];
  for (let i = 0; i < TRAIN.cars; i++) { const c = buildCoach(mats, i); c.userData.offset = pieceCentreOffset(i); c.userData.len = TRAIN.carLen; root.add(c); pieces.push(c); coaches.push(c); }
  root.traverse((o) => { if (o.isMesh) { o.frustumCulled = true; } });
  const spot = loco.children.find((c) => c.isSpotLight);
  const state = { pieces, loco, tender, coaches, mats, spot };
  const _p = new T.Vector3(), _f = new T.Vector3(), _b = new T.Vector3(), _x = new T.Vector3(), _y = new T.Vector3(), _z = new T.Vector3(), _m = new T.Matrix4(), _q = new T.Quaternion(), _r = new T.Quaternion();
  const P = (s, O) => new T.Vector3(trackX(s), trackY(s) + RAIL_TOP, -s + O);
  /** Pose all pieces: headS = loco front along the track, O = origin offset (scene z = world z + O). */
  function update(headS, O, lightsOn, time) {
    for (const piece of pieces) {
      const sc = headS - piece.userData.offset, a = piece.userData.len * 0.36;
      _f.copy(P(sc + a, O)); _b.copy(P(sc - a, O));
      _p.copy(_f).add(_b).multiplyScalar(0.5);
      _z.copy(_b).sub(_f).normalize();                       // local +z points backwards
      _x.crossVectors(new T.Vector3(0, 1, 0), _z).normalize();
      _y.crossVectors(_z, _x);
      _m.makeBasis(_x, _y, _z); _q.setFromRotationMatrix(_m);
      const sw = swayAt(sc);
      _r.setFromAxisAngle(new T.Vector3(0, 0, 1), sw.roll); _q.multiply(_r);
      _r.setFromAxisAngle(new T.Vector3(1, 0, 0), sw.pitch); _q.multiply(_r);
      piece.position.copy(_p).addScaledVector(_y, sw.bob); piece.quaternion.copy(_q);
      for (const w of piece.userData.wheels) w.m.rotation.x = -((headS % (2 * Math.PI * w.r)) / w.r) * 1.0;
    }
    // coupling / main rods on the loco follow the driver cranks (wheel rotation alpha = th: crank offset = pin*(sin th, cos th) in (z, y))
    const ud = loco.userData, th0 = -((headS % (2 * Math.PI * ud.drive.r)) / ud.drive.r), pin = 0.42, ROD = 3.4, cylEnd = -3.82;
    for (const r of ud.rods) {
      const th = th0 + r.phase, pz = (zAxle) => zAxle + Math.sin(th) * pin, py = Math.cos(th) * pin + ud.drive.r;
      r.couple.position.set(r.sx * 0.9, py, pz(ud.drive.zs[0])); r.couple.scale.z = ud.drive.zs[2] - ud.drive.zs[0];
      const tipZ = pz(ud.drive.zs[1]), cy = 1.0, dy = py - cy, crossZ = tipZ - Math.sqrt(Math.max(0.1, ROD * ROD - dy * dy));
      r.cross.position.set(r.sx * 0.92, cy, crossZ);
      r.main.position.set(r.sx * 0.94, cy, crossZ); r.main.scale.z = Math.hypot(tipZ - crossZ, dy); r.main.rotation.x = Math.atan2(-dy, tipZ - crossZ);
      r.piston.position.set(r.sx * 1.15, cy, cylEnd); r.piston.scale.z = crossZ - cylEnd;
    }
    // lights follow the time of day
    for (const k of ['lamp', 'cabGlow', 'fire', 'interiorLamp']) {
      const m = mats[k], base = m.userData.base, f = k === 'fire' ? 0.5 + 0.5 * lightsOn + 0.12 * Math.sin(time * 13) : 0.05 + lightsOn * m.userData.k;
      m.color.setRGB(base.r * f, base.g * f, base.b * f);
    }
    mats.interior.emissiveIntensity = 0.03 + lightsOn * 0.5;
    for (const pl of coaches[2].userData.lamps) pl.intensity = 5 + lightsOn * 14;
    if (spot) spot.intensity = lightsOn * 900;
  }
  return { root, update, state };
}
