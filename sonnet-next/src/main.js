import * as THREE from 'three';
import { G } from './globals.js';
import { createSky, createEnvSky } from './sky.js';
import { World } from './world.js';
import { createTrain } from './trainmesh.js';
import { createSmoke } from './smoke.js';
import { createPost } from './post.js';
import { skyState, weatherAt } from './timeofday.js';
import { smoothstep } from './rng.js';
import { Director, liveTod, makeShot, shotCamera, nextFeature, TRAIN_SPEED, buildVideoShots, videoStateAt, videoDuration, VIDEO_PLAN, headSAt } from './shots.js';
import { TrainAudio, axleLayout } from './audio.js';
import { mixAt, attenuate, listener } from './audiomix.js';
import { TRAIN, pieceCentreOffset } from './train.js';
import { eyeExposure, glare } from './exposure.js';
import { FrameTimer, nextScale } from './perf.js';
import { createHud } from './hud.js';
import { createTouch, isTouchDevice } from './touch.js';
import { townInfo, tunnelInfo, bridgeInfo, segmentIndex, segmentType, featureCenter } from './track.js';

const params = new URLSearchParams(location.search);
const FILM = params.has('film');
const CAM_KEYS = { 1: 'drone', 2: 'trackside', 3: 'bridge', 4: 'window', 5: 'tunnel', 6: 'fields' };
const AXLES = axleLayout(TRAIN, pieceCentreOffset);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

class App {
  constructor() {
    const stage = document.getElementById('stage');
    this.film = FILM;
    this.coarse = isTouchDevice();                       // phones/tablets: lighter shadows, fewer pixels, touch controls
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    stage.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(0xffcc99, 0.0006);
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.3, 14000);
    this.sky = createSky(); this.scene.add(this.sky);
    this.envScene = createEnvSky(); this.pmrem = new THREE.PMREMGenerator(this.renderer); this.envU = -1; this.envRT = null;
    this.hemi = new THREE.HemisphereLight(0xaac4ff, 0x6a5030, 0.6); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffb070, 3); this.sun.castShadow = true; this.shadowRes = params.has('lowshadow') || this.coarse ? 2048 : 4096;
    this.sun.shadow.mapSize.set(this.shadowRes, this.shadowRes); this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.35;
    this.scene.add(this.sun, this.sun.target);
    this.world = new World(this.scene);
    this.train = createTrain(); this.scene.add(this.train.root);
    this.smoke = createSmoke(); this.scene.add(this.smoke.mesh);
    this.size = { w: 1920, h: 1080, pr: 1 };
    this.post = null;
    this.scale = this.coarse ? 0.8 : 1; this.timer = new FrameTimer();
    // simulation state
    this.mode = params.has('director') ? 'director' : 'manual';
    this.clock = 0; this.headS = 600; this.speed = TRAIN_SPEED; this.targetSpeed = TRAIN_SPEED;
    this.director = new Director(params.get('seed') ? +params.get('seed') : 11, 600);
    this.manual = { type: 'drone', shot: null, t0: 0, lookYaw: 0, lookPitch: 0, ty: 0, tp: 0, mx: 0, my: 0 };
    this.fixedU = params.has('u') ? +params.get('u') : null; this.todOffset = params.has('t0') ? +params.get('t0') : 0;
    this.lastShot = null; this.audio = null; this.soundOn = true; this.audioState = { nextT: 0, lastShotId: null, hornAt: 0 };
    this.hud = null; this.photo = false; this.lastHud = 0;
    this.dbg = { fog: 1, shafts: 1, bloom: 1, ambient: 1, sun: 1, exposure: 1, grade: 1 };   // tuning/diagnostic multipliers
  }

  async init() {
    const { w, h } = this.size;
    this.resize(true);
    const first = this.mode === 'director' ? this.director.at(0).shot : null;
    this.setManualCamera('drone', true);
    this.world.setFocus([this.headS, this.headS + 500]); this.world.rebase(this.headS);
    if (first) { this.world.setFocus([first.headS0]); this.world.rebase(first.headS0); }
    this.world.flush();
  }

  resize(force = false) {
    if (this.film) return;
    const w = window.innerWidth, h = window.innerHeight, pr = Math.min(window.devicePixelRatio || 1, this.coarse ? 1.5 : 1.75) * this.scale;
    this.setSize(w, h, pr);
  }
  setSize(w, h, pr) {
    this.size = { w, h, pr }; this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, !this.film || true);
    if (!this.post) this.post = createPost(this.renderer, this.scene, this.camera, w * pr, h * pr, this.coarse ? 2 : 4);
    this.post.setSize(w, h, pr); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------ sky + lighting
  applySky(u, fade = 1, eye = 1) {
    const s = skyState(u), w = weatherAt(u);
    G.sunDirW.value.set(...s.sunDir).normalize();
    G.sunColor.value.setRGB(...s.sunColor); G.horizon.value.setRGB(...s.horizon); G.zenith.value.setRGB(...s.zenith);
    G.sunFog.value.setRGB(...s.sunColor).lerp(G.horizon.value, 0.35).multiplyScalar(1.05);
    G.cloud.value = w.cloud; G.stars.value = s.stars; G.lightsOn.value = s.lightsOn;
    this.scene.fog.color.setRGB(...s.fog); this.scene.fog.density = 0.00031 * (0.75 + 1.4 * w.haze) * this.dbg.fog * (1 - 0.45 * smoothstep(0.55, 1, u));
    G.fogP.value.set(14, 0.034, 1.0, 0);
    this.sun.color.setRGB(...s.sunColor); this.sun.intensity = s.sunIntensity * this.dbg.sun;
    this.hemi.color.setRGB(s.zenith[0] * 0.8 + s.horizon[0] * 0.55, s.zenith[1] * 0.85 + s.horizon[1] * 0.42, s.zenith[2] * 0.95 + s.horizon[2] * 0.3);
    this.hemi.groundColor.setRGB(0.34 * s.horizon[0] + 0.07, 0.25 * s.horizon[1] + 0.055, 0.14 * s.horizon[2] + 0.05); this.hemi.intensity = s.ambient * 2.6 * this.dbg.ambient;
    this.renderer.toneMappingExposure = s.exposure * eye * this.dbg.exposure;
    const q = Math.round(u / 0.01) * 0.01;
    if (q !== this.envU) { this.envU = q; const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 500); this.scene.environment = rt.texture; this.scene.environmentIntensity = 0.55 * (0.5 + s.ambient); if (this.envRT) this.envRT.dispose(); this.envRT = rt; }
    return s;
  }

  // ------------------------------------------------------------ frame composition
  /** Draw the world for state st: { u, fade, headS, speed, cam, time }. */
  renderState(st) {
    const O = Math.floor(st.headS / 2000) * 2000;
    if (O !== this.world.O) this.world.rebase(st.headS);
    const eye = eyeExposure(st.cam.anchorS ?? st.headS);
    const s = this.applySky(st.u, st.fade, eye);
    G.time.value = st.time;
    const cam = st.cam, c = this.camera;
    c.position.set(cam.pos[0], cam.pos[1], cam.pos[2] + O);
    c.near = cam.interior ? 0.06 : 0.3; c.fov = cam.fov;
    if (c.aspect < 1.5) { // portrait / tablet: widen the vertical FOV so the train isn't squeezed into a thin slice
      const k = 1 + 0.45 * (16 / 9 / c.aspect - 1);
      c.fov = Math.min(88, (2 * Math.atan(Math.tan((c.fov * Math.PI) / 360) * k) * 180) / Math.PI);
    }
    c.updateProjectionMatrix();
    c.up.set(0, 1, 0); c.lookAt(cam.look[0], cam.look[1], cam.look[2] + O); if (cam.roll) c.rotateZ(cam.roll);
    if (st.lookOffset) { c.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), -st.lookOffset.yaw); c.rotateX(st.lookOffset.pitch); }
    c.updateMatrixWorld();
    this.sky.position.copy(c.position);
    // train, smoke
    this.train.update(st.headS, O, s.lightsOn, st.time);
    const lit = new THREE.Color().setRGB(...s.sunColor).multiplyScalar(s.sunIntensity * 0.16).add(new THREE.Color().setRGB(...s.horizon).multiplyScalar(0.4));
    const shade = new THREE.Color().setRGB(...s.zenith).multiplyScalar(0.8).add(new THREE.Color().setRGB(...s.horizon).multiplyScalar(0.12));
    this.smoke.update(st.time, st.headS, st.speed, O, lit, shade, 0.9);
    this.world.updateLights(s.lightsOn); this.world.updateLod(st.cam.anchorS ?? st.headS);
    // shadows follow the interesting spot, snapped to the texel grid so they never shimmer
    const anchor = cam.anchorS ?? st.headS, size = cam.shadowSize ?? 200;
    const sdir = G.sunDirW.value, up = new THREE.Vector3(0, 1, 0), lx = new THREE.Vector3().crossVectors(up, sdir).normalize(), ly = new THREE.Vector3().crossVectors(sdir, lx);
    const f = new THREE.Vector3(cam.anchorPos ? cam.anchorPos[0] : (cam.look[0] + cam.pos[0]) / 2, (cam.look[1] + cam.pos[1]) / 2, (cam.anchorPos ? cam.anchorPos[2] : (cam.look[2] + cam.pos[2]) / 2) + O);
    const texel = size / this.shadowRes, cx = Math.round(f.dot(lx) / texel) * texel, cy = Math.round(f.dot(ly) / texel) * texel, cz = f.dot(sdir);
    this.sun.target.position.copy(lx).multiplyScalar(cx).addScaledVector(ly, cy).addScaledVector(sdir, cz);
    this.sun.position.copy(this.sun.target.position).addScaledVector(sdir, 600);
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -size / 2; sc.right = sc.top = size / 2; sc.near = 1; sc.far = 1400; sc.updateProjectionMatrix();
    this.sun.target.updateMatrixWorld();
    // post
    this.post.update(G.sunDirW.value, c, G.sunColor.value, (0.55 + 0.9 * glare(eye)) * Math.min(1, s.sunIntensity), st.time, st.fade);
    this.post.bloom.strength = (0.22 + 0.6 * glare(eye)) * this.dbg.bloom; this.post.shafts.enabled = this.dbg.shafts > 0; this.post.shafts.uniforms.uStrength.value *= this.dbg.shafts;
    this.post.composer.render();
  }

  // ----------------------------------------------------------------- manual mode
  setManualCamera(type, silent = false) {
    const m = this.manual, v = Math.max(8, this.speed), hs = this.headS;
    m.type = type; m.t0 = this.clock; m.lookYaw = 0; m.lookPitch = 0; m.ty = 0; m.tp = 0; this.touch?.setActive(type);
    const seed = 3 + Math.floor(hs / 1000) % 7;
    if (type === 'trackside' || type === 'fields') {
      const camS = hs + Math.max(190, v * 8.5), k = segmentIndex(camS);
      m.shot = Object.assign(makeShot(type, k, type === 'fields' ? 12 : 11, seed, v), { camS, tPass: 2.5 });
      m.shot.headS0 = camS - v * (type === 'fields' ? 4.2 : 2.5) - (type === 'fields' ? 0 : 0);
      if (type === 'fields') m.shot.headS0 = camS - 95;
    } else if (type === 'bridge' || type === 'tunnel') {
      const f = nextFeature(type, hs, 300);
      m.shot = makeShot(type, f.k, 9, seed, TRAIN_SPEED);
      this.headS = m.shot.headS0; this.speed = this.targetSpeed = TRAIN_SPEED;
    } else m.shot = makeShot(type, segmentIndex(hs), 60, seed, TRAIN_SPEED);
    if (!silent) this.world.setFocus([this.headS, m.shot.camS ?? this.headS]);
  }
  manualState(dt) {
    const m = this.manual, sh = m.shot;
    let t;
    if (sh.type === 'trackside' || sh.type === 'bridge' || sh.type === 'fields') t = (this.headS - sh.headS0) / sh.v; else t = this.clock - m.t0;
    const cam = shotCamera(sh, t, this.headS);
    if (this.coarse && !this.dragging) { const k = Math.pow(0.5, dt / 2.5); m.ty *= k; m.tp *= k; }   // the view eases back after a drag
    m.lookYaw += (m.ty - m.lookYaw) * Math.min(1, dt * 4); m.lookPitch += (m.tp - m.lookPitch) * Math.min(1, dt * 4);
    let lookOffset = null;
    if (sh.type === 'window' || sh.type === 'tunnel') lookOffset = { yaw: m.lookYaw, pitch: m.lookPitch };
    else { // orbit the subject: mouse X swings around, Y raises/lowers
      const p = new THREE.Vector3(cam.pos[0] - cam.look[0], cam.pos[1] - cam.look[1], cam.pos[2] - cam.look[2]);
      const r = Math.hypot(p.x, p.z), az = Math.atan2(p.z, p.x) + m.lookYaw * 0.9, el = Math.atan2(p.y, r) + m.lookPitch * 0.6;
      const nr = Math.hypot(r, p.y) * Math.cos(clamp(el, 0.02, 1.35)) / Math.max(Math.cos(Math.atan2(p.y, r)), 0.2);
      cam.pos = [cam.look[0] + Math.cos(az) * nr, Math.max(cam.look[1] + Math.hypot(r, p.y) * Math.sin(clamp(el, 0.02, 1.35)), cam.pos[1] * 0.2), cam.look[2] + Math.sin(az) * nr];
    }
    // auto-relocate fixed cameras once the train has left them
    if (sh.type === 'trackside' || sh.type === 'fields') { if (this.headS - sh.camS > 260) this.setManualCamera(sh.type, true); }
    else if (sh.type === 'bridge') { const b = bridgeInfo(sh.k); if (this.headS - b.s1 > 500) this.setManualCamera('drone', true); }
    return { cam, lookOffset };
  }

  // ------------------------------------------------------------------- frame loop
  frame(now) {
    const dt = Math.min(0.1, (now - (this.lastNow ?? now)) / 1000); this.lastNow = now;
    this.timer.push(dt * 1000); this.clock += dt;
    if (this.timer.full) { const ns = nextScale(this.scale, this.timer.avg); if (ns !== this.scale) { this.scale = ns; this.resize(); } this.timer.reset(); }
    let st;
    const tod = this.fixedU !== null ? { u: this.fixedU, fade: 1 } : liveTod(this.clock + this.todOffset);
    if (this.mode === 'director') {
      const a = this.director.at(this.clock), sh = a.shot, nxt = this.director.at(Math.min(this.clock + 7, sh.t0 + sh.dur + 0.1));
      if (this.lastShot !== sh) { this.lastShot = sh; this.world.setFocus([sh.headS0 + sh.v * 4, sh.camS ?? sh.headS0]); this.world.rebase(sh.headS0); this.world.pump(220); this.onCut(sh); }
      else if (nxt.shot !== sh) this.world.setFocus([sh.headS0 + sh.v * a.t, nxt.shot.headS0 + nxt.shot.v * 3, nxt.shot.camS ?? nxt.shot.headS0]);
      this.headS = headSAt(sh, a.t); this.speed = sh.v;
      st = { u: tod.u, fade: tod.fade, headS: this.headS, speed: sh.v, cam: shotCamera(sh, a.t), time: this.clock, shot: sh, tLocal: a.t };
    } else {
      const k = 14;
      if (this.keys?.has('w') || this.keys?.has('arrowup')) this.targetSpeed = Math.min(45, this.targetSpeed + k * dt);
      if (this.keys?.has('s') || this.keys?.has('arrowdown')) this.targetSpeed = Math.max(0, this.targetSpeed - k * dt);
      this.speed += (this.targetSpeed - this.speed) * Math.min(1, dt * 0.9); if (this.speed < 0.05 && this.targetSpeed < 0.05) this.speed = 0;
      this.headS += this.speed * dt;
      this.world.setFocus([this.headS, this.manual.shot?.camS ?? this.headS, this.headS + 600]);
      const ms = this.manualState(dt);
      st = { u: tod.u, fade: tod.fade, headS: this.headS, speed: this.speed, cam: ms.cam, lookOffset: ms.lookOffset, time: this.clock, shot: this.manual.shot, tLocal: (this.headS - this.manual.shot.headS0) / this.manual.shot.v };
    }
    if (Math.floor(this.clock * 4) !== this._rf) { this._rf = Math.floor(this.clock * 4); this.world.refresh(); }
    this.world.pump(this.mode === 'director' ? 5 : 4);
    this.renderState(st);
    this.updateAudio(st, dt);
    if (this.hud && this.mode === 'manual') this.updateHud(st);
  }

  updateHud(st) {
    if (this.clock - this.lastHud < 0.1) return; this.lastHud = this.clock;
    const f = nextFeature('town', st.headS - 30, 0), T = townInfo(f.k);
    this.hud.update({ u: st.u, speed: st.speed, station: T.name, dist: T.stationS - st.headS });
  }
  onCut(shot) { this.audioState.hornAt = (shot.type === 'bridge' || shot.type === 'tunnel') ? this.clock + 2.2 : 0; }

  // -------------------------------------------------------------------------- audio
  ensureAudio() {
    if (this.audio || !this.soundOn) return;
    const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
    const ctx = new Ctx({ latencyHint: 'interactive' }); this.audio = new TrainAudio(ctx);
    this.audio.master.gain.setTargetAtTime(1, ctx.currentTime, 1.2);
  }
  updateAudio(st, dt) {
    const a = this.audio; if (!a || !this.soundOn) return; if (a.ctx.state === 'suspended') a.ctx.resume();
    const now = a.ctx.currentTime, shot = st.shot, tl = st.tLocal ?? 0;
    const { mix, listener: L } = mixAt({ ...shot, v: Math.max(st.speed, 0.1) }, tl, st.u, st.headS);
    a.setMix({ ...mix, master: 1 }, now, 0.12, true);
    const horizon = now + 0.4; let t0 = Math.max(this.audioState.nextT, now);
    if (t0 < horizon && st.speed > 0.5) {
      const v = st.speed, h0 = st.headS, moving = shot.type === 'drone' || shot.type === 'window' || shot.type === 'tunnel';
      const lis = (t) => ({ s: L.s + (moving ? v * (t - now) : 0), lat: L.lat, interior: L.interior });
      const near = L.interior ? 4 : 14;
      a.scheduleRun(t0, horizon, h0 + v * (t0 - now), v, AXLES,
        (ax, t) => attenuate(lis(t), h0 + v * (t - now) - ax.d, near, (L.interior ? 1.0 : shot.type === 'trackside' ? 1.1 : 0.55) * ax.w),
        (t) => attenuate(lis(t), h0 + v * (t - now) - 6, near * 1.6, L.interior ? 0.2 : 0.55), shot.seed || 1);
      this.audioState.nextT = horizon;
    }
    if (this.audioState.hornAt && now > 0 && this.clock >= this.audioState.hornAt) { this.audioState.hornAt = 0; a.horn(now + 0.05, 2.4, 0.5, 1); }
    if (Math.random() < dt / 42 && st.u < 0.55) a.bird(now + 0.1, 0.035, Math.floor(this.clock));
  }

  // ----------------------------------------------------------------------- controls
  bindInput() {
    this.keys = new Set();
    addEventListener('keydown', (e) => {
      if (e.repeat && !'wsarrowuparrowdown'.includes(e.key.toLowerCase())) return;
      const k = e.key.toLowerCase(); this.keys.add(k); this.ensureAudio();
      if (CAM_KEYS[k] && this.mode === 'manual') { this.setManualCamera(CAM_KEYS[k]); this.world.refresh(); this.world.pump(120); }
      else if (CAM_KEYS[k]) { this.setMode('manual'); this.setManualCamera(CAM_KEYS[k]); }
      else if (k === 'c') this.setMode(this.mode === 'director' ? 'manual' : 'director');
      else if (k === 'p') this.setPhoto(!this.photo);
      else if (k === 'm') this.setSound(!this.soundOn);
      else if (k === 'f') { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }
      else if (k === 'escape' && this.photo) this.setPhoto(false);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    const stage = document.getElementById('stage'); let drag = null;
    addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const m = this.manual; m.ty = clamp((e.clientX / innerWidth - 0.5) * 2, -1, 1) * (m.type === 'window' || m.type === 'tunnel' ? 1.9 : 1.4); m.tp = clamp((0.5 - e.clientY / innerHeight) * 2, -1, 1) * (m.type === 'window' || m.type === 'tunnel' ? 0.7 : 0.8); });
    addEventListener('pointerdown', () => this.ensureAudio());
    const unlock = () => { this.ensureAudio(); if (this.audio && this.audio.ctx.state === 'suspended') this.audio.ctx.resume(); };
    addEventListener('touchend', unlock, { passive: true }); addEventListener('click', unlock);   // iOS only unlocks audio from touchend/click
    // touch: drag to look; a short tap reveals the way out of director mode or leaves photo mode
    stage.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; drag = { id: e.pointerId, x: e.clientX, y: e.clientY, ty: this.manual.ty, tp: this.manual.tp, t: performance.now(), moved: 0 }; this.dragging = true; });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return; const m = this.manual, wide = m.type === 'window' || m.type === 'tunnel';
      drag.moved = Math.max(drag.moved, Math.hypot(e.clientX - drag.x, e.clientY - drag.y));
      const dx = (e.clientX - drag.x) / innerWidth, dy = (e.clientY - drag.y) / innerHeight;
      if (wide) { m.ty = clamp(drag.ty - dx * 3.4, -1.9, 1.9); m.tp = clamp(drag.tp + dy * 1.6, -0.7, 0.7); }   // inside: grab the view and turn your head
      else { m.ty = clamp(drag.ty + dx * 2.6, -1.4, 1.4); m.tp = clamp(drag.tp - dy * 1.6, -0.8, 0.8); }        // outside: orbit the train
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return; const tap = drag.moved < 10 && performance.now() - drag.t < 450; drag = null; this.dragging = false;
      if (!tap) return;
      if (this.photo) this.setPhoto(false); else if (this.mode === 'director') this.touch?.peek();
    };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) { drag = null; this.dragging = false; } });
    stage.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { this.lastNow = undefined; });
  }
  setMode(mode) {
    this.mode = mode; document.body.classList.toggle('director', mode === 'director'); this.touch?.hidePeek();
    if (this.hud) { this.hud.show(mode === 'manual'); this.hud.photo(false); this.photo = false; }
    if (mode === 'director') { this.director = new Director(this.director.seed, this.headS); this.clock = 0; this.todOffset += 0; this.lastShot = null; }
    else this.setManualCamera('drone');
  }
  setPhoto(on) { this.photo = on; document.body.classList.toggle('photo', on); this.hud?.photo(on); }
  setSound(on) { this.soundOn = on; this.hud?.setSound(on); if (on) this.ensureAudio(); if (this.audio) this.audio.master.gain.setTargetAtTime(on ? 1 : 0, this.audio.ctx.currentTime, 0.2); }
}

// ----------------------------------------------------------------------------- boot
const app = new App();
const boot = document.getElementById('boot');
const ready = (async () => {
  await app.init();
  if (FILM) { document.body.classList.add('film'); return; }
  app.hud = createHud({ onSound: () => app.setSound(!app.soundOn), onPhoto: () => app.setPhoto(!app.photo), onDirector: () => app.setMode(app.mode === 'director' ? 'manual' : 'director'), onFullscreen: () => { const d = document, r = d.documentElement; if (!d.fullscreenElement && !d.webkitFullscreenElement) (r.requestFullscreen || r.webkitRequestFullscreen)?.call(r); else (d.exitFullscreen || d.webkitExitFullscreen)?.call(d); } });
  app.bindInput();
  if (app.coarse) {
    document.body.classList.add('touch');
    app.touch = createTouch({
      onCamera: (type) => { if (app.mode !== 'manual') app.setMode('manual'); app.setManualCamera(type); app.world.refresh(); app.world.pump(120); },
      onHold: (k, down) => { if (down) app.keys.add(k); else app.keys.delete(k); },
      onExit: () => app.setMode('manual'),
    });
    app.touch.setActive(app.manual.type);
  }
  app.setMode(app.mode);
  app.hud.show(app.mode === 'manual');
  const loop = (now) => { requestAnimationFrame(loop); try { app.frame(now); } catch (err) { console.error(err); } };
  requestAnimationFrame(loop);
  setTimeout(() => boot.classList.add('gone'), 400);
  setTimeout(() => app.hud?.hint(false), 14000);
})();

// ---------------------------------------------------------------- offline / film API
const filmShots = buildVideoShots();
window.golden = {
  app, ready, plan: VIDEO_PLAN, shots: filmShots, duration: videoDuration(filmShots),
  /** Size the drawing buffer exactly (no devicePixelRatio games) for frame-exact capture. */
  setFilmSize(w, h) { app.film = true; app.setSize(w, h, 1); document.body.classList.add('film'); },
  /** Render film time t (seconds). Synchronous; the world is flushed whenever the shot changes. */
  renderFilmFrame(t) {
    const st = videoStateAt(filmShots, t);
    if (app.lastShot !== st.shot) { app.lastShot = st.shot; app.world.setFocus([st.shot.headS0 + st.shot.v * 3, st.shot.camS ?? st.shot.headS0, st.shot.headS0 + st.shot.v * st.shot.dur]); app.world.rebase(st.shot.headS0); app.world.flush(); }
    app.renderState({ u: st.u, fade: 1, headS: st.headS, speed: st.shot.v, cam: st.cam, time: t });
    return { shot: st.shot.name, index: filmShots.indexOf(st.shot) };
  },
  /** Render an arbitrary shot (for the critic and stills). */
  renderStill({ type, k, tLocal = 3, u = 0.1, dur = 8, seed = 4, time = 12, lat = 0 }) {
    const sh = makeShot(type, k, dur, seed); sh.t0 = 0; if (lat) sh.lat = lat;
    app.lastShot = sh; app.world.setFocus([sh.headS0 + sh.v * tLocal, sh.camS ?? sh.headS0]); app.world.rebase(sh.headS0); app.world.flush();
    const headS = headSAt(sh, tLocal);
    app.renderState({ u, fade: 1, headS, speed: sh.v, cam: shotCamera(sh, tLocal), time });
    return { headS, camS: shotCamera(sh, tLocal).anchorS };
  },
  tris() { return app.renderer.info.render.triangles; },
  info() { const r = app.renderer.info; return { calls: r.render.calls, tris: r.render.triangles, geoms: r.memory.geometries, textures: r.memory.textures, chunks: app.world.chunks.size }; },
  async renderAudio() { const m = await import('./filmaudio.js'); return m.renderFilmAudio(filmShots, VIDEO_PLAN); },
};
