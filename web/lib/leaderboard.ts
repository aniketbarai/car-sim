import { kv } from "@vercel/kv";
import type { LeaderboardEntry, NewLeaderboardEntry } from "./types";

const KEY = "car-sim:leaderboard";
const MAX_ENTRIES = 100;

// Seed data so the board is never empty in local/dev or before KV is configured.
const SEED: LeaderboardEntry[] = [
  { id: "seed-1", name: "VER Pilot", car: "Vortex GT3", track: "Silverloop", timeMs: 88234, createdAt: 0 },
  { id: "seed-2", name: "DriftKing", car: "Apex RS", track: "Silverloop", timeMs: 90110, createdAt: 0 },
  { id: "seed-3", name: "NordsHero", car: "Vortex GT3", track: "Greenhell", timeMs: 412980, createdAt: 0 },
  { id: "seed-4", name: "SimRacer_99", car: "Apex RS", track: "Greenhell", timeMs: 419500, createdAt: 0 },
];

// In-memory fallback (used when Vercel KV env vars are not set). Note: on Vercel this
// does NOT persist across function invocations / instances — configure KV for real use.
let memory: LeaderboardEntry[] | null = null;

function useKV(): boolean {
  return Boolean(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
}

async function memoryStore(): Promise<LeaderboardEntry[]> {
  if (!memory) memory = [...SEED];
  return memory;
}

function sortAsc(a: LeaderboardEntry, b: LeaderboardEntry): number {
  return a.timeMs - b.timeMs;
}

export async function listLeaderboard(): Promise<LeaderboardEntry[]> {
  if (useKV()) {
    const data = await kv.get<LeaderboardEntry[]>(KEY);
    return (data ?? []).slice().sort(sortAsc);
  }
  const m = await memoryStore();
  return m.slice().sort(sortAsc);
}

export async function addEntry(input: NewLeaderboardEntry): Promise<LeaderboardEntry> {
  const entry: LeaderboardEntry = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `e-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: input.name,
    car: input.car,
    track: input.track,
    timeMs: input.timeMs,
    createdAt: Date.now(),
  };

  if (useKV()) {
    const list = (await kv.get<LeaderboardEntry[]>(KEY)) ?? [];
    list.push(entry);
    list.sort(sortAsc);
    await kv.set(KEY, list.slice(0, MAX_ENTRIES));
  } else {
    const m = await memoryStore();
    m.push(entry);
    m.sort(sortAsc);
    if (m.length > MAX_ENTRIES) m.length = MAX_ENTRIES;
  }

  return entry;
}
