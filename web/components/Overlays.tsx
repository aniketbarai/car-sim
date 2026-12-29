"use client";

import { type Settings, useSettings, gameStore } from "@/game/state";
import { CAMERA_LABELS, CAMERA_MODES } from "@/game/camera";
import { type Quality } from "@/game/environment/types";
import { type TimeOfDay } from "@/game/environment/sky";

interface Props {
  onStart: () => void;
  onReset: () => void;
}

function Seg<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg-row">
      <span className="seg-label">{label}</span>
      <div className="seg">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            className={o.value === value ? "active" : ""}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Overlays({ onStart, onReset }: Props) {
  const settings = useSettings();
  const set = gameStore.set;

  // A dedicated panel replaces the menus underneath it.
  if (settings.panel !== "none") return null;

  if (!settings.started) {
    return (
      <div className="overlay start">
        <div className="panel start-card">
          <div className="start-eyebrow">PREMIUM DRIVING SIMULATOR</div>
          <h1>
            Coastline <span>Loop</span>
          </h1>
          <p className="start-sub">
            A coastal city, a highway loop, a bay causeway and a mountain tunnel. Four cameras,
            a rear-drive sports car, live traffic that keeps left — and the sea on your right.
          </p>
          <div className="start-actions">
            <button type="button" className="btn primary" onClick={onStart}>
              Start driving
            </button>
            <button type="button" className="btn" onClick={() => gameStore.set({ panel: "garage", paused: true })}>
              Garage
            </button>
            <button type="button" className="btn" onClick={() => gameStore.set({ panel: "missions", paused: true })}>
              Missions
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => gameStore.set({ quality: settings.quality === "high" ? "medium" : "high" })}
            >
              Quality: {settings.quality}
            </button>
          </div>
          {!settings.ready && <div className="start-loading">Preparing the car and the world…</div>}
          <div className="start-keys">
            <span>
              <kbd>W</kbd>
              <kbd>A</kbd>
              <kbd>S</kbd>
              <kbd>D</kbd> drive
            </span>
            <span>
              <kbd>Space</kbd> handbrake
            </span>
            <span>
              <kbd>C</kbd> camera
            </span>
            <span>
              <kbd>P</kbd> pause
            </span>
            <span>
              <kbd>R</kbd> reset
            </span>
          </div>
          <p className="credits">
            Car:{" "}
            <a href="https://sketchfab.com/3d-models/corvette-stingray-edabade6d6074197ba73a52809e398a4" target="_blank" rel="noreferrer">
              Corvette Stingray
            </a>{" "}
            by Harri3D,{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
            , simplified.
          </p>
        </div>
      </div>
    );
  }

  if (!settings.paused) return null;

  return (
    <div className="overlay pause">
      <div className="panel pause-card">
        <div className="pause-head">
          <h2>Paused</h2>
          <button type="button" className="btn primary small" onClick={() => set({ paused: false })}>
            Resume
          </button>
        </div>

        <div className="settings-grid">
          <Seg<Quality>
            label="Graphics"
            value={settings.quality}
            options={[
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
            ]}
            onChange={(quality) => set({ quality })}
          />
          <Seg<TimeOfDay>
            label="Time"
            value={settings.timeOfDay}
            options={[
              { value: "day", label: "Day" },
              { value: "sunset", label: "Golden" },
              { value: "night", label: "Night" },
            ]}
            onChange={(timeOfDay) => set({ timeOfDay })}
          />
          <Seg<Settings["units"]>
            label="Units"
            value={settings.units}
            options={[
              { value: "kmh", label: "km/h" },
              { value: "mph", label: "mph" },
            ]}
            onChange={(units) => set({ units })}
          />
          <Seg<Settings["transmission"]>
            label="Gearbox"
            value={settings.transmission}
            options={[
              { value: "auto", label: "Auto" },
              { value: "manual", label: "Manual" },
            ]}
            onChange={(transmission) => set({ transmission })}
          />
          <Seg<Settings["camera"]>
            label="Camera"
            value={settings.camera}
            options={CAMERA_MODES.map((m) => ({ value: m, label: CAMERA_LABELS[m] }))}
            onChange={(camera) => set({ camera })}
          />
          <Seg<number>
            label="Limiter"
            value={settings.limiter}
            options={[
              { value: 0, label: "Off" },
              { value: 120, label: "120" },
              { value: 160, label: "160" },
              { value: 200, label: "200" },
            ]}
            onChange={(limiter) => set({ limiter })}
          />
          <Seg<Settings["headlights"]>
            label="Lights"
            value={settings.headlights}
            options={[
              { value: "auto", label: "Auto" },
              { value: "on", label: "On" },
              { value: "off", label: "Off" },
            ]}
            onChange={(headlights) => set({ headlights })}
          />
          <Seg<"on" | "off">
            label="Assists"
            value={settings.assists ? "on" : "off"}
            options={[
              { value: "on", label: "TC · ABS · ESC" },
              { value: "off", label: "Off" },
            ]}
            onChange={(v) => set({ assists: v === "on" })}
          />
          <Seg<"on" | "off">
            label="Sound"
            value={settings.muted ? "off" : "on"}
            options={[
              { value: "on", label: "On" },
              { value: "off", label: "Muted" },
            ]}
            onChange={(v) => set({ muted: v === "off" })}
          />
          <div className="seg-row">
            <span className="seg-label">Volume</span>
            <input
              className="slider"
              type="range"
              min={0}
              max={100}
              value={Math.round(settings.volume * 100)}
              onChange={(e) => set({ volume: Number(e.target.value) / 100 })}
            />
          </div>
          <Seg<"on" | "off">
            label="HUD guide"
            value={settings.guide ? "on" : "off"}
            options={[
              { value: "on", label: "Shown" },
              { value: "off", label: "Hidden" },
            ]}
            onChange={(v) => set({ guide: v === "on" })}
          />
        </div>

        <div className="pause-foot">
          <button type="button" className="btn" onClick={() => set({ panel: "garage" })}>
            Garage (V)
          </button>
          <button type="button" className="btn" onClick={() => set({ panel: "missions" })}>
            Missions (N)
          </button>
          <button type="button" className="btn" onClick={onReset}>
            Reset car (R)
          </button>
          <button type="button" className="btn" onClick={() => set({ paused: false })}>
            Resume (P)
          </button>
        </div>
        <div className="pause-keys">
          <span><kbd>W</kbd> throttle</span>
          <span><kbd>S</kbd> brake / reverse</span>
          <span><kbd>A</kbd><kbd>D</kbd> steer</span>
          <span><kbd>Space</kbd> handbrake</span>
          <span><kbd>H</kbd> horn</span>
          <span><kbd>Q</kbd><kbd>E</kbd> shift</span>
          <span><kbd>G</kbd> gearbox</span>
          <span><kbd>T</kbd> assists</span>
          <span><kbd>C</kbd> camera</span>
          <span><kbd>Z</kbd><kbd>X</kbd> indicators</span>
          <span><kbd>L</kbd> lights</span>
          <span><kbd>K</kbd> limiter</span>
          <span><kbd>U</kbd> units</span>
          <span><kbd>M</kbd> sound</span>
          <span><kbd>F</kbd> guide</span>
          <span><kbd>`</kbd> HUD</span>
          <span><kbd>V</kbd> garage</span>
          <span><kbd>N</kbd> missions</span>
          <span><kbd>R</kbd> reset</span>
          <span><kbd>P</kbd> pause</span>
        </div>
      </div>
    </div>
  );
}
