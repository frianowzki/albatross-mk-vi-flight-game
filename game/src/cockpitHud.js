// Avionics HUD & Steam-Gauge Renderer:
// - Top-center heading tape + crisp primary flight HUD (IAS, ALT, HDG, flight-path reticle)
// - Cockpit View (or toggled via [H]): Classic 6-Pack Analog Steam-Gauge Strip
//   (Airspeed KT, Attitude Horizon ADI, Altimeter ALT FT, Heading Gyro, VSI FPM, Dual FUEL/H2O-Temp
//   + right-side THR %, FLAPS, GEAR, RPM telemetry)
// - External Views: Compact Avionics Status Card (STALL, BRAKE, LOW FUEL, GEAR ↓ annunciator pills
//   + circular ADI horizon + V/S, AGL, FLAPS, IAS·THR readouts)
// - Top-Right: Dynamic Weather + Live Ticking Clock (LOC + UTC) + OAT/QNH/WIND + Live Sector & GPS Card
import { clamp, MS_TO_KT, M_TO_FT, wrapDeg } from './config.js';

function drawDialBase(ctx, cx, cy, r, title) {
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#1e252e');
  g.addColorStop(1, '#0c1015');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5c6978';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.strokeStyle = '#10161e';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
  ctx.stroke();
  if (title) {
    ctx.fillStyle = '#8fa4b8';
    ctx.font = 'bold 9px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(title, cx, cy - r * 0.42);
  }
  ctx.restore();
}

function drawNeedle(ctx, cx, cy, angle, len, tail, color, width = 2.4) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, tail);
  ctx.lineTo(0, -len);
  ctx.stroke();
  ctx.fillStyle = '#cfd8e3';
  ctx.beginPath();
  ctx.arc(0, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawHorizon(ctx, cx, cy, r, pitchDeg, rollDeg) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
  ctx.clip();

  ctx.translate(cx, cy);
  ctx.rotate((rollDeg * Math.PI) / 180);
  const pShift = clamp(pitchDeg, -38, 38) * (r / 42);

  // Sky & Ground halves
  ctx.fillStyle = '#2570b8';
  ctx.fillRect(-r * 2, -r * 2 + pShift, r * 4, r * 2);
  ctx.fillStyle = '#734b2b';
  ctx.fillRect(-r * 2, pShift, r * 4, r * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-r * 1.5, pShift);
  ctx.lineTo(r * 1.5, pShift);
  ctx.stroke();

  // Pitch ladder ticks
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.1;
  for (const deg of [-20, -10, 10, 20]) {
    const y = pShift - deg * (r / 42);
    const half = Math.abs(deg) === 20 ? r * 0.28 : r * 0.18;
    ctx.beginPath();
    ctx.moveTo(-half, y);
    ctx.lineTo(half, y);
    ctx.stroke();
  }
  ctx.restore();

  // Fixed miniature aircraft wings symbol
  ctx.save();
  ctx.strokeStyle = '#ffc35a';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.45, cy);
  ctx.lineTo(cx - r * 0.15, cy);
  ctx.lineTo(cx - r * 0.15, cy + 5);
  ctx.moveTo(cx + r * 0.45, cy);
  ctx.lineTo(cx + r * 0.15, cy);
  ctx.lineTo(cx + r * 0.15, cy + 5);
  ctx.stroke();
  ctx.fillStyle = '#ffc35a';
  ctx.beginPath();
  ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export class CockpitHud {
  constructor() {
    this.sixPackWrap = document.getElementById('six-pack-strip');
    this.sixPackCanvas = document.getElementById('six-pack-canvas');
    this.sixPackCtx = this.sixPackCanvas.getContext('2d');

    this.compactWrap = document.getElementById('compact-avionics');
    this.compactAdiCanvas = document.getElementById('compact-adi');
    this.compactAdiCtx = this.compactAdiCanvas.getContext('2d');

    this.elHeadingTape = document.getElementById('heading-tape');
    this.elIas = document.getElementById('hud-ias');
    this.elAlt = document.getElementById('hud-alt');
    this.elHdg = document.getElementById('hud-hdg');
    this.elMissionTitle = document.getElementById('mission-title');
    this.elMissionMeta = document.getElementById('mission-meta');
    this.elBanner = document.getElementById('event-banner');

    // Compact avionics pills & readouts
    this.pillStall = document.getElementById('pill-stall');
    this.pillBrake = document.getElementById('pill-brake');
    this.pillFuel = document.getElementById('pill-fuel');
    this.pillGear = document.getElementById('pill-gear');
    this.elCompVs = document.getElementById('comp-vs');
    this.elCompAgl = document.getElementById('comp-agl');
    this.elCompFlaps = document.getElementById('comp-flaps');
    this.elCompIasThr = document.getElementById('comp-ias-thr');

    // Six-pack right telemetry
    this.elSpThr = document.getElementById('sp-thr');
    this.elSpFlaps = document.getElementById('sp-flaps');
    this.elSpGear = document.getElementById('sp-gear');
    this.elSpRpm = document.getElementById('sp-rpm');

    // Top-right weather / clock / GPS card
    this.elWxLabel = document.getElementById('wx-label');
    this.elClockLoc = document.getElementById('clock-loc');
    this.elClockUtc = document.getElementById('clock-utc');
    this.elWxMetar = document.getElementById('wx-metar');
    this.elGpsSector = document.getElementById('gps-sector');
    this.elGpsCoords = document.getElementById('gps-coords');

    this.forceSixPack = null; // null = auto (cockpit shows 6-pack, external shows compact)
  }

  toggleGaugeMode() {
    if (this.forceSixPack === null) this.forceSixPack = true;
    else this.forceSixPack = !this.forceSixPack;
  }

  update(physics, world, mission, camMode, t) {
    const iasKt = Math.round(physics.airspeed * MS_TO_KT);
    const altFt = Math.round(physics.position.y * M_TO_FT);
    const aglFt = Math.round(physics.agl * M_TO_FT);
    const vsFpm = Math.round(physics.vs * 196.85);
    const hdg = Math.round(wrapDeg(physics.heading));
    const thrPct = Math.round(physics.throttle * 100);
    const rpm = Math.round(680 + physics.throttle * 1520 + (physics.wep ? 240 : 0));

    // Primary HUD bar (always crisp for screenshots & gameplay)
    this.elIas.textContent = `${String(iasKt).padStart(3, '0')} KT`;
    this.elAlt.textContent = `${String(altFt).padStart(4, '0')} FT`;
    this.elHdg.textContent = `${String(hdg).padStart(3, '0')}°`;

    // Compass heading tape ticks
    const card = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    let tape = '';
    const base = Math.floor(hdg / 15) * 15;
    for (let d = base - 45; d <= base + 45; d += 15) {
      const w = wrapDeg(d);
      const lbl = card[w] ?? String(Math.round(w / 10)).padStart(2, '0');
      tape += `<span class="${Math.abs(d - hdg) < 8 ? 'hi' : ''}">${lbl}</span>`;
    }
    this.elHeadingTape.innerHTML = tape;

    // Mission header + active waypoint guidance
    const wp = mission.activeWaypoint(t);
    const dx = wp.position.x - physics.position.x;
    const dz = wp.position.z - physics.position.z;
    const distNm = (Math.hypot(dx, dz) / 1852).toFixed(1);
    const brg = Math.round(wrapDeg((Math.atan2(dx, -dz) * 180) / Math.PI));
    this.elMissionTitle.textContent = mission.current.title;
    this.elMissionMeta.textContent = `WPT ${wp.label} · BRG ${String(brg).padStart(3, '0')}° · ${distNm} NM · SCORE ${mission.score}`;

    // Event / warning banner
    if (physics.crashed) {
      this.elBanner.textContent = `AIRFRAME LOST — ${physics.crashReason} · PRESS [R] TO RESTART`;
      this.elBanner.className = 'event-banner show warn';
    } else if (physics.stall) {
      this.elBanner.textContent = 'STALL WARNING — LOWER NOSE & ADD THROTTLE';
      this.elBanner.className = 'event-banner show warn';
    } else if (physics.inThermal) {
      this.elBanner.textContent = 'THERMAL UPDRAFT · +LIFT';
      this.elBanner.className = 'event-banner show info';
    } else if (mission.bannerTimer > 0) {
      this.elBanner.textContent = mission.statusText;
      this.elBanner.className = 'event-banner show';
    } else {
      this.elBanner.className = 'event-banner';
    }

    // Weather + Live Ticking Clock + GPS card
    const preset = world.preset;
    this.elWxLabel.textContent = preset.label;
    const locH = ((world.clock.hour % 24) + 24) % 24;
    const utcH = (locH - 8 + 24) % 24; // UTC+8 Seraphine Archipelago local time
    const fmt = (hVal) => {
      const hh = Math.floor(hVal);
      const mm = Math.floor((hVal - hh) * 60);
      const ss = Math.floor(((hVal - hh) * 60 - mm) * 60);
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    };
    this.elClockLoc.textContent = `LOC ${fmt(locH)}`;
    this.elClockUtc.textContent = `UTC ${fmt(utcH)}`;
    this.elWxMetar.textContent = `OAT ${preset.oat}°C · QNH ${preset.qnh} · WIND ${String(preset.wind[0]).padStart(3, '0')}°/${preset.wind[1]}KT`;

    const loc = world.locationInfo(physics.position.x, physics.position.z);
    this.elGpsSector.textContent = loc.sector;
    this.elGpsCoords.textContent = `${loc.latText}  ${loc.lonText}`;

    // Toggle 6-Pack Steam-Gauge Strip vs Compact Avionics Card
    const showSixPack = this.forceSixPack !== null ? this.forceSixPack : camMode === 'cockpit';
    this.sixPackWrap.style.display = showSixPack ? 'flex' : 'none';
    this.compactWrap.style.display = showSixPack ? 'none' : 'flex';

    if (showSixPack) {
      this.drawSixPack(iasKt, altFt, hdg, vsFpm, physics);
      this.elSpThr.textContent = physics.wep ? 'WEP' : `${thrPct}%`;
      this.elSpFlaps.textContent = `${Math.round(physics.flaps * 30)}°`;
      this.elSpGear.textContent = physics.gearAnim > 0.9 ? 'DN · 3G' : physics.gearAnim < 0.1 ? 'UP' : 'TRANS';
      this.elSpRpm.textContent = `${rpm}`;
    } else {
      this.drawCompactAvionics(iasKt, aglFt, vsFpm, thrPct, physics);
    }
  }

  drawCompactAvionics(iasKt, aglFt, vsFpm, thrPct, p) {
    this.pillStall.classList.toggle('alert', p.stall);
    this.pillBrake.classList.toggle('amber', p.brakes);
    this.pillFuel.classList.toggle('alert', p.fuel < 0.2);
    this.pillGear.classList.toggle('green', p.gearAnim > 0.9);
    this.pillGear.textContent = p.gearAnim > 0.9 ? 'GEAR ↓' : 'GEAR ↑';

    this.elCompVs.textContent = `${vsFpm >= 0 ? '+' : ''}${vsFpm}`;
    this.elCompAgl.textContent = `${aglFt} FT`;
    this.elCompFlaps.textContent = `${Math.round(p.flaps * 30)}°`;
    this.elCompIasThr.textContent = `${iasKt}KT · ${p.wep ? 'WEP' : `${thrPct}%`}`;

    const ctx = this.compactAdiCtx;
    const s = this.compactAdiCanvas.width;
    ctx.clearRect(0, 0, s, s);
    drawDialBase(ctx, s / 2, s / 2, s / 2 - 2, '');
    drawHorizon(ctx, s / 2, s / 2, s / 2 - 4, p.pitchDeg, p.rollDeg);
  }

  drawSixPack(iasKt, altFt, hdg, vsFpm, p) {
    const ctx = this.sixPackCtx;
    const w = this.sixPackCanvas.width;
    const h = this.sixPackCanvas.height;
    ctx.clearRect(0, 0, w, h);

    const r = 46;
    const cy = h / 2;
    const xs = [54, 158, 262, 366, 470, 574];

    // 1. Airspeed KT (with green/yellow operating arcs & drum box)
    drawDialBase(ctx, xs[0], cy, r, 'AIRSPEED');
    const arcAng = (kt) => ((clamp(kt, 0, 260) / 260) * 300 - 150) * (Math.PI / 180) - Math.PI / 2;
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#38e882';
    ctx.beginPath();
    ctx.arc(xs[0], cy, r - 8, arcAng(65), arcAng(195));
    ctx.stroke();
    ctx.strokeStyle = '#ffc35a';
    ctx.beginPath();
    ctx.arc(xs[0], cy, r - 8, arcAng(195), arcAng(235));
    ctx.stroke();
    ctx.strokeStyle = '#ff4d42';
    ctx.beginPath();
    ctx.arc(xs[0], cy, r - 8, arcAng(235), arcAng(255));
    ctx.stroke();
    drawNeedle(ctx, xs[0], cy, ((clamp(iasKt, 0, 260) / 260) * 300 - 150) * (Math.PI / 180), r - 11, 9, '#ffffff');
    ctx.fillStyle = '#070b0f';
    ctx.fillRect(xs[0] - 19, cy + 12, 38, 15);
    ctx.strokeStyle = '#5c6978';
    ctx.lineWidth = 1;
    ctx.strokeRect(xs[0] - 19, cy + 12, 38, 15);
    ctx.fillStyle = '#7dffb0';
    ctx.font = 'bold 11px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${iasKt}`, xs[0], cy + 23);

    // 2. Attitude Horizon ADI
    drawDialBase(ctx, xs[1], cy, r, '');
    drawHorizon(ctx, xs[1], cy, r - 2, p.pitchDeg, p.rollDeg);

    // 3. Altimeter ALT FT (dual hands)
    drawDialBase(ctx, xs[2], cy, r, 'ALT FT');
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      ctx.fillStyle = '#cbd6e2';
      ctx.font = '9px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${i}`, xs[2] + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12) + 3);
    }
    drawNeedle(ctx, xs[2], cy, ((altFt % 10000) / 10000) * Math.PI * 2, r - 21, 7, '#a8b8c8', 3.4);
    drawNeedle(ctx, xs[2], cy, ((altFt % 1000) / 1000) * Math.PI * 2, r - 10, 9, '#ffffff', 2.1);

    // 4. Heading Gyro
    drawDialBase(ctx, xs[3], cy, r, 'HDG GYRO');
    ctx.save();
    ctx.translate(xs[3], cy);
    ctx.rotate((-hdg * Math.PI) / 180);
    const dirs = [
      [0, 'N', '#ff6b57'],
      [90, 'E', '#e6eff8'],
      [180, 'S', '#e6eff8'],
      [270, 'W', '#e6eff8'],
    ];
    for (const [deg, lbl, col] of dirs) {
      const a = (deg * Math.PI) / 180 - Math.PI / 2;
      ctx.fillStyle = col;
      ctx.font = 'bold 11px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, Math.cos(a) * (r - 12), Math.sin(a) * (r - 12) + 4);
    }
    ctx.restore();
    // Lubber triangle & aircraft silhouette
    ctx.fillStyle = '#ffc35a';
    ctx.beginPath();
    ctx.moveTo(xs[3], cy - r + 5);
    ctx.lineTo(xs[3] - 4, cy - r + 12);
    ctx.lineTo(xs[3] + 4, cy - r + 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${String(hdg).padStart(3, '0')}°`, xs[3], cy + 25);

    // 5. VSI FPM
    drawDialBase(ctx, xs[4], cy, r, 'VSI FPM');
    const vsNorm = clamp(vsFpm / 2000, -1, 1);
    drawNeedle(ctx, xs[4], cy, -Math.PI / 2 + vsNorm * 2.2, r - 11, 8, '#7dffb0', 2.2);
    ctx.fillStyle = '#d8e6f2';
    ctx.font = 'bold 10px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${vsFpm >= 0 ? '+' : ''}${Math.round(vsFpm / 100) * 100}`, xs[4], cy + 26);

    // 6. Dual FUEL / H2O-Temp
    drawDialBase(ctx, xs[5], cy, r, 'FUEL · H2O');
    // Left arc = Fuel, Right arc = Temp
    ctx.lineWidth = 5;
    ctx.strokeStyle = p.fuel < 0.2 ? '#ff5a4e' : '#38e882';
    ctx.beginPath();
    ctx.arc(xs[5], cy, r - 12, Math.PI * 0.72, Math.PI * (0.72 + 0.56 * p.fuel));
    ctx.stroke();
    const tempNorm = clamp(0.45 + p.throttle * 0.4 + (p.wep ? 0.15 : 0), 0, 1);
    ctx.strokeStyle = tempNorm > 0.88 ? '#ff5a4e' : '#ffc35a';
    ctx.beginPath();
    ctx.arc(xs[5], cy, r - 12, Math.PI * 0.28 - 0.56 * Math.PI * tempNorm, Math.PI * 0.28);
    ctx.stroke();
    ctx.fillStyle = '#e6f2ff';
    ctx.font = 'bold 10px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`F ${Math.round(p.fuel * 100)}%`, xs[5], cy - 2);
    ctx.fillStyle = '#ffc35a';
    ctx.fillText(`${Math.round(68 + tempNorm * 36)}°C`, xs[5], cy + 16);
  }
}
