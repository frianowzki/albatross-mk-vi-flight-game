// High-detail 3D PBR clearcoat Albatross Mk.VI turboprop + 3 orbiting AI traffic aircraft.
// Local axes: -Z forward (nose), +Y up, +X right wing.
import * as THREE from 'three';
import { clamp, lerp } from './config.js';
import { liveryTexture, finTexture, glowTexture, canvasTexture } from './textures.js';
import { heightAt } from './heightField.js';

const GLOW = glowTexture();

function propDiscTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, w * 0.48);
    g.addColorStop(0, 'rgba(30,34,40,0.45)');
    g.addColorStop(0.55, 'rgba(40,46,56,0.28)');
    g.addColorStop(0.84, 'rgba(255,210,70,0.55)');
    g.addColorStop(0.92, 'rgba(255,255,255,0.65)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.48, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 4; i += 1) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i * Math.PI) / 2);
      ctx.fillStyle = 'rgba(20,24,30,0.34)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, w * 0.46, -0.14, 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  });
}

function buildFuselageGeometry() {
  // Sculpted fuselage via LatheGeometry around Y, then rotated so nose points toward -Z.
  const pts = [
    [0.01, 5.4],
    [0.24, 5.1],
    [0.52, 4.35],
    [0.68, 3.2],
    [0.74, 1.8],
    [0.72, 0.2],
    [0.64, -1.6],
    [0.48, -3.4],
    [0.30, -5.0],
    [0.14, -6.1],
    [0.01, -6.35],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateX(-Math.PI / 2);
  // Slight vertical oval cross-section
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    pos.setX(i, pos.getX(i) * 0.92);
    pos.setY(i, pos.getY(i) * 1.06);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildWing(side, matWhite, matBlue, matOrange, matDark) {
  const g = new THREE.Group();
  const s = side; // -1 left, +1 right
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0.9);
  wingShape.lineTo(0, -1.25);
  wingShape.lineTo(s * 6.4, -0.55);
  wingShape.lineTo(s * 6.4, 0.25);
  wingShape.closePath();

  const extrude = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  extrude.rotateX(Math.PI / 2);
  const wingMesh = new THREE.Mesh(extrude, matWhite);
  wingMesh.position.set(0, 0.06, -0.4);
  wingMesh.rotation.z = s * 0.045; // dihedral
  wingMesh.castShadow = true;
  wingMesh.receiveShadow = true;
  g.add(wingMesh);

  // Leading-edge blue/orange accent stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.05, 0.34), matBlue);
  stripe.position.set(s * 3.1, 0.14 + Math.abs(s) * 0.12, -1.0);
  stripe.rotation.z = s * 0.045;
  stripe.rotation.y = s * -0.09;
  g.add(stripe);

  // Sculpted canted winglet
  const wl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.88, 0.68), matOrange);
  wl.position.set(s * 6.52, 0.66, -0.18);
  wl.rotation.z = -s * 0.26;
  wl.rotation.y = s * 0.08;
  wl.castShadow = true;
  g.add(wl);

  // Hinged flap
  const flap = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.09, 0.42), matDark);
  flap.position.set(s * 2.1, 0.02, 0.56);
  flap.rotation.z = s * 0.045;
  g.add(flap);

  // Hinged aileron
  const aileron = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.34), matDark);
  aileron.position.set(s * 4.8, 0.14, 0.32);
  aileron.rotation.z = s * 0.045;
  g.add(aileron);

  // Underwing drop tank / pod
  const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 1.55, 6, 12), matBlue);
  pod.rotation.x = Math.PI / 2;
  pod.position.set(s * 2.35, -0.26, -0.3);
  pod.castShadow = true;
  g.add(pod);

  return { group: g, flap, aileron };
}

export class AlbatrossAircraft {
  constructor(scene, { isAI = false, accentColor = '#1f4fa8' } = {}) {
    this.scene = scene;
    this.isAI = isAI;
    this.root = new THREE.Group();
    scene.add(this.root);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: isAI ? null : liveryTexture(),
      color: isAI ? '#f2efe6' : '#f7f3e8',
      roughness: 0.26,
      metalness: 0.12,
      clearcoat: 0.95,
      clearcoatRoughness: 0.14,
    });
    const blueMat = new THREE.MeshPhysicalMaterial({
      color: isAI ? accentColor : '#d94826',
      roughness: 0.28,
      metalness: 0.18,
      clearcoat: 0.9,
      clearcoatRoughness: 0.16,
    });
    const orangeMat = new THREE.MeshPhysicalMaterial({
      color: isAI ? '#1c8a99' : '#e04224',
      roughness: 0.28,
      metalness: 0.15,
      clearcoat: 0.85,
    });
    const darkMetal = new THREE.MeshStandardMaterial({ color: '#262b33', roughness: 0.42, metalness: 0.72 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#d7dee6', roughness: 0.18, metalness: 0.92 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#183750',
      roughness: 0.06,
      metalness: 0.15,
      transmission: 0.55,
      transparent: true,
      opacity: 0.78,
      clearcoat: 1.0,
    });

    // Fuselage
    const fuselage = new THREE.Mesh(buildFuselageGeometry(), bodyMat);
    fuselage.castShadow = true;
    fuselage.receiveShadow = true;
    this.root.add(fuselage);

    // Turboprop nose spinner + cowling intake
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.9, 20), chrome);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.set(0, 0.02, -5.55);
    this.root.add(spinner);

    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.9), darkMetal);
    intake.position.set(0, -0.44, -4.35);
    this.root.add(intake);

    // Exhaust stacks
    for (const s of [-1, 1]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.55, 10), darkMetal);
      pipe.rotation.z = s * 0.4;
      pipe.rotation.x = Math.PI / 2.6;
      pipe.position.set(s * 0.54, -0.18, -3.8);
      this.root.add(pipe);
    }

    // WEP exhaust glow cone
    const wepGeo = new THREE.ConeGeometry(0.32, 2.2, 16, 1, true);
    wepGeo.rotateX(Math.PI / 2);
    this.wepCone = new THREE.Mesh(
      wepGeo,
      new THREE.MeshBasicMaterial({
        color: 0xff9a3c,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.wepCone.position.set(0, -0.22, -2.55);
    this.root.add(this.wepCone);

    // Bubble canopy & cockpit tub silhouette
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), glassMat);
    canopy.scale.set(0.95, 0.85, 2.55);
    canopy.position.set(0, 0.42, -0.95);
    this.root.add(canopy);

    const frameBow = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.04, 8, 20, Math.PI), darkMetal);
    frameBow.position.set(0, 0.44, -1.25);
    this.root.add(frameBow);

    // Pilot helmet inside canopy
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10), new THREE.MeshStandardMaterial({ color: '#e6edf5', roughness: 0.25 }));
    helmet.position.set(0, 0.64, -0.85);
    this.root.add(helmet);

    // Propeller assembly
    this.propGroup = new THREE.Group();
    this.propGroup.position.set(0, 0.02, -5.25);
    for (let i = 0; i < 4; i += 1) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.48, 0.03), darkMetal);
      blade.position.y = 0.72;
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.035), orangeMat);
      tip.position.y = 1.4;
      const holder = new THREE.Group();
      holder.rotation.z = (i * Math.PI) / 2;
      holder.add(blade, tip);
      this.propGroup.add(holder);
    }
    this.propDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.52, 32),
      new THREE.MeshBasicMaterial({ map: propDiscTexture(), transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.propGroup.add(this.propDisc);
    this.root.add(this.propGroup);

    // Wings
    this.leftWing = buildWing(-1, bodyMat, blueMat, orangeMat, darkMetal);
    this.rightWing = buildWing(1, bodyMat, blueMat, orangeMat, darkMetal);
    this.root.add(this.leftWing.group, this.rightWing.group);

    // Vertical tail fin + rudder
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(2.1, 0);
    finShape.lineTo(1.55, 2.05);
    finShape.lineTo(0.85, 2.05);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03 });
    finGeo.translate(-1.0, 0, -0.07);
    finGeo.rotateY(Math.PI / 2);
    const finMat = isAI ? blueMat : new THREE.MeshPhysicalMaterial({ map: finTexture(), roughness: 0.25, clearcoat: 0.9 });
    const fin = new THREE.Mesh(finGeo, finMat);
    fin.position.set(0, 0.25, 4.95);
    fin.castShadow = true;
    this.root.add(fin);

    this.rudder = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.75, 0.55), orangeMat);
    this.rudder.position.set(0, 1.15, 6.08);
    this.root.add(this.rudder);

    // Horizontal stabilizer + elevators
    const hstab = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.11, 0.85), bodyMat);
    hstab.position.set(0, 0.38, 5.25);
    hstab.castShadow = true;
    this.root.add(hstab);
    this.elevator = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.08, 0.36), darkMetal);
    this.elevator.position.set(0, 0.38, 5.82);
    this.root.add(this.elevator);

    // Tailhook for carrier trap
    this.hook = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 8), darkMetal);
    this.hook.rotation.x = 0.65;
    this.hook.position.set(0, -0.35, 4.9);
    this.root.add(this.hook);

    // Retractable tricycle landing gear
    this.gearGroup = new THREE.Group();
    const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.16, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const tireMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.9 });
    const gearSpecs = [
      [0, -1.1, -3.7],
      [-1.55, -1.1, 0.25],
      [1.55, -1.1, 0.25],
    ];
    for (const [gx, gy, gz] of gearSpecs) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 1.15, 8), chrome);
      strut.position.set(gx, gy + 0.45, gz);
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.position.set(gx, gy - 0.12, gz);
      this.gearGroup.add(strut, wheel);
    }
    // Landing light volumetric cone
    const coneGeo = new THREE.ConeGeometry(2.6, 26, 16, 1, true);
    coneGeo.translate(0, -13, 0);
    coneGeo.rotateX(Math.PI / 2);
    this.landingCone = new THREE.Mesh(
      coneGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfff3d4,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.landingCone.position.set(0, -0.78, -3.7);
    this.gearGroup.add(this.landingCone);
    this.root.add(this.gearGroup);

    // Nav & strobe flares
    const makeFlare = (color, scale, x, y, z) => {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: GLOW, color, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      );
      sp.scale.setScalar(scale);
      sp.position.set(x, y, z);
      this.root.add(sp);
      return sp;
    };
    this.navRed = makeFlare(0xff3030, 1.5, -6.58, 0.65, -0.2);
    this.navGreen = makeFlare(0x38ff68, 1.5, 6.58, 0.65, -0.2);
    this.strobeTail = makeFlare(0xffffff, 2.2, 0, 2.25, 5.75);
    this.beaconBelly = makeFlare(0xff3020, 1.4, 0, -0.68, 0.8);

    // Wingtip contrail ribbons (world space)
    if (!isAI) {
      this.trailLen = 48;
      this.trails = [-1, 1].map(() => {
        const arr = new Float32Array(this.trailLen * 3);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const line = new THREE.Line(
          geo,
          new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false }),
        );
        line.frustumCulled = false;
        scene.add(line);
        return { line, arr, count: 0 };
      });
      this._tipA = new THREE.Vector3();
      this._tipB = new THREE.Vector3();
    }
  }

  resetTrails(pos) {
    if (!this.trails) return;
    for (const tr of this.trails) {
      tr.count = 0;
      for (let i = 0; i < this.trailLen; i += 1) {
        tr.arr[i * 3] = pos.x;
        tr.arr[i * 3 + 1] = pos.y;
        tr.arr[i * 3 + 2] = pos.z;
      }
      tr.line.geometry.attributes.position.needsUpdate = true;
    }
  }

  update(state, t, dt, { visible = true, dark = 0 } = {}) {
    this.root.visible = visible;
    this.root.position.copy(state.position);
    this.root.quaternion.copy(state.quaternion);

    // Prop spin & disc opacity
    const rpmNorm = clamp(0.22 + state.throttle * 0.78 + (state.wep ? 0.25 : 0), 0.15, 1.35);
    this.propGroup.rotation.z += dt * rpmNorm * 44;
    this.propDisc.material.opacity = clamp(0.25 + rpmNorm * 0.55, 0.2, 0.85);

    // Control surfaces
    this.leftWing.flap.rotation.x = state.flaps * 0.55;
    this.rightWing.flap.rotation.x = state.flaps * 0.55;
    this.leftWing.aileron.rotation.x = -state.ctrl.roll * 0.42;
    this.rightWing.aileron.rotation.x = state.ctrl.roll * 0.42;
    this.elevator.rotation.x = state.ctrl.pitch * 0.42;
    this.rudder.rotation.y = -state.ctrl.yaw * 0.4;

    // Retractable gear
    const g = state.gearAnim;
    this.gearGroup.visible = g > 0.03;
    this.gearGroup.scale.set(1, clamp(g, 0.01, 1), 1);
    this.gearGroup.position.y = (1 - g) * 0.7;
    this.landingCone.material.opacity = g * lerp(0.08, 0.28, dark);

    // WEP glow
    this.wepCone.material.opacity = state.wep ? 0.48 + 0.15 * Math.sin(t * 40) : 0;
    this.wepCone.scale.set(1, 1, state.wep ? 0.9 + 0.25 * Math.sin(t * 32) : 0.1);

    // Strobes & beacons
    const pulse = (t * 1.4) % 1;
    const strobeOn = pulse < 0.07 || (pulse > 0.14 && pulse < 0.2);
    this.strobeTail.material.opacity = strobeOn ? 1 : 0.06;
    this.beaconBelly.material.opacity = Math.sin(t * 5.2) > 0.3 ? 0.95 : 0.08;
    const navOp = lerp(0.55, 1.0, dark);
    this.navRed.material.opacity = navOp;
    this.navGreen.material.opacity = navOp;

    // Wingtip contrails
    if (this.trails) {
      const showTrail = visible && state.airspeed > 58 && (state.wep || Math.abs(state.gLoad) > 1.55 || state.position.y > 420);
      this._tipA.set(-6.52, 0.66, -0.18).applyQuaternion(state.quaternion).add(state.position);
      this._tipB.set(6.52, 0.66, -0.18).applyQuaternion(state.quaternion).add(state.position);
      const tips = [this._tipA, this._tipB];
      this.trails.forEach((tr, idx) => {
        tr.line.visible = visible;
        tr.line.material.opacity = showTrail ? (state.wep ? 0.48 : 0.26) : 0.08;
        const a = tr.arr;
        for (let i = this.trailLen - 1; i > 0; i -= 1) {
          a[i * 3] = a[(i - 1) * 3];
          a[i * 3 + 1] = a[(i - 1) * 3 + 1];
          a[i * 3 + 2] = a[(i - 1) * 3 + 2];
        }
        a[0] = tips[idx].x;
        a[1] = tips[idx].y;
        a[2] = tips[idx].z;
        tr.line.geometry.attributes.position.needsUpdate = true;
      });
    }
  }
}

/** Three orbiting AI patrol aircraft around the archipelago, also shown on the 2D/3D radar. */
export class TrafficFleet {
  constructor(scene) {
    const specs = [
      { callsign: 'TERN-2', cx: -200, cz: -850, rx: 1450, rz: 1200, alt: 460, speed: 0.065, phase: 0.4, color: '#d43f3a' },
      { callsign: 'PETREL-4', cx: -2500, cz: -3800, rx: 1600, rz: 1300, alt: 960, speed: -0.052, phase: 2.1, color: '#2b8a57' },
      { callsign: 'GANNET-7', cx: 2450, cz: 3400, rx: 1200, rz: 1400, alt: 340, speed: 0.072, phase: 4.0, color: '#e69524' },
    ];
    this.units = specs.map((s) => ({
      ...s,
      mesh: new AlbatrossAircraft(scene, { isAI: true, accentColor: s.color }),
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      heading: 0,
      altitude: s.alt,
    }));
    this._dummyState = {
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      throttle: 0.72,
      wep: false,
      flaps: 0,
      gearAnim: 0,
      airspeed: 85,
      gLoad: 1,
      ctrl: { pitch: 0, roll: 0, yaw: 0 },
    };
    this._fwd = new THREE.Vector3();
    this._mat = new THREE.Matrix4();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  update(t, dt, dark) {
    for (const u of this.units) {
      const a = u.phase + t * u.speed;
      const x = u.cx + Math.cos(a) * u.rx;
      const z = u.cz + Math.sin(a) * u.rz;
      const dx = -Math.sin(a) * u.rx * u.speed;
      const dz = Math.cos(a) * u.rz * u.speed;
      const g = Math.max(0, heightAt(x, z));
      const y = Math.max(u.alt + Math.sin(a * 2) * 35, g + 140);
      u.position.set(x, y, z);
      u.altitude = y;
      u.heading = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;

      this._fwd.set(dx, 0, dz).normalize();
      // Local -Z points forward along _fwd
      const target = u.position.clone().add(this._fwd);
      this._mat.lookAt(u.position, target, this._up);
      u.quaternion.setFromRotationMatrix(this._mat);
      const bank = u.speed > 0 ? -0.34 : 0.34;
      u.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), bank));

      this._dummyState.position.copy(u.position);
      this._dummyState.quaternion.copy(u.quaternion);
      u.mesh.update(this._dummyState, t, dt, { visible: true, dark });
    }
  }
}
