export interface LeaderboardEntry {
  id: string;
  name: string;
  car: string;
  track: string;
  /** Lap time in milliseconds (lower is faster). */
  timeMs: number;
  createdAt: number;
}

export interface NewLeaderboardEntry {
  name: string;
  car: string;
  track: string;
  timeMs: number;
}

export function formatLapTime(timeMs: number): string {
  if (!Number.isFinite(timeMs) || timeMs < 0) return "--:--.---";
  const totalMs = Math.round(timeMs);
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}
