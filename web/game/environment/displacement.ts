// The map as a displacement map: the height field is sampled onto a square grid
// (row 0 = north edge, column 0 = west edge) and the mountain mesh is displaced from that grid.
// The grid is also what scripts/export-displacement-map.mts writes out as a 16-bit PNG.
//
// The displacement is applied on the CPU rather than in a shader so that the vertex normals
// match the displaced surface and the sun lights the slopes correctly.
import * as THREE from "three";
import { smoothstep, std } from "./common";
import { HEIGHTFIELD, createHeightfield } from "./heightfield";
import { type Quality } from "./types";

export interface DisplacementMap {
  /** Samples per side. */
  res: number;
  /** Half-extent in metres; the map covers [-span, span] on both axes. */
  span: number;
  /** Height in metres, row-major, length res * res. */
  heights: Float32Array;
  min: number;
  max: number;
}

export function buildDisplacementMap(res: number, height = createHeightfield()): DisplacementMap {
  const { span } = HEIGHTFIELD;
  const heights = new Float32Array(res * res);
  const step = (2 * span) / (res - 1);
  let min = Infinity;
  let max = -Infinity;
  for (let row = 0; row < res; row++) {
    const y = span - row * step;
    for (let col = 0; col < res; col++) {
      const x = -span + col * step;
      const h = height(x, y);
      heights[row * res + col] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  return { res, span, heights, min, max };
}

const RES_BY_QUALITY: Record<Quality, number> = { low: 256, medium: 384, high: 512 };

/** Mountain mesh displaced from the map. Quads where every corner is below the floor are left out. */
export function mountainsFromDisplacement(map: DisplacementMap, quality: Quality): THREE.Mesh {
  // Resample to the quality's grid when it differs from the map's own resolution.
  const res = RES_BY_QUALITY[quality];
  const src = res === map.res ? map : buildDisplacementMap(res);
  const { span, heights } = src;
  const step = (2 * span) / (res - 1);

  const pos = new Float32Array(res * res * 3);
  for (let row = 0; row < res; row++) {
    for (let col = 0; col < res; col++) {
      const i = row * res + col;
      pos[i * 3] = -span + col * step;
      pos[i * 3 + 1] = heights[i];
      pos[i * 3 + 2] = -(span - row * step); // three.js z = -y
    }
  }

  const index: number[] = [];
  for (let row = 0; row < res - 1; row++) {
    for (let col = 0; col < res - 1; col++) {
      const a = row * res + col;
      const b = a + 1;
      const c = a + res;
      const d = c + 1;
      const hMax = Math.max(heights[a], heights[b], heights[c], heights[d]);
      if (hMax < HEIGHTFIELD.floor) continue;
      // Wound so the front face points up (+y).
      index.push(a, b, c, b, d, c);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();

  // Vertex colours from height and slope: grass, then dry grass, rock and snow.
  const normal = g.getAttribute("normal") as THREE.BufferAttribute;
  const colors = new Float32Array(res * res * 3);
  const grass = new THREE.Color(0x55763f);
  const dry = new THREE.Color(0x7e8a52);
  const rock = new THREE.Color(0x8a857b);
  const peak = new THREE.Color(0xd9dde0);
  const c = new THREE.Color();
  for (let i = 0; i < res * res; i++) {
    const h = heights[i];
    const rocky = Math.max(0, 1 - normal.getY(i)) * 1.5 + smoothstep(30, 120, h) * 0.55;
    c.copy(grass)
      .lerp(dry, smoothstep(10, 60, h))
      .lerp(rock, Math.min(1, rocky))
      .lerp(peak, smoothstep(150, 235, h));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.computeBoundingSphere();

  const m = new THREE.Mesh(g, std({ vertexColors: true, roughness: 1 }));
  m.receiveShadow = false;
  m.castShadow = false;
  m.name = "mountains";
  return m;
}
