// Mumbai-style street network: a few wide arterials, and narrow lanes subdivided through the
// blocks between them. Pure data, no rendering. Coordinates are game metres (x east, y north).
import { mulberry32 } from "@/game/world";

export interface Point {
  x: number;
  y: number;
}

export interface Segment {
  a: Point;
  b: Point;
  /** Full road width in metres. */
  width: number;
  kind: "arterial" | "lane";
}

export interface Block {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Network {
  segments: Segment[];
  blocks: Block[];
  extent: number;
}

export const NETWORK = {
  extent: 320,
  arterialWidth: 12,
  laneWidth: 4,
  /** A block is split again while its longer side is above this, in metres. */
  maxBlockSide: 86,
  /** Minimum length of a block side after a split. */
  minBlockSide: 30,
} as const;

/** Builds the network. The same seed always gives the same network. */
export function buildNetwork(seed = 2024): Network {
  const rand = mulberry32(seed);
  const { extent, arterialWidth, laneWidth, maxBlockSide, minBlockSide } = NETWORK;
  const segments: Segment[] = [];
  const blocks: Block[] = [];

  // Arterials: even spacing with a little jitter, so the blocks differ in size but none is tiny.
  const axis = (count: number) => {
    const step = (2 * extent) / (count - 1);
    return Array.from({ length: count }, (_, i) => {
      if (i === 0) return -extent;
      if (i === count - 1) return extent;
      return -extent + i * step + (rand() - 0.5) * step * 0.2;
    });
  };
  const xs = axis(5);
  const ys = axis(5);
  for (const x of xs) segments.push({ a: { x, y: -extent }, b: { x, y: extent }, width: arterialWidth, kind: "arterial" });
  for (const y of ys) segments.push({ a: { x: -extent, y }, b: { x: extent, y }, width: arterialWidth, kind: "arterial" });

  // Blocks between the arterials, each split again into narrow-lane blocks.
  const split = (b: Block, depth: number) => {
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    const longer = Math.max(w, h);
    // Only the longer side is split, and only when both pieces keep the minimum size.
    const canSplit = longer > maxBlockSide && depth < 6 && longer * 0.36 >= minBlockSide;
    if (!canSplit) {
      blocks.push(b);
      return;
    }
    // Split across the longer side at a rough fraction, so no two lanes line up exactly.
    const f = 0.36 + rand() * 0.28;
    if (w >= h) {
      const x = b.x0 + w * f;
      segments.push({ a: { x, y: b.y0 }, b: { x, y: b.y1 }, width: laneWidth, kind: "lane" });
      split({ ...b, x1: x }, depth + 1);
      split({ ...b, x0: x }, depth + 1);
    } else {
      const y = b.y0 + h * f;
      segments.push({ a: { x: b.x0, y }, b: { x: b.x1, y }, width: laneWidth, kind: "lane" });
      split({ ...b, y1: y }, depth + 1);
      split({ ...b, y0: y }, depth + 1);
    }
  };
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      split({ x0: xs[i], y0: ys[j], x1: xs[i + 1], y1: ys[j + 1] }, 0);
    }
  }
  return { segments, blocks, extent };
}
