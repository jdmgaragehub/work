'use strict';
/**
 * Solar position (B2, pure — no THREE/DOM). NOAA Solar Calculator algorithm (Meeus, "Astronomical
 * Algorithms", as used by the NOAA ESRL spreadsheet): Julian century → geometric mean longitude/anomaly,
 * equation of centre, apparent longitude, obliquity, declination, equation of time, hour angle,
 * zenith/azimuth, plus the NOAA refraction correction.
 *
 * Location of the fictional institute: 25.4° N, 68.4° E, UTC+5 (no DST).
 *
 *   solarPosition({ year, dayOfYear, hour, lat, lon, tz }) → { elevation, azimuth, declination, eqTime, ... } (degrees)
 *   localSiderealTime(...) → degrees · celestialToHorizontal(raDeg, decDeg, lstDeg, lat) → { alt, az }
 *   hourForElevation(targetDeg, 'am'|'pm', opts) → local hour (bisection)
 * Azimuth is measured clockwise from true north (0 = N, 90 = E).
 */
const LAT = 25.4, LON = 68.4, TZ = 5;
const D2R = Math.PI / 180, R2D = 180 / Math.PI;

function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

/** Julian day for a calendar date (Gregorian) at 0h UT. */
function julianDay(year, month, day) {
  if (month <= 2) { year -= 1; month += 12; }
  const A = Math.floor(year / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + B - 1524.5;
}

function dateFromDayOfYear(year, doy) {
  const ml = [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let m = 0, d = Math.max(1, Math.min(isLeap(year) ? 366 : 365, Math.round(doy)));
  while (m < 11 && d > ml[m]) { d -= ml[m]; m++; }
  return { month: m + 1, day: d };
}

function opts0(o) {
  o = o || {};
  const year = o.year == null ? 2025 : o.year;
  let month = o.month, day = o.day;
  if (month == null || day == null) { const md = dateFromDayOfYear(year, o.dayOfYear == null ? 105 : o.dayOfYear); month = md.month; day = md.day; }
  return { year, month, day, hour: o.hour == null ? 12 : o.hour, lat: o.lat == null ? LAT : o.lat, lon: o.lon == null ? LON : o.lon, tz: o.tz == null ? TZ : o.tz };
}

/** Core NOAA computation. Returns degrees. */
function solarPosition(o) {
  const { year, month, day, hour, lat, lon, tz } = opts0(o);
  const jd = julianDay(year, month, day) + (hour - tz) / 24;
  const T = (jd - 2451545) / 36525;
  const L0 = ((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360 + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Mr = M * D2R;
  const C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) + Math.sin(3 * Mr) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * D2R);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * D2R);
  const decl = Math.asin(Math.sin(eps * D2R) * Math.sin(appLong * D2R)) * R2D;
  const ra = Math.atan2(Math.cos(eps * D2R) * Math.sin(appLong * D2R), Math.cos(appLong * D2R)) * R2D;
  const y = Math.tan(eps * D2R / 2) ** 2;
  const L0r = L0 * D2R;
  const eqTime = 4 * R2D * (y * Math.sin(2 * L0r) - 2 * e * Math.sin(Mr) + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) - 0.5 * y * y * Math.sin(4 * L0r) - 1.25 * e * e * Math.sin(2 * Mr)); // minutes
  const tst = ((hour * 60 + eqTime + 4 * lon - 60 * tz) % 1440 + 1440) % 1440; // true solar time, minutes
  let ha = tst / 4 - 180; if (ha < -180) ha += 360;
  const latr = lat * D2R, decr = decl * D2R, har = ha * D2R;
  const cz = Math.max(-1, Math.min(1, Math.sin(latr) * Math.sin(decr) + Math.cos(latr) * Math.cos(decr) * Math.cos(har)));
  const zen = Math.acos(cz) * R2D;
  const elevGeo = 90 - zen;
  // Azimuth (NOAA form), clockwise from north.
  let az;
  const denom = Math.cos(latr) * Math.sin(zen * D2R);
  if (Math.abs(denom) > 1e-9) {
    let a = (Math.sin(latr) * cz - Math.sin(decr)) / denom;
    a = Math.max(-1, Math.min(1, a));
    az = ha > 0 ? (Math.acos(a) * R2D + 180) % 360 : (540 - Math.acos(a) * R2D) % 360;
  } else az = lat > 0 ? 180 : 0;
  const refr = refraction(elevGeo);
  // Sunrise / noon / sunset (local hours) for this date.
  const haRise = Math.acos(Math.max(-1, Math.min(1, Math.cos(90.833 * D2R) / (Math.cos(latr) * Math.cos(decr)) - Math.tan(latr) * Math.tan(decr)))) * R2D;
  const noon = (720 - 4 * lon - eqTime + tz * 60) / 60;
  return {
    elevation: elevGeo + refr, elevationGeometric: elevGeo, azimuth: az, declination: decl, rightAscension: (ra + 360) % 360,
    eqTime, hourAngle: ha, solarNoon: noon, sunrise: noon - haRise * 4 / 60, sunset: noon + haRise * 4 / 60, jd, T,
  };
}

/** NOAA atmospheric refraction (degrees) for geometric elevation e (degrees). */
function refraction(e) {
  if (e > 85) return 0;
  const te = Math.tan(e * D2R);
  let r;
  if (e > 5) r = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
  else if (e > -0.575) r = 1735 + e * (-518.2 + e * (103.4 + e * (-12.79 + e * 0.711)));
  else r = -20.772 / te;
  return r / 3600;
}

/** Local mean sidereal time in degrees (IAU 1982 GMST + east longitude). */
function localSiderealTime(o) {
  const { year, month, day, hour, lon, tz } = opts0(o);
  const jd = julianDay(year, month, day) + (hour - tz) / 24;
  const T = (jd - 2451545) / 36525;
  const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T - T * T * T / 38710000;
  return (((gmst + lon) % 360) + 360) % 360;
}

/** Equatorial (RA, Dec in degrees) → horizontal (alt, az clockwise from N) for a local sidereal time. */
function celestialToHorizontal(raDeg, decDeg, lstDeg, lat) {
  lat = lat == null ? LAT : lat;
  const ha = (lstDeg - raDeg) * D2R, dec = decDeg * D2R, la = lat * D2R;
  const sa = Math.sin(dec) * Math.sin(la) + Math.cos(dec) * Math.cos(la) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sa)));
  const y = -Math.cos(dec) * Math.sin(ha), x = Math.sin(dec) * Math.cos(la) - Math.cos(dec) * Math.sin(la) * Math.cos(ha);
  const az = (Math.atan2(y, x) * R2D + 360) % 360;
  return { alt: alt * R2D, az };
}

/**
 * 3×3 rotation (row-major array of 9) from the equatorial frame (x → RA 0h, z → north pole) to the
 * world frame used by the engine (x = east, y = up, −z = north). Applies sidereal rotation and latitude.
 */
function equatorialToWorldMatrix(lstDeg, lat) {
  lat = lat == null ? LAT : lat;
  const t = lstDeg * D2R, la = lat * D2R;
  // Equatorial → local (hour-angle) frame: rotate by −LST about the pole.
  // Then local ENU: north component along meridian, up = sin(lat)·pole + cos(lat)·(meridian at equator).
  // Build by transforming basis vectors with celestialToHorizontal-consistent maths.
  const col = (ra, dec) => {
    const ha = t - ra, cd = Math.cos(dec), sd = Math.sin(dec);
    const up = sd * Math.sin(la) + cd * Math.cos(la) * Math.cos(ha);
    const north = sd * Math.cos(la) - cd * Math.sin(la) * Math.cos(ha);
    const east = -cd * Math.sin(ha);
    return [east, up, -north]; // world x, y, z
  };
  const ex = col(0, 0), ey = col(Math.PI / 2, 0), ez = col(0, Math.PI / 2);
  return [ex[0], ey[0], ez[0], ex[1], ey[1], ez[1], ex[2], ey[2], ez[2]];
}

/** Unit direction (world frame, x = E, y = up, −z = N) from elevation/azimuth degrees. */
function dirFromAltAz(altDeg, azDeg) {
  const e = altDeg * D2R, a = azDeg * D2R;
  return [Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)];
}

/** Local hour at which the sun reaches `target` elevation (morning 'am' or afternoon 'pm'). */
function hourForElevation(target, half, o) {
  const base = Object.assign({}, o || {});
  const p = solarPosition(Object.assign({}, base, { hour: 12 }));
  const noon = p.solarNoon;
  const elevAt = (h) => solarPosition(Object.assign({}, base, { hour: h })).elevation;
  const maxE = elevAt(noon);
  if (target >= maxE) return noon;
  // elevation decreases monotonically from noon to midnight (either side)
  let a = noon, b = half === 'am' ? noon - 12 : noon + 12;
  for (let i = 0; i < 50; i++) {
    const m = (a + b) / 2;
    if (elevAt(m) > target) a = m; else b = m;
  }
  return (((a + b) / 2) % 24 + 24) % 24;
}

module.exports = { LAT, LON, TZ, julianDay, dateFromDayOfYear, solarPosition, refraction, localSiderealTime, celestialToHorizontal, equatorialToWorldMatrix, dirFromAltAz, hourForElevation };
