# AERO ATLAS 2.0 — Project blueprint

**Planetary Mission Intelligence Platform**  
*Plan Smarter. Explore Safer.*

Team 4 LOOPS | Haldia Institute of Technology | 16 December 2026  
Arpan Biswas · Aritra Adak · Aritra Pal · Ayan Kumar Mondal

**Status:** Proposed upgrade specification, not a claim of implementation.  
**Competition:** Business Scope in Space Technology, 19 December 2026, 12:30 PM onwards, Damodar Sangha Club, Konnagar.

- [Existing live application](https://aeroatlas.onrender.com)
- [GitHub repository](https://github.com/ayankrmondal2003-rgb/AeroAtlas)
- Previous challenge: NASA Space Apps 2026 — Interplanetary Survival Guide: Martian Map. The team reports winning its previous hackathon; verify the precise award wording before publishing.
- Eligibility to reuse the award-winning project is pending organiser confirmation.

## 1. Product vision and scope

AeroAtlas helps students, educators and researchers plan, simulate and evaluate planetary surface expeditions. A route that appears short or traversable may still be infeasible when oxygen, energy, time, return reserves or radiation exposure are considered. The product combines those constraints in a common mission workflow.

The upgrade takes the existing Mars simulator toward a collaborative Mars-and-Moon mission planning and training SaaS. Solar Shield is an embedded environmental-risk module, not a separate solar-weather business. The primary customer remains educational institutions; research users are secondary. Operational astronaut navigation is a long-term research aspiration, not a present capability.

**USP hypothesis:** A browser-accessible workflow combining planetary terrain, resource-aware route planning, radiation scenarios, simulated emergencies, shared missions and evidence-based reports. This is a proposed differentiation, not a claim that competitors lack these features.

## 2. Existing product — repository baseline

The GitHub connector retrieved the default `main` branch README, package.json and directory listings on 16 December 2026. The following inventory describes documented capabilities; the live site and individual algorithms were not executed or fully audited.

| Existing subsystem | Documented capabilities | Relevant source location |
|---|---|---|
| Planetary exploration | Mars globe, orbital imagery, descent to Jezero Crater; other sites not yet detailed | `src/orbit/`, `src/main.js`, `src/config.js` |
| Terrain | Crater terrain and approximately 6 × 6 km Marswalk zone; imagery, elevation, slope, contours, thermal proxy, holographic view, Perseverance traverse | `src/terrain/TerrainView.js`, `public/data/` |
| Mission planner | Science goals, stops, custom pins, A* terrain-aware paths, walking and rover modes, return and walkback checks | `src/terrain/Planner.js`, `pathfinding.js`, `eva.js` (under `src/terrain/`) |
| Resource model | Estimated oxygen, metabolic effort, duration, distance and return reserve; editable EVA assumptions | `src/terrain/eva.js` |
| Readiness | Categorised verdict and explanations; not a survival probability | `src/ui/readiness.js`, `src/ui/profile.js` |
| Simulation | EV1 playback, first-person helmet view, suit telemetry and navigation | `src/terrain/FirstPerson.js`, `src/terrain/` |
| EVA Journal | Record actual simulated movement, pause/resume, notes, history, review/replay and PNG report pages; IndexedDB storage | `src/journal/Journal.js`, `model.js`, `route.js`, `storage.js`, `report.js` |
| Mars weather | Archived MEDA sols 70–71, sensor selection, trends, timestamps, missing-data handling | `src/lib/meda.js`, `src/ui/weatherIntelligence.js`, `MEDA_DATA.md` |
| Solar advisory | NASA DONKI WSA-ENLIL CME advisory, cache and retry; currently excluded from readiness verdict | `src/lib/spaceweather.js`, optional `netlify/functions/` |
| Science | Cited mineral interpretation; not confirmed mineral locations across the terrain | `src/ui/mineralScience.js` |
| Android | Capacitor project and sync/open scripts; not evidence of a published app | `android/`, `capacitor.config.json` |

Team notes also describe Safe/Fast/Optimal route suggestions and rock/crater visualisation. Verify the exact route modes and hazard UI in the running build before making those claims in the pitch.

### Existing stack — important correction

The repository is a **Vite + JavaScript ES modules + Three.js** client application, not a required Node/Express web backend. `package.json` lists Three.js ^0.186.1, Vite ^8.3.1, Capacitor ^8.6.2 and Fontsource packages. HTML/CSS, WebGL/GLSL, SVG and Canvas2D support the interface. Python (rasterio, NumPy, Pillow, SciPy) prepares data assets. IndexedDB stores local Journal records. Render hosts the static frontend; optional Netlify functions do not execute on Render static hosting. Node is used for tooling/builds; README recommends Node 22.12+ in the 22 release line.

Existing scientific limitations must be preserved: CTX/HiRISE resampling changes effective resolution; THEMIS thermal imagery is only a surface-property proxy; MEDA is historical, not live weather; radiation context is not a local dosimeter; EVA models are educational approximations.

## 3. Approved upgrade scope

| Upgrade | Status today | Competition scope | Commercial benefit |
|---|---|---|---|
| Solar Shield | New; builds on existing DONKI advisory | P0: radiation scenario and readiness integration | Environmental risk training |
| Lunar terrain integration | New | P0: one real lunar DEM region, route planning | Broader curriculum and research use |
| Multi-user workspace | New | P0: authenticated members, shared saved plans | Institutional licensing |
| Subscription dashboard | New | P0: demo plans, usage and access rules | Recurring revenue model |
| Mission comparison | Extension of planner | P0: side-by-side route metrics | Decision trade-off analysis |
| Unified readiness | Extension | P0: terrain/resources/radiation constraints | Coherent mission decisions |
| Mission dashboard/save/load | Extension; Journal already local | P0 minimum for workspace; richer dashboard P1 | Repeat usage |
| Mission resource budget | Extension | P1: consolidated limits and reserves | Resource efficiency |
| Emergency training | Extension | P1: one interactive radiation scenario | Teaching and assessment |
| PDF mission report | Extension; PNG export already exists | P1: print-to-PDF | Academic documentation |
| Real payments, live co-editing, commercial API | New | P2: after event | Scale and monetisation |

All upgrades remain proposed until implemented and tested. P0 is the desired demo scope, not a guarantee that all items fit the remaining time.

## 4. Proposed architecture

Keep the existing renderer and planner; add adapters and isolated modules rather than rewrite the application.

```mermaid
flowchart TD
  UI[Existing Vite / Three.js UI] --> ENV[Environment registry: Mars or Moon]
  ENV --> TERR[Terrain assets and coordinate adapter]
  TERR --> PLAN[Existing A* planner and EVA model]
  SCEN[Historical or synthetic radiation scenario] --> RISK[Solar Shield exposure model]
  PLAN --> DEC[Unified readiness engine]
  RISK --> DEC
  DEC --> CMP[Route comparison and training]
  CMP --> SNAP[Versioned mission snapshot]
  SNAP --> LOCAL[Existing IndexedDB / local fallback]
  SNAP --> CLOUD[Supabase Auth and Postgres with RLS]
  CLOUD --> WORK[Shared workspace and subscription dashboard]
  SNAP --> REP[Journal / printable report]
  DONKI[Existing DONKI advisory] --> UI
```

Proposed new files (names are recommendations; check existing interfaces before editing):

```text
src/
  environments/registry.js
  environments/mars.js
  environments/moon.js
  lib/radiation.js
  lib/missionSnapshot.js
  lib/supabaseClient.js
  ui/solarShield.js
  ui/missionComparison.js
  ui/missionDashboard.js
  ui/workspace.js
  ui/subscription.js
  training/scenarios.js
  workspace/missionRepository.js
  workspace/permissions.js
public/data/moon/<region-id>/
  terrain.json
  heightmap.png
  imagery.png                 # optional, only if sourced
public/data/radiation/scenarios.json
scripts/build_lunar_data.py
scripts/test-radiation.mjs
scripts/test-environments.mjs
scripts/test-mission-snapshot.mjs
supabase/migrations/          # generate with CLI, do not invent migration filenames
```

Existing integration points: `main.js` and `config.js` for environment switching; `TerrainView.js` for loading region assets; `Planner.js`, `eva.js`, `pathfinding.js` for route and model evaluation; `readiness.js` for verdicts; `Journal.js` and `report.js` for recording and exports. These are repo-informed integration targets, not verified function signatures.

## 5. Solar Shield — radiation-aware mission planning

### Purpose and boundaries

Integrate the impact of solar radiation into surface mission simulation. Retain existing DONKI as a separate advisory. Earth-directed CME data cannot be converted directly into a Mars or lunar surface radiation forecast. Do not build satellite failure, GPS disruption, aurora or power-grid features. No unvalidated AI forecast claims.

### MVP workflow

1. Select a normal, elevated or severe **simulated** radiation scenario, or replay a curated historical event with appropriate units and provenance.
2. Read the planned route duration including science stops and return legs.
3. Compute illustrative exposure for the planned route and show uncertainty/model assumptions.
4. Compare exposure against a configurable training budget, not a certified astronaut limit.
5. Combine the radiation constraint with the existing terrain and resource verdict. If the radiation budget is exceeded, change readiness and suggest comparing shorter routes or returning to a designated scenario shelter.
6. Save the scenario, budget, data provenance, result and model version with the mission.

### Model contract

Use absorbed dose consistently in microgray (µGy). A constant-rate example uses `dose_uGy = sum(rate_uGy_per_hour * segment_hours * shielding_factor)`; for time-varying input integrate across interval boundaries. Shielding factor is a configurable educational assumption, not verified habitat performance. Do not equate µGy and µSv or infer biological risk without a justified radiation quality model. Unknown dose remains unknown rather than zero.

```js
// Proposed pure function; synthetic example only.
export function estimateDose(segments, doseRate) {
  if (!Number.isFinite(doseRate) || doseRate < 0) return null;
  let total = 0;
  for (const s of segments) {
    if (!Number.isFinite(s.hours) || s.hours < 0 ||
        !Number.isFinite(s.shieldingFactor) ||
        s.shieldingFactor < 0 || s.shieldingFactor > 1) return null;
    total += doseRate * s.hours * s.shieldingFactor;
  }
  return total;
}
```

Illustrative scenario: an unshielded 2-hour route at a synthetic 100 µGy/hour yields 200 µGy; at 500 µGy/hour it yields 1,000 µGy. If the training budget is 600 µGy, the second scenario fails the radiation constraint. These are invented teaching inputs, not measured Mars rates or safety thresholds.

Data candidates: [NASA DONKI](https://kauai.ccmc.gsfc.nasa.gov/DONKI/), [NASA PDS](https://pds.nasa.gov/) for MSL/RAD archives and [NASA LRO science data](https://science.nasa.gov/mission/lro/science-and-data/) for CRaTER context. Verify product metadata, observation location, dose quantity, units and redistribution terms before adding a historical scenario. Orbital measurements must not be presented as surface dosimetry.

**Acceptance:** identical route produces different training verdicts when scenario changes; missing data is shown; existing resource failures cannot be overridden; replay works without internet using bundled synthetic scenarios.

## 6. Lunar terrain integration

### Purpose

Expand the same mission workflow to the Moon, not a separate mapping business. Select one south-polar region with real elevation data rather than attempting global high-resolution coverage.

### Data and pipeline

- Source: [NASA GSFC lunar south pole LOLA DEM products](https://pgda.gsfc.nasa.gov/products/90), [PDS LOLA archive](https://pds-geosciences.wustl.edu/missions/lro/lola.htm), [LOLA Data Node](https://imbrium.mit.edu/).
- Choose a small region using a published DEM. Crop the GeoTIFF in its projected coordinate system; south polar stereographic coordinates are in metres. Record the reference frame, bounds and native cell size.
- Use rasterio/GDAL to crop, handle nodata and resample into the existing asset-loader format. Prefer a compact 16-bit heightmap or equivalent loss-controlled format; preserve elevation offset/scale. Derive slopes from true horizontal spacing and elevation differences.
- If imagery is unavailable, use a clearly labelled elevation-shaded mesh, not Mars textures. Add source-backed LROC imagery later.
- Keep a manifest with source URL, product ID, attribution, geographic bounds, CRS, vertical units, native and output resolutions, nodata and checksum.

### Environment registry

| Parameter | Mars | Moon |
|---|---|---|
| Surface gravity (approx.) | 3.71 m/s² | 1.62 m/s² |
| Atmosphere | Thin CO₂-rich atmosphere | Extremely tenuous exosphere |
| MVP terrain | Existing Jezero | One LOLA-derived patch |
| Weather | Existing archived MEDA | Not applicable; hide MEDA |
| Radiation | Mars-specific scenario | Separate lunar scenario |
| Metabolic / oxygen model | Existing educational model | Clearly labelled provisional model or unavailable until calibrated |

Do not scale oxygen consumption by gravity alone. Suit loads, gait, work and thermal factors need separate assumptions. Disable unsupported lunar calculations instead of silently reusing Mars constants. Shelter/base coordinates are fictional training inputs.

Switching environments must reset incompatible coordinates, paths, markers, terrain textures, scenario settings and playback; dispose old Three.js resources. Persist body and region identifiers in every mission.

**Acceptance:** user selects Moon, loads actual sourced terrain, places stops, calculates a terrain-aware route with correct scale, switches back to Mars without regressions. Unsupported lunar metrics remain visibly unavailable.

## 7. Mission comparison and unified readiness

Reuse existing planner outputs. Evaluate candidate routes with the same starting point, waypoints, vehicle mode, model version and budgets. If named route modes are not already available, generate alternatives by adjusting distance and slope cost weights; avoid advertising them until tested.

| Metric | Display / calculation |
|---|---|
| Distance | Route length in metres or km, consistently scaled |
| Duration | Travel + stops + return, minutes |
| Oxygen | Existing estimate and remaining reserve, with units |
| Energy | Existing model output and assumptions |
| Terrain | Maximum/representative slope and traversability flags |
| Radiation | Solar Shield dose estimate and training budget |
| Verdict | READY / CAUTION / NO-GO / UNKNOWN with reasons |

Never average hard failures away. A failing return reserve or other hard constraint makes a mission NO-GO under the selected training rules. Missing required data yields UNKNOWN unless another known hard failure already establishes NO-GO. CAUTION applies to configured warning margins. Preserve the original verdict and show the new environmental constraint separately for the demo.

Resource budget panel should show capacity, estimated consumption, return requirement and remaining margin; do not estimate real monetary Mars mission costs. Optional user-defined financial assumptions can be added later and labelled illustrative.

**Acceptance:** comparison uses consistent units and assumptions; no feasible route is labelled safe by default; scenario changes recalculate all affected candidates; saved results retain model version.

## 8. Mission planning dashboard and persistence

Allow create, name, save, reopen, duplicate and archive mission plans. Keep planned routes distinct from recorded Journal tracks. A saved plan is not a completed mission. Existing IndexedDB Journal must remain compatible and local unless explicitly shared.

Suggested snapshot contract:

```json
{
  "schemaVersion": 1,
  "modelVersion": "2.0-demo",
  "title": "Jezero training mission",
  "body": "mars",
  "regionId": "jezero-marswalk",
  "terrainVersion": "manifest-version",
  "waypoints": [],
  "assumptions": {},
  "radiationScenario": {"id": "synthetic-elevated", "sourceType": "synthetic"},
  "routeCandidates": [],
  "verdict": {"status": "UNKNOWN", "reasons": []}
}
```

Validate required fields and units; limit JSON size and point count; maintain schema migrations. Keep guest local save available and allow a signed-in user to explicitly upload a plan into a workspace. Do not automatically upload local history.

## 9. Multi-user workspace (required)

### MVP user journey

Sign in → open institutional workspace → save a mission → another authorised member signs in on a second browser → sees shared plan → duplicates or edits according to role. No live co-editing required. For the competition, pre-create two test users and one workspace; invitation automation is optional if it threatens stability.

### Proposed stack

Supabase Auth + Postgres + `@supabase/supabase-js` with Vite; no Express rewrite. Supabase Storage optional for private exported reports. Use current SDK docs, pin tested package version, commit lockfile. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; browser values are public by design. Never expose a service-role/secret key or NASA private key in frontend environment variables.

### Database design

| Table | Core fields |
|---|---|
| `profiles` | `id` (auth user PK), `display_name` |
| `workspaces` | `id`, `name`, `created_by`, `created_at` |
| `workspace_members` | `workspace_id`, `user_id`, `role`, composite PK |
| `missions` | `id`, `workspace_id`, `created_by`, `title`, `snapshot` JSONB, `revision`, timestamps |
| `subscriptions` | `workspace_id` or separate individual account key, `plan`, `status`, `period_end`, `is_demo` |
| `usage_events` (optional) | `workspace_id`, `user_id`, `event_type`, timestamp, idempotency key |

Use foreign keys, constrained roles (`owner`, `instructor`, `member`, `viewer`), timestamps and indexes on membership and mission workspace keys. Prefer separate personal workspaces to avoid nullable ownership complexity. Account deletion and workspace ownership transfer need defined rules before production.

### Access rules

Enable row-level security on all exposed tables and explicitly check Data API grants. Authenticated users can read only their own profile and authorised workspace data. Owners manage membership; instructors can manage training plans; members can create/edit their own plans and read shared plans; viewers read only. Keep membership and billing changes privileged. Prevent users from changing ownership, workspace IDs or their own roles through arbitrary updates. Use both USING and WITH CHECK policies, with column privileges or narrowly scoped operations for immutable fields. Test membership policies for recursion; if a helper needs SECURITY DEFINER, put it in a non-exposed schema, restrict grants and search path, and validate caller identity. Prefer invoker functions where possible.

Create workspace + first membership atomically via a vetted server-side operation, or seed them for the demo. Use revision-based optimistic concurrency and a conflict message rather than overwriting another user's edits. Never rely on frontend UI hiding as authorisation. Store reports privately and scope access to workspace membership.

**Acceptance:** two members share a mission across browsers; outsider cannot read by guessed ID; viewer cannot edit; member cannot promote themselves or change subscription; log out clears cached private content. If auth fails on event day, use a clearly labelled local demonstration, not fake cloud collaboration.

## 10. Subscription dashboard (required)

| Plan | Price hypothesis | Proposed access |
|---|---:|---|
| Explorer | ₹0 | Basic Mars exploration and limited basic planning |
| Pro | ₹299/month | Moon, Solar Shield, advanced comparison, saved missions, reports |
| Institutional | ₹49,999/year | Pro features, shared workspace, training and instructor tools |

Pricing is unvalidated, not actual customer revenue. Show current plan, demo status, renewal date (only if applicable), active seats, mission usage, entitlement list and upgrade enquiry. Institutional seat and usage limits should be defined as pilot hypotheses rather than advertised as established commitments.

Implement a central entitlement map (`plan -> features`) and a dashboard reading server-managed plan records. Use server/database enforcement for protected cloud operations and quotas; static frontend feature gates are UX demonstrations, not secure paid-content protection. Do not allow browser writes to subscription status. Pre-seed demo tiers; display **Demo — no payment collected**. Upgrade button opens a pilot enquiry or explicitly labelled preview. Do not collect card details.

Future: payment provider checkout, verified server-side webhooks, idempotent subscription updates, invoices, cancellation, taxes and quota metering. Not required for this competition.

**Acceptance:** dashboard reflects assigned demo plan; guest/member cannot grant themselves paid privileges; institutional user can access workspace; no fake invoices or payments.

## 11. Emergency training and reports

Use the existing Marswalk and Journal playback. An instructor selects a fictional mission with an event trigger based on simulated elapsed time. When radiation increases, pause or warn, recompute remaining exposure and resource margins, and offer return to a designated shelter if a feasible route exists. If none exists, report no feasible route under model assumptions. Avoid presenting the simulator as operational safety advice.

Record scenario ID, time, decision, original vs revised route, exposure estimate, return feasibility and outcome. Assessment can compare choices against transparent learning objectives rather than a fabricated survival probability.

Extend existing PNG report generation with a print-friendly HTML layout and browser Save as PDF. Include mission title, body/region, plan vs actual distinction, route comparison, assumptions, resource budgets, radiation source type, uncertainties, decision reasons, date and model version. Add attribution and a non-operational disclaimer. Do not present missing telemetry as zero. Keep PDF export P1 after core flow works.

## 12. Deployment and testing plan

Preserve `main` and the currently deployed working version. Create a feature/integration branch, merge small reviewed changes, and use a separate preview deployment. Keep existing guest path operational even without cloud environment variables. Static hosting should call Supabase directly under RLS; any secret-bearing integrations require a real server-side runtime. Do not assume Netlify functions work on Render static hosting.

```bash
npm ci
npm run dev
node --test scripts/test-meda.mjs scripts/test-spaceweather.mjs scripts/test-readiness.mjs scripts/test-journal.mjs
npm run build
npm run preview -- --host 127.0.0.1 --port 4175
```

Run existing browser tests where Chromium/Playwright are configured. Add tests for radiation arithmetic, null/invalid inputs, hard failures, environment switch cleanup, coordinate scaling, mission snapshot round-trip, role isolation, subscription privilege escalation and offline fallback. Test low graphics preset and a second browser account. Do not claim a test has passed until actually run.

## 13. Competition delivery — 16–19 December

| Time | Workstream / exit criteria |
|---|---|
| 16 Dec evening | Confirm eligibility; freeze baseline, inspect source interfaces, agree snapshot and environment contracts, download lunar DEM crop, create demo backend if available |
| 17 Dec | Parallel work on Solar Shield + readiness; lunar terrain adapter; workspace/auth/save; comparison/dashboard |
| 18 Dec morning | Integrate modules; verify two-account access, Mars/Moon switching and readiness scenario |
| 18 Dec afternoon | Add training/report only if stable; prepare slides, capture screenshots and offline video |
| 18 Dec evening | Freeze demo build, run regression tests, rehearse pitch and Q&A |
| 19 Dec before event | Check local copy, projector, connectivity, accounts and backup presentation |

Suggested responsibilities (adjust to team strengths): Arpan — Solar Shield and readiness; Aritra Adak — lunar environment; Aritra Pal — workspace/auth/storage; Ayan — subscription, comparison, integration, business pitch. Every member tests integration and contributes to rehearsal.

**Cut rule:** retain all approved features in the product roadmap, but show only working features as implemented. If lunar data is not ready, show a clearly labelled prototype preview with no fabricated NASA terrain. If cloud security is incomplete, show a workspace mock-up rather than exposing unsafe shared data. Drop PDF and extra polish first. Do not risk the existing working Mars demo.

### Demo narrative (one connected workflow)

Create Mars plan → compare routes → trigger Solar Shield scenario → observe readiness change → choose a feasible return → save to workspace → second user opens it → switch to lunar environment → show subscription entitlement and institutional use → optional report. Keep backup video and local build ready.

## 14. Business plan and judge-facing strategy

- Beachhead: university faculty, engineering departments, space clubs and specialised space education providers; buyer is institution/faculty coordinator, users are students. Start with a structured planetary mission lab, not real astronaut operations.
- Validate with faculty interviews, pilot sessions and paid-pilot enquiries. Track activation, completed missions, repeat usage, pilot conversion, renewal intent and support hours. Do not call a pilot enquiry a paying customer.
- Revenue: annual institutional licences first, individual Pro subscriptions second, custom training workshops later. Research collaborations and enterprise/API licences follow validated demand.
- Illustrative annual revenue scenario (not forecast): 5 institutional licences × ₹49,999 = ₹249,995; 50 Pro subscribers × ₹299 × 12 = ₹179,400; total ₹429,395 before taxes, fees, churn and expenses. Assumes full-year paid subscriptions; no customers are asserted.
- Cost categories: static hosting/CDN, database/auth, storage and egress, dataset processing, engineering, onboarding/support, payment fees, taxes and validation. Obtain actual quotes and measure per-active-user costs before projecting margins.
- TAM/SAM/SOM: count eligible institutions using official education statistics; filter for relevant courses, geography and purchasing ability; model obtainable customers using actual pilot funnel and team capacity. Do not substitute the entire space economy for the addressable market. No measured market size is claimed here.
- Competitive research targets: JMARS, NASA Moon Trek/Mars Trek and other planetary GIS/simulation systems. Compare real workflows and documented licences before making superiority claims. Public scientific datasets are not a proprietary moat; reusable training workflows, validated model assumptions, institutional collaboration and customer relationships could form differentiation.
- Sustainability: reuse prepared assets, cache immutable terrain, load one region at a time, use lower rendering presets, limit cloud writes and storage, preserve source provenance and measure resource use. No unmeasured environmental savings claims.
- Growth: educational pilots → institutional subscriptions → research collaboration → additional lunar/Mars regions and robust models → enterprise integrations and API after validation.

### Pitch positioning for returning judges

AeroAtlas 1.0 demonstrated terrain-aware Mars exploration. AeroAtlas 2.0 extends the same mission planning problem to environmental constraints, lunar terrain, structured training and institutional collaboration. It is product development, not unrelated diversification. Keep the existing name, disclose reused code and show a clear before/after demo. The subscription dashboard demonstrates a monetisation hypothesis, not existing commercial traction.

Suggested slide flow: problem → initial buyer → existing prototype → new integrated workflow → live demo → differentiation → business model → customer validation → growth and costs → sustainability → team/ask. Confirm presentation limits with organisers.

## 15. Out of scope and open decisions

Exclude independent Earth solar weather business, satellite damage prediction, GPS/power-grid alerts, aurora maps, unvalidated AI forecasting and real astronaut safety certification. Defer global lunar coverage, live co-editing, payment gateway, commercial API and precise monetary mission costing. Keep multi-user workspace, lunar integration and subscription dashboard explicitly in the approved scope.

Pending: reuse eligibility, pitch duration, slide limits, judging criteria, internet/projector access, software-only prototype approval, lunar product selection, verified radiation archive, faculty pricing feedback, backend configuration and actual code-interface audit.

## 16. References and verification notes

Repository sources retrieved via GitHub:
- [README.md](https://github.com/ayankrmondal2003-rgb/AeroAtlas/blob/main/README.md)
- [package.json](https://github.com/ayankrmondal2003-rgb/AeroAtlas/blob/main/package.json)
- [Terrain modules](https://github.com/ayankrmondal2003-rgb/AeroAtlas/tree/main/src/terrain), [UI modules](https://github.com/ayankrmondal2003-rgb/AeroAtlas/tree/main/src/ui), [Journal modules](https://github.com/ayankrmondal2003-rgb/AeroAtlas/tree/main/src/journal), [library modules](https://github.com/ayankrmondal2003-rgb/AeroAtlas/tree/main/src/lib), [tests/scripts](https://github.com/ayankrmondal2003-rgb/AeroAtlas/tree/main/scripts)

External technical references:
- [NASA GSFC LOLA south pole products](https://pgda.gsfc.nasa.gov/products/90)
- [LRO LOLA PDS archive](https://pds-geosciences.wustl.edu/missions/lro/lola.htm)
- [NASA LRO science and data](https://science.nasa.gov/mission/lro/science-and-data/)
- [Supabase JavaScript installation](https://supabase.com/docs/reference/javascript/installing)
- [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase secure data](https://supabase.com/docs/guides/database/secure-data)

The separate Solar Storm project repository was not provided, so exact code reuse is unverified. Supabase is a proposed architecture; no project, database or payment system was provisioned. The changelog URL could not be retrieved during preparation; verify current SDK and platform changes before implementation. No live deployment, regression tests, scientific calibration or customer research was completed as part of this document. File paths for proposed modules are suggestions, not existing files. This specification does not change the GitHub repository.
