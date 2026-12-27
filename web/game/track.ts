// A closed circuit defined by control points, smoothed with a Catmull-Rom spline.
// Index 0 of the sampled centerline is the start/finish line.

export interface TrackPoint {
  x: number;
  y: number;
  // Distance along the track from the start line (m).
  s: number;
  // Unit tangent and left normal at this point.
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

export interface Track {
  name: string;
  points: TrackPoint[];
  length: number;
  halfWidth: number;
  startHeading: number;
}

const CONTROL: [number, number][] = [
  [0, 0],
  [120, 0],
  [200, 20],
  [240, 90],
  [200, 160],
  [110, 170],
  [60, 230],
  [-10, 250],
  [-90, 200],
  [-120, 120],
  [-200, 100],
  [-250, 40],
  [-230, -40],
  [-150, -70],
  [-120, -140],
  [-40, -160],
  [40, -130],
  [70, -60],
  [30, -20],
];

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export function buildTrack(name: string, control: [number, number][], samplesPerSeg = 24): Track {
  const n = control.length;
  const raw: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = control[(i - 1 + n) % n];
    const p1 = control[i];
    const p2 = control[(i + 1) % n];
    const p3 = control[(i + 2) % n];
    for (let k = 0; k < samplesPerSeg; k++) {
      const t = k / samplesPerSeg;
      raw.push({
        x: catmull(p0[0], p1[0], p2[0], p3[0], t),
        y: catmull(p0[1], p1[1], p2[1], p3[1], t),
      });
    }
  }

  const count = raw.length;
  const points: TrackPoint[] = [];
  let dist = 0;
  for (let i = 0; i < count; i++) {
    const cur = raw[i];
    const next = raw[(i + 1) % count];
    const prev = raw[(i - 1 + count) % count];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    points.push({ x: cur.x, y: cur.y, s: dist, tx, ty, nx: -ty, ny: tx });
    dist += Math.hypot(next.x - cur.x, next.y - cur.y);
  }

  const first = points[0];
  return {
    name,
    points,
    length: dist,
    halfWidth: 7,
    startHeading: Math.atan2(first.ty, first.tx),
  };
}

export const COASTLINE_LOOP = buildTrack("Coastline Loop", CONTROL);

export interface Nearest {
  index: number;
  distance: number; // distance from centerline (m)
  lateral: number; // signed lateral offset, + = left
}

// Brute-force nearest centerline point. Track has ~450 points; fine per frame.
export function nearestOnTrack(track: Track, x: number, y: number, hint: number): Nearest {
  const pts = track.points;
  const n = pts.length;
  let best = hint;
  let bestD2 = Infinity;
  // Search a window around the hint first for speed, then fall back to full scan.
  const window = 40;
  for (let k = -window; k <= window; k++) {
    const i = (hint + k + n) % n;
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  if (bestD2 > 60 * 60) {
    for (let i = 0; i < n; i++) {
      const dx = pts[i].x - x;
      const dy = pts[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = i;
      }
    }
  }
  const p = pts[best];
  const dx = x - p.x;
  const dy = y - p.y;
  const lateral = dx * p.nx + dy * p.ny;
  return { index: best, distance: Math.hypot(dx, dy), lateral };
}

// Surface grip for a point in the world: asphalt inside the road, a slightly lower
// grip on the kerb just outside it, and grass beyond that.
export const SURFACE = {
  asphalt: 1.0,
  kerb: 0.9,
  grass: 0.55,
} as const;

export function surfaceMuAt(track: Track, x: number, y: number): number {
  const pts = track.points;
  const n = pts.length;
  let best = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < n; i++) {
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  const p = pts[best];
  const lateral = Math.abs((x - p.x) * p.nx + (y - p.y) * p.ny);
  if (lateral <= track.halfWidth) return SURFACE.asphalt;
  if (lateral <= track.halfWidth + 0.9) return SURFACE.kerb;
  return SURFACE.grass;
}

// Bounds for the minimap: maps world coordinates into an SVG box of `width` x `height`.
export const TRACK_BOUNDS = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of COASTLINE_LOOP.points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const width = 180;
  const height = 180;
  const span = Math.max(maxX - minX, maxY - minY);
  const scale = (width - 16) / span;
  return { minX, minY, maxX, maxY, scale, width, height };
})();
