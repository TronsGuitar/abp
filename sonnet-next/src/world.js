// World manager: streams terrain chunks, props and features (bridge/tunnel/station/water) around one or more
// focus points. Work is time-sliced; flush() finishes everything at once (used for cuts and offline rendering).
import * as THREE from 'three';
import { CHUNK, terrainJob, terrainMaterial, drain } from './terrain.js';
import { propsJob } from './props.js';
import * as M from './models.js';
import { buildTrackChunk, buildBridge, buildTunnel, buildStation, buildPoles, sweep, RAIL_TOP } from './structures.js';
import { riverGeometry, valleyStreamGeometry, lakeGeometry, waterMaterial } from './water.js';
import { SEG_LEN, segmentType, featureCenter, tunnelInfo, bridgeInfo, townInfo } from './track.js';
import { G, patch } from './globals.js';

const T = THREE;
const BEHIND = 700, AHEAD_NEAR = 1500, AHEAD_FAR = 7200, BEHIND_FAR = 1200;

function instanced(geo, mat, inst, { cast = true, receive = false } = {}) {
  if (!inst.count) return null;
  const im = new T.InstancedMesh(geo, mat, inst.count);
  im.instanceMatrix.array.set(inst.matrices()); im.instanceMatrix.needsUpdate = true;
  const col = inst.colors(); im.instanceColor = new T.InstancedBufferAttribute(col, 3);
  im.castShadow = cast; im.receiveShadow = receive; im.frustumCulled = true;
  im.computeBoundingSphere();
  return im;
}

export class World {
  constructor(scene) {
    this.scene = scene; this.O = 0; this.chunks = new Map(); this.features = new Map(); this.queue = []; this.focus = [0];
    this.root = new T.Group(); scene.add(this.root);
    this.matTerrain = terrainMaterial(); this.matBallast = terrainMaterial(T.DoubleSide);
    const foliage = (key) => patch(new T.MeshLambertMaterial({ vertexColors: true }), key, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWind;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 ip = vec3(instanceMatrix[3]);
            float sw = sin(uTime * 1.25 + ip.x * 0.21 + ip.z * 0.17) * 0.5 + sin(uTime * 2.3 + ip.z * 0.4) * 0.25;
            float hgt = max(transformed.y, 0.0);
            transformed.x += sw * hgt * hgt * 0.0042 * uWind.x; transformed.z += sw * hgt * hgt * 0.0026;
          #endif`);
      // translucent leaves: light glows through when looking toward the sun
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
        #ifdef USE_FOG
          float back = pow(max(dot(normalize(vFogRel), uSunDirW), 0.0), 2.5);
          outgoingLight += diffuseColor.rgb * uSunFog * back * 1.35;
        #endif
        #include <opaque_fragment>`);
    });
    this.mats = {
      foliage: foliage('foliage'),
      house: patch(new T.MeshLambertMaterial({ vertexColors: true }), 'house'),
      windows: patch(new T.MeshBasicMaterial({ color: 0x000000 }), 'windows'),
      rail: patch(new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.32, side: T.DoubleSide }), 'rail'),
      sleeper: patch(new T.MeshLambertMaterial({ vertexColors: true }), 'sleeper'),
      stone: patch(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), 'stone'),
      tunnel: patch(new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }), 'tunnel'),
      water: waterMaterial(),
      wire: patch(new T.LineBasicMaterial({ color: 0x1a1612 }), 'wire'),
      tuft: Object.assign(patch(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), 'tuft', (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWind;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vec4 ip4 = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
            transformed *= 1.0 - smoothstep(60., 140., length(ip4.xyz));
            float sw2 = sin(uTime * 1.9 + instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.5);
            transformed.x += sw2 * transformed.y * transformed.y * 0.07;`);
      }), {}),
    };
    this.geo = {
      pine: M.makePine(0), oak: M.makeOak(3, 0), poplar: M.makePoplar(0), pineLo: M.makePine(1), oakLo: M.makeOak(3, 1), poplarLo: M.makePoplar(1), bush: M.makeBush(), tuft: M.makeTuft(), church: M.makeChurch(), pole: M.makePole(), sleeper: M.makeSleeper(),
      houses: [M.makeHouse(0), M.makeHouse(1), M.makeHouse(2)],
    };
    this.tunnelMeshes = [];
    this.stats = { pending: 0 };
  }

  /** Scene z for a world s (z = -s + O). */
  rebase(headS) { this.O = Math.floor(headS / 2000) * 2000; for (const c of this.chunks.values()) this._place(c); for (const f of this.features.values()) f.group.position.z = this.O - f.sRef; }
  _place(c) { c.group.position.z = this.O - c.s0; }

  setFocus(list) { this.focus = list; }

  _wantFar(ci) { const cs = ci * CHUNK + CHUNK / 2; return this.focus.some((f) => cs > f - BEHIND_FAR && cs < f + AHEAD_FAR); }
  _wantNear(ci) { const cs = ci * CHUNK + CHUNK / 2; return this.focus.some((f) => cs > f - BEHIND && cs < f + AHEAD_NEAR); }
  _dist(ci) { const cs = ci * CHUNK + CHUNK / 2; return Math.min(...this.focus.map((f) => Math.abs(cs - f - 200))); }

  /** Queue missing work around the focus points and drop what is no longer needed. */
  refresh() {
    const lo = Math.floor((Math.min(...this.focus) - BEHIND_FAR) / CHUNK), hi = Math.ceil((Math.max(...this.focus) + AHEAD_FAR) / CHUNK);
    for (let ci = lo; ci <= hi; ci++) {
      if (!this._wantFar(ci)) continue;
      let c = this.chunks.get(ci);
      if (!c) { c = { ci, s0: ci * CHUNK, group: new T.Group(), full: null, near: false, jobs: new Set(), meshes: [], disposables: [] }; this.chunks.set(ci, c); this.root.add(c.group); this._place(c); }
      if (!c.full && !c.near && !c.jobs.has('full')) this._enqueue(c, 'full');
      if (this._wantNear(ci) && !c.near && !c.jobs.has('near')) this._enqueue(c, 'near');
    }
    for (const [ci, c] of this.chunks) if (!this._wantFar(ci)) this._dispose(ci, c);
    // features
    const kLo = Math.floor((Math.min(...this.focus) - BEHIND) / SEG_LEN) - 1, kHi = Math.floor((Math.max(...this.focus) + AHEAD_NEAR) / SEG_LEN) + 1;
    for (let k = Math.max(0, kLo); k <= kHi; k++) {
      const t = segmentType(k);
      if (t === 'wheat' && !this.features.has(k)) this._enqueueFeature(k);
      if (['bridge', 'tunnel', 'town', 'lake'].includes(t) && !this.features.has(k)) this._enqueueFeature(k);
    }
    for (const [k, f] of this.features) { if (k + 1 < kLo - 1 || k - 1 > kHi + 1) this._disposeFeature(k, f); }
    this.queue.sort((a, b) => a.pri - b.pri);
    this.stats.pending = this.queue.length;
  }
  _enqueue(c, kind) {
    c.jobs.add(kind);
    const gen = kind === 'full' ? this._fullJob(c) : this._nearJob(c);
    this.queue.push({ kind, c, gen, pri: this._dist(c.ci) + (kind === 'near' ? 1500 : 0) });
  }
  _enqueueFeature(k) {
    this.features.set(k, { k, building: true, group: new T.Group(), sRef: featureCenter(k), disposables: [] });
    this.queue.push({ kind: 'feature', k, gen: this._featureJob(k), pri: -1 });
  }

  *_fullJob(c) {
    const g = yield* terrainJob(c.ci, 'full');
    if (!this.chunks.has(c.ci) || c.near) { g.dispose(); return; }
    const m = new T.Mesh(g, this.matTerrain); m.receiveShadow = true; m.frustumCulled = true;
    c.group.add(m); c.full = m; c.disposables.push(g);
  }
  *_nearJob(c) {
    const sides = yield* terrainJob(c.ci, 'sides');
    const near = yield* terrainJob(c.ci, 'near');
    const props = yield* propsJob(c.ci);
    if (!this.chunks.has(c.ci)) { sides.dispose(); near.dispose(); return; }
    const add = (o) => { if (o) { c.group.add(o); c.meshes.push(o); } };
    const ms = new T.Mesh(sides, this.matTerrain); ms.receiveShadow = true;
    const mn = new T.Mesh(near, this.matTerrain); mn.receiveShadow = true;
    add(ms); add(mn); c.disposables.push(sides, near);
    if (c.full) { c.group.remove(c.full); c.full.geometry.dispose(); c.full = null; }
    const G_ = this.geo;
    c.lod = [];
    for (const [hi, lo, inst] of [[G_.pine, G_.pineLo, props.pine], [G_.oak, G_.oakLo, props.oak], [G_.poplar, G_.poplarLo, props.poplar]]) {
      const h = instanced(hi, this.mats.foliage, inst, { receive: true }), l = instanced(lo, this.mats.foliage, inst, { cast: false, receive: false });
      if (h) { add(h); add(l); c.lod.push({ hi: h, lo: l }); }
    }
    add(instanced(G_.bush, this.mats.foliage, props.bush, { cast: false, receive: true }));
    add(instanced(G_.tuft, this.mats.tuft, props.tuft, { cast: false }));
    props.house.forEach((inst, i) => { add(instanced(G_.houses[i].body, this.mats.house, inst, { receive: true })); const w = instanced(G_.houses[i].windows, this.mats.windows, inst, { cast: false }); if (w) { w.userData.windows = true; add(w); } });
    add(instanced(G_.church, this.mats.house, props.church, { receive: true }));
    // track bed
    const tk = buildTrackChunk(c.s0, CHUNK);
    const mb = new T.Mesh(tk.ballast, this.matBallast); mb.receiveShadow = true; add(mb);
    const mr = new T.Mesh(tk.rails, this.mats.rail); mr.castShadow = true; add(mr);
    c.disposables.push(tk.ballast, tk.rails);
    const sl = new T.InstancedMesh(G_.sleeper, this.mats.sleeper, tk.sleeperMatrices.length);
    tk.sleeperMatrices.forEach((m, i) => sl.setMatrixAt(i, m)); sl.receiveShadow = true; sl.castShadow = true; add(sl);
    const poleM = []; const wires = buildPoles(c.s0, c.s0 + CHUNK, c.s0, poleM);
    if (poleM.length) { const pm = new T.InstancedMesh(G_.pole, this.mats.sleeper, poleM.length); poleM.forEach((m, i) => pm.setMatrixAt(i, m)); pm.castShadow = true; add(pm); }
    const wl = new T.LineSegments(wires, this.mats.wire); wl.frustumCulled = false; add(wl); c.disposables.push(wires);
    c.near = true;
  }
  *_featureJob(k) {
    const f = this.features.get(k), t = segmentType(k), add = (o) => { f.group.add(o); }, shift = (g) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + f.sRef); p.needsUpdate = true; g.computeBoundingSphere(); f.disposables.push(g); return g; };
    yield;
    if (t === 'bridge') {
      const bg = shift(buildBridge(k)); const m = new T.Mesh(bg, this.mats.stone); m.castShadow = true; m.receiveShadow = true; add(m); yield;
      const sg = valleyStreamGeometry(k); if (sg) { shift(sg); add(Object.assign(new T.Mesh(sg, this.mats.water), { renderOrder: 2 })); }
    } else if (t === 'tunnel') {
      const tn = buildTunnel(k); shift(tn.tube); shift(tn.portals);
      const tm = new T.Mesh(tn.tube, this.mats.tunnel); add(tm);
      const pm = new T.Mesh(tn.portals, this.mats.stone); pm.castShadow = true; pm.receiveShadow = true; add(pm);
      // Invisible hill hull: casts the hill's shadow so the train inside is dark and emerges into sunlight at the portal.
      const hull = shift(sweep(tn.info.s0 + 1.5, tn.info.s1 - 1.5, 10, [[-13, 5.6], [13, 5.6], [13, 46], [-13, 46]], () => [0.5, 0.5, 0.5], { closed: true }));
      const hm = new T.Mesh(hull, new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: T.DoubleSide })); hm.castShadow = true; hm.frustumCulled = false; add(hm);
    } else if (t === 'town') {
      const st = buildStation(k); shift(st.geometry); const m = new T.Mesh(st.geometry, this.mats.stone); m.castShadow = true; m.receiveShadow = true; add(m);
      shift(st.lamps); const lm = new T.Mesh(st.lamps, this.mats.windows); lm.userData.windows = true; add(lm);
      st.signs.forEach((s) => { s.position.z += f.sRef; add(s); });
    } else if (t === 'lake') {
      const lg = shift(lakeGeometry(k)); add(Object.assign(new T.Mesh(lg, this.mats.water), { renderOrder: 2 }));
    } else if (t === 'wheat') {
      const rg = riverGeometry(k); if (rg) { shift(rg); add(Object.assign(new T.Mesh(rg, this.mats.water), { renderOrder: 2 })); }
    }
    f.group.position.z = this.O - f.sRef; f.group.traverse((o) => { if (o.isMesh) o.matrixAutoUpdate = true; });
    this.root.add(f.group); f.building = false;
  }
  _dispose(ci, c) {
    this.root.remove(c.group); c.disposables.forEach((g) => g.dispose());
    c.group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    this.chunks.delete(ci); this.queue = this.queue.filter((j) => j.c !== c);
  }
  _disposeFeature(k, f) { this.root.remove(f.group); f.disposables.forEach((g) => g.dispose()); this.features.delete(k); this.queue = this.queue.filter((j) => j.k !== k); }

  /** Run queued jobs for up to `ms` milliseconds (always at least one step if anything is queued). */
  pump(ms) {
    const t0 = performance.now();
    while (this.queue.length) {
      const job = this.queue[0], r = job.gen.next();
      if (r.done) { this.queue.shift(); job.c?.jobs.delete(job.kind); }
      if (performance.now() - t0 > ms) break;
    }
    this.stats.pending = this.queue.length;
  }
  /** Finish everything now. */
  flush() { this.refresh(); let guard = 0; while (this.queue.length && guard++ < 100000) this.pump(1e9); this.refresh(); while (this.queue.length && guard++ < 200000) this.pump(1e9); }

  /** Swap tree detail by distance from the point the camera is interested in. */
  updateLod(focusS) {
    for (const c of this.chunks.values()) {
      if (!c.lod) continue;
      const hi = Math.abs(c.s0 + CHUNK / 2 - focusS) < 330;
      for (const p of c.lod) { p.hi.visible = hi; p.lo.visible = !hi; }
    }
  }
  /** Tune lit-window brightness etc. each frame. */
  updateLights(lightsOn) {
    const k = lightsOn;
    this.mats.windows.color.setRGB(1.0 * k * 3.2, 0.62 * k * 3.2, 0.26 * k * 3.2);
  }
  isInTunnel(s) { const k = Math.floor(s / SEG_LEN); for (const kk of [k - 1, k, k + 1]) if (segmentType(kk) === 'tunnel') { const ti = tunnelInfo(kk); if (s > ti.s0 && s < ti.s1) return { k: kk, ...ti }; } return null; }
}
