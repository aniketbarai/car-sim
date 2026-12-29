"use client";

import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import Dashboard from "@/components/Dashboard";
import Minimap from "@/components/Minimap";
import Overlays from "@/components/Overlays";
import TouchControls from "@/components/TouchControls";
import { CAR, createState, stepVehicle, type Controls, type VehicleState } from "@/game/vehicle";
import {
  SPAWN,
  areaAt,
  collideStatic,
  nearestRoadPose,
  pointBlocked,
  surfaceAt,
} from "@/game/world";
import { collideTraffic, createTraffic, stepTraffic } from "@/game/traffic";
import { createEnvironment } from "@/game/environment";
import { CameraDirector } from "@/game/camera";
import { buildCarView } from "@/game/vehicleModel";
import { createSound, type Sound } from "@/game/audio";
import { InputManager, type InputAction } from "@/game/input";
import { createTelemetry, gameStore, type Telemetry } from "@/game/state";
import { createSkidMarks } from "@/game/skidmarks";

const PHYS_DT = 1 / 240; // fixed physics step
const gripAt = (x: number, y: number) => surfaceAt(x, y).mu;
const MAX_STEPS = 10;

const SURFACE_LABEL: Record<string, string> = {
  asphalt: "Asphalt",
  paving: "Paving",
  grass: "Grass",
  sand: "Sand",
  rock: "Rock",
  water: "Water",
};

const SURFACE_ROUGHNESS: Record<string, number> = {
  asphalt: 0.08,
  paving: 0.35,
  grass: 0.65,
  sand: 0.95,
  rock: 0.6,
  water: 1,
};

export default function DrivingGame() {
  const mountRef = useRef<HTMLDivElement>(null);
  const telemetry = useRef<Telemetry>(createTelemetry(96));
  const inputRef = useRef<InputManager | null>(null);
  const actions = useRef<{ reset: () => void; pause: (v?: boolean) => void; camera: () => void; start: () => void }>({
    reset: () => {},
    pause: () => {},
    camera: () => {},
    start: () => {},
  });

  const onStart = useCallback(() => {
    actions.current.start();
  }, []);
  const onReset = useCallback(() => {
    actions.current.reset();
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const initial = gameStore.get();

    // ---------- renderer ----------
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, initial.quality === "low" ? 1 : 1.75));
    renderer.shadowMap.enabled = initial.quality !== "low";
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x0a141c, 1);
    const canvas = renderer.domElement;
    canvas.className = "game-canvas-el";
    mount.appendChild(canvas);

    const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 4200);

    // ---------- world ----------
    const world = createTraffic(window.innerWidth < 900 ? 46 : 70, window.innerWidth < 900 ? 240 : 560);
    const env = createEnvironment(world, {
      quality: initial.quality,
      timeOfDay: initial.timeOfDay,
      renderer,
    });
    const car = buildCarView();
    env.scene.add(car.group);
    const skids = createSkidMarks(4200);
    env.scene.add(skids.mesh);
    const director = new CameraDirector(camera);
    director.setMode(initial.camera);

    // ---------- state ----------
    let state: VehicleState = createState(SPAWN.x, SPAWN.y, SPAWN.heading);
    let reversing = false;
    let odometer = 0;
    let damage = 0;
    let dentCooldown = 0;
    let shake = 0;
    let quality = initial.quality;
    let timeOfDay = initial.timeOfDay;
    let disposed = false;

    // ---------- audio ----------
    let sound: Sound | null = null;
    let audioFailed = false;
    const ensureAudio = () => {
      if (sound || audioFailed) {
        sound?.resume();
        return;
      }
      try {
        sound = createSound();
        sound?.resume();
      } catch (err) {
        audioFailed = true;
        console.warn("Audio unavailable", err);
      }
    };

    // ---------- actions ----------
    const pause = (v?: boolean) => {
      const next = v ?? !gameStore.get().paused;
      gameStore.set({ paused: next });
      if (sound) {
        if (next) sound.silence();
        else sound.resume();
      }
    };
    const start = () => {
      gameStore.set({ started: true, paused: false });
      ensureAudio();
      director.snap();
    };
    const reset = () => {
      const pose = nearestRoadPose(state.x, state.y);
      state = createState(pose.x, pose.y, pose.heading);
      reversing = false;
      damage = 0;
      car.repair();
      shake = 0;
      odometer = 0;
      director.snap();
      skids.reset();
      gameStore.set({ indicator: 0 });
    };
    const cameraAction = () => {
      const mode = director.cycle();
      gameStore.set({ camera: mode });
    };
    actions.current = { reset, pause, camera: cameraAction, start };

    const handleAction = (action: InputAction) => {
      ensureAudio();
      const s = gameStore.get();
      if (!s.started && action !== "mute" && action !== "pause") {
        gameStore.set({ started: true, paused: false });
        ensureAudio();
      }
      switch (action) {
        case "pause":
          pause();
          break;
        case "reset":
          reset();
          break;
        case "camera":
          cameraAction();
          break;
        case "assists":
          gameStore.set({ assists: !s.assists });
          break;
        case "gearbox":
          gameStore.set({ transmission: s.transmission === "auto" ? "manual" : "auto" });
          break;
        case "mute":
          gameStore.set({ muted: !s.muted });
          break;
        case "unit":
          gameStore.set({ units: s.units === "kmh" ? "mph" : "kmh" });
          break;
        case "hud":
          gameStore.set({ hud: !s.hud });
          break;
        case "guide":
          gameStore.set({ guide: !s.guide });
          break;
        case "indicatorLeft":
          gameStore.set({ indicator: s.indicator === -1 ? 0 : -1 });
          break;
        case "indicatorRight":
          gameStore.set({ indicator: s.indicator === 1 ? 0 : 1 });
          break;
        case "headlights":
          gameStore.set({
            headlights: s.headlights === "auto" ? "on" : s.headlights === "on" ? "off" : "auto",
          });
          break;
        case "limiter": {
          const order = [0, 120, 160, 200];
          const next = order[(order.indexOf(s.limiter) + 1) % order.length];
          gameStore.set({ limiter: next });
          break;
        }
      }
    };

    const input = new InputManager({
      onAction: handleAction,
      onFirstInput: ensureAudio,
      onShift: (dir) => input.pressShift(dir),
    });
    inputRef.current = input;
    input.attach();

    // ---------- sizing ----------
    const resize = () => {
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      renderer.setSize(w, h, false);
      env.resize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener("resize", resize);

    const applyRendererQuality = (q: typeof quality) => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === "low" ? 1 : q === "medium" ? 1.4 : 1.75));
      const shadows = q !== "low";
      if (renderer.shadowMap.enabled !== shadows) {
        renderer.shadowMap.enabled = shadows;
        env.scene.traverse((o) => {
          const mesh = o as THREE.Mesh;
          const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
          if (Array.isArray(mat)) mat.forEach((m) => (m.needsUpdate = true));
          else if (mat) mat.needsUpdate = true;
        });
      }
      resize();
    };

    // ---------- loop ----------
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let hudTimer = 0;
    let blinkClock = 0;
    let prevIndicator = 0;
    let lastGear = 1;
    let sail = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const frameDt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const s = gameStore.get();

      if (s.quality !== quality) {
        quality = s.quality;
        env.setQuality(quality);
        applyRendererQuality(quality);
      }
      if (s.timeOfDay !== timeOfDay) {
        timeOfDay = s.timeOfDay;
        env.setTimeOfDay(timeOfDay);
      }
      if (s.camera !== director.mode) director.setMode(s.camera);

      const speed = Math.hypot(state.vx, state.vy);
      input.update(frameDt, speed);
      const drive = input.read();

      // Any driving input (keyboard or touch) starts the session.
      if (!gameStore.get().started && (drive.throttle > 0 || drive.brake > 0 || Math.abs(drive.steer) > 0.02)) {
        gameStore.set({ started: true, paused: false });
        ensureAudio();
      }

      if (s.started && !s.paused) {
        // Holding the brake at a standstill selects reverse; in reverse the pedals swap.
        if (speed < 0.8) {
          if (drive.brake > 0.1 && drive.throttle < 0.1) reversing = true;
          else if (drive.throttle > 0.1 && drive.brake < 0.1) reversing = false;
        }
        let throttle = drive.throttle;
        let brake = drive.brake;
        if (reversing) {
          const t = throttle;
          throttle = brake;
          brake = t;
        }
        const controls: Controls = {
          throttle,
          brake,
          steer: drive.steer,
          handbrake: drive.handbrake,
          autoShift: s.transmission === "auto",
          tractionControl: s.assists,
          shift: drive.shift,
          reverse: reversing,
          speedLimit: s.limiter > 0 ? s.limiter / 3.6 : 0,
        };

        acc += frameDt;
        let steps = 0;
        let impact = 0;
        // Velocity change from the strongest contact this frame: it points away from where the
        // car was hit, which is where the dent goes.
        let hitX = 0;
        let hitY = 0;
        while (acc >= PHYS_DT && steps < MAX_STEPS) {
          state = stepVehicle(state, controls, PHYS_DT, gripAt);
          const vx0 = state.vx;
          const vy0 = state.vy;
          const contact = Math.max(
            collideStatic(state, CAR.mass, CAR.yawInertia),
            collideTraffic(world, state, CAR.mass, CAR.yawInertia),
          );
          if (contact > impact) {
            impact = contact;
            hitX = state.vx - vx0;
            hitY = state.vy - vy0;
          }
          odometer += Math.hypot(state.vx, state.vy) * PHYS_DT;
          acc -= PHYS_DT;
          steps++;
        }
        if (steps >= MAX_STEPS) acc = 0;
        if (impact > 1.5) {
          shake = Math.min(0.9, shake + impact * 0.06);
          damage = Math.min(1, damage + impact * 0.004);
          sound?.crash(impact);
          const len = Math.hypot(hitX, hitY);
          if (dentCooldown <= 0 && len > 1e-4) {
            // Contact is on the side opposite the push. Car space: x forward, z right (vy is left-positive).
            car.dent(new THREE.Vector2(-hitX / len, hitY / len), Math.min(0.05, impact * 0.005));
            dentCooldown = 0.15;
          }
        }
        dentCooldown = Math.max(0, dentCooldown - frameDt);
        stepTraffic(world, state, frameDt);
        skids.update(state);
        if (state.gear !== lastGear && speed > 2) {
          sound?.shift();
          lastGear = state.gear;
        }

        // Indicator tick.
        if (s.indicator !== prevIndicator) {
          prevIndicator = s.indicator;
          blinkClock = 0;
        }
        if (s.indicator !== 0) {
          blinkClock += frameDt;
          if (blinkClock > 0.55) {
            blinkClock = 0;
            sound?.tick();
          }
        }
      }

      shake *= Math.exp(-frameDt * 5);

      // ---------- car pose ----------
      car.group.position.set(state.x, 0, -state.y);
      car.group.rotation.y = state.heading;
      const headlights =
        s.headlights === "on" || (s.headlights === "auto" && env.wantsHeadlights());
      car.update(state, frameDt, {
        cameraMode: director.mode,
        brake: s.paused ? 0 : drive.brake,
        headlights,
        indicator: s.indicator,
        hazards: false,
        reversing,
        damage,
        lowQuality: quality === "low",
      });

      // ---------- environment ----------
      env.update(frameDt, camera, car.group.position, world.time);
      env.updateTraffic();
      director.update(frameDt, state, { blocked: pointBlocked, shake, paused: s.paused });

      // ---------- audio ----------
      const surf = surfaceAt(state.x, state.y);
      const roughness = SURFACE_ROUGHNESS[surf.kind] ?? 0.2;
      if (sound) {
        sound.horn(!s.paused && input.hornHeld);
        if (s.paused) sound.silence();
        else {
          let nearest = Infinity;
          for (const c of world.cars) nearest = Math.min(nearest, Math.hypot(c.x - state.x, c.y - state.y));
          for (const l of world.loopers) nearest = Math.min(nearest, Math.hypot(l.x - state.x, l.y - state.y));
          const shoreY = Math.abs(state.x) < 150 ? -412 : -470;
          const coast = Math.max(0, Math.min(1, 1 - Math.abs(state.y - shoreY) / 170));
          const slip = Math.max(
            ...state.slipAngle.map((v) => Math.abs(v) - 0.1),
            ...state.slipRatio.map((v) => (Math.abs(v) - 0.2) * 0.4),
            0,
          );
          sound.update({
            rpm: state.rpm,
            throttle: drive.throttle,
            speed,
            slide: Math.min(1, slip * 5),
            rough: roughness,
            traffic: Math.max(0, 1 - nearest / 45),
            coast,
            volume: s.volume,
            muted: s.muted,
          });
        }
      }

      // ---------- telemetry (read by the HUD's own animation frames) ----------
      const t = telemetry.current;
      t.speed = speed;
      t.rpm = state.rpm;
      t.gear = state.gear;
      t.throttle = drive.throttle;
      t.brake = drive.brake;
      t.steer = drive.steer;
      t.handbrake = drive.handbrake;
      t.abs = s.assists && s.started && !s.paused && drive.brake > 0.15 && speed > 3 && state.slipRatio.some((k) => k < -0.1);
      t.tc = s.assists;
      t.headlights = headlights;
      t.engine = true;
      t.slip = state.skid.some(Boolean) && speed > 3;
      t.damaged = damage;
      t.x = state.x;
      t.y = state.y;
      t.heading = state.heading;
      t.gearbox = s.transmission === "auto" ? "AUTO" : "MANUAL";
      t.camera = director.mode;
      t.indicator = s.indicator;
      t.limiter = s.limiter > 0;
      t.paused = s.paused;
      let dots = 0;
      for (const c of world.cars) {
        if (dots >= t.dots.length) break;
        const d = t.dots[dots++];
        d.x = c.x;
        d.y = c.y;
        d.heading = c.heading;
      }
      for (const l of world.loopers) {
        if (dots >= t.dots.length) break;
        const d = t.dots[dots++];
        d.x = l.x;
        d.y = l.y;
        d.heading = l.heading;
      }
      t.dotCount = dots;

      hudTimer += frameDt;
      if (hudTimer > 0.12) {
        hudTimer = 0;
        t.tripKm = odometer / 1000;
        t.area = areaAt(state.x, state.y);
        t.surface = SURFACE_LABEL[surfaceAt(state.x, state.y).kind] ?? "Asphalt";
      }

      sail += frameDt;
      env.render(camera);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      input.detach();
      inputRef.current = null;
      sound?.close();
      actions.current = { reset: () => {}, pause: () => {}, camera: () => {}, start: () => {} };
      car.dispose();
      skids.dispose();
      env.dispose();
      renderer.dispose();
      canvas.remove();
      void disposed;
      void sail;
    };
  }, []);

  return (
    <div className="game-wrap">
      <div ref={mountRef} className="game-stage" tabIndex={0} />
      <Dashboard telemetry={telemetry} />
      <Minimap telemetry={telemetry} />
      <TouchControls
        inputRef={inputRef}
        onCamera={() => actions.current.camera()}
        onPause={() => actions.current.pause()}
      />
      <Overlays onStart={onStart} onReset={onReset} />
    </div>
  );
}
