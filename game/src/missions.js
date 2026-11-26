// Four distinct flight sorties with 3D illuminated target rings, active waypoint guidance,
// carrier recovery, alpine rescue circuit, crosswind ILS approach, and open archipelago patrol.
import * as THREE from 'three';
import { RUNWAY, CARRIER } from './config.js';
import { carrierPose, heightAt } from './heightField.js';

export const MISSIONS = {
  'crosswind-final': {
    id: 'crosswind-final',
    title: 'CROSSWIND FINAL · RWY 36',
    brief: 'Fly the glide slope through the approach rings and touch down on Halcyon Field Runway 36.',
    weather: 'clear',
    spawn: { x: -45, y: 215, z: 2350, heading: 1, speed: 74, throttle: 0.56, gear: true, flaps: 0.5 },
    waypoints: [
      { label: 'OM-36', x: 0, y: 155, z: 1620, r: 78 },
      { label: 'MM-36', x: 0, y: 92, z: 1120, r: 66 },
      { label: 'THLD-36', x: 0, y: 38, z: 680, r: 58 },
    ],
    goal: 'runway',
  },
  'alpine-rescue': {
    id: 'alpine-rescue',
    title: 'ALPINE RESCUE · KESTREL PASS',
    brief: 'Thread the mountain ridge beacons over Kestrel Alps and return to Halcyon Field.',
    weather: 'sunset',
    spawn: { x: -1650, y: 690, z: -2650, heading: 324, speed: 94, throttle: 0.78, gear: false, flaps: 0 },
    waypoints: [
      { label: 'PASS-1', x: -2120, y: 720, z: -3380, r: 85 },
      { label: 'CREST-2', x: -2750, y: 840, z: -4220, r: 85 },
      { label: 'VALLEY-3', x: -1950, y: 520, z: -4750, r: 85 },
      { label: 'HARBOR-4', x: -420, y: 280, z: -2350, r: 90 },
    ],
    goal: 'rings',
  },
  'carrier-trap': {
    id: 'carrier-trap',
    title: 'STORM CARRIER TRAP · CVN-09',
    brief: 'Descend through the rain squall, line up on the meatball and catch an arrestor wire on CVN-09.',
    weather: 'storm',
    spawn: { x: CARRIER.x + 18, y: 112, z: CARRIER.z + 740, heading: 358, speed: 66, throttle: 0.52, gear: true, flaps: 1 },
    waypoints: [
      { label: 'MARSHAL', x: CARRIER.x, y: 74, z: CARRIER.z + 440, r: 58, carrierOffset: [0, 74, 440] },
      { label: 'GROOVE', x: CARRIER.x, y: 42, z: CARRIER.z + 230, r: 48, carrierOffset: [0, 42, 230] },
    ],
    goal: 'carrier',
  },
  'free-flight': {
    id: 'free-flight',
    title: 'ARCHIPELAGO PATROL · FREE FLIGHT',
    brief: 'Cruise Brightwater Harbor, pass under Meridian Bridge, ride alpine thermals, or practice touch-and-goes.',
    weather: 'clear',
    spawn: { x: 920, y: 220, z: 980, heading: 345, speed: 88, throttle: 0.72, gear: false, flaps: 0 },
    waypoints: [
      { label: 'HARBOR', x: 780, y: 180, z: -150, r: 90 },
      { label: 'BRIDGE', x: 1740, y: 105, z: -620, r: 85 },
      { label: 'TURBINES', x: 2720, y: 220, z: -820, r: 95 },
    ],
    goal: 'rings',
  },
};

export const MISSION_ORDER = ['crosswind-final', 'alpine-rescue', 'carrier-trap', 'free-flight'];

export class MissionManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.current = MISSIONS['crosswind-final'];
    this.rings = [];
    this.activeIndex = 0;
    this.score = 0;
    this.completed = false;
    this.statusText = '';
    this.bannerTimer = 0;
  }

  load(id, physics, world, { preserveWeather = false } = {}) {
    const m = MISSIONS[id] ?? MISSIONS['crosswind-final'];
    this.current = m;
    this.activeIndex = 0;
    this.score = 0;
    this.completed = false;
    this.statusText = m.title;
    this.bannerTimer = 3.5;

    if (!preserveWeather) world.setWeather(m.weather);
    physics.reset(m.spawn);

    while (this.group.children.length > 0) {
      const ch = this.group.children.pop();
      if (ch.geometry) ch.geometry.dispose();
    }
    this.rings = m.waypoints.map((wp, idx) => {
      const outer = new THREE.Mesh(
        new THREE.TorusGeometry(wp.r, 1.45, 10, 56),
        new THREE.MeshBasicMaterial({
          color: idx === 0 ? 0xf5d06e : 0x7fd4e6,
          transparent: true,
          opacity: idx === 0 ? 0.72 : 0.24,
          depthWrite: false,
        }),
      );
      const inner = new THREE.Mesh(
        new THREE.TorusGeometry(wp.r * 0.88, 0.55, 8, 44),
        new THREE.MeshBasicMaterial({
          color: 0xfff0be,
          transparent: true,
          opacity: idx === 0 ? 0.36 : 0.12,
          depthWrite: false,
        }),
      );
      const holder = new THREE.Group();
      holder.add(outer, inner);
      const minY = Math.max(wp.y, heightAt(wp.x, wp.z) + wp.r + 12);
      holder.position.set(wp.x, minY, wp.z);
      this.group.add(holder);
      return { wp, holder, outer, inner, cleared: false };
    });
  }

  activeWaypoint(t) {
    if (this.activeIndex < this.rings.length) {
      const r = this.rings[this.activeIndex];
      return { label: r.wp.label, position: r.holder.position };
    }
    if (this.current.goal === 'carrier') {
      const cp = carrierPose(t);
      return { label: 'CVN-09 DECK', position: new THREE.Vector3(cp.x, CARRIER.deckHeight + 10, cp.z) };
    }
    return { label: 'RWY 36', position: new THREE.Vector3(RUNWAY.x, RUNWAY.elevation + 10, RUNWAY.aimPoint) };
  }

  update(t, dt, physics) {
    if (this.bannerTimer > 0) this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    const cp = carrierPose(t);
    this.rings.forEach((r, idx) => {
      if (r.wp.carrierOffset) {
        r.holder.position.set(cp.x + r.wp.carrierOffset[0], r.wp.carrierOffset[1], cp.z + r.wp.carrierOffset[2]);
      }
      r.inner.rotation.z = t * (idx === this.activeIndex ? 1.4 : 0.4);
      const active = idx === this.activeIndex && !r.cleared;
      r.holder.visible = !r.cleared;
      r.outer.material.color.set(active ? 0xf5d06e : 0x7fd4e6);
      r.outer.material.opacity = active ? 0.68 + 0.14 * Math.sin(t * 5) : 0.22;
      r.inner.material.opacity = active ? 0.36 : 0.1;
    });

    if (this.completed || physics.crashed) return { event: null };

    // Check active waypoint gate
    if (this.activeIndex < this.rings.length) {
      const r = this.rings[this.activeIndex];
      if (physics.position.distanceTo(r.holder.position) < r.wp.r * 1.15) {
        r.cleared = true;
        this.activeIndex += 1;
        this.score += 250;
        this.statusText = `GATE ${r.wp.label} CLEARED (+250)`;
        this.bannerTimer = 2.4;
        if (this.activeIndex >= this.rings.length && this.current.goal === 'rings') {
          this.completed = true;
          this.score += 500;
          this.statusText = `SORTIE COMPLETE · SCORE ${this.score}`;
          this.bannerTimer = 6;
        }
        return { event: 'gate' };
      }
    }

    // Runway landing completion
    if (this.current.goal === 'runway' && physics.onGround && physics.surfaceKind === 'runway' && physics.groundSpeed < 22) {
      this.completed = true;
      this.score += 800;
      const td = physics.lastTouchdown;
      this.statusText = `RWY 36 LANDING COMPLETE · ${td ? td.grade : 'SAFE'} (+800)`;
      this.bannerTimer = 8;
      return { event: 'complete' };
    }

    // Carrier arrestor wire trap completion
    if (this.current.goal === 'carrier' && physics.onGround && physics.surfaceKind === 'deck' && (physics.trapped || physics.groundSpeed < 16)) {
      this.completed = true;
      this.score += 1000;
      this.statusText = `3-WIRE TRAP ON CVN-09! · SCORE ${this.score}`;
      this.bannerTimer = 8;
      return { event: 'trap' };
    }

    return { event: null };
  }
}
