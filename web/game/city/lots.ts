// Buildings for the street network: each block is packed with lots, dense and tall toward the
// centre, with courtyards and two malls. Output uses the same Building shape as the grid city.
import { mulberry32, type Building } from "@/game/world";
import { type Network } from "./network";

export const LOTS = {
  minLot: 12,
  maxLot: 22,
  setback: 1.2,
  storey: 3.5,
} as const;

export interface Lots {
  lots: Building[];
  malls: Building[];
}

export function buildLots(net: Network, seed = 8): Lots {
  const rand = mulberry32(seed);
  const lots: Building[] = [];
  const cx = 0;
  const cy = 0;
  const maxDist = net.extent * 1.1;
  // Two malls in the biggest blocks nearest the centre. Those blocks get no ordinary lots.
  const malls: Building[] = [];
  const mallBlocks = new Set(
    [...net.blocks]
      .filter((b) => (b.x1 - b.x0) * (b.y1 - b.y0) > 2500)
      .sort((p, q) => Math.hypot((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2) - Math.hypot((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2))
      .slice(0, 2),
  );
  for (const b of mallBlocks) {
    malls.push({ x0: b.x0 + 4, y0: b.y0 + 4, x1: b.x1 - 4, y1: b.y1 - 4, height: LOTS.storey * 8, style: 2 });
  }

  for (const b of net.blocks) {
    if (mallBlocks.has(b)) continue;
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    const centre = Math.hypot((b.x0 + b.x1) / 2 - cx, (b.y0 + b.y1) / 2 - cy);
    const downtown = Math.max(0, 1 - centre / maxDist);
    const cols = Math.max(1, Math.round(w / ((LOTS.minLot + LOTS.maxLot) / 2)));
    const rows = Math.max(1, Math.round(h / ((LOTS.minLot + LOTS.maxLot) / 2)));
    const lw = w / cols;
    const lh = h / rows;
    // The middle of a large block is a courtyard, as in the grid city.
    const courtyard = cols >= 3 && rows >= 3 ? [Math.floor(cols / 2), Math.floor(rows / 2)] : null;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        if (courtyard && i === courtyard[0] && j === courtyard[1]) continue;
        const x0 = b.x0 + i * lw + LOTS.setback;
        const y0 = b.y0 + j * lh + LOTS.setback;
        const x1 = b.x0 + (i + 1) * lw - LOTS.setback;
        const y1 = b.y0 + (j + 1) * lh - LOTS.setback;
        if (x1 - x0 < 4 || y1 - y0 < 4) continue;
        const storeys = Math.round(2 + rand() * 4 + downtown * downtown * rand() * 16);
        lots.push({ x0, y0, x1, y1, height: LOTS.storey * storeys, style: Math.floor(rand() * 4) });
      }
    }
  }
  return { lots, malls };
}
