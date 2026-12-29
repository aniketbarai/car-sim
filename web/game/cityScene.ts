// Rendering for the city, traffic and people. Textures are drawn in code.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CITY, EDGE, ROADS, ROAD_HALF, SIDEWALK, mulberry32 } from "@/game/city";
import { lightAt, type Traffic } from "@/game/traffic";

const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.9, ...p });

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Speckled ground texture. `metres` is how much ground one copy covers.
function ground(base: [number, number, number], grain: number, seed: number, joints = 0) {
  return canvasTexture(256, 256, (g) => {
    const rand = mulberry32(seed);
    const img = g.createImageData(256, 256);
    for (let i = 0; i < 256 * 256; i++) {
      const n = (rand() - 0.5) * grain;
      img.data.set([base[0] + n, base[1] + n, base[2] + n, 255], i * 4);
    }
    g.putImageData(img, 0, 0);
    g.strokeStyle = "rgba(0,0,0,0.25)";
    for (let k = 0; joints && k <= 256; k += 256 / joints) {
      g.strokeRect(k, 0, 0.5, 256);
      g.strokeRect(0, k, 256, 0.5);
    }
  });
}

// Flat horizontal rectangle with UVs in multiples of `tile` metres.
function flat(x0: number, y0: number, x1: number, y1: number, h: number, tile = 8) {
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, h, -(y0 + y1) / 2);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0)) / tile, (uv.getY(i) * (y1 - y0)) / tile);
  return g;
}

function addMerged(scene: THREE.Scene, parts: THREE.BufferGeometry[], mat: THREE.Material, cast = false) {
  const m = new THREE.Mesh(mergeGeometries(parts)!, mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  scene.add(m);
}

const dummy = new THREE.Object3D();
function instances(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, count: number, cast = true) {
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.castShadow = cast;
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
function setAt(m: THREE.InstancedMesh, i: number, x: number, h: number, y: number, yaw = 0, scale = 1) {
  dummy.position.set(x, h, -y);
  dummy.rotation.set(0, yaw, 0);
  dummy.scale.setScalar(scale);
  dummy.updateMatrix();
  m.setMatrixAt(i, dummy.matrix);
}

function buildStreets(scene: THREE.Scene) {
  addMerged(scene, [flat(-1500, -1500, 1500, 1500, -0.03)], std({ map: ground([78, 108, 52], 50, 3), roughness: 1 }));
  const asphalt = ground([72, 74, 78], 44, 7);
  addMerged(scene, [flat(-EDGE, -EDGE, EDGE, EDGE, 0)], std({ map: asphalt, bumpMap: asphalt, bumpScale: 0.4 }));

  const paving: THREE.BufferGeometry[] = [];
  const grass: THREE.BufferGeometry[] = [];
  const plaza: THREE.BufferGeometry[] = [];
  const kerbs: THREE.BufferGeometry[] = [];
  const bays: THREE.BufferGeometry[] = [];
  for (const b of CITY.blocks) {
    const s = SIDEWALK;
    paving.push(flat(b.x0 - s, b.y0 - s, b.x1 + s, b.y1 + s, 0.012, 4));
    if (b.kind === "park") grass.push(flat(b.x0, b.y0, b.x1, b.y1, 0.02));
    if (b.kind === "plaza") {
      plaza.push(flat(b.x0, b.y0, b.x1, b.y1, 0.02));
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
  addMerged(scene, paving, std({ map: ground([150, 146, 138], 26, 9, 4) }));
  addMerged(scene, grass, std({ map: ground([84, 120, 54], 55, 4) }));
  addMerged(scene, plaza, std({ map: asphalt }));
  addMerged(scene, kerbs, std({ color: 0xc9c6bd }));

  // Markings: solid centre lines, dashed lane lines, stop lines and zebra crossings.
  const white: THREE.BufferGeometry[] = [...bays];
  const yellow: THREE.BufferGeometry[] = [];
  const h = 0.016;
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
  addMerged(scene, white, std({ color: 0xdcdcd6, roughness: 0.7 }));
  addMerged(scene, yellow, std({ color: 0xd9a520, roughness: 0.7 }));
}

function buildBuildings(scene: THREE.Scene) {
  // One 4 m x 3.5 m window bay per texture.
  const facade = (wall: string, frame: string, glassTop: string, glassBottom: string, w: number, h: number) =>
    canvasTexture(128, 112, (g) => {
      g.fillStyle = wall;
      g.fillRect(0, 0, 128, 112);
      const x = (128 - w) / 2;
      const y = (112 - h) / 2;
      g.fillStyle = frame;
      g.fillRect(x - 4, y - 4, w + 8, h + 10);
      const grad = g.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, glassTop);
      grad.addColorStop(1, glassBottom);
      g.fillStyle = grad;
      g.fillRect(x, y, w, h);
      g.fillStyle = frame;
      g.fillRect(x + w / 2 - 2, y, 4, h);
      g.fillStyle = "rgba(0,0,0,0.18)";
      g.fillRect(0, 108, 128, 4);
    });
  const styles = [
    facade("#b9775a", "#eee3d0", "#8fb4cc", "#2c4256", 60, 62), // brick flats
    facade("#d8cfbc", "#6c675c", "#9fc0d6", "#34495c", 70, 56), // plaster
    facade("#55687a", "#2b3945", "#b4d3e8", "#46657f", 120, 100), // glass office
    facade("#9b9d9c", "#d5d6d2", "#86a5b8", "#26353f", 108, 54), // concrete
  ];
  const shop = canvasTexture(256, 112, (g) => {
    g.fillStyle = "#3a3733";
    g.fillRect(0, 0, 256, 112);
    ["#b0392e", "#1f6f5c"].forEach((awning, i) => {
      const x = i * 128;
      g.fillStyle = "#263844";
      g.fillRect(x + 8, 36, 74, 72);
      g.fillRect(x + 90, 36, 30, 76);
      g.fillStyle = awning;
      g.fillRect(x + 4, 16, 120, 18);
      g.fillStyle = "rgba(255,240,200,0.5)";
      g.fillRect(x + 14, 70, 60, 6);
    });
  });

  const walls: THREE.BufferGeometry[][] = [[], [], [], []];
  const shops: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  const units: THREE.BufferGeometry[] = [];
  const rand = mulberry32(8);
  const wall = (width: number, height: number, bay: number, floor: number) => {
    const g = new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const nx = Math.max(1, Math.round(width / bay));
    const ny = Math.max(1, Math.round(height / floor));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nx, uv.getY(i) * ny);
    return g;
  };
  for (const b of CITY.buildings) {
    const w = b.x1 - b.x0;
    const d = b.y1 - b.y0;
    const cx = (b.x0 + b.x1) / 2;
    const cz = -(b.y0 + b.y1) / 2;
    const sides = [
      [w, 0, d / 2, 0],
      [w, 0, -d / 2, Math.PI],
      [d, w / 2, 0, Math.PI / 2],
      [d, -w / 2, 0, -Math.PI / 2],
    ];
    for (const [width, dx, dz, yaw] of sides) {
      walls[b.style].push(wall(width, b.height - 3.5, 4, 3.5).rotateY(yaw).translate(cx + dx, 3.5, cz + dz));
      shops.push(wall(width, 3.5, 8, 3.5).rotateY(yaw).translate(cx + dx, 0, cz + dz));
    }
    roofs.push(flat(b.x0, b.y0, b.x1, b.y1, b.height));
    for (const [width, dx, dz, yaw] of sides) {
      units.push(new THREE.BoxGeometry(width, 0.6, 0.3).rotateY(yaw).translate(cx + dx, b.height + 0.3, cz + dz));
    }
    units.push(new THREE.BoxGeometry(3, 1.6, 2.4).translate(cx + (rand() - 0.5) * w * 0.5, b.height + 0.8, cz + (rand() - 0.5) * d * 0.5));
  }
  walls.forEach((parts, i) => addMerged(scene, parts, std({ map: styles[i], roughness: i === 2 ? 0.25 : 0.85, metalness: i === 2 ? 0.3 : 0 }), true));
  addMerged(scene, shops, std({ map: shop, roughness: 0.6 }), true);
  addMerged(scene, roofs, std({ color: 0x5c5a57 }), true);
  addMerged(scene, units, std({ color: 0x8d8a83 }), true);
}

function buildProps(scene: THREE.Scene) {
  const rand = mulberry32(31);
  const leaves = mergeGeometries(
    [[0, 4.4, 0, 2], [1.2, 3.9, 0.4, 1.4], [-1.1, 4.1, -0.5, 1.5], [0.1, 5.6, -0.2, 1.3], [-0.2, 3.8, 1.2, 1.2]].map(([x, y, z, r]) =>
      new THREE.IcosahedronGeometry(r, 1).translate(x, y, z),
    ),
  )!;
  const trunks = instances(scene, new THREE.CylinderGeometry(0.2, 0.34, 4, 7).translate(0, 2, 0), std({ color: 0x5a4330 }), CITY.trees.length);
  const crowns = instances(scene, leaves, std({ map: ground([105, 140, 70], 110, 23), flatShading: true }), CITY.trees.length);
  const color = new THREE.Color();
  CITY.trees.forEach((t, i) => {
    const yaw = rand() * 6;
    setAt(trunks, i, t.x, 0, t.y, yaw, t.scale);
    setAt(crowns, i, t.x, 0, t.y, yaw, t.scale);
    crowns.setColorAt(i, color.setHSL(0.24 + rand() * 0.08, 0.35, 0.65 + rand() * 0.3));
  });

  const metal = std({ color: 0x3b4149, metalness: 0.6, roughness: 0.45 });
  const post = mergeGeometries([
    new THREE.CylinderGeometry(0.09, 0.13, 6, 8).translate(0, 3, 0),
    new THREE.BoxGeometry(1.4, 0.08, 0.08).translate(0.65, 6, 0),
    new THREE.BoxGeometry(0.5, 0.16, 0.28).translate(1.4, 5.95, 0),
  ])!;
  const lamps = instances(scene, post, metal, CITY.lamps.length);
  CITY.lamps.forEach((l, i) => setAt(lamps, i, l.x, 0, l.y, l.yaw));

  const poles = instances(scene, new THREE.CylinderGeometry(0.09, 0.11, 4, 8).translate(0, 2, 0), metal, CITY.poles.length);
  const heads = instances(scene, new THREE.BoxGeometry(0.45, 1.1, 0.45).translate(0, 4.4, 0), std({ color: 0x15171a }), CITY.poles.length);
  // Each pole shows both directions: east/west lamps above north/south lamps.
  const bulbs = [0, 1].map((axis) =>
    instances(
      scene,
      axis === 0 ? new THREE.BoxGeometry(0.5, 0.26, 0.26).translate(0, 4.65, 0) : new THREE.BoxGeometry(0.26, 0.26, 0.5).translate(0, 4.15, 0),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      CITY.poles.length,
      false,
    ),
  );
  CITY.poles.forEach((p, i) => {
    setAt(poles, i, p.x, 0, p.y);
    setAt(heads, i, p.x, 0, p.y);
    bulbs.forEach((b) => setAt(b, i, p.x, 0, p.y));
  });

  const signal = { green: new THREE.Color(0x22e06a), amber: new THREE.Color(0xffb000), red: new THREE.Color(0xff2a1a) };
  return (time: number) => {
    bulbs.forEach((mesh, axis) => {
      CITY.poles.forEach((p, i) => mesh.setColorAt(i, signal[lightAt(p.road[0], p.road[1], axis as 0 | 1, time)]));
      mesh.instanceColor!.needsUpdate = true;
    });
  };
}

// Returns a function that moves the traffic and people meshes to match the simulation.
function buildMovers(scene: THREE.Scene, world: Traffic) {
  const n = world.cars.length;
  const profile = (points: number[][], width: number) => {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(shape, { depth: width, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 }).translate(0, 0, -width / 2);
  };
  const body = profile([[-2.15, 0.35], [2.15, 0.35], [2.2, 0.7], [1.95, 0.85], [0.95, 0.98], [-1.45, 1.0], [-2.15, 0.9]], 1.62);
  const cabin = profile([[-1.4, 1.0], [1.0, 0.98], [0.35, 1.5], [-0.85, 1.52]], 1.5);
  const roof = profile([[-0.88, 1.52], [0.36, 1.5], [0.2, 1.58], [-0.75, 1.6]], 1.48);
  const bodies = instances(scene, body, std({ roughness: 0.35, metalness: 0.3 }), n);
  const roofs = instances(scene, roof, std({ roughness: 0.35, metalness: 0.3 }), n);
  const glass = instances(scene, cabin, std({ color: 0x1b2a38, roughness: 0.1, metalness: 0.7 }), n);
  const tyres = instances(scene, new THREE.CylinderGeometry(0.33, 0.33, 1.84, 14).rotateX(Math.PI / 2), std({ color: 0x121212 }), n * 2);
  const hubs = instances(scene, new THREE.CylinderGeometry(0.19, 0.19, 1.86, 10).rotateX(Math.PI / 2), std({ color: 0xbcc2c9, metalness: 0.8, roughness: 0.3 }), n * 2);
  const lamps = instances(scene, new THREE.BoxGeometry(0.08, 0.14, 1.3), new THREE.MeshBasicMaterial({ color: 0xff3020 }), n, false);
  const paints = [0xe8e8e8, 0x20242b, 0x9ea4ab, 0x1f4f9c, 0xd9a520, 0x2e6b4f].map((c) => new THREE.Color(c));
  world.cars.forEach((c, i) => {
    bodies.setColorAt(i, paints[c.color]);
    roofs.setColorAt(i, paints[c.color]);
  });

  const m = world.people.length;
  const cloth = std({});
  const skin = std({});
  const torso = instances(scene, new THREE.CapsuleGeometry(0.2, 0.42, 3, 8).scale(0.8, 1, 1.15).translate(0, 1.18, 0), cloth, m);
  const head = instances(scene, new THREE.SphereGeometry(0.14, 10, 8).translate(0, 1.7, 0), skin, m);
  const hair = instances(scene, new THREE.SphereGeometry(0.148, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.015, 1.72, 0), std({ color: 0x15100c }), m);
  // Limbs hang from their pivot (hip or shoulder) so they can swing.
  const legs = instances(scene, new THREE.CapsuleGeometry(0.085, 0.68, 2, 6).translate(0, -0.42, 0), std({}), m * 2);
  const arms = instances(scene, new THREE.CapsuleGeometry(0.06, 0.52, 2, 6).translate(0, -0.3, 0), skin, m * 2);
  const shirts = [0xc0392b, 0x2471a3, 0xf4f1e8, 0x229954, 0x7d3c98, 0xd68910, 0x34495e, 0xe67e9a].map((c) => new THREE.Color(c));
  const skins = [0xc68b64, 0xa5714e, 0xe0ac86, 0x8a5a3c].map((c) => new THREE.Color(c));
  const trousers = [0x2b3240, 0x55606e, 0x6b5a45, 0x1d1f24].map((c) => new THREE.Color(c));
  world.people.forEach((p, i) => {
    torso.setColorAt(i, shirts[p.color]);
    head.setColorAt(i, skins[i % 4]);
    for (const k of [0, 1]) {
      arms.setColorAt(i * 2 + k, skins[i % 4]);
      legs.setColorAt(i * 2 + k, trousers[(i >> 2) % 4]);
    }
  });

  const moving = [bodies, roofs, glass, tyres, hubs, lamps, torso, head, hair, legs, arms];
  moving.forEach((mesh) => (mesh.frustumCulled = false));

  const limb = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, yaw: number, side: number, height: number, swing: number) => {
    dummy.position.set(x + Math.sin(yaw) * side, height, -y + Math.cos(yaw) * side);
    dummy.rotation.set(0, yaw, swing, "YXZ");
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    dummy.rotation.order = "XYZ";
  };

  return () => {
    world.cars.forEach((c, i) => {
      for (const mesh of [bodies, roofs, glass]) setAt(mesh, i, c.x, 0, c.y, c.heading);
      for (const [k, along] of [1.35, -1.35].entries()) {
        const x = c.x + Math.cos(c.heading) * along;
        const y = c.y + Math.sin(c.heading) * along;
        setAt(tyres, i * 2 + k, x, 0.33, y, c.heading);
        setAt(hubs, i * 2 + k, x, 0.33, y, c.heading);
      }
      setAt(lamps, i, c.x - Math.cos(c.heading) * 2.25, 0.75, c.y - Math.sin(c.heading) * 2.25, c.heading);
    });
    world.people.forEach((p, i) => {
      for (const mesh of [torso, head, hair]) setAt(mesh, i, p.x, 0, p.y, p.heading);
      const swing = Math.sin(p.phase) * 0.55;
      for (const [k, sign] of [1, -1].entries()) {
        limb(legs, i * 2 + k, p.x, p.y, p.heading, sign * 0.11, 0.9, swing * sign);
        limb(arms, i * 2 + k, p.x, p.y, p.heading, sign * 0.29, 1.45, -swing * sign * 0.7);
      }
    });
    moving.forEach((mesh) => (mesh.instanceMatrix.needsUpdate = true));
  };
}

function skyTexture() {
  const tex = canvasTexture(1024, 512, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, "#2f6fb8");
    grad.addColorStop(0.65, "#8fbde3");
    grad.addColorStop(1, "#d3e2ea");
    g.fillStyle = grad;
    g.fillRect(0, 0, 1024, 512);
    const rand = mulberry32(99);
    for (let k = 0; k < 500; k++) {
      const x = rand() * 1024;
      const y = 120 + rand() * 110;
      const r = 8 + rand() * 30;
      const puff = g.createRadialGradient(x, y, 0, x, y, r);
      puff.addColorStop(0, "rgba(255,255,255,0.22)");
      puff.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = puff;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

export function buildCity(scene: THREE.Scene, world: Traffic) {
  scene.background = skyTexture();
  scene.fog = new THREE.Fog(0xc4d8e4, 180, 800);
  buildStreets(scene);
  buildBuildings(scene);
  const updateLights = buildProps(scene);
  const updateMovers = buildMovers(scene, world);
  updateLights(0);
  updateMovers();
  return { updateLights, updateMovers };
}
