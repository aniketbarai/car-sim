// Land, beach, shore, mountains, the bay causeway and the ridge tunnel.
import * as THREE from "three";
import {
  BAY,
  BRIDGE,
  COAST,
  RING,
  TUNNEL,
  mulberry32,
  type Building,
} from "@/game/world";
import { addMerged, finalizeInstances, flat, instances, setAt, speckle, std } from "./common";
import { buildDisplacementMap, mountainsFromDisplacement } from "./displacement";
import { type Quality } from "./types";

function slopeBand(x0: number, x1: number, yTop: number, yBottom: number, hBottom: number, tile: number) {
  const g = new THREE.BufferGeometry();
  const zTop = -yTop;
  const zBottom = -yBottom;
  const pos = new Float32Array([
    x0, 0, zTop, x1, 0, zTop, x1, hBottom, zBottom,
    x0, 0, zTop, x1, hBottom, zBottom, x0, hBottom, zBottom,
  ]);
  const uv = new Float32Array([
    0, 0, (x1 - x0) / tile, 0, (x1 - x0) / tile, Math.abs(zBottom - zTop) / tile,
    0, 0, (x1 - x0) / tile, Math.abs(zBottom - zTop) / tile, 0, Math.abs(zBottom - zTop) / tile,
  ]);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function causeway(group: THREE.Group) {
  const concrete = std({ color: 0xb8b4aa, roughness: 0.85 });
  const steel = std({ color: 0x6f6f72, roughness: 0.5, metalness: 0.7 });

  // Fascia beams under both deck edges.
  const fascia: THREE.BufferGeometry[] = [];
  const w = BRIDGE.x1 - BRIDGE.x0 + 4;
  fascia.push(new THREE.BoxGeometry(w, 1.1, 0.6).translate((BRIDGE.x0 + BRIDGE.x1) / 2, -0.55, -BRIDGE.y1));
  fascia.push(new THREE.BoxGeometry(w, 1.1, 0.6).translate((BRIDGE.x0 + BRIDGE.x1) / 2, -0.55, -BRIDGE.y0));
  // Piers.
  for (let x = -120; x <= 120; x += 40) {
    fascia.push(new THREE.BoxGeometry(1.7, 3.6, 3.4).translate(x, -1.9, -420));
    fascia.push(new THREE.BoxGeometry(2.6, 0.5, 4.2).translate(x, -2.9, -420));
  }
  addMerged(group, fascia, concrete, true);

  // Parapet railings on both edges.
  const posts: THREE.BufferGeometry[] = [];
  const yaw = 0;
  for (let x = BRIDGE.x0; x <= BRIDGE.x1; x += 3.2) {
    posts.push(new THREE.BoxGeometry(0.12, 1.15, 0.12).translate(x, 0.57, -BRIDGE.y1 - 0.4));
    posts.push(new THREE.BoxGeometry(0.12, 1.15, 0.12).translate(x, 0.57, -BRIDGE.y0 + 0.4));
  }
  addMerged(group, posts, steel, true);
  const rails: THREE.BufferGeometry[] = [];
  for (const z of [-BRIDGE.y1 - 0.4, -BRIDGE.y0 + 0.4]) {
    rails.push(new THREE.BoxGeometry(w, 0.1, 0.1).translate((BRIDGE.x0 + BRIDGE.x1) / 2, 1.12, z));
    rails.push(new THREE.BoxGeometry(w, 0.08, 0.08).translate((BRIDGE.x0 + BRIDGE.x1) / 2, 0.66, z));
  }
  addMerged(group, rails, steel, false);
  void yaw;
}

function tunnel(group: THREE.Group) {
  const stone = std({ color: 0x8d8a83, roughness: 0.95 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffe6b0, emissiveIntensity: 1.4, toneMapped: false });

  // Cross-section of the hill that the highway passes through.
  const outer = new THREE.Shape();
  outer.moveTo(-92, -0.6);
  outer.lineTo(92, -0.6);
  outer.lineTo(92, 1.6);
  outer.lineTo(70, 15);
  outer.lineTo(46, 21.5);
  outer.lineTo(22, 25);
  outer.lineTo(0, 26.5);
  outer.lineTo(-22, 25);
  outer.lineTo(-46, 21.5);
  outer.lineTo(-70, 15);
  outer.lineTo(-92, 1.6);
  outer.closePath();
  const bore = new THREE.Path();
  bore.moveTo(-9.6, 0);
  bore.lineTo(-9.6, 4.6);
  bore.quadraticCurveTo(-9.6, 8.6, 0, 8.6);
  bore.quadraticCurveTo(9.6, 8.6, 9.6, 4.6);
  bore.lineTo(9.6, 0);
  bore.closePath();
  outer.holes.push(bore);

  const length = TUNNEL.x1 - TUNNEL.x0 + 14;
  const shellGeo = new THREE.ExtrudeGeometry(outer, { depth: length, bevelEnabled: false, curveSegments: 10 });
  const shell = new THREE.Mesh(shellGeo, std({ color: 0x6d6a62, roughness: 1, flatShading: true }));
  shell.rotation.y = Math.PI / 2;
  shell.position.set(TUNNEL.x0 - 7, -0.4, -TUNNEL.y);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  // Portal frames at each end.
  const frame = new THREE.Shape();
  frame.moveTo(-13.4, 0);
  frame.lineTo(13.4, 0);
  frame.lineTo(13.4, 5.4);
  frame.quadraticCurveTo(13.4, 12.6, 0, 12.6);
  frame.quadraticCurveTo(-13.4, 12.6, -13.4, 5.4);
  frame.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-9.6, 0);
  hole.lineTo(-9.6, 4.6);
  hole.quadraticCurveTo(-9.6, 8.6, 0, 8.6);
  hole.quadraticCurveTo(9.6, 8.6, 9.6, 4.6);
  hole.lineTo(9.6, 0);
  hole.closePath();
  frame.holes.push(hole);
  for (const x of [TUNNEL.x0 - 7.6, TUNNEL.x1 + 6.4]) {
    const g = new THREE.ExtrudeGeometry(frame, { depth: 1.2, bevelEnabled: false, curveSegments: 10 });
    const m = new THREE.Mesh(g, stone);
    m.rotation.y = Math.PI / 2;
    m.position.set(x, 0, -TUNNEL.y);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // Practical lights inside the bore so the road stays readable.
  for (const x of [-58, 58]) {
    const light = new THREE.PointLight(0xffe0b0, 60, 110, 2);
    light.position.set(x, 5.6, -TUNNEL.y);
    group.add(light);
  }

  // Interior strip lights.
  const lights: THREE.BufferGeometry[] = [];
  for (let x = TUNNEL.x0 + 6; x < TUNNEL.x1; x += 13) {
    lights.push(new THREE.BoxGeometry(0.5, 0.1, 2.6).translate(x, 8.2, -TUNNEL.y));
  }
  addMerged(group, lights, lamp, false, false);
}

export function buildTerrain(quality: Quality, buildings: Building[]): THREE.Group {
  const group = new THREE.Group();
  group.name = "terrain";

  const grassTex = speckle([84, 116, 56], 52, 3);
  const sandTex = speckle([200, 184, 138], 26, 12);
  const rockTex = speckle([104, 100, 94], 40, 21, 0, 512);
  const grassMat = std({ map: grassTex, roughness: 1 });
  const sandMat = std({ map: sandTex, roughness: 1 });
  const rockMat = std({ map: rockTex, roughness: 1 });

  // Land, with a hole for the bay.
  const land: THREE.BufferGeometry[] = [
    flat(-1700, BAY.north, 1700, 900, -0.06, 16),
    flat(-1700, COAST.beachOuter, -BAY.halfWidth, BAY.north, -0.06, 16),
    flat(BAY.halfWidth, COAST.beachOuter, 1700, BAY.north, -0.06, 16),
  ];
  addMerged(group, land, grassMat);

  // Beach and the slope into the water.
  const beach: THREE.BufferGeometry[] = [
    flat(-1700, COAST.beachOuter, -BAY.halfWidth, COAST.beachInner + 1, 0.02, 10),
    flat(BAY.halfWidth, COAST.beachOuter, 1700, COAST.beachInner + 1, 0.02, 10),
    slopeBand(-1700, -BAY.halfWidth, COAST.beachOuter, COAST.shoreline - 8, -2.9, 10),
    slopeBand(BAY.halfWidth, 1700, COAST.beachOuter, COAST.shoreline - 8, -2.9, 10),
  ];
  addMerged(group, beach, sandMat);

  // Bay walls: the shore north of the inlet and the cliffs either side.
  const walls: THREE.BufferGeometry[] = [];
  walls.push(new THREE.BoxGeometry(BAY.halfWidth * 2, 3.4, 1.6).translate(0, -1.7, -BAY.north - 0.8));
  for (const side of [-1, 1]) {
    const len = Math.abs(BAY.north - COAST.shoreline) + 2;
    walls.push(new THREE.BoxGeometry(1.6, 3.4, len).translate(side * (BAY.halfWidth + 0.2), -1.7, -(BAY.north + COAST.shoreline) / 2));
  }
  addMerged(group, walls, rockMat);

  // Mountains and distant headlands, displaced from the height map.
  const map = buildDisplacementMap(quality === "low" ? 256 : quality === "medium" ? 384 : 512);
  group.add(mountainsFromDisplacement(map, quality));

  causeway(group);
  tunnel(group);

  // A few boulders along the bay cliffs and the shoreline.
  const rand = mulberry32(515);
  const rockGeo = new THREE.IcosahedronGeometry(1, 0);
  const rockMesh = instances(group, rockGeo, rockMat, 240);
  for (let i = 0; i < 240; i++) {
    const nearShore = rand() < 0.55;
    let x: number;
    let y: number;
    if (nearShore) {
      x = -460 + rand() * 920;
      y = COAST.shoreline + rand() * 6;
      if (Math.abs(x) < BAY.halfWidth - 4) x += Math.sign(x || 1) * (BAY.halfWidth + 4);
    } else {
      x = (rand() < 0.5 ? -1 : 1) * (BAY.halfWidth + rand() * 3);
      y = BAY.north - rand() * 45;
    }
    const s = 0.7 + rand() * 2.1;
    setAt(rockMesh, i, x, -0.2 + rand() * 0.5, y, rand() * 6.28, [s, s * (0.5 + rand() * 0.5), s]);
  }
  finalizeInstances(rockMesh);

  // Rooftop water tanks and vents are handled by the building builder; keep buildings referenced
  // so the compiler does not drop the parameter (used for shadow decisions in future).
  void buildings;
  void RING;
  return group;
}
