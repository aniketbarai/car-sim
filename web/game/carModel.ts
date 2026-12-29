// The player's car: a box placeholder that is replaced by the Corvette model once loaded.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { CAR } from "@/game/vehicle";

// "Corvette Stingray" by Harri3D, CC BY 4.0 (converted and simplified).
const CAR_MODEL_URL = "/models/corvette.glb";

export function buildCar(): {
  group: THREE.Group;
  wheelPivots: THREE.Group[];
  wheelSpins: THREE.Group[];
  brakeLights: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.3, metalness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x14202e, roughness: 0.1, metalness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xbfc5cc, roughness: 0.2, metalness: 0.9 });
  const brakeLights = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.4 });
  const headLights = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6d5, emissiveIntensity: 1.2 });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // Body: lower tub, bonnet, cabin, boot.
  add(new THREE.BoxGeometry(4.3, 0.55, 1.85), paint, 0, 0.55);
  add(new THREE.BoxGeometry(1.6, 0.12, 1.75), paint, 1.35, 0.9);
  add(new THREE.BoxGeometry(2.1, 0.6, 1.55), glass, -0.25, 1.15);
  add(new THREE.BoxGeometry(1.25, 0.5, 1.5), paint, -1.45, 1.0);
  // Spoiler.
  add(new THREE.BoxGeometry(0.35, 0.05, 1.75), dark, -2.05, 1.28);
  add(new THREE.BoxGeometry(0.06, 0.3, 0.06), dark, -1.95, 1.1, 0.7);
  add(new THREE.BoxGeometry(0.06, 0.3, 0.06), dark, -1.95, 1.1, -0.7);
  // Lights.
  add(new THREE.BoxGeometry(0.06, 0.18, 0.4), headLights, 2.17, 0.7, 0.6);
  add(new THREE.BoxGeometry(0.06, 0.18, 0.4), headLights, 2.17, 0.7, -0.6);
  add(new THREE.BoxGeometry(0.06, 0.16, 1.2), brakeLights, -2.17, 0.75, 0);
  // Exhaust.
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8).rotateZ(Math.PI / 2), chrome, -2.2, 0.35, 0.4);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8).rotateZ(Math.PI / 2), chrome, -2.2, 0.35, -0.4);

  // Wheels: pivot (steering) > spinning tyre.
  const wheelPivots: THREE.Group[] = [];
  const wheelSpins: THREE.Group[] = [];
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.3, metalness: 0.8 });
  const tyreGeo = new THREE.CylinderGeometry(CAR.wheelRadius, CAR.wheelRadius, 0.26, 20);
  tyreGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(CAR.wheelRadius * 0.6, CAR.wheelRadius * 0.6, 0.27, 12);
  rimGeo.rotateX(Math.PI / 2);
  const corners: [number, number][] = [
    [CAR.cgToFront, CAR.trackWidth / 2],
    [CAR.cgToFront, -CAR.trackWidth / 2],
    [-CAR.cgToRear, CAR.trackWidth / 2],
    [-CAR.cgToRear, -CAR.trackWidth / 2],
  ];
  for (const [px, py] of corners) {
    const pivot = new THREE.Group();
    // Game y (left) is three.js -z.
    pivot.position.set(px, CAR.wheelRadius, -py);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(tyreGeo, tyreMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tyre.castShadow = true;
    spin.add(tyre, rim);
    pivot.add(spin);
    group.add(pivot);
    wheelPivots.push(pivot);
    wheelSpins.push(spin);
  }

  return { group, wheelPivots, wheelSpins, brakeLights };
}

// Replaces the placeholder boxes with the Corvette model. If loading fails, the boxes stay.
export function loadCarModel(
  car: ReturnType<typeof buildCar>,
  envMap: THREE.Texture,
  isDisposed: () => boolean,
) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    CAR_MODEL_URL,
    (gltf) => {
      if (isDisposed()) return;
      gltf.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mat = o.material as THREE.MeshStandardMaterial;
        mat.envMap = envMap;
        if (mat.name === "TailLamp") o.material = car.brakeLights;
        o.castShadow = !mat.transparent;
        o.receiveShadow = true;
      });
      car.brakeLights.envMap = envMap;

      // Drop the placeholder meshes, keeping the wheel pivot groups.
      car.group.children.filter((c) => c instanceof THREE.Mesh).forEach((c) => car.group.remove(c));
      car.group.add(gltf.scene.getObjectByName("body")!);

      (["FL", "FR", "RL", "RR"] as const).forEach((id, i) => {
        const wheel = gltf.scene.getObjectByName(`wheel_${id}`)!;
        const brake = gltf.scene.getObjectByName(`brake_${id}`)!;
        car.wheelPivots[i].position.copy(wheel.position);
        wheel.position.set(0, 0, 0);
        brake.position.sub(car.wheelPivots[i].position);
        car.wheelSpins[i].clear();
        car.wheelSpins[i].add(wheel);
        car.wheelPivots[i].add(brake); // calipers steer but do not spin
      });
    },
    undefined,
    (err) => console.error("Could not load the car model", err),
  );
}

