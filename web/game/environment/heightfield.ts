// The coastal height field: mountains, ridges and distant headlands in metres above the
// land datum. It is the single source for the displacement map (see displacement.ts).
import { ringDistance } from "@/game/world";
import { smoothstep, valueNoise2D } from "./common";

/** Extent of the displacement map: it covers x and y in [-span, span] metres. */
export const HEIGHTFIELD = {
  span: 2400,
  /** Heights below this are sea or flat ground and get no mountain geometry. */
  floor: 1.4,
} as const;

/** Returns the height in metres at game coordinates (x east, y north). */
export function createHeightfield(seed = 913): (x: number, y: number) => number {
  const noise = valueNoise2D(seed);
  return (x, y) => {
    const d = ringDistance(x, y);
    if (d < 26) return 0;
    // Keep the beach and the open water clear.
    if (y < -418 && y > -480 && Math.abs(x) < 520) return 0;
    const out = d - 26;
    const r = Math.max(1, Math.hypot(x, y));
    const seaward = smoothstep(-0.2, 0.5, -y / r);
    const ramp = smoothstep(0, 460, out);
    const ridge = noise(x * 0.0016, y * 0.0016) * 0.72 + noise(x * 0.0053, y * 0.0053) * 0.28;
    let h = ramp * (34 + 200 * ridge) * (1 - seaward * 0.94);
    // Distant headlands and islands out at sea.
    const far = smoothstep(380, 1150, out);
    h = Math.max(h, seaward * far * (24 + 170 * ridge) * smoothstep(0.34, 0.78, ridge));
    return h;
  };
}
