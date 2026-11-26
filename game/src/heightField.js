// The archipelago's elevation model: one pure function every system samples (terrain mesh, physics
// ground contact, radar grid, tree placement), plus named sectors and GPS coordinates for the HUD.
import { fbm, ridged } from './noise.js';
import { RUNWAY, BRIDGE, CARRIER, clamp, smoothstep, lerp } from './config.js';

/** Islands of the Seraphine Archipelago: centre, radii, relief and how alpine their crests are. */
const ISLANDS = [
  { name: 'HALCYON ISLAND', x: -220, z: -1050, rx: 2050, rz: 1950, relief: 155, alpine: 0.25 },
  { name: 'WEST RIDGE', x: -1280, z: -1350, rx: 1050, rz: 1250, relief: 560, alpine: 0.88 },
  { name: 'EAST HEADLAND', x: 1550, z: -1580, rx: 1120, rz: 1200, relief: 520, alpine: 0.85 },
  { name: 'KESTREL ALPS', x: -2700, z: -4300, rx: 2700, rz: 2300, relief: 1060, alpine: 1.0 },
  { name: 'TURBINE CAY', x: 2750, z: -800, rx: 920, rz: 1300, relief: 240, alpine: 0.45 },
  { name: 'LANTERN KEY', x: -3900, z: 1300, rx: 1150, rz: 900, relief: 140, alpine: 0.3 },
  { name: 'GULL ROCK', x: 1300, z: -4400, rx: 1050, rz: 950, relief: 380, alpine: 0.72 },
];

const CITY = { x0: 260, x1: 1250, z0: -820, z1: 420, elevation: 9 };

function islandHeight(x, z) {
  let best = -200;
  for (let i = 0; i < ISLANDS.length; i += 1) {
    const I = ISLANDS[i];
    const dx = (x - I.x) / I.rx;
    const dz = (z - I.z) / I.rz;
    const wobble = fbm(x * 0.00055 + i * 3.1, z * 0.00055 - i * 1.7, 4) * 0.22;
    const v = 1 - Math.sqrt(dx * dx + dz * dz) + wobble;
    let h;
    if (v > 0) {
      const shape = Math.pow(Math.min(v, 1), 1.35);
      const rolling = 0.55 + 0.45 * fbm(x * 0.0012 + i, z * 0.0012, 5);
      const crest = ridged(x * 0.00042 + i * 5.3, z * 0.00042, 6);
      const relief = I.relief * shape * lerp(rolling, crest * 1.25, I.alpine);
      h = 3.5 * smoothstep(0, 0.06, v) + relief;
    } else {
      h = Math.max(v * 140, -70);
    }
    if (h > best) best = h;
  }
  return best;
}

function rectBlend(x, z, x0, x1, z0, z1, margin) {
  const dx = Math.max(x0 - x, 0, x - x1);
  const dz = Math.max(z0 - z, 0, z - z1);
  return 1 - smoothstep(0, margin, Math.sqrt(dx * dx + dz * dz));
}

/** Terrain elevation in metres (negative below the sea). */
export function heightAt(x, z) {
  let h = islandHeight(x, z);
  // Halcyon Field: runway pad, flattened with a soft shoulder.
  const rw = rectBlend(x, z, -95, 140, RUNWAY.far - 120, RUNWAY.threshold + 40, 220);
  h = lerp(h, RUNWAY.elevation, rw);
  // Brightwater Harbor city terrace.
  const city = rectBlend(x, z, CITY.x0, CITY.x1, CITY.z0, CITY.z1, 260);
  h = lerp(h, Math.max(CITY.elevation, Math.min(h, 40)), city * 0.92);
  // Approach-light pier runs out over the water south of the threshold.
  const pier = rectBlend(x, z, -140, 140, RUNWAY.threshold + 130, RUNWAY.threshold + 1700, 160);
  h = lerp(h, Math.min(h, -9), pier);
  // The strait under the suspension bridge.
  const strait = rectBlend(x, z, BRIDGE.towerA + 30, BRIDGE.towerB - 30, BRIDGE.z - 2200, BRIDGE.z + 2200, 120);
  h = lerp(h, Math.min(h, -14), strait);
  // Bridge abutments.
  const abA = rectBlend(x, z, BRIDGE.x0 - 80, BRIDGE.x0 + 40, BRIDGE.z - 50, BRIDGE.z + 50, 120);
  const abB = rectBlend(x, z, BRIDGE.x1 - 40, BRIDGE.x1 + 80, BRIDGE.z - 50, BRIDGE.z + 50, 120);
  h = lerp(h, Math.max(h, 14), Math.max(abA, abB));
  return h;
}

export function isCity(x, z) {
  return x > CITY.x0 && x < CITY.x1 && z > CITY.z0 && z < CITY.z1;
}

export const CITY_BOUNDS = CITY;

/** Carrier deck pose at time t: centre position and heading (it steams north). */
export function carrierPose(t) {
  return { x: CARRIER.x, z: CARRIER.z - CARRIER.speed * t, heading: 0, vx: 0, vz: -CARRIER.speed };
}

/** True when (x, z) lies on the carrier deck at time t. */
export function onCarrierDeck(x, z, t) {
  const p = carrierPose(t);
  return Math.abs(x - p.x) < CARRIER.width / 2 - 4 && Math.abs(z - p.z) < CARRIER.length / 2 - 6;
}

/**
 * Surface under a point: { height, kind } where kind is 'runway', 'deck', 'land' or 'water'.
 * Water reports its surface (0) so a ditching reads as a splash, not a dive to the seabed.
 */
export function surfaceAt(x, z, t) {
  if (onCarrierDeck(x, z, t)) return { height: CARRIER.deckHeight, kind: 'deck' };
  const h = heightAt(x, z);
  if (Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + 4 && z < RUNWAY.threshold + 30 && z > RUNWAY.far - 30) {
    return { height: RUNWAY.elevation, kind: 'runway' };
  }
  if (h <= 0.4) return { height: 0, kind: 'water' };
  return { height: h, kind: 'land' };
}

const SECTORS = [
  { name: 'HALCYON FIELD · RWY 36', x: 0, z: -250, r: 1300 },
  { name: 'BRIGHTWATER HARBOR', x: 760, z: -200, r: 900 },
  { name: 'KESTREL ALPS', x: -2700, z: -4300, r: 2600 },
  { name: 'TURBINE CAY', x: 2750, z: -800, r: 1200 },
  { name: 'LANTERN KEY', x: -3900, z: 1300, r: 1200 },
  { name: 'GULL ROCK', x: 1300, z: -4400, r: 1100 },
  { name: 'MERIDIAN STRAIT', x: 1740, z: -620, r: 500 },
];

const ORIGIN = { lat: 8.4172, lon: 126.2811 };

function toDms(value, pos, neg) {
  const hemi = value >= 0 ? pos : neg;
  const a = Math.abs(value);
  const d = Math.floor(a);
  const mFloat = (a - d) * 60;
  const m = Math.floor(mFloat);
  const s = (mFloat - m) * 60;
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(1).padStart(4, '0')}"${hemi}`;
}

/** Named archipelago sector and live DMS GPS coordinates for a world position. */
export function getLocationInfo(x, z, t = 0) {
  const c = carrierPose(t);
  let sector = 'CORAL SHELF · OPEN WATER';
  let bestScore = Infinity;
  if (Math.hypot(x - c.x, z - c.z) < 1400) {
    sector = 'CVN-09 TASK GROUP';
    bestScore = 0;
  }
  for (let i = 0; i < SECTORS.length && bestScore > 0; i += 1) {
    const s = SECTORS[i];
    const d = Math.hypot(x - s.x, z - s.z) / s.r;
    if (d < 1 && d < bestScore) {
      bestScore = d;
      sector = s.name;
    }
  }
  const lat = ORIGIN.lat + -z / 110574;
  const lon = ORIGIN.lon + x / (111320 * Math.cos((lat * Math.PI) / 180));
  return {
    archipelago: 'SERAPHINE ARCHIPELAGO',
    sector,
    lat,
    lon,
    latText: toDms(lat, 'N', 'S'),
    lonText: toDms(lon, 'E', 'W'),
  };
}

export function islandList() {
  return ISLANDS.map((I) => ({ ...I }));
}

export function clampToWorld(v, size) {
  return clamp(v, -size / 2, size / 2);
}
