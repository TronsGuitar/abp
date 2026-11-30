import * as THREE from 'three';
import { G, SKY_GLSL, skyUniforms } from './globals.js';

/** Sky dome that follows the camera. Writes no depth, so it never fights anything. */
export function createSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms: skyUniforms(),
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.99999; }`,
    fragmentShader: /* glsl */ `${SKY_GLSL}
      varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); gl_FragColor = vec4(skyColor(d, true, true), 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.scale.setScalar(5000); mesh.frustumCulled = false; mesh.renderOrder = -10;
  return mesh;
}

/** A sky-only copy (no depth tricks) for building the reflection environment. */
export function createEnvSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyUniforms(),
    vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: /* glsl */ `${SKY_GLSL}
      varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); vec3 c = skyColor(d, true, false);   // no sun disc: the directional light is the sun
        // below the horizon: warm ground bounce
        if (d.y < 0.0) c = mix(uHorizon * 0.55 + uSunColor * 0.08, vec3(0.06,0.05,0.04), smoothstep(0.0, -0.6, d.y));
        gl_FragColor = vec4(min(c, vec3(4.0)), 1.0); }`,
  });
  const scene = new THREE.Scene();
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat); m.scale.setScalar(100); scene.add(m);
  return scene;
}
