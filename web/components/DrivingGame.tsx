"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { CAR, createState, stepVehicle, type Controls, type VehicleState } from "@/game/vehicle";
import { COASTLINE_LOOP as TRACK, TRACK_BOUNDS as B, nearestOnTrack, surfaceMuAt } from "@/game/track";

// ---------- constants ----------
const PHYS_DT = 1 / 480; // physics step (s)
const BEST_KEY = "carsim-best-v2";
const SKID_MAX = 6000; // skid mark segments kept in the pool
const N = TRACK.points.length;

type Best = { ms: number; splits: (number | null)[] } | null;

function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "--:--.---";
  const total = Math.round(ms);
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const t = total % 1000;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(t).padStart(3, "0")}`;
}

function formatDelta(ms: number): string {
  const sign = ms >= 0 ? "+" : "-";
  const a = Math.abs(ms) / 1000;
  return `${sign}${a.toFixed(3)}`;
}

// Deterministic random so the scenery is the same on every visit.
function mulberry32(seed: number) {
  let t = seed;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Map game coordinates (x forward, y left) into three.js world (x, up, z).
function toWorld(x: number, y: number, yOffset = 0): THREE.Vector3 {
  return new THREE.Vector3(x, yOffset, -y);
}

// Strip between two lateral offsets from the centreline, for the points where keep(i) is true.
function buildStrip(from: number, to: number, y: number, keep: (i: number) => boolean): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < N; i++) {
    if (!keep(i)) continue;
    const j = (i + 1) % N;
    const p = TRACK.points[i];
    const q = TRACK.points[j];
    const a = toWorld(p.x + p.nx * from, p.y + p.ny * from, y);
    const b = toWorld(p.x + p.nx * to, p.y + p.ny * to, y);
    const c = toWorld(q.x + q.nx * from, q.y + q.ny * from, y);
    const d = toWorld(q.x + q.nx * to, q.y + q.ny * to, y);
    // Counter-clockwise when seen from above (three.js front faces), so the strip faces up.
    pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
    pos.push(b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildScene(scene: THREE.Scene) {
  const hw = TRACK.halfWidth;

  // Asphalt.
  const road = new THREE.Mesh(
    buildStrip(-hw, hw, 0.02, () => true),
    new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.88, metalness: 0 }),
  );
  road.receiveShadow = true;
  scene.add(road);

  // Kerbs: red and white blocks on both edges.
  const redKerb = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.7 });
  const whiteKerb = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.7 });
  for (const side of [1, -1]) {
    const inner = side * hw;
    const outer = side * (hw + 0.9);
    const lo = Math.min(inner, outer);
    const hi = Math.max(inner, outer);
    const red = new THREE.Mesh(buildStrip(lo, hi, 0.03, (i) => Math.floor(i / 3) % 2 === 0), redKerb);
    const white = new THREE.Mesh(buildStrip(lo, hi, 0.03, (i) => Math.floor(i / 3) % 2 === 1), whiteKerb);
    red.receiveShadow = true;
    white.receiveShadow = true;
    scene.add(red, white);
  }

  // Dashed centre line.
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf2f2f2 });
  for (let i = 0; i < N; i += 6) {
    const p = TRACK.points[i];
    const dash = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.02, 0.22), dashMat);
    dash.position.copy(toWorld(p.x, p.y, 0.03));
    dash.rotation.y = Math.atan2(-p.ty, p.tx);
    scene.add(dash);
  }

  // Checkered start/finish line.
  const s0 = TRACK.points[0];
  const yaw0 = Math.atan2(-s0.ty, s0.tx);
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const black = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const cols = 10;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < cols; c++) {
      const across = -hw + ((c + 0.5) * 2 * hw) / cols;
      const along = (r - 0.5) * 1.0;
      const nx = -s0.ty;
      const ny = s0.tx;
      const x = s0.x + nx * across + s0.tx * along;
      const y = s0.y + ny * across + s0.ty * along;
      const tile = new THREE.Mesh(
        new THREE.BoxGeometry(1.0, 0.03, (2 * hw) / cols),
        (r + c) % 2 === 0 ? white : black,
      );
      tile.position.copy(toWorld(x, y, 0.04));
      tile.rotation.y = yaw0;
      scene.add(tile);
    }
  }

  // Distance posts every 100 m on the right-hand verge.
  const postMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const signMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.6 });
  let nextMark = 100;
  for (let i = 0; i < N; i++) {
    const p = TRACK.points[i];
    if (p.s < nextMark) continue;
    nextMark += 100;
    const off = -(hw + 2.5);
    const x = p.x + p.nx * off;
    const y = p.y + p.ny * off;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.6, 0.15), postMat);
    post.position.copy(toWorld(x, y, 0.8));
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.9), signMat);
    sign.position.copy(toWorld(x, y, 1.7));
    sign.rotation.y = Math.atan2(-p.ty, p.tx);
    scene.add(post, sign);
  }

  // Trees: instanced trunks and crowns scattered beside the road.
  const rand = mulberry32(42);
  const placements: { x: number; y: number; scale: number }[] = [];
  for (let k = 0; k < 360; k++) {
    const i = Math.floor(rand() * N);
    const p = TRACK.points[i];
    const side = rand() < 0.5 ? 1 : -1;
    const dist = hw + 6 + rand() * 45;
    const x = p.x + p.nx * side * dist;
    const y = p.y + p.ny * side * dist;
    if (Math.abs(x) > 700 || Math.abs(y) > 700) continue;
    placements.push({ x, y, scale: 0.8 + rand() * 0.7 });
  }
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 3, 6);
  trunkGeo.translate(0, 1.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(2.4, 0);
  crownGeo.translate(0, 4.6, 0);
  const trunks = new THREE.InstancedMesh(
    trunkGeo,
    new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 1 }),
    placements.length,
  );
  const crowns = new THREE.InstancedMesh(
    crownGeo,
    new THREE.MeshStandardMaterial({ color: 0x2f6b2f, roughness: 0.9, flatShading: true }),
    placements.length,
  );
  const m4 = new THREE.Matrix4();
  placements.forEach((t, idx) => {
    m4.compose(
      toWorld(t.x, t.y, 0),
      new THREE.Quaternion(),
      new THREE.Vector3(t.scale, t.scale, t.scale),
    );
    trunks.setMatrixAt(idx, m4);
    crowns.setMatrixAt(idx, m4);
  });
  trunks.castShadow = true;
  crowns.castShadow = true;
  scene.add(trunks, crowns);
}

function buildCar(): {
  group: THREE.Group;
  wheelPivots: THREE.Group[];
  wheelSpins: THREE.Group[];
  brakeLights: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.3, metalness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x14202e, roughness: 0.1, metalness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xbfc5cc, roughness: 0.2, metalness: 0.9 });
  const brakeLights = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1a1a, emissiveIntensity: 0.4 });
  const headLights = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff6d5, emissiveIntensity: 1.2 });

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // Body: lower tub, bonnet, cabin, boot.
  add(new THREE.BoxGeometry(4.3, 0.55, 1.85), paint, 0, 0.55);
  add(new THREE.BoxGeometry(1.6, 0.12, 1.75), paint, 1.35, 0.9);
  add(new THREE.BoxGeometry(2.1, 0.6, 1.55), glass, -0.25, 1.15);
  add(new THREE.BoxGeometry(1.25, 0.5, 1.5), paint, -1.45, 1.0);
  // Spoiler.
  add(new THREE.BoxGeometry(0.35, 0.05, 1.75), dark, -2.05, 1.28);
  add(new THREE.BoxGeometry(0.06, 0.3, 0.06), dark, -1.95, 1.1, 0.7);
  add(new THREE.BoxGeometry(0.06, 0.3, 0.06), dark, -1.95, 1.1, -0.7);
  // Lights.
  add(new THREE.BoxGeometry(0.06, 0.18, 0.4), headLights, 2.17, 0.7, 0.6);
  add(new THREE.BoxGeometry(0.06, 0.18, 0.4), headLights, 2.17, 0.7, -0.6);
  add(new THREE.BoxGeometry(0.06, 0.16, 1.2), brakeLights, -2.17, 0.75, 0);
  // Exhaust.
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8).rotateZ(Math.PI / 2), chrome, -2.2, 0.35, 0.4);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8).rotateZ(Math.PI / 2), chrome, -2.2, 0.35, -0.4);

  // Wheels: pivot (steering) > spinning tyre.
  const wheelPivots: THREE.Group[] = [];
  const wheelSpins: THREE.Group[] = [];
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.3, metalness: 0.8 });
  const tyreGeo = new THREE.CylinderGeometry(CAR.wheelRadius, CAR.wheelRadius, 0.26, 20);
  tyreGeo.rotateX(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(CAR.wheelRadius * 0.6, CAR.wheelRadius * 0.6, 0.27, 12);
  rimGeo.rotateX(Math.PI / 2);
  const corners: [number, number][] = [
    [CAR.cgToFront, CAR.trackWidth / 2],
    [CAR.cgToFront, -CAR.trackWidth / 2],
    [-CAR.cgToRear, CAR.trackWidth / 2],
    [-CAR.cgToRear, -CAR.trackWidth / 2],
  ];
  for (const [px, py] of corners) {
    const pivot = new THREE.Group();
    // Game y (left) is three.js -z.
    pivot.position.set(px, CAR.wheelRadius, -py);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(tyreGeo, tyreMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tyre.castShadow = true;
    spin.add(tyre, rim);
    pivot.add(spin);
    group.add(pivot);
    wheelPivots.push(pivot);
    wheelSpins.push(spin);
  }

  return { group, wheelPivots, wheelSpins, brakeLights };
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
    // Sky gradient.
    const skyCanvas = document.createElement("canvas");
    skyCanvas.width = 2;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext("2d");
    if (sctx) {
      const grad = sctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0, "#3c8dd8");
      grad.addColorStop(0.6, "#b9dcf2");
      grad.addColorStop(1, "#e8f3f8");
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 2, 256);
    }
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = skyTex;
    scene.fog = new THREE.Fog(0xcfe6f3, 260, 1000);

    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 2000);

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

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(3000, 3000),
      new THREE.MeshStandardMaterial({ color: 0x4c8a3a, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    buildScene(scene);

    const { group: car, wheelPivots, wheelSpins, brakeLights } = buildCar();
    scene.add(car);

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

    // ---------- game state ----------
    let state: VehicleState = createState(TRACK.points[0].x, TRACK.points[0].y, TRACK.startHeading);
    let idx = 0;
    let lapStart: number | null = null;
    let passedHalf = false;
    let lapCount = 0;
    let elapsed = 0; // time since the first movement of the current lap (s)
    let lapRunning = false;
    let lastLapMs: number | null = null;
    let currentSplits: (number | null)[] = new Array(N).fill(null);
    let best: Best = null;
    try {
      const saved = window.localStorage.getItem(BEST_KEY);
      if (saved) best = JSON.parse(saved) as Best;
    } catch {
      best = null;
    }
    let deltaMs: number | null = null;
    let pendingShift: -1 | 0 | 1 = 0;
    let simTime = 0;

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
      state = createState(TRACK.points[0].x, TRACK.points[0].y, TRACK.startHeading);
      idx = 0;
      lapStart = null;
      lapRunning = false;
      passedHalf = false;
      lapCount = 0;
      elapsed = 0;
      deltaMs = null;
      currentSplits = new Array(N).fill(null);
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
      return {
        throttle: throttleInput,
        brake: brakeInput,
        steer: Math.max(-1, Math.min(1, steerInput)),
        handbrake,
        autoShift: settingsRef.current.auto,
        tractionControl: settingsRef.current.tc,
        shift,
      };
    }

    // Lap timing and split tracking.
    function updateLap(speed: number) {
      const near = nearestOnTrack(TRACK, state.x, state.y, idx);
      const prev = idx;
      idx = near.index;

      if (!lapRunning && speed > 1) {
        lapRunning = true;
        lapStart = elapsed;
      }
      if (lapRunning && currentSplits[idx] === null && lapStart !== null) {
        currentSplits[idx] = (elapsed - lapStart) * 1000;
      }
      if (idx > N * 0.45 && idx < N * 0.55) passedHalf = true;

      // Forward crossing of the start line completes a lap.
      if (prev > N * 0.8 && idx < N * 0.2 && lapStart !== null && passedHalf) {
        const lapMs = (elapsed - lapStart) * 1000;
        lastLapMs = lapMs;
        lapCount += 1;
        if (!best || lapMs < best.ms) {
          best = { ms: lapMs, splits: currentSplits.slice() };
          try {
            window.localStorage.setItem(BEST_KEY, JSON.stringify(best));
          } catch {
            // ignore storage errors (private mode etc.)
          }
        }
        lapStart = elapsed;
        passedHalf = false;
        currentSplits = new Array(N).fill(null);
        currentSplits[idx] = 0;
      }

      // Live delta against the best lap at this point on the track.
      if (best && lapRunning && lapStart !== null) {
        const bestAt = best.splits[idx];
        deltaMs = bestAt === null || bestAt === undefined ? null : (elapsed - lapStart) * 1000 - bestAt;
      } else {
        deltaMs = null;
      }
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
    const up = new THREE.Vector3(0, 1, 0);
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
        while (acc >= PHYS_DT) {
          const c = readControls(PHYS_DT);
          const muAt = (x: number, y: number) => surfaceMuAt(TRACK, x, y);
          state = stepVehicle(state, c, PHYS_DT, muAt);
          elapsed += PHYS_DT;
          simTime += PHYS_DT;
          acc -= PHYS_DT;
        }
        updateLap(Math.hypot(state.vx, state.vy));
        updateSkids();
      } else {
        acc = 0;
      }

      const speed = Math.hypot(state.vx, state.vy);

      // Car pose.
      const pos = toWorld(state.x, state.y, 0);
      car.position.copy(pos);
      car.rotation.y = state.heading;
      brakeLights.emissiveIntensity = brakeInput > 0.05 ? 1.8 : 0.4;

      // Wheels: spin with wheel speed, steer the front pair (Ackermann).
      for (let i = 0; i < 4; i++) {
        wheelPivots[i].rotation.y = i < 2 ? angleFromSteer(state.steer, i) : 0;
        wheelSpins[i].rotation.x -= state.omega[i] * frameDt;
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
        const desired = pos.clone().addScaledVector(fwd, -dist).add(new THREE.Vector3(0, 3.6 + speed * 0.01, 0));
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
      const dot = h.minimapDot;
      if (dot) {
        const sx = (state.x - B.minX) * B.scale + 8;
        const sy = (B.maxY - state.y) * B.scale + 8;
        dot.setAttribute("cx", sx.toFixed(1));
        dot.setAttribute("cy", sy.toFixed(1));
      }

      if (uiTimer > 0.1) {
        uiTimer = 0;
        setText("speed", `${Math.round(kmh)}`);
        setText("gear", `${state.gear}`);
        setText("lap", `${lapCount + 1}`);
        setText("last", lastLapMs === null ? "--:--.---" : formatTime(lastLapMs));
        setText("best", best ? formatTime(best.ms) : "--:--.---");
        setText("current", lapRunning && lapStart !== null ? formatTime((elapsed - lapStart) * 1000) : "--:--.---");
        const d = h.delta;
        if (d) {
          if (deltaMs === null) {
            d.textContent = "";
            d.className = "delta";
          } else {
            d.textContent = formatDelta(deltaMs);
            d.className = `delta ${deltaMs <= 0 ? "good" : "bad"}`;
          }
        }
        const near = nearestOnTrack(TRACK, state.x, state.y, idx);
        const off = Math.abs(near.lateral) > TRACK.halfWidth;
        const warn = h.offTrack;
        if (warn) warn.style.opacity = off ? "1" : "0";
        const tcEl = h.tc;
        if (tcEl) tcEl.textContent = settingsRef.current.tc ? "TC ON" : "TC OFF";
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
            <span className="label">Lap</span>
            <span className="value" ref={(el) => void (hudRef.current.lap = el)}>1</span>
          </div>
          <div className="row">
            <span className="label">Current</span>
            <span className="value mono" ref={(el) => void (hudRef.current.current = el)}>--:--.---</span>
          </div>
          <div className="row">
            <span className="label">Delta</span>
            <span className="value mono delta" ref={(el) => void (hudRef.current.delta = el)} />
          </div>
          <div className="row">
            <span className="label">Last</span>
            <span className="value mono" ref={(el) => void (hudRef.current.last = el)}>--:--.---</span>
          </div>
          <div className="row">
            <span className="label">Best</span>
            <span className="value mono" ref={(el) => void (hudRef.current.best = el)}>--:--.---</span>
          </div>
        </div>
        <div className="row small">
          <span ref={(el) => void (hudRef.current.tc = el)}>TC ON</span>
        </div>
        <div className="pedals">
          <div className="pedal"><span>Throttle</span><div className="bar"><div className="fill throttle" ref={(el) => void (hudRef.current.throttleBar = el)} /></div></div>
          <div className="pedal"><span>Brake</span><div className="bar"><div className="fill brake" ref={(el) => void (hudRef.current.brakeBar = el)} /></div></div>
        </div>
        <div className="steer">
          <div className="steer-track"><div className="steer-marker" ref={(el) => void (hudRef.current.steerMarker = el)} /></div>
        </div>
      </div>

      {/* Top-right: track map */}
      <div className="hud panel hud-tr">
        <div className="map-title">{TRACK.name}</div>
        <svg className="map" viewBox={`0 0 ${B.width} ${B.height}`} aria-label="Track map">
          <polyline
            fill="none"
            stroke="#e7edf3"
            strokeWidth={5}
            strokeLinejoin="round"
            points={TRACK.points.map((p) => `${((p.x - B.minX) * B.scale + 8).toFixed(1)},${((B.maxY - p.y) * B.scale + 8).toFixed(1)}`).join(" ")}
          />
          <circle r={6} fill="#ff3b30" ref={(el) => void (hudRef.current.minimapDot = el as unknown as HTMLElement)} />
        </svg>
        <div className="offtrack" ref={(el) => void (hudRef.current.offTrack = el)}>OFF TRACK</div>
        <div className="skidnote" ref={(el) => void (hudRef.current.skid = el)}>TYRE SQUEAL</div>
      </div>

      {/* Bottom: controls */}
      <div className="hud panel hud-bottom">
        <span><kbd>W</kbd> throttle</span>
        <span><kbd>S</kbd> brake</span>
        <span><kbd>A</kbd><kbd>D</kbd> steer</span>
        <span><kbd>Space</kbd> handbrake</span>
        <span><kbd>Q</kbd><kbd>E</kbd> shift (manual)</span>
        <span><kbd>G</kbd> gearbox</span>
        <span><kbd>T</kbd> traction</span>
        <span><kbd>C</kbd> camera</span>
        <span><kbd>M</kbd> sound</span>
        <span><kbd>R</kbd> reset</span>
        <span><kbd>P</kbd> pause</span>
      </div>

      {!started && !paused && (
        <div className="overlay">
          <div className="panel card">
            <h2>{TRACK.name}</h2>
            <p>Press any key to start. Tyres grip differently on asphalt, kerbs and grass. Watch the wheelspin and the load on each corner.</p>
            <p className="muted">Set a lap, then beat it: the live delta shows whether you are up or down on your best.</p>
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
              {btn(`Traction ${settings.tc ? "on" : "off"} (T)`, () => toggleRef.current("tc"))}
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
