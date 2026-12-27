"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { CAR, createState, stepVehicle, type Controls, type VehicleState } from "@/game/vehicle";
import { COASTLINE_LOOP as TRACK, nearestOnTrack } from "@/game/track";

const PHYSICS_DT = 1 / 240;
const CAR_NAME = "Test Car";
const TRACK_NAME = TRACK.name;
const NAME_KEY = "carsim-driver-name";
const OFFTRACK_MU = 0.55;

type LapStatus = { kind: "idle" | "ok" | "err"; text: string };

function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "--:--.---";
  const total = Math.round(ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const t = total % 1000;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(t).padStart(3, "0")}`;
}

// Map game coordinates (x forward, y left) into three.js world (x, up, z).
function toWorld(x: number, y: number, yOffset = 0): THREE.Vector3 {
  return new THREE.Vector3(x, yOffset, -y);
}

function buildRoad(scene: THREE.Scene) {
  const pts = TRACK.points;
  const n = pts.length;
  const hw = TRACK.halfWidth;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const l = toWorld(p.x + p.nx * hw, p.y + p.ny * hw, 0.02);
    const r = toWorld(p.x - p.nx * hw, p.y - p.ny * hw, 0.02);
    positions.push(l.x, l.y, l.z, r.x, r.y, r.z);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = ((i + 1) % n) * 2;
    const d = ((i + 1) % n) * 2 + 1;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const road = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.92, metalness: 0 }),
  );
  scene.add(road);

  // Dashed center line.
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f2 });
  for (let i = 0; i < n; i += 6) {
    const p = pts[i];
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.02, 0.22), dashMat);
    dash.position.copy(toWorld(p.x, p.y, 0.03));
    dash.rotation.y = Math.atan2(-p.ty, p.tx);
    scene.add(dash);
  }

  // Start / finish line across the road at index 0.
  const s = pts[0];
  const startMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const line = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, hw * 2), startMat);
  line.position.copy(toWorld(s.x, s.y, 0.04));
  line.rotation.y = Math.atan2(-s.ty, s.tx);
  // Box width axis is local Z; rotate so it spans the road (normal direction).
  line.rotation.y += Math.PI / 2;
  scene.add(line);
}

function buildCar(): THREE.Group {
  const car = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.35, metalness: 0.4 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 0.2, metalness: 0.2 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.7, 1.8), bodyMat);
  body.position.y = 0.6;
  car.add(body);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.6, 1.5), cabinMat);
  cabin.position.set(-0.2, 1.2, 0);
  car.add(cabin);

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 18);
  wheelGeo.rotateX(Math.PI / 2);
  const wheelPos: [number, number][] = [
    [1.3, 0.9],
    [1.3, -0.9],
    [-1.3, 0.9],
    [-1.3, -0.9],
  ];
  for (const [x, z] of wheelPos) {
    const w = new THREE.Mesh(wheelGeo, tireMat);
    w.position.set(x, 0.36, z);
    car.add(w);
  }
  return car;
}

export default function DrivingGame() {
  const mountRef = useRef<HTMLDivElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const lapRef = useRef<HTMLSpanElement>(null);
  const bestRef = useRef<HTMLSpanElement>(null);
  const lastRef = useRef<HTMLSpanElement>(null);
  const offRef = useRef<HTMLSpanElement>(null);
  const [nameInput, setNameInput] = useState("");
  const nameRef = useRef("");
  const [lapStatus, setLapStatus] = useState<LapStatus>({ kind: "idle", text: "" });
  const submitRef = useRef<(ms: number) => void>(() => {});

  // Load saved driver name.
  useEffect(() => {
    const saved = window.localStorage.getItem(NAME_KEY) ?? "";
    setNameInput(saved);
    nameRef.current = saved;
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // Renderer & scene.
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9ec9ea);
    scene.fog = new THREE.Fog(0x9ec9ea, 250, 900);

    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x445533, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(120, 200, 60);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -300;
    sun.shadow.camera.right = 300;
    sun.shadow.camera.top = 300;
    sun.shadow.camera.bottom = -300;
    scene.add(sun);

    // Grass ground.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(2000, 2000),
      new THREE.MeshStandardMaterial({ color: 0x4f8a3c, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    buildRoad(scene);

    const car = buildCar();
    car.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    scene.add(car);

    // Input.
    const keys: Record<string, boolean> = {};
    const onDown = (e: KeyboardEvent) => {
      keys[e.code] = true;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
      if (e.code === "KeyR") reset();
    };
    const onUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);

    // Game state.
    let state: VehicleState = createState(TRACK.points[0].x, TRACK.points[0].y, TRACK.startHeading);
    let idx = 0;
    let lapStart: number | null = null;
    let passedHalf = false;
    let best: number | null = null;
    let lastLapMs: number | null = null;
    let lapCount = 0;
    let timeNow = 0;

    function reset() {
      state = createState(TRACK.points[0].x, TRACK.points[0].y, TRACK.startHeading);
      idx = 0;
      lapStart = null;
      passedHalf = false;
      lapCount = 0;
      lastLapMs = null;
    }

    const n = TRACK.points.length;

    function step(dt: number) {
      const controls: Controls = {
        throttle: keys["KeyW"] || keys["ArrowUp"] ? 1 : 0,
        brake: keys["KeyS"] || keys["ArrowDown"] ? 1 : 0,
        steer: (keys["KeyA"] || keys["ArrowLeft"] ? 1 : 0) - (keys["KeyD"] || keys["ArrowRight"] ? 1 : 0),
        handbrake: !!keys["Space"],
      };

      const near = nearestOnTrack(TRACK, state.x, state.y, idx);
      const onRoad = Math.abs(near.lateral) <= TRACK.halfWidth && near.distance < TRACK.halfWidth + 1;
      const mu = onRoad ? 1 : OFFTRACK_MU;
      state = stepVehicle(state, controls, CAR, dt, mu);
      timeNow += dt;
    }

    function updateLap(nowMs: number, speed: number) {
      const near = nearestOnTrack(TRACK, state.x, state.y, idx);
      const prev = idx;
      idx = near.index;

      if (lapStart === null && speed > 1) lapStart = nowMs;

      if (idx > n * 0.45 && idx < n * 0.55) passedHalf = true;

      // Forward crossing of the start line.
      if (prev > n * 0.8 && idx < n * 0.2 && lapStart !== null && passedHalf) {
        const lapMs = nowMs - lapStart;
        lastLapMs = lapMs;
        lapCount += 1;
        if (best === null || lapMs < best) {
          best = lapMs;
          submitRef.current(lapMs);
        }
        lapStart = nowMs;
        passedHalf = false;
      }
    }

    function resize() {
      const w = mount!.clientWidth;
      const h = mount!.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    resize();
    window.addEventListener("resize", resize);

    // Main loop.
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let uiTimer = 0;
    const camPos = new THREE.Vector3();
    const camTarget = new THREE.Vector3();
    const forward = new THREE.Vector3();

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      const frameDt = Math.min((now - last) / 1000, 0.05);
      last = now;
      acc += frameDt;
      while (acc >= PHYSICS_DT) {
        step(PHYSICS_DT);
        acc -= PHYSICS_DT;
      }

      const speed = Math.hypot(state.vx, state.vy);
      updateLap(timeNow * 1000, speed);

      // Car pose.
      const pos = toWorld(state.x, state.y, 0);
      car.position.copy(pos);
      car.rotation.y = state.heading;
      // Visual wheel steer for front wheels.
      car.children.forEach((child) => {
        const c = child as THREE.Mesh;
        if (c.geometry instanceof THREE.CylinderGeometry && c.position.x > 0) {
          c.rotation.set(0, state.steer, 0);
        }
      });

      // Chase camera.
      forward.set(Math.cos(state.heading), 0, -Math.sin(state.heading));
      camTarget.copy(pos).add(new THREE.Vector3(0, 1.2, 0));
      camPos.copy(pos).addScaledVector(forward, -10).add(new THREE.Vector3(0, 4.2, 0));
      camera.position.lerp(camPos, 0.12);
      camera.lookAt(camTarget);

      renderer.render(scene, camera);

      // HUD (DOM updates, not React state, for smoothness).
      uiTimer += frameDt;
      if (uiTimer > 0.1) {
        uiTimer = 0;
        const kmh = speed * 3.6;
        if (speedRef.current) speedRef.current.textContent = `${Math.round(kmh)}`;
        if (lapRef.current) lapRef.current.textContent = `${lapCount + 1}`;
        if (lastRef.current) lastRef.current.textContent = lastLapMs === null ? "--:--.---" : formatTime(lastLapMs);
        if (bestRef.current) bestRef.current.textContent = best === null ? "--:--.---" : formatTime(best);
        if (offRef.current) {
          const offRoad = !(Math.abs(nearestOnTrack(TRACK, state.x, state.y, idx).lateral) <= TRACK.halfWidth);
          offRef.current.textContent = offRoad ? "OFF TRACK" : "";
        }
      }
    }
    raf = requestAnimationFrame(frame);

    // Submit best lap to the leaderboard API.
    submitRef.current = async (ms: number) => {
      const name = (nameRef.current || "Driver").trim().slice(0, 24) || "Driver";
      setLapStatus({ kind: "idle", text: "Submitting best lap…" });
      try {
        const res = await fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, car: CAR_NAME, track: TRACK_NAME, timeMs: Math.round(ms) }),
        });
        if (!res.ok) throw new Error("Server rejected the lap");
        setLapStatus({ kind: "ok", text: `Saved ${formatTime(ms)} to the leaderboard` });
      } catch {
        setLapStatus({ kind: "err", text: "Could not save lap (leaderboard offline)" });
      }
    };

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("resize", resize);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  function saveName(v: string) {
    setNameInput(v);
    nameRef.current = v;
    window.localStorage.setItem(NAME_KEY, v);
  }

  return (
    <div className="game-wrap">
      <div ref={mountRef} className="game-canvas" tabIndex={0} />

      <div className="hud hud-top-left">
        <div className="hud-speed">
          <span ref={speedRef}>0</span>
          <small>km/h</small>
        </div>
        <div className="hud-row">
          <span>Lap</span>
          <span ref={lapRef}>1</span>
        </div>
        <div className="hud-row">
          <span>Last</span>
          <span ref={lastRef}>--:--.---</span>
        </div>
        <div className="hud-row">
          <span>Best</span>
          <span ref={bestRef}>--:--.---</span>
        </div>
        <span className="hud-warn" ref={offRef} style={{ display: "block" }} />
      </div>

      <div className="hud hud-top-right">
        <div className="hud-title">{TRACK_NAME}</div>
        <label className="hud-label" htmlFor="driver">
          Driver name (for leaderboard)
        </label>
        <input
          id="driver"
          className="hud-input"
          value={nameInput}
          maxLength={24}
          onChange={(e) => saveName(e.target.value)}
          placeholder="Driver"
        />
        {lapStatus.text ? <div className={`hud-status ${lapStatus.kind}`}>{lapStatus.text}</div> : null}
        <a className="hud-link" href="/leaderboard">
          View leaderboard →
        </a>
      </div>

      <div className="hud hud-bottom">
        <span>W / ↑ throttle</span>
        <span>S / ↓ brake</span>
        <span>A D / ← → steer</span>
        <span>Space handbrake</span>
        <span>R reset</span>
      </div>
    </div>
  );
}
