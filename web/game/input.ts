// Keyboard, gamepad and touch input. Produces smoothed driving controls and one-shot
// actions for everything else.
import { steerRamp } from "@/game/vehicle";

export type InputAction =
  | "pause"
  | "reset"
  | "camera"
  | "assists"
  | "gearbox"
  | "mute"
  | "unit"
  | "hud"
  | "guide"
  | "indicatorLeft"
  | "indicatorRight"
  | "headlights"
  | "limiter"
  | "garage"
  | "missions";

export interface TouchState {
  steer: number; // -1..1
  throttle: number;
  brake: number;
  handbrake: boolean;
}

export interface DriveInput {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  shift: -1 | 0 | 1;
  horn: boolean;
}

const KEY_ACTIONS: Record<string, InputAction> = {
  KeyP: "pause",
  Escape: "pause",
  KeyR: "reset",
  KeyC: "camera",
  KeyT: "assists",
  KeyG: "gearbox",
  KeyM: "mute",
  KeyU: "unit",
  Backquote: "hud",
  KeyF: "guide",
  KeyZ: "indicatorLeft",
  KeyX: "indicatorRight",
  KeyL: "headlights",
  KeyK: "limiter",
  KeyV: "garage",
  KeyN: "missions",
};

const BLOCK = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "PageUp",
  "PageDown",
  "Tab",
  "Backquote",
]);

export class InputManager {
  touch: TouchState = { steer: 0, throttle: 0, brake: 0, handbrake: false };
  private keys = new Set<string>();
  private steer = 0;
  private pendingShift: -1 | 0 | 1 = 0;
  private prevPad: Record<number, boolean> = {};
  private padThrottle = 0;
  private padBrake = 0;
  private padSteer = 0;
  private padHandbrake = false;
  private padHorn = false;
  private onAction: (a: InputAction) => void;
  private onFirstInput: () => void;
  private onShift: (dir: -1 | 1) => void;

  constructor(opts: {
    onAction: (a: InputAction) => void;
    onFirstInput: () => void;
    onShift: (dir: -1 | 1) => void;
  }) {
    this.onAction = opts.onAction;
    this.onFirstInput = opts.onFirstInput;
    this.onShift = opts.onShift;
  }

  private down = (e: KeyboardEvent) => {
    if (BLOCK.has(e.code)) e.preventDefault();
    this.onFirstInput();
    if (e.repeat) return;
    this.keys.add(e.code);
    const action = KEY_ACTIONS[e.code];
    if (action) {
      this.onAction(action);
      return;
    }
    if (e.code === "KeyE" || e.code === "ShiftRight") this.pendingShift = 1;
    if (e.code === "KeyQ" || e.code === "ShiftLeft") this.pendingShift = -1;
  };

  private up = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private blur = () => {
    this.keys.clear();
    this.padThrottle = this.padBrake = this.padSteer = 0;
    this.padHandbrake = this.padHorn = false;
  };

  attach() {
    window.addEventListener("keydown", this.down);
    window.addEventListener("keyup", this.up);
    window.addEventListener("blur", this.blur);
  }

  detach() {
    window.removeEventListener("keydown", this.down);
    window.removeEventListener("keyup", this.up);
    window.removeEventListener("blur", this.blur);
  }

  private pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected) {
        pad = p;
        break;
      }
    }
    if (!pad) {
      this.padThrottle = this.padBrake = this.padSteer = 0;
      this.padHandbrake = this.padHorn = false;
      return;
    }
    const deadzone = (v: number) => (Math.abs(v) < 0.09 ? 0 : v);
    const stick = deadzone(pad.axes[0] ?? 0);
    // Squared response: fine near the centre, full lock at the edge.
    this.padSteer = -Math.sign(stick) * stick * stick;
    this.padThrottle = pad.buttons[7]?.value ?? 0;
    this.padBrake = pad.buttons[6]?.value ?? 0;
    this.padHandbrake = !!pad.buttons[0]?.pressed;
    this.padHorn = !!pad.buttons[10]?.pressed;
    const edge = (i: number, f: () => void) => {
      const now = !!pad.buttons[i]?.pressed;
      if (now && !this.prevPad[i]) f();
      this.prevPad[i] = now;
    };
    edge(9, () => this.onAction("pause"));
    edge(3, () => this.onAction("reset"));
    edge(1, () => this.onAction("camera"));
    edge(2, () => this.onAction("assists"));
    edge(5, () => this.onShift(1));
    edge(4, () => this.onShift(-1));
  }

  /** Poll the pad and ramp the steering. Call once per frame. */
  update(dt: number, speed: number) {
    this.pollPad();
    const kSteer = (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0) - (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0);
    const touchSteer = this.touch.steer !== 0 ? this.touch.steer : 0;
    const target = Math.abs(this.padSteer) > 0 ? this.padSteer : Math.abs(touchSteer) > 0 ? touchSteer : kSteer;
    this.steer = steerRamp(this.steer, Math.max(-1, Math.min(1, target)), speed, dt);
  }

  read(): DriveInput {
    const kThrottle = this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0;
    const kBrake = this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0;
    const shift = this.pendingShift;
    this.pendingShift = 0;
    return {
      throttle: Math.max(kThrottle, this.padThrottle, this.touch.throttle),
      brake: Math.max(kBrake, this.padBrake, this.touch.brake),
      steer: Math.max(-1, Math.min(1, this.steer)),
      handbrake: this.keys.has("Space") || this.padHandbrake || this.touch.handbrake,
      shift,
      horn: this.keys.has("KeyH") || this.padHorn,
    };
  }

  get hornHeld() {
    return this.keys.has("KeyH") || this.padHorn;
  }

  pressShift(dir: -1 | 1) {
    this.pendingShift = dir;
  }

  anyKeyDown() {
    return this.keys.size > 0;
  }
}
