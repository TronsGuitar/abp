// Locomotive smoke as instanced billboards. Particle positions are an analytic function of (time, headS, speed),
// not an integrated simulation, so any frame can be rendered in isolation (needed for frame-exact video).
import * as THREE from 'three';
import { G, FOG_FN } from './globals.js';
import { trackX, trackY } from './track.js';
import { RAIL_TOP } from './structures.js';

const N = 120, LIFE = 6.5;
export function createSmoke() {
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry(); geo.index = base.index;
  geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv);
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const iData = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage); // size, age, seed
  geo.setAttribute('iPos', iPos); geo.setAttribute('iData', iData); geo.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: { ...THREE.UniformsLib.fog, uLit: { value: new THREE.Color(1, 0.8, 0.6) }, uShade: { value: new THREE.Color(0.3, 0.3, 0.4) }, uSunDirW: G.sunDirW, uSunFog: G.sunFog, uFogP: G.fogP, uSunC: G.sunColor, uAmt: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 iPos; attribute vec3 iData; varying vec2 vUv; varying vec3 vD;
      #include <fog_pars_vertex>
      void main(){
        vUv = uv; vD = iData;
        float rot = iData.z * 6.28 + iData.y * (iData.z - 0.5) * 2.0;
        vec2 p = position.xy; p = vec2(cos(rot) * p.x - sin(rot) * p.y, sin(rot) * p.x + cos(rot) * p.y);
        vec4 mvPosition = modelViewMatrix * vec4(iPos, 1.0);
        mvPosition.xy += p * iData.x;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vD; uniform vec3 uLit; uniform vec3 uShade; uniform vec3 uSunC; uniform float uAmt;
      #include <fog_pars_fragment>
      float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 c = vUv - 0.5; float r = length(c) * 2.0;
        float puff = n(c * 3.2 + vD.z * 40.0) * 0.6 + n(c * 7.0 + vD.z * 13.0) * 0.4;
        float a = smoothstep(1.0, 0.25, r + (puff - 0.5) * 0.7) * pow(1.0 - vD.y, 1.4) * 0.62 * uAmt;
        a *= smoothstep(4.0, 22.0, length(vFogRel));   // never smother the lens
        if (a < 0.004) discard;
        // lit on the sun-facing side, shaded on the other, translucent warm core
        float side = clamp(0.5 + dot(normalize(vec2(c.x, c.y + 0.0001)), vec2(0.35, 0.65)) * 0.6, 0.0, 1.0);
        vec3 col = mix(uShade, uLit, mix(side, 1.0, 0.35 + 0.3 * puff));
        gl_FragColor = vec4(col, a);
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 5;
  const wind = new THREE.Vector2();
  function update(time, headS, speed, O, lit, shade, amount = 1) {
    const pa = iPos.array, da = iData.array;
    for (let j = 0; j < N; j++) {
      const ph = j / N, age01 = ((time / LIFE + ph) % 1 + 1) % 1, ageS = age01 * LIFE;
      const sB = headS - speed * ageS - 0.9;                       // where the chimney was when this puff was born
      const seed = ((j * 0.6180339) % 1);
      const lat = (seed - 0.5) * (0.4 + age01 * 3.2) + G.wind.value.x * ageS * 1.6 * 0.5;
      const rise = 5.5 * (1 - Math.exp(-ageS * 0.9)) + ageS * 0.3, back = ageS * G.wind.value.y * 0.8;
      pa[j * 3] = trackX(sB) + lat; pa[j * 3 + 1] = trackY(sB) + RAIL_TOP + 4.15 + rise; pa[j * 3 + 2] = -sB + O - back;
      da[j * 3] = 0.55 + age01 * 5.4 + seed * 0.8; da[j * 3 + 1] = age01; da[j * 3 + 2] = seed;
    }
    iPos.needsUpdate = true; iData.needsUpdate = true;
    mat.uniforms.uLit.value.copy(lit); mat.uniforms.uShade.value.copy(shade); mat.uniforms.uAmt.value = amount;
  }
  return { mesh, update };
}
