// Post chain: HDR scene -> sun shafts (through tree gaps) -> bloom -> ACES tone map -> grade (split-tone, vignette, grain).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const ShaftsShader = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uStrength: { value: 0 }, uTint: { value: new THREE.Color(1, 0.7, 0.4) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uStrength; uniform vec3 uTint; varying vec2 vUv;
    void main(){
      vec4 base = texture2D(tDiffuse, vUv);
      vec2 dir = uSun - vUv; float dist = length(dir);
      const int N = 32;
      vec2 stepv = dir / float(N) * 0.95;
      vec2 uv = vUv + stepv * fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453);   // jitter hides banding
      float w = 1.0; vec3 acc = vec3(0.0);
      for (int i = 0; i < N; i++) {
        vec3 c = texture2D(tDiffuse, uv).rgb;
        float l = max(max(c.r, c.g), c.b);
        acc += c * smoothstep(0.9, 3.5, l) * w;
        uv += stepv; w *= 0.955;
      }
      acc /= float(N);
      float fall = 1.0 - smoothstep(0.0, 1.2, dist);
      base.rgb += acc * uTint * uStrength * (0.35 + 0.65 * fall);
      gl_FragColor = base;
    }`,
};
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFade: { value: 1 }, uVig: { value: 0.3 }, uGrain: { value: 0.035 }, uRes: { value: new THREE.Vector2(1920, 1080) }, uSat: { value: 1.04 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uFade, uVig, uGrain, uSat; uniform vec2 uRes; varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c * vec2(uRes.x / uRes.y, 1.0), c * vec2(uRes.x / uRes.y, 1.0));
      // very light chromatic fringing toward the corners
      vec2 off = c * r2 * 0.006;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col *= mix(vec3(0.95, 1.0, 1.06), vec3(1.05, 1.0, 0.93), smoothstep(0.08, 0.7, l));     // teal shadows, amber highlights
      col *= 1.0 - uVig * pow(r2 * 2.0, 1.35);
      float g = hash(vUv * uRes + fract(uTime) * 91.7) - 0.5;
      col += g * uGrain * (0.5 + 1.0 * (1.0 - l));
      col += (hash(vUv * uRes * 1.37 + 7.0) - 0.5) / 255.0;                                      // dither to kill banding in the sky
      gl_FragColor = vec4(col * uFade, 1.0);
    }`,
};

export function createPost(renderer, scene, camera, w, h, samples = 4) {
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const shafts = new ShaderPass(ShaftsShader); composer.addPass(shafts);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.65, 1.0); composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader); composer.addPass(grade);
  const sunNdc = new THREE.Vector3();
  return {
    composer, shafts, bloom, grade,
    setSize(w2, h2, pr) { composer.setPixelRatio(pr); composer.setSize(w2, h2); grade.uniforms.uRes.value.set(w2 * pr, h2 * pr); },
    update(sunDirW, camera, sunColor, strength, time, fade) {
      sunNdc.copy(camera.position).addScaledVector(sunDirW, 2000).project(camera);
      const behind = sunNdc.z > 1;
      shafts.uniforms.uSun.value.set(sunNdc.x * 0.5 + 0.5, sunNdc.y * 0.5 + 0.5);
      const off = Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y));
      shafts.uniforms.uStrength.value = behind ? 0 : strength * (1 - Math.min(1, Math.max(0, (off - 0.9) / 1.2)));
      shafts.uniforms.uTint.value.copy(sunColor);
      grade.uniforms.uTime.value = time; grade.uniforms.uFade.value = fade;
    },
  };
}
