// Tyre marks: a ring buffer of quads written straight into a preallocated buffer.
import * as THREE from "three";
import { CAR, type VehicleState } from "@/game/vehicle";

export interface SkidMarks {
  mesh: THREE.Mesh;
  update: (state: VehicleState) => void;
  reset: () => void;
  dispose: () => void;
}

const CORNERS = [
  [CAR.cgToFront, CAR.trackWidth / 2],
  [CAR.cgToFront, -CAR.trackWidth / 2],
  [-CAR.cgToRear, CAR.trackWidth / 2],
  [-CAR.cgToRear, -CAR.trackWidth / 2],
] as const;

export function createSkidMarks(max = 4200): SkidMarks {
  const positions = new Float32Array(max * 6 * 3);
  const geometry = new THREE.BufferGeometry();
  const attribute = new THREE.BufferAttribute(positions, 3);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", attribute);
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    color: 0x0a0a0a,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = 0.012;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  let count = 0;
  let drawn = 0;
  const last: ({ x: number; y: number } | null)[] = [null, null, null, null];

  const write = (i: number, x: number, y: number) => {
    positions[i] = x;
    positions[i + 1] = 0;
    positions[i + 2] = -y;
  };

  return {
    mesh,
    update(state) {
      const cos = Math.cos(state.heading);
      const sin = Math.sin(state.heading);
      for (let w = 0; w < 4; w++) {
        const [px, py] = CORNERS[w];
        const wx = state.x + cos * px - sin * py;
        const wy = state.y + sin * px + cos * py;
        // Only sliding tyres leave marks.
        if (!state.skid[w]) {
          last[w] = null;
          continue;
        }
        const prev = last[w];
        if (!prev) {
          last[w] = { x: wx, y: wy };
          continue;
        }
        const dx = wx - prev.x;
        const dy = wy - prev.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.18) continue;
        if (len > 4) {
          last[w] = { x: wx, y: wy };
          continue;
        }
        const nx = (-dy / len) * 0.13;
        const ny = (dx / len) * 0.13;
        const base = count * 18;
        // Two triangles: a, b, c / b, d, c.
        write(base, prev.x + nx, prev.y + ny);
        write(base + 3, prev.x - nx, prev.y - ny);
        write(base + 6, wx + nx, wy + ny);
        write(base + 9, prev.x - nx, prev.y - ny);
        write(base + 12, wx - nx, wy - ny);
        write(base + 15, wx + nx, wy + ny);
        count = (count + 1) % max;
        drawn = Math.min(drawn + 6, max * 6);
        geometry.setDrawRange(0, drawn);
        attribute.needsUpdate = true;
        last[w] = { x: wx, y: wy };
      }
    },
    reset() {
      geometry.setDrawRange(0, 0);
      count = 0;
      drawn = 0;
      last[0] = last[1] = last[2] = last[3] = null;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
