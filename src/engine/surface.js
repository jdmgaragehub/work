'use strict';
/**
 * Surface weather patch (B2). Every MeshStandardMaterial / MeshPhysicalMaterial in the scene (and any
 * created later — re-scanned every 2 s, plus `patch(material)` for zone code) gets, via a CHAINED
 * onBeforeCompile (existing patches such as skin SSS or crowd shaders still run first):
 *  - Wetness from engine.globals.uWet: porous albedo darkening, lower roughness, more on up-facing
 *    surfaces; procedural puddles (world-space mask) with flattened normals, near-mirror roughness and
 *    animated rain ripple rings (uRain).
 *  - Cloud shadows: the direct light is attenuated by the SAME 2D cloud coverage field the sky draws,
 *    sampled where the sun ray through the fragment meets the cloud deck (drifts with the wind).
 *  - Aerial perspective fog: linear-in-distance extinction toward the atmosphere's horizon colour with a
 *    sun-directional inscatter lobe, plus exponential height mist over low ground (misty mornings, dawn).
 * One extra program variant per material (customProgramCacheKey keeps the previous key + '|zwx').
 */
const { CLOUD_GLSL } = require('./clouds.js');

const PARS_V = `
varying vec3 vZW;
`;
const POST_V = `
vZW = cameraPosition + (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;
`;
const PARS_F = `
varying vec3 vZW;
uniform float uWet; uniform float uRainAmt; uniform float uZTime;
uniform float uCloudShadow; uniform vec2 uSunSlope; uniform float uCloudCover; uniform float uCloudType; uniform vec2 uCloudOff;
uniform vec3 uFogSunDir; uniform vec3 uFogSun; uniform float uMist; uniform vec3 uMistCol;
${CLOUD_GLSL}
float zPuddle(vec2 p){ float n = zfbm3(p * 0.22) * 0.65 + zn2(p * 1.3) * 0.35; return smoothstep(0.74 - uWet * 0.2, 0.8 - uWet * 0.2, n); }
vec2 zRipple(vec2 p, float t){
  vec2 g = floor(p * 2.2), f = fract(p * 2.2) - 0.5; vec2 acc = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    float h = zh12(g + float(k) * 7.31); float ph = fract(t * (0.9 + h * 0.6) + h * 9.0);
    vec2 c = (vec2(zh12(g + 3.3 + float(k)), zh12(g + 5.1 + float(k))) - 0.5) * 0.6;
    vec2 dv = f - c; float r = length(dv); float rr = ph * 0.45;
    float w = sin((r - rr) * 60.0) * smoothstep(0.06, 0.0, abs(r - rr)) * (1.0 - ph);
    acc += dv / max(r, 1e-3) * w;
  }
  return acc;
}
`;
const WET_COLOR = `
vec3 zFN = normalize(cross(dFdx(vZW), dFdy(vZW)));
float zUp = clamp(zFN.y, 0.0, 1.0);
float zWetK = uWet * (0.35 + 0.65 * smoothstep(0.35, 0.9, zUp));
float zPud = uWet > 0.02 ? zPuddle(vZW.xz) * smoothstep(0.85, 0.97, zUp) * smoothstep(0.25, 0.6, uWet) : 0.0;
diffuseColor.rgb *= mix(1.0, 0.58, zWetK) * mix(1.0, 0.7, zPud);
`;
const WET_ROUGH = `
roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.22), zWetK * 0.85);
roughnessFactor = mix(roughnessFactor, 0.035, zPud);
`;
const WET_NORMAL = `
if (zPud > 0.0) {
  vec3 zUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  normal = normalize(mix(normal, zUpV, zPud * 0.9));
  if (uRainAmt > 0.01) { vec2 rp = zRipple(vZW.xz, uZTime) * uRainAmt * 0.35 * zPud; normal = normalize(normal + (viewMatrix * vec4(rp.x, 0.0, rp.y, 0.0)).xyz); }
}
`;
const SHADOW_F = `
if (uCloudShadow > 0.001) {
  vec2 zcp = vZW.xz * 0.001 + uSunSlope * 1.6;
  float zcs = 1.0 - cloudCoverage(zcp, 0.0) * uCloudShadow;
  reflectedLight.directDiffuse *= zcs; reflectedLight.directSpecular *= zcs;
}
`;
const FOG_F = `
#if defined(USE_FOG) && defined(FOG_EXP2)
{
  vec3 zV = vZW - cameraPosition; float zD = length(zV); vec3 zDir = zV / max(zD, 1e-4);
  float zAer = 1.0 - exp(-fogDensity * zD);
  float zk = 0.32; float zy0 = cameraPosition.y; float zdy = clamp(zV.y * zk, -20.0, 20.0);
  float zF = abs(zdy) > 1e-3 ? (1.0 - exp(-zdy)) / zdy : 1.0;
  float zMist = 1.0 - exp(-uMist * zD * exp(-zk * max(zy0, -5.0)) * zF);
  float zAmt = clamp(1.0 - (1.0 - zAer) * (1.0 - zMist), 0.0, 1.0);
  vec3 zFc = fogColor + uFogSun * pow(max(dot(zDir, uFogSunDir), 0.0), 6.0);
  zFc = mix(zFc, uMistCol, clamp(zMist / max(zAmt, 1e-4), 0.0, 1.0) * 0.6);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, zFc, zAmt);
}
#else
#include <fog_fragment>
#endif
`;

class SurfacePatch {
  constructor(engine, sky) {
    this.engine = engine; this.sky = sky;
    const g = engine.globals;
    this.uniforms = {
      uWet: g.uWet, uRainAmt: { value: 0 }, uZTime: { value: 0 },
      uCloudShadow: sky.shared.uCloudShadow, uSunSlope: sky.shared.uSunSlope, uCloudCover: sky.shared.uCloudCover, uCloudType: sky.shared.uCloudType, uCloudOff: sky.shared.uCloudOff,
      uFogSunDir: sky.shared.uFogSunDir, uFogSun: sky.shared.uFogSun, uMist: sky.shared.uMist, uMistCol: sky.shared.uMistCol,
    };
    this.patched = new WeakSet(); this.count = 0; this._timer = 0;
  }

  /** Patch one material (idempotent). Returns true if patched now. */
  patch(m) {
    if (!m || this.patched.has(m) || !m.isMeshStandardMaterial || (m.userData && m.userData.noWeather)) return false;
    this.patched.add(m);
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    const U = this.uniforms;
    m.onBeforeCompile = function (shader, renderer) {
      if (prev && prev !== SurfacePatch._noop) prev.call(this, shader, renderer);
      Object.assign(shader.uniforms, U);
      let v = shader.vertexShader, f = shader.fragmentShader;
      if (v.indexOf('#include <project_vertex>') < 0 || f.indexOf('#include <fog_fragment>') < 0) return;
      v = v.replace('#include <common>', '#include <common>\n' + PARS_V).replace('#include <project_vertex>', '#include <project_vertex>\n' + POST_V);
      f = f.replace('#include <common>', '#include <common>\n' + PARS_F)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + WET_COLOR)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + WET_ROUGH)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + WET_NORMAL)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SHADOW_F)
        .replace('#include <fog_fragment>', FOG_F);
      shader.vertexShader = v; shader.fragmentShader = f;
    };
    m.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : '') + '|zwx'; };
    m.needsUpdate = true;
    this.count++;
    return true;
  }

  scan(root) {
    let n = 0;
    (root || this.engine.scene).traverse((o) => {
      if (!o.material) return;
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of arr) if (this.patch(m)) n++;
    });
    return n;
  }

  update(dt, t, rain) {
    this.uniforms.uZTime.value = t; this.uniforms.uRainAmt.value = rain || 0;
    this._timer -= dt;
    if (this._timer <= 0) { this._timer = 2; this.scan(); }
  }
}
SurfacePatch._noop = function () {};

module.exports = { SurfacePatch };
