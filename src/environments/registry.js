// Environment registry: Mars or Moon. Every mission records body + region.
import { MARS } from './mars.js';
import { MOON } from './moon.js';

const ENVIRONMENTS = Object.freeze({ mars: MARS, moon: MOON });

export const listEnvironments = () => Object.values(ENVIRONMENTS);
export function getEnvironment(id) {
  const env = ENVIRONMENTS[id];
  if (!env) throw Error(`Unknown environment: ${id}`);
  return env;
}

/**
 * Switching body resets everything that only makes sense on the old body: coordinates,
 * waypoints, routes, markers, scenario and playback. Returns the fresh mission state;
 * the caller disposes the old Three.js / canvas resources (see `dispose` hooks).
 */
export function switchEnvironment(state, nextId, regionId = null) {
  const env = getEnvironment(nextId);
  if (state && typeof state.dispose === 'function') state.dispose();
  return {
    body: env.id,
    regionId: regionId ?? env.defaultRegionId,
    waypoints: [],
    route: null,
    markers: [],
    radiationScenarioId: null,
    playback: null,
    weatherVisible: env.weather.available,
    oxygenAvailable: env.oxygenModel.status !== 'unavailable',
  };
}
