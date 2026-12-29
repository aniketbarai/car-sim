// Builds the whole environment (and the car view) without WebGL to catch geometry errors.
// Run: node --experimental-strip-types --import ./scripts/register-ts.mjs scripts/environment-check.mts
import * as THREE from "three";

// ---- minimal DOM stub ----
const gradient = { addColorStop() {} };
const ctx2d = {
  fillStyle: "",
  strokeStyle: "",
  lineWidth: 1,
  imageSmoothingEnabled: true,
  fillRect() {},
  strokeRect() {},
  createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  putImageData() {},
  createLinearGradient: () => gradient,
  createRadialGradient: () => gradient,
  beginPath() {},
  closePath() {},
  moveTo() {},
  lineTo() {},
  arc() {},
  ellipse() {},
  fill() {},
  stroke() {},
  save() {},
  restore() {},
  setLineDash() {},
  translate() {},
  rotate() {},
  scale() {},
  clearRect() {},
  fillText() {},
  measureText: () => ({ width: 10 }),
};
class FakeCanvas {
  width = 512;
  height = 512;
  getContext(_: string) {
    return ctx2d;
  }
}
(globalThis as any).document = {
  createElement: (tag: string) => (tag === "canvas" ? new FakeCanvas() : {}),
};
(globalThis as any).window = { devicePixelRatio: 1, innerWidth: 1440, innerHeight: 900, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
(globalThis as any).performance = globalThis.performance ?? { now: () => Date.now() };

const { CITY, RING, SCENERY } = await import("@/game/world");
const { createTraffic } = await import("@/game/traffic");
const { buildTerrain } = await import("@/game/environment/terrain");
const { buildRoads } = await import("@/game/environment/roads");
const { buildBuildings } = await import("@/game/environment/buildings");
const { buildProps } = await import("@/game/environment/props");
const { buildMovers } = await import("@/game/environment/movers");
const { buildFurniture } = await import("@/game/environment/furniture");
const { buildCarView } = await import("@/game/vehicleModel");

const stats = (name: string, root: THREE.Object3D) => {
  let tris = 0;
  let meshes = 0;
  let bad = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!(m as any).isMesh) return;
    meshes++;
    const g = m.geometry;
    const pos = g?.attributes?.position as THREE.BufferAttribute | undefined;
    if (!pos) {
      bad++;
      return;
    }
    tris += g.index ? g.index.count / 3 : pos.count / 3;
    for (let i = 0; i < pos.count * 3; i++) {
      if (!Number.isFinite(pos.array[i])) {
        bad++;
        break;
      }
    }
  });
  console.log(`${name.padEnd(12)} meshes ${String(meshes).padStart(4)}  triangles ${String(Math.round(tris)).padStart(7)}  invalid ${bad}`);
  return tris;
};

const world = createTraffic(34, 300);
console.log("city blocks", CITY.blocks.length, "buildings", CITY.buildings.length, "trees", CITY.trees.length, "lamps", CITY.lamps.length, "poles", CITY.poles.length);
console.log("ring length", RING.length.toFixed(0), "m, palms", SCENERY.palms.length, "rocks", SCENERY.rocks.length, "hw lamps", SCENERY.lamps.length);

const t0 = Date.now();
const terrain = buildTerrain("high", CITY.buildings);
const roads = buildRoads();
const buildings = buildBuildings("high");
const props = buildProps("high");
const movers = buildMovers(world, "high");
const furniture = buildFurniture();
let car: ReturnType<typeof buildCarView> | null = null;
try {
  car = buildCarView();
} catch {
  console.log("car view: GLB load needs a browser (placeholder path exercised)");
}
console.log("build time", Date.now() - t0, "ms");

const total =
  stats("terrain", terrain) +
  stats("roads", roads) +
  stats("buildings", buildings) +
  stats("furniture", furniture) +
  stats("props", props.group) +
  stats("movers", movers.group);
if (car) stats("car", car.group);
console.log("world triangles", Math.round(total));
props.updateSignals(0);
movers.update();
console.log("signal/mover update ok");

// Bounding box of the terrain to confirm the layout reached the sea.
const box = new THREE.Box3().setFromObject(terrain);
console.log("terrain bounds x", box.min.x.toFixed(0), box.max.x.toFixed(0), "y", box.min.y.toFixed(0), box.max.y.toFixed(0), "z", box.min.z.toFixed(0), box.max.z.toFixed(0));
