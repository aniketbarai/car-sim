// Tyre smoke: a small pooled sprite system that puffs from the driven wheels when they
// slide. One instanced mesh, no allocations per frame.
import * as THREE from "three";
import { CAR, type VehicleState } from "@/game/vehicle";

const MAX = 96;

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  tint: number;
}

function puffTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    grad.addColorStop(0, "rgba(255,255,255,0.85)");
    grad.addColorStop(0.45, "rgba(240,240,242,0.42)");
    grad.addColorStop(1, "rgba(235,235,238,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

export interface TyreSmoke {
  mesh: THREE.InstancedMesh;
  update: (state: VehicleState, dt: number, camX: number, camY: number, camZ: number) => void;
  reset: () => void;
  dispose: () => void;
}

export function createTyreSmoke(): TyreSmoke {
  const texture = puffTexture();
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    opacity: 0.75,
  });
  const geometry = new THREE.PlaneGeometry(1, 1);
  const mesh = new THREE.InstancedMesh(geometry, material, MAX);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = "tyre-smoke";
  // Billboarded by hand each frame, so keep it out of the shadow pass.
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  const puffs: Puff[] = Array.from({ length: MAX }, () => ({
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    max: 1,
    size: 1,
    tint: 0,
  }));
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let cursor = 0;
  let emit = 0;

  const spawn = (state: VehicleState, side: number) => {
    const p = puffs[cursor % MAX];
    cursor++;
    const cos = Math.cos(state.heading);
    const sin = Math.sin(state.heading);
    // Rear axle, just outside the tyre.
    const lx = -CAR.cgToRear - 0.2;
    const ly = side * (CAR.trackWidth / 2 + 0.12);
    p.x = state.x + cos * lx - sin * ly;
    p.y = state.y + sin * lx + cos * ly;
    p.z = 0.22;
    const back = 1.5 + Math.random() * 2.5;
    p.vx = -cos * back + (Math.random() - 0.5) * 1.6;
    p.vy = -sin * back + (Math.random() - 0.5) * 1.6;
    p.vz = 0.6 + Math.random() * 0.9;
    p.max = 0.9 + Math.random() * 0.7;
    p.life = p.max;
    p.size = 1.1 + Math.random() * 0.8;
    p.tint = Math.random();
  };

  const update = (state: VehicleState, dt: number, camX: number, camY: number, camZ: number) => {
    const speed = Math.hypot(state.vx, state.vy);
    const rearSlip = Math.max(Math.abs(state.slipAngle[2]), Math.abs(state.slipAngle[3]));
    const spin = Math.max(Math.abs(state.slipRatio[2]), Math.abs(state.slipRatio[3]));
    const sliding = speed > 4 && (rearSlip > 0.13 || spin > 0.35);
    if (sliding) {
      emit += dt * (14 + Math.min(30, rearSlip * 60 + spin * 12));
      while (emit >= 1) {
        emit -= 1;
        spawn(state, 1);
        spawn(state, -1);
      }
    } else {
      emit = 0;
    }

    let live = 0;
    for (const p of puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.y = -999;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vz += 0.35 * dt;
      p.vx *= 1 - 1.6 * dt;
      p.vy *= 1 - 1.6 * dt;
      const t = 1 - p.life / p.max; // 0 = fresh, 1 = gone
      const scale = p.size * (0.5 + t * 2.4);
      dummy.position.set(p.x, p.z, -p.y);
      dummy.lookAt(camX, camY, camZ);
      dummy.scale.setScalar(scale * (1 - t * 0.15));
      dummy.updateMatrix();
      mesh.setMatrixAt(live, dummy.matrix);
      const shade = 0.72 + p.tint * 0.22;
      color.setRGB(shade, shade, shade * 1.01);
      mesh.setColorAt(live, color);
      live++;
      if (live >= MAX) break;
    }
    mesh.count = live;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };

  const reset = () => {
    for (const p of puffs) {
      p.life = 0;
      p.y = -999;
    }
    mesh.count = 0;
  };

  return {
    mesh,
    update,
    reset,
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose();
      mesh.dispose();
    },
  };
}
