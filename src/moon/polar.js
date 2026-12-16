// South-polar stereographic maths for the LOLA site DEMs (PGDA product 78).
//
// The site GeoTIFFs use +proj=stere +lat_0=-90 +lat_ts=-90 +lon_0=0 on a 1737.4 km sphere,
// so the projection is true-scale at the pole: rho = 2 R tan(c / 2), where c is the angular
// distance from the pole. Grid +y points toward longitude 0, +x toward 90°E.

export const MOON_R_M = 1737400;
const D = 180 / Math.PI;

/** Projected metres → selenographic latitude / longitude (degrees, lon in −180..180). */
export function polarStereoInverse(x, y, R = MOON_R_M) {
  const rho = Math.hypot(x, y);
  const c = 2 * Math.atan(rho / (2 * R));
  return { lat: -90 + c * D, lon: rho === 0 ? 0 : Math.atan2(x, y) * D };
}

/** Selenographic latitude / longitude → projected metres. */
export function polarStereoForward(lat, lon, R = MOON_R_M) {
  const c = (90 + lat) / D;
  const rho = 2 * R * Math.tan(c / 2);
  return { x: rho * Math.sin(lon / D), y: rho * Math.cos(lon / D) };
}

/**
 * Highest the Sun can ever get above a flat horizon at this latitude: the colatitude plus
 * the Sun's maximum selenographic latitude (the lunar spin axis is tilted ~1.54° to the
 * ecliptic). Real terrain can still block it.
 */
export const SUBSOLAR_LAT_MAX = 1.54;
export function maxSunElevationDeg(lat) {
  return 90 - Math.abs(lat) + SUBSOLAR_LAT_MAX;
}

/**
 * Sun direction in a TerrainView's world frame (x = grid east, y = up, z = grid south),
 * from an azimuth measured clockwise from grid north (+y) and an elevation, in degrees.
 * Near the pole, the Sun over selenographic longitude L sits at grid azimuth ≈ L.
 */
export function sunVector(azDeg, elDeg) {
  const az = azDeg / D, el = elDeg / D;
  return { x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: -Math.cos(az) * Math.cos(el), azimuth: azDeg, elevation: elDeg };
}

/** World km offsets inside a site tile → projected metres, given the tile centre. */
export function tileToProjected(center, xKm, zKm) {
  return { x: center.x + xKm * 1000, y: center.y - zKm * 1000 };
}
