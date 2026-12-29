// Environment manager: assembles the coastal world and owns lighting, sky, water,
// time of day and quality.
import * as THREE from "three";
import { CITY } from "@/game/world";
import { type Traffic } from "@/game/traffic";
import { SKY_PRESETS, createSky, type SkyPreset, type TimeOfDay } from "./sky";
import { createWater } from "./water";
import { buildTerrain } from "./terrain";
import { buildRoads } from "./roads";
import { buildBuildings } from "./buildings";
import { buildProps } from "./props";
import { buildMovers } from "./movers";
import { buildFurniture } from "./furniture";
import { createColorGrade } from "./grade";
import { disposeTree } from "./common";
import { type Environment, type EnvironmentOptions, type Quality } from "./types";

export function createEnvironment(world: Traffic, opts: EnvironmentOptions): Environment {
  const { renderer } = opts;
  const scene = new THREE.Scene();
  let quality = opts.quality;
  let preset: SkyPreset = SKY_PRESETS[opts.timeOfDay];

  scene.fog = new THREE.Fog(preset.fog, preset.fogNear, preset.fogFar);

  // ---- sky and lights ----
  const sky = createSky();
  scene.add(sky.dome, sky.sun, sky.sun.target, sky.hemi);
  scene.background = new THREE.Color(preset.fog);
  const grade = createColorGrade(renderer, quality, opts.timeOfDay);

  // ---- world geometry ----
  const water = createWater(preset);
  scene.add(water.mesh);
  const terrain = buildTerrain(quality, CITY.buildings);
  const roads = buildRoads();
  const buildings = buildBuildings(quality);
  const props = buildProps(quality);
  const movers = buildMovers(world, quality);
  const furniture = buildFurniture();
  scene.add(terrain, roads, buildings, furniture, props.group, movers.group);
  roads.traverse((o) => {
    o.receiveShadow = true;
  });

  // ---- reflections ----
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envMap: THREE.Texture;
  const buildEnvMap = (p: SkyPreset) => {
    const envScene = new THREE.Scene();
    const dome = sky.dome.clone();
    dome.position.set(0, 0, 0);
    dome.updateMatrix();
    envScene.add(dome);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(p.waterDeep) }),
    );
    ground.position.y = -6;
    envScene.add(ground);
    const target = pmrem.fromScene(envScene, 0.03, 1, 5000);
    envScene.remove(dome, ground);
    ground.geometry.dispose();
    (ground.material as THREE.Material).dispose();
    return target.texture;
  };
  envMap = buildEnvMap(preset);
  scene.environment = envMap;
  scene.environmentIntensity = 0.55;

  // ---- shading setup ----
  const applyPreset = (t: TimeOfDay) => {
    preset = SKY_PRESETS[t];
    sky.apply(t);
    grade.setTimeOfDay(t);
    water.apply(preset);
    scene.fog = new THREE.Fog(preset.fog, preset.fogNear, preset.fogFar);
    (scene.background as THREE.Color).set(preset.fog);
    renderer.toneMappingExposure = preset.exposure;
    scene.environmentIntensity = t === "night" ? 0.3 : 0.55;
    props.setNight(t === "day" ? 0 : t === "sunset" ? 0.55 : 1);
    movers.setNight(t === "day" ? 0 : t === "sunset" ? 0.6 : 1);
    const previous = envMap;
    envMap = buildEnvMap(preset);
    scene.environment = envMap;
    previous.dispose();
    const low = quality === "low";
    const size = low ? 1024 : quality === "medium" ? 2048 : 4096;
    if (sky.sun.shadow.mapSize.x !== size) {
      sky.sun.shadow.mapSize.set(size, size);
      if (sky.sun.shadow.map) {
        sky.sun.shadow.map.dispose();
        sky.sun.shadow.map = null;
      }
    }
  };

  const applyQuality = (q: Quality) => {
    quality = q;
    props.setQuality(q);
    grade.setQuality(q);
    movers.setQuality(q);
    const size = q === "low" ? 1024 : q === "medium" ? 2048 : 4096;
    sky.sun.shadow.mapSize.set(size, size);
    if (sky.sun.shadow.map) {
      sky.sun.shadow.map.dispose();
      sky.sun.shadow.map = null;
    }
    const shadowCamera = sky.sun.shadow.camera as THREE.OrthographicCamera;
    const half = q === "low" ? 55 : q === "medium" ? 80 : 100;
    shadowCamera.left = -half;
    shadowCamera.right = half;
    shadowCamera.top = half;
    shadowCamera.bottom = -half;
    shadowCamera.updateProjectionMatrix();
    sky.dome.visible = true;
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = preset.fogNear * (q === "low" ? 0.7 : 1);
      scene.fog.far = preset.fogFar * (q === "low" ? 0.7 : 1);
    }
  };

  applyPreset(opts.timeOfDay);
  applyQuality(quality);

  // ---- per-frame ----
  const sunDir = new THREE.Vector3();
  const focusSnapped = new THREE.Vector3();
  const shadowCam = sky.sun.shadow.camera as THREE.OrthographicCamera;

  return {
    scene,
    sun: sky.sun,
    update(dt, camera, focus, time) {
      // Sky dome and lights follow the camera so the horizon never clips.
      sky.dome.position.set(camera.position.x, 0, camera.position.z);
      sky.dome.updateMatrix();
      sky.dome.updateMatrixWorld();

      sunDir.set(preset.sun[0], preset.sun[2], -preset.sun[1]).normalize();
      // Snap the shadow target to shadow-map texels to stop the shadows crawling.
      const texel = (shadowCam.right - shadowCam.left) / sky.sun.shadow.mapSize.x;
      focusSnapped.set(
        Math.round(focus.x / texel) * texel,
        0,
        Math.round(focus.z / texel) * texel,
      );
      sky.sun.target.position.copy(focusSnapped);
      sky.sun.position.copy(focusSnapped).addScaledVector(sunDir, 300);
      sky.sun.target.updateMatrixWorld();

      water.update(dt);
      props.updateSignals(time);
      props.setNight(preset.lamps);
      movers.setNight(preset.lamps);
      sky.hemi.position.set(camera.position.x, 40, camera.position.z);
    },
    setQuality: applyQuality,
    setTimeOfDay: applyPreset,
    wantsHeadlights: () => preset.headlights,
    nightLevel: () => preset.lamps,
    updateTraffic: () => movers.update(),
    render: (camera) => grade.render(scene, camera),
    resize: (w, h) => grade.resize(w, h),
    dispose() {
      disposeTree(scene);
      sky.dispose();
      water.dispose();
      grade.dispose();
      pmrem.dispose();
      envMap.dispose();
      scene.clear();
    },
  };
}
