# car-sim — browser driving game

The site is a single browser game, **Coastline Loop**, built with Next.js and three.js.
It deploys to Vercel as-is.

## Run locally
```bash
npm install
npm run dev      # http://localhost:3000
```

## Layout
- `app/page.tsx` — the game page (the homepage)
- `components/DrivingGame.tsx` — rendering, input, HUD, camera, sound, lap timing
- `game/vehicle.ts` — four-wheel vehicle dynamics (tyres, load transfer, drivetrain, brakes)
- `game/track.ts` — the track geometry, surface grip (asphalt / kerb / grass), minimap bounds

## Physics model
- Per-wheel vertical load: static split, longitudinal and lateral load transfer, aero downforce.
- Pacejka Magic Formula tyres (slip ratio and slip angle), combined through a friction circle,
  with load-sensitive friction.
- Wheel spin dynamics: drive torque, brake torque and tyre reaction, so wheelspin and wheel
  lock come from the tyre model.
- Drivetrain: engine torque curve, six gears, automatic or manual, rev limiter, shift torque cut,
  engine braking, optional traction control.
- Ackermann steering with speed-sensitive lock.
- Aero drag, rolling resistance, per-wheel surface grip.

## Controls
W/↑ throttle · S/↓ brake · A/D or ←/→ steer · Space handbrake · Q/E manual shift ·
G gearbox auto/manual · T traction control · C camera · M sound · R reset · P/Esc pause.
Gamepad: left stick steer, RT throttle, LT brake, A handbrake, LB/RB shift, Y reset, B camera.

## Deploy
Import the repo in Vercel with the root directory set to `web`. Vercel detects Next.js.

## Credits

- Car model: [Corvette Stingray](https://sketchfab.com/3d-models/corvette-stingray-edabade6d6074197ba73a52809e398a4) by [Harri3D](https://sketchfab.com/harrisondorn), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Converted from USDZ to GLB, simplified and compressed.
