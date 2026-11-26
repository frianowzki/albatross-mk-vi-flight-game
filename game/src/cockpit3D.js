// Realistic sculpted 3D Cockpit Cabin attached to the cockpit camera:
// curved ExtrudeGeometry stitched-leather glare-shield brow, 5-lamp Master Annunciator strip,
// riveted tubular A-pillars with TubeGeometry chrome grab handles, suspended 3D wet magnetic
// compass, brushed-aluminum faceplate with 3D toggle switches, COM1/NAV1/ILS/XPDR radio stack
// with 3D rotary knobs, recessed EICAS + synchronized Radar MFD, curved TubeGeometry W-horn
// leather control yoke with red PTT switch, and 3-lever Black/Blue/Red Throttle-Prop-Mixture quadrant.
import * as THREE from 'three';
import { clamp, lerp, MS_TO_KT, M_TO_FT } from './config.js';
import { leatherTexture, brushedTexture } from './textures.js';

function makeRadioCanvas() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#090f12';
  ctx.fillRect(0, 0, 256, 192);
  ctx.strokeStyle = '#1f363c';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, 248, 184);
  const rows = [
    ['COM1', '121.850', '118.400', '#ffae38'],
    ['NAV1', '110.30', '114.90', '#63f59a'],
    ['ILS ', '109.50', '360°', '#6fe3ff'],
    ['XPDR', '4271', 'ALT', '#ffae38'],
  ];
  ctx.font = 'bold 18px monospace';
  rows.forEach(([tag, act, stby, col], i) => {
    const y = 38 + i * 42;
    ctx.fillStyle = '#111d22';
    ctx.fillRect(10, y - 22, 236, 32);
    ctx.fillStyle = '#7e939e';
    ctx.fillText(tag, 16, y);
    ctx.fillStyle = col;
    ctx.fillText(act, 82, y);
    ctx.fillStyle = '#4e6c75';
    ctx.fillText(stby, 174, y);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCompassCard() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#10151b';
  ctx.fillRect(0, 0, 512, 64);
  ctx.strokeStyle = '#d7e2ec';
  ctx.fillStyle = '#eef6ff';
  ctx.font = 'bold 22px monospace';
  ctx.textAlign = 'center';
  const labels = { 0: 'N', 3: '3', 6: '6', 9: 'E', 12: '12', 15: '15', 18: 'S', 21: '21', 24: '24', 27: 'W', 30: '30', 33: '33' };
  for (let i = 0; i < 36; i += 1) {
    const x = (i / 36) * 512;
    ctx.beginPath();
    ctx.moveTo(x, 44);
    ctx.lineTo(x, i % 3 === 0 ? 58 : 52);
    ctx.stroke();
    if (labels[i] !== undefined) ctx.fillText(labels[i], x, 34);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Cockpit3D {
  constructor(camera) {
    this.camera = camera;
    this.root = new THREE.Group();
    this.root.visible = false;
    // Parented to the scene and re-posed from the camera every frame (see update).
    camera.parent?.add(this.root);

    // Local cockpit instrument lights so dials & leather pop even at night
    this.cabinLight = new THREE.PointLight(0xffdfb0, 0.85, 3.2);
    this.cabinLight.position.set(0, 0.35, -0.15);
    this.root.add(this.cabinLight);
    this.backLight = new THREE.PointLight(0x6fb8ff, 0.45, 2.5);
    this.backLight.position.set(0, -0.05, -0.35);
    this.root.add(this.backLight);

    const leatherMat = new THREE.MeshStandardMaterial({
      map: leatherTexture(),
      roughness: 0.78,
      metalness: 0.08,
    });
    const brushedMat = new THREE.MeshStandardMaterial({
      map: brushedTexture(),
      color: '#464d56',
      roughness: 0.42,
      metalness: 0.68,
    });
    const darkTrim = new THREE.MeshStandardMaterial({ color: '#1b1f25', roughness: 0.55, metalness: 0.35 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#dce4ec', roughness: 0.18, metalness: 0.92 });
    const redMat = new THREE.MeshStandardMaterial({ color: '#d83028', roughness: 0.35, metalness: 0.2 });
    const blueMat = new THREE.MeshStandardMaterial({ color: '#2472d8', roughness: 0.35, metalness: 0.2 });

    // 1. Curved stitched-leather glare-shield brow (ExtrudeGeometry)
    const browShape = new THREE.Shape();
    browShape.moveTo(-0.78, -0.05);
    browShape.quadraticCurveTo(0, 0.04, 0.78, -0.05);
    browShape.lineTo(0.78, -0.10);
    browShape.quadraticCurveTo(0, -0.02, -0.78, -0.10);
    browShape.closePath();
    const browGeo = new THREE.ExtrudeGeometry(browShape, {
      depth: 0.30,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 2,
    });
    const brow = new THREE.Mesh(browGeo, leatherMat);
    brow.position.set(0, -0.075, -0.88);
    this.root.add(brow);

    // 2. Brushed-aluminum main instrument faceplate
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.44, 0.05), brushedMat);
    panel.position.set(0, -0.30, -0.74);
    panel.rotation.x = -0.08;
    this.root.add(panel);

    // 3. Glowing 5-lamp Master Annunciator strip under the brow
    this.annunciators = {};
    const lampDefs = [
      ['master', 'MASTER OK', '#35e87a', -0.26],
      ['ap', 'AP', '#55cfff', -0.13],
      ['brakes', 'BRAKES', '#ffad38', 0.0],
      ['flaps', 'FLAPS', '#55cfff', 0.13],
      ['gear', 'GEAR 3 GRN', '#35e87a', 0.26],
    ];
    const annHousing = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.046, 0.04), darkTrim);
    annHousing.position.set(0, -0.125, -0.66);
    this.root.add(annHousing);
    for (const [id, text, color, x] of lampDefs) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 36;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#090d11';
      ctx.fillRect(0, 0, 128, 36);
      ctx.fillStyle = color;
      ctx.font = 'bold 17px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 64, 19);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(color),
        emissiveIntensity: 0.95,
        roughness: 0.3,
      });
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.118, 0.032), mat);
      lamp.position.set(x, -0.125, -0.638);
      this.root.add(lamp);
      this.annunciators[id] = mat;
    }

    // 4. Riveted tubular A-pillars with TubeGeometry chrome grab handles framing the edges
    for (const s of [-1, 1]) {
      const pillarCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.74, -0.12, -0.62),
        new THREE.Vector3(s * 0.68, 0.18, -0.66),
        new THREE.Vector3(s * 0.50, 0.56, -0.58),
      ]);
      const pillar = new THREE.Mesh(new THREE.TubeGeometry(pillarCurve, 18, 0.034, 10, false), darkTrim);
      this.root.add(pillar);

      // Chrome grab handle along the A-pillar
      const handleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.68, 0.04, -0.62),
        new THREE.Vector3(s * 0.62, 0.10, -0.58),
        new THREE.Vector3(s * 0.57, 0.28, -0.56),
        new THREE.Vector3(s * 0.62, 0.32, -0.62),
      ]);
      const handle = new THREE.Mesh(new THREE.TubeGeometry(handleCurve, 16, 0.011, 8, false), chrome);
      this.root.add(handle);

      // Rivet heads along the pillar
      for (let r = 0; r < 5; r += 1) {
        const pt = pillarCurve.getPoint(0.15 + r * 0.16);
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), chrome);
        rivet.position.copy(pt).add(new THREE.Vector3(-s * 0.028, 0, 0.012));
        this.root.add(rivet);
      }
    }
    // Overhead canopy bow (high above windshield)
    const topBow = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.50, 0.56, -0.58),
          new THREE.Vector3(0, 0.64, -0.60),
          new THREE.Vector3(0.50, 0.56, -0.58),
        ]),
        16,
        0.026,
        8,
        false,
      ),
      darkTrim,
    );
    this.root.add(topBow);

    // 5. Glare-shield mounted 3D cylindrical wet magnetic compass
    const compassGroup = new THREE.Group();
    compassGroup.position.set(0, -0.005, -0.70);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.06, 8), darkTrim);
    stalk.position.y = -0.045;
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.052, 0.075, 18), darkTrim);
    this.compassCard = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.048, 0.048, 24, 1, true),
      new THREE.MeshBasicMaterial({ map: makeCompassCard() }),
    );
    const lubber = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.005), redMat);
    lubber.position.z = 0.054;
    compassGroup.add(stalk, housing, this.compassCard, lubber);
    this.root.add(compassGroup);

    // 6. 3D Metal toggle switches on left sub-panel
    this.switches = [];
    for (let i = 0; i < 6; i += 1) {
      const sx = -0.64 + i * 0.040;
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.012, 6), chrome);
      nut.rotation.x = Math.PI / 2;
      nut.position.set(sx, -0.15, -0.71);
      const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.003, 0.036, 8), chrome);
      bat.position.set(sx, -0.145, -0.692);
      bat.rotation.x = i < 4 ? 0.55 : -0.45;
      this.root.add(nut, bat);
      this.switches.push(bat);
    }

    // 7. COM1/NAV1/ILS/XPDR Radio stack with 3D rotary knobs (right side)
    const radioBezel = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.21, 0.03), darkTrim);
    radioBezel.position.set(0.49, -0.22, -0.71);
    const radioFace = new THREE.Mesh(
      new THREE.PlaneGeometry(0.25, 0.185),
      new THREE.MeshBasicMaterial({ map: makeRadioCanvas() }),
    );
    radioFace.position.set(0.49, -0.22, -0.694);
    this.root.add(radioBezel, radioFace);
    for (let k = 0; k < 4; k += 1) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.025, 12), darkTrim);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(0.65, -0.15 - k * 0.044, -0.695);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.008, 10), chrome);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(0.65, -0.15 - k * 0.044, -0.68);
      this.root.add(knob, cap);
    }

    // 8. Recessed EICAS (left-centre) + Synchronized Radar MFD (centre-right)
    this.eicasCanvas = document.createElement('canvas');
    this.eicasCanvas.width = 256;
    this.eicasCanvas.height = 192;
    this.eicasCtx = this.eicasCanvas.getContext('2d');
    this.eicasTex = new THREE.CanvasTexture(this.eicasCanvas);
    this.eicasTex.colorSpace = THREE.SRGBColorSpace;
    const eicasBezel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.028), darkTrim);
    eicasBezel.position.set(-0.22, -0.21, -0.71);
    const eicasScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.215, 0.155), new THREE.MeshBasicMaterial({ map: this.eicasTex }));
    eicasScreen.position.set(-0.22, -0.21, -0.695);
    this.root.add(eicasBezel, eicasScreen);

    this.mfdCanvas = document.createElement('canvas');
    this.mfdCanvas.width = 220;
    this.mfdCanvas.height = 220;
    this.mfdCtx = this.mfdCanvas.getContext('2d');
    this.mfdTex = new THREE.CanvasTexture(this.mfdCanvas);
    this.mfdTex.colorSpace = THREE.SRGBColorSpace;
    const mfdBezel = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.20, 0.028), darkTrim);
    mfdBezel.position.set(0.20, -0.21, -0.71);
    const mfdScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.175), new THREE.MeshBasicMaterial({ map: this.mfdTex }));
    mfdScreen.position.set(0.20, -0.21, -0.695);
    this.root.add(mfdBezel, mfdScreen);

    // 9. Sculpted curved TubeGeometry W-horn leather control yoke with red PTT switch
    this.yokePivot = new THREE.Group();
    this.yokePivot.position.set(0, -0.34, -0.56);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 12), darkTrim);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.14;
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.075, 0.05), darkTrim);
    const hornCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.22, 0.13, 0.02),
      new THREE.Vector3(-0.24, 0.02, 0.01),
      new THREE.Vector3(-0.15, -0.05, 0.0),
      new THREE.Vector3(0, -0.01, 0.0),
      new THREE.Vector3(0.15, -0.05, 0.0),
      new THREE.Vector3(0.24, 0.02, 0.01),
      new THREE.Vector3(0.22, 0.13, 0.02),
    ]);
    const horns = new THREE.Mesh(new THREE.TubeGeometry(hornCurve, 36, 0.022, 10, false), leatherMat);
    const ptt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.018, 10), redMat);
    ptt.rotation.x = Math.PI / 2;
    ptt.position.set(-0.215, 0.10, 0.042);
    this.yokePivot.add(shaft, hub, horns, ptt);
    this.root.add(this.yokePivot);

    // 10. 3-lever Black/Blue/Red Throttle-Prop-Mixture quadrant (bottom-right pedestal)
    const quadBase = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.18), darkTrim);
    quadBase.position.set(0.35, -0.40, -0.50);
    this.root.add(quadBase);

    const makeLever = (xOff, knobMat, radius = 0.018) => {
      const piv = new THREE.Group();
      piv.position.set(0.35 + xOff, -0.37, -0.50);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.006, 0.14, 8), chrome);
      arm.position.y = 0.07;
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.032, 12), knobMat);
      knob.rotation.z = Math.PI / 2;
      knob.position.y = 0.145;
      piv.add(arm, knob);
      this.root.add(piv);
      return piv;
    };
    this.leverThrottle = makeLever(-0.042, darkTrim, 0.02);
    this.leverProp = makeLever(0.0, blueMat, 0.017);
    this.leverMix = makeLever(0.042, redMat, 0.017);

    this._eicasTimer = 0;
  }

  update(state, dt, { visible, radarCanvas, dark }) {
    this.root.visible = visible;
    if (!visible) return;
    this.root.position.copy(this.camera.position);
    this.root.quaternion.copy(this.camera.quaternion);
    this.root.updateMatrixWorld(true);

    this.cabinLight.intensity = lerp(0.55, 1.35, dark);
    this.backLight.intensity = lerp(0.3, 0.85, dark);

    // Yoke animates with stick roll/pitch
    this.yokePivot.rotation.z = -state.ctrl.roll * 0.72;
    this.yokePivot.position.z = -0.56 + state.ctrl.pitch * 0.055;

    // 3-lever quadrant
    this.leverThrottle.rotation.x = lerp(0.45, -0.65, clamp(state.throttle + (state.wep ? 0.15 : 0), 0, 1.15));
    this.leverProp.rotation.x = lerp(0.25, -0.45, clamp(0.4 + state.throttle * 0.6, 0, 1));
    this.leverMix.rotation.x = -0.42;

    // Suspended magnetic compass rotates with heading
    this.compassCard.rotation.y = -(state.heading * Math.PI) / 180;

    // Master annunciator lamps
    this.annunciators.master.emissiveIntensity = state.stall || state.fuel < 0.15 ? 0.25 : 1.1;
    this.annunciators.ap.emissiveIntensity = state.autopilot ? 1.2 : 0.12;
    this.annunciators.brakes.emissiveIntensity = state.brakes ? 1.2 : 0.12;
    this.annunciators.flaps.emissiveIntensity = state.flaps > 0.05 ? 1.1 : 0.12;
    this.annunciators.gear.emissiveIntensity = state.gearAnim > 0.9 ? 1.2 : 0.15;

    // Sync Radar MFD texture from the main RadarMap canvas
    if (radarCanvas) {
      this.mfdCtx.clearRect(0, 0, 220, 220);
      this.mfdCtx.drawImage(radarCanvas, 0, 0, 220, 220);
      this.mfdTex.needsUpdate = true;
    }

    // Update recessed EICAS at ~12 Hz
    this._eicasTimer += dt;
    if (this._eicasTimer > 0.08) {
      this._eicasTimer = 0;
      this.drawEicas(state);
    }
  }

  drawEicas(s) {
    const ctx = this.eicasCtx;
    ctx.fillStyle = '#070d12';
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = '#1e3a46';
    ctx.lineWidth = 2;
    ctx.strokeRect(3, 3, 250, 186);

    ctx.fillStyle = '#6fe3ff';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('EICAS · PT6-MK6', 12, 22);

    const bar = (label, val, max, y, col, txt) => {
      ctx.fillStyle = '#8fa4b4';
      ctx.font = '13px monospace';
      ctx.fillText(label, 12, y);
      ctx.fillStyle = '#15222b';
      ctx.fillRect(68, y - 11, 122, 13);
      ctx.fillStyle = col;
      ctx.fillRect(68, y - 11, 122 * clamp(val / max, 0, 1), 13);
      ctx.fillStyle = '#e8f4ff';
      ctx.fillText(txt, 196, y);
    };

    const trq = Math.round((s.throttle * 96 + (s.wep ? 14 : 0)));
    const itt = Math.round(520 + s.throttle * 240 + (s.wep ? 85 : 0));
    const fuelPct = Math.round(s.fuel * 100);
    const ias = Math.round(s.airspeed * MS_TO_KT);
    const alt = Math.round(s.position.y * M_TO_FT);

    bar('TRQ', trq, 110, 48, s.wep ? '#ff7c3a' : '#52f09c', `${trq}%`);
    bar('ITT', itt, 880, 74, itt > 790 ? '#ff5a4e' : '#ffbe4d', `${itt}C`);
    bar('FUEL', fuelPct, 100, 100, fuelPct < 20 ? '#ff5a4e' : '#52f09c', `${fuelPct}%`);
    bar('HULL', s.integrity * 100, 100, 126, s.integrity < 0.4 ? '#ff5a4e' : '#6fe3ff', `${Math.round(s.integrity * 100)}%`);

    ctx.fillStyle = '#9fd7ff';
    ctx.font = 'bold 14px monospace';
    ctx.fillText(`IAS ${ias} KT`, 12, 160);
    ctx.fillText(`ALT ${alt} FT`, 132, 160);
    ctx.fillStyle = s.stall ? '#ff5a4e' : '#52f09c';
    ctx.fillText(s.stall ? 'WARN: STALL' : s.wep ? 'WEP BOOST' : 'SYS NORMAL', 12, 180);
    this.eicasTex.needsUpdate = true;
  }
}
