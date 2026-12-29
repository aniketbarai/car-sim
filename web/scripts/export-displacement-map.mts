// Writes the coastal height field as a 16-bit grayscale PNG displacement map.
// Black = sea level / flat ground, white = 256 m. The PNG covers
// [-span, span] metres on both axes: row 0 is the north edge, column 0 the west edge.
//
// Run from web/:  node --experimental-strip-types --import ./scripts/register-ts.mjs scripts/export-displacement-map.mts [out.png] [res]
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDisplacementMap } from "../game/environment/displacement.ts";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? resolve(webRoot, "public/displacement-map.png"));
const res = Number(process.argv[3] ?? 2048);

const map = buildDisplacementMap(res);
// Fixed range so the PNG value maps back to metres: metres = value / 65535 * RANGE_M.
const RANGE_M = 256;
if (map.max > RANGE_M) throw new Error(`peak ${map.max.toFixed(1)} m exceeds the ${RANGE_M} m range`);

// 16-bit grayscale scanlines: filter byte 0, then big-endian samples.
const raw = Buffer.alloc(res * (1 + res * 2));
for (let row = 0; row < res; row++) {
  const base = row * (1 + res * 2);
  raw[base] = 0;
  for (let col = 0; col < res; col++) {
    const v = Math.round((Math.max(0, map.heights[row * res + col]) / RANGE_M) * 65535);
    raw.writeUInt16BE(v, base + 1 + col * 2);
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(res, 0);
ihdr.writeUInt32BE(res, 4);
ihdr[8] = 16; // bit depth
ihdr[9] = 0; // grayscale
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, png);
console.log(
  `wrote ${out} (${res}x${res}, 16-bit grayscale, ${png.length} bytes) ` +
    `heights ${map.min.toFixed(1)}..${map.max.toFixed(1)} m, span ±${map.span} m`,
);
