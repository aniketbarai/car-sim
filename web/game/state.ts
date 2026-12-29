// Game settings store (React-friendly) and the per-frame telemetry object the HUD reads.
import { useSyncExternalStore } from "react";
import { type CameraMode } from "@/game/camera";
import { type TimeOfDay } from "@/game/environment/sky";
import { type Quality } from "@/game/environment/types";

export type Units = "kmh" | "mph";

// ---------------------------------------------------------------- car setup
export type Finish = "gloss" | "metallic" | "matte";

export interface CarSetup {
  paint: string;
  finish: Finish;
  rims: string;
  tint: number; // 0 = clear, 1 = limo tint
  lights: string; // headlight colour
  engine: number; // 0..3 upgrade levels
  tyres: number;
  brakes: number;
}

export const PAINTS: { name: string; value: string }[] = [
  { name: "Torch Red", value: "#b0121c" },
  { name: "Night Black", value: "#14161a" },
  { name: "Arctic White", value: "#e8eaec" },
  { name: "Silver Flare", value: "#9ba2a9" },
  { name: "Racing Blue", value: "#1d4f8f" },
  { name: "Lime Shock", value: "#9fc21e" },
  { name: "Sunset Orange", value: "#d9611c" },
  { name: "Gunmetal", value: "#4a5058" },
];

export const RIMS: { name: string; value: string }[] = [
  { name: "Graphite", value: "#2b3038" },
  { name: "Silver", value: "#c3c9d1" },
  { name: "Bronze", value: "#9d7434" },
  { name: "Black", value: "#101214" },
];

export const LIGHTS: { name: string; value: string }[] = [
  { name: "Warm", value: "#fff2cf" },
  { name: "Cool", value: "#dfeaff" },
  { name: "Amber", value: "#ffd794" },
];

export const TINTS = [
  { name: "Clear", value: 0.12 },
  { name: "Smoke", value: 0.42 },
  { name: "Limo", value: 0.7 },
];

export const DEFAULT_SETUP: CarSetup = {
  paint: PAINTS[0].value,
  finish: "metallic",
  rims: RIMS[0].value,
  tint: TINTS[1].value,
  lights: LIGHTS[0].value,
  engine: 0,
  tyres: 1,
  brakes: 0,
};

export const MAX_UPGRADE = 3;

export interface Settings {
  quality: Quality;
  timeOfDay: TimeOfDay;
  units: Units;
  transmission: "auto" | "manual";
  assists: boolean;
  volume: number; // 0..1
  muted: boolean;
  camera: CameraMode;
  hud: boolean;
  guide: boolean;
  limiter: number; // km/h, 0 = off
  paused: boolean;
  started: boolean;
  indicator: -1 | 0 | 1;
  headlights: "auto" | "on" | "off";
  setup: CarSetup;
  /** Let the renderer trade resolution for frame rate. */
  autoQuality: boolean;
  /** Which extra panel is open over the start screen / pause menu. */
  panel: "none" | "garage" | "missions";
  /** Selected mission (see game/missions.ts). */
  mission: string;
  /** True once the car model and world are ready. */
  ready: boolean;
  /** Personal records per mission id (mirrored from game/missions.ts). */
  records: Record<string, number>;
  /** Mirrors the mission runtime so React panels update on transitions only. */
  missionStatus: "idle" | "running" | "done" | "failed";
  missionResult: MissionResultView | null;
}

export interface MissionResultView {
  success: boolean;
  value: number;
  unit: string;
  best: number | null;
  record: boolean;
}

const DEFAULTS: Settings = {
  quality: "high",
  timeOfDay: "day",
  units: "kmh",
  transmission: "auto",
  assists: true,
  volume: 0.7,
  muted: false,
  camera: "chase",
  hud: true,
  guide: true,
  limiter: 0,
  paused: false,
  started: false,
  indicator: 0,
  headlights: "auto",
  setup: DEFAULT_SETUP,
  autoQuality: true,
  panel: "none",
  mission: "free",
  ready: false,
  records: {},
  missionStatus: "idle",
  missionResult: null,
};

// ---------------------------------------------------------------- persistence
const SETUP_KEY = "coastline.setup.v1";

export function loadSetup(): CarSetup {
  if (typeof window === "undefined") return DEFAULT_SETUP;
  try {
    const raw = window.localStorage.getItem(SETUP_KEY);
    if (!raw) return DEFAULT_SETUP;
    const parsed = JSON.parse(raw) as Partial<CarSetup>;
    return { ...DEFAULT_SETUP, ...parsed };
  } catch {
    return DEFAULT_SETUP;
  }
}

export function saveSetup(setup: CarSetup) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  } catch {
    /* storage may be unavailable; the game still runs */
  }
}

class GameStore {
  private state: Settings = { ...DEFAULTS };
  private listeners = new Set<() => void>();

  get = (): Settings => this.state;

  set = (patch: Partial<Settings>) => {
    let changed = false;
    for (const key of Object.keys(patch) as (keyof Settings)[]) {
      if (this.state[key] !== patch[key]) changed = true;
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  };

  toggle = <K extends keyof Settings>(key: K, on: Settings[K], off: Settings[K]) => {
    this.set({ [key]: this.state[key] === on ? off : on } as Partial<Settings>);
  };

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

export const gameStore = new GameStore();
// Restore the garage setup before the first render so the car never flickers.
gameStore.set({ setup: loadSetup() });

export function useSettings(): Settings {
  return useSyncExternalStore(gameStore.subscribe, gameStore.get, gameStore.get);
}

// ---------------------------------------------------------------- telemetry
export interface TrafficDot {
  x: number;
  y: number;
  heading: number;
}

export interface Telemetry {
  speed: number; // m/s
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  abs: boolean;
  tc: boolean;
  headlights: boolean;
  engine: boolean;
  slip: boolean;
  damaged: number; // 0..1
  tripKm: number;
  x: number;
  y: number;
  heading: number;
  area: string;
  surface: string;
  gearbox: "AUTO" | "MANUAL";
  camera: CameraMode;
  cruising: number; // 0..1 traffic proximity
  coast: number; // 0..1 sea proximity
  indicator: -1 | 0 | 1;
  limiter: boolean;
  paused: boolean;
  dots: TrafficDot[];
  dotCount: number;
  // Mission strip.
  missionName: string;
  objective: string;
  missionTime: number; // seconds left, -1 = count up
  missionElapsed: number;
  gates: string; // "3 / 12"
  score: number;
  armed: boolean;
  gateX: number;
  gateY: number;
  gateActive: boolean;
}

export function createTelemetry(dotCapacity = 64): Telemetry {
  return {
    speed: 0,
    rpm: 900,
    gear: 1,
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    abs: false,
    tc: false,
    headlights: false,
    engine: true,
    slip: false,
    damaged: 0,
    tripKm: 0,
    x: 0,
    y: 0,
    heading: 0,
    area: "Coastal Highway",
    surface: "Asphalt",
    gearbox: "AUTO",
    camera: "chase",
    cruising: 0,
    coast: 0,
    indicator: 0,
    limiter: false,
    paused: false,
    dots: Array.from({ length: dotCapacity }, () => ({ x: 0, y: 0, heading: 0 })),
    dotCount: 0,
    missionName: "Free roam",
    objective: "",
    missionTime: -1,
    missionElapsed: 0,
    gates: "",
    score: 0,
    armed: false,
    gateX: 0,
    gateY: 0,
    gateActive: false,
  };
}
