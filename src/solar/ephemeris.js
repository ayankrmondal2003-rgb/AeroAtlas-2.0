// Approximate planet positions for the solar-system overview.
//
// Keplerian elements and their rates per Julian century from E. M. Standish, "Keplerian
// Elements for Approximate Positions of the Major Planets" (JPL Solar System Dynamics,
// table 1, valid 1800-2050 AD). Accuracy is a fraction of a degree in longitude, plenty
// for a not-to-scale overview. Positions are projected onto the ecliptic (inclinations
// of at most 7 degrees are ignored).

const J2000 = 2451545.0;
const DEG = Math.PI / 180;

/** Julian centuries since J2000 for a JS Date (or ms timestamp). */
export function centuriesSinceJ2000(date) {
  const jd = +date / 86400000 + 2440587.5;
  return (jd - J2000) / 36525;
}

// a [AU], e, L mean longitude [deg], Ldot [deg/century], w longitude of perihelion [deg], wdot
const ELEMENTS = {
  mercury: [0.38709927, 0.20563593, 252.2503235, 149472.67411175, 77.45779628, 0.16047689],
  venus: [0.72333566, 0.00677672, 181.9790995, 58517.81538729, 131.60246718, 0.00268329],
  earth: [1.00000261, 0.01671123, 100.46457166, 35999.37244981, 102.93768193, 0.32327364], // Earth-Moon barycentre
  mars: [1.52371034, 0.0933941, -4.55343205, 19140.30268499, -23.94362959, 0.44441088],
  jupiter: [5.202887, 0.04838624, 34.39644051, 3034.74612775, 14.72847983, 0.21252668],
  saturn: [9.53667594, 0.05386179, 49.95424423, 1222.49362201, 92.59887831, -0.41897216],
  uranus: [19.18916464, 0.04725744, 313.23810451, 428.48202785, 170.9542763, 0.40805281],
  neptune: [30.06992276, 0.00859048, -55.12002969, 218.45945325, 44.96476227, -0.32241464],
};

const wrap360 = (d) => ((d % 360) + 360) % 360;

/** Solve Kepler's equation E - e sin E = M (radians). */
export function eccentricAnomaly(M, e) {
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 12; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** Heliocentric ecliptic longitude [deg, 0-360] and distance [AU] of a planet. */
export function heliocentric(id, date) {
  const el = ELEMENTS[id];
  if (!el) throw new Error(`no elements for ${id}`);
  const T = centuriesSinceJ2000(date);
  const [a, e, L0, Ld, w0, wd] = el;
  const L = L0 + Ld * T, w = w0 + wd * T;
  const M = wrap360(L - w) * DEG;
  const E = eccentricAnomaly(M, e);
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return { lon: wrap360(nu / DEG + w), r: a * (1 - e * Math.cos(E)), a, e };
}

/** Geocentric ecliptic longitude of the Moon [deg]: mean longitude plus the main periodic terms (about 0.5 deg). */
export function moonLongitude(date) {
  const d = +date / 86400000 + 2440587.5 - J2000;
  const L = 218.316 + 13.176396 * d; // mean longitude
  const M = 134.963 + 13.064993 * d; // mean anomaly
  const D = 297.85 + 12.190749 * d; // mean elongation
  return wrap360(L + 6.289 * Math.sin(M * DEG) + 1.274 * Math.sin((2 * D - M) * DEG) + 0.658 * Math.sin(2 * D * DEG));
}

export const PLANET_IDS = Object.keys(ELEMENTS);
