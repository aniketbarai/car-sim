// Procedural sky dome, sun/moon light rig and the per-time-of-day look.
import * as THREE from "three";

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
    fogNear: 260,
    fogFar: 2300,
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
    fogNear: 220,
    fogFar: 2100,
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
    fogNear: 150,
    fogFar: 1600,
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
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color("#1f6ec4") },
      uHorizon: { value: new THREE.Color("#bcd7e8") },
      uHaze: { value: new THREE.Color("#d7e6ec") },
      uCloud: { value: new THREE.Color("#ffffff") },
      uSunColor: { value: new THREE.Color("#fff4dc") },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.2).normalize() },
      uSunPower: { value: 1 },
      uStars: { value: 0 },
      uCloudAmount: { value: 0.5 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uHaze, uCloud, uSunColor, uSunDir;
      uniform float uSunPower, uStars, uCloudAmount, uTime;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p *= 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = dir.y;
        float up = clamp(h, 0.0, 1.0);

        vec3 sky = mix(uHorizon, uZenith, pow(up, 0.55));
        // Haze band just above the horizon.
        sky = mix(uHaze, sky, smoothstep(0.0, 0.18, up));

        // Clouds: a cheap fbm sheet projected on the sky.
        if (h > 0.01) {
          vec2 uv = dir.xz / max(h, 0.12) * 0.55 + vec2(uTime * 0.004, uTime * 0.0016);
          float c = fbm(uv);
          c = smoothstep(0.52 - uCloudAmount * 0.22, 0.86, c);
          c *= smoothstep(0.02, 0.22, h) * uCloudAmount;
          vec3 lit = uCloud * (0.75 + 0.35 * pow(max(dot(dir, uSunDir), 0.0), 3.0));
          sky = mix(sky, lit, clamp(c, 0.0, 0.85));
        }

        // Sun/moon disc and glow.
        float d = max(dot(dir, uSunDir), 0.0);
        sky += uSunColor * (pow(d, 1400.0) * 12.0 + pow(d, 18.0) * 0.28) * uSunPower;

        // Stars.
        if (uStars > 0.01 && h > 0.02) {
          vec2 grid = floor(dir.xz / max(h, 0.15) * 190.0);
          float s = step(0.9975, hash(grid));
          sky += vec3(s) * uStars * smoothstep(0.02, 0.35, h) * (0.6 + 0.4 * hash(grid + 3.0));
        }

        // Below the horizon fade to a dull haze so the dome never shows a hard edge.
        sky = mix(uHaze * 0.72, sky, smoothstep(-0.08, 0.015, h));

        gl_FragColor = vec4(sky, 1.0);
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

  const apply = (t: TimeOfDay) => {
    const p = SKY_PRESETS[t];
    material.uniforms.uZenith.value.set(p.zenith);
    material.uniforms.uHorizon.value.set(p.horizon);
    material.uniforms.uHaze.value.set(p.haze);
    material.uniforms.uCloud.value.set(p.cloud);
    material.uniforms.uCloudAmount.value = p.cloudAmount;
    material.uniforms.uSunColor.value.set(p.sunColor);
    material.uniforms.uSunPower.value = t === "night" ? 0.35 : 1;
    material.uniforms.uStars.value = p.stars;
    // Game (x east, y north) -> three.js (x, y up, z = -north)
    const dir = new THREE.Vector3(p.sun[0], p.sun[2], -p.sun[1]).normalize();
    material.uniforms.uSunDir.value.copy(dir);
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
    },
  };
}
