# AERO ATLAS

## Explore the planets. Plan the EVA. Understand the cost of every step.

**Planet Exploration Platform & EVA Survival Planning System — Team 4 Loops**

### [Launch Aero Atlas — Live Demo](https://aero-atlas.pages.dev)

Aero Atlas connects planetary exploration, terrain analysis, mission planning and simulated surface operations in one browser application and Android app. Start in the solar system, pick Mars or the Moon, descend to Jezero Crater or a lunar south-pole site, inspect the terrain, plan an expedition, then follow the astronaut from above or walk it yourself through a first-person helmet view. A narrated Story Mode tours all of it for school students in English, Hindi and Bengali.

Presented at the Anibotix Space Tech Summit & Business Pitch Challenge (19 December 2026, Kolkata). It grew out of the team's NASA Space Apps 2026 project for the *Interplanetary Survival Guide: Martian Map* challenge. This is an independent educational prototype, not a certified operational tool or an agency endorsement.

## Short description

Aero Atlas is a browser-based planet exploration and EVA planning platform by Team 4 Loops. It opens on the whole solar system; Mars and the Moon can be explored on NASA-derived 3D terrain (HiRISE at Jezero, LOLA and LROC at the lunar south pole), with route planning, first-person moonwalks and Mars walks, archived MEDA weather, a narrated Story Mode with a quiz, and mission journals that show how terrain, time and resources shape a simulated expedition.

See [PROJECT_DESCRIPTION.md](PROJECT_DESCRIPTION.md) for a separate reusable description.

## Team 4 Loops

- **Arpan Biswas**
- **Ayan Kumar Mondal**
- **Aritra Adak**
- **Aritra Pal**

## Contents

- [Objective and problem](#objective-and-problem)
- [Our differentiator](#our-differentiator)
- [Current feature guide](#current-feature-guide)
- [Architecture](#architecture)
- [System flow](#system-flow)
- [Technology stack](#technology-stack)
- [Scientific interpretation and limitations](#scientific-interpretation-and-limitations)
- [Screenshot walkthrough](#screenshot-walkthrough)
- [Run locally](#run-locally)
- [Deployment](#deployment)
- [Android app](#android-app)
- [Data preparation](#data-preparation)
- [Testing](#testing)
- [Controls and suggested walkthrough](#controls-and-suggested-walkthrough)
- [Repository structure](#repository-structure)
- [Future work](#future-work)
- [Development tools](#development-tools)
- [Credits and license](#credits-and-license)

## Objective and problem

A scientifically interesting destination is not automatically a feasible EVA target. A straight line on a map cannot explain climbing effort, oxygen consumption, science-stop duration or the reserve required to return home. Scientific datasets also operate at different scales and observation dates.

Our objective is to make those relationships visible and understandable. Aero Atlas connects planetary context with local terrain, uses explicit assumptions to estimate an expedition's resource budget, and lets users revise and experience their plan. Students, educators, space enthusiasts and developers can explore the tradeoffs without needing a specialized desktop GIS installation, on a laptop or on a phone.

## Our differentiator

The project brings several capabilities into one connected learning workflow. These are design strengths, not claims of exclusive features across all planetary software.

| Capability | User benefit |
| --- | --- |
| Solar system → planet → site → helmet | Keep geographic context while changing scale, on Mars and on the Moon. |
| Terrain-aware and oxygen-aware routing | Compare resource cost and return feasibility, not just distance. |
| Editable EVA assumptions | Understand why a route changes from ready to caution or no-go. |
| Return and rover walkback checks | Evaluate getting home as well as reaching a destination. |
| Recorded movement versus planned route | Review what the simulated astronaut actually did. |
| Narrated Story Mode in three languages | Students follow a guided tour in English, Hindi or Bengali, then take a quiz. |
| Scientific provenance and missing-data labels | Distinguish evidence, interpretation and unavailable readings. |
| Separate MEDA and DONKI panels | Keep archived surface measurements separate from solar advisories. |
| Works without an account | Explore and plan as a guest; school sign-in and cloud saving are optional. |

## Current feature guide

### Solar system

The app opens on the Sun and its eight planets, placed where they are on the date shown (JPL approximate Keplerian elements; the Moon from its mean longitude). Sizes and distances are compressed so everything fits on one screen. Time can be paused or sped up, and orbits toggled. Mars and the Moon are the two explorable worlds: tap one, then zoom in.

### Mars: exploration and terrain

The globe displays mission-derived imagery and orbital layers. Jezero is the detailed unlocked destination; other landing sites are future expansion points. Crater terrain provides regional context, while the approximately 6 × 6 km Marswalk zone supports local route planning. Available views include imagery, elevation, slope hazard, thermal context, contours, holographic styling and the bundled Perseverance traverse.

### Mars: planning and surface simulation

Choose a science goal, add stops or drop a custom pin. The planner computes terrain-aware routes with A* and estimates distance, time, metabolic effort, oxygen and return constraints. It supports walking and rover travel with walkback limits. The readiness gauge presents categories, not a survival probability. The profile relates elevation changes to distance; playback advances EV1 and shows wrist telemetry.

Helmet view connects eye-level terrain exploration with simulated suit oxygen, metabolic power, burn rate, navigation and time progression. The proposed crew landing zone is a scenario assumption, not an existing human base.

### The Moon

The Moon globe uses the NASA SVS CGI Moon Kit maps. Four regions at the lunar south pole are mapped at 5 m per pixel from LOLA elevation, with LROC NAC photo mosaics: Connecting Ridge, Shackleton Rim, Nobile Rim 1 and de Gerlache Rim. Tap an outlined square to land.

On a site, the **Moonwalk planner** suggests an EVA picked from NASA data, finds the gentlest-slope route with the same A* solver as the Marswalk, and reports distance, time, slope and mission readiness. The Sun's direction and elevation can be set, or switched to the real polar Sun. A first-person moonwalk walks the DEM at eye height under a black sky with the Earth on the horizon. Suit oxygen uses the Marswalk's educational model scaled to lunar gravity and is labelled educational wherever it is shown. A Moon Journal records walks as on Mars.

### Story Mode

**★ STORY MODE** starts a narrated, captioned tour by the guide Nova in four chapters: Our Solar System, The Moon, Mars, and a five-question Final Quiz. Narration and captions are available in English, Hindi and Bengali. Pre-recorded neural-voice clips play first, so every device hears the same voice, offline too; lines without a clip fall back to the browser's own voice. The scene is the live app, so students can drag and zoom at any time, and "your turn" steps wait for them. Chapter 1 is free on every plan; the full tour is part of the Institutional plan.

### Mission Ops, Solar Shield and plans

**Mission Ops** compares candidate routes side by side (distance, duration, oxygen, reserve, slope, radiation and readiness), lists saved missions, manages the workspace, shows the plan and usage, and builds a printable mission report. **Solar Shield** sets the radiation scenario, training budget and shielding assumption, estimates exposure for the planned route and runs an emergency-training event during EVA playback.

Plans are Explorer (free), Pro and Institutional. In guest mode the plan is only a local preview of what each plan shows; it is not an entitlement, and no payment is collected anywhere in the app.

### Accounts and school sign-in

Exploring needs no account. Optional sign-in saves missions to a team or school workspace with roles (owner, instructor, member, viewer). The backend is chosen when the site is built: Firebase, Supabase, or SSOJet for school single sign-on, where each school is its own SSOJet tenant and staff and students sign in with their school's Google or Microsoft account. SSOJet secrets stay on the server; the browser only holds an encrypted session cookie. See [docs/SSOJET.md](docs/SSOJET.md).

### EVA Journal

Start recording from the Journal while in helmet view or EV1 playback. Record actual simulated movement, pause/resume, add categorized notes, review saved history and export PNG report pages. IndexedDB stores history in the current browser and origin. Clearing site data can erase missions; there is no automatic cloud backup in guest mode.

Recorded and planned routes are separate. Missing telemetry remains unavailable. Oxygen summaries use comparable readings within sessions and identify partial coverage instead of counting refills or resets as consumption. Journal recording differs from the footer REC screen-capture control.

### Archived MEDA weather

**JEZERO WEATHER · MEDA** opens from Data layers and the planner. Archived sols 70 and 71 contain temperature, pressure, relative humidity over ice and wind observations. The drawer provides sensor selection, interval selection, timestamps, five-minute trend summaries, quality exclusions and scientific provenance.

MEDA is not live weather, a forecast or a terrain-wide environmental map. Missing observations stay missing. The archive's observation sol is separate from the simulated mission clock and does not change the EVA calculation.

### DONKI solar advisory

NASA DONKI provides a separate WSA-ENLIL CME advisory. It is not the source of MEDA measurements. Unavailable responses are not interpreted as no solar activity. Caching, cooldowns and manual retry avoid bypassing rate limits. The advisory is excluded from the EVA verdict.

### Mineral Science

The cited reading panel distinguishes orbital and rover evidence about carbonates, olivine and water alteration. It does not place unverified mineral catalogue records on the terrain or claim confirmed sampling sites throughout the zone.

### Phones and tablets

On small screens the side panels become bottom sheets opened from a one-row button bar, tables reflow to fit, and map labels stay on screen. Held sideways, the panels move to the side. The helmet views have two-thumb joysticks.

## Architecture

The core is a client-side JavaScript application built by Vite. Three.js renders the scene; HTML/CSS provides the HUD. Prepared scientific assets and story narration are served statically. Cloudflare Pages Functions run the optional SSOJet sign-in and workspace API; an optional Netlify function supports the DONKI proxy. Neither is required for exploration, MEDA archive access, Story Mode or local Journal storage.

```mermaid
flowchart TB
  Sources[Mission imagery, elevation and MEDA products] --> Pipeline[Python terrain pipeline and Node archive builder]
  Pipeline --> Assets[public/data: images, heightmaps, metadata, JSON and narration]
  Assets --> Loader[Asset loading and validation]
  Loader --> App[Application controller]
  App --> Solar[SolarView]
  Solar --> Globe[Mars OrbitView]
  Solar --> Moon[MoonWorld: globe and LOLA sites]
  App --> Globe
  App --> Terrain[Crater and Marswalk TerrainView]
  Terrain --> Planner[A-star routing and EVA model]
  Moon --> MoonPlanner[Moonwalk planner and lunar O2 model]
  Planner --> Playback[EV1 playback]
  Terrain --> Helmet[First-person exploration]
  Moon --> Helmet
  Playback --> Journal[Journal recorder and review]
  Helmet --> Journal
  Journal --> DB[(IndexedDB)]
  Journal --> Report[Canvas2D PNG export]
  App --> HUD[HUD and science panels]
  App --> Story[Story Mode tour and quiz]
  Story --> HUD
  Planner --> Ops[Mission Ops and Solar Shield]
  MoonPlanner --> Ops
  Ops --> HUD
  Assets --> MEDA[Archived MEDA client]
  MEDA --> HUD
  NASA[NASA DONKI] --> Proxy[Optional serverless proxy]
  Proxy --> Cache[Advisory client and cache]
  NASA --> Cache
  Cache --> HUD
  Ops --> Backend[Optional backend: Firebase, Supabase or SSOJet]
  Backend --> Functions[Cloudflare Pages Functions]
  Functions --> KV[(Workers KV)]
```

| Subsystem | Responsibility |
| --- | --- |
| `src/main.js`, `src/config.js` | Application lifecycle, view transitions and feature configuration. |
| `src/core/` | Assets, graphics quality, transitions and presentation coordination. |
| `src/solar/` | Solar system view and planet positions. |
| `src/orbit/` | Mars planet rendering, orbital overlays and shaders. |
| `src/terrain/` | Terrain meshes, pins, pathfinding, EVA budgeting and helmet view. |
| `src/moon/` | Moon globe, LOLA sites, Moonwalk planner, moonwalk and Moon Journal. |
| `src/story/` | Story Mode script in three languages, tour engine and quiz. |
| `src/environments/`, `src/data/`, `src/training/` | Mars and Moon parameters, places, geology, radiation and training scenarios. |
| `src/ui/` | HUD, controls, profiles, readiness, Mission Ops, Solar Shield and science drawers. |
| `src/lib/` | Geography, Mars time, MEDA, DONKI, radiation, readiness and backend adapters. |
| `src/workspace/` | Plans, permissions and mission repositories. |
| `src/journal/` | Recording state, storage, replay and report composition. |
| `server/`, `functions/` | SSOJet sign-in and workspace API, run as Cloudflare Pages Functions. |
| `scripts/` | Scientific-data preparation, story narration and regression tests. |
| `netlify/functions/` | Optional server-side DONKI integration. |
| `android/` | Capacitor Android app built from the same web code. |

## System flow

```mermaid
flowchart TD
  Open[Open Aero Atlas] --> SolarSys[Explore the solar system]
  SolarSys --> Globe[Explore the Mars globe]
  SolarSys --> MoonGlobe[Explore the Moon globe]
  SolarSys --> Story[Start Story Mode]
  Story --> Chapters[Narrated chapters: Solar System, Moon, Mars]
  Chapters --> Quiz[Final quiz]
  Globe --> Crater[Descend to Jezero]
  Crater --> Layers[Inspect layers, landmarks and science]
  Layers --> Site[Enter Marswalk zone]
  MoonGlobe --> MoonSite[Land on a south-pole site]
  MoonSite --> Goal
  Site --> Goal[Choose mission goal and assumptions]
  Goal --> Budget[Compute route and resource budget]
  Budget --> Review{Revise the plan?}
  Review -->|Yes| Goal
  Review -->|No| Walk[Run EV1 or enter helmet view]
  Walk --> Record[Record movement and add notes]
  Record --> Save[End and save mission]
  Save --> History[Review history and replay]
  History --> Export[Export mission report]
  Layers --> Weather[Inspect archived MEDA weather]
  Site --> Weather
```

Scientific observations provide context, editable assumptions produce modeled plans, and simulation samples produce recorded missions. These are separate data streams. The Journal does not turn a planned route into completed movement, and the weather drawer does not turn a historical rover sol into the current mission time.

## Technology stack

| Technology | Purpose |
| --- | --- |
| JavaScript ES modules | Application and simulation logic. |
| Three.js / WebGL / GLSL | Planets, terrain, cameras, paths and graphical overlays. |
| HTML and CSS | Responsive HUD, controls, panels and dialogs. |
| SVG | Charts and profiles. |
| Canvas2D | Report composition and PNG export. |
| Vite and Node.js | Development server, production build and data tooling. |
| Python, rasterio, NumPy, Pillow, SciPy | Prepare geospatial assets for browser delivery. |
| IndexedDB | Local mission history and persistence. |
| Fetch, AbortController and browser storage | Data retrieval, cancellation and caching. |
| Web Speech API and pre-recorded neural-voice MP3s | Story Mode narration in English, Hindi and Bengali. |
| Firebase, Supabase or SSOJet (optional) | Sign-in, school single sign-on and cloud mission storage. |
| Cloudflare Pages, Pages Functions and Workers KV | Hosts the live site and runs the optional sign-in and workspace API. |
| Netlify Functions | Optional NASA request proxy. |
| Capacitor 8 / Android | Native Android app using the compiled web app. |
| GitHub Actions | Tests and deploys the site, and builds the Android APK, on every push to `main`. |
| Node test runner / Playwright | Unit and browser regression scripts. |
| Fontsource | Rajdhani, Orbitron and JetBrains Mono fonts. |

Exploring needs no account: school sign-in (SSOJet) and cloud mission storage are optional.

## Scientific interpretation and limitations

- CTX supplies crater-scale imagery and elevation; HiRISE supplies higher-resolution local products. Source resolution is not identical to the browser mesh or texture resolution after resampling.
- The solar system is not to scale: sizes and distances are compressed, and spin is sped up. Positions come from approximate orbital elements.
- Lunar sites use LOLA 5 m elevation and LROC NAC photos. The default "survey light" is not the real polar Sun; the real Sun is never higher than a few degrees there, and the panel says so.
- Lunar suit oxygen is an educational adaptation of the Marswalk model to lunar gravity, not an operational consumable estimate.
- THEMIS night infrared is a surface-property proxy, not a direct bearing-strength measurement.
- MEDA sols 70–71 are historical observations, with different sensor coverage and explicit gaps.
- DONKI is optional and may be rate-limited; it does not alter the readiness verdict.
- The metabolic model adapts published relationships using explicit suit and Mars-gravity assumptions. It is not certified for real astronaut operations.
- Radiation uses reference scenarios rather than a live Jezero or lunar dosimeter.
- The mineral panel provides cited interpretation, not a verified map of arbitrary sample locations.
- Browser history is local; device performance and browser capabilities affect the experience.

## Screenshot walkthrough

These screenshots are captures of the running application. The Mars set was taken on 15 November 2026; the solar system, Moon, Story Mode, Mission Ops and phone views on 18 December 2026. Readings and verdicts reflect the selected route, time and settings in each capture.

### Solar system

![Solar system](docs/screenshots/team-4-loops/13-solar-system.jpg)

The app opens on the Sun and its eight planets at their positions for the date shown. Mars and the Moon are marked explorable; the time panel pauses or speeds up the orbits.

### Mars globe

![Mars globe](docs/screenshots/team-4-loops/01-mars-globe.png)

The globe establishes Jezero’s location, other landing sites, orbital data layers and mission-clock context.

### Crater elevation

![Crater elevation](docs/screenshots/team-4-loops/02-crater-elevation.png)

The blue elevation ramp exposes the crater basin and surrounding relief, with the gold rover traverse and named landmarks.

### Slope hazard

![Slope hazard](docs/screenshots/team-4-loops/03-slope-hazard.png)

Colour classes distinguish gentler and steeper terrain before route selection. This is slope classification, not a complete physical-hazard assessment.

### Ground-firmness proxy

![Ground-firmness proxy](docs/screenshots/team-4-loops/04-ground-firmness.png)

THEMIS night infrared provides thermal context. The loose-dust-to-firm-rock legend is a proxy rather than a direct strength measurement.

### Contours and traverse

![Contours and traverse](docs/screenshots/team-4-loops/05-contours.png)

Contour lines expose relief while the bundled Perseverance traverse remains visible. The pictured legend uses 50 m intervals and stronger lines every 250 m.

### Holographic terrain

![Holographic terrain](docs/screenshots/team-4-loops/06-holographic-terrain.png)

The gold technical display retains terrain shape, named features, the rover traverse and the Marswalk entry point.

### MEDA archived observations

![MEDA archived observations](docs/screenshots/team-4-loops/07-meda-observations.png)

Sol 70 at 04:00–04:05 LMST shows temperature, pressure and humidity samples. Wind is correctly labeled unavailable in this interval.

### MEDA trends

![MEDA trends](docs/screenshots/team-4-loops/08-meda-trends.png)

The temperature plot shows five-minute means and ranges. Blank intervals are not interpolated; the selected interval connects chart and cards.

### Mineral Science

![Mineral Science](docs/screenshots/team-4-loops/09-mineral-science.png)

The reading panel separates orbital carbonate evidence from rover evidence and explains limitations on placing mineral detections.

### Marswalk route and readiness

![Marswalk route and readiness](docs/screenshots/team-4-loops/10-marswalk-planner.png)

The cyan route connects science stops. Readiness explanations, oxygen reserve and an elevation profile help assess the modeled plan.

### Helmet view

![Helmet view](docs/screenshots/team-4-loops/11-helmet-view.png)

Ground-level exploration retains route guidance alongside oxygen, metabolic power, navigation, slope and time-warp controls.

### EVA playback

![EVA playback](docs/screenshots/team-4-loops/12-eva-playback.png)

EV1 advances along the planned route. The planner and wrist panel show progress, next-stop distance and simulated oxygen.

### Moon globe

![Moon globe](docs/screenshots/team-4-loops/14-moon-globe.jpg)

The Moon globe uses NASA's LRO colour and elevation maps. The side panel lists the four south-pole regions mapped at 5 m that can be landed on.

### Lunar south pole

![Lunar south pole](docs/screenshots/team-4-loops/15-moon-south-pole.jpg)

Flying to the south pole shows the outlined LOLA regions: Connecting Ridge, Shackleton Rim, Nobile Rim 1 and de Gerlache Rim. Tap one to land.

### Moonwalk planner

![Moonwalk planner](docs/screenshots/team-4-loops/16-moonwalk-planner.jpg)

At Nobile Rim 1 the planner suggests an EVA picked from NASA data and draws the gentlest-slope route over the LROC photo mosaic. The right panel sets the layers and the Sun; the "survey light" is labelled as not the real polar Sun.

### Moonwalk surface view

![Moonwalk surface view](docs/screenshots/team-4-loops/17-moonwalk-surface.jpg)

The first-person moonwalk stands on the LOLA terrain at eye height, under a black sky, with the route stops ahead. The panels show position, elevation, slope and the educational suit O₂ reading.

### Story Mode

![Story Mode](docs/screenshots/team-4-loops/18-story-mode.jpg)

Nova narrates chapter 1 over the live solar system, with captions, a language picker, pause and the four chapter dots.

### Story Mode in Bengali

![Story Mode in Bengali](docs/screenshots/team-4-loops/19-story-mode-bengali.jpg)

The same tour in Bengali: captions and the panel switch language, and the pre-recorded Bengali narration plays.

### Final quiz

![Final quiz](docs/screenshots/team-4-loops/20-story-quiz.jpg)

The quiz checks each answer straight away and Nova explains it, here in Bengali.

### Mission Ops route comparison

![Mission Ops route comparison](docs/screenshots/team-4-loops/21-mission-ops-compare.jpg)

Mission Ops compares the least-energy, shortest and gentlest routes with the same stops and assumptions: distance, duration, oxygen, reserve, slope, radiation and readiness.

### On a phone

<p>
  <img src="docs/screenshots/team-4-loops/22-phone-marswalk-planner.jpg" alt="Marswalk planner on a phone" width="300">
  <img src="docs/screenshots/team-4-loops/23-phone-moon-south-pole.jpg" alt="Lunar south pole on a phone" width="300">
</p>

On phones the planner opens as a bottom sheet from a one-row button bar (left), and map labels stay on screen (right). The Android app shows the same layout.

## Run locally

Use Node.js 22.12+ in the Node 22 release line and npm. Keep the prepared `public/data/` assets alongside the application. Python is needed only for rebuilding scientific data.

```bash
npm ci
npm run dev
```

Open the URL printed by Vite. For a production build:

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 4175
```

Serve the application over HTTP locally or HTTPS when hosted rather than opening `index.html` directly. Append `?q=low` for a lower rendering preset where supported.

Optional backends read their public settings from `.env.local` (see `src/lib/backend.js`). To try SSOJet sign-in locally, copy `.dev.vars.example` to `.dev.vars`, fill it in, then run `npm run build`, `npm run functions:dev` and `npm run dev:ssojet`; see [docs/SSOJET.md](docs/SSOJET.md). Never put a secret or admin key in a `VITE_` variable.

## Deployment

**Live application: [https://aero-atlas.pages.dev](https://aero-atlas.pages.dev)**

Every push to `main` runs `.github/workflows/deploy-cloudflare.yml`: it installs, runs the tests, builds `dist/` and publishes it to Cloudflare Pages. The public Firebase settings come from GitHub repository variables. The SSOJet functions in `functions/` answer "not configured" until their secrets and the `AA_MISSIONS` KV binding are added in Cloudflare. `npm run deploy` publishes the same build from a local machine.

The Netlify function is optional: on a Netlify deployment, a server-side `NASA_API_KEY` can support the DONKI proxy; never include a private key in browser code. Advisory availability remains independent of terrain exploration.

## Android app

The Android app is a Capacitor wrapper around the same web build. `capacitor.config.json` sets the app ID to `com.aeroatlas.app`, the app name to `AeroAtlas`, and the web asset directory to `dist`.

Every push to `main` also runs `.github/workflows/build-apk.yml`, which builds a debug APK and attaches it to the workflow run as **AeroAtlas-Android-APK**. Debug APKs are signed with a different key on each machine, so uninstall an earlier copy before installing a new one.

To build locally, with Android Studio (its SDK and a JDK 21) installed:

```bash
npm run android:sync
cd android
./gradlew assembleDebug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`. `npm run android:open` opens the project in Android Studio instead. These steps do not establish a published Play Store release or a verified device-compatibility matrix.

## Data preparation

```bash
python -m pip install rasterio numpy pillow scipy
python scripts/build_data.py
node scripts/build_meda.mjs
npm run data:moon:sites
npm run data:moon:globe
npm run data:moon:photos
npm run story:audio -- --provider azure
```

These are maintenance operations requiring source access, time and storage, not normal startup steps. The terrain pipelines crop and resample mission data into browser-ready textures and heightmaps; the raw sources (`Moon dataset/`, `Moon global/`, `Solar textures/`) are kept out of git. The MEDA builder prepares a pinned archive subset with provenance and checksums. The story-audio script records only narration lines that changed, using a key kept in a git-ignored `.env.tts.local` (see [docs/STORY_AUDIO.md](docs/STORY_AUDIO.md)). Preserve original observations and review source-version changes before regeneration.

## Testing

```bash
npm test
node scripts/test-startup.cjs
npm run build
```

`npm test` runs the unit suites for radiation, environments, the Moon, the solar system, mission snapshots, workspaces, MEDA, space weather, readiness, the Journal, Story Mode and the SSOJet server. The deploy workflow runs it before every publish. `npm run test:firebase` checks the Firestore security rules in the Firebase emulator.

Browser regression scripts under `scripts/` use Playwright and a compatible Chromium installation supplied by the test environment. They cover weather, planner, Mineral Science, Journal and report interactions. Start a local server first; test scripts support `URL` and `CHROMIUM_PATH` overrides where defined.

## Controls and suggested walkthrough

1. Launch the live demo. The solar system opens first; tap Mars and zoom in to its globe.
2. Descend to Jezero and compare elevation, slope, thermal context and contours.
3. Enter the Marswalk zone, select a goal and adjust stops and assumptions.
4. Read the readiness explanation, return margin and elevation profile; compare routes in Mission Ops.
5. Inspect MEDA observations independently of the simulated mission clock.
6. Run EV1 playback or enter helmet view with the on-screen control or F.
7. Start Journal recording, move and add notes, then end the recording and export a report.
8. Return to the solar system, tap the Moon, land on a south-pole site and plan a moonwalk.
9. Start **★ STORY MODE**, pick English, Hindi or Bengali, and finish with the quiz.

Drag and scroll control the camera; right-drag pans where supported. Number keys select available layers. Escape closes dialogs or moves up according to context. On phones, the bottom bar opens the info and Layers sheets, and the helmet views use two on-screen joysticks. Follow the current in-app hints for movement and shortcuts.

## Repository structure

```text
AeroAtlas/
├── README.md                   Main project documentation
├── PROJECT_DESCRIPTION.md      Short project description
├── EVA_JOURNAL.md              Journal usage and tests
├── MEDA_DATA.md                Archived weather sources
├── index.html                  App shell
├── src/
│   ├── main.js                 Application coordination
│   ├── core/                   Assets and presentation
│   ├── solar/                  Solar system
│   ├── orbit/                  Mars planetary visualization
│   ├── terrain/                Terrain, routes, EVA and helmet view
│   ├── moon/                   Moon globe, sites, planner and moonwalk
│   ├── story/                  Story Mode and quiz
│   ├── journal/                Recording, storage and reports
│   ├── ui/                     HUD, Mission Ops, charts and science panels
│   ├── workspace/              Plans, roles and saved missions
│   └── lib/                    Time, geography, data clients and backends
├── public/data/                Prepared scientific assets and narration
├── server/, functions/         SSOJet sign-in and workspace API (Pages Functions)
├── firebase/, supabase/        Optional backend rules, schema and demo seed
├── netlify/functions/          Optional DONKI service
├── android/                    Capacitor Android app
├── scripts/                    Data builders, narration and tests
├── docs/                       SSOJet and narration guides, pitch deck, screenshots
├── .github/workflows/          Deploy and APK build
└── dist/                       Compiled frontend (built, not committed)
```

## Future work

Potential extensions include more planets and validated exploration regions, VR and AR walks, broader MEDA archive coverage, more narration languages, clearer uncertainty communication and optional portable mission-data exports. These are directions for development, not completed features. Each new science layer should include coverage and provenance before it is presented as evidence.

## Development tools

Built by Team 4 Loops with Vite, Three.js and Node.js; the terrain and image data are prepared with Python (rasterio, NumPy, Pillow, SciPy). Scientific inputs are mission datasets and published research. The screenshots are captures of the running application.

## Credits and license

**Team 4 Loops:** Arpan Biswas, Ayan Kumar Mondal, Aritra Adak and Aritra Pal.

Data and scientific context are credited to NASA mission teams, NASA/JPL-Caltech, NASA Scientific Visualization Studio, the LRO LOLA and LROC teams, USGS Astrogeology, ESA/DLR/FU Berlin and instrument/research teams. Planet textures are from Solar System Scope (CC BY 4.0). Their names identify sources rather than endorsement. Mission imagery, geological products, fonts and dependencies retain their applicable terms and attribution requirements.

The project code is distributed under [Apache-2.0](LICENSE).
