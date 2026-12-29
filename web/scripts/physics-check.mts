// Physics sanity checks. Run: node --experimental-strip-types scripts/physics-check.mts
import { CAR, createState, stepVehicle, type Controls } from "../game/vehicle.ts";
const dt = 1/480;
const mu = () => 1;
const C = (o: Partial<Controls> = {}): Controls => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, autoShift: true, shift: 0, ...o });
const kmh = (v: number) => (v * 3.6).toFixed(1);

// 1. Acceleration
{
  let s = createState(0, 0, 0); let t = 0; let t100 = -1, t200 = -1; let gearsSeen = new Set<number>();
  for (let i = 0; i < 480 * 60; i++) {
    s = stepVehicle(s, C({ throttle: 1 }), dt, mu); t += dt; gearsSeen.add(s.gear);
    const v = Math.hypot(s.vx, s.vy);
    if (t100 < 0 && v >= 100/3.6) t100 = t;
    if (t200 < 0 && v >= 200/3.6) t200 = t;
    if (i === 480*60-1) console.log("top speed after 60s:", kmh(v), "km/h, rpm", s.rpm.toFixed(0), "gear", s.gear, "gears used", [...gearsSeen].join(","));
  }
  console.log("0-100 km/h:", t100.toFixed(2), "s   0-200 km/h:", t200.toFixed(2), "s");
}
// 2. Braking from 100 km/h
{
  let s = createState(0, 0, 0); s.vx = 100/3.6; let d = 0; let t = 0;
  for (let i = 0; i < 480*20; i++) { const p = s; s = stepVehicle(s, C({ brake: 1 }), dt, mu); d += (Math.hypot(s.vx,s.vy)+Math.hypot(p.vx,p.vy))/2*dt; t += dt; if (Math.hypot(s.vx,s.vy) < 0.05) break; }
  const decel = (100/3.6)**2/(2*d);
  console.log("braking 100->0: distance", d.toFixed(1), "m in", t.toFixed(2), "s, mean decel", (decel/9.81).toFixed(2), "g");
}
// 3. Steady skidpad: P-controller on yaw rate to hold radius R at speed v
for (const [R, v] of [[30, 12], [30, 16], [50, 20]] as [number, number][]) {
  let s = createState(0, 0, 0); s.vx = v;
  const targetYaw = v / R; let ay = 0; let n = 0; let steerCmd = 0; let slipMax = 0;
  for (let i = 0; i < 480 * 12; i++) {
    const err = targetYaw - s.yawRate;
    steerCmd = Math.max(-1, Math.min(1, steerCmd + err * 0.02 + 0));
    const brake = 0, throttle = Math.hypot(s.vx,s.vy) < v ? 0.5 : 0.1;
    s = stepVehicle(s, C({ steer: steerCmd, throttle }), dt, mu);
    if (i > 480*8) { ay += Math.abs(s.ay); n++; slipMax = Math.max(slipMax, ...s.slipAngle.map(Math.abs)); }
  }
  console.log(`skidpad R=${R}m v=${v}: steady |ay|=${(ay/n/9.81).toFixed(2)} g, yaw=${s.yawRate.toFixed(2)} (target ${targetYaw.toFixed(2)}), steer=${s.steer.toFixed(3)}, max slip=${slipMax.toFixed(3)} rad`);
}
// 4. Full lock stability
for (const v0 of [8, 15, 25]) {
  let s = createState(0,0,0); s.vx = v0; let maxYaw = 0; let minV = 1e9;
  for (let i = 0; i < 480*4; i++) { s = stepVehicle(s, C({ steer: 1 }), dt, mu); maxYaw = Math.max(maxYaw, Math.abs(s.yawRate)); minV = Math.min(minV, Math.hypot(s.vx,s.vy)); }
  console.log(`full lock coast v0=${v0}: maxYaw=${maxYaw.toFixed(2)} minSpeed=${minV.toFixed(1)} vx=${s.vx.toFixed(1)} vy=${s.vy.toFixed(2)}`);
}
// 5. Launch wheelspin
{
  let s = createState(0,0,0); let maxK = 0;
  for (let i=0;i<480;i++){ s = stepVehicle(s, C({throttle:1}), dt, mu); maxK = Math.max(maxK, Math.abs(s.slipRatio[2])); }
  console.log("1s WOT launch: v=", kmh(Math.hypot(s.vx,s.vy)), "km/h, peak rear slip ratio", maxK.toFixed(2), "gear", s.gear, "rpm", s.rpm.toFixed(0));
}
// 6. Low grip (mu 0.55) braking and lateral
{
  let s = createState(0,0,0); s.vx = 100/3.6; let d=0;
  for (let i=0;i<480*20;i++){ const p=s; s=stepVehicle(s,C({brake:1}),dt,()=>0.55); d+=(Math.hypot(s.vx,s.vy)+Math.hypot(p.vx,p.vy))/2*dt; if(Math.hypot(s.vx,s.vy)<0.05)break; }
  console.log("braking 100->0 on grass mu .55: distance", d.toFixed(1), "m");
}
// 7. Launch with traction control on
{
  let s = createState(0,0,0); let t=0; let t100=-1; let peak=0;
  for (let i=0;i<480*20;i++){ s = stepVehicle(s, C({throttle:1, tractionControl:true}), dt, mu); t+=dt; peak=Math.max(peak,Math.abs(s.slipRatio[2])); if(t100<0 && Math.hypot(s.vx,s.vy)>=100/3.6) t100=t; }
  console.log("TC launch: 0-100", t100.toFixed(2), "s, peak rear slip", peak.toFixed(2), "final gear", s.gear, "rpm", s.rpm.toFixed(0));
}
// 8. Speed limiter at 120 km/h
{
  let s = createState(0,0,0); let maxV=0;
  for (let i=0;i<480*40;i++){ s = stepVehicle(s, C({throttle:1, speedLimit:120/3.6, tractionControl:true}), dt, mu); maxV=Math.max(maxV,Math.hypot(s.vx,s.vy)); }
  console.log("limiter 120: max speed", (maxV*3.6).toFixed(1), "km/h, settled", (Math.hypot(s.vx,s.vy)*3.6).toFixed(1));
}
// 9. Reverse from rest
{
  let s = createState(0,0,0);
  for (let i=0;i<480*6;i++){ s = stepVehicle(s, C({throttle:1, reverse:true, tractionControl:true}), dt, mu); }
  console.log("reverse 6s: vx", s.vx.toFixed(2), "m/s, gear", s.gear, "rpm", s.rpm.toFixed(0));
}
