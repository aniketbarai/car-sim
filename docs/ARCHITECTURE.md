# Architecture & Tech Decisions — car-sim

This document locks the stack and explains the **two most important decisions**: how to
get *realistic physics* in UE5, and *how/where to host* given that the game is a native
binary and **not** something Vercel can run.

---

## 1. Tech stack — validated, with one correction

Your proposed stack is strong. Two clarifications:

- **Motion Matching + Control Rig is for the *driver/character*, not the vehicle.**
  The car's motion is driven by physics (rigid bodies + suspension + tires), not animation.
  Use Control Rig + Motion Matching only if you have a first-person/animated driver in the
  cockpit (hands on wheel, shifting, head/body lean under G-force). The vehicle itself
  should never be animated by keyframes — it must be simulated.

- **Chaos is now the only physics engine in UE5** (PhysX was removed). So "Physics: Chaos"
  is correct and unavoidable — good.

### Recommended module split
- **C++** for: vehicle dynamics (tire model, suspension, drivetrain), telemetry, save/UI
  data, networking. C++ because it runs every tick at high frequency and must be deterministic.
- **Blueprints** for: vehicle setup/authoring (tweak values without recompiling), UI/HUD,
  game-mode flow, spawning, tutorial logic.

---

## 2. Realistic physics — the actual approach

The default **Chaos Vehicle System** (`UChaosWheeledVehicleMovementComponent`) gives you a
competent arcade-to-semi-sim feel out of the box (raycast suspension, engine/gearbox,
steering). For a *realistic* sim you should go further:

### Tiered fidelity (pick your target)
| Tier | What | Effort |
|------|------|--------|
| **A. Tuned Chaos** | Default Chaos Vehicle, carefully tuned spring/damper, friction, mass, aero | Low — start here |
| **B. Pacejka tires** | Replace the tire model with a **Magic Formula (Pacejka)** slip-curve tire model feeding forces into Chaos rigid bodies; add proper weight transfer, downforce, drivetrain (diff types) | Medium — recommended for "realistic" |
| **C. Full sim** | Custom C++ vehicle integrating telemetry, tire thermal/wear, surface-specific friction, correct suspension kinematics, force-feedback output | High — iRacing/AC-grade |

**Recommendation: Tier B.** It reads as genuinely realistic, stays on Chaos (stable,
supported), and is achievable in C++ without rebuilding the whole physics pipeline.

### Concrete physics ingredients to implement
- **Tire model:** longitudinal + lateral Pacejka Magic Formula; combined-slip; load-sensitive.
- **Suspension:** per-wheel spring/damper with travel limits, anti-roll bars, proper attach points.
- **Drivetrain:** engine torque curve, gearbox ratios, final drive, differential (open/locked/LSD).
- **Aero:** drag + downforce as a function of speed; adjustable ride height / wings.
- **Weight transfer:** from acceleration/braking/cornering; this is what *feels* real.
- **Surfaces:** per-material friction + bump/damp for tarmac, gravel, grass, wet.
- **Telemetry:** export speed, RPM, slip, G-force, throttle/brake/steer for HUD + replay + leaderboards.

### Assets for realism
- **Cars:** Fab / Marketplace vehicle packs, or model in Blender with correct mass/inertia
  (set `Mass` and `CenterOfMassOffset` from real specs).
- **Environments:** Quixel Megascans (free with UE) for roads/terrain; "Ultimate Roads" /
  "City Driving" templates for track/street layouts.
- **Audio:** physically-based tire/engine audio (granular engine synth) for immersion.

---

## 3. Hosting — the Vercel question, answered honestly

**You cannot run the UE5 game on Vercel.** Vercel is a CDN for static files + serverless/
edge functions. It has no GPU and no ability to execute a packaged native game. A realistic
UE5 build is multiple GB and needs a real OS + GPU.

What you *can* and *should* do is a **hybrid**:

### The game binary → real distribution platforms
| Platform | Best for | Notes |
|----------|----------|-------|
| **Steam (Steamworks)** | Deferred (not in current plan) | Leaderboards, achievements, cloud saves, workshop; needs Steam Direct ($100 one-time) |
| **itch.io** | **Chosen distribution** — beta / early access / demos | Zero cut on pay-what-you-want, instant uploads, great for testing |
| **Epic Games Store** | Alt storefront | Epic Games Store Dev Portal; 88/12 rev share |
| **GOG** | DRM-free audience | Curated, slower onboarding |
| Consoles (PS/Xbox/Switch) | Max reach | Requires a publisher/dev partnership + dev kits |

### The web layer → Vercel (where Vercel shines)
Host on Vercel a **Next.js** app that handles:
- Marketing / landing page + devlog
- **Download / launcher page** (links to Steam / itch.io, or serves a patcher)
- **Leaderboard & profile API** via Vercel serverless functions + Postgres/Supabase
- Telemetry dashboards, community, press kit

This is the natural, correct use of Vercel for a game studio.

### If you *actually* need browser play
A native UE5 C++ game will not run in a browser on Vercel. If "must run in the browser" is
a hard requirement, the stack changes to a **web-native engine** (Unity WebGL, Godot 4 Web,
or Three.js + Rapier/WASM physics) — and *that* static build could be served from Vercel
(heavy bandwidth, needs a large plan). This is a fundamentally different project from the
UE5 C++ sim you described, so confirm before committing.

---

## 4. Locked decisions

1. **Distribution** — itch.io only, with Vercel hosting the web layer (`web/`). Steam is deferred.
2. **Physics tier** — Tier B: Pacejka Magic Formula tires on Chaos, with weight transfer, aero, and drivetrain.
3. **First milestone** — web layer first (`web/`, Next.js on Vercel: landing, download, leaderboard API). The vertical slice (one car, one track, Tier B) follows.

Linear roadmap: not created yet.
