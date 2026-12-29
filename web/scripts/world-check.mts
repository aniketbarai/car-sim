// World + traffic sanity checks. Run: node --experimental-strip-types scripts/world-check.mts
import {
  BAY,
  BRIDGE,
  COAST,
  RING,
  ROUNDABOUT,
  SPAWN,
  TUNNEL,
  areaAt,
  collideStatic,
  pathAt,
  ringDistance,
  surfaceAt,
} from "../game/world.ts";
import { collideTraffic, createTraffic, lightAt, stepTraffic } from "../game/traffic.ts";
import { CAR, createState, stepVehicle, type Controls } from "../game/vehicle.ts";

const at = (x: number, y: number) => {
  const s = surfaceAt(x, y);
  return `${s.kind}/${s.mu}/${s.name}`;
};
console.log("spawn surface:", at(SPAWN.x, SPAWN.y), "| area:", areaAt(SPAWN.x, SPAWN.y));
console.log("bay (0,-440):", at(0, -440), "| bridge deck (0,-420):", at(0, -420));
console.log("beach (250,-440):", at(250, -440), "| sea (0,-500):", at(0, -500));
console.log("highway east (420,0):", at(420, 0), "| city road (0,55):", at(0, 55), "| park?", at(-150, -50));
console.log("tunnel (0,420):", at(0, 420), "| roundabout (250,380):", at(250, 380), "| island (250,356):", at(250, 356));
console.log("grass between city and loop (250,250):", at(250, 250));
console.log("ring length", RING.length.toFixed(1), "| ringDistance(420,0)", ringDistance(420, 0).toFixed(2));
const p = { x: 0, y: 0, heading: 0 };
pathAt(RING, 0, p);
console.log("ring s=0:", p.x.toFixed(1), p.y.toFixed(1), (p.heading * 180 / Math.PI).toFixed(0), "deg");
pathAt(RING, RING.length * 0.25, p);
console.log("ring s=25%:", p.x.toFixed(1), p.y.toFixed(1), (p.heading * 180 / Math.PI).toFixed(0), "deg");
console.log("traffic light at (0,0) east/west:", lightAt(0, 0, 0, 0), "| at t=14:", lightAt(0, 0, 0, 14));

const world = createTraffic(30, 60);
console.log("traffic:", world.cars.length, "cars,", world.loopers.length, "loopers,", world.people.length, "people");

const player = { x: SPAWN.x, y: SPAWN.y, heading: SPAWN.heading, vx: 0, vy: 0, yawRate: 0 };
let bad = 0;
let moved = 0;
const start = world.cars.map((c) => ({ x: c.x, y: c.y }));
for (let i = 0; i < 120 * 60; i++) {
  stepTraffic(world, player, 1 / 60);
  for (const c of world.cars) if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) bad++;
  for (const l of world.loopers) if (!Number.isFinite(l.x) || !Number.isFinite(l.y)) bad++;
}
world.cars.forEach((c, i) => (moved += Math.hypot(c.x - start[i].x, c.y - start[i].y) > 30 ? 1 : 0));
console.log(`after 120 s: ${bad} non-finite poses, ${moved}/${world.cars.length} city cars moved > 30 m`);
// Loopers must never end up inside each other: same direction, same lane line, too close.
let worst = Infinity;
for (const a of world.loopers) {
  for (const b of world.loopers) {
    if (a === b || a.path !== b.path || a.dir !== b.dir) continue;
    const tx = Math.cos(a.heading) * a.dir;
    const ty = Math.sin(a.heading) * a.dir;
    const ahead = (b.x - a.x) * tx + (b.y - a.y) * ty;
    const side = -(b.x - a.x) * ty + (b.y - a.y) * tx;
    if (Math.abs(side) < 1.9 && Math.abs(ahead) < worst) worst = Math.abs(ahead);
  }
}
const overtaking = world.loopers.filter((l) => l.path === 0 && l.laneTarget > 3).length;
console.log("loopers currently overtaking:", overtaking, "| slowest looper:", Math.min(...world.loopers.map((l) => l.speed)).toFixed(1), "m/s");
console.log("closest same-lane looper gap:", worst === Infinity ? "n/a" : worst.toFixed(2), "m (>= 3.5 is safe)");
const stuck = world.cars.filter((c) => c.speed < 0.2).length;
console.log("cars currently stopped:", stuck, "| loopers moving:", world.loopers.filter((l) => l.speed > 1).length);

// Drive the coastal highway from the spawn for 25 s and check collisions / speed.
let s = createState(SPAWN.x, SPAWN.y, SPAWN.heading);
const controls = (o: Partial<Controls> = {}): Controls => ({
  throttle: 0.55,
  brake: 0,
  steer: 0,
  handbrake: false,
  autoShift: true,
  tractionControl: true,
  shift: 0,
  ...o,
});
let impacts = 0;
for (let i = 0; i < 25 * 240; i++) {
  s = stepVehicle(s, controls(), 1 / 240, (x, y) => surfaceAt(x, y).mu);
  const hit = Math.max(collideStatic(s, CAR.mass, CAR.yawInertia), collideTraffic(world, s, CAR.mass, CAR.yawInertia));
  if (hit > 1) impacts++;
}
console.log(
  "highway run: pos",
  s.x.toFixed(1),
  s.y.toFixed(1),
  "speed",
  (Math.hypot(s.vx, s.vy) * 3.6).toFixed(1),
  "km/h, area",
  areaAt(s.x, s.y),
  "impacts",
  impacts,
);
// Drive off the beach into the sea: the world limit must stop us.
let b = createState(300, -440, -Math.PI / 2);
for (let i = 0; i < 8 * 240; i++) {
  b = stepVehicle(b, controls({ throttle: 0.7 }), 1 / 240, (x, y) => surfaceAt(x, y).mu);
  collideStatic(b, CAR.mass, CAR.yawInertia);
}
console.log("beach run south: y", b.y.toFixed(1), "(limit", -458, ") surface", surfaceAt(b.x, b.y).name, "speed", (Math.hypot(b.vx,b.vy)*3.6).toFixed(0));
// Drive through the tunnel along the highway.
let t = createState(-200, 420, 0);
for (let i = 0; i < 14 * 240; i++) {
  t = stepVehicle(t, controls({ throttle: 0.5 }), 1 / 240, (x, y) => surfaceAt(x, y).mu);
  collideStatic(t, CAR.mass, CAR.yawInertia);
}
console.log("tunnel run: x", t.x.toFixed(1), "y", t.y.toFixed(1), "area", areaAt(t.x, t.y), "speed", (Math.hypot(t.vx, t.vy) * 3.6).toFixed(0));
console.log("bay bounds", BAY, "bridge", BRIDGE, "tunnel", TUNNEL, "coast", COAST.shoreline, "roundabout", ROUNDABOUT);
