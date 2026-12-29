// Colour grading: the frame is rendered in linear HDR, graded, then tone mapped and encoded to sRGB
// by OutputPass. Each time of day has its own grade: contrast, saturation, shadow lift, highlight
// gain, and a vignette.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { type TimeOfDay } from "./sky";
import { type Quality } from "./types";

export interface Grade {
  contrast: number;
  saturation: number;
  /** Colour added to the shadows (linear). */
  lift: [number, number, number];
  /** Colour multiplied into the highlights (linear). */
  gain: [number, number, number];
  vignette: number;
}

export const GRADES: Record<TimeOfDay, Grade> = {
  day: {
    contrast: 1.06,
    saturation: 1.08,
    lift: [0.0, 0.004, 0.01],
    gain: [1.03, 1.0, 0.95],
    vignette: 0.18,
  },
  sunset: {
    contrast: 1.1,
    saturation: 1.14,
    lift: [0.02, 0.008, 0.03],
    gain: [1.08, 0.98, 0.86],
    vignette: 0.28,
  },
  night: {
    contrast: 1.12,
    saturation: 0.78,
    lift: [0.005, 0.012, 0.03],
    gain: [0.92, 0.98, 1.08],
    vignette: 0.35,
  },
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uContrast: { value: 1 },
    uSaturation: { value: 1 },
    uLift: { value: new THREE.Vector3() },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uVignette: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast, uSaturation, uVignette;
    uniform vec3 uLift, uGain;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;
      // Contrast around linear mid grey.
      c = (c - 0.18) * uContrast + 0.18;
      // Saturation about Rec. 709 luma.
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSaturation);
      // Lift the shadows and gain the highlights.
      float hi = clamp(l, 0.0, 1.0);
      c = c + uLift * (1.0 - hi);
      c = c * mix(vec3(1.0), uGain, hi);
      // Vignette.
      vec2 d = vUv - 0.5;
      float v = 1.0 - uVignette * smoothstep(0.25, 0.75, dot(d, d) * 2.0);
      gl_FragColor = vec4(max(c, vec3(0.0)) * v, texel.a);
    }
  `,
};

export interface ColorGrade {
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  resize: (w: number, h: number) => void;
  setQuality: (q: Quality) => void;
  setTimeOfDay: (t: TimeOfDay) => void;
  dispose: () => void;
}

export function createColorGrade(renderer: THREE.WebGLRenderer, quality: Quality, t: TimeOfDay): ColorGrade {
  const samples = (q: Quality) => (q === "low" ? 0 : 4);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: samples(quality) });
  const composer = new EffectComposer(renderer, target);
  const scenePass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  composer.addPass(scenePass);
  // Bloom on the linear HDR frame: only what is brighter than the threshold (sun glints, headlamps,
  // tail lamps, the sun disc in the sky) glows. Off on low quality.
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.55, 1.0);
  bloom.enabled = quality !== "low";
  composer.addPass(bloom);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  composer.addPass(new OutputPass());

  const apply = (g: Grade) => {
    const u = grade.uniforms;
    u.uContrast.value = g.contrast;
    u.uSaturation.value = g.saturation;
    (u.uLift.value as THREE.Vector3).set(...g.lift);
    (u.uGain.value as THREE.Vector3).set(...g.gain);
    u.uVignette.value = g.vignette;
  };
  apply(GRADES[t]);

  return {
    render(scene, camera) {
      scenePass.scene = scene;
      scenePass.camera = camera;
      composer.render();
    },
    resize(w, h) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
      bloom.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
    },
    setQuality(q) {
      bloom.enabled = q !== "low";
      // The composer's two buffers are clones, so both need the new sample count.
      for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
        rt.samples = samples(q);
        rt.dispose();
      }
    },
    setTimeOfDay(next) {
      apply(GRADES[next]);
    },
    dispose() {
      composer.dispose();
    },
  };
}
