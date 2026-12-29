# Coastline Loop — premium driving simulator (web)

A free-roam coastal driving simulator in the browser. Next.js App Router for the shell,
three.js for the world, and a purpose-written fixed-step vehicle model — no physics engine.

Everything is client-side and static: it deploys to Vercel as-is.

## Run locally

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
```

## Controls

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| `W` / `↑` | throttle | `Q` / `E` | manual down/up shift |
| `S` / `↓` | brake, hold when stopped to reverse | `G` | gearbox auto/manual |
| `A` `D` / `←` `→` | steer | `T` | assists (TC · ABS · ESC) |
| `Space` | handbrake | `C` | camera: chase → cockpit → hood → cinematic |
| `H` | horn | `L` | headlights auto/on/off |
| `R` | reset onto the nearest lane | `Z` / `X` | left/right indicator |
| `P` / `Esc` | pause + settings | `K` | speed limiter off/120/160/200 |
| `M` | sound on/mute | `U` | km/h ⇄ mph |
| `F` | control guide | `` ` `` | HUD on/off |

Gamepad: left stick steers, RT throttle, LT brake, A handbrake, LB/RB shift, B camera,
Y reset, X assists, Start pause. Touch: steering strip on the left, THR/BRK/HB on the right,
plus camera/zoom/pause buttons.

## Layout

```
app/                     Next.js shell (layout, page, global HUD styles)
components/
  DrivingGame.tsx        orchestration: renderer, loop, step, collisions, settings sync
  Dashboard.tsx          speedo/RPM/gear/indicators/pedals, drawn in its own rAF
  Minimap.tsx            canvas minimap: roads, water, city, traffic, zoom + rotate
  Overlays.tsx           start screen and pause/settings panel
  TouchControls.tsx      pointer-driven steering, pedals, handbrake, camera
game/
  world.ts               authoritative world data (loop road, city grid, bay, tunnel,
                         roundabout, parking, buildings, trees, lamps) + surface queries
  vehicle.ts             fixed-step four-wheel vehicle model
  vehicleModel.ts        GLB car view: wheels, lamps, cockpit interior, suspension, damage
  camera.ts              CameraDirector (four modes, damping, collision pull-in, shake)
  traffic.ts             AI traffic, traffic lights, pedestrians, car-to-car collisions
  input.ts               keyboard, gamepad, touch
  state.ts               settings store (useSyncExternalStore) + telemetry object
  audio.ts               synthesised engine, tyres, wind, surf, horn, crashes
  skidmarks.ts           ring-buffer tyre-mark mesh
  environment/           procedural sky, sea, terrain, roads, buildings, props, movers
public/models/corvette.glb
scripts/                 headless checks (physics, world, environment, browser smoke)
```

## Physics model

- Per-wheel vertical load: static split, longitudinal and lateral load transfer, aero.
- Pacejka-style Magic Formula tyres on slip ratio and slip angle, combined through a
  friction circle, with load-sensitive friction and per-surface grip
  (asphalt 1.0 · paving 0.9 · rock 0.82 · grass 0.72 · sand 0.62 · water 0.32).
- Wheel spin dynamics: drive torque, brake torque and tyre reaction, so wheelspin and
  wheel lock come out of the tyre model rather than being scripted.
- Drivetrain: engine torque curve, six gears, automatic or manual, rev limiter, shift
  torque cut, engine braking, reverse. Engine speed follows the drivetrain, so the box
  never hunts between gears.
- Suspension pitch and roll delay the load transfer; tyres have a relaxation length.
- Assists: traction control, ABS and a softened stability control, all switchable.
- Rigid-body collisions with buildings, poles, trees, tunnel walls and traffic.
- Ackermann steering with speed-sensitive lock, aero drag, rolling resistance.
- Fixed 1/240 s timestep with an accumulator (max 10 substeps per frame), so handling is
  identical at 30, 60 and 144 Hz.

## World

3205 m coastal loop over a bay causeway and through a ridge tunnel, a 62-lane city grid
with traffic lights, a roundabout, car parks, 248 buildings, ~1000 trees, street lighting,
beach, headlands and distant mountains. Traffic keeps left, follows the lane, obeys lights,
keeps spacing and reacts to the player. Sea, sky, clouds, stars and reflections are
procedural (no textures to download); asphalt, kerbs and facades are generated into canvas
textures at startup.

Lighting: one shadow-casting sun (2048² PCF-soft, texel-snapped to the car), hemisphere fill,
PMREM environment map from the procedural sky, and two headlight spotlights plus a pair of
practical lights inside the tunnel. Day, golden hour and night presets change sun, sky, fog,
sea colour and street lighting.

## Quality presets

Low drops shadows and pixel ratio, reduces pedestrians/instancing detail and pulls in the
fog; medium and high raise shadow resolution and draw distance. Everything is instanced or
merged: the whole environment is ~78k triangles in ~70 draw calls.

## Verifying

```bash
npx tsc --noEmit
node --experimental-strip-types scripts/physics-check.mts        # handling numbers
node --experimental-strip-types --import ./scripts/register-ts.mjs scripts/world-check.mts
node --experimental-strip-types --import ./scripts/register-ts.mjs scripts/environment-check.mts
npm run build
```

`scripts/smoke.mjs` drives the real page in headless Chromium (screenshots + console log).
It needs two dev-only packages that are deliberately **not** in `package.json`:

```bash
npm i --no-save puppeteer-core@23 @sparticuz/chromium@131
LD_LIBRARY_PATH=/tmp/lib:/tmp node scripts/smoke.mjs
```

Reference numbers from `physics-check.mts`: 254 km/h top speed, 0–100 km/h in 6.9 s,
0–200 in 22.5 s, 43.4 m from 100 km/h, 0.86 g steady-state lateral, 9 m/s reverse.

## Deploy

Import the repo in Vercel with the root directory set to `web`. Vercel detects Next.js; the
app is fully static.

## Credits

- Car model: [Corvette Stingray](https://sketchfab.com/3d-models/corvette-stingray-edabade6d6074197ba73a52809e398a4)
  by [Harri3D](https://sketchfab.com/harrisondorn), licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Converted from USDZ to GLB,
  simplified and Meshopt-compressed.
- three.js (MIT), Next.js (MIT), React (MIT).
