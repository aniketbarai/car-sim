// Traffic (keeping left, as in India), traffic lights and pedestrians. No rendering.
import { CAR_CIRCLES, CAR_RADIUS, CITY, ROADS, ROAD_HALF, hit, mulberry32, type Body, type Point } from "./city";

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
  color: number;
  // Current pose, plus the displacement from being bumped.
  x: number;
  y: number;
  heading: number;
  ox: number;
  oy: number;
  stunned: number;
  waiting: number;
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

const node = ([i, j]: [number, number]): Point => ({ x: ROADS[i], y: ROADS[j] });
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
    .filter(([i, j]) => i >= 0 && j >= 0 && i < ROADS.length && j < ROADS.length && !(i === from[0] && j === from[1]));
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
    return { p0, p1: { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 }, p2, length: ROADS[1] - ROADS[0] - APPROACH * 2 };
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

export function createTraffic(carCount = 34, peopleCount = 430) {
  const rand = mulberry32(77);
  const cars: TrafficCar[] = [];
  const used = new Set<string>();
  while (cars.length < carCount) {
    const from: [number, number] = [Math.floor(rand() * 7), Math.floor(rand() * 7)];
    const to = chooseNext([-1, -1], from, rand);
    const key = `${from}>${to}`;
    if (used.has(key)) continue;
    used.add(key);
    const c: TrafficCar = {
      from, to, next: chooseNext(from, to, rand), turning: false, s: 10 + rand() * 40, speed: 0,
      color: Math.floor(rand() * 6), x: 0, y: 0, heading: 0, ox: 0, oy: 0, stunned: 0, waiting: 0,
    };
    place(c);
    // Keep the player's starting spot clear.
    if (Math.hypot(c.x, c.y) > 40) cars.push(c);
  }
  const people: Pedestrian[] = Array.from({ length: peopleCount }, (_, i) => ({
    block: i % CITY.blocks.length,
    s: rand() * 312,
    dir: rand() < 0.5 ? 1 : -1,
    pace: 1 + rand() * 0.7,
    x: 0, y: 0, heading: 0,
    dodge: { x: 0, y: 0 },
    phase: rand() * 6,
    color: Math.floor(rand() * 8),
  }));
  return { cars, people, rand, time: 0 };
}

export type Traffic = ReturnType<typeof createTraffic>;

export function stepTraffic(world: Traffic, player: Body, dt: number) {
  world.time += dt;
  const playerSpeed = Math.hypot(player.vx, player.vy);

  for (const c of world.cars) {
    const fx = Math.cos(c.heading);
    const fy = Math.sin(c.heading);
    // Distance to the nearest thing in this car's way.
    let gap = Infinity;
    const look = (x: number, y: number, size: number) => {
      const ahead = (x - c.x) * fx + (y - c.y) * fy;
      const side = -(x - c.x) * fy + (y - c.y) * fx;
      if (ahead > 0 && ahead < 22 && Math.abs(side) < 2.1) gap = Math.min(gap, ahead - size);
    };
    look(player.x, player.y, 2.4);
    // After a long wait, ignore other traffic so a junction cannot lock up for good.
    if (c.waiting < 9) for (const o of world.cars) if (o !== c) look(o.x, o.y, 2.2);
    const blocked = gap < 22;

    if (!c.turning) {
      const d = unit(node(c.from), node(c.to));
      const b = node(c.to);
      const toLine = path(c).length - c.s;
      const light = lightAt(b.x, b.y, Math.abs(d.x) > 0.5 ? 0 : 1, world.time);
      // Too close to stop comfortably on amber: carry on.
      if (light === "red" || (light === "amber" && toLine > c.speed * c.speed * 0.12)) gap = Math.min(gap, toLine + 2);
    }

    c.stunned = Math.max(0, c.stunned - dt);
    const cruise = c.turning ? 7 : 12;
    const safe = c.stunned > 0 ? 0 : Math.min(cruise, Math.sqrt(Math.max(0, gap - 2.5) * 8));
    c.speed += Math.max(-9 * dt, Math.min(3 * dt, safe - c.speed));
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
  for (const other of world.cars) {
    if (Math.hypot(other.x - car.x, other.y - car.y) > 7) continue;
    for (const a of CAR_CIRCLES) {
      for (const b of [1.2, -1.2]) {
        const ax = car.x + Math.cos(car.heading) * a;
        const ay = car.y + Math.sin(car.heading) * a;
        const bx = other.x + Math.cos(other.heading) * b;
        const by = other.y + Math.sin(other.heading) * b;
        const d = Math.hypot(ax - bx, ay - by);
        const min = CAR_RADIUS * 2;
        if (d >= min || d === 0) continue;
        const nx = (ax - bx) / d;
        const ny = (ay - by) / d;
        // Share the overlap, so the other car is shoved too.
        const speed = hit(
          car, nx, ny, (min - d) / 2, ax - nx * CAR_RADIUS, ay - ny * CAR_RADIUS, mass, inertia,
          Math.cos(other.heading) * other.speed, Math.sin(other.heading) * other.speed,
        );
        other.ox -= (nx * (min - d)) / 2;
        other.oy -= (ny * (min - d)) / 2;
        other.x -= (nx * (min - d)) / 2;
        other.y -= (ny * (min - d)) / 2;
        if (speed > 0.5) {
          other.stunned = 2.5;
          other.speed = 0;
        }
        impact = Math.max(impact, speed);
      }
    }
  }
  return impact;
}
