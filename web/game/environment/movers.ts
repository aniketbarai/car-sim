// Instanced rendering for AI traffic and pedestrians.
import * as THREE from "three";
import { type Traffic } from "@/game/traffic";
import { ROADS, ROAD_HALF } from "@/game/world";
import { addMerged, instances, setAt, std } from "./common";
import { type Quality } from "./types";

export interface Movers {
  group: THREE.Group;
  update: () => void;
  setQuality: (q: Quality) => void;
  setNight: (amount: number) => void;
}

export function buildMovers(world: Traffic, quality: Quality): Movers {
  const group = new THREE.Group();
  group.name = "traffic";

  const profile = (points: number[][], width: number) => {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelSize: 0.08,
      bevelThickness: 0.08,
      bevelSegments: 2,
    }).translate(0, 0, -width / 2);
  };
  const body = profile([[-2.15, 0.35], [2.15, 0.35], [2.2, 0.7], [1.95, 0.85], [0.95, 0.98], [-1.45, 1.0], [-2.15, 0.9]], 1.62);
  const cabin = profile([[-1.4, 1.0], [1.0, 0.98], [0.35, 1.5], [-0.85, 1.52]], 1.5);
  const roof = profile([[-0.88, 1.52], [0.36, 1.5], [0.2, 1.58], [-0.75, 1.6]], 1.48);

  const n = world.cars.length + world.loopers.length;
  const paintMat = () => new THREE.MeshPhysicalMaterial({ roughness: 0.32, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.12 });
  const bodies = instances(group, body, paintMat(), n);
  const roofs = instances(group, roof, paintMat(), n);
  const glass = instances(group, cabin, std({ color: 0x1b2a38, roughness: 0.1, metalness: 0.7 }), n);
  const tyres = instances(group, new THREE.CylinderGeometry(0.33, 0.33, 1.84, 14).rotateX(Math.PI / 2), std({ color: 0x121212 }), n * 2);
  const hubs = instances(group, new THREE.CylinderGeometry(0.19, 0.19, 1.86, 10).rotateX(Math.PI / 2), std({ color: 0xbcc2c9, metalness: 0.8, roughness: 0.3 }), n * 2);
  const lamps = instances(group, new THREE.BoxGeometry(0.08, 0.14, 1.3), new THREE.MeshBasicMaterial({ color: 0xff3020 }), n, false);
  const headlamps = instances(
    group,
    new THREE.BoxGeometry(0.06, 0.12, 0.35),
    new THREE.MeshBasicMaterial({ color: 0xfff4d0, toneMapped: false }),
    n * 2,
    false,
  );

  const paints = [0xe8e8e8, 0x20242b, 0x9ea4ab, 0x1f4f9c, 0xd9a520, 0x2e6b4f].map((c) => new THREE.Color(c));
  const paint = (i: number, color: number) => {
    bodies.setColorAt(i, paints[color % paints.length]);
    roofs.setColorAt(i, paints[color % paints.length]);
  };
  world.cars.forEach((c, i) => paint(i, c.color));
  world.loopers.forEach((l, i) => paint(world.cars.length + i, l.color));

  // ---- pedestrians ----
  const m = world.people.length;
  const cloth = std({ roughness: 0.93 });
  const skin = std({ roughness: 0.5 });
  const torso = instances(group, new THREE.CapsuleGeometry(0.2, 0.42, 3, 8).scale(0.8, 1, 1.15).translate(0, 1.18, 0), cloth, m);
  const head = instances(group, new THREE.SphereGeometry(0.14, 10, 8).translate(0, 1.7, 0), skin, m);
  const hair = instances(group, new THREE.SphereGeometry(0.148, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.015, 1.72, 0), std({ color: 0x15100c }), m);
  const legs = instances(group, new THREE.CapsuleGeometry(0.085, 0.68, 2, 6).translate(0, -0.42, 0), cloth, m * 2);
  const arms = instances(group, new THREE.CapsuleGeometry(0.06, 0.52, 2, 6).translate(0, -0.3, 0), skin, m * 2);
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

  // ---- police: patrol cars and officers on the pavement at four junctions ----
  const policeWhite = std({ color: 0xf2f2ee, roughness: 0.4 });
  const policeBlue = std({ color: 0x1d3f8f, roughness: 0.5 });
  const policeGlass = std({ color: 0x1b2a38, roughness: 0.1, metalness: 0.6 });
  const navy = std({ color: 0x1c2740, roughness: 0.9 });
  const uniformSkin = std({ color: 0xc68b64, roughness: 0.55 });
  const lightRed = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false });
  const lightBlue = new THREE.MeshBasicMaterial({ color: 0x2a7bff, toneMapped: false });
  const carParts: THREE.BufferGeometry[] = [];
  const carStripes: THREE.BufferGeometry[] = [];
  const carGlass: THREE.BufferGeometry[] = [];
  const bars: THREE.BufferGeometry[] = [];
  const barsBlue: THREE.BufferGeometry[] = [];
  const officerParts: THREE.BufferGeometry[] = [];
  const officerSkin: THREE.BufferGeometry[] = [];
  const junctions: [number, number][] = [
    [2, 2],
    [4, 2],
    [3, 4],
    [1, 5],
  ];
  for (const [i, j] of junctions) {
    const jx = ROADS[i];
    const jy = ROADS[j];
    for (const [sx, sy] of [[1, 1], [-1, -1]] as const) {
      // Patrol car parked on the pavement corner, facing along the road.
      const cx = jx + sx * (ROAD_HALF + 2.6);
      const cz = -(jy + sy * (ROAD_HALF + 2.4));
      carParts.push(new THREE.BoxGeometry(4.4, 0.9, 1.9).translate(cx, 0.6, cz));
      carParts.push(new THREE.BoxGeometry(2.4, 0.7, 1.8).translate(cx - 0.2, 1.5, cz));
      carStripes.push(new THREE.BoxGeometry(4.45, 0.18, 1.92).translate(cx, 0.95, cz));
      carGlass.push(new THREE.BoxGeometry(2.25, 0.5, 1.82).translate(cx - 0.2, 1.5, cz));
      bars.push(new THREE.BoxGeometry(0.9, 0.18, 0.4).translate(cx - 0.2, 2.0, cz + 0.45));
      barsBlue.push(new THREE.BoxGeometry(0.9, 0.18, 0.4).translate(cx - 0.2, 2.0, cz - 0.45));
      // Two officers on the pavement beside the car.
      for (const k of [0, 1]) {
        const ox = jx + sx * (ROAD_HALF + 1.6 + k * 1.6);
        const oz = -(jy + sy * (ROAD_HALF + 1.2 + k * 0.4));
        officerParts.push(new THREE.BoxGeometry(0.46, 0.7, 0.3).translate(ox, 1.3, oz));
        officerParts.push(new THREE.BoxGeometry(0.2, 0.9, 0.2).translate(ox - 0.1, 0.45, oz));
        officerParts.push(new THREE.BoxGeometry(0.2, 0.9, 0.2).translate(ox + 0.1, 0.45, oz));
        officerParts.push(new THREE.BoxGeometry(0.48, 0.12, 0.2).translate(ox, 1.66, oz));
        officerSkin.push(new THREE.SphereGeometry(0.13, 10, 8).translate(ox, 1.85, oz));
      }
    }
  }
  addMerged(group, carParts, policeWhite);
  addMerged(group, carStripes, policeBlue);
  addMerged(group, carGlass, policeGlass);
  addMerged(group, bars, lightRed, false);
  addMerged(group, barsBlue, lightBlue, false);
  addMerged(group, officerParts, navy);
  addMerged(group, officerSkin, uniformSkin);

  const moving = [bodies, roofs, glass, tyres, hubs, lamps, headlamps, torso, head, hair, legs, arms];
  moving.forEach((mesh) => (mesh.frustumCulled = false));

  const limb = (
    mesh: THREE.InstancedMesh,
    i: number,
    x: number,
    y: number,
    yaw: number,
    side: number,
    height: number,
    swing: number,
  ) => {
    const o = new THREE.Object3D();
    o.position.set(x + Math.sin(yaw) * side, height, -y + Math.cos(yaw) * side);
    o.rotation.set(0, yaw, swing, "YXZ");
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  };

  let night = 0;
  const update = () => {
    const place = (i: number, x: number, y: number, heading: number) => {
      for (const mesh of [bodies, roofs, glass]) setAt(mesh, i, x, 0, y, heading);
      for (const [k, along] of [1.35, -1.35].entries()) {
        const wx = x + Math.cos(heading) * along;
        const wy = y + Math.sin(heading) * along;
        setAt(tyres, i * 2 + k, wx, 0.33, wy, heading);
        setAt(hubs, i * 2 + k, wx, 0.33, wy, heading);
      }
      // Rear lamps and (at night) headlamps.
      const rearX = x - Math.cos(heading) * 2.25;
      const rearY = y - Math.sin(heading) * 2.25;
      setAt(lamps, i, rearX, 0.75, rearY, heading);
      for (const [k, side] of [0.55, -0.55].entries()) {
        // Front corners: forward 2.15 m, then `side` metres to the left.
        const hx = x + Math.cos(heading) * 2.15 - Math.sin(heading) * side;
        const hy = y + Math.sin(heading) * 2.15 + Math.cos(heading) * side;
        setAt(headlamps, i * 2 + k, hx, 0.72, hy, heading);
      }
    };
    world.cars.forEach((c, i) => place(i, c.x, c.y, c.heading));
    world.loopers.forEach((l, i) => place(world.cars.length + i, l.x, l.y, l.heading));
    world.people.forEach((p, i) => {
      for (const mesh of [torso, head, hair]) setAt(mesh, i, p.x, 0, p.y, p.heading);
      const swing = Math.sin(p.phase) * 0.55;
      for (const [k, sign] of [1, -1].entries()) {
        limb(legs, i * 2 + k, p.x, p.y, p.heading, sign * 0.11, 0.9, swing * sign);
        limb(arms, i * 2 + k, p.x, p.y, p.heading, sign * 0.29, 1.45, -swing * sign * 0.7);
      }
    });
    moving.forEach((mesh) => (mesh.instanceMatrix.needsUpdate = true));
    void night;
  };

  const setQuality = (q: Quality) => {
    const factor = q === "low" ? 0.35 : q === "medium" ? 0.65 : 1;
    const keep = Math.max(1, Math.floor(m * factor));
    torso.count = keep;
    head.count = keep;
    hair.count = keep;
    legs.count = keep * 2;
    arms.count = keep * 2;
  };
  setQuality(quality);

  return {
    group,
    update,
    setQuality,
    setNight: (amount: number) => {
      night = amount;
      (headlamps.material as THREE.MeshBasicMaterial).opacity = 1;
      (headlamps.material as THREE.MeshBasicMaterial).transparent = amount > 0.02;
      (headlamps.material as THREE.MeshBasicMaterial).color.setRGB(
        0.15 + 0.85 * amount,
        0.15 + 0.85 * amount,
        0.12 + 0.75 * amount,
      );
    },
  };
}
