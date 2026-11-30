import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Director, SHOT_TYPES, buildVideoShots, videoDuration, videoStateAt, shotCamera, makeShot, liveTod, VIDEO_PLAN, TRAIN_SPEED, nextFeature, headSAt,
} from '../src/shots.js';
import { terrainH, segmentType, tunnelInfo, bridgeInfo } from '../src/track.js';
import { skyState, formatClock, periodLabel, weatherAt, sunElevationDeg } from '../src/timeofday.js';
import { eyeExposure } from '../src/exposure.js';
import { nextScale, FrameTimer } from '../src/perf.js';
import { formatDistance, kmh } from '../src/hud.js';
import { mixAt, attenuate, trainGap } from '../src/audiomix.js';
import { trainLength, TRAIN } from '../src/train.js';
import { CAMERAS } from '../src/touch.js';

test('director cuts every 6-10 s, never repeats a shot type, and visits all five cameras', () => {
  const d = new Director(11, 600); const seen = new Set(); let prev = ''; let t = 0;
  for (let i = 0; i < 60; i++) {
    const a = d.at(t), s = a.shot;
    assert.ok(s.dur >= 6 && s.dur <= 10, `dur ${s.dur}`);
    assert.notEqual(s.type, prev, 'consecutive repeat'); prev = s.type; seen.add(s.type);
    assert.ok(a.t >= 0 && a.t < s.dur);
    t = s.t0 + s.dur + 0.001;
  }
  for (const ty of SHOT_TYPES) assert.ok(seen.has(ty), `never shot ${ty}`);
  assert.equal(d.at(0).shot.type, 'drone', 'opens on the golden-hour drone shot');
  const x = d.at(12.3), y = d.at(12.3); assert.equal(x.shot, y.shot); // random access is stable
});

test('video plan: 60 s, hard-cut segments, golden hour -> dusk, includes drone + tunnel', () => {
  const shots = buildVideoShots();
  assert.equal(videoDuration(shots), 60);
  const types = shots.map((s) => s.type);
  for (const must of ['drone', 'window', 'bridge', 'trackside', 'tunnel', 'fields']) assert.ok(types.includes(must), must);
  assert.equal(shots[0].type, 'drone'); assert.ok(shots[0].u0 < 0.1); assert.ok(shots.at(-1).u1 > 0.95);
  for (let i = 1; i < shots.length; i++) { assert.equal(shots[i].t0, shots[i - 1].t0 + shots[i - 1].dur); assert.ok(shots[i].u0 >= shots[i - 1].u1 - 1e-9, 'time of day never runs backwards'); }
  assert.equal(videoStateAt(shots, 0).shot, shots[0]); assert.equal(videoStateAt(shots, 59.99).shot, shots.at(-1));
  assert.equal(videoStateAt(shots, 8.0).shot, shots[1]); // the cut lands exactly on the boundary
});

test('cameras are finite, above ground, and never inside terrain (external shots)', () => {
  for (const sh of buildVideoShots()) {
    for (let t = 0; t <= sh.dur; t += sh.dur / 24) {
      const c = shotCamera(sh, t);
      for (const v of [...c.pos, ...c.look, c.fov]) assert.ok(Number.isFinite(v), `${sh.type} t=${t}`);
      if (!c.interior && sh.type !== 'tunnel') assert.ok(c.pos[1] > terrainH(c.pos[0], -c.pos[2]) + 0.5, `${sh.type} below ground at t=${t}`);
      assert.ok(c.fov > 15 && c.fov < 80);
    }
  }
});

test('shots are staged where the action is', () => {
  const b = makeShot('bridge', 1, 8, 2), bi = bridgeInfo(1);
  assert.ok(headSAt(b, 8) > bi.s0 && headSAt(b, 0) < bi.s0, 'train rolls onto the viaduct during the shot');
  const tn = makeShot('tunnel', 3, 8, 6), ti = tunnelInfo(3), camS = (t) => shotCamera(tn, t).anchorS;
  assert.ok(camS(0) < ti.s1 - 80 && camS(8) > ti.s1 + 20, 'camera starts inside the tunnel and ends in the open');
  const tr = makeShot('trackside', 2, 7, 5);
  assert.ok(headSAt(tr, 0) < tr.camS && headSAt(tr, 7) > tr.camS + 100, 'train thunders past the trackside camera');
  assert.ok(segmentType(nextFeature('town', 0).k) === 'town');
});

test('time of day: sun sinks monotonically, lights come on at dusk, clock and labels make sense', () => {
  let prev = 99; for (let u = 0; u <= 1; u += 0.02) { const e = sunElevationDeg(u); assert.ok(e < prev); prev = e; }
  assert.ok(skyState(0.02).lightsOn < 0.01 && skyState(0.95).lightsOn > 0.95);
  assert.ok(skyState(0).sunIntensity > 2 && skyState(1).sunIntensity < 0.01);
  assert.equal(formatClock(0), '17:42'); assert.equal(formatClock(1), '20:26');
  assert.deepEqual([0.1, 0.5, 0.9].map(periodLabel), ['Golden hour', 'Sunset', 'Dusk']);
  assert.ok(['Clear', 'Scattered clouds', 'Broken cloud', 'Overcast'].includes(weatherAt(0.3).label));
  const l = Math.hypot(...skyState(0.3).sunDir); assert.ok(Math.abs(l - 1) < 1e-9);
});

test('live day cycle fades through black and restarts', () => {
  assert.ok(liveTod(0).fade < 0.01 && liveTod(10).fade === 1 && liveTod(300).u > 0.49 && liveTod(300).u < 0.51);
  const end = 600 + 40; assert.ok(liveTod(end - 1.5).fade < 1 || liveTod(end - 0.2).fade < 0.3); assert.equal(liveTod(end + 3).u, 0);
});

test('eye adaptation: dark-adapted in the tunnel, a bright flash at the exit that decays', () => {
  const ti = tunnelInfo(3);
  assert.equal(eyeExposure(100), 1);
  assert.ok(eyeExposure(ti.c) > 2.3);
  const after = [0, 15, 60, 150].map((d) => eyeExposure(ti.s1 + d + 0.01));
  assert.ok(after[0] > after[1] && after[1] > after[2] && after[2] > after[3] && after[3] < 1.1);
});

test('adaptive resolution steps down fast and up slowly, within bounds', () => {
  assert.equal(nextScale(1, 25), 0.92); assert.equal(nextScale(0.65, 40), 0.62); assert.equal(nextScale(1, 9), 1); assert.equal(nextScale(0.8, 9), 0.84); assert.equal(nextScale(0.8, 16), 0.8);
  const f = new FrameTimer(3); [10, 20, 30].forEach((v) => f.push(v)); assert.equal(f.avg, 20); assert.ok(f.full);
});

test('HUD formatting', () => {
  assert.equal(formatDistance(2400), '2.4 km'); assert.equal(formatDistance(432), '430 m'); assert.equal(formatDistance(-4), '0 m'); assert.equal(kmh(22.5), 81);
});

test('audio mix model: finite, quieter far away, tighter inside the carriage', () => {
  const shots = buildVideoShots();
  for (const sh of shots) { const { mix } = mixAt(sh, sh.dur / 2, 0.5); for (const [k, v] of Object.entries(mix)) assert.ok(Number.isFinite(v), `${sh.type}.${k}`); }
  const win = shots.find((s) => s.type === 'window'), br = shots.find((s) => s.type === 'bridge'), tn = shots.find((s) => s.type === 'tunnel');
  assert.ok(mixAt(win, 3, 0.2).mix.lowpass < mixAt(br, 3, 0.3).mix.lowpass, 'muffled inside the coach');
  assert.ok(mixAt(tn, 1, 0.5).mix.reverb > mixAt(tn, 7.5, 0.5).mix.reverb, 'tunnel reverb fades once outside');
  assert.ok(attenuate({ s: 0, lat: 5 }, 0, 10) > attenuate({ s: 0, lat: 5 }, 400, 10) * 20);
  assert.equal(trainGap(1000, 900), 0); assert.ok(trainGap(1000, 1020) === 20 && trainGap(1000, 1000 - trainLength() - 5) === 5);
  assert.ok(TRAIN.cars === 6);
});

test('touch buttons cover every keyboard camera, in key order, with real shot types', () => {
  assert.deepEqual(CAMERAS.map((c) => c[2]), ['1', '2', '3', '4', '5', '6']);
  for (const [type] of CAMERAS) assert.doesNotThrow(() => shotCamera(makeShot(type, 2, 8, 3), 2), type);
  assert.ok(CAMERAS.every(([, label]) => label.length <= 8), 'labels fit a phone-width button');
});
