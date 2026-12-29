"use client";

import { useCallback, useEffect, useRef } from "react";
import * as THREE from "three";
import Dashboard from "@/components/Dashboard";
import Minimap from "@/components/Minimap";
import Overlays from "@/components/Overlays";
import Panels from "@/components/Panels";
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
import { createMissionSystem, missionById, missionStart } from "@/game/missions";
import { createEnvironment } from "@/game/environment";
import { CameraDirector } from "@/game/camera";
import { buildCarView } from "@/game/vehicleModel";
import { createSound, type Sound } from "@/game/audio";
import { InputManager, type InputAction } from "@/game/input";
import { createTelemetry, gameStore, type Telemetry } from "@/game/state";
import { createSkidMarks } from "@/game/skidmarks";
import { createTyreSmoke } from "@/game/tyreSmoke";
import { createGateMarker } from "@/game/gateMarker";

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
  const actions = useRef<{
    reset: () => void;
    pause: (v?: boolean) => void;
    camera: () => void;
    start: () => void;
    startMission: (id: string) => void;
    stopMission: () => void;
    restartMission: () => void;
  }>({
    reset: () => {},
    pause: () => {},
    camera: () => {},
    start: () => {},
    startMission: () => {},
    stopMission: () => {},
    restartMission: () => {},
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
    const car = buildCarView({ onReady: () => gameStore.set({ ready: true }) });
    car.applySetup(gameStore.get().setup);
    env.scene.add(car.group);
    const skids = createSkidMarks(4200);
    env.scene.add(skids.mesh);
    const smoke = createTyreSmoke();
    env.scene.add(smoke.mesh);
    const gateMarker = createGateMarker();
    env.scene.add(gateMarker.group);
    const director = new CameraDirector(camera);
    director.setMode(initial.camera);

    // ---------- state ----------
    let state: VehicleState = createState(SPAWN.x, SPAWN.y, SPAWN.heading);
    // Physics runs at a fixed rate; the pose handed to the renderer is interpolated so
    // motion stays smooth at any refresh rate.
    const render: VehicleState = createState(SPAWN.x, SPAWN.y, SPAWN.heading);
    let prevX = state.x;
    let prevY = state.y;
    let prevHeading = state.heading;
    const missions = createMissionSystem();
    let lastSetup = gameStore.get().setup;
    let lastMissionStatus: string = missions.runtime.status;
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

    gameStore.set({ records: { ...missions.records } });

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
      const s0 = gameStore.get();
      if (s0.mission && s0.mission !== "free") {
        startMission(s0.mission);
        return;
      }
      missions.start("free");
      gameStore.set({ started: true, paused: false, missionStatus: "running", missionResult: null });
      ensureAudio();
      director.snap();
    };
    const placeAt = (pose: { x: number; y: number; heading: number }) => {
      state = createState(pose.x, pose.y, pose.heading);
      prevX = pose.x;
      prevY = pose.y;
      prevHeading = pose.heading;
      reversing = false;
      damage = 0;
      car.repair();
      shake = 0;
      director.snap();
      skids.reset();
      car.group.position.set(pose.x, 0, -pose.y);
      car.group.rotation.y = pose.heading;
      gameStore.set({ indicator: 0 });
    };
    const reset = () => {
      if (missions.runtime.status === "running" && missions.runtime.id !== "free") {
        missions.restart();
        placeAt(missionStart(missions.runtime.id));
      } else {
        placeAt(nearestRoadPose(state.x, state.y));
      }
      damage = 0;
      odometer = 0;
    };
    const startMission = (id: string) => {
      missions.start(id as never);
      gameStore.set({ mission: id, missionStatus: "running", missionResult: null, panel: "none" });
      placeAt(missionStart(id as never));
      damage = 0;
      odometer = 0;
      gameStore.set({ started: true, paused: false });
      ensureAudio();
    };
    const stopMission = () => {
      missions.stop();
      lastMissionStatus = missions.runtime.status;
      gameStore.set({ mission: "free", missionStatus: "idle", missionResult: null });
    };
    const restartMission = () => {
      const id = missions.runtime.id;
      missions.restart();
      placeAt(missionStart(id));
      damage = 0;
      odometer = 0;
      gameStore.set({ missionStatus: "running", missionResult: null });
    };
    // Panels pause the sim; closing returns to whatever the player was doing.
    let panelWasRunning = false;
    const togglePanel = (panel: "garage" | "missions") => {
      const s0 = gameStore.get();
      if (s0.panel === panel) {
        gameStore.set({ panel: "none", paused: !panelWasRunning });
        return;
      }
      if (s0.panel === "none") panelWasRunning = s0.started && !s0.paused;
      gameStore.set({ panel, paused: true });
    };
    const closePanel = () => {
      const s0 = gameStore.get();
      if (s0.panel === "none") return;
      gameStore.set({ panel: "none", paused: s0.started ? !panelWasRunning : s0.paused });
    };
    const cameraAction = () => {
      const mode = director.cycle();
      gameStore.set({ camera: mode });
    };
    actions.current = { reset, pause, camera: cameraAction, start, startMission, stopMission, restartMission };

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
        case "garage":
          togglePanel("garage");
          break;
        case "missions":
          togglePanel("missions");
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

    let renderScale = 1;
    const pixelCap = () => (quality === "low" ? 1 : quality === "medium" ? 1.4 : 1.75);
    const applyPixelRatio = () => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap()) * renderScale);
    };
    const applyRendererQuality = (q: typeof quality) => {
      renderScale = 1;
      applyPixelRatio();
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
    let scaleTimer = 0;
    let frameAvg = 1 / 60;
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

      // Adaptive resolution: hold the frame budget by trading pixels, never the physics.
      frameAvg += (frameDt - frameAvg) * 0.06;
      if (s.autoQuality) {
        scaleTimer += frameDt;
        if (scaleTimer > 2) {
          scaleTimer = 0;
          if (frameAvg > 0.026 && renderScale > 0.6) {
            renderScale = Math.max(0.6, renderScale - 0.12);
            applyPixelRatio();
          } else if (frameAvg < 0.015 && renderScale < 1) {
            renderScale = Math.min(1, renderScale + 0.08);
            applyPixelRatio();
          }
        }
      }

      // A menu panel behaves like a pause for the simulation but keeps rendering.
      const blocked = s.paused || s.panel !== "none";
      const speed = Math.hypot(state.vx, state.vy);
      input.update(frameDt, speed);
      const drive = input.read();

      if (s.setup !== lastSetup) {
        lastSetup = s.setup;
        car.applySetup(s.setup);
      }

      // Any driving input (keyboard or touch) starts the session.
      if (!gameStore.get().started && (drive.throttle > 0 || drive.brake > 0 || Math.abs(drive.steer) > 0.02)) {
        gameStore.set({ started: true, paused: false });
        ensureAudio();
      }

      if (s.started && !blocked) {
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

        const tuning = {
          power: 1 + 0.12 * s.setup.engine,
          grip: 1 + 0.045 * s.setup.tyres,
          brakes: 1 + 0.09 * s.setup.brakes,
        };
        acc += frameDt;
        let steps = 0;
        let impact = 0;
        // Velocity change from the strongest contact this frame: it points away from where the
        // car was hit, which is where the dent goes.
        let hitX = 0;
        let hitY = 0;
        while (acc >= PHYS_DT && steps < MAX_STEPS) {
          prevX = state.x;
          prevY = state.y;
          prevHeading = state.heading;
          state = stepVehicle(state, controls, PHYS_DT, gripAt, tuning, damage);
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
        // Interpolated render pose: one physics step behind, blended by the leftover time.
        const alpha = steps > 0 ? Math.min(1, Math.max(0, acc / PHYS_DT)) : 1;
        let dh = (state.heading - prevHeading) % (Math.PI * 2);
        if (dh > Math.PI) dh -= Math.PI * 2;
        if (dh < -Math.PI) dh += Math.PI * 2;
        render.x = prevX + (state.x - prevX) * alpha;
        render.y = prevY + (state.y - prevY) * alpha;
        render.heading = prevHeading + dh * alpha;
        render.vx = state.vx;
        render.vy = state.vy;
        render.yawRate = state.yawRate;
        render.steer = state.steer;
        render.omega = state.omega;
        render.gear = state.gear;
        render.rpm = state.rpm;
        render.pitchAcc = state.pitchAcc;
        render.rollAcc = state.rollAcc;
        render.ax = state.ax;
        render.ay = state.ay;
        render.fz = state.fz;
        render.slipAngle = state.slipAngle;
        render.slipRatio = state.slipRatio;
        render.skid = state.skid;
        render.surfaceMu = state.surfaceMu;

        // Missions score from the simulation state, not the render pose.
        missions.update(state, frameDt);
        if (missions.runtime.status !== lastMissionStatus) {
          lastMissionStatus = missions.runtime.status;
          gameStore.set({
            missionStatus: missions.runtime.status,
            missionResult: missions.runtime.result,
            records: { ...missions.records },
          });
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
        smoke.update(render, frameDt, camera.position.x, camera.position.y, camera.position.z);
        // A damaged shell transmits a little vibration at speed.
        shake = Math.max(shake, Math.min(0.02, damage * 0.03 * Math.min(1, speed / 30)));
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
      car.group.position.set(render.x, 0, -render.y);
      car.group.rotation.y = render.heading;
      const headlights =
        s.headlights === "on" || (s.headlights === "auto" && env.wantsHeadlights());
      car.update(render, frameDt, {
        cameraMode: director.mode,
        brake: s.paused ? 0 : drive.brake,
        headlights,
        indicator: s.indicator,
        hazards: false,
        reversing,
        damage,
        lowQuality: quality === "low",
      });

      gateMarker.update(missions.nextGate(), world.time);

      // ---------- environment ----------
      env.update(frameDt, camera, car.group.position, world.time);
      env.updateTraffic();
      director.update(frameDt, render, { blocked: pointBlocked, shake, paused: blocked });
      if (s.panel === "garage") {
        // Slow turntable so paint, rims and tint are visible while they change. The look
        // point is shifted left so the car sits clear of the docked panel.
        const ang = world.time * 0.42;
        const radius = 7.5;
        const carZ = -render.y;
        const cx = render.x + Math.cos(ang) * radius;
        const cz = carZ + Math.sin(ang) * radius;
        const fx = -Math.cos(ang);
        const fz = -Math.sin(ang);
        const rx = -fz;
        const rz = fx;
        camera.position.set(cx, 2.25, cz);
        camera.lookAt(render.x - rx * 1.15, 0.78, carZ - rz * 1.15);
        if (camera.fov !== 46) {
          camera.fov = 46;
          camera.updateProjectionMatrix();
        }
      }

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

      // ---------- mission strip ----------
      const mr = missions.runtime;
      const def = missionById(mr.id);
      t.missionName = def.name;
      t.armed = mr.status === "running";
      t.missionTime = def.time > 0 ? Math.max(0, def.time - mr.elapsed) : -1;
      t.missionElapsed = mr.elapsed;
      t.gates = mr.gates.length ? `${Math.min(mr.gatesPassed, mr.gates.length)} / ${mr.gates.length}` : "";
      t.score = mr.score;
      const gate = missions.nextGate();
      const toGate = gate ? Math.round(Math.hypot(gate.x - state.x, gate.y - state.y)) : 0;
      if (mr.status !== "running") t.objective = def.blurb;
      else if (mr.id === "speed") t.objective = `${Math.round(mr.score)} / ${def.target} km/h`;
      else if (mr.id === "drift") t.objective = `${Math.round(mr.score)} / ${def.target} pts`;
      else if (mr.id === "parking") t.objective = gate ? `Bay ${toGate} m` : "Back into the bay and hold still";
      else if (mr.id === "free") t.objective = "Explore the coast — no clock";
      else t.objective = `Gate ${Math.min(mr.gatesPassed + 1, mr.gates.length)} of ${mr.gates.length} · ${toGate} m`;
      t.gateActive = !!gate;
      t.gateX = gate?.x ?? 0;
      t.gateY = gate?.y ?? 0;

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
      actions.current = {
        reset: () => {},
        pause: () => {},
        camera: () => {},
        start: () => {},
        startMission: () => {},
        stopMission: () => {},
        restartMission: () => {},
      };
      car.dispose();
      skids.dispose();
      smoke.dispose();
      gateMarker.dispose();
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
      <div className="rotate-hint">
        <span className="rotate-icon" />
        Rotate your device
        <small>Landscape gives you the full cockpit.</small>
      </div>
      <Panels
        onStartMission={(id) => actions.current.startMission(id)}
        onStopMission={() => actions.current.stopMission()}
        onRestartMission={() => actions.current.restartMission()}
        onClose={() => gameStore.set({ panel: "none" })}
      />
    </div>
  );
}
