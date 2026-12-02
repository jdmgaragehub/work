'use strict';
/**
 * Sky, atmosphere and lighting rig (B2, V2 — replaces the V1 analytic gradient).
 *
 *  - Physically based sky: Rayleigh + Mie single scattering + ozone + approximate multiple scattering
 *    from CPU sky-view LUTs (src/engine/atmosphere.js) for the sun and the moon, recomputed only when
 *    the light moves. Belt of Venus / Earth shadow, red horizons and indigo twilight come out of the
 *    physics. Dithered, no horizon seam. Low tier: smaller LUT and fewer integration steps.
 *  - HDR sun disc with limb darkening + corona (feeds bloom / god-rays / lens flare through the engine's
 *    existing sunDir/sunVis path), moon with procedural maria/craters, correct phase + terminator from
 *    src/sim/lunar.js and earthshine, soft halo (+ 22° ice halo under cirrus).
 *  - Stars: Pogson magnitude distribution, colour by temperature, scintillation stronger near the
 *    horizon, steady planets, procedural Milky Way with dust lanes in galactic orientation, correct
 *    sidereal rotation for 25.4° N (src/sim/solar.js), occasional shooting stars.
 *  - Clouds: layered 2D clouds with fake lighting (Low/Medium) or the raymarched CloudVolume pass
 *    (High/Ultra, src/engine/clouds.js); cirrus layer; storm darkening; in-cloud lightning glow; rainbow.
 *  - Lights: HemisphereLight + one shadow-casting DirectionalLight (sun by day, moon by night) whose
 *    frustum follows the camera and is texel-snapped. Colours/intensities come from the atmosphere.
 *  - Fog: colour from the atmosphere's horizon (aerial perspective); patched materials (surface.js) add
 *    a sun-directional inscatter term and exponential height mist.
 *
 * API (unchanged for V1 callers): sky.setTimeOfDay('day'|'dusk'|'night', instant) · sky.update(dt, t, camera)
 *   sky.sunDir / moonDir / lightDir · sky.state {night, golden, dayFactor, sunAbove} · sky.mood · applyQuality()
 * V2: sky.setParams(p) (weather service, every frame) · sky.params · sky.info (derived colours) · sky.flash(I, dir)
 * The sky never writes depth, so depth == 1 marks open sky for god-rays and the info pass.
 */
const THREE = require('three');
const solar = require('../sim/solar.js');
const lunar = require('../sim/lunar.js');
const wm = require('../sim/weathermodel.js');
const { Atmosphere, kelvinToRGB } = require('./atmosphere.js');
const { CloudVolume, CLOUD_GLSL } = require('./clouds.js');

/** Compass bearing that the world's −z axis points to. The campus grid is rotated (fictional site plan). */
const NORTH_OFFSET = 325;
const YEAR = wm.DEFAULT_YEAR;
const SKY_SCALE = 13;      // E_sun = 1 radiance → scene units
const SUN_I = 3.1;         // directional sun intensity at the top of the sky
const MOON_I = 0.42;

// Legacy moods kept for V1 references (MOODS export).
const MOODS = { day: wm.MOOD_TO_PRESET.day, dusk: wm.MOOD_TO_PRESET.dusk, night: wm.MOOD_TO_PRESET.night };

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;

const SKY_FRAG = `precision highp float;
varying vec3 vDir;
uniform sampler2D tLUT; uniform sampler2D tMoonLUT; uniform sampler2D tCloudVol;
uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform float uSkyScale; uniform float uMoonSky;
uniform vec3 uSunDisc; uniform vec3 uMoonCol; uniform float uEarthshine; uniform vec3 uAirglow; uniform float uCityGlow;
uniform mat3 uEqToWorld; uniform float uStars; uniform float uStarDensity; uniform float uPixAng; uniform float uTwinkle; uniform float uMilky;
uniform float uCloudCover; uniform float uCloudType; uniform float uCloudDark; uniform vec2 uCloudOff; uniform float uCirrus; uniform vec2 uCirrusOff; uniform float uAnvil;
uniform vec3 uCloudSun; uniform vec3 uCirrusSun; uniform vec3 uCloudAmb; uniform vec3 uHaze;
uniform float uVol; uniform vec2 uRes;
uniform float uFlash; uniform vec3 uFlashDir; uniform float uRainbow; uniform float uHalo;
uniform vec3 uMeteorA; uniform vec3 uMeteorB; uniform float uMeteorT; uniform float uTime; uniform float uIBL; uniform float uSkyFog;
${CLOUD_GLSL}
const float PI = 3.14159265;
vec3 lut(sampler2D t, vec3 d, vec3 l){
  vec2 lh = l.xz; float ll = length(lh); lh = ll > 1e-5 ? lh / ll : vec2(1.0, 0.0);
  vec2 dh = d.xz; float dl = length(dh); dh = dl > 1e-5 ? dh / dl : lh;
  float az = acos(clamp(dot(dh, lh), -1.0, 1.0)) / PI;
  float el = asin(clamp(d.y, -1.0, 1.0)) / (PI * 0.5);
  float v = 0.5 + 0.5 * sign(el) * sqrt(abs(el));
  return texture2D(t, vec2(az, v)).rgb;
}
float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 starCol(float r){ // temperature ramp M → K → G → F → A/B
  vec3 c = mix(vec3(1.0, 0.62, 0.38), vec3(1.0, 0.85, 0.66), smoothstep(0.0, 0.3, r));
  c = mix(c, vec3(1.0, 0.97, 0.92), smoothstep(0.3, 0.6, r));
  return mix(c, vec3(0.72, 0.82, 1.0), smoothstep(0.7, 1.0, r)); }
vec3 starLayer(vec3 e, float grid, float dens, float mMin, float mMax, float horizonFade, float y){
  vec3 cell = floor(e * grid);
  float r = hash13(cell);
  if (r > dens) return vec3(0.0);
  vec3 j = vec3(hash13(cell + 1.7), hash13(cell + 5.3), hash13(cell + 9.1)) - 0.5;
  vec3 cp = normalize((cell + 0.5 + j * 0.7) / grid);
  float ang = length(e - cp);
  float sig = uPixAng * 0.62;
  // Pogson: N(<m) ∝ 10^(0.6 m) → m = mMax + log10(u) / 0.6 (many faint, few bright)
  float u = max(1e-4, hash13(cell + 3.3));
  float m = clamp(mMax + log(u) / log(10.0) / 0.6, mMin, mMax);
  float flux = pow(10.0, -0.4 * (m - 1.0));
  float tw = 1.0 + uTwinkle * (0.25 + 0.75 * pow(1.0 - y, 3.0)) * 0.55 * sin(uTime * (7.0 + 13.0 * hash13(cell + 7.7)) + r * 60.0);
  float prof = exp(-ang * ang / (2.0 * sig * sig));
  return starCol(hash13(cell + 11.0)) * flux * prof * tw * horizonFade;
}
const mat3 EQ2GAL = mat3(-0.0548755604, 0.4941094279, -0.8676661490, -0.8734370902, -0.4448296300, -0.1980763734, -0.4838350155, 0.7469822445, 0.4559837762);
void main(){
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = lut(tLUT, d, uSunDir) * uSkyScale + lut(tMoonLUT, d, uMoonDir) * uMoonSky;
  col += uAirglow * (0.55 + 0.45 * smoothstep(0.5, 0.05, abs(y - 0.12)));
  col += vec3(1.0, 0.5, 0.22) * uCityGlow * 0.05 * pow(1.0 - abs(y), 14.0);
  float sunUp = smoothstep(-0.05, 0.02, uSunDir.y);
  // ---- night sky (stars, planets, Milky Way, meteors) — sidereal frame
  vec3 night = vec3(0.0);
  if (uStars > 0.001 && y > -0.03) {
    vec3 e = d * uEqToWorld; // world → equatorial (transpose)
    float hf = smoothstep(-0.02, 0.25, y);
    vec3 g = EQ2GAL * e; float b = asin(clamp(g.z, -1.0, 1.0)); float l = atan(g.y, g.x);
    float band = exp(-b * b / 0.022) * (0.45 + 0.55 * exp(-l * l / 0.9));
    float bulge = exp(-(b * b + l * l * 0.25) / 0.05);
    float lanes = smoothstep(0.35, 0.75, zfbm(vec2(l * 9.0, b * 26.0) + 3.1)) * exp(-b * b / 0.004);
    float clump = 0.55 + 0.45 * zfbm(vec2(l * 14.0, b * 30.0));
    night += vec3(0.82, 0.86, 1.0) * (band * clump + bulge * 0.8) * (1.0 - lanes * 0.75) * 0.05 * uMilky * hf;
    night += starLayer(e, 70.0, 0.006 * uStarDensity, -1.0, 4.2, hf, y) * 0.9;
    night += starLayer(e, 190.0, 0.0075 * uStarDensity * (1.0 + band * 4.0), 3.5, 6.5, hf, y) * 0.8;
    // steady planets near the ecliptic
    vec3 p1 = normalize(vec3(0.47, 0.82, 0.33)), p2 = normalize(vec3(-0.71, 0.62, 0.31));
    float pa = length(e - p1), pb = length(e - p2), ps = uPixAng * 0.9;
    night += vec3(1.0, 0.95, 0.85) * 6.0 * exp(-pa * pa / (2.0 * ps * ps)) * hf + vec3(1.0, 0.6, 0.4) * 2.5 * exp(-pb * pb / (2.0 * ps * ps)) * hf;
    if (uMeteorT >= 0.0) {
      vec3 hd = normalize(mix(uMeteorA, uMeteorB, uMeteorT)); vec3 tl = normalize(mix(uMeteorA, uMeteorB, max(0.0, uMeteorT - 0.35)));
      vec3 ab = hd - tl; float tt = clamp(dot(d - tl, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
      float md = length(d - (tl + ab * tt));
      night += vec3(0.85, 0.95, 1.0) * 5.0 * tt * tt * exp(-md * md / (2.0 * uPixAng * uPixAng)) * sin(uMeteorT * PI);
    }
    night *= uStars;
  }
  // ---- sun disc + corona
  float mu = dot(d, uSunDir);
  float sunR = 0.0062; // ~0.36° (slightly enlarged for readability)
  float sd = acos(clamp(mu, -1.0, 1.0));
  float disc = smoothstep(sunR, sunR * 0.85, sd);
  float limb = 0.55 + 0.45 * sqrt(max(0.0, 1.0 - (sd / sunR) * (sd / sunR)));
  vec3 sun = uSunDisc * disc * limb + uSunDisc * (0.0015 * exp(-sd * 90.0) + 0.0004 * exp(-sd * 18.0));
  // ---- moon
  vec3 moon = vec3(0.0); float md2 = dot(d, uMoonDir);
  if (uMoonCol.r > 0.0) {
    float moonR = 0.0085;
    float ma = acos(clamp(md2, -1.0, 1.0));
    if (ma < moonR * 1.05) {
      vec3 tx = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))); vec3 ty = cross(tx, uMoonDir);
      vec2 q = vec2(dot(d - uMoonDir, tx), dot(d - uMoonDir, ty)) / moonR;
      float rr = dot(q, q);
      vec3 n = normalize(tx * q.x + ty * q.y - uMoonDir * sqrt(max(0.0, 1.0 - rr)));
      vec2 sp = vec2(atan(q.x, sqrt(max(1e-4, 1.0 - rr))), q.y) * 2.2; // moon-fixed coords (tidally locked face)
      float maria = smoothstep(0.42, 0.62, zfbm(sp * 1.3 + vec2(3.0, 1.0))) * 0.55 + smoothstep(0.5, 0.7, zfbm(sp * 2.6 + 7.0)) * 0.2;
      float crat = 0.0; vec2 cg = sp * 7.0; vec2 ci = floor(cg); vec2 cf = fract(cg) - 0.5 - (vec2(zh12(ci), zh12(ci + 3.1)) - 0.5) * 0.4;
      float cr = 0.12 + 0.18 * zh12(ci + 7.7); float cl = length(cf);
      crat = (smoothstep(cr, cr * 0.7, cl) * 0.25 - smoothstep(cr * 1.15, cr, cl) * smoothstep(cr * 0.9, cr, cl) * 0.2) * step(0.55, zh12(ci + 1.3));
      float albedo = (0.95 - maria * 0.75) * (1.0 - crat) ;
      float lit = max(0.0, dot(n, uSunDir));
      lit = pow(lit, 0.75); // lunar (Lommel–Seeliger-like) flat limb
      float edge = smoothstep(1.0, 0.92, rr);
      moon = (uMoonCol * lit + uMoonCol * uEarthshine) * albedo * edge;
    }
    moon += uMoonCol * (0.0035 * exp(-ma * 25.0) + 0.0009 * exp(-ma * 6.0)) * (1.0 + uCirrus * 2.0);
    moon += uMoonCol * uHalo * 0.0016 * exp(-pow((ma - 0.384) / 0.012, 2.0)); // 22° ice halo
  }
  // ---- clouds
  float T = 1.0;
  if (y > -0.02) {
    // cirrus (8 km, streaks along the wind), behind the low clouds
    if (uCirrus > 0.01) {
      float tc = sqrt(pow(6368.0, 2.0) - 6360.0 * 6360.0 * (1.0 - y * y)) - 6360.0 * y;
      vec2 cp = d.xz * tc * 0.09 + uCirrusOff;
      float n = zfbm(vec2(cp.x * 0.45, cp.y * 2.6)) * 0.7 + zfbm(cp * 1.7 + 4.0) * 0.3;
      float c = smoothstep(0.52, 0.86, n) * uCirrus * (1.0 - uCloudCover * 0.75) * smoothstep(0.0, 0.12, y);
      vec3 cc = uCirrusSun * (0.85 + 0.5 * pow(max(mu, 0.0), 6.0)) + uCloudAmb * 0.6;
      col = mix(col, cc, c * 0.55); T *= 1.0 - c * 0.35;
    }
    if (uVol > 0.5 && uIBL < 0.5) {
      vec4 cv = texture2D(tCloudVol, gl_FragCoord.xy / uRes);
      col = col * cv.a + cv.rgb; sun *= cv.a; moon *= cv.a; night *= cv.a; T *= cv.a;
      if (uFlash > 0.0) col += vec3(0.75, 0.8, 1.0) * uFlash * (1.0 - cv.a) * 2.0 * exp(-acos(clamp(dot(d, uFlashDir), -1.0, 1.0)) * 2.5);
    } else if (uCloudCover > 0.01) {
      float tk = sqrt(pow(6362.0, 2.0) - 6360.0 * 6360.0 * (1.0 - y * y)) - 6360.0 * y;
      vec2 p = d.xz * tk;
      float cov = cloudCoverage(p, 1.0);
      vec2 sdir = normalize(uSunDir.xz + 1e-4);
      float c2 = cloudCoverage(p + sdir * 0.35, 0.0), c3 = cloudCoverage(p + sdir * 0.9, 0.0);
      float shade = exp(-(c2 * 1.4 + c3 * 0.9) * (1.0 + uCloudType * 0.6));
      float silver = pow(max(mu, 0.0), 10.0) * (1.0 - cov) * 3.0 + pow(max(mu, 0.0), 3.0) * 0.4;
      vec3 sunPart = uCloudSun * (0.25 + 0.75 * shade) * (1.0 + silver) * (1.0 - uCloudDark * 0.85) * mix(1.0, 0.55, uCloudType);
      vec3 base = uCloudAmb * (0.62 + 0.38 * (1.0 - cov)) * (1.0 - uCloudDark * 0.55);
      vec3 cc = sunPart + base;
      // storm: bruised undersides with structure
      cc *= 1.0 - uCloudDark * 0.35 * smoothstep(0.4, 0.8, zfbm(p * 0.9 - uCloudOff * 2.0));
      float a = cov * smoothstep(-0.02, 0.06, y);
      float f = exp(-tk / mix(55.0, 25.0, uCloudType));
      cc = mix(uHaze, cc, f * 0.85 + 0.15);
      if (uFlash > 0.0) cc += vec3(0.75, 0.8, 1.0) * uFlash * 2.0 * exp(-acos(clamp(dot(d, uFlashDir), -1.0, 1.0)) * 2.5) * (0.6 + 0.4 * cov);
      col = mix(col, cc, a); sun *= 1.0 - a; moon *= 1.0 - a * 0.97; night *= 1.0 - a; T *= 1.0 - a;
    }
  }
  // ---- rainbow (antisolar 42° primary, 51° secondary, Alexander's dark band)
  if (uRainbow > 0.001 && y > -0.02) {
    float ang = degrees(acos(clamp(dot(d, -uSunDir), -1.0, 1.0)));
    float t1 = (ang - 40.6) / 1.9, t2 = (53.6 - ang) / 3.0;
    vec3 spec1 = clamp(vec3(smoothstep(0.45, 0.95, t1) * smoothstep(1.15, 0.9, t1), smoothstep(0.2, 0.55, t1) * smoothstep(0.85, 0.55, t1), smoothstep(-0.1, 0.2, t1) * smoothstep(0.5, 0.2, t1)), 0.0, 1.0);
    vec3 spec2 = clamp(vec3(smoothstep(0.45, 0.95, t2) * smoothstep(1.15, 0.9, t2), smoothstep(0.2, 0.55, t2) * smoothstep(0.85, 0.55, t2), smoothstep(-0.1, 0.2, t2) * smoothstep(0.5, 0.2, t2)), 0.0, 1.0);
    float inside = smoothstep(40.5, 30.0, ang) * 0.12;
    col += (spec1 + spec2 * 0.35 + inside) * uRainbow * smoothstep(-0.02, 0.08, y);
  }
  col += sun + moon + night;
  // haze / mist veil toward the horizon (fog, rain): matches the scene fog colour at the horizon
  if (uSkyFog > 0.0) { float hzf = uSkyFog * pow(1.0 - clamp(abs(y) * 1.4, 0.0, 1.0), 3.0); col = mix(col, uHaze + sun * 0.002, clamp(hzf, 0.0, 1.0)); }
  if (uFlash > 0.0) col += vec3(0.55, 0.6, 0.8) * uFlash * 0.25;
  col *= 1.0 + (hash13(vec3(gl_FragCoord.xy, fract(uTime) * 7.0)) - 0.5) * 0.02; // dither (no banding)
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

function v3a(o, a) { return o.set(a[0], a[1], a[2]); }

class Sky {
  constructor(engine) {
    this.engine = engine; this.scene = engine.scene; this.renderer = engine.renderer; this.quality = engine.quality;
    this.mood = 'day';
    this.sunDir = new THREE.Vector3(0, 1, 0); this.moonDir = new THREE.Vector3(0, -1, 0); this.lightDir = this.sunDir;
    this.state = { night: 0, golden: 0, dayFactor: 1, sunAbove: 1 };
    this.info = { sunElev: 60, sunAz: 180, moonElev: -10, moonPhase: 0.5, moonIllum: 0.5, sunColor: new THREE.Color(), skyAmbient: new THREE.Color(), fog: new THREE.Color(), cloudOcc: 0, lux: 1 };
    this.params = wm.resolve('clear_noon');
    this._target = null; this._blend = null; // internal blend (used only without the weather service)
    this.atm = new Atmosphere(this.quality);
    this.clouds = new CloudVolume(engine);
    this._flash = 0; this._flashDir = new THREE.Vector3(0, 0.3, -1).normalize();
    this._meteor = { t: -1, a: new THREE.Vector3(), b: new THREE.Vector3(), next: 12 };
    this._cloudOff = new THREE.Vector2(); this._cirrusOff = new THREE.Vector2();
    this.uniforms = {
      tLUT: { value: this.atm.sun.tex }, tMoonLUT: { value: this.atm.moon.tex }, tCloudVol: { value: null },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uSkyScale: { value: SKY_SCALE }, uMoonSky: { value: 0 },
      uSunDisc: { value: new THREE.Color() }, uMoonCol: { value: new THREE.Color() }, uEarthshine: { value: 0.01 }, uAirglow: { value: new THREE.Color() }, uCityGlow: { value: 0 },
      uEqToWorld: { value: new THREE.Matrix3() }, uStars: { value: 0 }, uStarDensity: { value: 1 }, uPixAng: { value: 0.0015 }, uTwinkle: { value: 1 }, uMilky: { value: 1 },
      uCloudCover: { value: 0.3 }, uCloudType: { value: 0 }, uCloudDark: { value: 0 }, uCloudOff: { value: this._cloudOff }, uCirrus: { value: 0.2 }, uCirrusOff: { value: this._cirrusOff }, uAnvil: { value: 0 },
      uCloudSun: { value: new THREE.Color() }, uCirrusSun: { value: new THREE.Color() }, uCloudAmb: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() },
      uVol: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
      uFlash: { value: 0 }, uFlashDir: { value: this._flashDir }, uRainbow: { value: 0 }, uHalo: { value: 0 },
      uMeteorA: { value: this._meteor.a }, uMeteorB: { value: this._meteor.b }, uMeteorT: { value: -1 }, uTime: { value: 0 }, uIBL: { value: 0 }, uSkyFog: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -1000; this.dome.name = 'sky';
    this.scene.add(this.dome);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1); this.scene.add(this.hemi);
    this.light = new THREE.DirectionalLight(0xffffff, 3);
    this.light.castShadow = true; this.light.shadow.bias = -0.0004; this.light.shadow.normalBias = 0.03;
    this.scene.add(this.light); this.scene.add(this.light.target);
    this.scene.fog = new THREE.FogExp2(0xbcd2e8, 0.0016);
    // Shared values for patched materials (surface.js) — objects referenced directly.
    this.shared = {
      uFogSunDir: { value: new THREE.Vector3(0, 1, 0) }, uFogSun: { value: new THREE.Color(0, 0, 0) }, uMist: { value: 0 }, uMistCol: { value: new THREE.Color() },
      uCloudCover: this.uniforms.uCloudCover, uCloudType: this.uniforms.uCloudType, uCloudOff: this._cloudOff ? { value: this._cloudOff } : null,
      uCloudShadow: { value: 0 }, uSunSlope: { value: new THREE.Vector2() },
    };
    this.shared.uCloudOff = this.uniforms.uCloudOff;
    this._pmrem = null; this._envRT = null; this._envDirty = true; this._envTimer = 0; this._envKey = null;
    this._time = 0; this._t = [0, 0, 0]; this._t2 = [0, 0, 0];
    this.applyQuality();
    this._compute(0, true);
  }

  applyQuality() {
    const s = this.quality.settings, sh = this.light.shadow;
    const size = s.shadowMapSize || 1024;
    if (sh.mapSize.x !== size) { sh.mapSize.set(size, size); if (sh.map) { sh.map.dispose(); sh.map = null; } }
    const R = s.shadowRadius || 50, c = sh.camera;
    c.left = -R; c.right = R; c.top = R; c.bottom = -R; c.near = 1; c.far = 600; c.updateProjectionMatrix();
    sh.radius = s.shadowSoft ? 3 : 1;
    this.light.castShadow = !!s.shadows;
    this.dome.scale.setScalar((s.viewDistance || 600) * 0.92);
    this.uniforms.uStarDensity.value = Math.min(1.4, Math.max(0.45, (s.stars || 1400) / 1800));
    const tier = this.quality.tier;
    this.volumetric = tier === 'high' || tier === 'ultra';
    if (this.volumetric) this.clouds.build();
    this._envDirty = true;
    if (!s.envMap) this._clearEnv();
  }

  /** Legacy V1 API: 'day' | 'dusk' | 'night' → Clear Noon / Evening / Night (internal 2.5 s blend). */
  setTimeOfDay(mood, instant) {
    const id = wm.MOOD_TO_PRESET[mood];
    if (!id) return false;
    this.mood = mood;
    this.setPreset(id, instant);
    return true;
  }

  /** Internal preset blend for when no weather service drives the sky. */
  setPreset(id, instant) {
    const to = wm.resolve(id);
    if (instant) { this.params = to; this._blend = null; this._envDirty = true; this._envTimer = 0; return; }
    this._blend = { from: Object.assign({}, this.params), to, t: 0, dur: 2.5 };
  }

  /** Weather service: full parameter set (weathermodel params + flash). Called every frame. */
  setParams(p) { this.params = p; this._blend = null; this.external = true; }

  /** Lightning flash (0..1) toward a world direction (for in-cloud glow / sky brightening). */
  flash(I, dir) { this._flash = Math.max(0, Math.min(1.5, I || 0)); if (dir) this._flashDir.copy(dir).normalize(); }

  _compute(dt, force) {
    const p = this.params, u = this.uniforms, info = this.info, s = this.quality.settings;
    // ---- clock → sun and moon
    const o = { year: YEAR, dayOfYear: p.dayOfYear || wm.DEFAULT_DOY, hour: p.hour };
    const sp = solar.solarPosition(o);
    const mp = lunar.moonPosition(o), ph = lunar.moonPhase(o);
    const ds = solar.dirFromAltAz(sp.elevation, sp.azimuth - NORTH_OFFSET), dm = solar.dirFromAltAz(mp.elevation, mp.azimuth - NORTH_OFFSET);
    this.sunDir.set(ds[0], ds[1], ds[2]); this.moonDir.set(dm[0], dm[1], dm[2]);
    info.sunElev = sp.elevation; info.sunAz = sp.azimuth; info.moonElev = mp.elevation; info.moonPhase = ph.phase; info.moonIllum = ph.illumination;
    const lst = solar.localSiderealTime(o);
    const M = solar.equatorialToWorldMatrix(lst, solar.LAT);
    if (NORTH_OFFSET) { // rotate world frame about y
      const a = NORTH_OFFSET * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a);
      for (let k = 0; k < 3; k++) { const x = M[k], z = M[6 + k]; M[k] = c * x + sn * z; M[6 + k] = -sn * x + c * z; }
    }
    u.uEqToWorld.value.set(M[0], M[1], M[2], M[3], M[4], M[5], M[6], M[7], M[8]);
    // ---- atmosphere LUTs (only when lights move)
    const turb = p.turbidity || 2.2;
    this.atm.update(this.sunDir, this.moonDir, turb);
    // ---- derived quantities
    const cover = p.cloudCover || 0, ctype = p.cloudType || 0, dark = p.cloudDark || 0;
    const cloudOcc = Math.min(0.97, Math.pow(cover, 1.6) * (0.45 + 0.52 * ctype) + dark * 0.25);
    info.cloudOcc = cloudOcc;
    const elev = sp.elevation;
    const T = this.atm.transmittance(this.sunDir.y, this._t);
    const sunVisible = THREE.MathUtils.smoothstep(this.sunDir.y, -0.015, 0.02);
    const tmax = Math.max(T[0], T[1], T[2], 1e-6);
    info.sunColor.setRGB(T[0] / tmax, T[1] / tmax, T[2] / tmax);
    // sky ambient (sun + moon LUTs)
    const amb = this.atm.sun.ambient([0, 0, 0]);
    // Perceptual range compression for twilight: the physical sky falls ~100× from noon to the end of
    // civil twilight, far beyond what auto-exposure can follow. Lift the sky-light (never the direct sun)
    // with g = sqrt(L_noon / L), clamped — twilight stays readable, the colours stay physical.
    const Lsky = 0.2126 * amb[0] + 0.7152 * amb[1] + 0.0722 * amb[2];
    const gRange = THREE.MathUtils.clamp(Math.sqrt(0.018 / Math.max(Lsky, 1e-9)), 1, 12);
    const skyScale = SKY_SCALE * gRange;
    info.rangeLift = gRange;
    const night = 1 - THREE.MathUtils.smoothstep(elev, -11, -3);
    const moonUp = THREE.MathUtils.smoothstep(this.moonDir.y, -0.03, 0.12);
    const moonPow = (0.12 + 0.88 * Math.pow(ph.illumination, 1.4)) * moonUp;
    const moonAmb = this.atm.moon.valid && this.moonDir.y > -0.25 ? this.atm.moon.ambient([0, 0, 0]) : [0, 0, 0];
    const moonSky = SKY_SCALE * 0.012 * moonPow;
    const airglow = [0.0011, 0.0016, 0.0032];
    // overcast grey: cloud ambient from zenith sky + direct sun on cloud tops (scattered down)
    const ambS = [amb[0] * skyScale, amb[1] * skyScale, amb[2] * skyScale];
    const lumA = 0.2126 * ambS[0] + 0.7152 * ambS[1] + 0.0722 * ambS[2];
    // cloud lighting colours
    const Tc = this.atm.model.transmittance(1.8, this.sunDir.y, this._t2);
    const sunAtCloud = THREE.MathUtils.smoothstep(this.sunDir.y, -0.06, 0.0);
    u.uCloudSun.value.setRGB(Tc[0], Tc[1], Tc[2]).multiplyScalar(2.4 * sunAtCloud).add(new THREE.Color(0.55, 0.6, 0.75).multiplyScalar(0.12 * moonPow * (1 - sunAtCloud)));
    const Tci = this.atm.model.transmittance(8, this.sunDir.y, [0, 0, 0]);
    u.uCirrusSun.value.setRGB(Tci[0] * 0.8 + Tci[1] * 0.2, Tci[1], Tci[2] * 0.9 + Tci[1] * 0.1).multiplyScalar(1.35 * THREE.MathUtils.smoothstep(this.sunDir.y, -0.1, -0.01)).add(new THREE.Color(0.5, 0.55, 0.7).multiplyScalar(0.09 * moonPow));
    const grey = (0.55 + 0.45 * (1 - dark)) * (1 - dark * 0.55);
    u.uCloudAmb.value.setRGB(
      (ambS[0] * 0.5 + lumA * 0.7) * grey + moonAmb[0] * moonSky * 1.4 + airglow[0] * 2,
      (ambS[1] * 0.5 + lumA * 0.7) * grey + moonAmb[1] * moonSky * 1.4 + airglow[1] * 2,
      (ambS[2] * 0.5 + lumA * 0.7) * grey + moonAmb[2] * moonSky * 1.4 + airglow[2] * 2);
    // horizon / haze / fog colour
    const hz = this.atm.sun.horizon([0, 0, 0], [0, 0, 0]);
    const toward = [0, 0, 0]; this.atm.sun.horizon([0, 0, 0], toward);
    const mh = this.atm.moon.valid ? this.atm.moon.horizon([0, 0, 0]) : [0, 0, 0];
    const fogCol = [0, 0, 0];
    const overcastMix = Math.min(1, cover * (0.35 + 0.65 * ctype) * 1.05);
    for (let c = 0; c < 3; c++) {
      const clear = hz[c] * skyScale + mh[c] * moonSky + airglow[c] * 1.2;
      const cl = [u.uCloudAmb.value.r, u.uCloudAmb.value.g, u.uCloudAmb.value.b][c] * 0.85;
      fogCol[c] = clear * (1 - overcastMix) + cl * overcastMix;
    }
    u.uHaze.value.setRGB(fogCol[0], fogCol[1], fogCol[2]);
    // fog: aerial perspective density + weather
    const fog = this.scene.fog;
    fog.color.setRGB(fogCol[0], fogCol[1], fogCol[2]);
    fog.density = 0.0009 + 0.0011 * (turb - 1) / 4 + (p.fog || 0) * 0.0042 + (p.rain || 0) * 0.0035;
    this.shared.uFogSun.value.setRGB(toward[0], toward[1], toward[2]).multiplyScalar(skyScale * 0.6 * (1 - overcastMix) * sunVisible);
    this.shared.uFogSunDir.value.copy(this.sunDir);
    this.shared.uMist.value = (p.mist || 0) * 0.045;
    const fl = 0.2126 * fogCol[0] + 0.7152 * fogCol[1] + 0.0722 * fogCol[2];
    this.shared.uMistCol.value.setRGB(fl * 0.96 + fogCol[0] * 0.12, fl * 1.0 + fogCol[1] * 0.12, fl * 1.08 + fogCol[2] * 0.12).multiplyScalar(1.05);
    info.fog.copy(fog.color);
    // ---- lights
    const direct = (1 - cloudOcc);
    const sunI = SUN_I * tmax * sunVisible * direct;
    const kMoon = kelvinToRGB(4300);
    const moonI = MOON_I * moonPow * (1 - cloudOcc * 0.9) * night;
    const useMoon = moonI > sunI;
    this.lightDir = useMoon ? this.moonDir : this.sunDir;
    if (useMoon) { this.light.color.setRGB(kMoon[0] * 0.72, kMoon[1] * 0.82, kMoon[2]); this.light.intensity = moonI; }
    else { this.light.color.copy(info.sunColor); this.light.intensity = sunI; }
    // hemisphere: sky ambient + overcast diffuse + night floor
    const hemiK = 1.35;
    const diffuseBoost = cloudOcc * SUN_I * tmax * sunVisible * 0.075; // light scattered through cloud
    const hs = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const sky = ambS[c] * (1 - overcastMix * 0.6) + [u.uCloudAmb.value.r, u.uCloudAmb.value.g, u.uCloudAmb.value.b][c] * overcastMix * 0.55;
      hs[c] = sky * hemiK + diffuseBoost * (0.9 + 0.1 * c) + moonAmb[c] * moonSky * 2.2 + airglow[c] * 6 + 0.004;
    }
    const hmax = Math.max(hs[0], hs[1], hs[2], 1e-6);
    this.hemi.color.setRGB(hs[0] / hmax, hs[1] / hmax, hs[2] / hmax);
    const gI = (sunI * 0.06 + hmax * 0.4);
    this.hemi.groundColor.setRGB(0.42 * info.sunColor.r * gI / Math.max(hmax, 1e-6) + 0.05, 0.36 * info.sunColor.g * gI / Math.max(hmax, 1e-6) + 0.05, 0.28 * info.sunColor.b * gI / Math.max(hmax, 1e-6) + 0.06);
    this.hemi.intensity = Math.min(2.2, hmax * 1.0);
    info.skyAmbient.setRGB(hs[0], hs[1], hs[2]);
    info.lux = sunI + hmax;
    // flash boost
    if (this._flash > 0) { this.hemi.intensity += this._flash * 1.2; }
    // ---- sky dome uniforms
    u.uSunDir.value.copy(this.sunDir); u.uMoonDir.value.copy(this.moonDir); u.uMoonSky.value = moonSky; u.uSkyScale.value = skyScale;
    const discI = 2600 * sunVisible * (1 - Math.min(1, cloudOcc * 1.1));
    u.uSunDisc.value.setRGB(T[0] * discI, T[1] * discI, T[2] * discI);
    const mI = 2.6 * moonUp * Math.max(0.0, 1 - 0.85 * (1 - night)) + 0.6 * moonUp;
    u.uMoonCol.value.setRGB(1.0 * mI, 0.97 * mI, 0.92 * mI);
    u.uEarthshine.value = 0.012 * (1 - ph.illumination);
    u.uAirglow.value.setRGB(airglow[0], airglow[1], airglow[2]);
    u.uCityGlow.value = night * (1 - cloudOcc * 0.3) + cloudOcc * night * 1.5;
    u.uStars.value = Math.max(0, THREE.MathUtils.smoothstep(-elev, 3, 14)) * (1 - 0.5 * moonPow * moonUp * 0.6);
    u.uMilky.value = Math.max(0, THREE.MathUtils.smoothstep(-elev, 13, 18)) * (1 - 0.7 * moonPow);
    u.uCloudCover.value = cover; u.uCloudType.value = ctype; u.uCloudDark.value = dark; u.uAnvil.value = p.anvil || 0; u.uCirrus.value = p.cirrus || 0;
    const rain = p.rain || 0;
    const lowSun = THREE.MathUtils.smoothstep(elev, -0.5, 4) * (1 - THREE.MathUtils.smoothstep(elev, 30, 42));
    u.uRainbow.value = THREE.MathUtils.smoothstep(rain, 0.05, 0.35) * lowSun * (1 - dark * 0.8) * (1 - Math.min(1, cloudOcc * 1.2)) * 0.35 * SKY_SCALE * tmax * 0.06 + (p.rainbow || 0) * 0.3;
    u.uHalo.value = (p.cirrus || 0) > 0.3 ? (p.cirrus - 0.3) * 1.4 : 0;
    u.uFlash.value = this._flash;
    u.uSkyFog.value = Math.min(1, (p.fog || 0) * 0.75 + (p.mist || 0) * 0.35 + (p.rain || 0) * 0.4);
    // ---- state used by the engine / postfx
    const golden = THREE.MathUtils.clamp(1 - Math.abs(elev - 4) / 14, 0, 1) * (1 - night) * (1 - overcastMix * 0.7);
    this.state.night = Math.max(night, dark * 0.42); this.state.golden = golden; this.state.dayFactor = 1 - night;
    this.state.sunAbove = THREE.MathUtils.clamp(this.sunDir.y * 6 + 0.3, 0, 1) * (1 - cloudOcc);
    // cloud shadows on the ground: strongest for broken cumulus in sun
    this.shared.uCloudShadow.value = 0.78 * THREE.MathUtils.smoothstep(cover, 0.06, 0.3) * (1 - THREE.MathUtils.smoothstep(cover, 0.8, 0.98)) * sunVisible * (useMoon ? 0.6 : 1);
    const sy = Math.max(0.08, this.sunDir.y);
    this.shared.uSunSlope.value.set(this.sunDir.x / sy, this.sunDir.z / sy);
    // env refresh key
    const key = Math.round(elev * 0.5) + '|' + Math.round(cover * 10) + '|' + Math.round(dark * 5) + '|' + Math.round(p.fog * 5) + '|' + Math.round(this.moonDir.y * 10);
    if (key !== this._envKey) { this._envKey = key; this._envDirty = true; }
  }

  _tickBlend(dt) {
    const b = this._blend; if (!b) return;
    b.t += dt;
    this.params = wm.lerpParams(b.from, b.to, wm.ease(b.t / b.dur));
    if (b.t >= b.dur) { this.params = b.to; this._blend = null; }
  }

  /** Per frame: lights, LUTs, clouds pass, follow camera, fit + snap the shadow frustum, refresh IBL when needed. */
  update(dt, t, camera) {
    const settings = (this.engine.sim && this.engine.sim.settings) || {};
    const reduced = !!settings.reducedMotion;
    if (!this.external) this._tickBlend(dt);
    this._time = t;
    const p = this.params;
    // cloud advection with the wind (km)
    const ws = (p.windSpeed || 2) * (0.6 + 0.4 * (p.cloudSpeed || 1)) * (reduced ? 0.2 : 1);
    const wd = ((p.windDir || 225) + 180) * Math.PI / 180; // same world frame as src/sim/wind.js
    const wx = Math.sin(wd), wz = -Math.cos(wd);
    this._cloudOff.x -= wx * ws * dt * 0.0042; this._cloudOff.y -= wz * ws * dt * 0.0042;
    this._cirrusOff.x -= wx * ws * dt * 0.0011; this._cirrusOff.y -= wz * ws * dt * 0.0011;
    this._compute(dt);
    const u = this.uniforms;
    u.uTime.value = reduced ? 0 : t; u.uTwinkle.value = reduced ? 0 : 1;
    const h = (this.engine.postfx && this.engine.postfx.height) || 720;
    u.uPixAng.value = (camera.fov * Math.PI / 180) / Math.max(200, h);
    this._meteors(dt, reduced);
    this.dome.position.copy(camera.position);
    // volumetric clouds pass (reduced resolution) — before the main scene render
    let vol = false;
    if (this.volumetric && this.clouds.ready && (p.cloudCover || 0) > 0.01) {
      const pf = this.engine.postfx;
      const div = this.quality.tier === 'ultra' ? 3 : 4;
      this.clouds.setSize(pf.width || 1280, pf.height || 720, div);
      this.clouds.enabled = true;
      const cu = this.clouds.uniforms;
      cu.uSunDir.value.copy(this.sunDir.y < -0.06 && this.moonDir.y > 0 ? this.moonDir : this.sunDir);
      cu.uSunCol.value.copy(u.uCloudSun.value).multiplyScalar(0.9);
      cu.uAmbTop.value.copy(u.uCloudAmb.value).multiplyScalar(1.15); cu.uAmbBot.value.copy(u.uCloudAmb.value).multiplyScalar(0.62);
      cu.uHaze.value.copy(u.uHaze.value);
      cu.uCloudCover.value = p.cloudCover; cu.uCloudType.value = p.cloudType; cu.uCloudDark.value = p.cloudDark; cu.uAnvil.value = p.anvil || 0;
      cu.uCloudOff.value.copy(this._cloudOff);
      cu.uWind3.value.set(-wx * 0.002, 0, -wz * 0.002).multiplyScalar(ws);
      cu.uTime.value = reduced ? 0 : t; cu.uSteps.value = this.quality.tier === 'ultra' ? 40 : 28;
      cu.uFlash.value = this._flash;
    u.uSkyFog.value = Math.min(1, (p.fog || 0) * 0.75 + (p.mist || 0) * 0.35 + (p.rain || 0) * 0.4); cu.uFlashPos.value.copy(this._flashDir).multiplyScalar(6).setY(1.6);
      camera.updateMatrixWorld();
      vol = this.clouds.render(camera);
      if (vol) { u.tCloudVol.value = this.clouds.rt.texture; u.uRes.value.set(pf.width || 1280, pf.height || 720); }
    }
    u.uVol.value = vol ? 1 : 0;
    // shadow frustum follows the camera (texel-snapped)
    const R = this.light.shadow.camera.right;
    const fwd = camera.getWorldDirection(this._tmp || (this._tmp = new THREE.Vector3()));
    fwd.y = 0; if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1); fwd.normalize();
    const center = this._c || (this._c = new THREE.Vector3());
    center.copy(camera.position).addScaledVector(fwd, R * 0.45); center.y = 0;
    const texel = (2 * R) / this.light.shadow.mapSize.x;
    const ld = this._ld || (this._ld = new THREE.Vector3());
    ld.copy(this.lightDir); if (ld.y < 0.05) { ld.y = 0.05; ld.normalize(); } // keep a sane shadow direction near the horizon
    const m = this._lm || (this._lm = new THREE.Matrix4()), inv = this._li || (this._li = new THREE.Matrix4());
    m.lookAt(new THREE.Vector3(0, 0, 0), ld.clone().negate(), new THREE.Vector3(0, 1, 0)); inv.copy(m).invert();
    center.applyMatrix4(inv); center.x = Math.round(center.x / texel) * texel; center.y = Math.round(center.y / texel) * texel; center.applyMatrix4(m);
    this.light.target.position.copy(center);
    this.light.position.copy(center).addScaledVector(ld, 300);
    this.light.target.updateMatrixWorld();
    if (this._envTimer > 0) this._envTimer -= dt;
    if (this._envDirty && this._envTimer <= 0 && this.quality.settings.envMap) this._refreshEnv();
  }

  _meteors(dt, reduced) {
    const m = this._meteor, u = this.uniforms;
    if (reduced || u.uStars.value < 0.3) { u.uMeteorT.value = -1; m.t = -1; return; }
    if (m.t < 0) {
      m.next -= dt;
      if (m.next <= 0) {
        const r = Math.random;
        const az = r() * Math.PI * 2, el = 0.5 + r() * 0.6;
        m.a.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
        const az2 = az + (r() - 0.5) * 0.5, el2 = el - 0.12 - r() * 0.15;
        m.b.set(Math.cos(el2) * Math.sin(az2), Math.sin(el2), -Math.cos(el2) * Math.cos(az2));
        m.t = 0; m.dur = 0.5 + r() * 0.6; m.next = 9 + r() * 25;
      }
    } else { m.t += dt / m.dur; if (m.t > 1) m.t = -1; }
    u.uMeteorT.value = m.t;
  }

  _refreshEnv() {
    this._envDirty = false; this._envTimer = 2.5;
    try {
      if (!this._pmrem) this._pmrem = new THREE.PMREMGenerator(this.renderer);
      const s = this._envScene || (this._envScene = new THREE.Scene());
      if (!this._envDome) { this._envDome = new THREE.Mesh(this.dome.geometry, this.dome.material); this._envDome.scale.setScalar(100); s.add(this._envDome); }
      const u = this.uniforms;
      const disc = u.uSunDisc.value.clone(); u.uSunDisc.value.multiplyScalar(0.02); // avoid fireflies in IBL
      u.uIBL.value = 1;
      const prevRT = this.renderer.getRenderTarget();
      const rt = this._pmrem.fromScene(s, 0.02, 0.1, 400);
      this.renderer.setRenderTarget(prevRT);
      u.uSunDisc.value.copy(disc); u.uIBL.value = 0;
      if (this._envRT) this._envRT.dispose();
      this._envRT = rt; this.scene.environment = rt.texture;
    } catch (e) { console.warn('[sky] env map unavailable', e && e.message); this.quality.settings.envMap = false; }
  }

  _clearEnv() { if (this._envRT) { this._envRT.dispose(); this._envRT = null; } this.scene.environment = null; }

  dispose() {
    this._clearEnv(); if (this._pmrem) this._pmrem.dispose();
    this.dome.geometry.dispose(); this.dome.material.dispose();
    this.atm.dispose(); this.clouds.dispose();
    this.scene.remove(this.dome, this.hemi, this.light, this.light.target);
    if (this.light.shadow.map) this.light.shadow.map.dispose();
  }
}

module.exports = { Sky, MOODS, NORTH_OFFSET, YEAR, SKY_SCALE };
