// City buildings: four facade styles, shopfronts, roofs and rooftop clutter, all merged
// into a handful of draw calls.
import * as THREE from "three";
import { CITY, mulberry32 } from "@/game/world";
import { addMerged, canvasTexture, flat, std } from "./common";
import { type Quality } from "./types";

function facade(wall: string, frame: string, glassTop: string, glassBottom: string, w: number, h: number) {
  return canvasTexture(128, 112, (g) => {
    g.fillStyle = wall;
    g.fillRect(0, 0, 128, 112);
    const x = (128 - w) / 2;
    const y = (112 - h) / 2;
    g.fillStyle = frame;
    g.fillRect(x - 4, y - 4, w + 8, h + 10);
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, glassTop);
    grad.addColorStop(1, glassBottom);
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
    g.fillStyle = frame;
    g.fillRect(x + w / 2 - 2, y, 4, h);
    g.fillStyle = "rgba(0,0,0,0.18)";
    g.fillRect(0, 108, 128, 4);
    // Occasional lit window in the evening.
    g.fillStyle = "rgba(255,236,190,0.22)";
    if (w > 90) g.fillRect(x + 8, y + 10, 16, 18);
  });
}

// Visual-only landmarks beyond the city grid: glass towers and a Victorian clock tower with a
// spire, so the skyline reads like the reference city. They have no collision.
function skyline(group: THREE.Group, cast: boolean) {
  const glass = std({ color: 0x46657f, roughness: 0.22, metalness: 0.35 });
  const glassBright = std({ color: 0x8fb4cc, roughness: 0.18, metalness: 0.4 });
  const brick = std({ color: 0x8f3f2e, roughness: 0.9 });
  const stone = std({ color: 0xd9cbb0, roughness: 0.85 });
  const towers: THREE.BufferGeometry[] = [];
  const towerLight: THREE.BufferGeometry[] = [];
  const bricks: THREE.BufferGeometry[] = [];
  const stones: THREE.BufferGeometry[] = [];
  const glassSpots: [number, number, number, number][] = [
    [-372, 150, 22, 118],
    [-388, 30, 18, 96],
    [-352, -92, 16, 74],
    [-380, -186, 20, 132],
  ];
  for (const [x, y, w, h] of glassSpots) {
    towers.push(new THREE.BoxGeometry(w, h, w * 0.9).translate(x, h / 2, -y));
    // Horizontal floor bands catch the light.
    for (let f = 12; f < h; f += 9) {
      towerLight.push(new THREE.BoxGeometry(w + 0.4, 0.5, w * 0.9 + 0.4).translate(x, f, -y));
    }
  }
  // Victorian clock tower: brick base, stone bands, tapered spire.
  const cx = -334;
  const cz = -40;
  bricks.push(new THREE.BoxGeometry(14, 52, 14).translate(cx, 26, cz));
  for (let i = 0; i < 3; i++) stones.push(new THREE.BoxGeometry(15, 1.2, 15).translate(cx, 14 + i * 16, cz));
  stones.push(new THREE.BoxGeometry(11, 14, 11).translate(cx, 59, cz));
  stones.push(new THREE.CylinderGeometry(7.5, 8.5, 2, 4).rotateY(Math.PI / 4).translate(cx, 67, cz));
  stones.push(new THREE.ConeGeometry(7.5, 22, 4).rotateY(Math.PI / 4).translate(cx, 79, cz));
  // Clock faces on the four sides.
  const face = new THREE.MeshStandardMaterial({ color: 0xf2ecd9, roughness: 0.5, emissive: 0x332a18 });
  const faces = [
    new THREE.CircleGeometry(3.2, 20).translate(cx, 52, cz + 7.02),
    new THREE.CircleGeometry(3.2, 20).rotateY(Math.PI).translate(cx, 52, cz - 7.02),
    new THREE.CircleGeometry(3.2, 20).rotateY(Math.PI / 2).translate(cx + 7.02, 52, cz),
    new THREE.CircleGeometry(3.2, 20).rotateY(-Math.PI / 2).translate(cx - 7.02, 52, cz),
  ];
  addMerged(group, towers, glass, cast);
  addMerged(group, towerLight, glassBright, false);
  addMerged(group, bricks, brick, cast);
  addMerged(group, stones, stone, cast);
  addMerged(group, faces, face, false);
}

export function buildBuildings(quality: Quality): THREE.Group {
  const group = new THREE.Group();
  group.name = "buildings";
  const styles = [
    facade("#8f3f2e", "#d9cbb0", "#8fb4cc", "#2c4256", 56, 66), // Victorian red brick, stone surrounds
    facade("#d8cfbc", "#6c675c", "#9fc0d6", "#34495c", 70, 56), // plaster
    facade("#55687a", "#2b3945", "#b4d3e8", "#46657f", 120, 100), // glass office
    facade("#9b9d9c", "#d5d6d2", "#86a5b8", "#26353f", 108, 54), // concrete
  ];
  const shop = canvasTexture(256, 112, (g) => {
    g.fillStyle = "#3a3733";
    g.fillRect(0, 0, 256, 112);
    ["#b0392e", "#1f6f5c"].forEach((awning, i) => {
      const x = i * 128;
      g.fillStyle = "#263844";
      g.fillRect(x + 8, 36, 74, 72);
      g.fillRect(x + 90, 36, 30, 76);
      g.fillStyle = awning;
      g.fillRect(x + 4, 16, 120, 18);
      g.fillStyle = "rgba(255,240,200,0.5)";
      g.fillRect(x + 14, 70, 60, 6);
    });
  });

  const walls: THREE.BufferGeometry[][] = [[], [], [], []];
  const shops: THREE.BufferGeometry[] = [];
  const roofs: THREE.BufferGeometry[] = [];
  const units: THREE.BufferGeometry[] = [];
  const rand = mulberry32(8);
  const wall = (width: number, height: number, bay: number, floor: number, base = 0) => {
    const g = new THREE.PlaneGeometry(width, height).translate(0, height / 2 + base, 0);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const nx = Math.max(1, Math.round(width / bay));
    const ny = Math.max(1, Math.round(height / floor));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * nx, uv.getY(i) * ny);
    return g;
  };
  for (const b of CITY.buildings) {
    const w = b.x1 - b.x0;
    const d = b.y1 - b.y0;
    const cx = (b.x0 + b.x1) / 2;
    const cz = -(b.y0 + b.y1) / 2;
    const sides = [
      [w, 0, d / 2, 0],
      [w, 0, -d / 2, Math.PI],
      [d, w / 2, 0, Math.PI / 2],
      [d, -w / 2, 0, -Math.PI / 2],
    ] as [number, number, number, number][];
    for (const [width, dx, dz, yaw] of sides) {
      walls[b.style].push(wall(width, b.height - 3.5, 4, 3.5, 3.5).rotateY(yaw).translate(cx + dx, 0, cz + dz));
      shops.push(wall(width, 3.5, 8, 3.5).rotateY(yaw).translate(cx + dx, 0, cz + dz));
    }
    roofs.push(flat(b.x0, b.y0, b.x1, b.y1, b.height));
    for (const [width, dx, dz, yaw] of sides) {
      units.push(new THREE.BoxGeometry(width, 0.6, 0.3).rotateY(yaw).translate(cx + dx, b.height + 0.3, cz + dz));
    }
    units.push(new THREE.BoxGeometry(3, 1.6, 2.4).translate(cx + (rand() - 0.5) * w * 0.5, b.height + 0.8, cz + (rand() - 0.5) * d * 0.5));
    // Water tank on some roofs.
    if (rand() < 0.4) {
      units.push(
        new THREE.CylinderGeometry(1.1, 1.1, 2.2, 8).translate(cx + (rand() - 0.5) * w * 0.4, b.height + 1.1, cz + (rand() - 0.5) * d * 0.4),
      );
    }
  }
  const cast = quality !== "low";
  walls.forEach((parts, i) =>
    addMerged(group, parts, std({ map: styles[i], roughness: i === 2 ? 0.25 : 0.85, metalness: i === 2 ? 0.3 : 0 }), cast),
  );
  addMerged(group, shops, std({ map: shop, roughness: 0.6 }), cast);
  addMerged(group, roofs, std({ color: 0x5c5a57, roughness: 0.95 }), false);
  addMerged(group, units, std({ color: 0x8d8a83, roughness: 0.9 }), cast);
  skyline(group, cast);
  return group;
}
