// The player's car: model loading, materials, wheels, lights, cockpit interior, damage.
//
// A box stand-in is visible until the GLB arrives (and stays if loading fails), so the game
// is always playable.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { CAR, type VehicleState } from "@/game/vehicle";
import { type CameraMode } from "@/game/camera";
import { type CarSetup } from "@/game/state";

// "Corvette Stingray" by Harri3D, CC BY 4.0 (converted and simplified).
const CAR_MODEL_URL = "/models/corvette.glb";

// Panel seams, a shoulder line, a grille and side vents, drawn from the shell's position in
// normalised [0,1] coordinates (x forward, y up, z across the car). The GLB has no UVs, so this
// is the only way to carve these details without re-modelling the car.
const PANEL_GLSL = /* glsl */ `
  float seam(float v, float at, float w) {
    return 1.0 - smoothstep(0.0, w, abs(v - at));
  }
  float panelShade(vec3 p) {
    float side = smoothstep(0.28, 0.42, abs(p.z - 0.5));
    float seams = seam(p.x, 0.42, 0.0035) + seam(p.x, 0.68, 0.0035) + seam(p.x, 0.12, 0.0035);
    seams *= side * step(0.2, p.y) * step(p.y, 0.72);
    float shoulder = seam(p.y, 0.46, 0.005) * side;
    // Front grille: horizontal slats in a band across the nose.
    float grille = smoothstep(0.86, 0.9, p.x) * step(0.3, p.y) * step(p.y, 0.5) * (1.0 - smoothstep(0.3, 0.42, abs(p.z - 0.5)));
    grille *= step(0.5, fract(p.y * 46.0));
    // Side vents behind the door: vertical slats.
    float vents = smoothstep(0.22, 0.26, p.x) * (1.0 - smoothstep(0.36, 0.4, p.x)) * step(0.4, p.y) * step(p.y, 0.56) * side;
    vents *= step(0.5, fract(p.x * 70.0));
    float k = 1.0 - 0.45 * clamp(seams + shoulder, 0.0, 1.0) - 0.5 * clamp(grille, 0.0, 1.0) - 0.4 * clamp(vents, 0.0, 1.0);
    return k;
  }
`;

export interface CarViewOptions {
  cameraMode: CameraMode;
  brake: number;
  headlights: boolean;
  indicator: -1 | 0 | 1; // -1 left, 1 right, 0 off
  hazards: boolean;
  reversing: boolean;
  damage: number; // 0..1
  lowQuality: boolean;
}

export interface CarView {
  group: THREE.Group;
  paint: THREE.MeshPhysicalMaterial;
  update: (state: VehicleState, dt: number, opts: CarViewOptions) => void;
  /**
   * Pushes a dent into the painted shell. `where` is on the car's footprint: x from -1 (rear) to 1
   * (front), z from -1 (left) to 1 (right). `amount` is the dent depth in metres, before falloff.
   */
  dent: (where: THREE.Vector2, amount: number) => void;
  /** Removes all dents (after a reset). */
  repair: () => void;
  setHeadlightBeam: (on: boolean) => void;
  /** Paint, finish, rims, tint, headlight colour from the garage. */
  applySetup: (setup: CarSetup) => void;
  dispose: () => void;
}

export interface CarViewOptions2 {
  onReady?: () => void;
}

const CORNERS = [
  [CAR.cgToFront, CAR.trackWidth / 2],
  [CAR.cgToFront, -CAR.trackWidth / 2],
  [-CAR.cgToRear, CAR.trackWidth / 2],
  [-CAR.cgToRear, -CAR.trackWidth / 2],
] as const;

const STATIC_FRONT = (CAR.mass * 9.81 * CAR.cgToRear) / CAR.wheelbase / 2;
const STATIC_REAR = (CAR.mass * 9.81 * CAR.cgToFront) / CAR.wheelbase / 2;

export function buildCarView(opts: { onReady?: () => void } = {}): CarView {
  const group = new THREE.Group();
  group.name = "player-car";
  const bodyRoot = new THREE.Group();
  bodyRoot.name = "body-root";
  group.add(bodyRoot);

  const paint = new THREE.MeshPhysicalMaterial({
    color: 0xa8121f,
    metalness: 0.55,
    roughness: 0.26,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2630,
    metalness: 0.7,
    roughness: 0.08,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.7 });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x4a0708,
    emissive: 0xff1b12,
    emissiveIntensity: 0.35,
    toneMapped: false,
  });
  const reverseMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, emissive: 0xfffbe8, emissiveIntensity: 0, toneMapped: false });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2cf, emissiveIntensity: 0.8, toneMapped: false });
  const amberLeftMat = new THREE.MeshStandardMaterial({ color: 0x8a4a00, emissive: 0xff9d00, emissiveIntensity: 0, toneMapped: false });
  const amberRightMat = new THREE.MeshStandardMaterial({ color: 0x8a4a00, emissive: 0xff9d00, emissiveIntensity: 0, toneMapped: false });

  // ---- placeholder body (replaced by the GLB) ----
  const placeholder = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    placeholder.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(4.3, 0.55, 1.85), paint, 0, 0.55);
  add(new THREE.BoxGeometry(1.6, 0.12, 1.75), paint, 1.35, 0.9);
  add(new THREE.BoxGeometry(2.1, 0.6, 1.55), glassMat, -0.25, 1.15);
  add(new THREE.BoxGeometry(1.25, 0.5, 1.5), paint, -1.45, 1.0);
  add(new THREE.BoxGeometry(0.06, 0.18, 0.4), headMat, 2.17, 0.7, 0.6);
  add(new THREE.BoxGeometry(0.06, 0.18, 0.4), headMat, 2.17, 0.7, -0.6);
  add(new THREE.BoxGeometry(0.06, 0.16, 1.2), tailMat, -2.17, 0.75, 0);
  bodyRoot.add(placeholder);

  // ---- indicator lamps (front and rear, both sides) ----
  // side -1 is the car's left (game +y maps to three -z).
  const lampGeo = new THREE.BoxGeometry(0.06, 0.1, 0.26);
  const addLamp = (mat: THREE.Material, x: number, y: number, z: number, sized = 1) => {
    const m = new THREE.Mesh(sized === 1 ? lampGeo : new THREE.BoxGeometry(0.05, 0.05, 0.14), mat);
    m.position.set(x, y, z);
    bodyRoot.add(m);
    return m;
  };
  // Left is -z. The front repeaters only appear while they flash: a box on the
  // nose reads as a wooden block when it is lit out.
  const frontLeft = addLamp(amberLeftMat, 2.01, 0.62, -0.8, 0.5);
  const frontRight = addLamp(amberRightMat, 2.01, 0.62, 0.8, 0.5);
  frontLeft.visible = false;
  frontRight.visible = false;
  addLamp(amberLeftMat, -2.12, 0.84, -0.68);
  addLamp(amberRightMat, -2.12, 0.84, 0.68);
  const reverseLamp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.3), reverseMat);
  reverseLamp.position.set(-2.16, 0.6, 0);
  bodyRoot.add(reverseLamp);

  // ---- wheels: pivot (steering) > spin ----
  const wheelPivots: THREE.Group[] = [];
  const wheelSpins: THREE.Group[] = [];
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.3, metalness: 0.8 });
  const tyreGeo = new THREE.CylinderGeometry(CAR.wheelRadius, CAR.wheelRadius, 0.26, 20).rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(CAR.wheelRadius * 0.62, CAR.wheelRadius * 0.62, 0.27, 12).rotateX(Math.PI / 2);
  const baseY: number[] = CORNERS.map(() => CAR.wheelRadius);
  CORNERS.forEach(([px, py], i) => {
    const pivot = new THREE.Group();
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
  });

  // ---- headlight beams ----
  const beams: THREE.SpotLight[] = [];
  for (const side of [-1, 1]) {
    const light = new THREE.SpotLight(0xfff0cc, 0, 80, 0.5, 0.55, 1.1);
    light.position.set(2.0, 0.75, side * 0.62);
    light.castShadow = false;
    const target = new THREE.Object3D();
    target.position.set(30, 0, side * 2.2);
    group.add(target);
    light.target = target;
    group.add(light);
    beams.push(light);
  }

  // ---- cockpit interior (only visible from inside) ----
  // The GLB cabin runs x -2.02..0.63 with the roof at y 1.25, so the eye sits at 1.06.
  const cockpit = new THREE.Group();
  const dashMat = new THREE.MeshStandardMaterial({ color: 0x4a4f57, roughness: 0.92 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x666d78, roughness: 0.45, metalness: 0.4 });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    cockpit.add(m);
    return m;
  };
  box(0.42, 0.16, 1.58, 0.68, 0.82, 0, dashMat); // dash body
  box(0.3, 0.05, 1.5, 0.68, 0.905, 0, dashMat); // top pad
  box(0.26, 0.07, 0.48, 0.55, 0.945, -0.31, trimMat); // binnacle hood
  box(1.15, 0.24, 0.04, -0.32, 0.9, -0.74, dashMat); // door card left
  box(1.15, 0.24, 0.04, -0.32, 0.9, 0.74, dashMat); // door card right
  box(0.08, 0.3, 1.4, -1.2, 0.92, 0, dashMat); // rear bulkhead
  box(1.6, 0.03, 1.4, -0.3, 0.72, 0, darkMat); // floor
  // Small emissive dials facing the driver, inside the binnacle.
  for (const [z, color] of [
    [-0.38, 0xff5a3c],
    [-0.24, 0x66d9ff],
  ] as const) {
    const dial = new THREE.Mesh(
      new THREE.CircleGeometry(0.045, 20),
      new THREE.MeshBasicMaterial({ color, toneMapped: false }),
    );
    dial.position.set(0.43, 0.94, z);
    dial.rotation.y = -Math.PI / 2;
    cockpit.add(dial);
  }
  // Steering wheel, tilted back like the real car.
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0.44, 0.85, -0.31);
  wheelGroup.rotation.z = 0.45;
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.02, 8, 28), trimMat);
  rimTorus.rotation.y = Math.PI / 2;
  wheelGroup.add(rimTorus);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.14, 0.028), trimMat);
    spoke.position.set(0, Math.cos(a) * 0.07, Math.sin(a) * 0.07);
    spoke.rotation.x = -a;
    wheelGroup.add(spoke);
  }
  cockpit.add(wheelGroup);
  // Slim A-pillars and a header rail at the top of the screen.
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.045, 0.055), trimMat);
    pillar.position.set(0.4, 1.07, side * 0.66);
    pillar.rotation.z = -0.28;
    cockpit.add(pillar);
  }
  const headliner = new THREE.MeshStandardMaterial({ color: 0x6b7079, roughness: 0.95 });
  box(1.5, 0.04, 1.34, -0.32, 1.2, 0, headliner);
  box(0.09, 0.05, 1.34, 0.44, 1.19, 0, headliner);
  cockpit.visible = false;
  bodyRoot.add(cockpit);

  // ---- GLB load ----
  let disposed = false;
  let modelMaterials: THREE.Material[] = [];
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(
    CAR_MODEL_URL,
    (gltf) => {
      if (disposed) {
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
        });
        return;
      }
      const tailMeshes: THREE.Mesh[] = [];
      const headMeshes: THREE.Mesh[] = [];
      gltf.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mesh = o;
        const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
        const name = `${source?.name ?? ""} ${mesh.name}`;
        if (/TailLamp|Glass_Red/i.test(name)) {
          mesh.material = tailMat;
          tailMeshes.push(mesh);
        } else if (/Light/i.test(source?.name ?? "") && !/Tail/i.test(name)) {
          mesh.material = headMat;
          headMeshes.push(mesh);
        } else if (/TintedGlass|Glass_001|RoughGlass/i.test(source?.name ?? "")) {
          mesh.material = glassMat;
        } else if (source?.name === "material" || /body_material/i.test(mesh.name)) {
          // The painted shell: keep any paint texture, but give it clearcoat.
          paint.map = source.map ?? null;
          mesh.material = paint;
        } else {
          source.envMapIntensity = 0.9;
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });

      // Swap the placeholder for the real shell and re-parent the wheels.
      bodyRoot.remove(placeholder);
      disposePlaceholder();
      const body = gltf.scene.getObjectByName("body");
      if (body) bodyRoot.add(body);
      else bodyRoot.add(gltf.scene);
      collectDentables(body ?? gltf.scene);
      applyPanelDetail();

      (["FL", "FR", "RL", "RR"] as const).forEach((id, i) => {
        const wheel = gltf.scene.getObjectByName(`wheel_${id}`);
        const brake = gltf.scene.getObjectByName(`brake_${id}`);
        if (!wheel) return;
        const p = wheel.position.clone();
        wheelPivots[i].position.copy(p);
        baseY[i] = p.y;
        wheel.position.set(0, 0, 0);
        if (brake) {
          brake.position.sub(p);
          wheelPivots[i].add(brake);
        }
        wheelSpins[i].clear();
        wheelSpins[i].add(wheel);
      });

      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!(m instanceof THREE.Mesh)) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((x) => modelMaterials.push(x));
      });
      void tailMeshes;
      void headMeshes;
      // A setup picked while the GLB was still loading must land on the real model.
      if (currentSetup) applySetup(currentSetup);
      opts.onReady?.();
    },
    undefined,
    (err) => {
      console.error("Could not load the car model", err);
      opts.onReady?.();
    },
  );

  function disposePlaceholder() {
    placeholder.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  // ---- dents ----
  // The painted shell keeps a copy of its vertices and normals so dents can be pushed in and
  // repaired without drift.
  const DENT_RADIUS = 0.55; // metres, world scale
  const DENT_MAX = 0.09; // deepest dent, metres, world scale
  type Dentable = { mesh: THREE.Mesh; geometry: THREE.BufferGeometry; base: Float32Array; normals: Float32Array; depth: Float32Array };
  const dentables: Dentable[] = [];
  const shellCenter = new THREE.Vector3();
  const shellHalf = new THREE.Vector3(2.2, 0.5, 0.9);

  function collectDentables(root: THREE.Object3D) {
    root.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(root);
    box.getCenter(shellCenter);
    box.getSize(shellHalf).multiplyScalar(0.5);
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.material !== paint) return;
      const geometry = o.geometry.clone();
      o.geometry = geometry;
      const pos = geometry.attributes.position as THREE.BufferAttribute;
      const nrm = geometry.attributes.normal as THREE.BufferAttribute | undefined;
      if (!nrm) return;
      dentables.push({
        mesh: o,
        geometry,
        base: Float32Array.from(pos.array as Float32Array),
        normals: Float32Array.from(nrm.array as Float32Array),
        depth: new Float32Array(pos.count),
      });
    });
  }

  // Normalised coordinates for the panel detail come from the shell's bounds.
  const panelMin = new THREE.Vector3();
  const panelSize = new THREE.Vector3(1, 1, 1);
  function applyPanelDetail() {
    if (dentables.length === 0) return;
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (const d of dentables) {
      for (let i = 0; i < d.base.length; i += 3) {
        min.set(Math.min(min.x, d.base[i]), Math.min(min.y, d.base[i + 1]), Math.min(min.z, d.base[i + 2]));
        max.set(Math.max(max.x, d.base[i]), Math.max(max.y, d.base[i + 1]), Math.max(max.z, d.base[i + 2]));
      }
    }
    panelMin.copy(min);
    panelSize.set(Math.max(1e-3, max.x - min.x), Math.max(1e-3, max.y - min.y), Math.max(1e-3, max.z - min.z));
  }
  paint.onBeforeCompile = (shader) => {
    shader.uniforms.uPanelMin = { value: panelMin };
    shader.uniforms.uPanelSize = { value: panelSize };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vObjPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvObjPos = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vObjPos;\nuniform vec3 uPanelMin;\nuniform vec3 uPanelSize;\n${PANEL_GLSL}`)
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n diffuseColor.rgb *= panelShade((vObjPos - uPanelMin) / uPanelSize);",
      );
  };
  paint.customProgramCacheKey = () => "panel-detail-v1";

  const dent = (where: THREE.Vector2, amount: number) => {
    if (dentables.length === 0 || amount <= 0) return;
    group.updateWorldMatrix(true, true);
    const local = new THREE.Vector3(
      shellCenter.x + THREE.MathUtils.clamp(where.x, -1, 1) * shellHalf.x * 0.8,
      shellCenter.y,
      shellCenter.z + THREE.MathUtils.clamp(where.y, -1, 1) * shellHalf.z * 0.8,
    );
    const worldPoint = group.localToWorld(local);
    for (const d of dentables) {
      const m = d.mesh;
      m.updateWorldMatrix(true, false);
      const c = m.worldToLocal(worldPoint.clone());
      const scale = m.matrixWorld.getMaxScaleOnAxis();
      const radius = DENT_RADIUS / scale;
      const maxDepth = DENT_MAX / scale;
      const pos = d.geometry.attributes.position as THREE.BufferAttribute;
      const nrm = d.geometry.attributes.normal as THREE.BufferAttribute;
      let touched = false;
      for (let i = 0; i < pos.count; i++) {
        const px = d.base[i * 3];
        const py = d.base[i * 3 + 1];
        const pz = d.base[i * 3 + 2];
        const dx = c.x - px;
        const dy = c.y - py;
        const dz = c.z - pz;
        const dist = Math.hypot(dx, dy, dz);
        if (dist >= radius) continue;
        const falloff = (1 - dist / radius) ** 2;
        d.depth[i] = Math.min(maxDepth, d.depth[i] + (amount / scale) * falloff);
        const nx = d.normals[i * 3];
        const ny = d.normals[i * 3 + 1];
        const nz = d.normals[i * 3 + 2];
        // Push the vertex in along its normal.
        pos.setXYZ(i, px - nx * d.depth[i], py - ny * d.depth[i], pz - nz * d.depth[i]);
        // Tilt the normal toward the dent centre so the bowl catches light.
        const k = dist > 1e-6 ? (0.6 * falloff) / dist : 0;
        const tx = nx + dx * k;
        const ty = ny + dy * k;
        const tz = nz + dz * k;
        const len = Math.hypot(tx, ty, tz) || 1;
        nrm.setXYZ(i, tx / len, ty / len, tz / len);
        touched = true;
      }
      if (touched) {
        pos.needsUpdate = true;
        nrm.needsUpdate = true;
        d.geometry.computeBoundingSphere();
      }
    }
  };

  const repair = () => {
    for (const d of dentables) {
      d.depth.fill(0);
      (d.geometry.attributes.position as THREE.BufferAttribute).array.set(d.base);
      (d.geometry.attributes.normal as THREE.BufferAttribute).array.set(d.normals);
      d.geometry.attributes.position.needsUpdate = true;
      d.geometry.attributes.normal.needsUpdate = true;
      d.geometry.computeBoundingSphere();
    }
  };

  // ---- state ----
  const travel = [0, 0, 0, 0];
  const damageTint = new THREE.Color(0x2a2320);
  let damageSmoothed = 0;
  const basePaint = new THREE.Color(0xa8121f);

  const update = (state: VehicleState, dt: number, opts: CarViewOptions) => {
    // Body attitude from the suspension, plus a lasting lean from damage.
    damageSmoothed += (opts.damage - damageSmoothed) * Math.min(1, dt * 4);
    const roll = THREE.MathUtils.clamp(state.rollAcc * 0.0098, -0.085, 0.085);
    const pitch = THREE.MathUtils.clamp(state.pitchAcc * 0.0046, -0.06, 0.06) + damageSmoothed * 0.03;
    bodyRoot.rotation.x += (roll - bodyRoot.rotation.x) * Math.min(1, dt * 9);
    bodyRoot.rotation.z += (pitch - bodyRoot.rotation.z) * Math.min(1, dt * 9);

    // Per-wheel suspension travel from the vertical loads.
    let heave = 0;
    for (let i = 0; i < 4; i++) {
      const staticLoad = i < 2 ? STATIC_FRONT : STATIC_REAR;
      const target = THREE.MathUtils.clamp((staticLoad - state.fz[i]) * 0.000045, -0.05, 0.05);
      travel[i] += (target - travel[i]) * Math.min(1, dt * 12);
      wheelPivots[i].position.y = baseY[i] + travel[i];
      heave += travel[i];
    }
    bodyRoot.position.y = -heave * 0.35;

    // Wheels: steering and rolling.
    for (let i = 0; i < 4; i++) {
      if (i < 2) {
        const t = Math.tan(state.steer);
        const y = i === 0 ? CAR.trackWidth / 2 : -CAR.trackWidth / 2;
        wheelPivots[i].rotation.y = Math.abs(t) < 1e-6 ? 0 : Math.atan((CAR.wheelbase * t) / (CAR.wheelbase - y * t));
      } else {
        wheelPivots[i].rotation.y = 0;
      }
      wheelSpins[i].rotation.z -= state.omega[i] * dt;
    }

    // Lamps.
    const braking = opts.brake > 0.05;
    tailMat.emissiveIntensity = braking ? 2.1 : 0.4;
    reverseMat.emissiveIntensity = opts.reversing ? 1.6 : 0;
    headMat.emissiveIntensity = opts.headlights ? 2.4 : 0.75;
    const blink = Math.sin(performance.now() * 0.007) > 0;
    amberLeftMat.emissiveIntensity = 0;
    amberRightMat.emissiveIntensity = 0;
    const leftOn = blink && (opts.hazards || opts.indicator === -1);
    const rightOn = blink && (opts.hazards || opts.indicator === 1);
    if (leftOn) amberLeftMat.emissiveIntensity = 2.8;
    if (rightOn) amberRightMat.emissiveIntensity = 2.8;
    frontLeft.visible = leftOn;
    frontRight.visible = rightOn;
    beams.forEach((b) => (b.intensity = opts.headlights ? (opts.lowQuality ? 60 : 110) : 0));
    wheelGroup.rotation.x = -state.steer * 5.2;
    cockpit.visible = opts.cameraMode === "cockpit";

    // Damage: the shell dulls and darkens.
    const d = damageSmoothed;
    paint.color.copy(basePaint).lerp(damageTint, Math.min(0.85, d * 0.9));
    paint.roughness = 0.26 + d * 0.6;
    paint.clearcoat = 1 - d * 0.75;
  };

  const beamColor = new THREE.Color(0xfff0cc);
  let currentSetup: CarSetup | null = null;
  const applySetup = (setup: CarSetup) => {
    currentSetup = setup;
    basePaint.set(setup.paint);
    paint.color.copy(basePaint);
    if (setup.finish === "matte") {
      paint.metalness = 0.15;
      paint.roughness = 0.62;
      paint.clearcoat = 0.12;
      paint.clearcoatRoughness = 0.6;
    } else if (setup.finish === "gloss") {
      paint.metalness = 0.42;
      paint.roughness = 0.2;
      paint.clearcoat = 1;
      paint.clearcoatRoughness = 0.04;
    } else {
      paint.metalness = 0.78;
      paint.roughness = 0.3;
      paint.clearcoat = 1;
      paint.clearcoatRoughness = 0.1;
    }
    paint.needsUpdate = true;
    rimMat.color.set(setup.rims);
    glassMat.opacity = 0.18 + setup.tint * 0.55;
    glassMat.color.setRGB(0.06 + setup.tint * 0.05, 0.08 + setup.tint * 0.06, 0.1 + setup.tint * 0.07);
    headMat.emissive.set(setup.lights);
    headMat.color.set(setup.lights);
    beamColor.set(setup.lights);
    beams.forEach((b) => b.color.copy(beamColor));
  };

  return {
    group,
    paint,
    applySetup,
    update,
    setHeadlightBeam(on: boolean) {
      beams.forEach((b) => (b.visible = on));
    },
    dent,
    repair,
    dispose() {
      disposed = true;
      dentables.forEach((d) => d.geometry.dispose());
      dentables.length = 0;
      disposePlaceholder();
      tyreGeo.dispose();
      rimGeo.dispose();
      tyreMat.dispose();
      rimMat.dispose();
      paint.dispose();
      glassMat.dispose();
      darkMat.dispose();
      tailMat.dispose();
      reverseMat.dispose();
      headMat.dispose();
      amberLeftMat.dispose();
      amberRightMat.dispose();
      dashMat.dispose();
      trimMat.dispose();
      modelMaterials = Array.from(new Set(modelMaterials));
      modelMaterials.forEach((m) => m.dispose());
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    },
  };
}
