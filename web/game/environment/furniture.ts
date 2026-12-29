// Roadside furniture: crash barriers along the coastal loop, speed-limit signs and
// junction markers. Everything is merged into a couple of draw calls so it stays cheap.
import * as THREE from "three";
import { BAY, RING, TUNNEL, addRoadsideSolid, pathAt } from "@/game/world";
import { addMerged, canvasTexture, std } from "./common";

const RAIL_OFFSET = 9.6;
const POST_STEP = 8;

/** True where the loop already has a wall of its own (tunnel bore, causeway parapets). */
function hasOwnWall(x: number, y: number): boolean {
  if (Math.abs(x) < TUNNEL.x1 + 12 && Math.abs(y - TUNNEL.y) < TUNNEL.half + 10) return true;
  if (Math.abs(x) < BAY.halfWidth + 8 && y > BAY.south - 26 && y < BAY.north + 6) return true;
  return false;
}

function speedSign(label: string) {
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = "#f2f1ec";
    g.beginPath();
    g.arc(64, 64, 62, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#c8261f";
    g.lineWidth = 14;
    g.beginPath();
    g.arc(64, 64, 52, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = "#1a1a1a";
    g.font = "bold 46px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, 64, 66);
  });
}

function warningSign() {
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = "rgba(0,0,0,0)";
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#f7d117";
    g.beginPath();
    g.moveTo(64, 10);
    g.lineTo(122, 112);
    g.lineTo(6, 112);
    g.closePath();
    g.fill();
    g.strokeStyle = "#1a1a1a";
    g.lineWidth = 7;
    g.stroke();
    g.fillStyle = "#1a1a1a";
    g.font = "bold 58px sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("!", 64, 82);
  });
}

export function buildFurniture(): THREE.Group {
  const group = new THREE.Group();
  group.name = "furniture";

  // ---- crash barriers on the seaward edge of the loop ----
  const railParts: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  const p = { x: 0, y: 0, heading: 0 };
  const q = { x: 0, y: 0, heading: 0 };
  const point = (s: number, offset: number) => {
    pathAt(RING, (s + RING.length) % RING.length, p);
    const nx = Math.sin(p.heading);
    const ny = -Math.cos(p.heading);
    // Pick the side that faces away from the city so the rail sits on the outside.
    const ox = p.x + nx * offset;
    const oy = p.y + ny * offset;
    const ix = p.x - nx * offset;
    const iy = p.y - ny * offset;
    const outward = Math.hypot(ox, oy) > Math.hypot(ix, iy);
    return outward ? { x: ox, y: oy } : { x: ix, y: iy };
  };

  for (let s = 0; s < RING.length; s += POST_STEP) {
    const a = point(s, RAIL_OFFSET);
    const b = point(s + POST_STEP, RAIL_OFFSET);
    if (hasOwnWall(a.x, a.y)) continue;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1 || len > POST_STEP * 2) continue;
    const yaw = Math.atan2(b.y - a.y, b.x - a.x);
    // Two horizontal beams plus a post every 8 m.
    railParts.push(new THREE.BoxGeometry(len + 0.15, 0.26, 0.1).rotateY(yaw).translate(cx, 0.66, -cy));
    railParts.push(new THREE.BoxGeometry(len + 0.15, 0.16, 0.08).rotateY(yaw).translate(cx, 0.36, -cy));
    posts.push(new THREE.BoxGeometry(0.11, 0.8, 0.14).rotateY(yaw).translate(a.x, 0.4, -a.y));
    // Register the line as solid so the car cannot slip between posts.
    addRoadsideSolid(a.x, a.y, 0.5);
    addRoadsideSolid((a.x + b.x) / 2, (a.y + b.y) / 2, 0.5);
  }
  const steel = std({ color: 0xb6bcc2, metalness: 0.72, roughness: 0.36 });
  addMerged(group, railParts, steel, true);
  addMerged(group, posts, std({ color: 0x7d848c, metalness: 0.55, roughness: 0.5 }), true);

  // ---- speed limit signs around the loop ----
  const signLimit = speedSign("110");
  const signWarn = warningSign();
  const signPanels: THREE.BufferGeometry[] = [];
  const signPoles: THREE.BufferGeometry[] = [];
  const signCount = 14;
  for (let i = 0; i < signCount; i++) {
    const s = (i / signCount) * RING.length + 60;
    const at = point(s, RAIL_OFFSET + 1.6);
    if (hasOwnWall(at.x, at.y)) continue;
    pathAt(RING, (s + RING.length) % RING.length, q);
    // Face oncoming traffic in the direction of travel.
    const yaw = q.heading + Math.PI;
    signPoles.push(new THREE.CylinderGeometry(0.055, 0.07, 2.3, 6).translate(at.x, 1.15, -at.y));
    signPanels.push(new THREE.PlaneGeometry(0.86, 0.86).rotateY(yaw).translate(at.x, 2.15, -at.y));
    addRoadsideSolid(at.x, at.y, 0.18);
  }
  addMerged(group, signPoles, std({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.45 }), true);
  addMerged(group, signPanels, std({ map: signLimit, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide }), true);

  // ---- junction warning boards near the roundabout and the tunnel mouth ----
  const warns: THREE.BufferGeometry[] = [];
  const warnPoles: THREE.BufferGeometry[] = [];
  for (const s of [tunnelS(), roundaboutS()]) {
    const at = point(s, RAIL_OFFSET + 1.8);
    pathAt(RING, (s + RING.length) % RING.length, q);
    const yaw = q.heading + Math.PI;
    warnPoles.push(new THREE.CylinderGeometry(0.06, 0.075, 2.6, 6).translate(at.x, 1.3, -at.y));
    warns.push(new THREE.PlaneGeometry(0.95, 0.95).rotateY(yaw).translate(at.x, 2.5, -at.y));
    addRoadsideSolid(at.x, at.y, 0.18);
  }
  addMerged(group, warnPoles, std({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.45 }), true);
  addMerged(group, warns, std({ map: signWarn, roughness: 0.6, side: THREE.DoubleSide }), true);

  return group;
}

// Arc lengths nearest two landmarks, resolved once (cheap: one pass over the loop).
let cachedTunnel = -1;
let cachedRoundabout = -1;
function nearestS(x: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  const p = { x: 0, y: 0, heading: 0 };
  for (let s = 0; s < RING.length; s += 10) {
    pathAt(RING, s, p);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
function tunnelS(): number {
  if (cachedTunnel < 0) cachedTunnel = nearestS(0, TUNNEL.y - TUNNEL.half - 40);
  return cachedTunnel;
}
function roundaboutS(): number {
  if (cachedRoundabout < 0) cachedRoundabout = nearestS(250, 356);
  return cachedRoundabout;
}
