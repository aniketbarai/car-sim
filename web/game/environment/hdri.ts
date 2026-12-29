// HDRI sky: the sky for each time of day is rendered once into an equirectangular
// half-float panorama (linear light, sun above 1.0). The dome samples it, and the same panorama
// feeds the PMREM environment, so reflections and sky always agree.
//
// The panorama is generated in code, not loaded from a file, so the sky needs no assets.
// It uses the same gradient, haze, cloud, sun and star model as the old procedural dome.
import * as THREE from "three";
import { type SkyPreset } from "./sky";

export const HDRI_WIDTH = 1024;
export const HDRI_HEIGHT = 512;

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x: number, y: number) => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
};
const fbm = (x: number, y: number) => {
  let v = 0;
  let a = 0.5;
  for (let i = 0; i < 5; i++) {
    v += a * noise(x, y);
    x *= 2.02;
    y *= 2.02;
    a *= 0.5;
  }
  return v;
};
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Renders the sky for `p` into a half-float RGBA equirectangular texture. Row 0 is the bottom (nadir). */
export function generateSkyHdri(p: SkyPreset, sunPower: number): THREE.DataTexture {
  const zenith = new THREE.Color(p.zenith);
  const horizon = new THREE.Color(p.horizon);
  const haze = new THREE.Color(p.haze);
  const cloud = new THREE.Color(p.cloud);
  const sunColor = new THREE.Color(p.sunColor);
  // Game (x east, y north) -> three.js (x, y up, z = -north), as in the old dome.
  const sun = new THREE.Vector3(p.sun[0], p.sun[2], -p.sun[1]).normalize();

  const W = HDRI_WIDTH;
  const H = HDRI_HEIGHT;
  const out = new Uint16Array(W * H * 4);
  const toHalf = THREE.DataUtils.toHalfFloat;

  for (let row = 0; row < H; row++) {
    const v = (row + 0.5) / H; // 0 bottom .. 1 top
    const elevation = (v - 0.5) * Math.PI;
    const cosE = Math.cos(elevation);
    const dy = Math.sin(elevation);
    for (let col = 0; col < W; col++) {
      const u = (col + 0.5) / W;
      const azimuth = (u - 0.5) * Math.PI * 2;
      const dx = cosE * Math.cos(azimuth);
      const dz = cosE * Math.sin(azimuth);
      const h = dy;
      const up = Math.max(0, Math.min(1, h));

      // Gradient from horizon to zenith, with a haze band at the horizon.
      let r;
      let g;
      let b;
      {
        const t = Math.pow(up, 0.55);
        r = mix(horizon.r, zenith.r, t);
        g = mix(horizon.g, zenith.g, t);
        b = mix(horizon.b, zenith.b, t);
        const hz = smooth(0, 0.18, up);
        r = mix(haze.r, r, hz);
        g = mix(haze.g, g, hz);
        b = mix(haze.b, b, hz);
      }

      // Clouds: fbm sheet projected on the sky.
      if (h > 0.01) {
        const denom = Math.max(h, 0.12);
        let c = fbm((dx / denom) * 0.55, (dz / denom) * 0.55);
        c = smooth(0.52 - p.cloudAmount * 0.22, 0.86, c);
        c *= smooth(0.02, 0.22, h) * p.cloudAmount;
        const dotSun = dx * sun.x + dy * sun.y + dz * sun.z;
        const lightFactor = 0.75 + 0.35 * Math.pow(Math.max(dotSun, 0), 3);
        const k = Math.min(Math.max(c, 0), 0.85);
        r = mix(r, cloud.r * lightFactor, k);
        g = mix(g, cloud.g * lightFactor, k);
        b = mix(b, cloud.b * lightFactor, k);
      }

      // Sun disc and glow (HDR: the disc is well above 1.0).
      const d = Math.max(dx * sun.x + dy * sun.y + dz * sun.z, 0);
      const sunAmount = (Math.pow(d, 1400) * 12 + Math.pow(d, 18) * 0.28) * sunPower;
      r += sunColor.r * sunAmount;
      g += sunColor.g * sunAmount;
      b += sunColor.b * sunAmount;

      // Stars: one per pixel with a small chance, so they stay sharp in the panorama.
      if (p.stars > 0.01 && h > 0.02) {
        const s = hash(col * 1.7 + 3.1, row * 2.3 + 0.7);
        if (s > 0.9975) {
          const star = p.stars * smooth(0.02, 0.35, h) * (0.6 + 0.4 * hash(row + 9.1, col + 4.3));
          r += star;
          g += star;
          b += star;
        }
      }

      // Below the horizon fade to a dull haze so there is no hard edge.
      const below = smooth(-0.08, 0.015, h);
      r = mix(haze.r * 0.72, r, below);
      g = mix(haze.g * 0.72, g, below);
      b = mix(haze.b * 0.72, b, below);

      const i = (row * W + col) * 4;
      out[i] = toHalf(r);
      out[i + 1] = toHalf(g);
      out[i + 2] = toHalf(b);
      out[i + 3] = toHalf(1);
    }
  }

  const tex = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
