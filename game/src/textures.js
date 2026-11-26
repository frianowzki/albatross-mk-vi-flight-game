// Procedural canvas textures: runway markings, lit window facades, painted clouds, glows,
// carrier deck, balloon envelopes, the 2.5D horizon panorama, leather and the aircraft livery.
import * as THREE from 'three';
import { createRandom } from './noise.js';

export function canvasTexture(width, height, draw, { srgb = true, repeat = null } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeat[0], repeat[1]);
  }
  return texture;
}

/** Runway 36/18: asphalt, threshold piano keys, numerals, centreline, touchdown zone bars. */
export function runwayTexture() {
  return canvasTexture(256, 4096, (ctx, w, h) => {
    const rnd = createRandom(7);
    ctx.fillStyle = '#3a3d42';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i += 1) {
      const g = 50 + rnd() * 30;
      ctx.fillStyle = `rgba(${g},${g},${g + 4},0.35)`;
      ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
    ctx.fillStyle = 'rgba(25,25,28,0.45)';
    ctx.fillRect(w * 0.42, 0, w * 0.16, h);
    ctx.fillStyle = '#f2f2ee';
    ctx.fillRect(6, 0, 4, h);
    ctx.fillRect(w - 10, 0, 4, h);
    const keys = (y0, dir) => {
      for (let k = 0; k < 8; k += 1) {
        const x = 18 + k * 28 + (k >= 4 ? 12 : 0);
        ctx.fillRect(x, dir > 0 ? y0 : y0 - 110, 14, 110);
      }
    };
    keys(h - 20, -1);
    keys(20, 1);
    ctx.font = 'bold 120px sans-serif';
    ctx.textAlign = 'center';
    ctx.save();
    ctx.translate(w / 2, h - 170);
    ctx.fillText('36', 0, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(w / 2, 170);
    ctx.rotate(Math.PI);
    ctx.fillText('18', 0, 0);
    ctx.restore();
    for (let y = 320; y < h - 320; y += 90) ctx.fillRect(w / 2 - 3, y, 6, 50);
    for (const y of [h - 420, h - 560, h - 700, 420, 560, 700]) {
      ctx.fillRect(40, y, 18, 70);
      ctx.fillRect(70, y, 18, 70);
      ctx.fillRect(w - 58, y, 18, 70);
      ctx.fillRect(w - 88, y, 18, 70);
    }
    ctx.fillRect(34, h - 900, 46, 120);
    ctx.fillRect(w - 80, h - 900, 46, 120);
  });
}

/** Window facade: an emissive map, lit windows scattered at random. */
export function facadeTexture(seed, lit) {
  return canvasTexture(128, 256, (ctx, w, h) => {
    const rnd = createRandom(seed);
    ctx.fillStyle = lit ? '#000000' : '#c9d3dc';
    ctx.fillRect(0, 0, w, h);
    for (let y = 8; y < h - 6; y += 14) {
      for (let x = 6; x < w - 6; x += 12) {
        if (lit) {
          const on = rnd() < 0.55;
          ctx.fillStyle = on ? (rnd() < 0.5 ? '#ffd38a' : '#fff0c8') : '#000';
        } else {
          ctx.fillStyle = rnd() < 0.5 ? '#3c5470' : '#5c7894';
        }
        ctx.fillRect(x, y, 8, 9);
      }
    }
  });
}

/** Painted cumulus sprite: soft overlapping puffs with a shaded base. */
export function cloudTexture(seed) {
  return canvasTexture(256, 160, (ctx, w, h) => {
    const rnd = createRandom(seed);
    for (let i = 0; i < 26; i += 1) {
      const x = w * (0.18 + rnd() * 0.64);
      const y = h * (0.35 + rnd() * 0.35);
      const r = 22 + rnd() * 38;
      const g = ctx.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
      const shade = Math.floor(225 + 30 * (1 - y / h));
      g.addColorStop(0, `rgba(${shade},${shade},${Math.min(255, shade + 6)},0.95)`);
      g.addColorStop(0.65, `rgba(${shade - 25},${shade - 22},${shade - 14},0.55)`);
      g.addColorStop(1, 'rgba(180,190,205,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export function glowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,240,200,0.35)') {
  return canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.25, mid);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

/** Carrier flight deck: grey non-skid, landing area lines, hull number. */
export function deckTexture() {
  return canvasTexture(256, 1024, (ctx, w, h) => {
    const rnd = createRandom(99);
    ctx.fillStyle = '#4a4f55';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i += 1) {
      ctx.fillStyle = `rgba(${30 + rnd() * 40},${30 + rnd() * 40},${35 + rnd() * 40},0.4)`;
      ctx.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
    ctx.strokeStyle = '#f4f1e6';
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 18]);
    ctx.beginPath();
    ctx.moveTo(w * 0.5, h * 0.98);
    ctx.lineTo(w * 0.5, h * 0.05);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffd34a';
    ctx.lineWidth = 3;
    ctx.strokeRect(w * 0.18, h * 0.08, w * 0.64, h * 0.88);
    ctx.fillStyle = '#f4f1e6';
    ctx.font = 'bold 150px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('09', w / 2, h * 0.3);
    ctx.fillStyle = '#e04a3a';
    ctx.fillRect(w * 0.2, h * 0.94, w * 0.6, 10);
  });
}

export function balloonTexture(colors) {
  return canvasTexture(256, 128, (ctx, w, h) => {
    const n = 12;
    for (let i = 0; i < n; i += 1) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect((i * w) / n, 0, w / n + 1, h);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(0, h * 0.45, w, 6);
  });
}

/** The 2.5D painted horizon: layered far ranges fading into haze, tinted by the sky at run time. */
export function panoramaTexture() {
  return canvasTexture(4096, 512, (ctx, w, h) => {
    const rnd = createRandom(2026);
    const layers = [
      { base: 0.62, amp: 0.34, alpha: 0.32, step: 18 },
      { base: 0.72, amp: 0.26, alpha: 0.5, step: 12 },
      { base: 0.84, amp: 0.16, alpha: 0.75, step: 8 },
    ];
    for (const L of layers) {
      ctx.fillStyle = `rgba(255,255,255,${L.alpha})`;
      ctx.beginPath();
      ctx.moveTo(0, h);
      let y = h * L.base;
      const peaks = [];
      for (let x = 0; x <= w; x += L.step) {
        y += (rnd() - 0.5) * h * 0.05;
        const ridge = Math.sin(x * 0.004 + L.base * 9) * 0.5 + Math.sin(x * 0.0113) * 0.3;
        const yy = Math.min(h * 0.97, Math.max(h * (L.base - L.amp), h * L.base - ridge * h * L.amp * 0.6 + (y - h * L.base) * 0.4));
        peaks.push(yy);
        ctx.lineTo(x, yy);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
  });
}

/** Stitched charcoal leather for the glare shield and yoke grips. */
export function leatherTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    const rnd = createRandom(31);
    ctx.fillStyle = '#26211f';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i += 1) {
      const g = 25 + rnd() * 22;
      ctx.fillStyle = `rgba(${g + 6},${g},${g - 3},0.55)`;
      ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    ctx.strokeStyle = '#a58f6c';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 6]);
    for (const y of [18, h - 18]) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  });
}

/** Brushed aluminium faceplate. */
export function brushedTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    const rnd = createRandom(5);
    ctx.fillStyle = '#5d636b';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 1) {
      const g = 80 + rnd() * 30;
      ctx.fillStyle = `rgba(${g},${g + 3},${g + 8},0.35)`;
      ctx.fillRect(0, y, w, 1);
    }
  });
}

/** Albatross Mk.VI livery around the fuselage (u = around from the top, v = along the length). */
export function liveryTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#f3f4f2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c9ced4';
    ctx.fillRect(w * 0.36, 0, w * 0.28, h);
    for (const c of [0.25, 0.75]) {
      ctx.fillStyle = '#1f4fa8';
      ctx.fillRect(w * (c - 0.045), 0, w * 0.07, h);
      ctx.fillStyle = '#ff8a2a';
      ctx.fillRect(w * (c + 0.03), 0, w * 0.014, h);
    }
    ctx.fillStyle = '#1f4fa8';
    ctx.fillRect(0, h * 0.86, w, h * 0.14);
    ctx.fillStyle = '#ff8a2a';
    ctx.fillRect(0, h * 0.85, w, h * 0.012);
  });
}

export function finTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f3f4f2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1f4fa8';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.55);
    ctx.lineTo(w, h * 0.2);
    ctx.lineTo(w, h * 0.45);
    ctx.lineTo(0, h * 0.8);
    ctx.fill();
    ctx.fillStyle = '#ff8a2a';
    ctx.fillRect(0, h * 0.82, w, 6);
    ctx.fillStyle = '#10213f';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText('MK-VI', w * 0.18, h * 0.95);
  });
}
