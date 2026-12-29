// Coastline Loop — world layout and spatial queries. Pure data, no rendering.
//
// Game coordinates: x east, y north, metres. three.js maps this to (x, height, -y).
//
// The world is a coastal city:
//   * a 7 x 7 grid of city streets (100 m blocks) in the middle,
//   * the Coastal Highway, a rounded-rectangle loop road at 420 m from the centre,
//   * four approach roads linking the city grid to the loop,
//   * a wide bay inlet on the south coast crossed by a causeway bridge,
//   * a tunnel through the northern ridge,
//   * a roundabout and a car park on the northern shore of the city.
//
// Everything drivable is flat (the vehicle model is planar); height is used for scenery only.

export interface Vec2 {
  x: number;
  y: number;
}
export type Point = Vec2;
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// ---------------------------------------------------------------- city grid
export const BLOCK = 100;
export const ROADS: number[] = [-300, -200, -100, 0, 100, 200, 300];
export const ROAD_HALF = 7;
export const SIDEWALK = 4;
export const CITY_LIMIT = 300;
export const EDGE = CITY_LIMIT + ROAD_HALF + SIDEWALK; // 311

// ---------------------------------------------------------------- coast
export const COAST = {
  half: 420, // loop road centreline, distance from the origin along the axes
  corner: 90, // radius of the loop's four corners
  halfWidth: 8, // loop road half width (two 4 m lanes plus shoulders)
  beachInner: -428, // beach starts at the outer edge of the highway
  beachOuter: -466,
  shoreline: -470,
  waterY: -2.2,
};

// Wide inlet that the coastal highway crosses on a causeway.
export const BAY = {
  halfWidth: 150,
  north: -412, // the shore sits on the inner edge of the highway
  south: COAST.shoreline,
};

// The causeway deck covers the highway where it crosses the bay.
export const BRIDGE = { x0: -BAY.halfWidth, x1: BAY.halfWidth, y0: -428, y1: -412 };

// Tunnel through the northern ridge: the highway runs east-west at y = 420.
export const TUNNEL = { x0: -100, x1: 100, y: 420, half: ROAD_HALF + 1 };

// Roundabout and car park on the northern shore, inside the loop.
export const ROUNDABOUT = { x: 250, y: 356, radius: 24, halfWidth: 6 };
export const PARKING = { x0: 320, y0: 334, x1: 392, y1: 380 };

export const WORLD = { minX: -556, maxX: 556, minY: -458, maxY: 556 };

// ---------------------------------------------------------------- path helper
export interface Path {
  points: Vec2[];
  cum: number[];
  length: number;
}

export function makePath(points: Vec2[]): Path {
  const cum: number[] = [0];
  for (let i = 1; i <= points.length; i++) {
    const a = points[i - 1];
    const b = points[i % points.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { points, cum, length: cum[points.length] };
}

// Position and heading a distance `s` along a closed path (wraps).
export function pathAt(path: Path, s: number, out: Vec2 & { heading: number }): Vec2 & { heading: number } {
  const len = path.length;
  let d = s % len;
  if (d < 0) d += len;
  let lo = 0;
  let hi = path.points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (path.cum[mid + 1] <= d) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.min(lo, path.points.length - 1);
  const a = path.points[i];
  const b = path.points[(i + 1) % path.points.length];
  const seg = path.cum[i + 1] - path.cum[i] || 1;
  const t = (d - path.cum[i]) / seg;
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.heading = Math.atan2(b.y - a.y, b.x - a.x);
  return out;
}

// The Coastal Highway centreline: a rounded rectangle, counter-clockwise.
export function ringPolyline(step = 12): Vec2[] {
  const h = COAST.half;
  const r = COAST.corner;
  const straight = h - r;
  const pts: Vec2[] = [];
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    const n = Math.max(8, Math.round((Math.abs(a1 - a0) * r) / step));
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      if (i === 0 && pts.length) continue;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
  };
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i < n; i++) pts.push({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n });
  };
  line(-straight, -h, straight, -h);
  arc(straight, -straight, -Math.PI / 2, 0);
  line(h, -straight, h, straight);
  arc(straight, straight, 0, Math.PI / 2);
  line(straight, h, -straight, h);
  arc(-straight, straight, Math.PI / 2, Math.PI);
  line(-h, straight, -h, -straight);
  arc(-straight, -straight, Math.PI, (3 * Math.PI) / 2);
  // Drop any duplicated closing point.
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (Math.hypot(last.x - first.x, last.y - first.y) < 1e-6) pts.pop();
  return pts;
}

export const RING: Path = makePath(ringPolyline(6));

function circle(cx: number, cy: number, r: number, n = 64): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
  });
}
export const ROUNDABOUT_PATH: Path = makePath(circle(ROUNDABOUT.x, ROUNDABOUT.y, ROUNDABOUT.radius, 72));

// ---------------------------------------------------------------- city content
export type BlockKind = "buildings" | "park" | "plaza";
export interface Building extends Box {
  height: number;
  style: number;
}
export interface TreePoint extends Vec2 {
  scale: number;
}
export interface LampPoint extends Vec2 {
  yaw: number;
}
export interface PolePoint extends Vec2 {
  road: [number, number];
}

export function mulberry32(seed: number) {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function generateCity() {
  const rand = mulberry32(2024);
  const blocks: (Box & { kind: BlockKind })[] = [];
  const buildings: Building[] = [];
  const trees: TreePoint[] = [];
  const lamps: LampPoint[] = [];
  const inset = ROAD_HALF + SIDEWALK;

  for (let i = 0; i < ROADS.length - 1; i++) {
    for (let j = 0; j < ROADS.length - 1; j++) {
      const box = {
        x0: ROADS[i] + inset,
        y0: ROADS[j] + inset,
        x1: ROADS[i + 1] - inset,
        y1: ROADS[j + 1] - inset,
      };
      const key = `${i},${j}`;
      const kind: BlockKind = ["1,1", "4,3", "2,4"].includes(key)
        ? "park"
        : ["3,2", "0,4"].includes(key)
          ? "plaza"
          : "buildings";
      blocks.push({ ...box, kind });

      if (kind === "buildings" && ["2,2", "5,1"].includes(key)) {
        // A mall: one large glass block with a few storeys of shops.
        buildings.push({
          x0: box.x0 + 4,
          y0: box.y0 + 4,
          x1: box.x1 - 4,
          y1: box.y1 - 4,
          height: 3.5 * 8,
          style: 2,
        });
      } else if (kind === "buildings") {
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
  // A belt of trees between the city and the loop road.
  for (let k = 0; k < 620; k++) {
    const along = -400 + rand() * 800;
    const out = (rand() < 0.5 ? -1 : 1) * (320 + rand() * 88);
    trees.push(
      rand() < 0.5
        ? { x: along, y: out, scale: 0.9 + rand() }
        : { x: out, y: along, scale: 0.9 + rand() },
    );
  }

  // Traffic light poles on two corners of every junction.
  const poles: PolePoint[] = [];
  for (const x of ROADS) {
    for (const y of ROADS) {
      for (const k of [-1, 1]) poles.push({ x: x + k * (ROAD_HALF + 0.6), y: y + k * (ROAD_HALF + 0.6), road: [x, y] });
    }
  }
  return { blocks, buildings, trees, lamps, poles };
}

export const CITY = generateCity();

// Coarse spatial index of the city content, used by the renderer and the minimap.
export const CITY_EXTENTS = { x0: -EDGE, y0: -EDGE, x1: EDGE, y1: EDGE };

// ---------------------------------------------------------------- scenery data
function coastalProps() {
  const rand = mulberry32(4711);
  const palms: TreePoint[] = [];
  const rocks: { x: number; y: number; scale: number; yaw: number }[] = [];
  const lamps: LampPoint[] = [];

  // Palms line the beach either side of the bay.
  for (let x = -400; x <= 400; x += 17) {
    if (Math.abs(x) < BAY.halfWidth + 8) continue;
    const jitter = (rand() - 0.5) * 5;
    palms.push({ x: x + jitter, y: COAST.beachInner - 5 - rand() * 6, scale: 0.85 + rand() * 0.35 });
    if (rand() < 0.35) palms.push({ x: x + 9, y: COAST.beachInner - 22 - rand() * 8, scale: 0.8 + rand() * 0.3 });
  }
  // Rocks along the waterline and the bay cliffs.
  for (let x = -430; x <= 430; x += 9) {
    if (Math.abs(x) < BAY.halfWidth - 2) continue;
    if (rand() < 0.55) rocks.push({ x, y: COAST.shoreline + 1 + rand() * 4, scale: 0.7 + rand() * 1.6, yaw: rand() * 6.28 });
  }
  for (let y = COAST.shoreline + 6; y < BAY.north; y += 11) {
    for (const side of [-1, 1]) {
      if (rand() < 0.6) rocks.push({ x: side * (BAY.halfWidth + 1.5), y, scale: 0.9 + rand() * 1.5, yaw: rand() * 6.28 });
    }
  }
  // Palm clumps near the roundabout and the car park.
  for (let k = 0; k < 14; k++) {
    const a = rand() * Math.PI * 2;
    const r = 8 + rand() * 14;
    palms.push({ x: ROUNDABOUT.x + Math.cos(a) * r, y: ROUNDABOUT.y + Math.sin(a) * r, scale: 0.9 + rand() * 0.4 });
  }

  // Highway lighting every 46 m, alternating sides.
  const p = { x: 0, y: 0, heading: 0 };
  for (let s = 0; s < RING.length; s += 46) {
    pathAt(RING, s, p);
    const side = Math.round(s / 46) % 2 === 0 ? 1 : -1;
    const nx = -Math.sin(p.heading) * side * (COAST.halfWidth + 1.4);
    const ny = Math.cos(p.heading) * side * (COAST.halfWidth + 1.4);
    lamps.push({ x: p.x + nx, y: p.y + ny, yaw: Math.atan2(-nx, -ny) });
  }
  return { palms, rocks, lamps };
}

export const SCENERY = coastalProps();

// ---------------------------------------------------------------- surfaces
export type SurfaceKind = "asphalt" | "paving" | "grass" | "sand" | "rock" | "water";

export interface Surface {
  kind: SurfaceKind;
  mu: number;
  name: string;
}

const MU: Record<SurfaceKind, number> = {
  asphalt: 1,
  paving: 0.9,
  grass: 0.72,
  sand: 0.62,
  rock: 0.82,
  water: 0.32,
};

const CACHE: Surface = { kind: "asphalt", mu: 1, name: "" };
function surface(kind: SurfaceKind, name: string): Surface {
  CACHE.kind = kind;
  CACHE.mu = MU[kind];
  CACHE.name = name;
  return CACHE;
}

// Note: surfaceAt reuses one small object. Read `.mu`/`.name` immediately; do not hold it.

// Signed distance from a point to the Coastal Highway centreline.
export function ringDistance(x: number, y: number): number {
  const h = COAST.half - COAST.corner;
  const qx = Math.abs(x) - h;
  const qy = Math.abs(y) - h;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - COAST.corner;
}

export function distanceToRoundabout(x: number, y: number): number {
  return Math.hypot(x - ROUNDABOUT.x, y - ROUNDABOUT.y);
}

export function inBay(x: number, y: number): boolean {
  return Math.abs(x) <= BAY.halfWidth && y <= BAY.north;
}

export function onBridge(x: number, y: number): boolean {
  return x > BRIDGE.x0 && x < BRIDGE.x1 && y < BRIDGE.y1 + 10 && y > BRIDGE.y0 - 4;
}

export function inTunnel(x: number, y: number): boolean {
  return x > TUNNEL.x0 && x < TUNNEL.x1 && Math.abs(y - TUNNEL.y) < TUNNEL.half + 1;
}

function onApproach(x: number, y: number): boolean {
  if (Math.abs(x) <= ROAD_HALF && Math.abs(y) > CITY_LIMIT - 6 && Math.abs(y) <= COAST.half + 1) return true;
  if (Math.abs(y) <= ROAD_HALF && Math.abs(x) > CITY_LIMIT - 6 && Math.abs(x) <= COAST.half + 1) return true;
  return false;
}

function nearGridRoad(v: number): boolean {
  const nearest = Math.round(v / BLOCK) * BLOCK;
  return Math.abs(v - nearest) <= ROAD_HALF && Math.abs(v) <= CITY_LIMIT + ROAD_HALF;
}

// Grip and the human-readable name of the surface under a point.
export function surfaceAt(x: number, y: number): Surface {
  // Highway, approaches, bridge and tunnel first: they are the fastest way round.
  if (Math.abs(ringDistance(x, y)) <= COAST.halfWidth) {
    if (inTunnel(x, y)) return surface("asphalt", "Ridge Tunnel");
    if (x > BRIDGE.x0 && x < BRIDGE.x1 && y < BRIDGE.y1 + 8) return surface("asphalt", "Bay Causeway");
    return surface("asphalt", "Coastal Highway");
  }
  if (onApproach(x, y)) return surface("asphalt", "Coastal Approach");

  const round = distanceToRoundabout(x, y);
  if (round <= ROUNDABOUT.radius + ROUNDABOUT.halfWidth && round >= ROUNDABOUT.radius - ROUNDABOUT.halfWidth)
    return surface("asphalt", "Seaside Roundabout");
  if (round < ROUNDABOUT.radius - ROUNDABOUT.halfWidth) return surface("grass", "Roundabout Green");
  // Spurs connecting the roundabout to the highway and the car park.
  if (Math.abs(x - ROUNDABOUT.x) <= ROAD_HALF && y > ROUNDABOUT.y && y <= COAST.half) return surface("asphalt", "Roundabout Link");
  if (Math.abs(y - ROUNDABOUT.y) <= ROAD_HALF && x > ROUNDABOUT.x && x <= PARKING.x0 + 2) return surface("asphalt", "Car Park Road");
  if (x >= PARKING.x0 && x <= PARKING.x1 && y >= PARKING.y0 && y <= PARKING.y1) return surface("paving", "Seaside Car Park");

  if (Math.abs(x) <= BAY.halfWidth && y <= BAY.north) return surface("water", "The Bay");
  if (y <= COAST.shoreline) return surface("water", "Open Sea");
  if (y <= COAST.beachInner) return surface("sand", "Beach");
  if (y > COAST.beachInner - 6 && Math.abs(x) < BAY.halfWidth + 6 && y < COAST.beachInner + 4)
    return surface("sand", "Beach");

  if (nearGridRoad(x) || nearGridRoad(y)) return surface("asphalt", "City Street");
  if (Math.abs(x) <= EDGE && Math.abs(y) <= EDGE) {
    const block = CITY.blocks.find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
    if (block?.kind === "park") return surface("grass", "City Park");
    if (block?.kind === "plaza") return surface("paving", "City Plaza");
    return surface("paving", "City Block");
  }
  if (Math.abs(x) > 452 || y > 436) return surface("rock", "Hillside");
  return surface("grass", "Coastal Grass");
}

// Fast grip-only query for the physics loop.
export function surfaceMuAt(x: number, y: number): number {
  return surfaceAt(x, y).mu;
}

export function surfaceNameAt(x: number, y: number): string {
  return surfaceAt(x, y).name;
}

export function areaAt(x: number, y: number): string {
  if (inTunnel(x, y) && Math.abs(ringDistance(x, y)) <= COAST.halfWidth) return "Ridge Tunnel";
  if (x > BRIDGE.x0 && x < BRIDGE.x1 && y < BRIDGE.y1 + 8 && Math.abs(ringDistance(x, y)) <= COAST.halfWidth)
    return "Bay Causeway";
  if (Math.abs(ringDistance(x, y)) <= COAST.halfWidth + 1) return "Coastal Highway";
  if (onApproach(x, y)) return "Coastal Approach";
  if (distanceToRoundabout(x, y) <= ROUNDABOUT.radius + ROUNDABOUT.halfWidth) return "Seaside Roundabout";
  if (y <= COAST.shoreline + 2) return "Open Sea";
  if (Math.abs(x) <= BAY.halfWidth && y <= BAY.north) return "The Bay";
  if (y <= COAST.beachInner) return "Beach";
  if (x >= PARKING.x0 && x <= PARKING.x1 && y >= PARKING.y0 && y <= PARKING.y1) return "Car Park";
  if (Math.abs(x) <= EDGE && Math.abs(y) <= EDGE) {
    const block = CITY.blocks.find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
    if (block?.kind === "park") return "City Park";
    if (block?.kind === "plaza") return "City Plaza";
    if (nearGridRoad(x) || nearGridRoad(y)) return "City Street";
    return "Downtown";
  }
  if (Math.abs(x) > 452 || y > 436) return "Hillside";
  return "Coastal Grass";
}

// ---------------------------------------------------------------- collisions
const CELL = 25;
type Solid = { box: Box } | { x: number; y: number; r: number };
const grid = new Map<string, Solid[]>();

function add(solid: Solid, x0: number, y0: number, x1: number, y1: number) {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
    for (let j = Math.floor(y0 / CELL); j <= Math.floor(y1 / CELL); j++) {
      const key = `${i},${j}`;
      const cell = grid.get(key);
      if (cell) cell.push(solid);
      else grid.set(key, [solid]);
    }
  }
}
const addBox = (b: Box) => add({ box: b }, b.x0, b.y0, b.x1, b.y1);
const addCircle = (x: number, y: number, r: number) => add({ x, y, r }, x - r, y - r, x + r, y + r);

for (const b of CITY.buildings) addBox(b);
for (const t of CITY.trees) addCircle(t.x, t.y, 0.35 * t.scale);
for (const l of CITY.lamps) addCircle(l.x, l.y, 0.18);
for (const s of SCENERY.lamps) addCircle(s.x, s.y, 0.2);
for (const p of CITY.poles) addCircle(p.x, p.y, 0.18);

// The roundabout island is a kerbed garden: drive round it, not over it.
addCircle(ROUNDABOUT.x, ROUNDABOUT.y, ROUNDABOUT.radius - ROUNDABOUT.halfWidth);
// Tunnel walls, the bay cliffs and the causeway parapets.
addBox({ x0: TUNNEL.x0 - 4, y0: TUNNEL.y + TUNNEL.half, x1: TUNNEL.x1 + 4, y1: TUNNEL.y + 12 });
addBox({ x0: TUNNEL.x0 - 4, y0: TUNNEL.y - 12, x1: TUNNEL.x1 + 4, y1: TUNNEL.y - TUNNEL.half });
addBox({ x0: -BAY.halfWidth - 2, y0: BRIDGE.y0 - 2, x1: BAY.halfWidth + 2, y1: BRIDGE.y0 });
addBox({ x0: -BAY.halfWidth - 2, y0: BRIDGE.y1, x1: BAY.halfWidth + 2, y1: BRIDGE.y1 + 2 });
addBox({ x0: -BAY.halfWidth - 2, y0: BAY.south, x1: -BAY.halfWidth, y1: BAY.north });
addBox({ x0: BAY.halfWidth, y0: BAY.south, x1: BAY.halfWidth + 2, y1: BAY.north });
// Hillsides that border the drivable area.
addBox({ x0: WORLD.minX, y0: 437, x1: -102, y1: WORLD.maxY });
addBox({ x0: 102, y0: 437, x1: WORLD.maxX, y1: WORLD.maxY });
addBox({ x0: 452, y0: WORLD.minY, x1: WORLD.maxX, y1: WORLD.maxY });
addBox({ x0: WORLD.minX, y0: WORLD.minY, x1: -452, y1: WORLD.maxY });

/**
 * Register a thin roadside obstacle (sign post, barrier post) with the collision grid.
 * Called while the environment is built, before the player starts driving.
 */
export function addRoadsideSolid(x: number, y: number, r: number) {
  addCircle(x, y, r);
}

export function pointBlocked(x: number, y: number, margin = 0): boolean {
  const cell = grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`);
  if (!cell) return false;
  for (const s of cell) {
    if ("box" in s) {
      if (x > s.box.x0 - margin && x < s.box.x1 + margin && y > s.box.y0 - margin && y < s.box.y1 + margin) return true;
    } else if (Math.hypot(x - s.x, y - s.y) < s.r + margin) return true;
  }
  return false;
}

// Kept for older call sites.
export const insideBuilding = pointBlocked;

// The player's car as three circles along its length.
export const CAR_CIRCLES = [1.3, -0.1, -1.45];
export const CAR_RADIUS = 1.0;

export interface Body {
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  yawRate: number;
}

// Pushes the car out of one obstacle with a rigid-body impulse.
// (nx, ny) points away from the obstacle; (px, py) is the contact point on the car. The obstacle
// is a wall unless `otherMass` is given, in which case both bodies share the impulse. Returns the
// impact speed, and reports the normal impulse in `out` so the other body can take its share.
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
  otherMass = Infinity,
  out: { impulse: number } | null = null,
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
  // Inverse effective mass for an impulse at the contact along (dx, dy). With a movable obstacle
  // the two masses add in the denominator: 1/m1 + 1/m2.
  const invMass = 1 / mass + 1 / otherMass;
  const effective = (dx: number, dy: number) => 1 / (invMass + (rx * dy - ry * dx) ** 2 / inertia);
  const jn = -1.2 * vn * effective(nx, ny); // restitution 0.2
  impulse(nx, ny, jn);
  if (out) out.impulse = jn;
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

// Buildings, props, walls, the water and the edge of the world.
// Returns the hardest impact speed.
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
    if (Math.abs(cx) > WORLD.maxX) contact(-Math.sign(cx), 0, Math.abs(cx) - WORLD.maxX);
    if (cy > WORLD.maxY) contact(0, -1, cy - WORLD.maxY);
    if (cy < WORLD.minY) contact(0, 1, WORLD.minY - cy);
  }
  return impact;
}

// ---------------------------------------------------------------- spawn
// On the coastal highway, just east of the causeway, facing east along the coast.
export const SPAWN = { x: 196, y: -416.5, heading: 0 };

// ---------------------------------------------------------------- recovery
// Where to put the car after a reset: the nearest lane of the nearest road,
// keeping left like the traffic does.
export function nearestRoadPose(x: number, y: number): { x: number; y: number; heading: number } {
  let best: { x: number; y: number; heading: number; d: number } | null = null;

  // Coastal highway: closest point on the loop's centreline.
  const pts = RING.points;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) continue;
    let t = ((x - a.x) * dx + (y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const d = Math.hypot(x - px, y - py);
    if (!best || d < best.d) {
      const heading = Math.atan2(dy, dx);
      best = { x: px - Math.sin(heading) * 4.1, y: py + Math.cos(heading) * 4.1, heading, d };
    }
  }

  // City grid: the nearest street centreline, within the city limits.
  if (Math.abs(x) <= EDGE + 40 && Math.abs(y) <= EDGE + 40) {
    const roadX = Math.max(-300, Math.min(300, Math.round(x / BLOCK) * BLOCK));
    const roadY = Math.max(-300, Math.min(300, Math.round(y / BLOCK) * BLOCK));
    const dx = Math.abs(x - roadX);
    const dy = Math.abs(y - roadY);
    if (dx < dy) {
      const cx = roadX - 4.1; // northbound keeps left (west side)
      const cy = Math.max(-290, Math.min(290, y));
      const d = Math.hypot(x - cx, y - cy);
      if (!best || d < best.d) best = { x: cx, y: cy, heading: Math.PI / 2, d };
    } else {
      const cy = roadY + 4.1; // eastbound keeps left (north side)
      const cx = Math.max(-290, Math.min(290, x));
      const d = Math.hypot(x - cx, y - cy);
      if (!best || d < best.d) best = { x: cx, y: cy, heading: 0, d };
    }
  }
  const out = best ?? { x: SPAWN.x, y: SPAWN.y, heading: SPAWN.heading, d: 0 };
  return { x: out.x, y: out.y, heading: out.heading };
}
