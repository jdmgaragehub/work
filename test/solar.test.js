'use strict';
/** B2: solar + lunar + sidereal maths (src/sim/solar.js, src/sim/lunar.js) against published reference values. */
const test = require('node:test');
const assert = require('node:assert/strict');
const solar = require('../src/sim/solar.js');
const lunar = require('../src/sim/lunar.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);

test('julian day matches Meeus (1957 Oct 4.81 → 2436116.31; J2000 = 2451545.0)', () => {
  near(solar.julianDay(1957, 10, 4.81), 2436116.31, 1e-6);
  near(solar.julianDay(2000, 1, 1.5), 2451545.0, 1e-9);
});

test('Meeus ex. 25.a: 1992 Oct 13 0h — apparent declination −7.78507°, RA 198.38083°', () => {
  const p = solar.solarPosition({ year: 1992, month: 10, day: 13, hour: 0, tz: 0, lon: 0, lat: 0 });
  near(p.declination, -7.78507, 0.01, 'decl');
  near(p.rightAscension, 198.38083, 0.02, 'ra');
});

test('NOAA reference set (5 dates/times) at 25.4° N 68.4° E UTC+5', () => {
  // Reference values from the NOAA Solar Calculator algorithm (ESRL spreadsheet), verified by geometry:
  // noon elevation = 90 − |lat − δ|; declination at the solstices/equinoxes; equation of time extremes.
  const cases = [
    // [y, m, d, hour] → declination, eqTime (min), noon elevation
    { d: [2024, 3, 20, 12.5], decl: 0.0, tolD: 0.45, eot: -7.6, tolE: 0.6 },
    { d: [2024, 6, 21, 12.5], decl: 23.43, tolD: 0.1, eot: -1.8, tolE: 0.6 },
    { d: [2024, 9, 22, 12.5], decl: 0.0, tolD: 0.6, eot: 7.3, tolE: 0.7 },
    { d: [2024, 12, 21, 12.5], decl: -23.44, tolD: 0.1, eot: 1.9, tolE: 0.7 },
    { d: [2024, 2, 11, 12.5], decl: -14.3, tolD: 0.5, eot: -14.2, tolE: 0.3 },
    { d: [2024, 11, 3, 12.5], decl: -15.0, tolD: 0.6, eot: 16.4, tolE: 0.3 },
  ];
  for (const c of cases) {
    const [year, month, day, hour] = c.d;
    const p = solar.solarPosition({ year, month, day, hour });
    near(p.declination, c.decl, c.tolD, `decl ${c.d}`);
    near(p.eqTime, c.eot, c.tolE, `eot ${c.d}`);
    const noon = solar.solarPosition({ year, month, day, hour: p.solarNoon });
    near(noon.elevationGeometric, 90 - Math.abs(solar.LAT - noon.declination), 0.05, `noon elev ${c.d}`);
    near(noon.hourAngle, 0, 0.05, 'hour angle at solar noon');
  }
});

test('sun rises in the east, sets in the west; azimuth 180 at solar noon (lat > decl)', () => {
  const p = solar.solarPosition({ year: 2024, month: 3, day: 20, hour: 12 });
  const rise = solar.solarPosition({ year: 2024, month: 3, day: 20, hour: p.sunrise });
  const set = solar.solarPosition({ year: 2024, month: 3, day: 20, hour: p.sunset });
  near(rise.azimuth, 90, 2, 'sunrise az'); near(set.azimuth, 270, 2, 'sunset az');
  near(rise.elevationGeometric, -0.833, 0.15, 'geometric elevation at sunrise (NOAA 90.833° zenith)');
  const noon = solar.solarPosition({ year: 2024, month: 3, day: 20, hour: p.solarNoon + 1e-4 });
  near(noon.azimuth, 180, 0.5, 'noon az');
  // Day length near 12 h at the equinox (+ ~7 min for refraction/limb).
  near(p.sunset - p.sunrise, 12.12, 0.1, 'day length');
});

test('hourForElevation hits the requested elevation', () => {
  for (const [e, half] of [[20, 'am'], [-1.8, 'am'], [6, 'pm'], [-4.5, 'pm']]) {
    const h = solar.hourForElevation(e, half, { dayOfYear: 105 });
    near(solar.solarPosition({ dayOfYear: 105, hour: h }).elevation, e, 0.01);
    assert.ok(half === 'am' ? h < 12.5 : h > 12.5);
  }
});

test('sidereal: GMST at J2000 = 280.46062°; celestial pole altitude ≈ latitude, azimuth north', () => {
  near(solar.localSiderealTime({ year: 2000, month: 1, day: 1, hour: 12, tz: 0, lon: 0 }), 280.46061837, 1e-6);
  for (const hour of [0, 6.3, 13, 21.7]) {
    const lst = solar.localSiderealTime({ dayOfYear: 105, hour });
    const h = solar.celestialToHorizontal(123, 90, lst, solar.LAT);
    near(h.alt, solar.LAT, 1e-6, 'pole alt');
    const m = solar.equatorialToWorldMatrix(lst, solar.LAT);
    const pole = [m[2], m[5], m[8]]; // image of equatorial z (the north celestial pole)
    near(Math.asin(pole[1]) * 180 / Math.PI, solar.LAT, 1e-6, 'pole alt (matrix)');
    assert.ok(pole[2] < 0 && Math.abs(pole[0]) < 1e-9, 'pole due north (−z)');
    // matrix and the direct formula agree for an arbitrary star
    const ra = 88.79, dec = 7.41, r = ra * Math.PI / 180, d = dec * Math.PI / 180;
    const v = [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)];
    const w = [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
    const hz = solar.celestialToHorizontal(ra, dec, lst, solar.LAT);
    near(Math.asin(w[1]) * 180 / Math.PI, hz.alt, 1e-6, 'star alt');
    const dw = solar.dirFromAltAz(hz.alt, hz.az);
    for (let i = 0; i < 3; i++) near(w[i], dw[i], 1e-9, 'star dir');
  }
});

test('lunar: Meeus ex. 47.a (1992 Apr 12 0h): λ 133.163°, β −3.229°, Δ 368 410 km', () => {
  const jd = solar.julianDay(1992, 4, 12);
  const m = lunar.moonEcliptic(jd);
  near(m.lon, 133.162655, 0.3, 'lon'); near(m.lat, -3.229126, 0.2, 'lat'); near(m.dist, 368409.7, 800, 'dist');
});

test('lunar phase: synodic month 29.53 d; known full and new moons', () => {
  assert.equal(Math.round(lunar.SYNODIC * 100) / 100, 29.53);
  const full = lunar.moonPhase({ year: 2024, month: 4, day: 23, hour: 23.8 - 5 + 5 + 0, tz: 0 }); // 2024-04-23 23:49 UT
  assert.ok(full.illumination > 0.99, 'full ' + full.illumination);
  const nu = lunar.moonPhase({ year: 2024, month: 4, day: 8, hour: 18.35, tz: 0 }); // 2024-04-08 18:21 UT (eclipse)
  assert.ok(nu.illumination < 0.01, 'new ' + nu.illumination);
  const a = lunar.moonPhase({ year: 2025, dayOfYear: 100, hour: 0 }), b = lunar.moonPhase({ year: 2025, dayOfYear: 100, hour: lunar.SYNODIC * 24 });
  near(b.age, a.age, 1e-6, 'mean age repeats each synodic month');
  near(b.illumination, a.illumination, 0.12, 'illumination repeats (true anomaly varies)');
  const wax = lunar.moonPhase({ year: 2024, month: 4, day: 15, hour: 12, tz: 0 });
  assert.ok(wax.waxing && wax.illumination > 0.3 && wax.illumination < 0.7, 'first quarter ~ 50 %');
});

test('lunar position: full moon is opposite the sun (rises near sunset)', () => {
  const o = { year: 2024, month: 4, day: 23, hour: 19 };
  const m = lunar.moonPosition(o), s = solar.solarPosition(o);
  const d = Math.abs(((m.azimuth - s.azimuth + 540) % 360) - 180);
  assert.ok(d > 150, 'moon/sun azimuth separation ' + d);
  assert.ok(Number.isFinite(m.elevation) && m.distanceKm > 350000 && m.distanceKm < 410000);
});
