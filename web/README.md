# car-sim — open-city driving game

The site is a free-roam city driving game built with Next.js and three.js, with traffic (keeping
left), traffic lights and pedestrians. It deploys to Vercel as-is.

## Run locally
```bash
npm install
npm run dev      # http://localhost:3000
```

## Layout
- `app/page.tsx` — the game page (the homepage)
- `components/DrivingGame.tsx` — game loop, input, HUD, camera, sound
- `game/vehicle.ts` — four-wheel vehicle dynamics
- `game/city.ts` — street grid, buildings, surface grip, static collisions
- `game/traffic.ts` — traffic, traffic lights, pedestrians, car-to-car collisions
- `game/cityScene.ts` — city, traffic and people rendering
- `game/sound.ts` — synthesised engine, tyres, wind, road, traffic, horn and crashes
- `game/carModel.ts` — the player's car model

## Physics model
- Per-wheel vertical load: static split, longitudinal and lateral load transfer, aero downforce.
- Pacejka Magic Formula tyres (slip ratio and slip angle), combined through a friction circle,
  with load-sensitive friction.
- Wheel spin dynamics: drive torque, brake torque and tyre reaction, so wheelspin and wheel
  lock come from the tyre model.
- Drivetrain: engine torque curve, six gears, automatic or manual, rev limiter, shift torque cut,
  engine braking, reverse.
- Suspension pitch and roll delay the load transfer; tyres have a relaxation length.
- Optional driver assists: traction control, ABS and stability control.
- Rigid-body collisions with buildings, poles, trees and traffic.
- Ackermann steering with speed-sensitive lock.
- Aero drag, rolling resistance, per-wheel surface grip.

## Controls
W/↑ throttle · S/↓ brake, hold when stopped to reverse · A/D or ←/→ steer · Space handbrake · H horn · Q/E manual shift ·
G gearbox auto/manual · T assists · C camera · M sound · R reset · P/Esc pause.
Gamepad: left stick steer, RT throttle, LT brake, A handbrake, LB/RB shift, Y reset, B camera.

## Deploy
Import the repo in Vercel with the root directory set to `web`. Vercel detects Next.js.

## Credits

- Car model: [Corvette Stingray](https://sketchfab.com/3d-models/corvette-stingray-edabade6d6074197ba73a52809e398a4) by [Harri3D](https://sketchfab.com/harrisondorn), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Converted from USDZ to GLB, simplified and compressed.
