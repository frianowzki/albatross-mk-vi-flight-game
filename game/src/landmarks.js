// Hand-placed landmarks of the Seraphine Archipelago: Runway 36 with its overwater approach-light
// pier, rabbit strobes and PAPI, the control tower beacon, Brightwater's lit skyline, the Meridian
// suspension bridge, Turbine Cay's wind farm, CVN-09 and her escorts, balloons and thermals.
import * as THREE from 'three';
import { RUNWAY, CARRIER, BRIDGE, clamp, lerp } from './config.js';
import { heightAt, carrierPose, CITY_BOUNDS } from './heightField.js';
import { createRandom } from './noise.js';
import { runwayTexture, facadeTexture, glowTexture, deckTexture, balloonTexture, canvasTexture } from './textures.js';

const GLOW = glowTexture();

/** A cloud of glowing light points (runway edges, approach bars, deck lights). */
function lightPoints(points, color, size) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.PointsMaterial({
    map: GLOW,
    color,
    size,
    sizeAttenuation: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  return new THREE.Points(geometry, material);
}

function std(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...extra });
}

export const THERMALS = [
  { x: -1200, z: -2600, radius: 260, strength: 6.5 },
  { x: -3300, z: -3000, radius: 320, strength: 8.5 },
  { x: 900, z: -3000, radius: 240, strength: 5.5 },
  { x: -2600, z: 300, radius: 280, strength: 6 },
];

export class Landmarks {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.nightLights = [];
    this.emissiveMats = [];
    this.spinners = [];
    this.buildRunway();
    this.buildApproachPier();
    this.buildTower();
    this.buildCity();
    this.buildBridge();
    this.buildTurbines();
    this.buildCoastalVillages();
    this.buildLighthouseAndBoats();
    this.buildCarrierGroup();
    this.buildBalloons();
    this.buildThermals();
  }

  buildRunway() {
    const length = RUNWAY.threshold - RUNWAY.far;
    const geometry = new THREE.PlaneGeometry(RUNWAY.width, length);
    geometry.rotateX(-Math.PI / 2);
    const runway = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: runwayTexture(), roughness: 0.92 }));
    runway.position.set(RUNWAY.x, RUNWAY.elevation + 0.06, (RUNWAY.threshold + RUNWAY.far) / 2);
    runway.receiveShadow = true;
    this.group.add(runway);

    const apron = new THREE.Mesh(new THREE.PlaneGeometry(140, 360).rotateX(-Math.PI / 2), std('#6d7176', { roughness: 0.95 }));
    apron.position.set(-130, RUNWAY.elevation + 0.04, -300);
    apron.receiveShadow = true;
    this.group.add(apron);
    const taxi = new THREE.Mesh(new THREE.PlaneGeometry(90, 18).rotateX(-Math.PI / 2), std('#55595e'));
    taxi.position.set(-55, RUNWAY.elevation + 0.05, -300);
    this.group.add(taxi);

    const edges = [];
    for (let z = RUNWAY.far; z <= RUNWAY.threshold; z += 60) {
      edges.push(new THREE.Vector3(-RUNWAY.width / 2 - 1, RUNWAY.elevation + 0.5, z));
      edges.push(new THREE.Vector3(RUNWAY.width / 2 + 1, RUNWAY.elevation + 0.5, z));
    }
    this.addNight(lightPoints(edges, 0xfff2d0, 5));
    const green = [];
    const red = [];
    for (let x = -RUNWAY.width / 2; x <= RUNWAY.width / 2; x += 4) {
      green.push(new THREE.Vector3(x, RUNWAY.elevation + 0.5, RUNWAY.threshold + 2));
      red.push(new THREE.Vector3(x, RUNWAY.elevation + 0.5, RUNWAY.far - 2));
    }
    this.addNight(lightPoints(green, 0x4dff7a, 6));
    this.addNight(lightPoints(red, 0xff3b30, 6));

    // PAPI: four lights left of the aim point, red/white by the viewer's glide angle.
    this.papi = [];
    for (let i = 0; i < 4; i += 1) {
      const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      p.position.set(-RUNWAY.width / 2 - 14 - i * 9, RUNWAY.elevation + 1.2, RUNWAY.aimPoint);
      p.scale.setScalar(9);
      this.group.add(p);
      this.papi.push(p);
    }

    for (let i = 0; i < 2; i += 1) {
      const hangar = new THREE.Mesh(new THREE.CylinderGeometry(16, 16, 46, 20, 1, false, 0, Math.PI), std('#9aa4ad', { metalness: 0.5, roughness: 0.45 }));
      hangar.rotation.z = Math.PI / 2;
      hangar.rotation.y = Math.PI / 2;
      hangar.position.set(-170, RUNWAY.elevation, -420 + i * 60);
      hangar.castShadow = true;
      hangar.receiveShadow = true;
      this.group.add(hangar);
    }
  }

  buildApproachPier() {
    const z0 = RUNWAY.threshold + 60;
    const bars = 30;
    const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.6, 1, 6), std('#5a5148'), bars * 2);
    const deck = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), std('#6b6359'), bars * 2);
    const m = new THREE.Matrix4();
    const lights = [];
    this.rabbitPositions = [];
    for (let i = 0; i < bars; i += 1) {
      const z = z0 + i * 30;
      const top = RUNWAY.elevation - 2 + i * 0.05;
      for (let s = 0; s < 2; s += 1) {
        const x = s === 0 ? -6 : 6;
        m.compose(new THREE.Vector3(x, top / 2 - 4, z), new THREE.Quaternion(), new THREE.Vector3(1, top + 8, 1));
        post.setMatrixAt(i * 2 + s, m);
      }
      m.compose(new THREE.Vector3(0, top, z), new THREE.Quaternion(), new THREE.Vector3(i % 5 === 4 ? 30 : 14, 0.6, 1.4));
      deck.setMatrixAt(i * 2, m);
      m.compose(new THREE.Vector3(0, top - 0.4, z), new THREE.Quaternion(), new THREE.Vector3(1.4, 0.6, 30));
      deck.setMatrixAt(i * 2 + 1, m);
      const width = i % 5 === 4 ? 13 : 6;
      for (let x = -width; x <= width; x += 3) lights.push(new THREE.Vector3(x, top + 0.8, z));
      this.rabbitPositions.push(new THREE.Vector3(0, top + 1.6, z));
    }
    post.castShadow = true;
    this.group.add(post, deck);
    this.addNight(lightPoints(lights, 0xffe7b0, 5));
    this.rabbit = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xddeeff, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.rabbit.scale.setScalar(22);
    this.group.add(this.rabbit);
  }

  buildTower() {
    const x = -150;
    const z = -120;
    const base = RUNWAY.elevation;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 34, 12), std('#d8d4cc'));
    shaft.position.set(x, base + 17, z);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 5, 6, 10), new THREE.MeshPhysicalMaterial({ color: '#2a5d73', metalness: 0.3, roughness: 0.1, clearcoat: 1, emissive: '#3d7f95', emissiveIntensity: 0.2 }));
    cab.position.set(x, base + 37, z);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 1.2, 10), std('#30343a'));
    roof.position.set(x, base + 40.6, z);
    for (const mesh of [shaft, cab, roof]) {
      mesh.castShadow = true;
      this.group.add(mesh);
    }
    this.emissiveMats.push(cab.material);
    const coneGeo = new THREE.ConeGeometry(14, 160, 24, 1, true);
    coneGeo.translate(0, -80, 0);
    coneGeo.rotateZ(Math.PI / 2);
    this.beacon = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: 0xbfffd0, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true }));
    this.beacon.position.set(x, base + 43, z);
    this.group.add(this.beacon);
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xbfffd0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    lamp.scale.setScalar(10);
    lamp.position.set(x, base + 43, z);
    this.group.add(lamp);
  }

  buildCity() {
    const rnd = createRandom(1701);
    const materials = [];
    for (let i = 0; i < 4; i += 1) {
      const mat = new THREE.MeshStandardMaterial({
        map: facadeTexture(10 + i, false),
        emissiveMap: facadeTexture(20 + i, true),
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0,
        roughness: 0.55,
        metalness: 0.25,
        color: ['#e7ecf2', '#d6dfe8', '#f0e6da', '#cfd8e2'][i],
      });
      materials.push(mat);
      this.emissiveMats.push(mat);
    }
    const roof = std('#4a5058');
    const tops = [];
    const cols = 6;
    for (let i = 0; i < 24; i += 1) {
      const c = i % cols;
      const r = Math.floor(i / cols);
      const x = lerp(CITY_BOUNDS.x0 + 90, CITY_BOUNDS.x1 - 90, c / (cols - 1)) + (rnd() - 0.5) * 40;
      const z = lerp(CITY_BOUNDS.z0 + 120, CITY_BOUNDS.z1 - 120, r / 3) + (rnd() - 0.5) * 40;
      const w = 28 + rnd() * 26;
      const d = 28 + rnd() * 26;
      const centreBias = 1 - Math.abs(c - 2.5) / 3;
      const h = 26 + rnd() * 50 + centreBias * 70;
      const ground = heightAt(x, z);
      const mat = materials[i % 4].clone();
      const tex = mat.map.clone();
      tex.repeat.set(Math.max(1, Math.round(w / 22)), Math.max(1, Math.round(h / 40)));
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.needsUpdate = true;
      const em = mat.emissiveMap.clone();
      em.repeat.copy(tex.repeat);
      em.wrapS = em.wrapT = THREE.RepeatWrapping;
      em.needsUpdate = true;
      mat.map = tex;
      mat.emissiveMap = em;
      this.emissiveMats.push(mat);
      const building = new THREE.Mesh(new THREE.BoxGeometry(w, h + 20, d), [mat, mat, roof, roof, mat, mat]);
      building.position.set(x, ground + h / 2 - 10, z);
      building.castShadow = true;
      building.receiveShadow = true;
      this.group.add(building);
      tops.push(new THREE.Vector3(x, ground + h + 1, z));
    }
    this.addNight(lightPoints(tops, 0xff3020, 7), 0.6);
    const quay = new THREE.Mesh(new THREE.BoxGeometry(CITY_BOUNDS.x1 - CITY_BOUNDS.x0 + 160, 4, 30), std('#8f8b84'));
    quay.position.set((CITY_BOUNDS.x0 + CITY_BOUNDS.x1) / 2, 2, CITY_BOUNDS.z1 + 120);
    this.group.add(quay);
  }

  buildBridge() {
    const steel = new THREE.MeshStandardMaterial({ color: '#c8452e', roughness: 0.5, metalness: 0.4 });
    const concrete = std('#9b9890');
    const z = BRIDGE.z;
    const towerTop = 150;
    for (const tx of [BRIDGE.towerA, BRIDGE.towerB]) {
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(4, towerTop + 20, 4), steel);
        leg.position.set(tx, towerTop / 2 - 10, z + side * 9);
        leg.castShadow = true;
        this.group.add(leg);
      }
      for (const y of [BRIDGE.deck - 6, 105, towerTop - 4]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(3.5, 3.5, 22), steel);
        beam.position.set(tx, y, z);
        this.group.add(beam);
      }
    }
    const span = BRIDGE.x1 - BRIDGE.x0;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(span, 2.6, 18), concrete);
    deck.position.set((BRIDGE.x0 + BRIDGE.x1) / 2, BRIDGE.deck, z);
    deck.castShadow = true;
    deck.receiveShadow = true;
    this.group.add(deck);
    for (const ex of [BRIDGE.x0 + 10, BRIDGE.x1 - 10]) {
      const g = heightAt(ex, z);
      const pier = new THREE.Mesh(new THREE.BoxGeometry(10, BRIDGE.deck - g + 4, 14), concrete);
      pier.position.set(ex, (BRIDGE.deck + g) / 2 - 2, z);
      this.group.add(pier);
    }
    const cableMat = new THREE.MeshStandardMaterial({ color: '#d9533a', roughness: 0.4, metalness: 0.6 });
    const hangers = [];
    for (const side of [-1, 1]) {
      const zz = z + side * 9;
      const pts = [];
      const anchorsY = BRIDGE.deck + 1;
      const segment = (xa, ya, xb, yb, sag, n) => {
        for (let i = 0; i <= n; i += 1) {
          const t = i / n;
          const x = lerp(xa, xb, t);
          const y = lerp(ya, yb, t) - sag * 4 * t * (1 - t);
          pts.push(new THREE.Vector3(x, y, zz));
          if (i > 0 && i < n && y > BRIDGE.deck + 3) hangers.push(new THREE.Vector3(x, y, zz), new THREE.Vector3(x, BRIDGE.deck + 1, zz));
        }
      };
      segment(BRIDGE.x0, anchorsY, BRIDGE.towerA, towerTop, 18, 10);
      pts.pop();
      segment(BRIDGE.towerA, towerTop, BRIDGE.towerB, towerTop, 92, 24);
      pts.pop();
      segment(BRIDGE.towerB, towerTop, BRIDGE.x1, anchorsY, 18, 10);
      const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.9, 6, false), cableMat);
      this.group.add(cable);
    }
    const hangerLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(hangers), new THREE.LineBasicMaterial({ color: '#e8d9c8' }));
    this.group.add(hangerLines);
    const towerLights = [];
    for (const tx of [BRIDGE.towerA, BRIDGE.towerB]) towerLights.push(new THREE.Vector3(tx, towerTop + 2, z - 9), new THREE.Vector3(tx, towerTop + 2, z + 9));
    this.addNight(lightPoints(towerLights, 0xff3020, 10), 0.7);
  }

  buildTurbines() {
    const spots = [
      [2600, -1500], [2900, -1150], [2650, -800], [3000, -450], [2700, -100],
      [-580, -420], [-740, -680], [-890, -960], [-1040, -1240],
    ];
    const white = std('#eef1f4', { roughness: 0.5 });
    const bladeGeo = new THREE.BoxGeometry(2.2, 34, 0.6);
    bladeGeo.translate(0, 17, 0);
    const tops = [];
    for (const [x, z] of spots) {
      const g = heightAt(x, z);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.4, 72, 10), white);
      tower.position.set(x, g + 36, z);
      tower.castShadow = true;
      this.group.add(tower);
      const nacelle = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 9), white);
      nacelle.position.set(x, g + 73, z);
      this.group.add(nacelle);
      const hub = new THREE.Group();
      hub.position.set(x, g + 73, z - 5);
      for (let b = 0; b < 3; b += 1) {
        const blade = new THREE.Mesh(bladeGeo, white);
        blade.rotation.z = (b * Math.PI * 2) / 3;
        blade.castShadow = true;
        hub.add(blade);
      }
      hub.rotation.z = x * 0.01;
      this.group.add(hub);
      this.spinners.push({ object: hub, axis: 'z', speed: 0.9 + (x % 7) * 0.03 });
      tops.push(new THREE.Vector3(x, g + 76, z));
    }
    this.addNight(lightPoints(tops, 0xff2a1a, 9), 0.5);
  }

  buildCoastalVillages() {
    const rnd = createRandom(3141);
    const roofColors = ['#d95a3a', '#e89342', '#39968c', '#c94c38', '#e5b84b'];
    const wallMat = std('#f2eadc', { roughness: 0.85 });
    const roofMats = roofColors.map((c) => std(c, { roughness: 0.72 }));

    const clusters = [
      { cx: -460, cz: 320, rx: 280, rz: 190, count: 28 },
      { cx: 430, cz: 420, rx: 240, rz: 170, count: 22 },
    ];
    for (const cl of clusters) {
      for (let i = 0; i < cl.count; i += 1) {
        const x = cl.cx + (rnd() - 0.5) * 2 * cl.rx;
        const z = cl.cz + (rnd() - 0.5) * 2 * cl.rz;
        const g = heightAt(x, z);
        if (g < 2.2 || g > 38) continue;
        if (Math.abs(x) < 120 && z > RUNWAY.far - 100 && z < RUNWAY.threshold + 140) continue;
        const w = 11 + rnd() * 9;
        const d = 10 + rnd() * 8;
        const h = 6 + rnd() * 5;
        const yaw = rnd() * Math.PI * 2;
        const house = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
        body.position.y = h / 2;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, h * 0.55, 4), roofMats[i % roofMats.length]);
        roof.rotation.y = Math.PI / 4;
        roof.position.y = h + h * 0.25;
        body.castShadow = true;
        house.add(body, roof);
        house.position.set(x, g - 0.4, z);
        house.rotation.y = yaw;
        this.group.add(house);
      }
    }

    // Coastal palm trees along sandy shorelines
    const trunkGeo = new THREE.CylinderGeometry(0.45, 0.85, 11, 6);
    trunkGeo.translate(0, 5.5, 0);
    const frondGeo = new THREE.ConeGeometry(5.2, 3.2, 7);
    frondGeo.translate(0, 11.4, 0);
    const maxPalms = 240;
    const trunks = new THREE.InstancedMesh(trunkGeo, std('#8d6844', { roughness: 0.92 }), maxPalms);
    const fronds = new THREE.InstancedMesh(frondGeo, std('#2f8746', { roughness: 0.82, flatShading: true }), maxPalms);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    let n = 0;
    for (let tries = 0; tries < 6000 && n < maxPalms; tries += 1) {
      const x = (rnd() - 0.5) * 2800;
      const z = -900 + rnd() * 1950;
      const g = heightAt(x, z);
      if (g < 1.8 || g > 14) continue;
      if (Math.abs(x) < 110 && z > RUNWAY.far - 80 && z < RUNWAY.threshold + 120) continue;
      const k = 0.75 + rnd() * 0.65;
      p.set(x, g - 0.3, z);
      q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.18, rnd() * 6.28, (rnd() - 0.5) * 0.18));
      s.set(k, k * (0.85 + rnd() * 0.35), k);
      m.compose(p, q, s);
      trunks.setMatrixAt(n, m);
      fronds.setMatrixAt(n, m);
      n += 1;
    }
    trunks.count = n;
    fronds.count = n;
    this.group.add(trunks, fronds);
  }

  buildLighthouseAndBoats() {
    // Red-and-white striped coastal lighthouse on the eastern point
    const lx = 760;
    const lz = 610;
    const lg = Math.max(2, heightAt(lx, lz));
    const lh = new THREE.Group();
    const white = std('#f3f1ea');
    const red = std('#d63d28');
    for (let i = 0; i < 5; i += 1) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(3.4 - i * 0.3, 3.7 - i * 0.3, 7, 12), i % 2 === 0 ? white : red);
      seg.position.y = 3.5 + i * 7;
      seg.castShadow = true;
      lh.add(seg);
    }
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 4, 12), new THREE.MeshBasicMaterial({ color: 0xfff3be }));
    lantern.position.y = 37;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.8, 3.5, 12), red);
    cap.position.y = 40.5;
    lh.add(lantern, cap);
    lh.position.set(lx, lg - 0.5, lz);
    this.group.add(lh);

    // Coastal ferry and sailboats gliding near the bay
    this.boats = [];
    const ferry = new THREE.Group();
    const fHull = new THREE.Mesh(new THREE.BoxGeometry(11, 4.5, 36), std('#d84a30', { roughness: 0.6 }));
    fHull.position.y = 1.6;
    const fCabin = new THREE.Mesh(new THREE.BoxGeometry(9, 6.5, 22), std('#f5f3ec', { roughness: 0.5 }));
    fCabin.position.set(0, 6.5, 2);
    ferry.add(fHull, fCabin, this.makeWake(12, 95));
    ferry.position.set(-220, 0, 1450);
    ferry.rotation.y = 0.52;
    this.group.add(ferry);
    this.boats.push({ object: ferry, vx: 3.5, vz: -6.0, base: new THREE.Vector3(-220, 0, 1450) });

    const sailSpots = [[280, 1260, -0.4], [-520, 1180, 0.9], [490, 1020, -1.1]];
    for (const [bx, bz, rot] of sailSpots) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.2, 13), std('#f2efe8'));
      hull.position.y = 0.9;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 14, 6), std('#4a5058'));
      mast.position.y = 8;
      const sail = new THREE.Mesh(new THREE.ConeGeometry(4.8, 12, 3), std('#faf7ef', { side: THREE.DoubleSide }));
      sail.position.set(0, 8.2, 1.2);
      sail.scale.set(0.12, 1, 1);
      boat.add(hull, mast, sail, this.makeWake(4.5, 42));
      boat.position.set(bx, 0, bz);
      boat.rotation.y = rot;
      this.group.add(boat);
      this.boats.push({ object: boat, vx: Math.sin(rot) * 2.2, vz: Math.cos(rot) * 2.2, base: new THREE.Vector3(bx, 0, bz) });
    }
  }

  buildCarrierGroup() {
    const carrier = new THREE.Group();
    const L = CARRIER.length;
    const W = CARRIER.width;
    const shape = new THREE.Shape();
    shape.moveTo(-W * 0.36, -L / 2);
    shape.lineTo(W * 0.36, -L / 2);
    shape.lineTo(W * 0.5, -L * 0.2);
    shape.lineTo(W * 0.5, L * 0.3);
    shape.quadraticCurveTo(W * 0.3, L * 0.48, 0, L / 2 + 18);
    shape.quadraticCurveTo(-W * 0.3, L * 0.48, -W * 0.5, L * 0.3);
    shape.lineTo(-W * 0.5, -L * 0.2);
    shape.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: CARRIER.deckHeight + 6, bevelEnabled: false });
    hullGeo.rotateX(-Math.PI / 2);
    hullGeo.translate(0, -6, 0);
    const hull = new THREE.Mesh(hullGeo, std('#5c636b', { roughness: 0.7, metalness: 0.2 }));
    hull.castShadow = true;
    hull.receiveShadow = true;
    carrier.add(hull);
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(W - 4, L - 4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: deckTexture(), roughness: 0.9 }));
    deck.position.y = CARRIER.deckHeight + 0.08;
    deck.receiveShadow = true;
    carrier.add(deck);
    const islandMat = std('#6d747c');
    const island = new THREE.Mesh(new THREE.BoxGeometry(10, 22, 34), islandMat);
    island.position.set(W / 2 - 4, CARRIER.deckHeight + 11, 10);
    island.castShadow = true;
    carrier.add(island);
    const bridgeBox = new THREE.Mesh(new THREE.BoxGeometry(12, 6, 18), new THREE.MeshStandardMaterial({ color: '#3a4048', emissive: '#88b7ff', emissiveIntensity: 0.1 }));
    bridgeBox.position.set(W / 2 - 4, CARRIER.deckHeight + 25, 4);
    carrier.add(bridgeBox);
    this.emissiveMats.push(bridgeBox.material);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 22, 6), islandMat);
    mast.position.set(W / 2 - 4, CARRIER.deckHeight + 38, 8);
    carrier.add(mast);
    const radar = new THREE.Mesh(new THREE.BoxGeometry(9, 2.2, 0.6), std('#d9dde2'));
    radar.position.set(W / 2 - 4, CARRIER.deckHeight + 46, 8);
    carrier.add(radar);
    this.spinners.push({ object: radar, axis: 'y', speed: 2.2 });
    const wires = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.18, W * 0.7, 6), std('#202226', { metalness: 0.8, roughness: 0.3 }), 4);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 4; i += 1) {
      m.compose(new THREE.Vector3(0, CARRIER.deckHeight + 0.3, L / 2 - 50 - i * 14), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)), new THREE.Vector3(1, 1, 1));
      wires.setMatrixAt(i, m);
    }
    carrier.add(wires);
    const deckLights = [];
    for (let z = -L / 2 + 10; z < L / 2 - 6; z += 18) {
      deckLights.push(new THREE.Vector3(-W / 2 + 6, CARRIER.deckHeight + 0.6, z), new THREE.Vector3(W / 2 - 14, CARRIER.deckHeight + 0.6, z));
    }
    for (let x = -10; x <= 10; x += 2.5) deckLights.push(new THREE.Vector3(x, CARRIER.deckHeight + 0.6, L / 2 - 4));
    const lights = lightPoints(deckLights, 0xffc070, 4);
    carrier.add(lights);
    this.nightLights.push({ object: lights, minDay: 0.3 });
    // Meatball (optical landing aid) on the port side.
    this.meatball = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color: 0xffb020, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.meatball.scale.setScalar(8);
    this.meatball.position.set(-W / 2 + 4, CARRIER.deckHeight + 2.5, L / 2 - 90);
    carrier.add(this.meatball);
    carrier.add(this.makeWake(70, 420));
    this.carrier = carrier;
    this.group.add(carrier);

    this.ships = [];
    const escorts = [
      { r: 900, phase: 0.6, speed: 0.0042, len: 120 },
      { r: 1250, phase: 2.9, speed: 0.0033, len: 95 },
      { r: 700, phase: 4.4, speed: 0.0055, len: 70 },
    ];
    for (const e of escorts) {
      const ship = new THREE.Group();
      const hullS = new THREE.Mesh(new THREE.BoxGeometry(e.len * 0.16, 9, e.len), std('#69717a'));
      hullS.position.y = 2;
      const bow = new THREE.Mesh(new THREE.ConeGeometry(e.len * 0.08, e.len * 0.25, 4), std('#69717a'));
      bow.rotation.x = -Math.PI / 2;
      bow.rotation.y = Math.PI / 4;
      bow.position.set(0, 2, -e.len * 0.62);
      const sup = new THREE.Mesh(new THREE.BoxGeometry(e.len * 0.1, 10, e.len * 0.25), std('#8a9299'));
      sup.position.set(0, 11, e.len * 0.05);
      ship.add(hullS, bow, sup, this.makeWake(e.len * 0.18, e.len * 2.4));
      for (const mesh of [hullS, sup]) mesh.castShadow = true;
      this.group.add(ship);
      this.ships.push({ object: ship, ...e });
    }
  }

  makeWake(width, length) {
    const tex = canvasTexture(64, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(255,255,255,0.85)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w * 0.35, 0);
      ctx.lineTo(w * 0.65, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.fill();
    });
    const wake = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 2.2, length).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.75 }),
    );
    wake.position.set(0, 0.35, length / 2 + width * 0.6);
    wake.renderOrder = 2;
    return wake;
  }

  buildBalloons() {
    const sets = [
      ['#ff5a4e', '#ffd34a'], ['#2f7bff', '#ffffff'], ['#3fcf8e', '#173d63'], ['#ff8a2a', '#7d3cff'],
    ];
    const spots = [[-3500, 900, 380], [-1800, 600, 520], [-600, -2200, 640], [400, 1500, 300]];
    this.balloons = [];
    spots.forEach(([x, z, y], i) => {
      const b = new THREE.Group();
      const env = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 16), new THREE.MeshStandardMaterial({ map: balloonTexture(sets[i]), roughness: 0.6 }));
      env.scale.set(1, 1.2, 1);
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 2, 6, 12, 1, true), new THREE.MeshStandardMaterial({ color: sets[i][0], side: THREE.DoubleSide }));
      skirt.position.y = -11.5;
      const basket = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 2.2), std('#7a5230'));
      basket.position.y = -16;
      env.castShadow = true;
      b.add(env, skirt, basket);
      b.position.set(x, y, z);
      this.group.add(b);
      this.balloons.push({ object: b, base: new THREE.Vector3(x, y, z), phase: i * 1.7 });
    });
  }

  buildThermals() {
    this.thermalRings = [];
    const mat = new THREE.MeshBasicMaterial({ color: 0xffb35a, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    for (const t of THERMALS) {
      const ground = Math.max(0, heightAt(t.x, t.z));
      for (let k = 0; k < 3; k += 1) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(t.radius * 0.6, 3, 6, 48), mat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(t.x, ground + 200 + k * 220, t.z);
        this.group.add(ring);
        this.thermalRings.push({ mesh: ring, base: ground + 120, phase: k / 3, thermal: t });
      }
    }
  }

  addNight(object, minDay = 0.35) {
    this.group.add(object);
    this.nightLights.push({ object, minDay });
  }

  /** Animate rotating, flashing and moving landmarks; brighten lights at night and in storms. */
  update(t, dt, atmos, viewerPos) {
    const dark = clamp(1 - atmos.day + atmos.storm * 0.5, 0, 1);
    for (const n of this.nightLights) n.object.material.opacity = lerp(n.minDay, 1, dark);
    for (const mat of this.emissiveMats) mat.emissiveIntensity = lerp(0.03, 1.6, dark);
    for (const s of this.spinners) s.object.rotation[s.axis] += s.speed * dt;
    this.beacon.rotation.y = t * 1.6;
    this.beacon.material.opacity = lerp(0.05, 0.22, dark);

    const cycle = (t * 2) % 1;
    const idx = Math.floor((1 - cycle) * (this.rabbitPositions.length - 1));
    this.rabbit.position.copy(this.rabbitPositions[idx]);
    this.rabbit.material.opacity = lerp(0.55, 1, dark);

    const dx = viewerPos.x - this.papi[0].position.x;
    const dz = viewerPos.z - RUNWAY.aimPoint;
    const glide = Math.atan2(viewerPos.y - RUNWAY.elevation, Math.max(10, Math.hypot(dx, dz))) * (180 / Math.PI);
    const thresholds = [3.5, 3.17, 2.83, 2.5];
    this.papi.forEach((p, i) => p.material.color.set(glide > thresholds[i] ? 0xffffff : 0xff2a1a));

    const pose = carrierPose(t);
    this.carrier.position.set(pose.x, 0, pose.z);
    this.ships.forEach((s) => {
      const a = s.phase + t * s.speed * 6;
      s.object.position.set(pose.x + Math.cos(a) * s.r, 0, pose.z + Math.sin(a) * s.r);
      s.object.rotation.y = -a;
    });
    this.balloons.forEach((b) => {
      b.object.position.set(b.base.x + Math.sin(t * 0.05 + b.phase) * 60, b.base.y + Math.sin(t * 0.3 + b.phase) * 6, b.base.z + t * 0.8);
    });
    if (this.boats) {
      this.boats.forEach((b) => {
        b.object.position.set(b.base.x + b.vx * t, 0, b.base.z + b.vz * t);
      });
    }
    for (const r of this.thermalRings) {
      const k = (r.phase + t * 0.05) % 1;
      r.mesh.position.y = r.base + k * 700;
      r.mesh.material.opacity = 0.2;
      r.mesh.scale.setScalar(0.8 + k * 0.5);
    }
  }
}
