"use client";

import { useEffect, useState } from "react";
import type { LeaderboardEntry } from "@/lib/types";
import { formatLapTime } from "@/lib/types";

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [car, setCar] = useState("");
  const [track, setTrack] = useState("");
  const [timeMs, setTimeMs] = useState("");

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/leaderboard", { cache: "no-store" });
      const data = await res.json();
      setEntries(data.entries ?? []);
    } catch {
      setError("Could not load leaderboard.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const parsed = Number(timeMs);
    try {
      const res = await fetch("/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, car, track, timeMs: parsed }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Submission failed");
      }
      setName("");
      setCar("");
      setTrack("");
      setTimeMs("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="section">
      <div className="wrap">
        <h2>Global leaderboard</h2>
        <p className="lede">Fastest laps across all tracks. Lower is better.</p>

        <div className="lb-toolbar">
          <form className="form-row" onSubmit={submit}>
            <div className="field">
              <label htmlFor="name">Name</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Driver" required />
            </div>
            <div className="field">
              <label htmlFor="car">Car</label>
              <input id="car" value={car} onChange={(e) => setCar(e.target.value)} placeholder="Vortex GT3" required />
            </div>
            <div className="field">
              <label htmlFor="track">Track</label>
              <input id="track" value={track} onChange={(e) => setTrack(e.target.value)} placeholder="Silverloop" required />
            </div>
            <div className="field">
              <label htmlFor="time">Time (ms)</label>
              <input
                id="time"
                value={timeMs}
                onChange={(e) => setTimeMs(e.target.value)}
                placeholder="88234"
                inputMode="numeric"
                required
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={submitting}>
              {submitting ? "Submitting…" : "Submit lap"}
            </button>
          </form>
        </div>

        {error && <p className="note" style={{ color: "var(--accent)" }}>{error}</p>}

        {loading ? (
          <p className="note">Loading…</p>
        ) : (
          <table className="lb-table">
            <thead>
              <tr>
                <th className="rank">#</th>
                <th>Driver</th>
                <th>Car</th>
                <th>Track</th>
                <th>Lap time</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <tr key={e.id}>
                  <td className={`rank num ${i === 0 ? "gold" : ""}`}>{i + 1}</td>
                  <td>{e.name}</td>
                  <td>{e.car}</td>
                  <td>{e.track}</td>
                  <td className="num">{formatLapTime(e.timeMs)}</td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={5} className="note">No laps yet — be the first.</td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        <p className="note">
          Tip: the in-game client posts here automatically. This form is for testing the API.
          Set a Vercel KV store to persist times across deploys.
        </p>
      </div>
    </section>
  );
}
