"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildCar, loadCarModel } from "@/game/carModel";
import { BLOCK, CITY, ROADS, ROAD_HALF, collideStatic, insideBuilding, surfaceMuAt } from "@/game/city";
import { buildCity } from "@/game/cityScene";
import { collideTraffic, createTraffic, stepTraffic } from "@/game/traffic";
import { CAR, createState, stepVehicle, type Controls, type VehicleState } from "@/game/vehicle";

const PHYS_DT = 1 / 480; // physics step (s)
const SKID_MAX = 6000; // skid mark segments kept in the pool
// Start in the left lane of the central road, facing east.
const SPAWN = { x: 30, y: 3.5, heading: 0 };
const MAP_SPAN = 220; // metres shown across the minimap

// Map game coordinates (x forward, y left) into three.js world (x, up, z).
function toWorld(x: number, y: number, yOffset = 0): THREE.Vector3 {
  return new THREE.Vector3(x, yOffset, -y);
}

export default function DrivingGame() {
  const mountRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<Record<string, HTMLElement | null>>({});
  const [paused, setPaused] = useState(false);
  const [started, setStarted] = useState(false);
  const [settings, setSettings] = useState({ tc: true, auto: true, cockpit: false, muted: false });
  const settingsRef = useRef(settings);
  const pausedRef = useRef(false);
  const toggleRef = useRef<(k: "pause" | "reset" | "tc" | "gear" | "cockpit" | "mute") => void>(() => {});

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    // ---------- renderer and scene ----------
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 2000);

    scene.add(new THREE.HemisphereLight(0xddeeff, 0x3d5a2a, 0.9));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.0);
    sun.position.set(120, 220, 80);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -90;
    sc.right = 90;
    sc.top = 90;
    sc.bottom = -90;
    sc.near = 10;
    sc.far = 500;
    sun.shadow.bias = -0.0008;
    scene.add(sun);
    scene.add(sun.target);

    const world = createTraffic();
    const city = buildCity(scene, world);

    const carParts = buildCar();
    const { group: car, wheelPivots, wheelSpins, brakeLights } = carParts;
    scene.add(car);
    // Reflections for the car's paint and metal only; the scenery keeps its own lighting.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const carEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    let disposed = false;
    loadCarModel(carParts, carEnv, () => disposed);

    // Skid marks: a ring buffer of quads.
    const skidPos = new Float32Array(SKID_MAX * 6 * 3);
    const skidGeo = new THREE.BufferGeometry();
    skidGeo.setAttribute("position", new THREE.BufferAttribute(skidPos, 3));
    skidGeo.setDrawRange(0, 0);
    const skidMesh = new THREE.Mesh(
      skidGeo,
      new THREE.MeshBasicMaterial({ color: 0x0b0b0b, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
    );
    skidMesh.position.y = 0.01;
    scene.add(skidMesh);
    let skidCount = 0;
    const lastSkid: (THREE.Vector3 | null)[] = [null, null, null, null];

    // ---------- audio (engine) ----------
    let audioCtx: AudioContext | null = null;
    let oscA: OscillatorNode | null = null;
    let oscB: OscillatorNode | null = null;
    let engineGain: GainNode | null = null;
    const ensureAudio = () => {
      if (audioCtx) {
        if (audioCtx.state === "suspended") audioCtx.resume();
        return;
      }
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
      oscA = audioCtx.createOscillator();
      oscA.type = "sawtooth";
      oscB = audioCtx.createOscillator();
      oscB.type = "square";
      const filter = audioCtx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 900;
      engineGain = audioCtx.createGain();
      engineGain.gain.value = 0;
      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(audioCtx.destination);
      oscA.start();
      oscB.start();
    };

    const thud = (impact: number) => {
      if (!audioCtx || settingsRef.current.muted) return;
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(35, now + 0.25);
      gain.gain.setValueAtTime(Math.min(0.5, impact * 0.04), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    };

    // ---------- game state ----------
    let state: VehicleState = createState(SPAWN.x, SPAWN.y, SPAWN.heading);
    let pendingShift: -1 | 0 | 1 = 0;
    let reversing = false;
    let odometer = 0; // metres
    let shake = 0; // camera shake after a collision

    // Input.
    const keys: Record<string, boolean> = {};
    let steerInput = 0;
    let throttleInput = 0;
    let brakeInput = 0;
    let padThrottle = 0;
    let padBrake = 0;
    let padSteer = 0;
    let padHandbrake = false;
    let camMode: "chase" | "cockpit" = settingsRef.current.cockpit ? "cockpit" : "chase";

    function reset() {
      // Put the car back in the nearest east-west lane.
      const road = Math.max(-300, Math.min(300, Math.round(state.y / BLOCK) * BLOCK));
      const x = Math.max(-290, Math.min(290, state.x));
      state = createState(x, road + 3.5, 0);
      reversing = false;
      lastSkid.fill(null);
    }

    const toggle = (k: "pause" | "reset" | "tc" | "gear" | "cockpit" | "mute") => {
      if (k === "pause") {
        pausedRef.current = !pausedRef.current;
        setPaused(pausedRef.current);
      } else if (k === "reset") {
        reset();
      } else if (k === "tc") {
        setSettings((s) => ({ ...s, tc: !s.tc }));
      } else if (k === "gear") {
        setSettings((s) => ({ ...s, auto: !s.auto }));
      } else if (k === "cockpit") {
        camMode = camMode === "chase" ? "cockpit" : "chase";
        setSettings((s) => ({ ...s, cockpit: camMode === "cockpit" }));
      } else if (k === "mute") {
        setSettings((s) => ({ ...s, muted: !s.muted }));
      }
    };
    toggleRef.current = toggle;

    const onDown = (e: KeyboardEvent) => {
      if (e.repeat) {
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
        return;
      }
      keys[e.code] = true;
      ensureAudio();
      setStarted(true);
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
      switch (e.code) {
        case "KeyP":
        case "Escape":
          toggle("pause");
          break;
        case "KeyR":
          reset();
          break;
        case "KeyC":
          toggle("cockpit");
          break;
        case "KeyT":
          toggle("tc");
          break;
        case "KeyG":
          toggle("gear");
          break;
        case "KeyM":
          toggle("mute");
          break;
        case "KeyE":
          pendingShift = 1;
          break;
        case "KeyQ":
          pendingShift = -1;
          
          break;
      }
    };
    const onUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);

    // Gamepad: left stick steers, RT throttle, LT brake, A handbrake, Y reset, B camera.
    let prevPad: Record<number, boolean> = {};
    function pollPad() {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = Array.from(pads).find((p) => p && p.connected);
      if (!pad) {
        padThrottle = padBrake = padSteer = 0;
        padHandbrake = false;
        return;
      }
      const dz = (v: number) => (Math.abs(v) < 0.08 ? 0 : v);
      padSteer = -dz(pad.axes[0] ?? 0);
      padThrottle = pad.buttons[7]?.value ?? 0;
      padBrake = pad.buttons[6]?.value ?? 0;
      padHandbrake = !!pad.buttons[0]?.pressed;
      const edge = (i: number, f: () => void) => {
        const now = !!pad.buttons[i]?.pressed;
        if (now && !prevPad[i]) f();
        prevPad[i] = now;
      };
      edge(9, () => toggle("pause"));
      edge(3, () => reset());
      edge(1, () => toggle("cockpit"));
      edge(5, () => {
        pendingShift = 1;
        
      });
      edge(4, () => {
        pendingShift = -1;
        
      });
    }

    function readControls(dt: number): Controls {
      // Keyboard inputs ramp like a driver's hands; gamepad is direct.
      const kThrottle = keys["KeyW"] || keys["ArrowUp"] ? 1 : 0;
      const kBrake = keys["KeyS"] || keys["ArrowDown"] ? 1 : 0;
      const kSteer = (keys["KeyA"] || keys["ArrowLeft"] ? 1 : 0) - (keys["KeyD"] || keys["ArrowRight"] ? 1 : 0);
      throttleInput = Math.max(kThrottle, padThrottle);
      brakeInput = Math.max(kBrake, padBrake);
      const steerTarget = Math.abs(padSteer) > 0 ? padSteer : kSteer;
      const rate = 2.8 * dt;
      steerInput += Math.max(-rate, Math.min(rate, steerTarget - steerInput));
      if (steerTarget === 0) steerInput *= Math.max(0, 1 - 6 * dt);
      const handbrake = !!keys["Space"] || padHandbrake;
      const shift = pendingShift;
      pendingShift = 0;
      // Holding brake at a standstill selects reverse; in reverse the pedals swap.
      if (Math.hypot(state.vx, state.vy) < 0.8) {
        if (brakeInput > 0.1 && throttleInput < 0.1) reversing = true;
        else if (throttleInput > 0.1 && brakeInput < 0.1) reversing = false;
      }
      if (reversing) [throttleInput, brakeInput] = [brakeInput, throttleInput];
      return {
        reverse: reversing,
        throttle: throttleInput,
        brake: brakeInput,
        steer: Math.max(-1, Math.min(1, steerInput)),
        handbrake,
        autoShift: settingsRef.current.auto,
        tractionControl: settingsRef.current.tc,
        shift,
      };
    }

    // Skid marks from sliding tyres (world coordinates, three.js).
    function updateSkids() {
      const cosH = Math.cos(state.heading);
      const sinH = Math.sin(state.heading);
      for (let i = 0; i < 4; i++) {
        const corners = [
          [CAR.cgToFront, CAR.trackWidth / 2],
          [CAR.cgToFront, -CAR.trackWidth / 2],
          [-CAR.cgToRear, CAR.trackWidth / 2],
          [-CAR.cgToRear, -CAR.trackWidth / 2],
        ];
        const [px, py] = corners[i];
        const wx = state.x + cosH * px - sinH * py;
        const wy = state.y + sinH * px + cosH * py;
        if (!state.skid[i]) {
          lastSkid[i] = null;
          continue;
        }
        const cur = toWorld(wx, wy, 0);
        const last = lastSkid[i];
        if (last) {
          const dir = new THREE.Vector3().subVectors(cur, last);
          if (dir.lengthSq() > 0.0004 && dir.lengthSq() < 9) {
            const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(0.14);
            const a = last.clone().add(perp);
            const b = last.clone().sub(perp);
            const c2 = cur.clone().add(perp);
            const d = cur.clone().sub(perp);
            const base = skidCount * 18;
            const verts = [a, b, c2, b, d, c2];
            verts.forEach((v, k) => {
              skidPos[base + k * 3] = v.x;
              skidPos[base + k * 3 + 1] = v.y;
              skidPos[base + k * 3 + 2] = v.z;
            });
            skidCount = (skidCount + 1) % SKID_MAX;
            skidGeo.setDrawRange(0, Math.min(skidGeo.drawRange.count + 6, SKID_MAX * 6));
            skidGeo.attributes.position.needsUpdate = true;
            lastSkid[i] = cur;
          }
        } else {
          lastSkid[i] = cur;
        }
      }
    }

    // ---------- sizing ----------
    function resize() {
      const w = mount!.clientWidth;
      const h = mount!.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    resize();
    window.addEventListener("resize", resize);

    // ---------- main loop ----------
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let uiTimer = 0;
    const camPos = new THREE.Vector3();
    const camTarget = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    let fovNow = 60;
    let camInit = false;

    const hud = hudRef.current;

    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      const frameDt = Math.min((now - last) / 1000, 0.05);
      last = now;

      pollPad();

      if (!pausedRef.current) {
        acc += frameDt;
        let impact = 0;
        while (acc >= PHYS_DT) {
          const c = readControls(PHYS_DT);
          state = stepVehicle(state, c, PHYS_DT, surfaceMuAt);
          impact = Math.max(
            impact,
            collideStatic(state, CAR.mass, CAR.yawInertia),
            collideTraffic(world, state, CAR.mass, CAR.yawInertia),
          );
          odometer += Math.hypot(state.vx, state.vy) * PHYS_DT;
          acc -= PHYS_DT;
        }
        if (impact > 2) {
          shake = Math.min(0.5, impact * 0.04);
          thud(impact);
        }
        stepTraffic(world, state, frameDt);
        city.updateMovers();
        city.updateLights(world.time);
        updateSkids();
      } else {
        acc = 0;
      }

      const speed = Math.hypot(state.vx, state.vy);

      // Car pose.
      const pos = toWorld(state.x, state.y, 0);
      car.position.copy(pos);
      car.rotation.y = state.heading;
      // Body roll and pitch from the suspension (the wheels stay on the road).
      const body = car.getObjectByName("body");
      if (body) {
        body.rotation.x = state.rollAcc * 0.005;
        body.rotation.z = state.pitchAcc * 0.003;
      }
      brakeLights.emissiveIntensity = brakeInput > 0.05 ? 1.8 : 0.4;

      // Wheels: spin with wheel speed, steer the front pair (Ackermann).
      for (let i = 0; i < 4; i++) {
        wheelPivots[i].rotation.y = i < 2 ? angleFromSteer(state.steer, i) : 0;
        // The axle runs along the local z axis.
        wheelSpins[i].rotation.z -= state.omega[i] * frameDt;
      }

      // Shadow camera follows the car.
      sun.position.set(pos.x + 120, 220, pos.z + 80);
      sun.target.position.copy(pos);
      sun.target.updateMatrixWorld();

      // Cameras.
      fwd.set(Math.cos(state.heading), 0, -Math.sin(state.heading));
      if (camMode === "chase") {
        const target = pos.clone().add(new THREE.Vector3(0, 1.2, 0));
        const dist = 9.5 + speed * 0.05;
        // Pull the camera in rather than letting it pass into a building.
        let reach = dist;
        while (reach > 2.5 && insideBuilding(state.x - Math.cos(state.heading) * reach, state.y - Math.sin(state.heading) * reach, 0.6)) reach -= 0.5;
        const desired = pos.clone().addScaledVector(fwd, -reach).add(new THREE.Vector3(0, 3.6 + speed * 0.01, 0));
        const k = 1 - Math.exp(-frameDt * 7);
        if (!camInit) {
          camera.position.copy(desired);
          camInit = true;
        } else {
          camera.position.lerp(desired, k);
        }
        camTarget.lerp(target, camInit ? k : 1);
        camera.lookAt(camTarget);
        fovNow += (60 + Math.min(20, speed * 0.12) - fovNow) * (1 - Math.exp(-frameDt * 3));
      } else {
        // Driver's eye: inside the cabin, looking down the road.
        const eye = pos
          .clone()
          .addScaledVector(fwd, 0.25)
          .add(new THREE.Vector3(0, 1.25, 0));
        camera.position.copy(eye);
        const look = eye.clone().addScaledVector(fwd, 20);
        // Slight lean into the corner.
        look.y += -state.yawRate * 0.02;
        camera.lookAt(look);
        camInit = false;
        fovNow += (68 - fovNow) * (1 - Math.exp(-frameDt * 5));
      }
      if (camera.fov !== fovNow) {
        camera.fov = fovNow;
        camera.updateProjectionMatrix();
      }

      shake *= Math.exp(-frameDt * 6);
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      renderer.render(scene, camera);

      // Engine sound.
      if (audioCtx && oscA && oscB && engineGain) {
        const t = audioCtx.currentTime;
        const rpm = state.rpm;
        oscA.frequency.setTargetAtTime(rpm / 30, t, 0.03);
        oscB.frequency.setTargetAtTime(rpm / 60, t, 0.03);
        const vol = settingsRef.current.muted ? 0 : 0.03 + 0.09 * throttleInput + 0.02 * Math.min(1, rpm / 6000);
        engineGain.gain.setTargetAtTime(vol, t, 0.05);
      }

      // HUD (DOM writes at ~10 Hz, minimap every frame).
      uiTimer += frameDt;
      const h = hud;
      const setText = (k: string, v: string) => {
        const el = h[k];
        if (el && el.textContent !== v) el.textContent = v;
      };
      const kmh = speed * 3.6;
      const pct = Math.min(1, state.rpm / 8000);
      const bar = (k: string, v: number) => {
        const el = h[k];
        if (el) el.style.width = `${Math.max(0, Math.min(1, v)) * 100}%`;
      };
      bar("throttleBar", throttleInput);
      bar("brakeBar", brakeInput);
      bar("rpmBar", pct);
      const steerEl = h.steerMarker;
      if (steerEl) steerEl.style.left = `${50 - steerInput * 40}%`;
      // Minimap: north up, centred on the car.
      h.map?.setAttribute("viewBox", `${state.x - MAP_SPAN / 2} ${-state.y - MAP_SPAN / 2} ${MAP_SPAN} ${MAP_SPAN}`);
      h.arrow?.setAttribute("transform", `translate(${state.x} ${-state.y}) rotate(${(-state.heading * 180) / Math.PI})`);

      if (uiTimer > 0.1) {
        uiTimer = 0;
        setText("speed", `${Math.round(kmh)}`);
        setText("gear", state.gear < 0 ? "R" : `${state.gear}`);
        setText("distance", `${(odometer / 1000).toFixed(2)} km`);
        const onRoad = (v: number) => ROADS.some((r) => Math.abs(v - r) <= ROAD_HALF);
        setText("area", onRoad(state.x) || onRoad(state.y) ? "Street" : "Off road");
        const tcEl = h.tc;
        if (tcEl) tcEl.textContent = settingsRef.current.tc ? "ASSISTS ON" : "ASSISTS OFF";
        const gbEl = h.gearbox;
        if (gbEl) gbEl.textContent = settingsRef.current.auto ? "AUTO" : "MANUAL";
        const rpmEl = h.rpmText;
        if (rpmEl) rpmEl.textContent = `${Math.round(state.rpm)}`;
        const rpmBarEl = h.rpmBar;
        if (rpmBarEl) rpmBarEl.classList.toggle("redline", state.rpm > 6600);
        const sk = h.skid;
        if (sk) sk.style.opacity = state.skid.some(Boolean) ? "1" : "0";
      }
    }

    function angleFromSteer(steer: number, wheel: number): number {
      // Ackermann: inner front wheel turns more.
      const t = Math.tan(steer);
      const y = wheel === 0 ? CAR.trackWidth / 2 : -CAR.trackWidth / 2;
      if (Math.abs(t) < 1e-6) return 0;
      return Math.atan((CAR.wheelbase * t) / (CAR.wheelbase - y * t));
    }

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("resize", resize);
      if (audioCtx) audioCtx.close();
      disposed = true;
      carEnv.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  // Pad/keyboard controls for the overlay buttons.
  const btn = (label: string, onClick: () => void) => (
    <button className="btn btn-ghost hud-btn" onClick={onClick} type="button">
      {label}
    </button>
  );

  return (
    <div className="game-wrap">
      <div ref={mountRef} className="game-canvas" tabIndex={0} />

      {/* Top-left: speed, gear, rpm, timing */}
      <div className="hud panel hud-tl">
        <div className="speed">
          <span ref={(el) => void (hudRef.current.speed = el)}>0</span>
          <small>km/h</small>
        </div>
        <div className="row">
          <span className="label">Gear</span>
          <span className="value" ref={(el) => void (hudRef.current.gear = el)}>1</span>
          <span className="mode" ref={(el) => void (hudRef.current.gearbox = el)}>AUTO</span>
        </div>
        <div className="rpm">
          <div className="rpm-track">
            <div className="rpm-fill" ref={(el) => void (hudRef.current.rpmBar = el)} />
          </div>
          <span className="rpm-text" ref={(el) => void (hudRef.current.rpmText = el)}>900</span>
        </div>
        <div className="timing">
          <div className="row">
            <span className="label">Trip</span>
            <span className="value mono" ref={(el) => void (hudRef.current.distance = el)}>0.00 km</span>
          </div>
          <div className="row">
            <span className="label">Area</span>
            <span className="value" ref={(el) => void (hudRef.current.area = el)}>Street</span>
          </div>
        </div>
        <div className="row small">
          <span ref={(el) => void (hudRef.current.tc = el)}>ASSISTS ON</span>
        </div>
        <div className="pedals">
          <div className="pedal"><span>Throttle</span><div className="bar"><div className="fill throttle" ref={(el) => void (hudRef.current.throttleBar = el)} /></div></div>
          <div className="pedal"><span>Brake</span><div className="bar"><div className="fill brake" ref={(el) => void (hudRef.current.brakeBar = el)} /></div></div>
        </div>
        <div className="steer">
          <div className="steer-track"><div className="steer-marker" ref={(el) => void (hudRef.current.steerMarker = el)} /></div>
        </div>
      </div>

      {/* Top-right: city map */}
      <div className="hud panel hud-tr">
        <div className="map-title">City map</div>
        <svg className="map" aria-label="City map" ref={(el) => void (hudRef.current.map = el as unknown as HTMLElement)}>
          {ROADS.map((r) => (
            <g key={r} fill="#8b95a3">
              <rect x={-307} y={-r - ROAD_HALF} width={614} height={ROAD_HALF * 2} />
              <rect x={r - ROAD_HALF} y={-307} width={ROAD_HALF * 2} height={614} />
            </g>
          ))}
          {CITY.blocks.filter((b) => b.kind !== "buildings").map((b) => (
            <rect key={`${b.x0},${b.y0}`} x={b.x0} y={-b.y1} width={b.x1 - b.x0} height={b.y1 - b.y0} fill={b.kind === "park" ? "#2f6b3a" : "#4a515c"} />
          ))}
          <path d="M7 0 L-5 5 L-2 0 L-5 -5 Z" fill="#ff3b30" ref={(el) => void (hudRef.current.arrow = el as unknown as HTMLElement)} />
        </svg>
        <div className="skidnote" ref={(el) => void (hudRef.current.skid = el)}>TYRE SQUEAL</div>
      </div>

      {/* Bottom: controls */}
      <div className="hud panel hud-bottom">
        <span><kbd>W</kbd> throttle</span>
        <span><kbd>S</kbd> brake / reverse</span>
        <span><kbd>A</kbd><kbd>D</kbd> steer</span>
        <span><kbd>Space</kbd> handbrake</span>
        <span><kbd>Q</kbd><kbd>E</kbd> shift (manual)</span>
        <span><kbd>G</kbd> gearbox</span>
        <span><kbd>T</kbd> assists</span>
        <span><kbd>C</kbd> camera</span>
        <span><kbd>M</kbd> sound</span>
        <span><kbd>R</kbd> reset</span>
        <span><kbd>P</kbd> pause</span>
      </div>

      {!started && !paused && (
        <div className="overlay">
          <div className="panel card">
            <h2>Open city</h2>
            <p>Press any key to start. Drive anywhere: streets, car parks and green spaces. Traffic keeps left and stops at red lights.</p>
            <p className="muted">Hold S when stopped to reverse. Press Space to slide the rear.</p>
            <p className="muted">
              Car model: <a style={{ color: "inherit" }} href="https://sketchfab.com/3d-models/corvette-stingray-edabade6d6074197ba73a52809e398a4" target="_blank" rel="noreferrer">Corvette Stingray</a> by Harri3D,{" "}
              <a style={{ color: "inherit" }} href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>, simplified.
            </p>
          </div>
        </div>
      )}

      {paused && (
        <div className="overlay">
          <div className="panel card">
            <h2>Paused</h2>
            <div className="btn-row">
              {btn("Resume (P)", () => toggleRef.current("pause"))}
              {btn("Reset car (R)", () => toggleRef.current("reset"))}
              {btn(`Assists ${settings.tc ? "on" : "off"} (T)`, () => toggleRef.current("tc"))}
              {btn(`Gearbox ${settings.auto ? "auto" : "manual"} (G)`, () => toggleRef.current("gear"))}
              {btn(`Camera ${settings.cockpit ? "cockpit" : "chase"} (C)`, () => toggleRef.current("cockpit"))}
              {btn(`Sound ${settings.muted ? "off" : "on"} (M)`, () => toggleRef.current("mute"))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
