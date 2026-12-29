// Collision response checks against traffic cars. Run from web/:
//   node --experimental-strip-types --import ./scripts/register-ts.mjs scripts/collision-check.mts
import { collideTraffic, type Traffic } from "../game/traffic.ts";

// Car (player) heading +x at 10 m/s, traffic car stationary at the given position.
function run(label: string, ox: number, oy: number, carY = 0) {
  const car = { x: 0, y: carY, heading: 0, vx: 10, vy: 0, yawRate: 0 };
  const other = { x: ox, y: oy, heading: 0, speed: 0, ox: 0, oy: 0, stunned: 0 } as any;
  const world = { cars: [other], loopers: [] } as unknown as Traffic;
  const impact = collideTraffic(world, car as any, 1350, 2800);
  console.log(
    label.padEnd(30),
    `impact ${impact.toFixed(2)} m/s`,
    `| car v ${car.vx.toFixed(2)},${car.vy.toFixed(2)} yaw ${car.yawRate.toFixed(3)}`,
    `| other speed ${other.speed.toFixed(2)} stunned ${other.stunned}`,
  );
  return { impact, car, other };
}

const front = run("head-on (front circle)", 3.2, 0);
const side = run("left-rear clip (rear circle)", -1.2, 1.7);
const rear = run("right-rear clip (rear circle)", -1.2, -1.7);

// Momentum: with equal masses and a central hit, the car should lose about half its speed and the
// traffic car should gain it (restitution 0.2 means slightly less than the full share).
console.log("momentum car+other (m/s):", (front.car.vx * 1350 + front.other.speed * 1350) / 1350);
console.log("sanity: side clip yaws opposite to right clip:", Math.sign(side.car.yawRate) !== Math.sign(rear.car.yawRate));
