// Four camera modes with damping, collision awareness, speed-sensitive framing and shake.
import * as THREE from "three";
import { type VehicleState } from "@/game/vehicle";

export type CameraMode = "chase" | "cockpit" | "hood" | "cinematic";

export const CAMERA_MODES: CameraMode[] = ["chase", "cockpit", "hood", "cinematic"];

export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: "Chase",
  cockpit: "Cockpit",
  hood: "Hood",
  cinematic: "Cinematic",
};

export interface CameraUpdate {
  blocked: (x: number, y: number, margin: number) => boolean;
  shake: number;
  paused: boolean;
}

export class CameraDirector {
  mode: CameraMode = "chase";
  private camera: THREE.PerspectiveCamera;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private desiredLook = new THREE.Vector3();
  private forward = new THREE.Vector3();
  private right = new THREE.Vector3();
  private shotOffset = new THREE.Vector3();
  private upAxis = new THREE.Vector3(0, 1, 0);
  private initialised = false;
  private fov = 62;
  private shot = 0;
  private shotTime = 0;
  private orbit = 0;
  private roll = 0;
  private blend = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.shot = 0;
    this.shotTime = 0;
    // A longer blend makes the cut feel like a camera move rather than a jump.
    this.blend = 0;
  }

  cycle(direction = 1): CameraMode {
    const i = CAMERA_MODES.indexOf(this.mode);
    const next = CAMERA_MODES[(i + direction + CAMERA_MODES.length) % CAMERA_MODES.length];
    this.setMode(next);
    return next;
  }

  // Re-seat the camera instantly (after a reset or respawn).
  snap() {
    this.initialised = false;
  }

  private place(x: number, y: number, z: number, lx: number, ly: number, lz: number) {
    this.desired.set(x, y, z);
    this.desiredLook.set(lx, ly, lz);
  }

  update(dt: number, s: VehicleState, opts: CameraUpdate) {
    const speed = Math.hypot(s.vx, s.vy);
    // Game forward (x east, y north) in three.js space.
    this.forward.set(Math.cos(s.heading), 0, -Math.sin(s.heading));
    const px = s.x;
    const py = 0;
    const pz = -s.y;
    const right = this.right.set(-this.forward.z, 0, this.forward.x);

    this.blend = Math.min(1, this.blend + dt / 0.55);

    if (this.mode === "chase") {
      const dist = 7.6 + Math.min(3.4, speed * 0.075);
      const height = 3.15 + Math.min(1.1, speed * 0.012);
      // Sweep the camera in until it is clear of buildings and scenery.
      let reach = dist;
      while (reach > 2.6 && opts.blocked(px - this.forward.x * reach, -pz + this.forward.z * reach, 0.7)) reach -= 0.45;
      // Lead the corner: the look point swings to the inside of the turn.
      const lead = THREE.MathUtils.clamp(s.yawRate * 5, -5.5, 5.5) * Math.min(1, speed / 14);
      this.place(
        px - this.forward.x * reach,
        height + (reach < dist ? -(dist - reach) * 0.22 : 0),
        pz - this.forward.z * reach,
        px + this.forward.x * 5.5 - right.x * lead,
        1.15,
        pz + this.forward.z * 5.5 - right.z * lead,
      );
      this.roll = THREE.MathUtils.clamp(-s.yawRate * 0.012 * Math.min(1, speed / 20), -0.035, 0.035);
      this.fov = 60 + Math.min(16, speed * 0.32);
    } else if (this.mode === "cockpit") {
      // Driver's eye: left seat, just behind the wheel, under the roof line.
      const eyeX = px + this.forward.x * -0.15 - right.x * 0.3;
      const eyeZ = pz + this.forward.z * -0.15 - right.z * 0.3;
      this.place(eyeX, 1.02, eyeZ, eyeX + this.forward.x * 26, 0.99, eyeZ + this.forward.z * 26);
      this.roll = THREE.MathUtils.clamp(-(s.ay * 0.006 + s.yawRate * 0.02), -0.09, 0.09);
      this.fov = 70;
    } else if (this.mode === "hood") {
      // Just above the bonnet so the front wings frame the road.
      this.place(px + this.forward.x * 1.35, 0.93, pz + this.forward.z * 1.35, px + this.forward.x * 30, 0.62, pz + this.forward.z * 30);
      this.roll = THREE.MathUtils.clamp(-s.yawRate * 0.02, -0.05, 0.05);
      this.fov = 70 + Math.min(10, speed * 0.2);
    } else {
      // Cinematic: a sequence of locked-off tracking shots.
      this.shotTime += dt;
      if (this.shotTime > 7.5) {
        this.shotTime = 0;
        this.shot = (this.shot + 1) % 4;
      }
      this.orbit += dt * 0.22;
      const speedFactor = Math.min(1, speed / 18);
      if (this.shot === 0) {
        // Low front three-quarter, tracking.
        const side = this.shotOffset.copy(this.forward).applyAxisAngle(this.upAxis, 0.9);
        this.place(px + side.x * 6.5, 1.15, pz + side.z * 6.5, px, 1.0, pz);
        this.fov = 46;
      } else if (this.shot === 1) {
        // High orbit.
        const r = 12;
        this.place(px + Math.cos(this.orbit) * r, 7.5, pz + Math.sin(this.orbit) * r, px, 1.1, pz);
        this.fov = 52;
      } else if (this.shot === 2) {
        // Side tracking at wheel height.
        this.place(px + right.x * 8.5, 0.85, pz + right.z * 8.5, px, 0.9, pz);
        this.fov = 40;
      } else {
        // Ahead of the car, looking back down the road.
        this.place(px + this.forward.x * 14, 2.4, pz + this.forward.z * 14, px, 1.0, pz);
        this.fov = 55 + speedFactor * 6;
      }
      this.roll = 0;
    }

    // Damping. Cockpit and hood are rigidly attached, the rest float.
    const rate = this.mode === "cockpit" || this.mode === "hood" ? 34 : 6.5 + this.blend * 6;
    if (!this.initialised) {
      this.pos.copy(this.desired);
      this.look.copy(this.desiredLook);
      this.initialised = true;
    } else {
      const k = 1 - Math.exp(-dt * rate);
      this.pos.lerp(this.desired, k);
      this.look.lerp(this.desiredLook, k);
    }
    // Never let the camera dip through the ground.
    if (this.pos.y < 0.55) this.pos.y = 0.55;

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    this.camera.rotateZ(this.roll);

    // Speed and impact shake.
    if (opts.shake > 0.0005) {
      const amp = opts.shake * (this.mode === "cockpit" ? 1.4 : 1);
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp;
      this.camera.position.z += (Math.random() - 0.5) * amp;
    }
    const targetFov = this.fov;
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 4));
    this.camera.updateProjectionMatrix();
  }
}
