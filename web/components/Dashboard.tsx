"use client";

import { useEffect, useRef } from "react";
import { type Telemetry, useSettings } from "@/game/state";
import { CAMERA_LABELS } from "@/game/camera";
import { formatClock } from "@/game/missions";

const RPM_MAX = 8000;
const KMH_MAX = 260;

interface Props {
  telemetry: React.MutableRefObject<Telemetry>;
}

// Imperative HUD: one rAF loop writes text and SVG attributes, so React never re-renders
// while driving.
export default function Dashboard({ telemetry }: Props) {
  const refs = useRef<Record<string, any>>({});
  const settings = useSettings();
  const units = settings.units;
  const guide = settings.guide;

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const el = (k: string): HTMLElement | null => refs.current[k] ?? null;
    const write = (k: string, text: string) => {
      const node = el(k);
      if (node && node.textContent !== text) node.textContent = text;
    };
    const toggle = (k: string, active: boolean) => {
      const node = el(k);
      if (node) node.classList.toggle("on", active);
    };
    const setDash = (k: string, fraction: number, circumference: number, sweep: number) => {
      const node = refs.current[k] as SVGCircleElement | undefined;
      if (!node) return;
      const f = Math.max(0, Math.min(1, fraction));
      node.setAttribute("stroke-dasharray", `${(f * sweep).toFixed(1)} ${circumference.toFixed(1)}`);
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return;
      last = now;
      const t = telemetry.current;
      const metric = units === "kmh";
      const speed = t.speed * (metric ? 3.6 : 2.236936);
      write("speed", `${Math.round(speed)}`);
      write("unit", metric ? "KM/H" : "MPH");
      write("gear", t.gear < 0 ? "R" : `${t.gear}`);
      write("rpm", `${Math.round(t.rpm / 100) / 10}k`);
      write("trip", `${t.tripKm.toFixed(2)} km`);
      write("area", t.area);
      write("surface", t.surface);
      write("camera", CAMERA_LABELS[t.camera]);
      write("gearbox", t.gearbox);
      write("assists", t.tc ? "TC · ABS · ESC" : "ASSISTS OFF");
      write("damage", `${Math.round(t.damaged * 100)}%`);
      write("limiter", t.limiter ? "LIMITER" : "");
      // Mission strip.
      write("msName", t.missionName);
      write("msObj", t.objective);
      write("msClock", t.missionTime >= 0 ? formatClock(t.missionTime) : formatClock(t.missionElapsed));
      write("msGates", t.gates);
      write("msScore", t.score > 0 ? `${Math.round(t.score)} pts` : "");
      const msBar = el("msBar");
      if (msBar) {
        const parts = t.gates ? t.gates.split("/").map((v) => parseFloat(v)) : [];
        const frac =
          parts.length === 2 && parts[1] > 0
            ? parts[0] / parts[1]
            : t.score > 0 && t.objective.includes("/")
              ? Math.min(1, t.score / Math.max(1, parseFloat(t.objective.split("/")[1]) || 1))
              : 0;
        msBar.style.transform = `scaleX(${Math.max(0, Math.min(1, frac)).toFixed(3)})`;
      }
      const strip = el("msStrip");
      if (strip) strip.classList.toggle("armed", t.armed);

      setDash("rpmArc", t.rpm / RPM_MAX, 553, 415);
      setDash("speedArc", speed / KMH_MAX, 465, 349);
      const bar = (k: string, v: number) => {
        const node = el(k);
        if (node) node.style.transform = `scaleX(${Math.max(0, Math.min(1, v))})`;
      };
      bar("throttleBar", t.throttle);
      bar("brakeBar", t.brake);
      const steerMarker = el("steerMarker");
      if (steerMarker) steerMarker.style.transform = `translateX(${(-t.steer * 46).toFixed(1)}px)`;
      const dmg = el("damageBar");
      if (dmg) dmg.style.width = `${Math.round(t.damaged * 100)}%`;

      toggle("abs", t.abs);
      toggle("tc", t.tc);
      toggle("hb", t.handbrake);
      toggle("head", t.headlights);
      toggle("engine", t.engine);
      toggle("slip", t.slip);
      toggle("indLeft", t.indicator === -1);
      toggle("indRight", t.indicator === 1);
      const redline = refs.current.rpmArc as SVGCircleElement | undefined;
      if (redline) redline.classList.toggle("redline", t.rpm > RPM_MAX * 0.9);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [telemetry, units, settings.started, settings.hud]);

  if (!settings.hud || !settings.started) return null;

  const rpmTicks = Array.from({ length: 9 }, (_, i) => i);
  const kmhTicks = [0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260];

  return (
    <>
      {/* Top left: location and mode */}
      <div className="hud hud-tl panel">
        <div className="brand">
          <span className="brand-mark" />
          COASTLINE LOOP
        </div>
        <div className="place">
          <span className="place-name" ref={(el) => { refs.current.area = el; }}>
            Coastal Highway
          </span>
          <span className="place-sub" ref={(el) => { refs.current.surface = el; }}>
            Asphalt
          </span>
        </div>
        <div className="meta-row">
          <span className="meta">
            CAM <b ref={(el) => { refs.current.camera = el; }}>Chase</b>
          </span>
          <span className="meta">
            TRIP <b ref={(el) => { refs.current.trip = el; }}>0.00 km</b>
          </span>
        </div>
        <div className="meta-row">
          <span className="meta dim" ref={(el) => { refs.current.assists = el; }}>
            TC · ABS · ESC
          </span>
          <span className="limiter-pill" ref={(el) => { refs.current.limiter = el; }} />
        </div>
      </div>

      {/* Top centre: the active mission */}
      <div className="hud hud-mission panel" ref={(el) => { refs.current.msStrip = el; }}>
        <div className="ms-top">
          <span className="ms-name" ref={(el) => { refs.current.msName = el; }}>Free roam</span>
          <span className="ms-clock" ref={(el) => { refs.current.msClock = el; }}>0:00</span>
        </div>
        <div className="ms-obj" ref={(el) => { refs.current.msObj = el; }}>Explore the coast</div>
        <div className="ms-progress">
          <i ref={(el) => { refs.current.msBar = el; }} />
        </div>
        <div className="ms-meta">
          <span ref={(el) => { refs.current.msGates = el; }} />
          <span ref={(el) => { refs.current.msScore = el; }} />
        </div>
      </div>

      {/* Bottom left: the instrument cluster */}
      <div className="hud hud-cluster panel">
        <div className="cluster">
          <svg className="gauge" viewBox="0 0 200 200" aria-hidden="true">
            <defs>
              <linearGradient id="rpmGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#46e6a6" />
                <stop offset="62%" stopColor="#ffd166" />
                <stop offset="100%" stopColor="#ff4d4d" />
              </linearGradient>
              <linearGradient id="speedGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#74b6ff" />
                <stop offset="100%" stopColor="#d9ecff" />
              </linearGradient>
            </defs>
            <circle className="gauge-track" cx="100" cy="100" r="88" strokeDasharray="415 553" transform="rotate(135 100 100)" />
            <circle
              className="gauge-arc rpm"
              cx="100"
              cy="100"
              r="88"
              stroke="url(#rpmGrad)"
              strokeDasharray="0 553"
              transform="rotate(135 100 100)"
              ref={(el) => { refs.current.rpmArc = el; }}
            />
            <circle className="gauge-track thin" cx="100" cy="100" r="70" strokeDasharray="330 440" transform="rotate(135 100 100)" />
            <circle
              className="gauge-arc speed"
              cx="100"
              cy="100"
              r="70"
              stroke="url(#speedGrad)"
              strokeDasharray="0 440"
              transform="rotate(135 100 100)"
              ref={(el) => { refs.current.speedArc = el; }}
            />
            {rpmTicks.map((i) => (
              <line
                key={`r${i}`}
                className={i >= 8 ? "tick red" : "tick"}
                x1="100"
                y1="10"
                x2="100"
                y2={i % 2 === 0 ? "22" : "17"}
                transform={`rotate(${135 + (i / rpmTicks.length) * 270} 100 100)`}
              />
            ))}
            {kmhTicks.map((v, i) => (
              <line
                key={`s${v}`}
                className="tick minor"
                x1="100"
                y1="30"
                x2="100"
                y2="36"
                transform={`rotate(${135 + (i / (kmhTicks.length - 1)) * 270} 100 100)`}
              />
            ))}
          </svg>
          <div className="cluster-centre">
            <div className="speed-value">
              <span ref={(el) => { refs.current.speed = el; }}>0</span>
            </div>
            <div className="speed-unit" ref={(el) => { refs.current.unit = el; }}>
              KM/H
            </div>
            <div className="gear-line">
              <b ref={(el) => { refs.current.gear = el; }}>1</b>
              <span ref={(el) => { refs.current.gearbox = el; }}>AUTO</span>
            </div>
            <div className="rpm-value">
              <span ref={(el) => { refs.current.rpm = el; }}>0.9k</span> RPM
            </div>
          </div>
          <div className="indicator-row">
            <span className="ind" ref={(el) => { refs.current.abs = el; }}>
              ABS
            </span>
            <span className="ind" ref={(el) => { refs.current.tc = el; }}>
              TC
            </span>
            <span className="ind warn" ref={(el) => { refs.current.hb = el; }}>
              HB
            </span>
            <span className="ind" ref={(el) => { refs.current.head = el; }}>
              HEAD
            </span>
            <span className="ind ok" ref={(el) => { refs.current.engine = el; }}>
              ENG
            </span>
            <span className="ind arrow" ref={(el) => { refs.current.indLeft = el; }}>
              ◀
            </span>
            <span className="ind arrow" ref={(el) => { refs.current.indRight = el; }}>
              ▶
            </span>
          </div>
        </div>

        <div className="cluster-side">
          <div className="pedal">
            <span>THR</span>
            <div className="pedal-track">
              <div className="pedal-fill thr" ref={(el) => { refs.current.throttleBar = el; }} />
            </div>
          </div>
          <div className="pedal">
            <span>BRK</span>
            <div className="pedal-track">
              <div className="pedal-fill brk" ref={(el) => { refs.current.brakeBar = el; }} />
            </div>
          </div>
          <div className="steer-track">
            <div className="steer-marker" ref={(el) => { refs.current.steerMarker = el; }} />
          </div>
          <div className="slip" ref={(el) => { refs.current.slip = el; }}>
            TYRE SLIP
          </div>
          <div className="damage">
            <div className="damage-head">
              <span>DAMAGE</span>
              <b ref={(el) => { refs.current.damage = el; }}>0%</b>
            </div>
            <div className="damage-track">
              <div className="damage-fill" ref={(el) => { refs.current.damageBar = el; }} />
            </div>
          </div>
        </div>
      </div>

      {guide && (
        <div className="hud hud-keys panel">
          <span>
            <kbd>W</kbd> throttle
          </span>
          <span>
            <kbd>S</kbd> brake / reverse
          </span>
          <span>
            <kbd>A</kbd>
            <kbd>D</kbd> steer
          </span>
          <span>
            <kbd>Space</kbd> handbrake
          </span>
          <span>
            <kbd>Q</kbd>
            <kbd>E</kbd> shift
          </span>
          <span>
            <kbd>C</kbd> camera
          </span>
          <span>
            <kbd>H</kbd> horn
          </span>
          <span>
            <kbd>Z</kbd>
            <kbd>X</kbd> indicators
          </span>
          <span>
            <kbd>G</kbd> gearbox
          </span>
          <span>
            <kbd>T</kbd> assists
          </span>
          <span>
            <kbd>M</kbd> sound
          </span>
          <span>
            <kbd>R</kbd> reset
          </span>
          <span>
            <kbd>P</kbd> pause
          </span>
          <span>
            <kbd>F</kbd> hide guide
          </span>
        </div>
      )}
    </>
  );
}
