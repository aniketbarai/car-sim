// Traffic (keeping left, as in India), highway cruisers, roundabout traffic, traffic
// lights and pedestrians. Pure simulation: no rendering.
import {
  CAR_CIRCLES,
  CAR_RADIUS,
  CITY,
  ROAD_HALF,
  RING,
  ROUNDABOUT_PATH,
  hit,
  mulberry32,
  pathAt,
  type Body,
  type Path,
  type Point,
} from "./world";

// Mass of a traffic car (kg), the same class of vehicle as the player's car.
export const TRAFFIC_MASS = 1350;

export type Light = "green" | "amber" | "red";
const CYCLE = 30;

// axis 0 = traffic moving east/west, 1 = north/south.
export function lightAt(x: number, y: number, axis: 0 | 1, time: number): Light {
  const offset = ((x + y) / 100) * 7;
  const t = (((time + offset + (axis === 1 ? CYCLE / 2 : 0)) % CYCLE) + CYCLE) % CYCLE;
  return t < 11 ? "green" : t < 13.5 ? "amber" : "red";
}

const LANE = 3.5;
const APPROACH = ROAD_HALF + 4; // distance from a junction centre to its stop line

export interface TrafficCar {
  from: [number, number]; // road indices of the junction behind
  to: [number, number]; // junction ahead
  next: [number, number]; // junction after that
  turning: boolean;
  s: number; // distance along the current piece
  speed: number;
  cruise: number; // preferred speed, m/s
  color: number;
  // Current pose, plus the displacement from being bumped.
  x: number;
  y: number;
  heading: number;
  ox: number;
  oy: number;
  stunned: number;
  waiting: number;
  lane: number; // lane offset, m (left of centre when travelling forward)
}

// A vehicle that loops a closed path: the coastal highway or the roundabout.
export interface Looper {
  path: 0 | 1;
  s: number;
  dir: 1 | -1;
  lane: number;
  laneTarget: number;
  speed: number;
  cruise: number;
  color: number;
  x: number;
  y: number;
  heading: number;
  stunned: number;
}

export interface Pedestrian {
  block: number;
  s: number;
  dir: 1 | -1;
  pace: number;
  x: number;
  y: number;
  heading: number;
  dodge: Point;
  phase: number;
  color: number;
}

const LOOPS: Path[] = [RING, ROUNDABOUT_PATH];

const GRID = [-300, -200, -100, 0, 100, 200, 300];
const node = ([i, j]: [number, number]): Point => ({ x: GRID[i], y: GRID[j] });
const unit = (a: Point, b: Point) => {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
};
// A point in the left-hand lane, `along` metres from junction p in direction d.
const lane = (p: Point, d: Point, along: number): Point => ({
  x: p.x + d.x * along - d.y * LANE,
  y: p.y + d.y * along + d.x * LANE,
});

function chooseNext(from: [number, number], to: [number, number], rand: () => number): [number, number] {
  const options = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
    .map(([di, dj]) => [to[0] + di, to[1] + dj] as [number, number])
    .filter(([i, j]) => i >= 0 && j >= 0 && i < GRID.length && j < GRID.length && !(i === from[0] && j === from[1]));
  return options[Math.floor(rand() * options.length)];
}

// The current piece of a car's route: a straight to the stop line, or the curve through the junction.
function path(c: TrafficCar) {
  const a = node(c.from);
  const b = node(c.to);
  const d1 = unit(a, b);
  if (!c.turning) {
    const p0 = lane(a, d1, APPROACH);
    const p2 = lane(b, d1, -APPROACH);
    return { p0, p1: { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 }, p2, length: 100 - APPROACH * 2 };
  }
  const d2 = unit(b, node(c.next));
  const p0 = lane(b, d1, -APPROACH);
  const p2 = lane(b, d2, APPROACH);
  const straight = Math.abs(d1.x * d2.x + d1.y * d2.y) > 0.5;
  // For a turn the control point is where the two lanes cross.
  const reach = (p2.x - p0.x) * d1.x + (p2.y - p0.y) * d1.y;
  const p1 = straight ? { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 } : { x: p0.x + d1.x * reach, y: p0.y + d1.y * reach };
  const length = (Math.hypot(p2.x - p0.x, p2.y - p0.y) + Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y)) / 2;
  return { p0, p1, p2, length };
}

function place(c: TrafficCar) {
  const { p0, p1, p2, length } = path(c);
  const t = Math.min(1, c.s / length);
  const u = 1 - t;
  c.x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x + c.ox;
  c.y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y + c.oy;
  c.heading = Math.atan2(u * (p1.y - p0.y) + t * (p2.y - p1.y), u * (p1.x - p0.x) + t * (p2.x - p1.x));
}

// Point on the pavement loop around a block.
function pavement(block: number, s: number) {
  const b = CITY.blocks[block];
  const x0 = b.x0 - 2;
  const y0 = b.y0 - 2;
  const side = b.x1 - b.x0 + 4;
  const t = ((s % (side * 4)) + side * 4) % (side * 4);
  const k = Math.floor(t / side);
  const r = t - k * side;
  if (k === 0) return { x: x0 + r, y: y0, heading: 0 };
  if (k === 1) return { x: x0 + side, y: y0 + r, heading: Math.PI / 2 };
  if (k === 2) return { x: x0 + side - r, y: y0 + side, heading: Math.PI };
  return { x: x0, y: y0 + side - r, heading: -Math.PI / 2 };
}

const PAINTS = 6;

export function createTraffic(carCount = 34, peopleCount = 430) {
  const rand = mulberry32(77);
  const cars: TrafficCar[] = [];
  const used = new Set<string>();
  let guard = 0;
  while (cars.length < carCount && guard++ < 2000) {
    const from: [number, number] = [Math.floor(rand() * 7), Math.floor(rand() * 7)];
    const to = chooseNext([-1, -1], from, rand);
    const key = `${from}>${to}`;
    if (used.has(key)) continue;
    used.add(key);
    const c: TrafficCar = {
      from,
      to,
      next: chooseNext(from, to, rand),
      turning: false,
      s: 10 + rand() * 40,
      speed: 0,
      cruise: 10 + rand() * 5.5,
      color: Math.floor(rand() * PAINTS),
      x: 0,
      y: 0,
      heading: 0,
      ox: 0,
      oy: 0,
      stunned: 0,
      waiting: 0,
      lane: LANE,
    };
    place(c);
    // Keep the player's starting spot clear.
    if (Math.hypot(c.x - 196, c.y + 416) > 45) cars.push(c);
  }

  // Highway traffic: both directions, in the left-hand lane of each.
  const loopers: Looper[] = [];
  const ringCount = 16;
  for (let i = 0; i < ringCount; i++) {
    const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
    // Keep left of the direction of travel: the left normal of the tangent.
    loopers.push({
      path: 0,
      s: (i / ringCount) * RING.length + rand() * 40,
      dir,
      // Left-hand traffic: the slow lane sits near the centre line, overtaking happens in
      // the outer lane of the same carriageway, so nobody ever meets oncoming traffic.
      lane: 1.75,
      laneTarget: 1.75,
      speed: 0,
      cruise: 17 + rand() * 9,
      color: Math.floor(rand() * PAINTS),
      x: 0,
      y: 0,
      heading: 0,
      stunned: 0,
    });
  }
  // Roundabout: traffic circulates clockwise (keep left), all in the outer lane.
  for (let i = 0; i < 3; i++) {
    loopers.push({
      path: 1,
      s: (i / 3) * ROUNDABOUT_PATH.length,
      dir: -1,
      lane: -4.6,
      laneTarget: -4.6,
      speed: 0,
      cruise: 7,
      color: Math.floor(rand() * PAINTS),
      x: 0,
      y: 0,
      heading: 0,
      stunned: 0,
    });
  }
  placeLooper(loopers);

  const people: Pedestrian[] = Array.from({ length: peopleCount }, (_, i) => ({
    block: i % CITY.blocks.length,
    s: rand() * 312,
    dir: rand() < 0.5 ? 1 : -1,
    pace: 1 + rand() * 0.7,
    x: 0,
    y: 0,
    heading: 0,
    dodge: { x: 0, y: 0 },
    phase: rand() * 6,
    color: Math.floor(rand() * 8),
  }));
  return { cars, loopers, people, rand, time: 0 };
}

export type Traffic = ReturnType<typeof createTraffic>;

// Places a looping vehicle on its path, offset into the left-hand lane.
const scratch = { x: 0, y: 0, heading: 0 };
function placeLooper(loopers: Looper[]) {
  for (const l of loopers) {
    const path = LOOPS[l.path];
    const len = path.length;
    let d = (l.s * l.dir) % len;
    if (d < 0) d += len;
    // Right-hand normal for the path direction, flipped for a reversed traveller.
    pathAt(path, d, scratch);
    // Direction of travel: forward along the path, or backwards for a reversed traveller.
    const tx = Math.cos(scratch.heading) * l.dir;
    const ty = Math.sin(scratch.heading) * l.dir;
    // Left of travel is (-ty, tx); keep left.
    l.x = scratch.x - ty * l.lane;
    l.y = scratch.y + tx * l.lane;
    l.heading = Math.atan2(ty, tx);
  }
}

// Speed we can hold and still stop inside the gap (6 m/s^2), plus the leader's own pace.
function followingSpeed(gap: number, leaderSpeed: number, cruise: number): number {
  if (gap <= 0.2) return 0;
  return Math.min(cruise, Math.sqrt(2 * 6 * gap) + leaderSpeed * 0.9);
}

// Smooth speed controller shared by the looping traffic.
function approachSpeed(speed: number, desired: number, dt: number, accel = 2.6, brake = 7) {
  const delta = desired - speed;
  const rate = delta > 0 ? accel : brake;
  return speed + Math.max(-rate * dt, Math.min(rate * dt, delta));
}

export function stepTraffic(world: Traffic, player: Body, dt: number) {
  world.time += dt;
  const playerSpeed = Math.hypot(player.vx, player.vy);
  const pf = { x: Math.cos(player.heading), y: Math.sin(player.heading) };

  // ---- city traffic ----
  for (const c of world.cars) {
    const fx = Math.cos(c.heading);
    const fy = Math.sin(c.heading);
    let gap = Infinity;
    let leaderSpeed = 0;
    // Distance to the nearest thing in this car's way.
    const look = (x: number, y: number, size: number, speed: number) => {
      const ahead = (x - c.x) * fx + (y - c.y) * fy;
      const side = -(x - c.x) * fy + (y - c.y) * fx;
      if (ahead > 0 && ahead < 26 && Math.abs(side) < 2.1) {
        const g = ahead - size;
        if (g < gap) {
          gap = g;
          leaderSpeed = speed;
        }
      }
    };
    look(player.x, player.y, 5.4, playerSpeed * Math.max(0, pf.x * fx + pf.y * fy));
    // After a long wait, ignore other traffic so a junction cannot lock up for good.
    if (c.waiting < 9) for (const o of world.cars) if (o !== c) look(o.x, o.y, 5.4, o.speed);
    const blocked = gap < 26;

    if (!c.turning) {
      const d = unit(node(c.from), node(c.to));
      const b = node(c.to);
      const toLine = path(c).length - c.s;
      const light = lightAt(b.x, b.y, Math.abs(d.x) > 0.5 ? 0 : 1, world.time);
      // Too close to stop comfortably on amber: carry on.
      if (light === "red" || (light === "amber" && toLine > c.speed * c.speed * 0.12)) {
        if (toLine - 1 < gap) {
          gap = toLine - 1;
          leaderSpeed = 0;
        }
      }
      // Give way to anything already in the junction.
      for (const o of world.cars) {
        if (o === c || !o.turning) continue;
        const jx = node(c.to);
        if (Math.hypot(o.x - jx.x, o.y - jx.y) < 16 && Math.hypot(c.x - jx.x, c.y - jx.y) < 18) {
          gap = Math.min(gap, 4);
          leaderSpeed = 0;
        }
      }
    }

    c.stunned = Math.max(0, c.stunned - dt);
    const cruise = c.turning ? 6.5 : c.cruise;
    // Desired speed: cruise, or whatever keeps a comfortable gap to the leader.
    const desired = c.stunned > 0 ? 0 : followingSpeed(gap, leaderSpeed, cruise);
    c.speed = Math.max(0, approachSpeed(c.speed, desired, dt, 2.4, 8.5));
    c.waiting = blocked && c.speed < 0.3 ? c.waiting + dt : c.speed > 2 ? 0 : c.waiting;
    c.s += c.speed * dt;

    const { length } = path(c);
    if (c.s >= length) {
      c.s -= length;
      if (c.turning) {
        c.from = c.to;
        c.to = c.next;
        c.next = chooseNext(c.from, c.to, world.rand);
      }
      c.turning = !c.turning;
    }
    // Ease back into the lane after a bump.
    const settle = c.stunned > 0 ? 1 : Math.exp(-dt * 0.8);
    c.ox *= settle;
    c.oy *= settle;
    place(c);
  }

  // ---- highway and roundabout traffic ----
  for (const l of world.loopers) {
    const path = LOOPS[l.path];
    const tx = Math.cos(l.heading) * l.dir;
    const ty = Math.sin(l.heading) * l.dir;
    let gap = Infinity;
    let leaderSpeed = 0;
    // Vehicles ahead on the same loop and in the same direction.
    for (const o of world.loopers) {
      if (o === l || o.path !== l.path || o.dir !== l.dir) continue;
      const ox = Math.cos(o.heading) * o.dir;
      const oy = Math.sin(o.heading) * o.dir;
      if (ox * tx + oy * ty < 0.5) continue;
      const ahead = (o.x - l.x) * tx + (o.y - l.y) * ty;
      const side = -(o.x - l.x) * ty + (o.y - l.y) * tx;
      if (ahead > 0 && ahead < 45 && Math.abs(side) < 3.0) {
        const g = ahead - 5.8;
        if (g < gap) {
          gap = g;
          leaderSpeed = o.speed;
        }
      }
    }
    // And the player, if they are in the way.
    {
      const ahead = (player.x - l.x) * tx + (player.y - l.y) * ty;
      const side = -(player.x - l.x) * ty + (player.y - l.y) * tx;
      if (ahead > 0 && ahead < 40 && Math.abs(side) < 3.2) {
        const g = ahead - 5.8;
        if (g < gap) {
          gap = g;
          leaderSpeed = playerSpeed * Math.max(0, pf.x * tx + pf.y * ty);
        }
      }
    }
    l.stunned = Math.max(0, l.stunned - dt);

    // Pull out to overtake when the car ahead is slower, if the outer lane is clear.
    if (l.path === 0) {
      const committed = Math.abs(l.laneTarget - 1.75) > 0.05;
      if (!committed && gap < 18 && leaderSpeed < l.cruise - 1.5) {
        let clear = true;
        for (const o of world.loopers) {
          if (o === l || o.path !== l.path || o.dir !== l.dir) continue;
          const ahead = (o.x - l.x) * tx + (o.y - l.y) * ty;
          const side = -(o.x - l.x) * ty + (o.y - l.y) * tx;
          if (ahead > -9 && ahead < 30 && side > 1.2) {
            clear = false;
            break;
          }
        }
        if (clear) l.laneTarget = 5.35;
      } else if (committed && gap > 32) {
        l.laneTarget = 1.75;
      }
      l.lane += (l.laneTarget - l.lane) * Math.min(1, dt * 1.7);
    }

    const desired = l.stunned > 0 ? 0 : followingSpeed(gap, leaderSpeed, l.cruise);
    l.speed = Math.max(0, approachSpeed(l.speed, desired, dt, 3.2, 8.5));
    l.s += l.speed * dt * l.dir;
    // Keep s within one lap so the maths never drifts.
    if (l.s > path.length || l.s < 0) l.s = ((l.s % path.length) + path.length) % path.length;
    placeLooper([l]);
  }

  // ---- pedestrians ----
  for (const p of world.people) {
    p.s += p.dir * p.pace * dt;
    p.phase += p.pace * dt * 4.2;
    const base = pavement(p.block, p.s);
    p.heading = p.dir > 0 ? base.heading : base.heading + Math.PI;
    p.dodge.x *= Math.exp(-dt * 0.7);
    p.dodge.y *= Math.exp(-dt * 0.7);
    // People get out of the way of the player's car.
    for (const offset of CAR_CIRCLES) {
      const cx = player.x + Math.cos(player.heading) * offset;
      const cy = player.y + Math.sin(player.heading) * offset;
      const dx = base.x + p.dodge.x - cx;
      const dy = base.y + p.dodge.y - cy;
      const d = Math.hypot(dx, dy) || 0.01;
      const space = CAR_RADIUS + 0.6 + Math.min(2.5, playerSpeed * 0.2);
      if (d < space) {
        p.dodge.x += (dx / d) * (space - d);
        p.dodge.y += (dy / d) * (space - d);
      }
    }
    p.x = base.x + p.dodge.x;
    p.y = base.y + p.dodge.y;
  }
}

// Collisions between the player and traffic. Returns the hardest impact speed.
export function collideTraffic(world: Traffic, car: Body, mass: number, inertia: number): number {
  let impact = 0;
  const test = (
    x: number,
    y: number,
    heading: number,
    speed: number,
    onHit: (depth: number, nx: number, ny: number, carOffset: number) => void,
  ) => {
    for (const a of CAR_CIRCLES) {
      for (const b of [1.2, -1.2]) {
        const ax = car.x + Math.cos(car.heading) * a;
        const ay = car.y + Math.sin(car.heading) * a;
        const bx = x + Math.cos(heading) * b;
        const by = y + Math.sin(heading) * b;
        const d = Math.hypot(ax - bx, ay - by);
        const min = CAR_RADIUS * 2;
        if (d >= min || d === 0) continue;
        onHit(min - d, (ax - bx) / d, (ay - by) / d, a);
        return speed;
      }
    }
  };
  for (const other of world.cars) {
    if (Math.hypot(other.x - car.x, other.y - car.y) > 7) continue;
    test(other.x, other.y, other.heading, other.speed, (depth, nx, ny, carOffset) => {
      // Share the overlap, so the other car is shoved too. The torque arm is the circle that
      // actually touched, not always the front one.
      const out = { impulse: 0 };
      const ovx = Math.cos(other.heading) * other.speed;
      const ovy = Math.sin(other.heading) * other.speed;
      const speed = hit(
        car,
        nx,
        ny,
        depth / 2,
        car.x + Math.cos(car.heading) * carOffset - nx * CAR_RADIUS,
        car.y + Math.sin(car.heading) * carOffset - ny * CAR_RADIUS,
        mass,
        inertia,
        ovx,
        ovy,
        TRAFFIC_MASS,
        out,
      );
      // Newton's third law: the traffic car takes the equal and opposite impulse along the normal,
      // and keeps the speed along its own heading.
      const dvx = (-out.impulse * nx) / TRAFFIC_MASS;
      const dvy = (-out.impulse * ny) / TRAFFIC_MASS;
      const along = Math.cos(other.heading) * (ovx + dvx) + Math.sin(other.heading) * (ovy + dvy);
      other.speed = Math.max(0, along);
      other.ox -= (nx * depth) / 2;
      other.oy -= (ny * depth) / 2;
      other.x -= (nx * depth) / 2;
      other.y -= (ny * depth) / 2;
      if (speed > 0.5) other.stunned = 2.5;
      impact = Math.max(impact, speed);
    });
  }
  for (const other of world.loopers) {
    if (Math.hypot(other.x - car.x, other.y - car.y) > 7) continue;
    test(other.x, other.y, other.heading, other.speed, (depth, nx, ny, carOffset) => {
      const speed = hit(
        car,
        nx,
        ny,
        depth / 2,
        car.x + Math.cos(car.heading) * carOffset - nx * CAR_RADIUS,
        car.y + Math.sin(car.heading) * carOffset - ny * CAR_RADIUS,
        mass,
        inertia,
        Math.cos(other.heading) * other.speed,
        Math.sin(other.heading) * other.speed,
      );
      other.stunned = Math.max(other.stunned, 1.6);
      other.speed *= 0.3;
      impact = Math.max(impact, speed);
    });
  }
  return impact;
}

// Counts and offsets for the renderer.
export function trafficCount(world: Traffic): number {
  return world.cars.length + world.loopers.length;
}
