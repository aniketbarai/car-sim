"use client";

import { formatTime, missionById } from "@/game/missions";
import { gameStore, useSettings } from "@/game/state";
import Garage from "@/components/Garage";
import Missions from "@/components/Missions";

interface Props {
  onStartMission: (id: string) => void;
  onStopMission: () => void;
  onRestartMission: () => void;
  onClose: () => void;
}

export default function Panels({ onStartMission, onStopMission, onRestartMission, onClose }: Props) {
  const settings = useSettings();

  if (settings.panel === "garage") return <Garage onClose={onClose} />;
  if (settings.panel === "missions") {
    return <Missions onStart={onStartMission} onStop={onStopMission} onClose={onClose} />;
  }

  const result = settings.missionResult;
  if (!result || !settings.started) return null;

  const def = missionById(settings.mission);
  const timed = def.unit === "lap" || def.unit === "s";
  const fmt = (v: number) => (timed ? formatTime(v) : `${Math.round(v)}${def.unit === "km/h" ? " km/h" : def.unit === "pts" ? " pts" : ""}`);

  return (
    <div className="overlay result">
      <div className="panel result-card">
        <div className={`result-status ${result.success ? "good" : "bad"}`}>
          {result.success ? "Event complete" : "Event failed"}
        </div>
        <h2>{def.name}</h2>
        <div className="result-value">{result.value > 0 ? fmt(result.value) : "Incomplete"}</div>
        <div className="result-rows">
          <div>
            <span>Personal best</span>
            <b>{result.best == null ? "—" : fmt(result.best)}</b>
          </div>
          <div>
            <span>Record</span>
            <b className={result.record ? "hot" : ""}>{result.record ? "New" : "Kept"}</b>
          </div>
        </div>
        <div className="result-actions">
          <button type="button" className="btn primary" onClick={onRestartMission}>
            Try again
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              gameStore.set({ mission: "free" });
              onStopMission();
            }}
          >
            Free roam
          </button>
        </div>
      </div>
    </div>
  );
}
