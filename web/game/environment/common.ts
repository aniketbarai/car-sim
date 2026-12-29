// Shared helpers for the environment builders: procedural textures, geometry helpers,
// instancing helpers and disposal.
import * as THREE from "three";
import { mulberry32 } from "@/game/world";

export const std = (p: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...p });

export function canvasTexture(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, c: HTMLCanvasElement) => void,
  opts: { repeat?: boolean; srgb?: boolean; anisotropy?: number } = {},
) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, c);
  const tex = new THREE.CanvasTexture(c);
  if (opts.repeat !== false) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts.anisotropy ?? 8;
  tex.needsUpdate = true;
  return tex;
}

// Speckled surface texture. `joints` adds paving joints.
export function speckle(base: [number, number, number], grain: number, seed: number, joints = 0, size = 256) {
  return canvasTexture(size, size, (g) => {
    const rand = mulberry32(seed);
    const img = g.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const n = (rand() - 0.5) * grain;
      img.data.set([base[0] + n, base[1] + n, base[2] + n, 255], i * 4);
    }
    g.putImageData(img, 0, 0);
    g.strokeStyle = "rgba(0,0,0,0.22)";
    g.lineWidth = 1;
    for (let k = 0; joints && k <= size; k += size / joints) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k, size);
      g.moveTo(0, k);
      g.lineTo(size, k);
      g.stroke();
    }
  });
}

// Asphalt with a faint aggregate and tar patches.
export function asphaltTexture(seed = 7, tint: [number, number, number] = [70, 72, 77]) {
  return canvasTexture(512, 512, (g) => {
    const rand = mulberry32(seed);
    g.fillStyle = `rgb(${tint[0]},${tint[1]},${tint[2]})`;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 26000; i++) {
      const v = rand();
      const c = 40 + v * 60;
      g.fillStyle = `rgba(${c},${c},${c + 3},${0.12 + rand() * 0.22})`;
      g.fillRect(rand() * 512, rand() * 512, 1 + rand() * 2, 1 + rand() * 2);
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(28,29,33,${0.05 + rand() * 0.1})`;
      g.beginPath();
      g.ellipse(rand() * 512, rand() * 512, 18 + rand() * 70, 10 + rand() * 45, rand() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  });
}

// Flat horizontal rectangle with UVs in multiples of `tile` metres.
export function flat(x0: number, y0: number, x1: number, y1: number, h: number, tile = 8) {
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, h, -(y0 + y1) / 2);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0)) / tile, (uv.getY(i) * (y1 - y0)) / tile);
  return g;
}

// A road ribbon built from a centreline: quads with UVs running along the length.
export function ribbon(points: { x: number; y: number }[], halfWidth: number, height: number, tile = 8) {
  const parts: THREE.BufferGeometry[] = [];
  let along = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;
    const nx = -dy / len;
    const ny = dx / len;
    const g = new THREE.PlaneGeometry(len, halfWidth * 2, 1, 1).rotateX(-Math.PI / 2);
    // Local x runs along the segment, local z across it.
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, (along + uv.getX(k) * len) / tile, (uv.getY(k) * halfWidth * 2) / tile);
    }
    g.rotateY(Math.atan2(dy, dx));
    g.translate((a.x + b.x) / 2, height, -(a.y + b.y) / 2);
    parts.push(g);
    along += len;
    void nx;
    void ny;
  }
  return parts;
}

// Quads for a dashed line offset from a centreline; returns geometry translated upwards.
export function dashesAlong(
  points: { x: number; y: number }[],
  offset: number,
  width: number,
  dash: number,
  gap: number,
  height: number,
) {
  const out: THREE.BufferGeometry[] = [];
  let s = 0;
  const total = pathLength(points);
  for (let d = 0; d < total; d += dash + gap) {
    const a = pointAtDistance(points, d, offset);
    const b = pointAtDistance(points, d + dash, offset);
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.1) continue;
    const g = new THREE.PlaneGeometry(len, width).rotateX(-Math.PI / 2);
    g.rotateY(Math.atan2(b.y - a.y, b.x - a.x));
    g.translate((a.x + b.x) / 2, height, -(a.y + b.y) / 2);
    out.push(g);
    s += dash + gap;
  }
  void s;
  return out;
}

// A solid line offset from a centreline.
export function lineAlong(
  points: { x: number; y: number }[],
  offset: number,
  width: number,
  height: number,
  step = 6,
) {
  const out: THREE.BufferGeometry[] = [];
  const total = pathLength(points);
  for (let d = 0; d < total; d += step) {
    const a = pointAtDistance(points, d, offset);
    const b = pointAtDistance(points, Math.min(total, d + step + 0.15), offset);
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.05) continue;
    const g = new THREE.PlaneGeometry(len, width).rotateX(-Math.PI / 2);
    g.rotateY(Math.atan2(b.y - a.y, b.x - a.x));
    g.translate((a.x + b.x) / 2, height, -(a.y + b.y) / 2);
    out.push(g);
  }
  return out;
}

export function pathLength(points: { x: number; y: number }[]) {
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

// Position at a distance along a closed polyline, offset to the left of travel.
export function pointAtDistance(points: { x: number; y: number }[], distance: number, offset = 0) {
  if (!points.length) return null;
  let d = distance;
  const total = pathLength(points);
  d = ((d % total) + total) % total;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) continue;
    if (d <= len) {
      const t = d / len;
      const dx = (b.x - a.x) / len;
      const dy = (b.y - a.y) / len;
      return { x: a.x + (b.x - a.x) * t - dy * offset, y: a.y + (b.y - a.y) * t + dx * offset, dx, dy };
    }
    d -= len;
  }
  const a = points[0];
  const b = points[1 % points.length];
  return { x: a.x, y: a.y, dx: b.x - a.x, dy: b.y - a.y };
}

export function addMerged(
  parent: THREE.Object3D,
  parts: THREE.BufferGeometry[],
  mat: THREE.Material,
  cast = false,
  receive = true,
) {
  if (!parts.length) return null;
  const merged = mergeList(parts);
  if (!merged) return null;
  const m = new THREE.Mesh(merged, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.matrixAutoUpdate = false;
  parent.add(m);
  return m;
}

export function mergeList(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  // Merge manually so mixed attribute sets never throw; all our parts are position/uv/normal.
  const positions: number[] = [];
  const uvs: number[] = [];
  const normals: number[] = [];
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
    const nrm = g.attributes.normal as THREE.BufferAttribute | undefined;
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      normals.push(nrm ? nrm.getX(i) : 0, nrm ? nrm.getY(i) : 1, nrm ? nrm.getZ(i) : 0);
    }
    if (g !== p) g.dispose();
    p.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  out.computeBoundingSphere();
  return out;
}

export const dummy = new THREE.Object3D();

export function instances(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  count: number,
  cast = true,
) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
  m.castShadow = cast;
  m.receiveShadow = true;
  m.count = count;
  parent.add(m);
  return m;
}

/**
 * Give an InstancedMesh a bounding sphere that covers its instances. Without this three
 * culls the whole mesh against the geometry bounds at the origin, so a forest can vanish
 * when the world origin leaves the frustum.
 */
export function finalizeInstances(...meshes: THREE.InstancedMesh[]) {
  for (const m of meshes) {
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.frustumCulled = true;
  }
}

// Set an instance from game coordinates (x east, y north, height up).
export function setAt(
  m: THREE.InstancedMesh,
  i: number,
  x: number,
  h: number,
  y: number,
  yaw = 0,
  scale: number | [number, number, number] = 1,
) {
  dummy.position.set(x, h, -y);
  dummy.rotation.set(0, yaw, 0);
  if (Array.isArray(scale)) dummy.scale.set(scale[0], scale[1], scale[2]);
  else dummy.scale.setScalar(scale);
  dummy.updateMatrix();
  m.setMatrixAt(i, dummy.matrix);
}

// Dispose geometry, materials and textures under a root object.
export function disposeTree(root: THREE.Object3D) {
  const mats = new Set<THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(m)) m.forEach((x) => mats.add(x));
    else if (m) mats.add(m);
  });
  mats.forEach((m) => {
    for (const key of Object.keys(m) as (keyof THREE.Material)[]) {
      const value = (m as unknown as Record<string, unknown>)[key as string];
      if (value instanceof THREE.Texture) value.dispose();
    }
    m.dispose();
  });
}

// Smoothstep, handy for terrain shaping.
export function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

// Cheap value noise for terrain.
export function valueNoise2D(seed: number) {
  const rand = mulberry32(seed);
  const perm = new Float32Array(512);
  for (let i = 0; i < 512; i++) perm[i] = rand();
  const at = (i: number, j: number) => perm[((i * 73 + j * 151) & 511 + 512) & 511];
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
}
