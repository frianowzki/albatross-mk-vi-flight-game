// Entry point: boots the renderer, wires world, aircraft, cockpit, HUD, radar, missions, audio and input,
// runs the fixed-step simulation loop, and exposes URL query hooks
// (?mission=...&cam=...&wx=...&map=0|1&rmode=2d|3d&hour=...).
import * as THREE from 'three';
import { readQuery } from './config.js';
import { TerrainWorld } from './terrainWorld.js';
import { AlbatrossAircraft, TrafficFleet } from './aircraftMesh.js';
import { Cockpit3D } from './cockpit3D.js';
import { FlightPhysics } from './flightPhysics.js';
import { MissionManager, MISSION_ORDER } from './missions.js';
import { CameraRig } from './cameraRig.js';
import { RadarMap } from './radarMap.js';
import { CockpitHud } from './cockpitHud.js';
import { AudioSynth } from './audioSynth.js';
import { Input } from './input.js';
import { WEATHER_PRESETS } from './skyWeather.js';

const STEP = 1 / 60;
const query = readQuery();

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.15, 90000);
scene.add(camera);

const startMission = MISSION_ORDER.includes(query.mission) ? query.mission : 'crosswind-final';
const startWeather = WEATHER_PRESETS[query.wx] ? query.wx : null;

const world = new TerrainWorld(renderer, scene, { weather: startWeather ?? 'clear', hour: query.hour });
const physics = new FlightPhysics();
const player = new AlbatrossAircraft(scene);
const traffic = new TrafficFleet(scene);
const cockpit = new Cockpit3D(camera);
const missions = new MissionManager(scene);
const rig = new CameraRig(camera);
const hud = new CockpitHud();
const audio = new AudioSynth();
const radar = new RadarMap(document.getElementById('radar-canvas'), {
  mapOn: query.map !== '0',
  mode3d: query.rmode === '3d',
});

const btnMap = document.getElementById('btn-map');
const btnMode = document.getElementById('btn-rmode');
const syncRadarButtons = () => {
  btnMap.textContent = `[N] MAP ${radar.mapOn ? 'ON' : 'OFF'}`;
  btnMode.textContent = `[TAB] ${radar.mode3d ? '3D' : '2D'}`;
};

let time = 0;
let accumulator = 0;

function loadMission(index) {
  const id = MISSION_ORDER[index];
  if (!id) return;
  missions.load(id, physics, world, { preserveWeather: false });
  if (startWeather && index === MISSION_ORDER.indexOf(startMission) && !loadMission.manual) world.setWeather(startWeather);
  if (query.hour !== null && !loadMission.manual) world.clock.set(query.hour);
  else world.clock.set(world.preset.hour);
  player.resetTrails(physics.position);
  rig.snap(physics);
}

const actions = {
  any: () => audio.start(),
  gear: () => {
    if (!physics.crashed && !(physics.onGround && physics.gearDown)) physics.gearDown = !physics.gearDown;
  },
  flaps: () => {
    physics.flaps = physics.flaps >= 1 ? 0 : physics.flaps + 0.5;
  },
  camera: () => rig.cycle(),
  weather: () => world.cycleWeather(),
  hourBack: () => world.scrubClock(-1),
  hourForward: () => world.scrubClock(1),
  mapToggle: () => {
    radar.toggleMap();
    syncRadarButtons();
  },
  modeToggle: () => {
    radar.toggleMode();
    syncRadarButtons();
  },
  gauges: () => hud.toggleGaugeMode(),
  autopilot: () => {
    physics.autopilot = !physics.autopilot;
  },
  restart: () => {
    loadMission.manual = true;
    loadMission(MISSION_ORDER.indexOf(missions.current.id));
  },
  mission: (i) => {
    loadMission.manual = true;
    loadMission(i);
  },
  mute: () => audio.toggleMute(),
  look: (dx, dy, reset) => {
    if (reset) {
      rig.lookYaw = 0;
      rig.lookPitch = 0;
    } else rig.addLook(dx, dy);
  },
};
const input = new Input(canvas, actions);

document.getElementById('btn-weather').addEventListener('click', actions.weather);
document.getElementById('btn-hour-back').addEventListener('click', actions.hourBack);
document.getElementById('btn-hour-fwd').addEventListener('click', actions.hourForward);
btnMap.addEventListener('click', actions.mapToggle);
btnMode.addEventListener('click', actions.modeToggle);

world.storm.onThunder = (dist) => setTimeout(() => audio.playThunder(), Math.min(2500, dist * 0.35));

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function simulate(dt) {
  time += dt;
  const controls = input.poll();
  physics.step(dt, controls, world.windAt(time), time);
  const result = missions.update(time, dt, physics);
  if (result.event === 'gate') audio.playGate();
  if (result.event === 'complete' || result.event === 'trap') audio.playGate();
}

function render(dt) {
  const dark = Math.min(1, Math.max(0, 1 - world.atmos.day + world.atmos.storm * 0.5));
  rig.update(physics, dt, time);
  const inCockpit = rig.mode === 'cockpit';
  document.body.classList.toggle('cockpit', inCockpit);
  world.update(time, dt, camera, physics.position);
  player.update(physics, time, dt, { visible: !inCockpit, dark });
  traffic.update(time, dt, dark);
  radar.render(physics, missions, traffic, time, dt);
  cockpit.update(physics, dt, { visible: inCockpit, radarCanvas: radar.canvas, dark });
  hud.update(physics, world, missions, rig.mode, time);
  audio.update(physics, world.atmos.storm, time);
  renderer.render(scene, camera);
}

let last = performance.now();
let paused = false;
function frame(now) {
  if (paused) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  accumulator += dt;
  while (accumulator >= STEP) {
    simulate(STEP);
    accumulator -= STEP;
  }
  render(dt);
  requestAnimationFrame(frame);
}

loadMission(MISSION_ORDER.indexOf(startMission));
if (MISSION_ORDER.includes(query.mission) === false && query.cam === null) rig.setMode('chase');
if (query.cam) rig.setMode(query.cam);
rig.snap(physics);
syncRadarButtons();

/**
 * Deterministic harness used by the screenshot script: run `seconds` of simulation with scripted
 * stick input, then render a frame. The same code path as play; only the clock is driven externally.
 */
window.__albatross = {
  advance(seconds, controls = null) {
    input.scripted = controls ? { pitch: 0, roll: 0, yaw: 0, throttleDelta: 0, wep: false, brakes: false, ...controls } : null;
    const steps = Math.round(seconds / STEP);
    for (let i = 0; i < steps; i += 1) simulate(STEP);
    input.scripted = null;
    rig.snap(physics); // chase cameras are smoothed over real time; start the capture from a settled pose
    paused = true; // freeze the live loop so a capture sees exactly this frame
    for (let i = 0; i < 6; i += 1) render(STEP);
  },
  state: () => ({
    x: physics.position.x, y: physics.position.y, z: physics.position.z,
    ias: physics.airspeed, heading: physics.heading, pitch: physics.pitchDeg, roll: physics.rollDeg,
    crashed: physics.crashed, reason: physics.crashReason, stall: physics.stall, agl: physics.agl,
    wp: missions.activeIndex, cam: rig.mode,
  }),
  physics, missions, rig, world, camera, cockpit, scene,
};
requestAnimationFrame(frame);
