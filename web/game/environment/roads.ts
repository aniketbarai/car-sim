// Asphalt: city streets, the coastal highway, the roundabout and the car park, with
// painted markings, kerbs and pavements.
import * as THREE from "three";
import {
  CITY,
  COAST,
  EDGE,
  PARKING,
  ROADS,
  ROAD_HALF,
  RING,
  ROUNDABOUT,
  SIDEWALK,
  mulberry32,
} from "@/game/world";
import { addMerged, asphaltTexture, dashesAlong, flat, speckle, std } from "./common";

export function buildRoads(): THREE.Group {
  const group = new THREE.Group();
  group.name = "roads";
  const asphalt = asphaltTexture(7);
  const asphaltMat = std({ map: asphalt, roughness: 0.92, bumpMap: asphalt, bumpScale: 0.035 });
  const pavingTex = speckle([146, 142, 134], 24, 9, 4);
  const pavingMat = std({ map: pavingTex, roughness: 0.95, bumpMap: pavingTex, bumpScale: 0.05 });
  const kerbMat = std({ color: 0xc4c1b8, roughness: 0.8 });
  const whiteMat = std({ color: 0xdedcd4, roughness: 0.75 });
  const yellowMat = std({ color: 0xd8a824, roughness: 0.8 });

  // ---- city asphalt ----
  addMerged(group, [flat(-EDGE, -EDGE, EDGE, EDGE, 0, 14)], asphaltMat);

  const paving: THREE.BufferGeometry[] = [];
  const grass: THREE.BufferGeometry[] = [];
  const plaza: THREE.BufferGeometry[] = [];
  const kerbs: THREE.BufferGeometry[] = [];
  const bays: THREE.BufferGeometry[] = [];
  for (const b of CITY.blocks) {
    const s = SIDEWALK;
    paving.push(flat(b.x0 - s, b.y0 - s, b.x1 + s, b.y1 + s, 0.012, 4));
    if (b.kind === "park") grass.push(flat(b.x0, b.y0, b.x1, b.y1, 0.02, 8));
    if (b.kind === "plaza") {
      plaza.push(flat(b.x0, b.y0, b.x1, b.y1, 0.02, 6));
      for (let x = b.x0 + 8; x < b.x1 - 6; x += 3) bays.push(flat(x, b.y0 + 2, x + 0.12, b.y0 + 8, 0.028));
    }
    const [x0, y0, x1, y1] = [b.x0 - s, b.y0 - s, b.x1 + s, b.y1 + s];
    kerbs.push(flat(x0, y0, x1, y0 + 0.3, 0.025), flat(x0, y1 - 0.3, x1, y1, 0.025));
    kerbs.push(flat(x0, y0, x0 + 0.3, y1, 0.025), flat(x1 - 0.3, y0, x1, y1, 0.025));
  }
  // Pavement around the outside of the city.
  const o = 300 + ROAD_HALF;
  paving.push(flat(-EDGE, o, EDGE, EDGE, 0.012, 4), flat(-EDGE, -EDGE, EDGE, -o, 0.012, 4));
  paving.push(flat(o, -o, EDGE, o, 0.012, 4), flat(-EDGE, -o, -o, o, 0.012, 4));
  addMerged(group, paving, pavingMat);
  addMerged(group, grass, std({ map: speckle([86, 122, 56], 50, 4), roughness: 1 }));
  addMerged(group, plaza, pavingMat);
  addMerged(group, kerbs, kerbMat);

  // ---- city markings ----
  const white: THREE.BufferGeometry[] = [...bays];
  const yellow: THREE.BufferGeometry[] = [];
  const h = 0.018;
  for (const r of ROADS) {
    for (let i = 0; i < ROADS.length - 1; i++) {
      const a = ROADS[i] + ROAD_HALF + 4.5;
      const b = ROADS[i + 1] - ROAD_HALF - 4.5;
      for (const k of [-0.22, 0.1]) {
        yellow.push(flat(a, r + k, b, r + k + 0.12, h), flat(r + k, a, r + k + 0.12, b, h));
      }
      for (let s = a + 2; s < b - 3; s += 7) {
        for (const k of [-3.55, 3.45]) white.push(flat(s, r + k, s + 3, r + k + 0.1, h), flat(r + k, s, r + k + 0.1, s + 3, h));
      }
      // Stop lines cover only the lanes approaching the junction (traffic keeps left).
      white.push(flat(a - 0.4, r - ROAD_HALF, a, r, h), flat(b, r, b + 0.4, r + ROAD_HALF, h));
      white.push(flat(r, a - 0.4, r + ROAD_HALF, a, h), flat(r - ROAD_HALF, b, r, b + 0.4, h));
      for (const end of [ROADS[i] + ROAD_HALF + 1, ROADS[i + 1] - ROAD_HALF - 3.5]) {
        for (let k = -ROAD_HALF + 0.6; k < ROAD_HALF - 0.6; k += 1.3) {
          white.push(flat(end, r + k, end + 2.5, r + k + 0.6, h), flat(r + k, end, r + k + 0.6, end + 2.5, h));
        }
      }
    }
  }
  addMerged(group, white, whiteMat);
  addMerged(group, yellow, yellowMat);

  // ---- coastal highway ----
  const ring = RING.points;
  addMerged(group, ribbonGeometry(ring, COAST.halfWidth, 0.02), asphaltMat);
  addMerged(group, dashesAlong(ring, 0, 0.15, 4, 6, 0.035), whiteMat);
  addMerged(group, lineAlongOffset(ring, COAST.halfWidth - 0.9, 0.16, 0.035), whiteMat);
  addMerged(group, lineAlongOffset(ring, -COAST.halfWidth + 0.9, 0.16, 0.035), whiteMat);

  // ---- approach roads ----
  const approaches: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    approaches.push(flat(-ROAD_HALF, s > 0 ? 300 : -COAST.half, ROAD_HALF, s > 0 ? COAST.half : -300, 0.02, 10));
    approaches.push(flat(s > 0 ? 300 : -COAST.half, -ROAD_HALF, s > 0 ? COAST.half : -300, ROAD_HALF, 0.02, 10));
  }
  addMerged(group, approaches, asphaltMat);
  const approachLines: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    for (let d = 306; d < COAST.half - 10; d += 8) {
      approachLines.push(flat(-0.09, s * d, 0.09, s * (d + 4), 0.032), flat(s * d, -0.09, s * (d + 4), 0.09, 0.032));
    }
  }
  addMerged(group, approachLines, whiteMat);

  // ---- roundabout ----
  const circle: { x: number; y: number }[] = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    circle.push({ x: ROUNDABOUT.x + Math.cos(a) * ROUNDABOUT.radius, y: ROUNDABOUT.y + Math.sin(a) * ROUNDABOUT.radius });
  }
  addMerged(group, ribbonGeometry(circle, ROUNDABOUT.halfWidth, 0.021), asphaltMat);
  // Link to the highway and to the car park.
  addMerged(
    group,
    [
      flat(ROUNDABOUT.x - ROAD_HALF, ROUNDABOUT.y + 18, ROUNDABOUT.x + ROAD_HALF, COAST.half - 6, 0.021, 10),
      flat(ROUNDABOUT.x + 24, ROUNDABOUT.y - ROAD_HALF, PARKING.x0 + 2, ROUNDABOUT.y + ROAD_HALF, 0.021, 10),
    ],
    asphaltMat,
  );
  // Island: grass, a kerb ring and a lighthouse.
  const island = new THREE.CircleGeometry(ROUNDABOUT.radius - ROUNDABOUT.halfWidth, 48).rotateX(-Math.PI / 2);
  island.translate(ROUNDABOUT.x, 0.03, -ROUNDABOUT.y);
  addMerged(group, [island], std({ map: speckle([92, 128, 62], 46, 17), roughness: 1 }));
  const islandKerb = new THREE.RingGeometry(ROUNDABOUT.radius - ROUNDABOUT.halfWidth - 0.3, ROUNDABOUT.radius - ROUNDABOUT.halfWidth, 48, 1).rotateX(-Math.PI / 2);
  islandKerb.translate(ROUNDABOUT.x, 0.05, -ROUNDABOUT.y);
  addMerged(group, [islandKerb], kerbMat);
  addMerged(group, dashesAlong(circle, ROUNDABOUT.radius - ROUNDABOUT.halfWidth + 0.2, 0.12, 2.5, 2.5, 0.034), whiteMat);

  // ---- car park ----
  const lot = flat(PARKING.x0, PARKING.y0, PARKING.x1, PARKING.y1, 0.021, 8);
  addMerged(group, [lot], asphaltMat);
  const lotBays: THREE.BufferGeometry[] = [];
  for (let x = PARKING.x0 + 3; x < PARKING.x1 - 2; x += 2.6) {
    lotBays.push(flat(x, PARKING.y0 + 2, x + 0.12, PARKING.y1 - 2, 0.033));
  }
  addMerged(group, lotBays, whiteMat);

  // ---- litter bins / bollards around the roundabout ----
  const rand = mulberry32(91);
  const bollards: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rand() * 0.1;
    const r = ROUNDABOUT.radius - ROUNDABOUT.halfWidth - 0.9;
    bollards.push(
      new THREE.CylinderGeometry(0.1, 0.12, 0.85, 6).translate(
        ROUNDABOUT.x + Math.cos(a) * r,
        0.45,
        -(ROUNDABOUT.y + Math.sin(a) * r),
      ),
    );
  }
  addMerged(group, bollards, std({ color: 0x2f3438, metalness: 0.4, roughness: 0.5 }), true);

  return group;
}

// Ribbon geometry for a closed centreline.
function ribbonGeometry(points: { x: number; y: number }[], halfWidth: number, height: number) {
  const parts: THREE.BufferGeometry[] = [];
  let along = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;
    const g = new THREE.PlaneGeometry(len, halfWidth * 2).rotateX(-Math.PI / 2);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (along + uv.getX(k) * len) / 9, (uv.getY(k) * halfWidth * 2) / 9);
    g.rotateY(Math.atan2(dy, dx));
    g.translate((a.x + b.x) / 2, height, -(a.y + b.y) / 2);
    parts.push(g);
    along += len;
  }
  return parts;
}

function lineAlongOffset(points: { x: number; y: number }[], offset: number, width: number, height: number) {
  const parts: THREE.BufferGeometry[] = [];
  let d = 0;
  const total = RING.length;
  while (d < total) {
    const a = pointAt(points, d, offset);
    const b = pointAt(points, d + 5.2, offset);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > 0.05) {
      const g = new THREE.PlaneGeometry(len, width).rotateX(-Math.PI / 2);
      g.rotateY(Math.atan2(b.y - a.y, b.x - a.x));
      g.translate((a.x + b.x) / 2, height, -(a.y + b.y) / 2);
      parts.push(g);
    }
    d += 5;
  }
  return parts;
}

function pointAt(points: { x: number; y: number }[], distance: number, offset: number) {
  let d = distance % RING.length;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) continue;
    if (d <= len) {
      const t = d / len;
      const dx = (b.x - a.x) / len;
      const dy = (b.y - a.y) / len;
      return { x: a.x + (b.x - a.x) * t - dy * offset, y: a.y + (b.y - a.y) * t + dx * offset };
    }
    d -= len;
  }
  return { x: points[0].x, y: points[0].y };
}
