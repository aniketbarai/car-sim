// The next checkpoint: an amber arch over the carriageway plus a light column that can be
// spotted from a long way down the road. One arch exists at a time.
import * as THREE from "three";
import { type Gate } from "@/game/missions";

const ARCH_RADIUS = 6.5;

export interface GateMarker {
  group: THREE.Group;
  update: (gate: Gate | null, time: number) => void;
  dispose: () => void;
}

export function createGateMarker(): GateMarker {
  const group = new THREE.Group();
  group.name = "gate-marker";
  group.visible = false;

  const archMat = new THREE.MeshStandardMaterial({
    color: 0xffc14d,
    emissive: 0xffa032,
    emissiveIntensity: 1.4,
    roughness: 0.35,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const archGeo = new THREE.TorusGeometry(ARCH_RADIUS, 0.3, 8, 48, Math.PI);
  const arch = new THREE.Mesh(archGeo, archMat);
  arch.position.y = 0.35;
  arch.castShadow = false;
  arch.receiveShadow = false;
  group.add(arch);

  // A faint curtain so the opening reads at speed.
  const veilMat = new THREE.MeshBasicMaterial({
    color: 0xffc14d,
    transparent: true,
    opacity: 0.07,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const veilGeo = new THREE.CircleGeometry(ARCH_RADIUS - 0.3, 40, 0, Math.PI);
  const veil = new THREE.Mesh(veilGeo, veilMat);
  veil.position.y = 0.35;
  group.add(veil);

  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffc14d,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamGeo = new THREE.CylinderGeometry(0.32, 1.5, 90, 10, 1, true);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.y = 45;
  group.add(beam);

  const baseMat = new THREE.MeshBasicMaterial({
    color: 0xffc14d,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const baseGeo = new THREE.RingGeometry(2.4, 3.6, 32);
  const base = new THREE.Mesh(baseGeo, baseMat);
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.06;
  group.add(base);

  return {
    group,
    update(gate, time) {
      if (!gate) {
        group.visible = false;
        return;
      }
      group.visible = true;
      group.position.set(gate.x, 0, -gate.y);
      // The torus axis is local +Z; the opening must face along the road.
      group.rotation.y = gate.heading + Math.PI / 2;
      const scale = Math.max(0.6, gate.radius / ARCH_RADIUS);
      group.scale.setScalar(scale);
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.4);
      archMat.emissiveIntensity = 1.1 + pulse * 1.1;
      veilMat.opacity = 0.04 + pulse * 0.06;
      beamMat.opacity = 0.06 + pulse * 0.06;
      baseMat.opacity = 0.16 + pulse * 0.18;
      archMat.color.setHex(pulse > 0.55 ? 0xffd27a : 0xffc14d);
    },
    dispose() {
      archGeo.dispose();
      archMat.dispose();
      veilGeo.dispose();
      veilMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      baseGeo.dispose();
      baseMat.dispose();
    },
  };
}
