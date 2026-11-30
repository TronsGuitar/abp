import test from 'node:test';
import assert from 'node:assert/strict';
import { hash3, vnoise, fbm, mulberry32, smoothstep, clamp } from '../src/rng.js';
import {
  segmentType, featureCenter, trackX, trackY, terrainH, tunnelInfo, bridgeInfo, lakeInfo, townInfo, stationName, TYPES, SEG_LEN, segmentIndex, riverWidth, riverX, riverY,
} from '../src/track.js';
import { waterLevelAt, forestDensity, fieldAt, CROPS } from '../src/land.js';

test('hash/noise are deterministic and in range', () => {
  assert.equal(hash3(12, -7, 3), hash3(12, -7, 3));
  assert.notEqual(hash3(12, -7, 3), hash3(13, -7, 3));
  for (let i = 0; i < 500; i++) { const v = vnoise(i * 0.37, i * 1.91, 5), f = fbm(i * 0.11, -i * 0.23, 4, 2); assert.ok(v >= 0 && v <= 1); assert.ok(f >= 0 && f <= 1); }
  const a = mulberry32(42), b = mulberry32(42); for (let i = 0; i < 20; i++) assert.equal(a(), b());
  assert.equal(smoothstep(0, 1, -1), 0); assert.equal(smoothstep(0, 1, 2), 1); assert.equal(smoothstep(1, 0, -1), 1); assert.equal(smoothstep(1, 0, 2), 0); // reversed edges ramp down
  assert.equal(clamp(5, 0, 3), 3);
});

test('segments: fixed intro order, never the same type twice in a row, all types appear', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(segmentType), ['wheat', 'bridge', 'forest', 'tunnel', 'town', 'lake']);
  const seen = new Set();
  for (let k = 0; k < 600; k++) { seen.add(segmentType(k)); if (k > 0) assert.notEqual(segmentType(k), segmentType(k - 1), `repeat at ${k}`); }
  for (const t of TYPES) assert.ok(seen.has(t), `missing ${t}`);
  assert.doesNotThrow(() => segmentType(-3)); // negative indices must not recurse forever
});

test('the world is endless and repeatable: same query, same answer, far from the origin too', () => {
  for (const s of [0, 1234.5, 99999, 1_500_000]) { assert.equal(terrainH(10, s), terrainH(10, s)); assert.ok(Number.isFinite(terrainH(trackX(s) + 40, s))); }
  assert.notEqual(terrainH(0, 1000), terrainH(0, 90_000_000)); // not periodic in any way a viewer would spot
});

test('track bed sits on the ground everywhere except tunnels and bridges', () => {
  let worst = 0, where = '';
  for (let s = 0; s < 30000; s += 7) {
    const k = segmentIndex(s), c = featureCenter(k), t = segmentType(k);
    if (t === 'tunnel' && Math.abs(s - c) < tunnelInfo(k).half + 40) continue;
    if (t === 'bridge' && Math.abs(s - c) < 200) continue;
    const d = Math.abs(terrainH(trackX(s), s) - trackY(s)); if (d > worst) { worst = d; where = `${s} (${t})`; }
  }
  assert.ok(worst < 2.5, `bed/ground mismatch ${worst} at s=${where}`);
});

test('viaduct spans a deep valley; tunnel is under a hill with open ends', () => {
  const b = bridgeInfo(1);
  assert.ok(terrainH(trackX(b.c), b.c) < b.deckY - 30, 'valley under the deck');
  assert.ok(Math.abs(terrainH(trackX(b.s0 - 60), b.s0 - 60) - trackY(b.s0 - 60)) < 2, 'ground meets the abutment');
  const t = tunnelInfo(3);
  assert.ok(terrainH(trackX(t.c), t.c) > t.y + 40, 'hill above the tunnel');
  assert.ok(terrainH(trackX(t.s1 + 60), t.s1 + 60) - trackY(t.s1 + 60) < 1, 'open cutting beyond the portal');
  assert.ok(t.s1 > t.s0 + 200 && t.s1 - t.s0 < 900, 'plausible tunnel length');
});

test('water: lake and valley stream stand below the surrounding terrain edge', () => {
  const L = lakeInfo(5);
  assert.equal(waterLevelAt(L.cx, L.c, 1), L.y);
  assert.ok(terrainH(L.cx, L.c) < L.y, 'lake bed below the surface');
  assert.ok(terrainH(L.cx + L.rx * 1.3, L.c) > L.y - 0.2, 'shore rises above waterline');
  const b = bridgeInfo(1); const x = trackX(b.c) + 10; const sr = b.c + 34 * Math.sin(x / 95 + 1);
  assert.ok(waterLevelAt(x, sr) !== null);
  assert.ok(riverWidth(0, featureCenter(0)) > 8 && riverWidth(0, featureCenter(0) + 5000) === 0);
  assert.ok(Number.isFinite(riverX(0, 700)) && Number.isFinite(riverY(0, 700)));
});

test('land cover stays in range', () => {
  for (let i = 0; i < 400; i++) { const d = forestDensity(i * 13.3, i * 29.1); assert.ok(d >= 0 && d <= 1); const f = fieldAt(i * 7, i * 11); assert.ok(f.crop >= 0 && f.crop < CROPS.length && f.edge >= 0); }
  assert.ok(forestDensity(trackX(3862) + 3, 3862) < 0.01, 'trees keep clear of the line');
});

test('stations get stable, distinct-looking names', () => {
  assert.equal(stationName(4), stationName(4)); assert.match(stationName(4), /^[A-Z][a-z]+$/); assert.equal(townInfo(4).name, stationName(4));
});
