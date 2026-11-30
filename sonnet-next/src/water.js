// Water: rivers, lakes and the stream under the viaduct. A ribbon/disc mesh + a shader that reflects the
// analytic sky (so lakes really do mirror the sunset), with ripples, sun glitter and soft shores.
import * as THREE from 'three';
import { G, SKY_GLSL, skyUniforms } from './globals.js';
import { riverX, riverWidth, riverY, riverInfo, lakeInfo, bridgeInfo, trackX } from './track.js';

export function waterMaterial() {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide,
    uniforms: {
      ...THREE.UniformsLib.fog, ...skyUniforms(),
      uSunDirW: G.sunDirW, uSunFog: G.sunFog, uFogP: G.fogP, uWind: G.wind,
    },
    vertexShader: /* glsl */ `
      attribute vec2 aAbs; attribute float aEdge; attribute vec2 aFlow;
      varying vec2 vAbs; varying float vEdge; varying vec2 vFlow;
      #include <fog_pars_vertex>
      void main(){
        vAbs = aAbs; vEdge = aEdge; vFlow = aFlow;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      varying vec2 vAbs; varying float vEdge; varying vec2 vFlow;
      uniform vec2 uWind;
      #include <fog_pars_fragment>
      float rip(vec2 p){ return sh_noise(p) * 0.6 + sh_noise(p * 2.1 + 5.0) * 0.4; }
      void main(){
        vec3 rel = vFogRel; float dist = length(rel); vec3 v = rel / dist;
        vec2 p = vAbs; float t = uTime;
        vec2 fl = vFlow * t * 1.4;
        float e = 0.35;
        vec2 q1 = p * 0.55 - fl, q2 = p * 1.9 - fl * 1.4 + vec2(t * 0.13, 0.0);
        float c = rip(q1) + rip(q2) * 0.5;
        float gx = (rip(q1 + vec2(e,0.)) + rip(q2 + vec2(e,0.))*0.5 - c) / e;
        float gz = (rip(q1 + vec2(0.,e)) + rip(q2 + vec2(0.,e))*0.5 - c) / e;
        float amp = 0.20 / (1.0 + dist * 0.01);
        vec3 n = normalize(vec3(-gx * amp, 1.0, -gz * amp));
        vec3 r = reflect(v, n); r.y = abs(r.y) + 0.0015; r = normalize(r);
        vec3 sky = skyColor(r, true, true);
        float cosT = max(dot(n, -v), 0.0);
        float F = 0.03 + 0.97 * pow(1.0 - cosT, 5.0);
        vec3 deep = mix(vec3(0.015, 0.05, 0.055), uHorizon * 0.14, 0.4) + uZenith * 0.05;
        vec3 col = mix(deep, sky * vec3(0.72, 0.8, 0.9), clamp(F * 0.72 + 0.02, 0.0, 0.8));
        col += vec3(1.0, 0.95, 0.9) * smoothstep(0.55, 0.98, rip(q2 * 1.7)) * 0.04 * (1.0 - F);
        float a = 1.0 - smoothstep(0.62, 1.0, vEdge);
        col = mix(col, col + uHorizon * 0.12, smoothstep(0.55, 0.9, vEdge));      // soft light shore line
        gl_FragColor = vec4(col, a);
        #include <fog_fragment>
      }`,
  });
  return m;
}

function build(pos, edge, flow, idx) {
  const n = pos.length / 3, abs = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { abs[i * 2] = pos[i * 3]; abs[i * 2 + 1] = -pos[i * 3 + 2]; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAbs', new THREE.BufferAttribute(abs, 2));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
  g.setIndex(idx);
  return g;
}
function ribbon(points, cols = 7) {
  const pos = [], edge = [], flow = [], idx = [];
  points.forEach((p, i) => {
    for (let c = 0; c < cols; c++) {
      const t = (c / (cols - 1)) * 2 - 1;
      pos.push(p.x + p.nx * p.w * t, p.y, p.z + p.nz * p.w * t); edge.push(Math.abs(t)); flow.push(p.fx, p.fz);
    }
    if (i > 0) for (let c = 0; c < cols - 1; c++) { const a = (i - 1) * cols + c, b = a + 1, d = i * cols + c, e = d + 1; idx.push(a, d, b, b, d, e); }
  });
  return build(pos, edge, flow, idx);
}

/** River beside the line (wheat segments). Absolute coordinates (z = -s). */
export function riverGeometry(k) {
  const r = riverInfo(k), pts = [];
  for (let s = r.c - r.reach; s <= r.c + r.reach; s += 8) {
    const w = riverWidth(k, s) * 1.45; if (w < 0.8) continue;
    const x = riverX(k, s), dx = riverX(k, s + 1) - x, l = Math.hypot(dx, 1);
    // flow runs along +s (world -z); lateral normal is perpendicular to (dx, -1) in the xz plane
    pts.push({ x, y: riverY(k, s) + 0.02, z: -s, w, nx: 1 / l, nz: dx / l, fx: 0, fz: -1 });
  }
  return pts.length > 1 ? ribbon(pts, 7) : null;
}
/** Stream that runs along the valley floor under a viaduct. */
export function valleyStreamGeometry(k) {
  const b = bridgeInfo(k), tx = trackX(b.c), pts = [];
  for (let x = tx - 520; x <= tx + 520; x += 12) {
    const s = b.c + 34 * Math.sin(x / 95 + k), ds = (34 / 95) * Math.cos(x / 95 + k), l = Math.hypot(1, ds);
    const w = 30 * Math.min(1, (520 - Math.abs(x - tx)) / 120);
    pts.push({ x, y: b.valleyY - 0.35, z: -s, w, nx: ds / l, nz: 1 / l, fx: 1, fz: 0 });
  }
  return ribbon(pts.filter((p) => p.w > 1), 7);
}
/** Lake: elliptical disc slightly larger than the waterline. */
export function lakeGeometry(k) {
  const L = lakeInfo(k), rings = 10, seg = 56, pos = [], edge = [], flow = [], idx = [];
  pos.push(L.cx, L.y, -L.c); edge.push(0); flow.push(0.02, 0.01);
  for (let r = 1; r <= rings; r++) for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, f = (r / rings) * 1.12;
    pos.push(L.cx + Math.cos(a) * L.rx * f, L.y, -(L.c + Math.sin(a) * L.rs * f)); edge.push(Math.max(0, (f - 0.93) / 0.19)); flow.push(0.02, 0.01);
  }
  for (let i = 0; i < seg; i++) idx.push(0, 1 + i, 1 + ((i + 1) % seg));
  for (let r = 1; r < rings; r++) for (let i = 0; i < seg; i++) {
    const a = 1 + (r - 1) * seg + i, b = 1 + (r - 1) * seg + ((i + 1) % seg), c = a + seg, d = b + seg; idx.push(a, c, b, b, c, d);
  }
  return build(pos, edge, flow, idx);
}
