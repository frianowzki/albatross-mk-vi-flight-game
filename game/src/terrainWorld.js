// The world renderer: 2.5D stylized terraced-contour terrain, turquoise-to-cobalt ocean shader,
// gradient sky with sun corona, painted horizon panorama and cloud sprites, soft sun shadows,
// 1,500 instanced pines, plus the landmarks, solar clock, weather and storm effects.
import * as THREE from 'three';
import { WORLD, RUNWAY, clamp, lerp, smoothstep } from './config.js';
import { heightAt, getLocationInfo, isCity } from './heightField.js';
import { createRandom } from './noise.js';
import { Landmarks } from './landmarks.js';
import { SolarClock, StormEffects, WEATHER_PRESETS, WEATHER_ORDER, computeAtmosphere } from './skyWeather.js';
import { cloudTexture, glowTexture, panoramaTexture } from './textures.js';

const BANDS = [
  [-1e9, '#d8c593'],
  [1.5, '#ead8a7'],
  [7.5, '#86bf6b'],
  [36, '#65ab58'],
  [95, '#4b9249'],
  [200, '#3a7a42'],
  [320, '#5a8054'],
  [410, '#8d9796'],
  [490, '#c6d1d6'],
  [560, '#f4f8fb'],
];
const BAND_COLORS = BANDS.map(([h, c]) => [h, new THREE.Color(c)]);

function terraceColor(h, slope, out) {
  const terrace = h > 2.5 ? Math.floor(h / 36) * 36 + 18 : h;
  let c = BAND_COLORS[0][1];
  for (let i = 0; i < BAND_COLORS.length; i += 1) if (terrace >= BAND_COLORS[i][0]) c = BAND_COLORS[i][1];
  out.copy(c);
  if (h > 2.5) {
    const alt = Math.floor(h / 36) % 2 === 0 ? 1.0 : 0.94;
    out.multiplyScalar(alt);
    if (slope > 0.75 && h < 820) out.lerp(new THREE.Color('#8a8076'), clamp((slope - 0.75) * 1.6, 0, 0.75));
  }
  return out;
}

export class TerrainWorld {
  constructor(renderer, scene, { weather = 'clear', hour = null } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.preset = WEATHER_PRESETS[weather] ?? WEATHER_PRESETS.clear;
    this.clock = new SolarClock(hour ?? this.preset.hour);
    this.wind = new THREE.Vector3();
    this.time = 0;
    scene.fog = new THREE.Fog(0xbfe3f7, 3000, 30000);
    this.buildTerrain();
    this.buildOcean();
    this.buildSky();
    this.buildClouds();
    this.buildLights();
    this.buildTrees();
    this.landmarks = new Landmarks(scene);
    this.storm = new StormEffects(scene);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envHour = -99;
    this.envWeather = '';
    this.atmos = computeAtmosphere(this.clock, this.preset, 0);
  }

  buildTerrain() {
    const n = WORLD.segments;
    const size = WORLD.size;
    const geometry = new THREE.PlaneGeometry(size, size, n, n);
    geometry.rotateX(-Math.PI / 2);
    const pos = geometry.attributes.position;
    const heights = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i += 1) {
      const h = heightAt(pos.getX(i), pos.getZ(i));
      heights[i] = h;
      pos.setY(i, h);
    }
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const cell = size / n;
    for (let row = 0; row <= n; row += 1) {
      for (let col = 0; col <= n; col += 1) {
        const i = row * (n + 1) + col;
        const hx = heights[row * (n + 1) + Math.min(n, col + 1)] - heights[row * (n + 1) + Math.max(0, col - 1)];
        const hz = heights[Math.min(n, row + 1) * (n + 1) + col] - heights[Math.max(0, row - 1) * (n + 1) + col];
        const slope = Math.hypot(hx, hz) / (2 * cell);
        terraceColor(heights[i], slope, c);
        if (isCity(pos.getX(i), pos.getZ(i)) && heights[i] > 2) c.lerp(new THREE.Color('#b9b4aa'), 0.7);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xb4b4b4, roughness: 0.96, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vWorldH;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorldH = (modelMatrix * vec4(transformed, 1.0)).y;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWorldH;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float contour = vWorldH / 36.0;
          float fw = max(fwidth(contour), 1e-4);
          float edge = abs(fract(contour) - 0.5) * 2.0;
          float line = smoothstep(1.0 - fw * 2.2, 1.0, edge) * step(3.0, vWorldH);
          diffuseColor.rgb *= 1.0 - line * 0.32;`,
        );
    };
    this.terrain = new THREE.Mesh(geometry, material);
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);

    // Depth texture for the ocean shader: shallows glow turquoise, deep water turns cobalt.
    const data = new Uint8Array((n + 1) * (n + 1) * 4);
    for (let i = 0; i < heights.length; i += 1) {
      const depth = clamp(-heights[i], 0, 80);
      data[i * 4] = Math.round((depth / 80) * 255);
      data[i * 4 + 3] = 255;
    }
    this.depthTexture = new THREE.DataTexture(data, n + 1, n + 1, THREE.RGBAFormat);
    this.depthTexture.magFilter = THREE.LinearFilter;
    this.depthTexture.minFilter = THREE.LinearFilter;
    this.depthTexture.flipY = false;
    this.depthTexture.needsUpdate = true;
  }

  buildOcean() {
    const uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color('#fff4e0') },
        uSky: { value: new THREE.Color('#c8e5ee') },
        uShallow: { value: new THREE.Color('#2ec9bc') },
        uDeep: { value: new THREE.Color('#136685') },
        uDepth: { value: this.depthTexture },
        uWorld: { value: WORLD.size },
        uNight: { value: 0 },
        uStorm: { value: 0 },
      },
    ]);
    uniforms.uDepth.value = this.depthTexture;
    const material = new THREE.ShaderMaterial({
      uniforms,
      fog: true,
      vertexShader: `
        #include <fog_pars_vertex>
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vec4 mvPosition = viewMatrix * world;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSky;
        uniform vec3 uShallow; uniform vec3 uDeep; uniform sampler2D uDepth; uniform float uWorld;
        uniform float uNight; uniform float uStorm;
        varying vec3 vWorld;
        void main() {
          vec2 uv = vWorld.xz / uWorld + 0.5;
          uv.y = 1.0 - uv.y;
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float depth = mix(1.0, texture2D(uDepth, vec2(uv.x, 1.0 - uv.y)).r, inside);
          float t = uTime;
          vec2 p = vWorld.xz;
          float w1 = sin(p.x * 0.025 + t * 1.1) + sin(p.y * 0.021 - t * 0.9);
          float w2 = sin((p.x + p.y) * 0.048 + t * 1.6) * 0.5 + sin((p.x - p.y) * 0.068 - t * 2.0) * 0.35;
          vec3 n = normalize(vec3(cos(p.x * 0.025 + t) * 0.1 + w2 * 0.05, 1.0, cos(p.y * 0.021 - t) * 0.1 - w2 * 0.05));
          n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.38 - uStorm * 0.18));
          n = normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(300.0, 3000.0, length(cameraPosition - vWorld))));
          vec3 v = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 4.5);
          vec3 base = mix(uShallow, uDeep, smoothstep(0.02, 0.42, depth));
          // Crisp animated double coastal foam bands along beaches
          float shoreWave = sin(depth * 95.0 - t * 2.4 + w1 * 0.8);
          float innerFoam = (1.0 - smoothstep(0.0, 0.032, depth)) * 0.88;
          float outerFoam = smoothstep(0.03, 0.055, depth) * (1.0 - smoothstep(0.055, 0.105, depth)) * smoothstep(0.35, 0.85, shoreWave) * 0.62;
          // Stylized organic horizontal wave-crest streaks (no grid artifacts)
          float streakA = sin(p.y * 0.16 + sin(p.x * 0.025 + t * 0.6) * 2.8 + t * 1.5);
          float streakB = sin(p.y * 0.09 - p.x * 0.018 + sin(p.x * 0.041 - t * 0.5) * 2.1 - t * 1.1);
          float glint = smoothstep(0.84, 0.98, streakA * 0.6 + streakB * 0.45);
          base = mix(base, vec3(0.92, 0.98, 0.99), clamp(innerFoam + outerFoam, 0.0, 0.92));
          base += vec3(0.14, 0.22, 0.24) * glint * (1.0 - smoothstep(350.0, 2600.0, length(cameraPosition - vWorld)));
          base *= mix(1.0, 0.62, uStorm);
          base *= mix(1.0, 0.22, uNight);
          vec3 col = mix(base, uSky, clamp(fres * 0.34, 0.0, 0.36));
          vec3 h = normalize(uSunDir + v);
          float spec = pow(max(dot(n, h), 0.0), 260.0) * 4.5 + pow(max(dot(n, h), 0.0), 36.0) * 0.14;
          col += uSunColor * spec * step(0.0, uSunDir.y) * (1.0 - uStorm * 0.75);
          col += (w1 * 0.01);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const ocean = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000, 1, 1).rotateX(-Math.PI / 2), material);
    ocean.position.y = 0;
    this.ocean = ocean;
    this.scene.add(ocean);
  }

  buildSky() {
    this.skyUniforms = {
      uTop: { value: new THREE.Color('#2f6fe0') },
      uHorizon: { value: new THREE.Color('#bfe3f7') },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color('#fff4e0') },
      uGlow: { value: 1 },
    };
    const skyMaterial = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          gl_Position.z = gl_Position.w;
        }`,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uGlow;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float up = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uTop, pow(up, 0.5));
          col = mix(col, uHorizon * 0.82, smoothstep(0.0, -0.25, d.y));
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * (pow(s, 900.0) * 10.0 + pow(s, 60.0) * 0.45 + pow(s, 6.0) * 0.22) * uGlow;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(40000, 40, 20), skyMaterial);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.envScene = new THREE.Scene();
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial));

    const starGeo = new THREE.BufferGeometry();
    const rnd = createRandom(77);
    const stars = [];
    for (let i = 0; i < 1600; i += 1) {
      const theta = rnd() * Math.PI * 2;
      const y = 0.05 + rnd() * 0.95;
      const r = Math.sqrt(1 - y * y);
      stars.push(Math.cos(theta) * r * 36000, y * 36000, Math.sin(theta) * r * 36000);
    }
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);

    this.panorama = new THREE.Mesh(
      new THREE.CylinderGeometry(31000, 31000, 5200, 72, 1, true),
      new THREE.MeshBasicMaterial({ map: panoramaTexture(), transparent: true, side: THREE.BackSide, fog: false, depthWrite: false, color: 0x7f93ad }),
    );
    this.panorama.renderOrder = -9;
    this.panorama.frustumCulled = false;
    this.scene.add(this.panorama);

    const glow = glowTexture('rgba(255,250,235,1)', 'rgba(255,220,160,0.4)');
    this.sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    this.sun.scale.setScalar(1700);
    this.corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0.2 }));
    this.corona.scale.setScalar(5500);
    this.sun.renderOrder = -8;
    this.corona.renderOrder = -8;
    this.scene.add(this.sun, this.corona);
  }

  buildClouds() {
    const rnd = createRandom(909);
    const textures = [cloudTexture(1), cloudTexture(2), cloudTexture(3), cloudTexture(4)];
    this.clouds = [];
    for (let i = 0; i < 80; i += 1) {
      const material = new THREE.SpriteMaterial({ map: textures[i % 4], transparent: true, depthWrite: false, fog: true, color: 0xffffff });
      const sprite = new THREE.Sprite(material);
      const scale = 520 + rnd() * 780;
      sprite.scale.set(scale, scale * 0.62, 1);
      const angle = rnd() * Math.PI * 2;
      const dist = 2200 + rnd() * 9000;
      sprite.position.set(Math.cos(angle) * dist, 1000 + rnd() * 700, Math.sin(angle) * dist - 1200);
      this.clouds.push({ sprite, baseY: sprite.position.y, seed: rnd() });
      this.scene.add(sprite);
    }
  }

  buildLights() {
    this.hemi = new THREE.HemisphereLight(0xcfe8ff, 0x52643a, 1.0);
    this.scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight(0xffffff, 3);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const cam = this.sunLight.shadow.camera;
    cam.left = -260;
    cam.right = 260;
    cam.top = 260;
    cam.bottom = -260;
    cam.near = 10;
    cam.far = 4000;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.8;
    this.scene.add(this.sunLight, this.sunLight.target);
  }

  buildTrees() {
    const profile = [
      [0.35, 0], [0.35, 2.2], [3.0, 2.2], [0.4, 6.4], [2.4, 5.6], [0.3, 9.6], [1.7, 8.9], [0.0, 12.5],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const geometry = new THREE.LatheGeometry(profile, 7);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    const count = 1500;
    const trees = new THREE.InstancedMesh(geometry, material, count);
    const rnd = createRandom(1500);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const col = new THREE.Color();
    let placed = 0;
    for (let tries = 0; tries < 40000 && placed < count; tries += 1) {
      const x = (rnd() - 0.5) * 11000;
      const z = (rnd() - 0.5) * 11000 - 1500;
      const h = heightAt(x, z);
      if (h < 7 || h > 470) continue;
      if (Math.abs(x) < 220 && z > RUNWAY.far - 250 && z < RUNWAY.threshold + 120) continue;
      if (isCity(x, z)) continue;
      const slope = Math.abs(heightAt(x + 12, z) - h) + Math.abs(heightAt(x, z + 12) - h);
      if (slope > 14) continue;
      const k = 0.8 + rnd() * 1.1;
      p.set(x, h - 0.5, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6.28);
      s.set(k, k * (0.9 + rnd() * 0.5), k);
      m.compose(p, q, s);
      trees.setMatrixAt(placed, m);
      col.setHSL(0.27 + rnd() * 0.08, 0.45 + rnd() * 0.2, 0.18 + rnd() * 0.1);
      trees.setColorAt(placed, col);
      placed += 1;
    }
    trees.count = placed;
    trees.castShadow = true;
    trees.receiveShadow = true;
    this.trees = trees;
    this.scene.add(trees);
  }

  setWeather(id, { keepHour = false } = {}) {
    this.preset = WEATHER_PRESETS[id] ?? WEATHER_PRESETS.clear;
    if (!keepHour) this.clock.target = this.preset.hour + Math.floor(this.clock.target / 24) * 24;
  }

  cycleWeather() {
    const i = WEATHER_ORDER.indexOf(this.preset.id);
    this.setWeather(WEATHER_ORDER[(i + 1) % WEATHER_ORDER.length]);
    return this.preset;
  }

  scrubClock(hours) {
    this.clock.scrub(hours);
  }

  /** Wind (m/s, the direction the air moves) with storm gusts. */
  windAt(t) {
    const [from, kt] = this.preset.wind;
    const rad = (from * Math.PI) / 180;
    const gust = 1 + this.preset.storm * (0.35 * Math.sin(t * 0.9) + 0.2 * Math.sin(t * 2.3 + 1));
    const speed = (kt / 1.94384) * gust;
    return this.wind.set(-Math.sin(rad) * speed, 0, Math.cos(rad) * speed);
  }

  locationInfo(x, z) {
    return getLocationInfo(x, z, this.time);
  }

  update(t, dt, camera, focus) {
    this.time = t;
    this.clock.update(dt);
    this.storm.update(dt, this.preset.storm > 0, camera, this.windAt(t));
    const a = computeAtmosphere(this.clock, this.preset, this.storm.flash);
    this.atmos = a;

    this.skyUniforms.uTop.value.copy(a.top);
    this.skyUniforms.uHorizon.value.copy(a.horizon);
    this.skyUniforms.uSunDir.value.copy(a.sunDir);
    this.skyUniforms.uSunColor.value.copy(a.sunColor).multiplyScalar(smoothstep(-4, 2, a.elevation) * (1 - a.storm * 0.9));
    this.sky.position.copy(camera.position);
    this.stars.position.copy(camera.position);
    this.stars.material.opacity = a.night * (1 - a.storm);
    this.panorama.position.set(camera.position.x, 2000, camera.position.z);
    this.panorama.material.color.copy(a.horizon).lerp(new THREE.Color('#40506a'), 0.32 + a.night * 0.4);
    this.panorama.material.opacity = 1 - a.storm * 0.75;

    const sunVisible = smoothstep(-3, 2, a.elevation) * (1 - a.storm * 0.95);
    this.sun.position.copy(camera.position).addScaledVector(a.sunDir, 30000);
    this.corona.position.copy(this.sun.position);
    this.sun.material.opacity = sunVisible;
    this.corona.material.opacity = sunVisible * (0.1 + a.dusk * 0.22);
    this.corona.material.color.copy(a.sunColor);

    this.scene.fog.color.copy(a.fogColor);
    this.scene.fog.near = a.fogNear;
    this.scene.fog.far = a.fogFar;
    this.renderer.toneMappingExposure = a.exposure;

    this.hemi.color.copy(a.top).lerp(new THREE.Color('#ffffff'), 0.45);
    this.hemi.groundColor.set('#4b5a3a').multiplyScalar(lerp(0.25, 1, a.day));
    this.hemi.intensity = a.hemiIntensity;
    const useMoon = a.sunIntensity < a.moonIntensity;
    const lightDir = useMoon ? new THREE.Vector3(-0.4, 0.8, 0.45).normalize() : a.sunDir;
    this.sunLight.color.copy(useMoon ? new THREE.Color('#9fb7ff') : a.sunColor);
    this.sunLight.intensity = Math.max(a.sunIntensity, a.moonIntensity);
    this.sunLight.position.copy(focus).addScaledVector(lightDir, 1500);
    this.sunLight.target.position.copy(focus);

    const ou = this.ocean.material.uniforms;
    ou.uTime.value = t;
    ou.uSunDir.value.copy(a.sunDir);
    ou.uSunColor.value.copy(a.sunColor);
    ou.uSky.value.copy(a.horizon);
    ou.uNight.value = a.night;
    ou.uStorm.value = a.storm;

    const cloudTint = new THREE.Color('#ffffff').lerp(a.sunColor, a.dusk * 0.6).multiplyScalar(lerp(1, 0.35, a.night));
    if (a.storm > 0) cloudTint.lerp(new THREE.Color('#5d6670'), 0.75).multiplyScalar(1 + this.storm.flash * 1.5);
    for (const c of this.clouds) {
      c.sprite.material.color.copy(cloudTint);
      c.sprite.material.opacity = clamp(this.preset.cloud * (0.55 + c.seed * 0.45), 0, 1);
      c.sprite.position.y = a.storm > 0 ? c.baseY * 0.55 : c.baseY;
      c.sprite.position.x += dt * 2.5;
    }

    this.landmarks.update(t, dt, a, camera.position);
    this.refreshEnvironment();
  }

  /** Re-bake the PBR environment map from the sky when the hour or weather moves on. */
  refreshEnvironment() {
    if (Math.abs(this.clock.hour - this.envHour) < 0.5 && this.envWeather === this.preset.id) return;
    this.envHour = this.clock.hour;
    this.envWeather = this.preset.id;
    const old = this.scene.environment;
    this.scene.environment = this.pmrem.fromScene(this.envScene, 0.02).texture;
    if (old) old.dispose();
  }
}
