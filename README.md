# car-sim — Realistic Car Simulator

A realistic driving simulator built with **Unreal Engine 5 + C++**, with Blueprints for
glue logic, Chaos physics for vehicle dynamics, Blender + Fab/Marketplace for assets,
and a web layer for distribution and services.

> ⚠️ **Hosting reality check:** A packaged UE5 game is a native desktop binary (5–50 GB).
> **Vercel cannot host the game itself** — Vercel serves static sites + serverless
> functions on a CDN and can't run a GPU-bound native executable. What Vercel *is* perfect
> for is the **web layer around the game**: marketing site, devlog, download/launcher page,
> leaderboards API, telemetry dashboards, store. The game binary ships through a real
> distribution platform (itch.io, chosen). See `docs/ARCHITECTURE.md` → Hosting.

## Playable now: Coastline Loop (browser)

`web/` holds **Coastline Loop**, a complete free-roam coastal driving simulator that runs in
the browser (Next.js + three.js): a GLB Corvette with working wheels, lights and a cockpit, a
fixed-step four-wheel tyre model, left-hand AI traffic with signals, a 3.2 km coastal loop with
a bay causeway and a mountain tunnel, a 62-lane city grid, four cameras, synthesised engine
audio, a premium HUD with minimap, six driving events with personal records, a garage that
repaints and upgrades the actual car, and Low/Medium/High quality presets.

```bash
cd web && npm install && npm run dev     # http://localhost:3000
```

See [`web/README.md`](web/README.md) for controls, module layout and the physics model.

## Tech Stack (validated)

| Layer            | Choice                                              |
|------------------|-----------------------------------------------------|
| Engine           | Unreal Engine 5 (5.4+)                              |
| Language         | C++ (core systems) + Blueprints (glue/UI/iteration) |
| Physics          | Chaos (built-in) — Vehicle System + custom tire model |
| Animation        | Control Rig + Motion Matching **(for the driver/character, not the car)** |
| 3D assets        | Blender (custom) + Fab / Unreal Marketplace         |
| Build/CI         | GitHub Actions → build, sign, package               |
| Web layer        | Vercel (Next.js, `web/`) — the open-city browser game       |
| Distribution     | itch.io (chosen); Steam deferred                    |
| Backend services | None yet (the open-city browser game runs client-side)       |

## Repo layout (planned)

```
car-sim/
├── README.md
├── docs/
│   └── ARCHITECTURE.md      # stack, physics model, hosting decision
├── Source/                 # UE5 C++ gameplay modules (added in engine)
└── web/                    # Vercel web layer (Next.js): site + leaderboard API
```

## Getting started

1. Install **Unreal Engine 5.4+** (Epic Games Launcher) and **Visual Studio 2022**
   (C++ desktop + Game development with C++ workload).
2. Create the C++ project from the "Vehicle" / "Blank" template.
3. Enable **Chaos Vehicles** and **Control Rig** plugins.
4. Run the open-city browser game under `web/` (`npm install && npm run dev`) or deploy it to Vercel.

See `docs/ARCHITECTURE.md` for the full design and locked decisions. Web layer: see `web/README.md`.
