// Dynamic solar clock and weather: sun path from the hour, sky/fog palettes per weather preset,
// 3D storm rain streaks and lightning. terrainWorld applies the atmosphere this module computes.
import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from './config.js';
import { createRandom } from './noise.js';

export const WEATHER_PRESETS = {
  clear: { id: 'clear', label: 'CLEAR AZURE', hour: 10.5, oat: 22, qnh: 1018, wind: [90, 8], fog: [5500, 36000], cloud: 0.85, storm: 0 },
  sunset: { id: 'sunset', label: 'GOLDEN DUSK', hour: 17.6, oat: 16, qnh: 1014, wind: [250, 12], fog: [3600, 26000], cloud: 0.85, storm: 0 },
  storm: { id: 'storm', label: 'RAIN SQUALL', hour: 15.2, oat: 12, qnh: 997, wind: [130, 19], fog: [1100, 8500], cloud: 1.5, storm: 1 },
  night: { id: 'night', label: 'NIGHT VFR', hour: 22.4, oat: 18, qnh: 1013, wind: [60, 6], fog: [2200, 20000], cloud: 0.5, storm: 0 },
};
export const WEATHER_ORDER = ['clear', 'sunset', 'storm', 'night'];

const DAY = { top: new THREE.Color('#4a95c4'), horizon: new THREE.Color('#c8e5ee') };
const DUSK = { top: new THREE.Color('#5a7c9c'), horizon: new THREE.Color('#f4c28c') };
const NIGHT = { top: new THREE.Color('#06101f'), horizon: new THREE.Color('#162b4a') };
const STORM = { top: new THREE.Color('#4d606c'), horizon: new THREE.Color('#9ab0ba') };

/** Solar clock: live-advancing hour with smooth scrubbing toward a target. */
export class SolarClock {
  constructor(hour) {
    this.target = hour;
    this.hour = hour;
    this.rate = 1 / 60; // one game minute per real second
  }

  scrub(deltaHours) {
    this.target += deltaHours;
  }

  set(hour) {
    this.target = hour;
    this.hour = hour;
  }

  update(dt) {
    this.target += this.rate * dt;
    this.hour = damp(this.hour, this.target, 2.5, dt);
    if (this.hour >= 24 && this.target >= 24) {
      this.hour -= 24;
      this.target -= 24;
    }
    if (this.hour < 0 && this.target < 0) {
      this.hour += 24;
      this.target += 24;
    }
  }

  /** Sun direction (unit vector toward the sun) and elevation in degrees. */
  sun() {
    const h = ((this.hour % 24) + 24) % 24;
    const dayAngle = ((h - 6) / 12) * Math.PI; // 0 at sunrise, PI at sunset
    const elevation = Math.sin(dayAngle) * 68;
    const azimuth = lerp(100, 260, (h - 6) / 12) * (Math.PI / 180);
    const el = (elevation * Math.PI) / 180;
    const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(el), Math.sin(el), -Math.cos(azimuth) * Math.cos(el));
    return { dir: dir.normalize(), elevation };
  }

  text() {
    const h = ((this.hour % 24) + 24) % 24;
    const hh = Math.floor(h);
    const mm = Math.floor((h - hh) * 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
}

/** Compute the atmosphere (sky, fog, light colours) for an hour and weather preset. */
export function computeAtmosphere(clock, preset, flash) {
  const { dir, elevation } = clock.sun();
  const day = smoothstep(-2, 18, elevation);
  const night = 1 - smoothstep(-12, -1, elevation);
  const dusk = clamp(1 - day - night, 0, 1);
  const top = new THREE.Color().setRGB(0, 0, 0);
  const horizon = new THREE.Color().setRGB(0, 0, 0);
  top.add(DAY.top.clone().multiplyScalar(day)).add(DUSK.top.clone().multiplyScalar(dusk)).add(NIGHT.top.clone().multiplyScalar(night));
  horizon.add(DAY.horizon.clone().multiplyScalar(day)).add(DUSK.horizon.clone().multiplyScalar(dusk)).add(NIGHT.horizon.clone().multiplyScalar(night));
  const storm = preset.storm;
  if (storm > 0) {
    const s = 0.82 * storm;
    top.lerp(STORM.top.clone().multiplyScalar(0.25 + 0.75 * (1 - night)), s);
    horizon.lerp(STORM.horizon.clone().multiplyScalar(0.2 + 0.8 * (1 - night)), s);
  }
  if (flash > 0) {
    top.lerp(new THREE.Color('#dfe8ff'), flash * 0.7);
    horizon.lerp(new THREE.Color('#eef3ff'), flash * 0.8);
  }
  const sunColor = new THREE.Color('#fff4e0').lerp(new THREE.Color('#ff9a4a'), dusk);
  const sunUp = smoothstep(-3, 4, elevation);
  const sunIntensity = sunUp * lerp(2.3, 0.9, storm) * (dusk > 0.5 ? 0.85 : 1);
  const moonIntensity = night * 0.35;
  return {
    sunDir: dir,
    elevation,
    day,
    dusk,
    night,
    storm,
    top,
    horizon,
    fogColor: horizon.clone(),
    fogNear: preset.fog[0],
    fogFar: preset.fog[1] * lerp(1, 0.75, night),
    sunColor,
    sunIntensity,
    moonIntensity,
    hemiIntensity: lerp(0.25, 0.8, day) * lerp(1, 0.75, storm) + dusk * 0.35 + flash * 3,
    exposure: lerp(1.0, 1.35, night) * lerp(1, 1.15, storm),
  };
}

/** Rain streaks that follow the camera, plus lightning bolts and flashes. */
export class StormEffects {
  constructor(scene) {
    this.random = createRandom(4242);
    const count = 2600;
    this.count = count;
    this.box = 140;
    const positions = new Float32Array(count * 6);
    this.seeds = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      this.seeds[i * 3] = (this.random() - 0.5) * this.box;
      this.seeds[i * 3 + 1] = this.random() * this.box;
      this.seeds[i * 3 + 2] = (this.random() - 0.5) * this.box;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rain = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color: 0xc8d6e8, transparent: true, opacity: 0.42, depthWrite: false }),
    );
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);

    this.bolt = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(new Array(14).fill(0).map(() => new THREE.Vector3())),
      new THREE.LineBasicMaterial({ color: 0xeef4ff, transparent: true, opacity: 0, fog: false }),
    );
    this.bolt.frustumCulled = false;
    scene.add(this.bolt);
    this.flash = 0;
    this.nextStrike = 2.5;
    this.fall = 0;
    this.onThunder = null;
  }

  update(dt, active, camera, wind) {
    this.rain.visible = active;
    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.bolt.material.opacity = Math.max(0, this.flash * 1.4 - 0.2);
    if (!active) return;
    this.fall += dt * 34;
    const pos = this.rain.geometry.attributes.position.array;
    const b = this.box;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    const slantX = wind.x * 0.05;
    const slantZ = wind.z * 0.05;
    for (let i = 0; i < this.count; i += 1) {
      const sx = this.seeds[i * 3];
      const sy = this.seeds[i * 3 + 1];
      const sz = this.seeds[i * 3 + 2];
      const x = cx + (((sx - cx) % b) + b * 1.5) % b - b / 2;
      const z = cz + (((sz - cz) % b) + b * 1.5) % b - b / 2;
      const y = cy + ((((sy - this.fall - cy) % b) + b * 1.5) % b) - b / 2;
      const k = i * 6;
      pos[k] = x;
      pos[k + 1] = y;
      pos[k + 2] = z;
      pos[k + 3] = x + slantX;
      pos[k + 4] = y + 2.4;
      pos[k + 5] = z + slantZ;
    }
    this.rain.geometry.attributes.position.needsUpdate = true;

    this.nextStrike -= dt;
    if (this.nextStrike <= 0) this.strike(camera);
  }

  strike(camera) {
    this.nextStrike = 3 + this.random() * 7;
    this.flash = 1;
    const angle = this.random() * Math.PI * 2;
    const dist = 1800 + this.random() * 3500;
    const x = camera.position.x + Math.cos(angle) * dist;
    const z = camera.position.z + Math.sin(angle) * dist;
    const pts = this.bolt.geometry.attributes.position;
    let px = x;
    let pz = z;
    for (let i = 0; i < pts.count; i += 1) {
      const y = 1300 - (i / (pts.count - 1)) * 1300;
      px += (this.random() - 0.5) * 90;
      pz += (this.random() - 0.5) * 90;
      pts.setXYZ(i, px, y, pz);
    }
    pts.needsUpdate = true;
    if (this.onThunder) this.onThunder(dist);
  }
}
