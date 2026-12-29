// Game settings store (React-friendly) and the per-frame telemetry object the HUD reads.
import { useSyncExternalStore } from "react";
import { type CameraMode } from "@/game/camera";
import { type TimeOfDay } from "@/game/environment/sky";
import { type Quality } from "@/game/environment/types";

export type Units = "kmh" | "mph";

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
};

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
  };
}
