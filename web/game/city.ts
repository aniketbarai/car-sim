// City layout and static collisions. Pure data, no rendering.
// Game coordinates: x east, y north (left of a car heading east), metres.

export const BLOCK = 100; // distance between road centrelines
export const ROADS = [-300, -200, -100, 0, 100, 200, 300];
export const ROAD_HALF = 7;
export const SIDEWALK = 4;
export const EDGE = 300 + ROAD_HALF + SIDEWALK;
export const WORLD_LIMIT = 345;

export type BlockKind = "buildings" | "park" | "plaza";
export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface Building extends Box { height: number; style: number }
export interface Point { x: number; y: number }

export function mulberry32(seed: number) {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function generate() {
  const rand = mulberry32(2024);
  const blocks: (Box & { kind: BlockKind })[] = [];
  const buildings: Building[] = [];
  const trees: (Point & { scale: number })[] = [];
  const lamps: (Point & { yaw: number })[] = [];
  const inset = ROAD_HALF + SIDEWALK;

  for (let i = 0; i < ROADS.length - 1; i++) {
    for (let j = 0; j < ROADS.length - 1; j++) {
      const box = { x0: ROADS[i] + inset, y0: ROADS[j] + inset, x1: ROADS[i + 1] - inset, y1: ROADS[j + 1] - inset };
      const key = `${i},${j}`;
      const kind: BlockKind = ["1,1", "4,3", "2,4"].includes(key) ? "park" : ["3,2", "0,4"].includes(key) ? "plaza" : "buildings";
      blocks.push({ ...box, kind });

      if (kind === "buildings") {
        const downtown = Math.max(0, 1 - Math.hypot(box.x0 + 39, box.y0 + 39) / 260);
        const w = (box.x1 - box.x0) / 3;
        const d = (box.y1 - box.y0) / 3;
        for (let a = 0; a < 3; a++) {
          for (let b = 0; b < 3; b++) {
            if (a === 1 && b === 1) continue; // courtyard
            const gap = () => 1 + rand() * 3;
            buildings.push({
              x0: box.x0 + a * w + gap(),
              y0: box.y0 + b * d + gap(),
              x1: box.x0 + (a + 1) * w - gap(),
              y1: box.y0 + (b + 1) * d - gap(),
              height: 3.5 * Math.round(2 + rand() * 4 + downtown * downtown * rand() * 18),
              style: Math.floor(rand() * 4),
            });
          }
        }
      } else if (kind === "park") {
        for (let k = 0; k < 45; k++) {
          trees.push({ x: box.x0 + 4 + rand() * 70, y: box.y0 + 4 + rand() * 70, scale: 0.7 + rand() * 0.6 });
        }
      }
    }
  }

  // Street trees and lamps along the pavements, clear of the junctions.
  for (const r of ROADS) {
    for (let s = -275; s <= 275; s += 25) {
      if (ROADS.some((c) => Math.abs(s - c) < 18)) continue;
      for (const side of [-1, 1]) {
        const off = r + side * (ROAD_HALF + 0.9);
        const alternate = Math.round((s + 275) / 25) % 2 === 0;
        if (alternate) {
          lamps.push({ x: s, y: off, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 });
          lamps.push({ x: off, y: s, yaw: side > 0 ? Math.PI : 0 });
        } else {
          trees.push({ x: s, y: off, scale: 0.6 });
          trees.push({ x: off, y: s, scale: 0.6 });
        }
      }
    }
  }
  // A belt of trees around the city.
  for (let k = 0; k < 420; k++) {
    const along = -360 + rand() * 720;
    const out = (rand() < 0.5 ? -1 : 1) * (322 + rand() * 60);
    trees.push(rand() < 0.5 ? { x: along, y: out, scale: 0.9 + rand() } : { x: out, y: along, scale: 0.9 + rand() });
  }

  // Traffic light poles on two corners of every junction.
  const poles: (Point & { road: [number, number] })[] = [];
  for (const x of ROADS) {
    for (const y of ROADS) {
      for (const k of [-1, 1]) poles.push({ x: x + k * (ROAD_HALF + 0.6), y: y + k * (ROAD_HALF + 0.6), road: [x, y] });
    }
  }
  return { blocks, buildings, trees, lamps, poles };
}

export const CITY = generate();

// Tyre grip at a point.
export function surfaceMuAt(x: number, y: number): number {
  if (Math.abs(x) > EDGE || Math.abs(y) > EDGE) return 0.55; // grass
  const fromRoad = (v: number) => Math.abs(v - Math.max(-300, Math.min(300, Math.round(v / BLOCK) * BLOCK)));
  if (fromRoad(x) <= ROAD_HALF || fromRoad(y) <= ROAD_HALF) return 1; // asphalt
  const block = CITY.blocks.find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
  if (block?.kind === "park") return 0.6;
  return 0.92; // paving
}

// ---------- static collision ----------
const CELL = 25;
type Solid = { box: Box } | { x: number; y: number; r: number };
const grid = new Map<string, Solid[]>();
function add(solid: Solid, x0: number, y0: number, x1: number, y1: number) {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
    for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
      const key = `${i},${j}`;
      grid.set(key, [...(grid.get(key) ?? []), solid]);
    }
  }
}
const addCircle = (x: number, y: number, r: number) => add({ x, y, r }, x - r, y - r, x + r, y + r);
for (const b of CITY.buildings) add({ box: b }, b.x0, b.y0, b.x1, b.y1);
for (const t of CITY.trees) addCircle(t.x, t.y, 0.35 * t.scale);
for (const l of CITY.lamps) addCircle(l.x, l.y, 0.18);
for (const p of CITY.poles) addCircle(p.x, p.y, 0.18);

export function insideBuilding(x: number, y: number, margin = 0): boolean {
  return (grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []).some(
    (s) => "box" in s && x > s.box.x0 - margin && x < s.box.x1 + margin && y > s.box.y0 - margin && y < s.box.y1 + margin,
  );
}

// The player's car as three circles along its length.
export const CAR_CIRCLES = [1.3, -0.1, -1.45];
export const CAR_RADIUS = 1.0;

export interface Body { x: number; y: number; heading: number; vx: number; vy: number; yawRate: number }

// Pushes the car out of one obstacle with a rigid-body impulse.
// (nx, ny) points away from the obstacle. Returns the impact speed.
export function hit(
  car: Body,
  nx: number,
  ny: number,
  depth: number,
  px: number,
  py: number,
  mass: number,
  inertia: number,
  otherVx = 0,
  otherVy = 0,
): number {
  car.x += nx * depth;
  car.y += ny * depth;
  const cos = Math.cos(car.heading);
  const sin = Math.sin(car.heading);
  let wx = car.vx * cos - car.vy * sin;
  let wy = car.vx * sin + car.vy * cos;
  const rx = px - car.x;
  const ry = py - car.y;
  const relX = wx - car.yawRate * ry - otherVx;
  const relY = wy + car.yawRate * rx - otherVy;
  const vn = relX * nx + relY * ny;
  if (vn >= 0) return 0;

  const impulse = (dx: number, dy: number, j: number) => {
    wx += (dx * j) / mass;
    wy += (dy * j) / mass;
    car.yawRate += ((rx * dy - ry * dx) * j) / inertia;
  };
  const effective = (dx: number, dy: number) => 1 / (1 / mass + (rx * dy - ry * dx) ** 2 / inertia);
  const jn = -1.2 * vn * effective(nx, ny); // restitution 0.2
  impulse(nx, ny, jn);
  // Scraping friction along the surface.
  const tx = -ny;
  const ty = nx;
  const vt = relX * tx + relY * ty;
  const jt = -Math.sign(vt) * Math.min(Math.abs(vt) * effective(tx, ty), 0.35 * jn);
  impulse(tx, ty, jt);

  car.vx = wx * cos + wy * sin;
  car.vy = -wx * sin + wy * cos;
  return -vn;
}

// Buildings, trees, poles and the edge of the world. Returns the hardest impact speed.
export function collideStatic(car: Body, mass: number, inertia: number): number {
  let impact = 0;
  for (const offset of CAR_CIRCLES) {
    const cx = car.x + Math.cos(car.heading) * offset;
    const cy = car.y + Math.sin(car.heading) * offset;
    const contact = (nx: number, ny: number, depth: number) => {
      impact = Math.max(impact, hit(car, nx, ny, depth, cx - nx * CAR_RADIUS, cy - ny * CAR_RADIUS, mass, inertia));
    };
    for (const s of grid.get(`${Math.floor(cx / CELL)},${Math.floor(cy / CELL)}`) ?? []) {
      if ("box" in s) {
        const b = s.box;
        const qx = Math.max(b.x0, Math.min(b.x1, cx));
        const qy = Math.max(b.y0, Math.min(b.y1, cy));
        const d = Math.hypot(cx - qx, cy - qy);
        if (d > 0 && d < CAR_RADIUS) contact((cx - qx) / d, (cy - qy) / d, CAR_RADIUS - d);
      } else {
        const d = Math.hypot(cx - s.x, cy - s.y);
        if (d > 0 && d < CAR_RADIUS + s.r) contact((cx - s.x) / d, (cy - s.y) / d, CAR_RADIUS + s.r - d);
      }
    }
    if (Math.abs(cx) > WORLD_LIMIT) contact(-Math.sign(cx), 0, Math.abs(cx) - WORLD_LIMIT);
    if (Math.abs(cy) > WORLD_LIMIT) contact(0, -Math.sign(cy), Math.abs(cy) - WORLD_LIMIT);
  }
  return impact;
}
