// Shared uniforms + a custom fog that (a) glows toward the sun and (b) pools in valleys.
// Patched into three's fog chunks once, so every built-in material gets it for free.
import * as THREE from 'three';

export const G = {
  time: { value: 0 },
  sunDirW: { value: new THREE.Vector3(0, 0.1, -1) },
  sunFog: { value: new THREE.Color(1, 0.6, 0.3) },
  fogP: { value: new THREE.Vector4(10, 0.03, 1.0, 0) },     // x: haze base height, y: height falloff, z: valley boost
  sunColor: { value: new THREE.Color(1, 0.6, 0.3) },
  horizon: { value: new THREE.Color(1, 0.7, 0.4) },
  zenith: { value: new THREE.Color(0.2, 0.4, 0.7) },
  lightsOn: { value: 0 },
  cloud: { value: 0.4 },
  stars: { value: 0 },
  wind: { value: new THREE.Vector2(1, 0.3) },
};

THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogRel;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogRel = transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif`;
export const FOG_FN = /* glsl */ `
  uniform vec3 uSunDirW; uniform vec3 uSunFog; uniform vec4 uFogP;
  vec3 goldenFog(vec3 col, vec3 rel, vec3 fc, float density) {
    float dist = length(rel);
    vec3 vd = rel / max(dist, 1e-4);
    float yMid = cameraPosition.y + rel.y * 0.5;
    float h = exp(-max(yMid - uFogP.x, 0.0) * uFogP.y);
    float dens = density * (0.4 + 1.25 * h * uFogP.z);
    float f = 1.0 - exp(-dens * dist);
    float sunAmt = pow(max(dot(vd, uSunDirW), 0.0), 4.0);
    vec3 c = mix(fc, uSunFog, clamp(sunAmt * 0.9, 0.0, 1.0));
    return mix(col, c, clamp(f, 0.0, 1.0));
  }`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogDensity;
  varying vec3 vFogRel;
  ${FOG_FN}
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  gl_FragColor.rgb = goldenFog(gl_FragColor.rgb, vFogRel, fogColor, fogDensity);
#endif`;

/**
 * Make a built-in material use the shared fog uniforms (+ optional extra vertex/fragment edits).
 * `key` must be unique per distinct hook so three caches programs correctly.
 */
export function patch(material, key = 'fog', hook = null) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDirW = G.sunDirW; shader.uniforms.uSunFog = G.sunFog; shader.uniforms.uFogP = G.fogP;
    shader.uniforms.uTime = G.time; shader.uniforms.uWind = G.wind; shader.uniforms.uLights = G.lightsOn;
    if (hook) hook(shader);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** GLSL: analytic sky radiance for a world direction, shared by the sky dome, water and clouds. */
export const SKY_GLSL = /* glsl */ `
  uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uHorizon; uniform vec3 uZenith;
  uniform float uCloud; uniform float uStars; uniform float uTime;
  float sh_hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
  float sh_noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(sh_hash(i),sh_hash(i+vec2(1,0)),f.x), mix(sh_hash(i+vec2(0,1)),sh_hash(i+vec2(1,1)),f.x), f.y); }
  float sh_fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*sh_noise(p); p=p*2.03+vec2(7.1,3.7); a*=.5; } return s; }
  vec3 skyColor(vec3 d, bool withClouds, bool withSun){
    float h = max(d.y, 0.0);
    float sd = max(dot(d, uSunDir), 0.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.42));
    // low band of warm haze hugging the horizon, stronger toward the sun
    col = mix(col, uHorizon * 1.15, exp(-h * 9.0) * 0.5);
    col += uSunColor * (pow(sd, 6.0) * 0.45 + pow(sd, 40.0) * 0.7 + pow(sd, 400.0) * 1.2);
    if (withClouds && d.y > 0.0) {
      vec2 p = d.xz / (d.y + 0.16) * 0.55 + vec2(uTime * 0.004, uTime * 0.0015);
      float n = sh_fbm(p * 1.4);
      float cov = smoothstep(1.0 - uCloud * 0.92, 1.0 - uCloud * 0.92 + 0.34, n);
      cov *= smoothstep(0.0, 0.14, d.y);
      float dens = sh_fbm(p * 3.1 + 11.0);
      float lit = clamp(0.35 + 0.65 * (sh_fbm(p * 1.4 + uSunDir.xz * 0.55) < n ? 1.0 : 0.25) , 0.0, 1.0);
      vec3 under = mix(uHorizon * 0.55, uZenith * 1.2, 0.4) * (0.5 + 0.5 * (1.0 - dens));
      vec3 cc = mix(under, uSunColor * 1.5 + uHorizon * 0.3, lit * pow(sd, 0.6) * 0.8 + 0.12);
      cc += uSunColor * pow(sd, 10.0) * 0.5 * (1.0 - dens);
      col = mix(col, cc, cov * 0.88);
    }
    if (withSun) col += uSunColor * smoothstep(0.99989, 0.99996, sd) * 90.0;
    if (uStars > 0.01 && d.y > 0.02) {
      vec3 p3 = d * 160.0, g3 = floor(p3), lf = fract(p3) - 0.5;
      vec2 g = g3.xy + g3.z * 7.31;
      float st = step(0.9978, sh_hash(g)) * (0.4 + 0.6 * sh_hash(g + 3.1)) * exp(-dot(lf, lf) * 38.0);
      col += vec3(0.8, 0.85, 1.0) * st * uStars * smoothstep(0.02, 0.3, d.y) * 0.9;
    }
    return col;
  }`;

export function skyUniforms() {
  return {
    uSunDir: G.sunDirW, uSunColor: G.sunColor, uHorizon: G.horizon, uZenith: G.zenith,
    uCloud: G.cloud, uStars: G.stars, uTime: G.time,
  };
}
