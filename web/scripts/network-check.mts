// Street network checks. Run from web/:
//   node --experimental-strip-types --import ./scripts/register-ts.mjs scripts/network-check.mts
import { buildNetwork, NETWORK, type Point } from "../game/city/network.ts";

const net = buildNetwork();
let failures = 0;
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) failures++;
};

const arterials = net.segments.filter((s) => s.kind === "arterial");
const lanes = net.segments.filter((s) => s.kind === "lane");
check(arterials.length === 10, `arterials: ${arterials.length} (expected 10)`);
check(lanes.length > 20, `narrow lanes: ${lanes.length}`);
check(lanes.every((s) => s.width === NETWORK.laneWidth), "lanes are the narrow width");
check(
  net.segments.every((s) => [s.a, s.b].every((p) => Math.abs(p.x) <= net.extent + 1e-6 && Math.abs(p.y) <= net.extent + 1e-6)),
  "every segment stays inside the extent",
);
check(
  net.segments.every((s) => Number.isFinite(s.a.x) && Number.isFinite(s.b.y)),
  "all coordinates are finite",
);
const sides = net.blocks.flatMap((b) => [b.x1 - b.x0, b.y1 - b.y0]);
check(Math.min(...sides) >= NETWORK.minBlockSide - 1e-6, `smallest block side ${Math.min(...sides).toFixed(1)} m`);
check(Math.max(...sides) <= NETWORK.maxBlockSide + 1e-6, `largest block side ${Math.max(...sides).toFixed(1)} m (max ${NETWORK.maxBlockSide})`);
const area = net.blocks.reduce((s, b) => s + (b.x1 - b.x0) * (b.y1 - b.y0), 0);
check(Math.abs(area - (2 * net.extent) ** 2) < 1, `blocks tile the extent (area ${area.toFixed(0)} m²)`);

// Every lane end must sit on an arterial or another lane, so nothing dead-ends in the middle.
const onNetwork = (p: Point) =>
  net.segments.some((s) => {
    const dx = s.b.x - s.a.x;
    const dy = s.b.y - s.a.y;
    const len2 = dx * dx + dy * dy;
    const t = Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / len2));
    return Math.hypot(s.a.x + dx * t - p.x, s.a.y + dy * t - p.y) < 0.5;
  });
const dangling = lanes.filter((s) => ![s.a, s.b].every(onNetwork)).length;
check(dangling === 0, `dangling lane ends: ${dangling}`);

console.log(failures === 0 ? "network: all checks passed" : `network: ${failures} check(s) failed`);
process.exitCode = failures === 0 ? 0 : 1;
