// Fast cached elevation-grid Navigation Radar & Topographic Map widget.
// Supports [N] MAP ON / MAP OFF (topographic terrain/coastline/runway/carrier vs pure phosphor
// tactical radar scope) and [TAB] 2D / 3D (2D heading-up vs 3D tilted isometric elevated terrain
// wireframe with 3D vertical altitude drop-stalks for waypoints and AI traffic).
import { RUNWAY, WORLD, clamp } from './config.js';
import { heightAt, carrierPose } from './heightField.js';

const GRID = 144;

export class RadarMap {
  constructor(canvas, { mapOn = true, mode3d = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mapOn = mapOn;
    this.mode3d = mode3d;
    this.range = 4200; // metres radius
    this.sweep = 0;

    // Pre-sample archipelago terrain into a fast Float32Array elevation cache
    this.grid = new Float32Array(GRID * GRID);
    const half = WORLD.radarExtent;
    for (let gy = 0; gy < GRID; gy += 1) {
      const z = -half + (gy / (GRID - 1)) * half * 2;
      for (let gx = 0; gx < GRID; gx += 1) {
        const x = -half + (gx / (GRID - 1)) * half * 2;
        this.grid[gy * GRID + gx] = heightAt(x, z);
      }
    }

    // Offscreen 2D topographic tile for ultra-fast rotated blitting
    this.topoCanvas = document.createElement('canvas');
    this.topoCanvas.width = GRID;
    this.topoCanvas.height = GRID;
    this.buildTopoBitmap();
  }

  buildTopoBitmap() {
    const tctx = this.topoCanvas.getContext('2d');
    const img = tctx.createImageData(GRID, GRID);
    const d = img.data;
    for (let i = 0; i < GRID * GRID; i += 1) {
      const h = this.grid[i];
      let r;
      let g;
      let b;
      if (h <= 0.4) {
        const shallow = clamp(1 + h / 45, 0, 1);
        r = Math.round(9 + shallow * 16);
        g = Math.round(30 + shallow * 52);
        b = Math.round(48 + shallow * 54);
      } else if (h < 12) {
        r = 58;
        g = 112;
        b = 88;
      } else if (h < 140) {
        r = 42;
        g = 118;
        b = 76;
      } else if (h < 420) {
        r = 78;
        g = 132;
        b = 72;
      } else if (h < 700) {
        r = 128;
        g = 122;
        b = 98;
      } else {
        r = 212;
        g = 224;
        b = 232;
      }
      // Subtle contour step highlight
      if (h > 4 && Math.abs((h % 80) - 40) > 35) {
        r = Math.min(255, r + 18);
        g = Math.min(255, g + 22);
        b = Math.min(255, b + 16);
      }
      d[i * 4] = r;
      d[i * 4 + 1] = g;
      d[i * 4 + 2] = b;
      d[i * 4 + 3] = 255;
    }
    tctx.putImageData(img, 0, 0);
  }

  sampleCached(x, z) {
    const half = WORLD.radarExtent;
    const fx = ((x + half) / (half * 2)) * (GRID - 1);
    const fz = ((z + half) / (half * 2)) * (GRID - 1);
    if (fx < 0 || fx >= GRID - 1 || fz < 0 || fz >= GRID - 1) return -40;
    const ix = fx | 0;
    const iz = fz | 0;
    return this.grid[iz * GRID + ix];
  }

  toggleMap() {
    this.mapOn = !this.mapOn;
    return this.mapOn;
  }

  toggleMode() {
    this.mode3d = !this.mode3d;
    return this.mode3d;
  }

  render(physics, mission, traffic, t, dt) {
    this.sweep = (this.sweep + dt * 1.9) % (Math.PI * 2);
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const R = Math.min(cx, cy) - 6;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // Phosphor scope background
    const bg = ctx.createRadialGradient(cx, cy, 8, cx, cy, R);
    bg.addColorStop(0, '#0a1f1c');
    bg.addColorStop(1, '#040c0f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const hdgRad = (physics.heading * Math.PI) / 180;
    const cosH = Math.cos(hdgRad);
    const sinH = Math.sin(hdgRad);

    // Convert world offset (dx, dz) into heading-up radar coords (rx right, ry up-forward)
    const toLocal = (wx, wz) => {
      const dx = wx - physics.position.x;
      const dz = wz - physics.position.z;
      const rx = dx * cosH + dz * sinH;
      const ry = dx * sinH - dz * cosH;
      return [rx, ry];
    };

    if (this.mode3d) {
      this.draw3D(ctx, cx, cy, R, physics, mission, traffic, t, toLocal);
    } else {
      this.draw2D(ctx, cx, cy, R, physics, mission, traffic, t, hdgRad, toLocal);
    }

    // Phosphor radar sweep beam
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(this.sweep);
    const sweepGrad = ctx.createLinearGradient(0, 0, R, 0);
    sweepGrad.addColorStop(0, 'rgba(90, 255, 175, 0.24)');
    sweepGrad.addColorStop(1, 'rgba(90, 255, 175, 0.02)');
    ctx.fillStyle = sweepGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, R, -0.32, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 255, 195, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(R, 0);
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Outer compass bezel ring
    ctx.strokeStyle = 'rgba(111, 227, 255, 0.52)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    // Cardinal N marker rotating around bezel
    const nAng = -hdgRad - Math.PI / 2;
    const nx = cx + Math.cos(nAng) * (R - 11);
    const ny = cy + Math.sin(nAng) * (R - 11);
    ctx.fillStyle = '#ff6b57';
    ctx.font = 'bold 11px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);
  }

  draw2D(ctx, cx, cy, R, physics, mission, traffic, t, hdgRad, toLocal) {
    const scale = R / this.range;

    // 1. Topographic terrain bitmap when MAP ON
    if (this.mapOn) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-hdgRad);
      const pxPerM = scale;
      const worldPx = WORLD.radarExtent * 2 * pxPerM;
      ctx.globalAlpha = 0.85;
      ctx.drawImage(
        this.topoCanvas,
        (-WORLD.radarExtent - physics.position.x) * pxPerM,
        (-WORLD.radarExtent - physics.position.z) * pxPerM,
        worldPx,
        worldPx,
      );
      ctx.restore();
    }

    // 2. Range rings & crosshairs
    ctx.strokeStyle = 'rgba(110, 255, 190, 0.22)';
    ctx.lineWidth = 1;
    for (const frac of [0.33, 0.66, 1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - R, cy);
    ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy - R);
    ctx.lineTo(cx, cy + R);
    ctx.stroke();

    // 3. Runway 36 & CVN-09 icons
    const plot = (wx, wz) => {
      const [rx, ry] = toLocal(wx, wz);
      return [cx + rx * scale, cy - ry * scale];
    };
    const [rwx0, rwy0] = plot(RUNWAY.x, RUNWAY.threshold);
    const [rwx1, rwy1] = plot(RUNWAY.x, RUNWAY.far);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(rwx0, rwy0);
    ctx.lineTo(rwx1, rwy1);
    ctx.stroke();

    const cp = carrierPose(t);
    const [cpx, cpy] = plot(cp.x, cp.z);
    ctx.fillStyle = '#ffc35a';
    ctx.fillRect(cpx - 3, cpy - 6, 6, 12);
    ctx.font = 'bold 9px "Share Tech Mono", monospace';
    ctx.fillText('CVN09', cpx + 6, cpy + 3);

    // 4. Waypoints
    mission.rings.forEach((r, idx) => {
      if (r.cleared) return;
      const [wx, wy] = plot(r.holder.position.x, r.holder.position.z);
      const active = idx === mission.activeIndex;
      ctx.strokeStyle = active ? '#7dffb0' : '#6fe3ff';
      ctx.lineWidth = active ? 2 : 1.2;
      ctx.beginPath();
      ctx.arc(wx, wy, active ? 6 : 4, 0, Math.PI * 2);
      ctx.stroke();
      if (active) {
        ctx.fillStyle = '#7dffb0';
        ctx.fillText(r.wp.label, wx + 8, wy + 3);
      }
    });

    // 5. AI traffic contacts
    for (const u of traffic.units) {
      const [tx, ty] = plot(u.position.x, u.position.z);
      ctx.fillStyle = '#ff9852';
      ctx.beginPath();
      ctx.moveTo(tx, ty - 4);
      ctx.lineTo(tx + 4, ty + 3);
      ctx.lineTo(tx - 4, ty + 3);
      ctx.closePath();
      ctx.fill();
    }

    // 6. Own aircraft chevron at centre
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx + 6, cy + 5);
    ctx.lineTo(cx, cy + 2);
    ctx.lineTo(cx - 6, cy + 5);
    ctx.closePath();
    ctx.fill();
  }

  draw3D(ctx, cx, cy, R, physics, mission, traffic, t, toLocal) {
    // 3D tilted isometric wireframe of cached elevation grid + vertical altitude drop-stalks
    const tiltY = 0.52;
    const hScale = 0.048;
    const scale = (R * 0.92) / this.range;
    const baseCy = cy + 20;

    const project = (rx, ry, alt) => {
      const px = cx + rx * scale;
      const py = baseCy - ry * scale * tiltY - alt * hScale;
      return [px, py];
    };

    const hdgRad = (physics.heading * Math.PI) / 180;
    const cosH = Math.cos(hdgRad);
    const sinH = Math.sin(hdgRad);

    // Wireframe elevation mesh (only full terrain contours when MAP ON; flat tactical grid when MAP OFF)
    const steps = 18;
    const span = this.range * 1.65;
    const step = span / steps;

    for (let row = -steps / 2; row <= steps / 2; row += 1) {
      ctx.beginPath();
      let started = false;
      for (let col = -steps / 2; col <= steps / 2; col += 1) {
        const rx = col * step;
        const ry = row * step;
        const wx = physics.position.x + rx * cosH + ry * sinH;
        const wz = physics.position.z + rx * sinH - ry * cosH;
        const elev = this.mapOn ? Math.max(0, this.sampleCached(wx, wz)) : 0;
        const [px, py] = project(rx, ry, elev);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.strokeStyle = this.mapOn ? 'rgba(92, 232, 188, 0.38)' : 'rgba(92, 232, 188, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    for (let col = -steps / 2; col <= steps / 2; col += 1) {
      ctx.beginPath();
      let started = false;
      for (let row = -steps / 2; row <= steps / 2; row += 1) {
        const rx = col * step;
        const ry = row * step;
        const wx = physics.position.x + rx * cosH + ry * sinH;
        const wz = physics.position.z + rx * sinH - ry * cosH;
        const elev = this.mapOn ? Math.max(0, this.sampleCached(wx, wz)) : 0;
        const [px, py] = project(rx, ry, elev);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.strokeStyle = this.mapOn ? 'rgba(92, 232, 188, 0.28)' : 'rgba(92, 232, 188, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Runway 36 strip on the 3D floor
    const [rw0x, rw0y] = project(...toLocal(RUNWAY.x, RUNWAY.threshold), RUNWAY.elevation);
    const [rw1x, rw1y] = project(...toLocal(RUNWAY.x, RUNWAY.far), RUNWAY.elevation);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(rw0x, rw0y);
    ctx.lineTo(rw1x, rw1y);
    ctx.stroke();

    // Carrier deck marker
    const cp = carrierPose(t);
    const [cpx, cpy] = project(...toLocal(cp.x, cp.z), 19);
    ctx.fillStyle = '#ffc35a';
    ctx.fillRect(cpx - 4, cpy - 3, 8, 6);

    // 3D Vertical Altitude Drop-Stalks for Waypoints
    mission.rings.forEach((r, idx) => {
      if (r.cleared) return;
      const [rx, ry] = toLocal(r.holder.position.x, r.holder.position.z);
      const ground = Math.max(0, this.sampleCached(r.holder.position.x, r.holder.position.z));
      const [gx, gy] = project(rx, ry, ground);
      const [ax, ay] = project(rx, ry, r.holder.position.y);
      const active = idx === mission.activeIndex;

      ctx.strokeStyle = active ? 'rgba(125, 255, 176, 0.85)' : 'rgba(111, 227, 255, 0.5)';
      ctx.lineWidth = active ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(ax, ay);
      ctx.stroke();

      ctx.fillStyle = active ? '#7dffb0' : '#6fe3ff';
      ctx.beginPath();
      ctx.arc(ax, ay, active ? 4.5 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (active) {
        ctx.font = 'bold 9px "Share Tech Mono", monospace';
        ctx.fillText(r.wp.label, ax + 6, ay + 3);
      }
    });

    // 3D Vertical Altitude Drop-Stalks for AI Traffic
    for (const u of traffic.units) {
      const [rx, ry] = toLocal(u.position.x, u.position.z);
      const ground = Math.max(0, this.sampleCached(u.position.x, u.position.z));
      const [gx, gy] = project(rx, ry, ground);
      const [ax, ay] = project(rx, ry, u.altitude);
      ctx.strokeStyle = 'rgba(255, 152, 82, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(ax, ay);
      ctx.stroke();
      ctx.fillStyle = '#ff9852';
      ctx.fillRect(ax - 3, ay - 3, 6, 6);
    }

    // Ownship altitude drop-stalk & chevron
    const ownGround = Math.max(0, this.sampleCached(physics.position.x, physics.position.z));
    const [ogx, ogy] = project(0, 0, ownGround);
    const [oax, oay] = project(0, 0, physics.position.y);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ogx, ogy);
    ctx.lineTo(oax, oay);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(oax, oay - 7);
    ctx.lineTo(oax + 5, oay + 4);
    ctx.lineTo(oax - 5, oay + 4);
    ctx.closePath();
    ctx.fill();
  }
}
