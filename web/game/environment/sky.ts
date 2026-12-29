// Procedural sky dome, sun/moon light rig and the per-time-of-day look.
import * as THREE from "three";
import { generateSkyHdri } from "./hdri";

export type TimeOfDay = "day" | "sunset" | "night";

export interface SkyPreset {
  sun: [number, number, number]; // direction of the sun in game coords (x east, y north)
  sunColor: number;
  sunIntensity: number;
  zenith: string;
  horizon: string;
  haze: string;
  cloud: string;
  cloudAmount: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  exposure: number;
  waterDeep: string;
  waterShallow: string;
  stars: number;
  headlights: boolean;
  lamps: number;
  label: string;
}

export const SKY_PRESETS: Record<TimeOfDay, SkyPreset> = {
  day: {
    sun: [0.42, 0.66, 0.62],
    sunColor: 0xfff4dc,
    sunIntensity: 2.6,
    zenith: "#1f6ec4",
    horizon: "#bcd7e8",
    haze: "#d7e6ec",
    cloud: "#ffffff",
    cloudAmount: 0.55,
    fog: 0xc3d9e6,
    fogNear: 380,
    fogFar: 3400,
    hemiSky: 0xcfe4ff,
    hemiGround: 0x4b5a3c,
    hemiIntensity: 0.55,
    exposure: 1.02,
    waterDeep: "#0b3d5c",
    waterShallow: "#2f9fb0",
    stars: 0,
    headlights: false,
    lamps: 0,
    label: "Day",
  },
  sunset: {
    sun: [-0.72, -0.08, 0.5],
    sunColor: 0xffb078,
    sunIntensity: 2.2,
    zenith: "#28477f",
    horizon: "#f0a878",
    haze: "#f4c79a",
    cloud: "#ffd7b8",
    cloudAmount: 0.7,
    fog: 0xe7b58f,
    fogNear: 340,
    fogFar: 3000,
    hemiSky: 0xf2c39a,
    hemiGround: 0x40372f,
    hemiIntensity: 0.5,
    exposure: 1.05,
    waterDeep: "#123a55",
    waterShallow: "#5d8f9d",
    stars: 0.15,
    headlights: true,
    lamps: 0.55,
    label: "Golden hour",
  },
  night: {
    sun: [0.3, 0.55, -0.7],
    sunColor: 0x9db4de,
    sunIntensity: 0.55,
    zenith: "#050a18",
    horizon: "#1a2740",
    haze: "#243349",
    cloud: "#2b3a52",
    cloudAmount: 0.35,
    fog: 0x101a2b,
    fogNear: 220,
    fogFar: 2200,
    hemiSky: 0x2c3f68,
    hemiGround: 0x0e131d,
    hemiIntensity: 0.5,
    exposure: 1.25,
    waterDeep: "#030f1c",
    waterShallow: "#0d2b3c",
    stars: 1,
    headlights: true,
    lamps: 1,
    label: "Night",
  },
};

export interface SkyRig {
  dome: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  material: THREE.ShaderMaterial;
  apply: (t: TimeOfDay) => SkyPreset;
  dispose: () => void;
}

export function createSky(): SkyRig {
  const geometry = new THREE.SphereGeometry(3600, 32, 20);
  // The dome shows the HDRI panorama for the current time of day (see hdri.ts).
  const blank = new THREE.DataTexture(new Uint16Array([0, 0, 0, 0]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  blank.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSky: { value: blank },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSky;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        // Equirectangular lookup, matching three.js' own mapping.
        vec2 uv = vec2(atan(dir.z, dir.x) * 0.15915494 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) * 0.31830989 + 0.5);
        gl_FragColor = vec4(texture2D(uSky, uv).rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const dome = new THREE.Mesh(geometry, material);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  dome.matrixAutoUpdate = false;
  dome.name = "sky";

  const sun = new THREE.DirectionalLight(0xfff4dc, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.04;
  const cam = sun.shadow.camera as THREE.OrthographicCamera;
  cam.left = -70;
  cam.right = 70;
  cam.top = 70;
  cam.bottom = -70;
  cam.near = 1;
  cam.far = 600;
  cam.updateProjectionMatrix();
  const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x4b5a3c, 0.55);

  let current: THREE.DataTexture = blank;
  const apply = (t: TimeOfDay) => {
    const p = SKY_PRESETS[t];
    const sunPower = t === "night" ? 0.35 : 1;
    const hdri = generateSkyHdri(p, sunPower);
    material.uniforms.uSky.value = hdri;
    if (current !== blank) current.dispose();
    current = hdri;
    // Game (x east, y north) -> three.js (x, y up, z = -north)
    const dir = new THREE.Vector3(p.sun[0], p.sun[2], -p.sun[1]).normalize();
    sun.color.set(p.sunColor);
    sun.intensity = p.sunIntensity;
    sun.position.copy(dir).multiplyScalar(260);
    hemi.color.set(p.hemiSky);
    hemi.groundColor.set(p.hemiGround);
    hemi.intensity = p.hemiIntensity;
    return p;
  };

  return {
    dome,
    sun,
    hemi,
    material,
    apply,
    dispose() {
      geometry.dispose();
      material.dispose();
      blank.dispose();
      if (current !== blank) current.dispose();
    },
  };
}
