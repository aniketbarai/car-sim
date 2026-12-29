// Static scenery: road, verges, barriers, vegetation, buildings and sky.
// Everything is generated in code, so there are no image files to license or download.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BARRIER_OFFSET, COASTLINE_LOOP as TRACK } from "@/game/track";

const N = TRACK.points.length;
const hw = TRACK.halfWidth;

// Deterministic random so the scenery is the same on every visit.
function mulberry32(seed: number) {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Map game coordinates (x forward, y left) into three.js world (x, up, z).
const toWorld = (x: number, y: number, h = 0) => new THREE.Vector3(x, h, -y);
const at = (i: number, off: number, h = 0) => {
  const p = TRACK.points[i];
  return toWorld(p.x + p.nx * off, p.y + p.ny * off, h);
};

// Distance from a world point to the nearest centreline sample.
function trackDistance(x: number, y: number) {
  let d = Infinity;
  for (const p of TRACK.points) d = Math.min(d, (p.x - x) ** 2 + (p.y - y) ** 2);
  return Math.sqrt(d);
}

// A ribbon along the track. Each edge has its own lateral offset and height.
// UVs are in metres divided by `tile`, so textures keep a constant real-world size.
function ribbon(
  a: number,
  ha: number,
  b: number,
  hb: number,
  tile = 1,
  keep: (i: number) => boolean = () => true,
) {
  const pos: number[] = [];
  const uv: number[] = [];
  // Order the edges so the faces point up.
  if (a > b) [a, ha, b, hb] = [b, hb, a, ha];
  for (let i = 0; i < N; i++) {
    if (!keep(i)) continue;
    const j = (i + 1) % N;
    const s0 = TRACK.points[i].s;
    const s1 = j === 0 ? TRACK.length : TRACK.points[j].s;
    const v = [at(i, a, ha), at(i, b, hb), at(j, a, ha), at(j, b, hb)];
    const t = [[a, s0], [b, s0], [a, s1], [b, s1]];
    for (const k of [0, 2, 1, 1, 2, 3]) {
      pos.push(v[k].x, v[k].y, v[k].z);
      uv.push(t[k][0] / tile, t[k][1] / tile);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

// Speckled, seamlessly tiling texture.
function noiseTexture(base: [number, number, number], grain: number, patches: number, seed: number) {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const rand = mulberry32(seed);
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = (rand() - 0.5) * grain;
    img.data.set([base[0] + n, base[1] + n, base[2] + n, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
  for (let k = 0; k < patches; k++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 8 + rand() * 50;
    const tone = rand() < 0.5 ? "0,0,0" : "255,250,200";
    // Draw wrapped copies so the tile edges stay invisible.
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        grad.addColorStop(0, `rgba(${tone},0.07)`);
        grad.addColorStop(1, `rgba(${tone},0)`);
        g.fillStyle = grad;
        g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...p });

function mesh(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, cast = false) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  scene.add(m);
  return m;
}

function instanced(
  scene: THREE.Scene,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: { pos: THREE.Vector3; yaw?: number; scale?: number; color?: THREE.Color }[],
  cast = true,
) {
  const m = new THREE.InstancedMesh(geo, mat, items.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  items.forEach((it, i) => {
    const s = it.scale ?? 1;
    m4.compose(it.pos, q.setFromAxisAngle(up, it.yaw ?? 0), new THREE.Vector3(s, s, s));
    m.setMatrixAt(i, m4);
    if (it.color) m.setColorAt(i, it.color);
  });
  m.castShadow = cast;
  m.receiveShadow = true;
  m.computeBoundingSphere();
  scene.add(m);
}

const yawAt = (i: number) => Math.atan2(TRACK.points[i].ty, TRACK.points[i].tx);

function buildRoad(scene: THREE.Scene) {
  const asphalt = noiseTexture([78, 80, 84], 46, 90, 7);
  mesh(scene, ribbon(-hw, 0.02, hw, 0.02, 6), std({ map: asphalt, bumpMap: asphalt, bumpScale: 0.6, roughness: 0.92 }));

  // Rubbered-in driving lines.
  const rubber = std({ color: 0x0c0c0d, transparent: true, opacity: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  for (const o of [-1.9, -0.3]) mesh(scene, ribbon(o, 0.024, o + 1.6, 0.024), rubber);

  const paint = std({ color: 0xe9e9e4, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const side of [1, -1]) mesh(scene, ribbon(side * (hw - 0.45), 0.03, side * (hw - 0.2), 0.03), paint);
  mesh(scene, ribbon(-0.09, 0.03, 0.09, 0.03, 1, (i) => i % 8 < 4), paint);

  // Kerbs rise towards their outer edge.
  const red = std({ color: 0xb8231f, roughness: 0.7 });
  const white = std({ color: 0xdedbd2, roughness: 0.7 });
  const gravel = noiseTexture([160, 143, 112], 90, 60, 11);
  for (const side of [1, -1]) {
    const kerb = (odd: number) => ribbon(side * hw, 0.022, side * (hw + 0.9), 0.08, 1, (i) => Math.floor(i / 2) % 2 === odd);
    mesh(scene, kerb(0), red);
    mesh(scene, kerb(1), white);
    mesh(scene, ribbon(side * (hw + 0.9), 0.015, side * (hw + 3.2), 0.008, 4), std({ map: gravel, roughness: 1 }));
  }

  // Chequered start line, painted flat on the asphalt.
  const cells = document.createElement("canvas");
  cells.width = 14;
  cells.height = 2;
  const g = cells.getContext("2d")!;
  for (let x = 0; x < 14; x++) {
    for (let y = 0; y < 2; y++) {
      g.fillStyle = (x + y) % 2 ? "#151515" : "#e9e9e4";
      g.fillRect(x, y, 1, 1);
    }
  }
  const tex = new THREE.CanvasTexture(cells);
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(2 * hw, 2).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
  const line = mesh(scene, geo, std({ map: tex, polygonOffset: true, polygonOffsetFactor: -3 }));
  line.position.copy(at(0, 0, 0.035));
  line.rotation.y = yawAt(0);
}

// Steel guard rails on both sides, left out where they would cross another stretch of road.
function buildBarriers(scene: THREE.Scene) {
  const steel = std({ color: 0xaeb4ba, metalness: 0.55, roughness: 0.45, side: THREE.DoubleSide });
  const posts: { pos: THREE.Vector3; yaw: number }[] = [];
  for (const side of [1, -1]) {
    const off = side * BARRIER_OFFSET;
    const clear = TRACK.points.map((p) => trackDistance(p.x + p.nx * off, p.y + p.ny * off) > BARRIER_OFFSET - 0.6);
    const keep = (i: number) => clear[i] && clear[(i + 1) % N];
    for (const [lo, hi] of [[0.45, 0.62], [0.72, 0.9]]) mesh(scene, ribbon(off, lo, off + side * 0.02, hi, 1, keep), steel, true);
    for (let i = 0; i < N; i++) if (keep(i)) posts.push({ pos: at(i, off + side * 0.1, 0.45), yaw: yawAt(i) });
  }
  instanced(scene, new THREE.BoxGeometry(0.1, 0.9, 0.1), steel, posts);
}

function buildVegetation(scene: THREE.Scene) {
  const rand = mulberry32(42);
  const scatter = (count: number, min: number, spread: number) => {
    const out: { pos: THREE.Vector3; yaw: number; scale: number; color: THREE.Color }[] = [];
    while (out.length < count) {
      const p = TRACK.points[Math.floor(rand() * N)];
      const off = (rand() < 0.5 ? 1 : -1) * (min + rand() * spread);
      const x = p.x + p.nx * off + (rand() - 0.5) * 8;
      const y = p.y + p.ny * off + (rand() - 0.5) * 8;
      if (trackDistance(x, y) < min - 1) continue;
      if (x > -14 && x < 26 && y > 12 && y < 30) continue; // grandstand
      const color = new THREE.Color().setHSL(0.24 + rand() * 0.08, 0.35 + rand() * 0.2, 0.62 + rand() * 0.3);
      out.push({ pos: toWorld(x, y), yaw: rand() * Math.PI * 2, scale: 0.7 + rand() * 0.8, color });
    }
    return out;
  };

  const bark = std({ color: 0x5a4330, roughness: 1 });
  const leaf = noiseTexture([92, 128, 62], 120, 160, 23);

  // Broadleaf trees: a cluster of leafy clumps on a trunk.
  const clumps = [[0, 4.6, 0, 2.1], [1.3, 4, 0.4, 1.5], [-1.2, 4.2, -0.5, 1.6], [0.2, 5.9, -0.3, 1.4], [-0.3, 3.9, 1.3, 1.3], [0.4, 4.1, -1.4, 1.3]];
  const broad = mergeGeometries(
    clumps.map(([x, y, z, r]) => {
      const g = new THREE.IcosahedronGeometry(r, 2);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const k = 1 + 0.18 * Math.sin(p.getX(i) * 7.1) * Math.sin(p.getY(i) * 6.3) * Math.sin(p.getZ(i) * 5.7);
        p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k + y, p.getZ(i) * k + z);
      }
      g.computeVertexNormals();
      return g;
    }),
  )!;
  const broadAt = scatter(260, BARRIER_OFFSET + 4, 55);
  instanced(scene, new THREE.CylinderGeometry(0.22, 0.38, 4, 8).translate(0, 2, 0), bark, broadAt);
  instanced(scene, broad, std({ map: leaf, roughness: 1 }), broadAt);

  // Pines: stacked cones.
  const pine = mergeGeometries(
    [[2.3, 3.4, 2.8], [1.8, 3, 4.4], [1.25, 2.6, 5.9]].map(([r, h, y]) => new THREE.ConeGeometry(r, h, 11).translate(0, y, 0)),
  )!;
  const pineAt = scatter(240, BARRIER_OFFSET + 5, 75);
  instanced(scene, new THREE.CylinderGeometry(0.18, 0.3, 2, 7).translate(0, 1, 0), bark, pineAt);
  instanced(scene, pine, std({ map: leaf, color: 0x88aa88, roughness: 1 }), pineAt);

  // Grass tufts beside the gravel.
  const blades = mergeGeometries(
    Array.from({ length: 7 }, (_, i) =>
      new THREE.ConeGeometry(0.035, 0.32, 3).translate(0, 0.16, 0).rotateZ((rand() - 0.5) * 0.8).translate(Math.cos(i) * 0.16, 0, Math.sin(i * 2) * 0.16),
    ),
  )!;
  instanced(scene, blades, std({ color: 0x6f9a45, roughness: 1 }), scatter(3500, hw + 4.4, 9), false);
}

function buildTrackside(scene: THREE.Scene) {
  // Start gantry over the line.
  const gantry = new THREE.Group();
  const metal = std({ color: 0x2b3038, metalness: 0.6, roughness: 0.4 });
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    gantry.add(m);
  };
  for (const z of [-(hw + 1.8), hw + 1.8]) box(0.4, 9, 0.4, metal, 0, 4.5, z);
  box(0.5, 0.7, 2 * hw + 4, metal, 0, 9, 0);
  const lamp = std({ color: 0x220000, emissive: 0xff2a1a, emissiveIntensity: 1.4 });
  for (let k = -2; k <= 2; k++) box(0.1, 0.35, 0.35, lamp, -0.3, 9, k * 1.1);

  // Grandstand with spectators on the left of the start straight.
  const stand = BARRIER_OFFSET + 3;
  const concrete = std({ color: 0x9a9a96 });
  for (let row = 0; row < 5; row++) box(30, 0.8 * (row + 1), 1.4, concrete, 6, 0.4 * (row + 1), -(stand + row * 1.4));
  box(31, 0.2, 8, metal, 6, 7.2, -(stand + 3));
  for (const x of [-8, 6, 20]) box(0.25, 7.2, 0.25, metal, x, 3.6, -(stand + 6.8));

  gantry.position.copy(at(0, 0));
  gantry.rotation.y = yawAt(0);
  scene.add(gantry);

  const rand = mulberry32(5);
  const crowd = [];
  for (let row = 0; row < 5; row++) {
    for (let x = -8.5; x < 20.5; x += 0.75) {
      if (rand() < 0.3) continue;
      const local = new THREE.Vector3(x, 0.8 * (row + 1) + 0.45, -(stand + row * 1.4));
      gantry.updateMatrixWorld();
      crowd.push({ pos: local.applyMatrix4(gantry.matrixWorld), color: new THREE.Color().setHSL(rand(), 0.6, 0.5) });
    }
  }
  instanced(scene, new THREE.CapsuleGeometry(0.22, 0.45, 2, 6), std({}), crowd, false);

  // Distance boards every 100 m.
  const posts: { pos: THREE.Vector3; yaw: number }[] = [];
  let next = 100;
  for (let i = 0; i < N; i++) {
    if (TRACK.points[i].s < next) continue;
    next += 100;
    posts.push({ pos: at(i, -(hw + 4)), yaw: yawAt(i) });
  }
  instanced(scene, new THREE.BoxGeometry(0.12, 1.4, 0.12).translate(0, 0.7, 0), metal, posts);
  instanced(scene, new THREE.BoxGeometry(0.1, 0.6, 1).translate(0, 1.5, 0), std({ color: 0x1d4ed8 }), posts);
}

function skyTexture() {
  const c = document.createElement("canvas");
  c.width = 2048;
  c.height = 1024;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#2f6fb8");
  grad.addColorStop(0.65, "#8fbde3");
  grad.addColorStop(1, "#d3e2ea");
  g.fillStyle = grad;
  g.fillRect(0, 0, 2048, 1024);
  const rand = mulberry32(99);
  for (let k = 0; k < 60; k++) {
    const cx = rand() * 2048;
    const cy = 250 + rand() * 210;
    const size = 25 + rand() * 60;
    for (let j = 0; j < 28; j++) {
      const x = cx + (rand() - 0.5) * size * 4;
      const y = cy + (rand() - 0.5) * size * 0.6;
      const r = size * (0.3 + rand() * 0.6);
      for (const dx of [-2048, 0, 2048]) {
        const puff = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        puff.addColorStop(0, "rgba(255,255,255,0.22)");
        puff.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = puff;
        g.fillRect(x + dx - r, y - r, r * 2, r * 2);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildScene(scene: THREE.Scene) {
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(0xc4d8e4, 220, 1100);

  const grass = noiseTexture([82, 112, 52], 60, 220, 3);
  grass.repeat.set(250, 250);
  const ground = mesh(scene, new THREE.PlaneGeometry(3000, 3000), std({ map: grass, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;

  // Hazy, rounded hills on the horizon.
  const rand = mulberry32(17);
  const hill = new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  for (const [radius, color] of [[1150, 0x8fabbd], [920, 0x6d8c83]]) {
    for (let k = 0; k < 28; k++) {
      const a = ((k + rand()) / 28) * Math.PI * 2;
      const m = new THREE.Mesh(hill, new THREE.MeshBasicMaterial({ color, fog: false }));
      m.position.set(Math.cos(a) * radius, -2, Math.sin(a) * radius);
      m.scale.set(130 + rand() * 120, 25 + rand() * 50, 130 + rand() * 120);
      scene.add(m);
    }
  }

  buildRoad(scene);
  buildBarriers(scene);
  buildVegetation(scene);
  buildTrackside(scene);
}
