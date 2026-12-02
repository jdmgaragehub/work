'use strict';
/**
 * Moon phase and position (B2, pure — no THREE/DOM). Low-precision lunar theory (Meeus ch. 47 main
 * terms; ~0.3° accuracy) — ample for rendering. Phase age from the mean synodic month (29.530588853 d)
 * counted from the reference new moon of 2000-01-06 18:14 UT (JD 2451550.26).
 *
 *   moonPosition({ year, dayOfYear|month+day, hour, lat, lon, tz }) → { elevation, azimuth, ra, dec, distanceKm }
 *   moonPhase(opts) → { age (days), phase (0..1, 0 = new, 0.5 = full), illumination (0..1), elongation (deg), waxing }
 */
const solar = require('./solar.js');
const SYNODIC = 29.530588853;
const NEW_MOON_JD = 2451550.26;
const D2R = Math.PI / 180, R2D = 180 / Math.PI;

function jdOf(o) {
  o = o || {};
  const year = o.year == null ? 2025 : o.year;
  let month = o.month, day = o.day;
  if (month == null || day == null) { const md = solar.dateFromDayOfYear(year, o.dayOfYear == null ? 105 : o.dayOfYear); month = md.month; day = md.day; }
  const hour = o.hour == null ? 12 : o.hour, tz = o.tz == null ? solar.TZ : o.tz;
  return solar.julianDay(year, month, day) + (hour - tz) / 24;
}

const norm = (a) => ((a % 360) + 360) % 360;

/** Geocentric ecliptic longitude/latitude (deg) and distance (km) of the Moon. */
function moonEcliptic(jd) {
  const T = (jd - 2451545) / 36525;
  const Lp = norm(218.3164477 + 481267.88123421 * T);
  const D = norm(297.8501921 + 445267.1114034 * T);
  const M = norm(357.5291092 + 35999.0502909 * T);
  const Mp = norm(134.9633964 + 477198.8675055 * T);
  const F = norm(93.272095 + 483202.0175233 * T);
  const s = (x) => Math.sin(x * D2R), c = (x) => Math.cos(x * D2R);
  const lon = Lp + 6.288774 * s(Mp) + 1.274027 * s(2 * D - Mp) + 0.658314 * s(2 * D) + 0.213618 * s(2 * Mp) - 0.185116 * s(M)
    - 0.114332 * s(2 * F) + 0.058793 * s(2 * D - 2 * Mp) + 0.057066 * s(2 * D - M - Mp) + 0.053322 * s(2 * D + Mp) + 0.045758 * s(2 * D - M)
    - 0.040923 * s(M - Mp) - 0.03472 * s(D) - 0.030383 * s(M + Mp);
  const lat = 5.128122 * s(F) + 0.280602 * s(Mp + F) + 0.277693 * s(Mp - F) + 0.173237 * s(2 * D - F) + 0.055413 * s(2 * D - Mp + F) + 0.046271 * s(2 * D - Mp - F);
  const dist = 385000.56 - 20905.355 * c(Mp) - 3699.111 * c(2 * D - Mp) - 2955.968 * c(2 * D) - 569.925 * c(2 * Mp);
  return { lon: norm(lon), lat, dist, T };
}

function moonPosition(o) {
  o = o || {};
  const jd = jdOf(o);
  const e = moonEcliptic(jd);
  const eps = (23.439291 - 0.0130042 * e.T) * D2R;
  const l = e.lon * D2R, b = e.lat * D2R;
  const ra = norm(Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l)) * R2D);
  const dec = Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l)) * R2D;
  const lst = solar.localSiderealTime(o);
  const lat = o.lat == null ? solar.LAT : o.lat;
  const h = solar.celestialToHorizontal(ra, dec, lst, lat);
  // Topocentric parallax in altitude (~0.95°·cos alt) — visible near the horizon.
  const par = Math.asin(6378.14 / e.dist) * R2D * Math.cos(h.alt * D2R);
  return { elevation: h.alt - par, azimuth: h.az, ra, dec, distanceKm: e.dist, eclipticLon: e.lon, eclipticLat: e.lat, jd };
}

function moonPhase(o) {
  const jd = jdOf(o);
  const age = (((jd - NEW_MOON_JD) % SYNODIC) + SYNODIC) % SYNODIC;
  // Elongation from the actual sun/moon longitudes (better than the mean age for illumination).
  const m = moonEcliptic(jd);
  const sp = solar.solarPosition(o);
  const T = sp.T, L0 = norm(280.46646 + 36000.76983 * T), M = (357.52911 + 35999.05029 * T) * D2R;
  const sunLon = norm(L0 + 1.914602 * Math.sin(M) + 0.019993 * Math.sin(2 * M));
  const elong = norm(m.lon - sunLon);
  const illumination = (1 - Math.cos(elong * D2R)) / 2;
  return { age, phase: elong / 360, illumination, elongation: elong, waxing: elong < 180, synodicMonth: SYNODIC };
}

module.exports = { SYNODIC, NEW_MOON_JD, moonPosition, moonPhase, moonEcliptic, jdOf };
