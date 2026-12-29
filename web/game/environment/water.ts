// Shader-driven sea: fresnel, sun glitter, shore foam and fog. One plane at sea level
// underlies the whole world; the coastline geometry reveals it.
import * as THREE from "three";
import { COAST } from "@/game/world";
import { type SkyPreset } from "./sky";

export interface Water {
  mesh: THREE.Mesh;
  apply: (p: SkyPreset) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export function createWater(preset: SkyPreset): Water {
  const geometry = new THREE.PlaneGeometry(9000, 9000, 1, 1).rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(preset.waterDeep) },
        uShallow: { value: new THREE.Color(preset.waterShallow) },
        uSunColor: { value: new THREE.Color(preset.sunColor) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.2).normalize() },
        uSunPower: { value: 1 },
        uWave: { value: 1 },
        uShoreZ: { value: -COAST.shoreline },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime, uSunPower, uWave, uShoreZ;
      uniform vec3 uDeep, uShallow, uSunColor, uSunDir;
      varying vec3 vWorld;

      void main() {
        vec3 V = normalize(cameraPosition - vWorld);
        vec2 p = vWorld.xz;
        float t = uTime;

        // Analytic wave slopes (three crossing wave trains).
        vec2 grad = vec2(0.0);
        grad += vec2(cos(p.x * 0.15 + t * 1.25), cos(p.y * 0.11 + t * 1.05)) * 0.05;
        grad += vec2(cos((p.x + p.y) * 0.31 + t * 2.1), cos((p.x - p.y) * 0.27 + t * 1.75)) * 0.032;
        grad += vec2(cos(p.x * 0.92 - p.y * 0.71 + t * 3.1), cos(p.x * 0.62 + p.y * 0.83 + t * 3.7)) * 0.013;
        vec3 N = normalize(vec3(-grad.x * uWave, 1.0, -grad.y * uWave));

        float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
        // Shallows: a band along the open shore and inside the bay.
        float shoreBand = 1.0 - smoothstep(0.0, 60.0, abs(vWorld.z - uShoreZ));
        float bayBand = (1.0 - smoothstep(110.0, 152.0, abs(vWorld.x))) * (1.0 - smoothstep(0.0, 58.0, abs(vWorld.z - 437.0)));
        float shallow = clamp(max(shoreBand, bayBand), 0.0, 1.0);

        vec3 col = mix(uDeep, uShallow, clamp(shallow * 0.75 + fres * 0.5, 0.0, 1.0));
        col += uShallow * fres * 0.18;

        // Sun glitter.
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 320.0) * 3.2 + pow(max(dot(N, H), 0.0), 44.0) * 0.22;
        col += uSunColor * spec * uSunPower;

        // Foam ribbons near the beach and against the bay walls.
        float ripple = sin(p.x * 0.32 + t * 0.9 + sin(p.y * 0.21)) * 0.5 + 0.5;
        float foam = smoothstep(0.62, 1.0, ripple) * smoothstep(0.35, 0.95, shallow);
        float edgeFoam = smoothstep(0.82, 1.0, shallow) * 0.5;
        col = mix(col, vec3(0.86, 0.92, 0.93), clamp(foam * 0.7 + edgeFoam, 0.0, 0.85));

        // Fade into the horizon haze.
        col = mix(col, uShallow * 0.55, smoothstep(700.0, 2600.0, length(vWorld.xz)));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = COAST.waterY;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  mesh.name = "sea";

  const uniforms = material.uniforms;
  const sunDir = new THREE.Vector3(0.4, 0.6, -0.2);

  return {
    mesh,
    apply(p: SkyPreset) {
      (uniforms.uDeep.value as THREE.Color).set(p.waterDeep);
      (uniforms.uShallow.value as THREE.Color).set(p.waterShallow);
      (uniforms.uSunColor.value as THREE.Color).set(p.sunColor);
      sunDir.set(p.sun[0], p.sun[2], -p.sun[1]).normalize();
      (uniforms.uSunDir.value as THREE.Vector3).copy(sunDir);
      uniforms.uSunPower.value = p.sunIntensity / 2.6;
    },
    update(dt: number) {
      uniforms.uTime.value += Math.min(dt, 0.05);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
