'use strict';
/**
 * Physically based sky model (B2, pure — no THREE/DOM). Rayleigh + Mie single scattering with ozone
 * absorption over a spherical Earth (Bruneton/Hillaire parameters), with a cheap isotropic
 * multiple-scattering term. Used by src/engine/atmosphere.js to fill a sky-view LUT (recomputed only
 * when the light direction moves) and to derive the sun colour, fog colour and ambient light, and by the
 * unit tests as the CPU reference integral.
 *
 *   createSkyModel({ turbidity, altitudeKm }) → model
 *   model.transmittance(hKm, mu) → [r, g, b]            (from height h along a ray with cos-zenith mu)
 *   model.radiance(viewDir, lightDir, opts) → [r, g, b]  (single-scatter integral; E_sun = 1)
 *   model.skyView(lightDir, W, H, out?) → Float32Array W*H*4 (u = azimuth from light 0..π, v = elevation, non-linear)
 *   skyViewUV(elev) / skyViewElev(v) — LUT parametrisation (dense near the horizon)
 * Units: kilometres; coefficients per km. Directions: [x, y, z] unit vectors with y = up.
 */

const RG = 6360, RT = 6460;
const RAY = [5.802e-3, 13.558e-3, 33.1e-3], RAY_H = 8.0;
const MIE_S = 3.996e-3, MIE_E = 4.40e-3, MIE_H = 1.2;
const OZONE = [0.650e-3, 1.881e-3, 0.085e-3];

function rayIntersect(r, mu, R) {
  // distance along a ray from radius r with cos-zenith mu to sphere R (outer root), or -1
  const disc = r * r * (mu * mu - 1) + R * R;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const t1 = -r * mu - s, t2 = -r * mu + s;
  if (t1 > 0) return t1;
  return t2 > 0 ? t2 : -1;
}

function hitsGround(r, mu) { return mu < 0 && r * r * (mu * mu - 1) + RG * RG >= 0; }

function createSkyModel(opts) {
  opts = opts || {};
  let turbidity = opts.turbidity || 2;
  const h0 = opts.altitudeKm == null ? 0.05 : opts.altitudeKm;
  const TH = 48, TM = 96; // transmittance table resolution
  const odTab = new Float32Array(TH * TM * 3);
  let mieScale = 1;

  function density(h) {
    const ozone = Math.max(0, 1 - Math.abs(h - 25) / 15);
    return [Math.exp(-h / RAY_H), Math.exp(-h / MIE_H), ozone];
  }
  function extinction(h, out) {
    const d = density(h);
    for (let c = 0; c < 3; c++) out[c] = RAY[c] * d[0] + MIE_E * mieScale * d[1] + OZONE[c] * d[2];
    return out;
  }
  // Table parametrisation: h in [0, RT-RG] (sqrt spacing), mu in [-1, 1] (packed near the horizon).
  const hOf = (i) => (RT - RG) * (i / (TH - 1)) ** 2;
  const iOfH = (h) => Math.sqrt(Math.max(0, Math.min(1, h / (RT - RG)))) * (TH - 1);
  const muOf = (j) => { const x = j / (TM - 1) * 2 - 1; return Math.sign(x) * x * x; };
  const jOfMu = (mu) => { const x = Math.sign(mu) * Math.sqrt(Math.abs(mu)); return (x + 1) / 2 * (TM - 1); };

  function buildTable() {
    const e = [0, 0, 0];
    for (let i = 0; i < TH; i++) {
      const h = hOf(i), r = RG + h;
      for (let j = 0; j < TM; j++) {
        const mu = muOf(j), k = (i * TM + j) * 3;
        if (hitsGround(r, mu)) { odTab[k] = odTab[k + 1] = odTab[k + 2] = 1e4; continue; }
        const L = rayIntersect(r, mu, RT);
        const N = 40; let a0 = 0, a1 = 0, a2 = 0;
        for (let s = 0; s < N; s++) {
          const t = (s + 0.5) / N * L;
          const rr = Math.sqrt(r * r + t * t + 2 * r * t * mu);
          extinction(rr - RG, e);
          a0 += e[0]; a1 += e[1]; a2 += e[2];
        }
        const dt = L / N;
        odTab[k] = a0 * dt; odTab[k + 1] = a1 * dt; odTab[k + 2] = a2 * dt;
      }
    }
  }
  function setTurbidity(t) {
    turbidity = Math.max(1, Math.min(10, +t || 2));
    mieScale = 0.6 + (turbidity - 1) * 0.55;
    buildTable();
  }
  setTurbidity(turbidity);

  /** Transmittance from height h (km) along cos-zenith mu to the top of the atmosphere (0 if it hits the ground). */
  function transmittance(h, mu, out) {
    out = out || [0, 0, 0];
    const r = RG + Math.max(0, h);
    if (hitsGround(r, mu)) {
      // soft penumbra across the sun disc (~0.5°) to avoid a hard line in the Earth's shadow
      const muH = -Math.sqrt(Math.max(0, 1 - (RG * RG) / (r * r)));
      const f = Math.max(0, Math.min(1, (mu - muH) / 0.009 + 0.5));
      if (f <= 0) { out[0] = out[1] = out[2] = 0; return out; }
      transmittance(h, muH + 0.0046, out); out[0] *= f; out[1] *= f; out[2] *= f; return out;
    }
    const fi = iOfH(h), fj = jOfMu(Math.max(-1, Math.min(1, mu)));
    const i0 = Math.min(TH - 2, Math.floor(fi)), j0 = Math.min(TM - 2, Math.floor(fj));
    const a = fi - i0, b = fj - j0;
    for (let c = 0; c < 3; c++) {
      const v00 = odTab[(i0 * TM + j0) * 3 + c], v01 = odTab[(i0 * TM + j0 + 1) * 3 + c];
      const v10 = odTab[((i0 + 1) * TM + j0) * 3 + c], v11 = odTab[((i0 + 1) * TM + j0 + 1) * 3 + c];
      // avoid interpolating into the 1e4 "ground" sentinel
      const m = (x, y) => (x >= 1e4 ? y : y >= 1e4 ? x : null);
      const l0 = v00 >= 1e4 || v01 >= 1e4 ? (m(v00, v01)) : v00 + (v01 - v00) * b;
      const l1 = v10 >= 1e4 || v11 >= 1e4 ? (m(v10, v11)) : v10 + (v11 - v10) * b;
      out[c] = Math.exp(-(l0 + (l1 - l0) * a));
    }
    return out;
  }

  const phaseR = (mu) => 3 / (16 * Math.PI) * (1 + mu * mu);
  function phaseM(mu, g) { // Cornette-Shanks
    const g2 = g * g;
    return 3 / (8 * Math.PI) * ((1 - g2) * (1 + mu * mu)) / ((2 + g2) * Math.pow(1 + g2 - 2 * g * mu, 1.5));
  }

  /**
   * Single-scatter radiance along viewDir for a unit-irradiance light at lightDir.
   * opts: { steps = 24, ms = 1 (multiple-scattering weight), maxDistKm }
   */
  function radiance(v, l, o) {
    o = o || {};
    const steps = o.steps || 24, msW = o.ms == null ? 1 : o.ms;
    const r = RG + h0, mu = v[1];
    let L;
    const ground = hitsGround(r, mu);
    if (ground) L = rayIntersect(r, mu, RG); else L = rayIntersect(r, mu, RT);
    if (o.maxDistKm) L = Math.min(L, o.maxDistKm);
    if (!(L > 0)) return [0, 0, 0];
    const nu = v[0] * l[0] + v[1] * l[1] + v[2] * l[2];
    const pR = phaseR(nu), pM = phaseM(nu, 0.8);
    const od = [0, 0, 0], e = [0, 0, 0], ts = [0, 0, 0], res = [0, 0, 0];
    let tPrev = 0;
    for (let s = 0; s < steps; s++) {
      // quadratic step distribution: dense near the camera
      const f1 = (s + 1) / steps, t1 = L * f1 * f1;
      const t = (tPrev + t1) / 2, dt = t1 - tPrev; tPrev = t1;
      const px = v[0] * t, py = r + v[1] * t, pz = v[2] * t;
      const rr = Math.sqrt(px * px + py * py + pz * pz), h = rr - RG;
      const d = density(h);
      extinction(h, e);
      const odm = [od[0] + e[0] * dt * 0.5, od[1] + e[1] * dt * 0.5, od[2] + e[2] * dt * 0.5];
      od[0] += e[0] * dt; od[1] += e[1] * dt; od[2] += e[2] * dt;
      // light direction cos-zenith at the sample
      const muL = (px * l[0] + py * l[1] + pz * l[2]) / rr;
      transmittance(h, muL, ts);
      // isotropic multiple-scattering approximation, fed by a softened sun term (keeps twilight from going black)
      const msIn = Math.max(0, Math.min(1, (muL + 0.2) / 0.4));
      for (let c = 0; c < 3; c++) {
        const sR = RAY[c] * d[0], sM = MIE_S * mieScale * d[1];
        const Tv = Math.exp(-odm[c]);
        const ss = (sR * pR + sM * pM) * ts[c];
        const ms = (sR + sM) * msW * (0.06 * msIn * (0.25 + 0.75 * ts[c]) + 0.012 * msIn * msIn) * (1 / (4 * Math.PI)) * 4.0;
        res[c] += Tv * (ss + ms) * dt;
      }
    }
    return res;
  }

  function skyView(l, W, H, out) {
    out = out || new Float32Array(W * H * 4);
    const ln = Math.hypot(l[0], l[2]);
    // light basis in the horizontal plane
    const fx = ln > 1e-6 ? l[0] / ln : 1, fz = ln > 1e-6 ? l[2] / ln : 0;
    const steps = opts.steps || 20;
    for (let j = 0; j < H; j++) {
      const el = skyViewElev((j + 0.5) / H);
      const ce = Math.cos(el), se = Math.sin(el);
      for (let i = 0; i < W; i++) {
        const az = (i / (W - 1)) * Math.PI;
        const ca = Math.cos(az), sa = Math.sin(az);
        // rotate: az measured from the light's horizontal direction
        const vx = ce * (ca * fx - sa * fz), vz = ce * (ca * fz + sa * fx);
        const c = radiance([vx, se, vz], l, { steps });
        const k = (j * W + i) * 4;
        out[k] = c[0]; out[k + 1] = c[1]; out[k + 2] = c[2]; out[k + 3] = 1;
      }
    }
    return out;
  }

  return { transmittance, radiance, skyView, setTurbidity, get turbidity() { return turbidity; }, phaseR, phaseM, altitudeKm: h0 };
}

/** LUT v ↔ view elevation (radians). Non-linear: half the texels within ±~20° of the horizon. */
function skyViewUV(el) { const x = el / (Math.PI / 2); return 0.5 + 0.5 * Math.sign(x) * Math.sqrt(Math.min(1, Math.abs(x))); }
function skyViewElev(v) { const x = (v - 0.5) * 2; return Math.sign(x) * x * x * (Math.PI / 2); }

/** Correlated colour temperature → linear sRGB (Tanner Helland fit, normalised so max = 1). */
function kelvinToRGB(K) {
  const t = Math.max(1000, Math.min(40000, K)) / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  const s = (x) => { x = Math.max(0, Math.min(255, x)) / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  const o = [s(r), s(g), s(b)], m = Math.max(o[0], o[1], o[2]);
  return [o[0] / m, o[1] / m, o[2] / m];
}

module.exports = { createSkyModel, skyViewUV, skyViewElev, kelvinToRGB, RG, RT };
