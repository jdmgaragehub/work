'use strict';
/**
 * Atmosphere (B2): wraps the pure sky model (src/sim/skymodel.js) as GPU sky-view LUTs.
 *  - Sun LUT (W×H half-float RGBA, u = azimuth from the light 0..π, v = elevation, dense at the horizon)
 *    and a smaller moon LUT, each recomputed on the CPU only when its light moves (> ~0.2°) or the
 *    turbidity changes. Low tier: smaller LUT, fewer steps ("analytic-cost" path) — same maths.
 *  - CPU helpers read the LUT data directly: horizon/fog colour, sky ambient (cos-weighted upper
 *    hemisphere), and the sun colour from the transmittance (blackbody-like reddening near the horizon).
 * Radiance unit: E_sun = 1 (the Sky scales it into scene units).
 */
const THREE = require('three');
const { createSkyModel, skyViewUV, kelvinToRGB } = require('../sim/skymodel.js');

class LightLUT {
  constructor(model, W, H, steps) {
    this.model = model; this.W = W; this.H = H; this.steps = steps;
    this.data = new Float32Array(W * H * 4);
    this.half = new Uint16Array(W * H * 4);
    this.tex = new THREE.DataTexture(this.half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    this.tex.magFilter = THREE.LinearFilter; this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = THREE.ClampToEdgeWrapping; this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.generateMipmaps = false; this.tex.needsUpdate = true;
    this.dir = new THREE.Vector3(0, -1, 0); this.turb = -1; this.valid = false; this.version = 0;
  }
  /** Recompute if the light moved enough. Returns true when rebuilt. */
  update(dir, turbidity, force) {
    const moved = this.dir.dot(dir) < Math.cos(0.2 * Math.PI / 180);
    if (!force && this.valid && !moved && Math.abs(turbidity - this.turb) < 0.05) return false;
    this.dir.copy(dir); this.turb = turbidity;
    if (Math.abs(this.model.turbidity - turbidity) > 0.05) this.model.setTurbidity(turbidity);
    this.model.skyView([dir.x, dir.y, dir.z], this.W, this.H, this.data);
    const toHalf = THREE.DataUtils.toHalfFloat, d = this.data, h = this.half;
    for (let i = 0; i < d.length; i++) h[i] = toHalf(Math.min(d[i], 60000));
    this.tex.needsUpdate = true; this.valid = true; this.version++;
    return true;
  }
  /** Bilinear sample of the LUT (CPU). az in radians from the light (0..π), el in radians. */
  sample(az, el, out) {
    const W = this.W, H = this.H, d = this.data;
    const u = Math.max(0, Math.min(1, Math.abs(az) / Math.PI)) * (W - 1);
    const v = Math.max(0, Math.min(1, skyViewUV(el))) * H - 0.5;
    const i0 = Math.min(W - 2, Math.floor(u)), j0 = Math.max(0, Math.min(H - 2, Math.floor(v)));
    const a = u - i0, b = Math.max(0, Math.min(1, v - j0));
    for (let c = 0; c < 3; c++) {
      const p = (j, i) => d[(j * W + i) * 4 + c];
      out[c] = (p(j0, i0) * (1 - a) + p(j0, i0 + 1) * a) * (1 - b) + (p(j0 + 1, i0) * (1 - a) + p(j0 + 1, i0 + 1) * a) * b;
    }
    return out;
  }
  /** Average horizon colour (elevation ~3°) over all azimuths, plus the excess toward the light. */
  horizon(out, toward) {
    const tmp = [0, 0, 0]; out[0] = out[1] = out[2] = 0;
    const N = 8;
    for (let i = 0; i < N; i++) { this.sample((i + 0.5) / N * Math.PI, 0.05, tmp); out[0] += tmp[0] / N; out[1] += tmp[1] / N; out[2] += tmp[2] / N; }
    if (toward) { this.sample(0, 0.05, toward); for (let c = 0; c < 3; c++) toward[c] = Math.max(0, toward[c] - out[c]); }
    return out;
  }
  /** Cos-weighted irradiance / π of the upper hemisphere (≈ average sky radiance seen by an up-facing surface). */
  ambient(out) {
    const tmp = [0, 0, 0]; out[0] = out[1] = out[2] = 0; let wsum = 0;
    for (let j = 0; j < 6; j++) {
      const el = (j + 0.5) / 6 * Math.PI / 2, w = Math.sin(el) * Math.cos(el);
      for (let i = 0; i < 6; i++) { this.sample((i + 0.5) / 6 * Math.PI, el, tmp); for (let c = 0; c < 3; c++) out[c] += tmp[c] * w; wsum += w; }
    }
    for (let c = 0; c < 3; c++) out[c] /= wsum;
    return out;
  }
  dispose() { this.tex.dispose(); }
}

class Atmosphere {
  constructor(quality) {
    const low = quality && quality.tier === 'low';
    this.model = createSkyModel({ turbidity: 2.2, steps: low ? 12 : 20 });
    this.moonModel = createSkyModel({ turbidity: 2.2, steps: 10 });
    this.sun = new LightLUT(this.model, low ? 24 : 32, low ? 40 : 64, low ? 12 : 20);
    this.moon = new LightLUT(this.moonModel, 16, 32, 10);
    this._t = [0, 0, 0];
  }
  /** Sun colour at the ground (transmittance), linear RGB, for a light with cos-zenith mu. */
  transmittance(mu, out) { return this.model.transmittance(0.05, mu, out || [0, 0, 0]); }
  update(sunDir, moonDir, turbidity) {
    const a = this.sun.update(sunDir, turbidity);
    const b = moonDir.y > -0.25 ? this.moon.update(moonDir, Math.min(turbidity, 4)) : false;
    return a || b;
  }
  dispose() { this.sun.dispose(); this.moon.dispose(); }
}

module.exports = { Atmosphere, LightLUT, kelvinToRGB };
