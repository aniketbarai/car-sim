"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BAY,
  CITY,
  COAST,
  EDGE,
  PARKING,
  RING,
  ROADS,
  ROAD_HALF,
  ROUNDABOUT,
  TUNNEL,
} from "@/game/world";
import { type Telemetry, useSettings } from "@/game/state";

interface Props {
  telemetry: React.MutableRefObject<Telemetry>;
}

const COLORS = {
  water: "#0a1e2b",
  waterDeep: "#071721",
  land: "#17241c",
  block: "#1f2c24",
  park: "#1d3626",
  beach: "#3b3626",
  road: "#5b6672",
  highway: "#7d8996",
  paint: "#c9d3dd",
  player: "#ff4d4d",
  traffic: "#ffb454",
};

export default function Minimap({ telemetry }: Props) {
  const settings = useSettings();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const zoomRef = useRef(1);
  const rotateRef = useRef(true);
  const [ui, setUi] = useState({ zoom: 1, rotate: true });

  const apply = useCallback((zoom: number, rotate: boolean) => {
    zoomRef.current = zoom;
    rotateRef.current = rotate;
    setUi({ zoom, rotate });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let last = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 40) return;
      last = now;
      const t = telemetry.current;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Background water.
      ctx.fillStyle = COLORS.water;
      ctx.fillRect(0, 0, w, h);

      const s = (w / 300) * zoomRef.current; // pixels per metre
      const rotate = rotateRef.current;
      const theta = rotate ? t.heading - Math.PI / 2 : 0;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(theta);
      ctx.scale(s, s);
      ctx.translate(-t.x, t.y);

      const rect = (x0: number, y0: number, x1: number, y1: number, fill: string) => {
        ctx.fillStyle = fill;
        ctx.fillRect(x0, -y1, x1 - x0, y1 - y0);
      };
      const line = (width: number, color: string, dash?: number[]) => {
        ctx.lineWidth = Math.max(0.6 / s, width);
        ctx.strokeStyle = color;
        ctx.setLineDash(dash ? dash.map((d) => d) : []);
        ctx.lineCap = "round";
      };

      // Land, with the bay cut out.
      rect(-1700, COAST.beachOuter, -1700 + 3400, 900, COLORS.land);
      rect(-1700, BAY.north, 1700, 900, COLORS.land);
      rect(-1700, COAST.beachOuter, -BAY.halfWidth, BAY.north, COLORS.land);
      rect(BAY.halfWidth, COAST.beachOuter, 1700, BAY.north, COLORS.land);
      // Beach.
      rect(-1700, COAST.beachOuter, -BAY.halfWidth, COAST.beachInner, COLORS.beach);
      rect(BAY.halfWidth, COAST.beachOuter, 1700, COAST.beachInner, COLORS.beach);
      // Bay water on top of the shore.
      rect(-BAY.halfWidth, COAST.beachOuter, BAY.halfWidth, BAY.north, COLORS.waterDeep);

      // City blocks.
      for (const b of CITY.blocks) {
        rect(b.x0, b.y0, b.x1, b.y1, b.kind === "park" ? COLORS.park : COLORS.block);
      }

      // City streets.
      line(ROAD_HALF * 2, COLORS.road);
      ctx.beginPath();
      for (const r of ROADS) {
        const lim = 300 + ROAD_HALF;
        ctx.moveTo(-lim, -r);
        ctx.lineTo(lim, -r);
        ctx.moveTo(r, -lim);
        ctx.lineTo(r, lim);
      }
      ctx.stroke();
      // Approaches.
      ctx.beginPath();
      for (const sign of [-1, 1]) {
        ctx.moveTo(0, -sign * 300);
        ctx.lineTo(0, -sign * COAST.half);
        ctx.moveTo(sign * 300, 0);
        ctx.lineTo(sign * COAST.half, 0);
      }
      ctx.stroke();

      // Coastal highway.
      line(COAST.halfWidth * 2, COLORS.highway);
      ctx.beginPath();
      RING.points.forEach((p, i) => (i ? ctx.lineTo(p.x, -p.y) : ctx.moveTo(p.x, -p.y)));
      ctx.closePath();
      ctx.stroke();
      // Lane centre line.
      line(1, "rgba(220,230,240,0.35)", [6, 7]);
      ctx.beginPath();
      RING.points.forEach((p, i) => (i ? ctx.lineTo(p.x, -p.y) : ctx.moveTo(p.x, -p.y)));
      ctx.closePath();
      ctx.stroke();

      // Tunnel and causeway markers.
      line(COAST.halfWidth * 2.2, "#2c333b");
      ctx.beginPath();
      ctx.moveTo(TUNNEL.x0, -TUNNEL.y);
      ctx.lineTo(TUNNEL.x1, -TUNNEL.y);
      ctx.stroke();
      line(COAST.halfWidth * 2.2, "#2b4a63");
      ctx.beginPath();
      ctx.moveTo(-BAY.halfWidth, 420);
      ctx.lineTo(BAY.halfWidth, 420);
      ctx.stroke();

      // Roundabout and car park.
      line(ROUNDABOUT.halfWidth * 2, COLORS.highway);
      ctx.beginPath();
      ctx.arc(ROUNDABOUT.x, -ROUNDABOUT.y, ROUNDABOUT.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = COLORS.park;
      ctx.beginPath();
      ctx.arc(ROUNDABOUT.x, -ROUNDABOUT.y, ROUNDABOUT.radius - ROUNDABOUT.halfWidth, 0, Math.PI * 2);
      ctx.fill();
      rect(PARKING.x0, PARKING.y0, PARKING.x1, PARKING.y1, COLORS.road);

      // City outline.
      line(1.4, "rgba(140,160,175,0.25)");
      ctx.strokeRect(-EDGE, -EDGE, EDGE * 2, EDGE * 2);

      // Traffic.
      ctx.setLineDash([]);
      const dotR = Math.max(1.6 / s, 2.4);
      for (let i = 0; i < t.dotCount && i < t.dots.length; i++) {
        const d = t.dots[i];
        const dx = d.x - t.x;
        const dy = d.y - t.y;
        if (dx * dx + dy * dy > 420 * 420) continue;
        ctx.fillStyle = COLORS.traffic;
        ctx.beginPath();
        ctx.arc(d.x, -d.y, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
      // Mission gate: a pulsing ring in the world, drawn before the player arrow.
      if (t.gateActive) {
        const gx = t.gateX;
        const gy = -t.gateY;
        const dist = Math.hypot(t.gateX - t.x, t.gateY - t.y);
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
        ctx.beginPath();
        ctx.arc(gx, gy, 9 + pulse * 3, 0, Math.PI * 2);
        ctx.strokeStyle = "#ffc14d";
        ctx.lineWidth = Math.max(2 / s, 1.2);
        ctx.stroke();
        ctx.fillStyle = "rgba(255,193,77,0.22)";
        ctx.fill();
        // Off-map hint: a small chevron on the clipped edge, pointing at the gate.
        if (dist > 300) {
          const a = Math.atan2(gy - -t.y, gx - t.x);
          const ex = t.x + Math.cos(a) * 300;
          const ey = -t.y + Math.sin(a) * 300;
          ctx.beginPath();
          ctx.moveTo(ex + Math.cos(a) * 12, ey + Math.sin(a) * 12);
          ctx.lineTo(ex + Math.cos(a + 2.4) * 10, ey + Math.sin(a + 2.4) * 10);
          ctx.lineTo(ex + Math.cos(a - 2.4) * 10, ey + Math.sin(a - 2.4) * 10);
          ctx.closePath();
          ctx.fillStyle = "#ffc14d";
          ctx.fill();
        }
      }
      ctx.restore();

      // Player arrow, always at the centre.
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(rotate ? 0 : Math.PI / 2 - t.heading);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 7);
      ctx.lineTo(0, 3.6);
      ctx.lineTo(-6, 7);
      ctx.closePath();
      ctx.fillStyle = COLORS.player;
      ctx.shadowColor = "rgba(255,77,77,0.8)";
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = "rgba(10,14,18,0.75)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [telemetry, settings.started, settings.hud]);

  if (!settings.hud || !settings.started) return null;

  return (
    <div className="hud hud-map panel">
      <div className="map-head">
        <span>NAVIGATION</span>
        <div className="map-buttons">
          <button type="button" onClick={() => apply(Math.min(3, zoomRef.current * 1.3), rotateRef.current)} aria-label="Zoom in">
            +
          </button>
          <button type="button" onClick={() => apply(Math.max(0.45, zoomRef.current / 1.3), rotateRef.current)} aria-label="Zoom out">
            −
          </button>
          <button
            type="button"
            className={ui.rotate ? "on" : ""}
            onClick={() => apply(zoomRef.current, !rotateRef.current)}
            aria-label="Toggle map rotation"
          >
            ⟳
          </button>
        </div>
      </div>
      <div className="map-canvas-wrap">
        <canvas ref={canvasRef} className="map-canvas" />
        <div className="map-compass">N</div>
      </div>
      <div className="map-legend">
        <span className="legend-dot you" /> you
        <span className="legend-dot other" /> traffic
        <span className="map-zoom">{ui.zoom.toFixed(1)}×</span>
      </div>
    </div>
  );
}
