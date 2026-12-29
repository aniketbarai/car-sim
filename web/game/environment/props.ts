// Street furniture and vegetation: trees, palms, lamps, traffic signals and the
// roundabout lighthouse.
import * as THREE from "three";
import { CITY, ROUNDABOUT, SCENERY, mulberry32 } from "@/game/world";
import { addMerged, finalizeInstances, instances, mergeList, setAt, speckle, std } from "./common";
import { lightAt } from "@/game/traffic";
import { type Quality } from "./types";

export interface Props {
  group: THREE.Group;
  updateSignals: (time: number) => void;
  setNight: (amount: number) => void;
  setQuality: (q: Quality) => void;
}

// A shared clock drives the vegetation sway in the vertex shader.
const wind = { value: 0 };

function windify(mat: THREE.Material, amount: number) {
  const m = mat as THREE.MeshStandardMaterial & { onBeforeCompile?: (s: THREE.WebGLProgramParametersWithUniforms) => void };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = `uniform float uWind;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vec2 inst = instanceMatrix[3].xz;
      float phase = uWind * 1.35 + inst.x * 0.21 + inst.y * 0.17;
      float lift = max(0.0, position.y) * ${amount.toFixed(3)};
      transformed.x += sin(phase) * lift * 0.11;
      transformed.z += cos(phase * 0.83 + 1.2) * lift * 0.08;`,
    );
  };
  m.customProgramCacheKey = () => `wind-${amount}`;
}

export function buildProps(quality: Quality): Props {
  const group = new THREE.Group();
  group.name = "props";
  const rand = mulberry32(31);

  // ---- deciduous trees ----
  const leaves = mergeList(
    [
      [0, 4.4, 0, 2],
      [1.2, 3.9, 0.4, 1.4],
      [-1.1, 4.1, -0.5, 1.5],
      [0.1, 5.6, -0.2, 1.3],
      [-0.2, 3.8, 1.2, 1.2],
    ].map(([x, y, z, r]) => new THREE.IcosahedronGeometry(r, 1).translate(x, y, z)),
  )!;
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 4, 7).translate(0, 2, 0);
  const trunkMat = std({ color: 0x5a4330, roughness: 1 });
  const leafMat = std({ map: speckle([96, 132, 62], 96, 23), flatShading: true, roughness: 0.95 });
  windify(leafMat, 0.55);
  const nTrees = CITY.trees.length;
  const trunks = instances(group, trunkGeo, trunkMat, nTrees, quality !== "low");
  const crowns = instances(group, leaves, leafMat, nTrees, quality !== "low");
  const color = new THREE.Color();
  CITY.trees.forEach((t, i) => {
    const yaw = rand() * 6;
    setAt(trunks, i, t.x, 0, t.y, yaw, t.scale);
    setAt(crowns, i, t.x, 0, t.y, yaw, t.scale);
    crowns.setColorAt(i, color.setHSL(0.24 + rand() * 0.08, 0.35, 0.6 + rand() * 0.3));
  });

  // ---- palms along the coast ----
  const palmTrunk = new THREE.CylinderGeometry(0.16, 0.34, 6.4, 7).translate(0, 3.2, 0);
  const frond = mergeList(
    Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      const g = new THREE.ConeGeometry(1.5, 4.6, 4, 1, true);
      g.rotateZ(Math.PI / 2.25);
      g.rotateY(a);
      g.translate(Math.cos(a) * 1.5, 6.5 + (i % 2) * 0.18, Math.sin(a) * 1.5);
      return g;
    }),
  )!;
  const palmTrunks = instances(group, palmTrunk, std({ color: 0x7a6247, roughness: 1 }), SCENERY.palms.length, quality !== "low");
  const palmMat = std({ color: 0x4e7c3a, roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
  windify(palmMat, 0.9);
  const palmCrowns = instances(group, frond, palmMat, SCENERY.palms.length, quality !== "low");
  SCENERY.palms.forEach((p, i) => {
    const yaw = rand() * 6.28;
    const lean = 0.04 + rand() * 0.08;
    setAt(palmTrunks, i, p.x, 0, p.y, yaw, p.scale);
    palmTrunks.setMatrixAt(i, tilted(p.x, p.y, yaw, lean, p.scale));
    setAt(palmCrowns, i, p.x, 0, p.y, yaw, p.scale);
  });
  palmTrunks.instanceMatrix.needsUpdate = true;

  // ---- street lamps ----
  const metal = std({ color: 0x3b4149, metalness: 0.6, roughness: 0.45 });
  const cityPost = mergeList([
    new THREE.CylinderGeometry(0.09, 0.13, 6, 8).translate(0, 3, 0),
    new THREE.BoxGeometry(1.4, 0.08, 0.08).translate(0.65, 6, 0),
    new THREE.BoxGeometry(0.5, 0.16, 0.28).translate(1.4, 5.95, 0),
  ])!;
  const cityLamps = instances(group, cityPost, metal, CITY.lamps.length, quality === "high");
  const cityHeads = instances(
    group,
    new THREE.BoxGeometry(0.42, 0.06, 0.24).translate(1.4, 5.86, 0),
    new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: 0xffcf8a, emissiveIntensity: 0, toneMapped: false }),
    CITY.lamps.length,
    false,
  );
  CITY.lamps.forEach((l, i) => {
    setAt(cityLamps, i, l.x, 0, l.y, l.yaw);
    setAt(cityHeads, i, l.x, 0, l.y, l.yaw);
  });

  // Highway lamps: taller, with a two-lamp head.
  const hwPost = mergeList([
    new THREE.CylinderGeometry(0.11, 0.17, 9, 8).translate(0, 4.5, 0),
    new THREE.BoxGeometry(2.1, 0.1, 0.12).translate(1.0, 9, 0),
    new THREE.BoxGeometry(0.9, 0.16, 0.34).translate(2.0, 8.94, 0),
  ])!;
  const hwLamps = instances(group, hwPost, metal, SCENERY.lamps.length, quality !== "low");
  const hwHeads = instances(
    group,
    new THREE.BoxGeometry(0.8, 0.08, 0.28).translate(2.0, 8.85, 0),
    new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: 0xffd28a, emissiveIntensity: 0, toneMapped: false }),
    SCENERY.lamps.length,
    false,
  );
  SCENERY.lamps.forEach((l, i) => {
    setAt(hwLamps, i, l.x, 0, l.y, l.yaw);
    setAt(hwHeads, i, l.x, 0, l.y, l.yaw);
  });

  finalizeInstances(trunks, crowns, palmTrunks, palmCrowns, cityLamps, cityHeads, hwLamps, hwHeads);

  // ---- traffic signals ----
  const poles = instances(group, new THREE.CylinderGeometry(0.09, 0.11, 4, 8).translate(0, 2, 0), metal, CITY.poles.length);
  const heads = instances(group, new THREE.BoxGeometry(0.45, 1.1, 0.45).translate(0, 4.4, 0), std({ color: 0x15171a }), CITY.poles.length);
  const bulbs = [0, 1].map((axis) =>
    instances(
      group,
      axis === 0
        ? new THREE.BoxGeometry(0.5, 0.26, 0.26).translate(0, 4.65, 0)
        : new THREE.BoxGeometry(0.26, 0.26, 0.5).translate(0, 4.15, 0),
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

  finalizeInstances(poles, heads, bulbs[0], bulbs[1]);

  // ---- lighthouse on the roundabout ----
  const lighthouse = new THREE.Group();
  const white = std({ color: 0xf3f0e6, roughness: 0.6 });
  const red = std({ color: 0xc0392b, roughness: 0.6 });
  const towerParts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  const tower = new THREE.CylinderGeometry(1.6, 2.7, 13, 20, 1, false);
  tower.translate(0, 6.5, 0);
  towerParts.push({ geo: tower, mat: white });
  const band = new THREE.CylinderGeometry(1.95, 2.15, 1.7, 20);
  band.translate(0, 4.2, 0);
  towerParts.push({ geo: band, mat: red });
  const gallery = new THREE.CylinderGeometry(2.15, 2.15, 0.35, 20);
  gallery.translate(0, 13.1, 0);
  towerParts.push({ geo: gallery, mat: red });
  const lantern = new THREE.CylinderGeometry(1.25, 1.25, 1.7, 12);
  lantern.translate(0, 14.1, 0);
  const lanternMat = new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xffe1a0, emissiveIntensity: 0.4, toneMapped: false });
  towerParts.push({ geo: lantern, mat: lanternMat });
  const cap = new THREE.ConeGeometry(1.6, 1.6, 12);
  cap.translate(0, 15.7, 0);
  towerParts.push({ geo: cap, mat: red });
  for (const part of towerParts) {
    const m = new THREE.Mesh(part.geo, part.mat);
    m.castShadow = true;
    m.receiveShadow = true;
    lighthouse.add(m);
  }
  lighthouse.position.set(ROUNDABOUT.x, 0.05, -ROUNDABOUT.y);
  group.add(lighthouse);
  // A slowly sweeping beam, visible after dusk.
  const beamGeo = new THREE.ConeGeometry(7, 120, 12, 1, true);
  beamGeo.translate(0, -60, 0);
  beamGeo.rotateZ(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe2a8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, 14.1, 0);
  lighthouse.add(beam);

  // ---- signal updates ----
  const signal = {
    green: new THREE.Color(0x22e06a),
    amber: new THREE.Color(0xffb000),
    red: new THREE.Color(0xff2a1a),
  };
  const updateSignals = (time: number) => {
    wind.value = time;
    bulbs.forEach((mesh, axis) => {
      CITY.poles.forEach((p, i) => {
        mesh.setColorAt(i, signal[lightAt(p.road[0], p.road[1], axis as 0 | 1, time)]);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  };

  let beamAngle = 0;
  const setNight = (amount: number) => {
    (hwHeads.material as THREE.MeshStandardMaterial).emissiveIntensity = amount * 1.6;
    (cityHeads.material as THREE.MeshStandardMaterial).emissiveIntensity = amount * 1.5;
    lanternMat.emissiveIntensity = 0.4 + amount * 2.2;
    beamMat.opacity = amount * 0.16;
    beamAngle += 0.02;
    beam.rotation.y = beamAngle;
  };

  const setQuality = (q: Quality) => {
    const factor = q === "low" ? 0.55 : q === "medium" ? 0.82 : 1;
    const keep = Math.floor(nTrees * factor);
    trunks.count = keep;
    crowns.count = keep;
    palmTrunks.count = q === "low" ? Math.floor(SCENERY.palms.length * 0.6) : SCENERY.palms.length;
    palmCrowns.count = palmTrunks.count;
    cityLamps.castShadow = q === "high";
  };
  setQuality(quality);

  return { group, updateSignals, setNight, setQuality };
}

function tilted(x: number, y: number, yaw: number, lean: number, scale: number) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, lean, "YXZ"));
  m.compose(new THREE.Vector3(x, 0, -y), q, new THREE.Vector3(scale, scale, scale));
  return m;
}
