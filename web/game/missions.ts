// Missions: free roam, time trial, checkpoint run, speed trap, drift and parking.
//
// Pure simulation + scoring. The renderer/HUD reads `runtime` every frame, so nothing here
// touches React. Personal records live in localStorage.
import { PARKING, RING, SPAWN, pathAt, type Point } from "@/game/world";
import { type VehicleState } from "@/game/vehicle";

export type MissionId = "free" | "timetrial" | "checkpoints" | "speed" | "drift" | "parking";

export interface MissionDef {
  id: MissionId;
  name: string;
  tag: string;
  blurb: string;
  time: number; // time limit in seconds, 0 = untimed
  target: number; // score / speed target, 0 = none
  unit: string; // unit of the record ("lap", "s", "km/h", "pts")
  record: "time" | "score" | "speed"; // lower or higher is better
}

export const MISSIONS: MissionDef[] = [
  {
    id: "free",
    name: "Free roam",
    tag: "Explore",
    blurb: "The whole coast, no clock. Highway, city grid, causeway, tunnel and beach.",
    time: 0,
    target: 0,
    unit: "km",
    record: "score",
  },
  {
    id: "timetrial",
    name: "Time trial",
    tag: "Circuit",
    blurb: "Twelve gates around the coastal loop. Best lap wins.",
    time: 0,
    target: 12,
    unit: "lap",
    record: "time",
  },
  {
    id: "checkpoints",
    name: "Checkpoint run",
    tag: "Circuit",
    blurb: "Sixteen gates against a 95 second clock. Don't miss one.",
    time: 95,
    target: 16,
    unit: "s",
    record: "time",
  },
  {
    id: "speed",
    name: "Speed trap",
    tag: "Highway",
    blurb: "From the coastal highway start line, hit 240 km/h before the tunnel.",
    time: 60,
    target: 240,
    unit: "km/h",
    record: "speed",
  },
  {
    id: "drift",
    name: "Drift session",
    tag: "Style",
    blurb: "90 seconds, 3500 style points. Handbrake, throttle, angle.",
    time: 90,
    target: 3500,
    unit: "pts",
    record: "score",
  },
  {
    id: "parking",
    name: "Parking test",
    tag: "Precision",
    blurb: "Reverse into the marked bay by the marina car park and hold it.",
    time: 120,
    target: 0,
    unit: "s",
    record: "time",
  },
];

export const missionById = (id: string): MissionDef => MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];

// ---------------------------------------------------------------- geometry
export interface Gate extends Point {
  heading: number;
  radius: number;
  label: number;
}

const GATE_RADIUS = 15;

function ringStart(): number {
  // Arc length of the ring nearest the player spawn.
  let best = 0;
  let bestD = Infinity;
  const p = { x: 0, y: 0, heading: 0 };
  for (let s = 0; s < RING.length; s += 4) {
    pathAt(RING, s, p);
    const d = Math.hypot(p.x - SPAWN.x, p.y - SPAWN.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

export const RING_START = ringStart();

/** `count` gates spread evenly around the loop, starting just after the spawn. */
function ringGates(count: number, from = RING_START, span = RING.length): Gate[] {
  const p = { x: 0, y: 0, heading: 0 };
  const gates: Gate[] = [];
  for (let i = 1; i <= count; i++) {
    const s = (from + (span * i) / count) % RING.length;
    pathAt(RING, s, p);
    // Sit the gate in the middle of the carriageway.
    gates.push({ x: p.x, y: p.y, heading: p.heading, radius: GATE_RADIUS, label: i });
  }
  return gates;
}

const PARK_BAY: Gate = {
  x: (PARKING.x0 + PARKING.x1) / 2 - 12,
  y: (PARKING.y0 + PARKING.y1) / 2,
  heading: 0,
  radius: 6,
  label: 1,
};

export function missionGates(id: MissionId): Gate[] {
  switch (id) {
    case "timetrial":
      return ringGates(12);
    case "checkpoints":
      return ringGates(16, RING_START, RING.length * 0.6);
    case "speed": {
      // A straight run down the coastal highway, through the tunnel mouth.
      const p = { x: 0, y: 0, heading: 0 };
      pathAt(RING, (RING_START + 1500) % RING.length, p);
      return [{ x: p.x, y: p.y, heading: p.heading, radius: 20, label: 1 }];
    }
    case "drift":
      return [];
    case "parking":
      return [PARK_BAY];
    default:
      return [];
  }
}

export function missionStart(id: MissionId): { x: number; y: number; heading: number } {
  if (id === "parking") {
    // On the car park approach road, offset a lane south of the bay so it has to be lined up.
    return { x: PARKING.x0 + 2, y: PARK_BAY.y - 7, heading: 0 };
  }
  return { x: SPAWN.x, y: SPAWN.y, heading: SPAWN.heading };
}

// ---------------------------------------------------------------- records
export type Records = Partial<Record<MissionId, number>>;
const RECORD_KEY = "coastline.records.v1";

function loadRecords(): Records {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(RECORD_KEY);
    return raw ? (JSON.parse(raw) as Records) : {};
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------- runtime
export type MissionStatus = "idle" | "running" | "done" | "failed";

export interface MissionResult {
  success: boolean;
  value: number;
  unit: string;
  best: number | null;
  record: boolean;
}

export interface MissionRuntime {
  id: MissionId;
  status: MissionStatus;
  gates: Gate[];
  next: number;
  gatesPassed: number;
  timeLimit: number;
  elapsed: number;
  score: number;
  target: number;
  parked: number;
  message: string;
  result: MissionResult | null;
}

export interface MissionSystem {
  runtime: MissionRuntime;
  records: Records;
  best: (id: MissionId) => number | null;
  start: (id: MissionId) => void;
  stop: () => void;
  restart: () => void;
  update: (s: VehicleState, dt: number) => void;
  nextGate: () => Gate | null;
}

const TIME_TRIAL_RADIUS = GATE_RADIUS;

export function createMissionSystem(): MissionSystem {
  const records = loadRecords();
  let id: MissionId = "free";
  let status: MissionStatus = "idle";
  let gates: Gate[] = [];
  let next = 0;
  let elapsed = 0;
  let score = 0;
  let parked = 0;
  let result: MissionResult | null = null;
  let message = "";
  const def = () => missionById(id);

  const runtime: MissionRuntime = {
    id,
    status,
    gates,
    next,
    gatesPassed: 0,
    timeLimit: 0,
    elapsed: 0,
    score: 0,
    target: 0,
    parked: 0,
    message: "",
    result: null,
  };

  const sync = () => {
    runtime.id = id;
    runtime.status = status;
    runtime.gates = gates;
    runtime.next = next;
    runtime.timeLimit = def().time;
    runtime.elapsed = elapsed;
    runtime.score = score;
    runtime.target = def().target;
    runtime.parked = parked;
    runtime.message = message;
    runtime.result = result;
    runtime.gatesPassed = next;
  };

  const remember = (value: number) => {
    const d = def();
    const previous = records[d.id];
    const better = previous === undefined || (d.record === "time" ? value < previous : value > previous);
    if (better && Number.isFinite(value) && value > 0) {
      records[d.id] = value;
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(RECORD_KEY, JSON.stringify(records));
        } catch {
          /* ignore */
        }
      }
    }
    return better;
  };

  const finish = (success: boolean, value: number, note: string) => {
    status = success ? "done" : "failed";
    const best = records[id] ?? null;
    const isRecord = success && remember(value);
    result = {
      success,
      value,
      unit: value === 0 ? "" : def().unit,
      best: isRecord ? value : best,
      record: isRecord,
    };
    message = note;
    sync();
  };

  const start = (mission: MissionId) => {
    id = mission;
    status = mission === "free" ? "running" : "running";
    gates = missionGates(mission);
    next = 0;
    elapsed = 0;
    score = 0;
    parked = 0;
    result = null;
    message = "";
    sync();
  };

  const stop = () => {
    // Back to free roam: the HUD must not keep the name of the finished event.
    id = "free";
    status = "idle";
    gates = [];
    next = 0;
    elapsed = 0;
    score = 0;
    parked = 0;
    result = null;
    message = "";
    sync();
  };

  const update = (s: VehicleState, dt: number) => {
    if (status !== "running") return;
    const speed = Math.hypot(s.vx, s.vy);
    const d = def();
    elapsed += dt;

    if (id === "free") {
      sync();
      return;
    }

    // Timed modes fail when the clock runs out.
    if (d.time > 0 && elapsed > d.time) {
      finish(false, 0, "Out of time");
      return;
    }

    if (id === "drift") {
      const slip = Math.max(Math.abs(s.slipAngle[2]), Math.abs(s.slipAngle[3]), Math.abs(s.slipAngle[0]));
      if (slip > 0.12 && speed > 7 && !s.skid.every((k) => !k)) {
        score += slip * speed * dt * 14;
      }
      if (score >= d.target) {
        finish(true, Math.round(score), "Target reached");
        return;
      }
      sync();
      return;
    }

    if (id === "parking") {
      const bay = PARK_BAY;
      const dist = Math.hypot(s.x - bay.x, s.y - bay.y);
      const aligned = Math.abs(Math.atan2(Math.sin(s.heading - bay.heading), Math.cos(s.heading - bay.heading))) < 0.5;
      const inside = dist < 4.2 && speed < 0.6 && aligned;
      parked = inside ? parked + dt : 0;
      if (parked > 1.2) {
        finish(true, elapsed, "Parked clean");
        return;
      }
      sync();
      return;
    }

    if (id === "speed") {
      const kmh = speed * 3.6;
      score = Math.max(score, kmh);
      const gate = gates[0];
      const passed = Math.hypot(s.x - gate.x, s.y - gate.y) < gate.radius;
      if (score >= d.target) {
        finish(true, Math.round(score), "Speed trap cleared");
        return;
      }
      if (passed && score < d.target) {
        finish(false, Math.round(score), "Trap closed — short of pace");
        return;
      }
      sync();
      return;
    }

    // Circuit modes: gates in order.
    const gate = gates[next];
    if (!gate) {
      sync();
      return;
    }
    const dist = Math.hypot(s.x - gate.x, s.y - gate.y);
    const radius = id === "timetrial" ? TIME_TRIAL_RADIUS : gate.radius;
    if (dist < radius) {
      next += 1;
      if (next >= gates.length) {
        finish(true, elapsed, id === "timetrial" ? "Lap complete" : "All gates cleared");
        return;
      }
      message = "";
    }
    sync();
  };

  return {
    runtime,
    records,
    best: (mission) => records[mission] ?? null,
    start,
    stop,
    restart: () => start(id),
    update,
    nextGate: () => (status === "running" && gates[next] ? gates[next] : null),
  };
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "--:--";
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(2)}`;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${s % 60 < 10 ? "0" : ""}${s % 60}`;
}
