"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type InputManager } from "@/game/input";

interface Props {
  inputRef: React.MutableRefObject<InputManager | null>;
  onCamera: () => void;
  onPause: () => void;
}

export default function TouchControls({ inputRef, onCamera, onPause }: Props) {
  const [visible, setVisible] = useState(false);
  const [gearFlash, setGearFlash] = useState<string | null>(null);
  const flashTimer = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => setVisible(mq.matches || window.innerWidth < 820);
    update();
    mq.addEventListener?.("change", update);
    window.addEventListener("resize", update);
    return () => {
      mq.removeEventListener?.("change", update);
      window.removeEventListener("resize", update);
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
    };
  }, []);

  const touch = useCallback(
    (patch: Partial<{ steer: number; throttle: number; brake: number; handbrake: boolean }>) => {
      const input = inputRef.current;
      if (!input) return;
      Object.assign(input.touch, patch);
    },
    [inputRef],
  );

  const release = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    input.touch.throttle = 0;
    input.touch.brake = 0;
    input.touch.handbrake = false;
    input.touch.steer = 0;
  }, [inputRef]);

  const flash = (text: string) => {
    setGearFlash(text);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setGearFlash(null), 900);
  };

  if (!visible) return null;

  return (
    <div className="touch-ui">
      <div
        className="touch-steer"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const r = e.currentTarget.getBoundingClientRect();
          touch({ steer: Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2.6)) });
        }}
        onPointerMove={(e) => {
          if (e.buttons === 0 && e.pointerType !== "touch") return;
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const r = e.currentTarget.getBoundingClientRect();
          touch({ steer: Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2.6)) });
        }}
        onPointerUp={() => touch({ steer: 0 })}
        onPointerCancel={() => touch({ steer: 0 })}
        onPointerLeave={() => touch({ steer: 0 })}
      >
        <span>◀</span>
        <span className="touch-steer-knob" />
        <span>▶</span>
      </div>

      <div className="touch-pedals">
        <button
          type="button"
          className="touch-btn handbrake"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            touch({ handbrake: true });
          }}
          onPointerUp={() => touch({ handbrake: false })}
          onPointerCancel={() => touch({ handbrake: false })}
        >
          HB
        </button>
        <button
          type="button"
          className="touch-btn brake"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            touch({ brake: 1 });
          }}
          onPointerUp={() => touch({ brake: 0 })}
          onPointerCancel={() => touch({ brake: 0 })}
        >
          BRAKE
        </button>
        <button
          type="button"
          className="touch-btn throttle"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            touch({ throttle: 1 });
          }}
          onPointerUp={() => touch({ throttle: 0 })}
          onPointerCancel={() => touch({ throttle: 0 })}
        >
          THR
        </button>
      </div>

      <div className="touch-extra">
        <button type="button" className="touch-btn small" onClick={onCamera}>
          CAM
        </button>
        <button
          type="button"
          className="touch-btn small"
          onClick={() => {
            inputRef.current?.pressShift(-1);
            flash("−");
          }}
        >
          −
        </button>
        <button
          type="button"
          className="touch-btn small"
          onClick={() => {
            inputRef.current?.pressShift(1);
            flash("+");
          }}
        >
          +
        </button>
        <button type="button" className="touch-btn small" onClick={() => { release(); onPause(); }}>
          II
        </button>
        {gearFlash && <span className="gear-flash">{gearFlash}</span>}
      </div>
    </div>
  );
}
