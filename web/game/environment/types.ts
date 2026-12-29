import * as THREE from "three";
import { type TimeOfDay } from "./sky";

export type Quality = "low" | "medium" | "high";

export interface EnvironmentOptions {
  quality: Quality;
  timeOfDay: TimeOfDay;
  renderer: THREE.WebGLRenderer;
}

export interface Environment {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  /** Per-frame: sun/shadow tracking, sky follow, water animation, signal lights. */
  update: (dt: number, camera: THREE.Camera, focus: THREE.Vector3, time: number) => void;
  setQuality: (q: Quality) => void;
  setTimeOfDay: (t: TimeOfDay) => void;
  wantsHeadlights: () => boolean;
  nightLevel: () => number;
  updateTraffic: () => void;
  /** Renders a frame through the colour grade. */
  render: (camera: THREE.Camera) => void;
  /** Call when the drawing area changes size (CSS pixels). */
  resize: (w: number, h: number) => void;
  dispose: () => void;
}
