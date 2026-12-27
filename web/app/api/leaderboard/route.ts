import { NextRequest, NextResponse } from "next/server";
import { listLeaderboard, addEntry } from "@/lib/leaderboard";
import type { NewLeaderboardEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const entries = await listLeaderboard();
  return NextResponse.json({ entries });
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { name, car, track, timeMs } = (body ?? {}) as Record<string, unknown>;

  if (typeof name !== "string" || name.trim().length === 0 || name.length > 24) {
    return NextResponse.json({ error: "name must be 1-24 characters" }, { status: 400 });
  }
  if (typeof car !== "string" || car.trim().length === 0 || car.length > 32) {
    return NextResponse.json({ error: "car must be 1-32 characters" }, { status: 400 });
  }
  if (typeof track !== "string" || track.trim().length === 0 || track.length > 32) {
    return NextResponse.json({ error: "track must be 1-32 characters" }, { status: 400 });
  }
  if (typeof timeMs !== "number" || !Number.isFinite(timeMs) || timeMs <= 0 || timeMs > 10_000_000) {
    return NextResponse.json({ error: "timeMs must be a positive number (ms)" }, { status: 400 });
  }

  const input: NewLeaderboardEntry = {
    name: name.trim(),
    car: car.trim(),
    track: track.trim(),
    timeMs: Math.round(timeMs),
  };

  const entry = await addEntry(input);
  return NextResponse.json({ entry }, { status: 201 });
}
