// Shared constants for ALBATROSS Mk.VI: world layout, airframe numbers and URL query hooks.
// World axes: +X east, +Y up, -Z north. Heading 0 = north. Units are metres, seconds, kilograms.

export const WORLD = {
  size: 15000,
  segments: 300,
  seaLevel: 0,
  radarExtent: 7500,
};

/** Runway 36 at Halcyon Field: aircraft land heading north, threshold at the southern end. */
export const RUNWAY = {
  x: 0,
  threshold: 650,
  far: -1150,
  width: 46,
  elevation: 12,
  aimPoint: 380,
};

/** CVN-09 steams north slowly; its deck is a moving runway with four arrestor wires. */
export const CARRIER = {
  x: 2700,
  z: 4600,
  speed: 4,
  deckHeight: 19,
  length: 290,
  width: 62,
};

export const BRIDGE = { z: -620, x0: 1440, x1: 2040, towerA: 1590, towerB: 1890, deck: 46 };

export const AIRFRAME = {
  mass: 4300,
  wingArea: 27,
  aspect: 8.2,
  staticThrust: 26000,
  power: 1.7e6,
  wepBoost: 1.32,
  cd0: 0.042,
  cl0: 0.24,
  clAlpha: 5.1,
  stallAlpha: 0.27,
  gearHeight: 1.75,
  bellyHeight: 0.85,
  fuelSeconds: 540,
  vRotate: 46,
};

export const AIR_DENSITY = 1.225;
export const GRAVITY = 9.81;
export const MS_TO_KT = 1.94384;
export const M_TO_FT = 3.28084;

export const PALETTE = {
  hudGreen: '#7dffb0',
  hudAmber: '#ffc35a',
  hudRed: '#ff5a4e',
  hudCyan: '#6fe3ff',
  panelInk: '#e9f1ff',
};

/** URL hooks: ?mission=crosswind-final&cam=chase&wx=clear&map=1&rmode=2d&hour=10.5 */
export function readQuery(search = location.search) {
  const params = new URLSearchParams(search);
  const hour = Number(params.get('hour'));
  return {
    mission: params.get('mission'),
    cam: params.get('cam'),
    wx: params.get('wx'),
    map: params.get('map'),
    rmode: params.get('rmode'),
    hour: Number.isFinite(hour) && params.has('hour') ? hour : null,
    mute: params.get('mute') === '1',
  };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (current, target, rate, dt) => lerp(current, target, 1 - Math.exp(-rate * dt));
export const wrapDeg = (d) => ((d % 360) + 360) % 360;
