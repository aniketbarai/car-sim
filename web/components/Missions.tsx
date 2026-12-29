"use client";

import { MISSIONS, formatTime } from "@/game/missions";
import { gameStore, useSettings } from "@/game/state";

interface Props {
  onStart: (id: string) => void;
  onStop: () => void;
  onClose: () => void;
}

function limitText(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const sec = Math.round(seconds - m * 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function recordText(id: string, unit: string, best: number | undefined): string {
  if (best == null) return "No record yet";
  if (id === "free") return `${best.toFixed(1)} km driven`;
  if (unit === "lap" || unit === "s") return `Best ${formatTime(best)}`;
  if (unit === "km/h") return `Best ${Math.round(best)} km/h`;
  return `Best ${Math.round(best)} pts`;
}

export default function Missions({ onStart, onStop, onClose }: Props) {
  const settings = useSettings();
  const running = settings.missionStatus === "running";
  const active = settings.mission;

  return (
    <div className="overlay panel-overlay">
      <div className="panel mission-card">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Events</div>
            <h2>Missions</h2>
          </div>
          <button type="button" className="btn small" onClick={onClose}>
            Close (N)
          </button>
        </div>

        <div className="mission-list">
          {MISSIONS.map((m) => {
            const best = settings.records[m.id];
            return (
              <div key={m.id} className={`mission-row ${active === m.id ? "active" : ""}`}>
                <div className="mission-info">
                  <div className="mission-head">
                    <span className="mission-tag">{m.tag}</span>
                    <span className="mission-name">{m.name}</span>
                    {m.time > 0 && <span className="mission-time">{limitText(m.time)} limit</span>}
                  </div>
                  <p className="mission-blurb">{m.blurb}</p>
                  <div className="mission-best">{recordText(m.id, m.unit, best)}</div>
                </div>
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() => {
                    gameStore.set({ mission: m.id, panel: "none" });
                    onStart(m.id);
                  }}
                >
                  {active === m.id && running ? "Restart" : "Start"}
                </button>
              </div>
            );
          })}
        </div>

        <div className="panel-foot">
          <button
            type="button"
            className="btn"
            onClick={() => {
              gameStore.set({ panel: "none" });
              onStop();
            }}
          >
            Free roam
          </button>
          <span className="mission-hint">
            <kbd>N</kbd> missions · <kbd>V</kbd> garage
          </span>
        </div>
      </div>
    </div>
  );
}
