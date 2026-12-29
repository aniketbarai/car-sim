"use client";

import { LIGHTS, MAX_UPGRADE, PAINTS, RIMS, TINTS, type CarSetup, type Finish, gameStore, saveSetup, useSettings } from "@/game/state";

const FINISHES: { value: Finish; label: string; hint: string }[] = [
  { value: "gloss", label: "Gloss", hint: "Deep clearcoat" },
  { value: "metallic", label: "Metallic", hint: "Flake in the paint" },
  { value: "matte", label: "Matte", hint: "No clearcoat" },
];

const UPGRADES: { key: "engine" | "tyres" | "brakes"; label: string; detail: string[] }[] = [
  {
    key: "engine",
    label: "Engine",
    detail: ["Stock 6.2 V8", "Intake + tune", "Headers + cam", "Full race build"],
  },
  {
    key: "tyres",
    label: "Tyres",
    detail: ["Road compound", "Sport", "Track day", "Semi-slick"],
  },
  {
    key: "brakes",
    label: "Brakes",
    detail: ["Stock discs", "Slotted + pads", "Big brake kit", "Carbon ceramic"],
  },
];

interface Props {
  onClose: () => void;
}

export default function Garage({ onClose }: Props) {
  const settings = useSettings();
  const setup = settings.setup;

  const update = (patch: Partial<CarSetup>) => {
    const next = { ...setup, ...patch };
    gameStore.set({ setup: next });
    saveSetup(next);
  };

  const power = Math.round(12 * setup.engine);
  const grip = Math.round(4.5 * setup.tyres);
  const brakes = Math.round(9 * setup.brakes);

  return (
    <div className="overlay panel-overlay garage-overlay">
      <div className="panel garage-card">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Vehicle</div>
            <h2>Garage</h2>
          </div>
          <button type="button" className="btn small" onClick={onClose}>
            Close (V)
          </button>
        </div>

        <div className="garage-grid">
          <section>
            <h3>Paint</h3>
            <div className="swatches">
              {PAINTS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  title={p.name}
                  aria-label={p.name}
                  className={`swatch ${setup.paint === p.value ? "active" : ""}`}
                  style={{ background: p.value }}
                  onClick={() => update({ paint: p.value })}
                />
              ))}
            </div>

            <h3>Finish</h3>
            <div className="seg tri">
              {FINISHES.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  title={f.hint}
                  className={setup.finish === f.value ? "active" : ""}
                  onClick={() => update({ finish: f.value })}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <h3>Windows</h3>
            <div className="seg tri">
              {TINTS.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  className={Math.abs(setup.tint - t.value) < 0.01 ? "active" : ""}
                  onClick={() => update({ tint: t.value })}
                >
                  {t.name}
                </button>
              ))}
            </div>

            <h3>Headlights</h3>
            <div className="seg tri">
              {LIGHTS.map((l) => (
                <button
                  key={l.value}
                  type="button"
                  className={`light-opt ${setup.lights === l.value ? "active" : ""}`}
                  onClick={() => update({ lights: l.value })}
                >
                  <i style={{ background: l.value }} />
                  {l.name}
                </button>
              ))}
            </div>

            <h3>Rims</h3>
            <div className="swatches small">
              {RIMS.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  title={r.name}
                  aria-label={r.name}
                  className={`swatch ${setup.rims === r.value ? "active" : ""}`}
                  style={{ background: r.value }}
                  onClick={() => update({ rims: r.value })}
                />
              ))}
            </div>
          </section>

          <section>
            <h3>Performance</h3>
            {UPGRADES.map((u) => {
              const level = setup[u.key];
              return (
                <div key={u.key} className="upgrade">
                  <div className="upgrade-top">
                    <span className="upgrade-name">{u.label}</span>
                    <span className="upgrade-level">L{level}</span>
                  </div>
                  <div className="upgrade-detail">{u.detail[Math.min(level, u.detail.length - 1)]}</div>
                  <div className="upgrade-ctrl">
                    <button
                      type="button"
                      className="step"
                      aria-label={`${u.label} down`}
                      disabled={level <= 0}
                      onClick={() => update({ [u.key]: Math.max(0, level - 1) } as Partial<CarSetup>)}
                    >
                      −
                    </button>
                    <div className="pips">
                      {Array.from({ length: MAX_UPGRADE }, (_, i) => (
                        <span key={i} className={i < level ? "on" : ""} />
                      ))}
                    </div>
                    <button
                      type="button"
                      className="step"
                      aria-label={`${u.label} up`}
                      disabled={level >= MAX_UPGRADE}
                      onClick={() => update({ [u.key]: Math.min(MAX_UPGRADE, level + 1) } as Partial<CarSetup>)}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="garage-summary">
              <div>
                <span>Power</span>
                <b>{power === 0 ? "stock" : `+${power}%`}</b>
              </div>
              <div>
                <span>Grip</span>
                <b>{grip === 0 ? "stock" : `+${grip}%`}</b>
              </div>
              <div>
                <span>Brakes</span>
                <b>{brakes === 0 ? "stock" : `+${brakes}%`}</b>
              </div>
            </div>
            <p className="garage-note">Performance parts change the physics — power, grip and stopping force feed straight into the tyre model.</p>
          </section>
        </div>

        <div className="panel-foot">
          <button
            type="button"
            className="btn"
            onClick={() =>
              update({
                paint: PAINTS[0].value,
                finish: "metallic",
                rims: RIMS[0].value,
                tint: TINTS[1].value,
                lights: LIGHTS[0].value,
                engine: 0,
                tyres: 0,
                brakes: 0,
              })
            }
          >
            Back to stock
          </button>
          <button type="button" className="btn primary small" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
