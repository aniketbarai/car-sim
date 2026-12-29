// Headless check of the mission system: gates, scoring, timers and records.
import { createState } from "@/game/vehicle";
import { createMissionSystem, missionGates, missionStart, formatTime, MISSIONS } from "@/game/missions";
import { pointBlocked, surfaceAt } from "@/game/world";

let failures = 0;
const ok = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`${pass ? "ok  " : "FAIL"} ${label}${detail ? ` — ${detail}` : ""}`);
};

const state = () => createState(0, 0, 0);

// ---- time trial: drive the gates in order ----
{
  const m = createMissionSystem();
  m.start("timetrial");
  const gates = missionGates("timetrial");
  const s = state();
  for (const g of gates) {
    s.x = g.x;
    s.y = g.y;
    m.update(s, 0.4);
  }
  ok("timetrial completes", m.runtime.status === "done", `${m.runtime.gatesPassed}/${gates.length} gates`);
  ok("timetrial records a lap", (m.records.timetrial ?? 0) > 0, formatTime(m.records.timetrial ?? 0));
  const first = m.records.timetrial ?? 0;

  // A slower second run must not overwrite the record.
  m.restart();
  for (const g of gates) {
    s.x = g.x;
    s.y = g.y;
    m.update(s, 0.9);
  }
  ok("record keeps the faster lap", Math.abs((m.records.timetrial ?? 0) - first) < 1e-6, formatTime(m.records.timetrial ?? 0));
}

// ---- checkpoints: 16 gates, timeout ----
{
  const m = createMissionSystem();
  m.start("checkpoints");
  const gates = missionGates("checkpoints");
  const s = state();
  for (const g of gates) {
    s.x = g.x;
    s.y = g.y;
    m.update(s, 1);
  }
  ok("checkpoint run completes", m.runtime.status === "done", `${m.runtime.gatesPassed}/${gates.length}`);

  m.restart();
  s.x = 0;
  s.y = 0;
  for (let t = 0; t < 100; t += 1) m.update(s, 1);
  ok("checkpoint run times out", m.runtime.status === "failed", `${m.runtime.elapsed.toFixed(0)} s`);
}

// ---- speed trap ----
{
  const m = createMissionSystem();
  m.start("speed");
  const s = state();
  for (let t = 0; t < 20; t += 0.05) {
    s.vx = 70; // 252 km/h
    m.update(s, 0.05);
  }
  ok("speed trap clears at 240 km/h", m.runtime.status === "done", `${Math.round(m.runtime.score)} km/h`);
}

// ---- drift scoring ----
{
  const m = createMissionSystem();
  m.start("drift");
  const s = state();
  s.skid = [true, true, true, true];
  s.slipAngle = [0.2, 0.22, 0.34, 0.31];
  s.vx = 22;
  let t = 0;
  for (; t < 90 && m.runtime.status === "running"; t += 0.05) m.update(s, 0.05);
  ok("drift reaches the score target", m.runtime.status === "done", `${Math.round(m.runtime.score)} pts in ${t.toFixed(1)} s`);
}

// ---- parking ----
{
  const m = createMissionSystem();
  m.start("parking");
  const gate = missionGates("parking")[0];
  const pose = missionStart("parking");
  const s = createState(gate.x, gate.y, gate.heading);
  let t = 0;
  for (; t < 5 && m.runtime.status === "running"; t += 0.1) m.update(s, 0.1);
  ok("parking holds in the bay", m.runtime.status === "done", `${t.toFixed(1)} s · start ${pose.x.toFixed(0)} ${pose.y.toFixed(0)}`);
}

// ---- every mission starts on a hard surface, clear of scenery ----
for (const def of MISSIONS) {
  if (def.id === "free" || def.id === "drift") continue;
  const pose = missionStart(def.id);
  const kind = surfaceAt(pose.x, pose.y).kind;
  ok(`start pose for ${def.id}`, kind !== "grass" && kind !== "sand" && !pointBlocked(pose.x, pose.y), `${kind} at ${pose.x.toFixed(0)},${pose.y.toFixed(0)}`);
}

// ---- free roam never ends ----
{
  const m = createMissionSystem();
  m.start("free");
  const s = state();
  for (let t = 0; t < 600; t += 1) m.update(s, 1);
  ok("free roam stays running", m.runtime.status === "running", `${m.runtime.elapsed.toFixed(0)} s`);
  ok("free roam has no gates", m.nextGate() === null);
}

console.log(failures === 0 ? "\nmission system: all checks passed" : `\nmission system: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
