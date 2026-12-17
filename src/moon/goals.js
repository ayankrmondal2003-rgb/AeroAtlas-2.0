// Moonwalk mission goals: each picks the lander plus the site's suggested stops of some kinds
// (scripts/build_moon_evas.py writes the stops). Node-safe so scripts/test-moon.mjs can test it.
import { suggestedStops } from '../environments/lunarRoute.js';

/** Mission goals, built from each site's suggested stops (scripts/build_moon_evas.py). */
export const MOON_GOALS = [
  { id: 'full', name: 'Full suggested EVA', kinds: null,
    why: 'Every stop picked for this site from NASA data, in one loop.' },
  { id: 'ice', name: 'Ice prospecting · shadow edge', kinds: ['shadow'],
    why: 'Near the poles, ground that never sees the Sun stays cold enough to hold water ice. Walk to the edge of a shadowed area while staying in the light. The edge comes from the LROC photo: a hint, not a measured ice map.' },
  { id: 'geology', name: 'Geology · rough ground', kinds: ['rough'],
    why: 'Blocky, rough ground in the LROC photo often marks rocks thrown out by small impacts, which can bring material up from below the surface.' },
  { id: 'light', name: 'Sunlit high ground', kinds: ['high'],
    why: 'High ground near the pole sees the Sun more often than the lowlands around it: a candidate spot for solar power, and a good lookout.' },
];

/** Stops for a goal on this site: the lander, then the suggested stops of the goal's kinds. */
export function goalStops(manifest, goal) {
  const sg = suggestedStops(manifest);
  if (!sg.length || !goal) return [];
  if (!goal.kinds) return sg;
  const pick = sg.filter((x) => goal.kinds.includes(x.kind));
  return pick.length ? [sg.find((x) => x.kind === 'lander') || sg[0], ...pick] : [];
}
export const sameStops = (a, b) => a.length === b.length && a.length > 0 && a.every((x, i) => x.col === b[i].col && x.row === b[i].row);
