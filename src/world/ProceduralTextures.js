import * as THREE from 'three';
import { clamp, mulberry32, smoothstep } from '../utils/math.js';

/*
 * Texturas PBR generadas en CPU, todas repetibles (tileables).
 * Para usar fotogrametría real, basta con reemplazar lo que devuelve cada función por texturas
 * cargadas con THREE.TextureLoader (map en sRGB; normal/ORM en NoColorSpace), p. ej. de ambientCG.
 */

let anisotropy = 8;
export const setAnisotropy = (a) => { anisotropy = a; };

function finish(tex, { srgb = false, repeat = true, repeatX = 1, repeatY = 1 } = {}) {
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}
export const canvasTexture = (canvas, opts) => finish(new THREE.CanvasTexture(canvas), opts);
const dataTexture = (data, w, h, opts) => finish(new THREE.DataTexture(data, w, h, THREE.RGBAFormat), opts);

/** Ruido de valor periódico (período = cells) sumado en octavas. */
function tileNoise(size, cells, octaves, seed) {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const rng = mulberry32(seed + o * 101);
    const grid = new Float32Array(cells * cells).map(() => rng());
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % cells, c1 = (x0 + 1) % cells;
        const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * sx;
        const b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp; amp *= 0.5; cells *= 2;
    if (cells > size) break;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Mapa de normales a partir de un campo de alturas periódico. */
function normalFromHeight(h, size, strength) {
  const d = new Uint8Array(size * size * 4), m = size - 1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (h[y * size + ((x + 1) & m)] - h[y * size + ((x - 1) & m)]) * strength;
    const dy = (h[((y + 1) & m) * size + x] - h[((y - 1) & m) * size + x]) * strength;
    const il = 1 / Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    d[i] = (-dx * il * 0.5 + 0.5) * 255; d[i + 1] = (-dy * il * 0.5 + 0.5) * 255; d[i + 2] = (il * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  return d;
}

function drawCrack(ctx, rng, size, x, y, ang, len, width, turn = 0.9) {
  // Se dibuja 9 veces para que la grieta continúe al otro lado del tile.
  const pts = [[x, y]];
  for (let i = 0; i < len; i++) { ang += (rng() - 0.5) * turn; x += Math.cos(ang) * 7; y += Math.sin(ang) * 7; pts.push([x, y]); }
  for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, px + ox * size, py + oy * size));
    ctx.lineWidth = width; ctx.stroke();
  }
  if (len > 14) for (let b = 0; b < 3; b++) {
    const p = pts[Math.floor(rng() * pts.length)];
    drawCrack(ctx, rng, size, p[0], p[1], ang + (rng() - 0.5) * 2.4, len * 0.45, width * 0.65, turn);
  }
}

/** Asfalto: áridos + betún + microfisuras. map / normalMap / roughnessMap / aoMap. */
export function asphaltTextures(size = 1024, metres = 5) {
  const rng = mulberry32(7);
  const h = new Float32Array(size * size).fill(0);
  const tone = new Float32Array(size * size);
  const m = size - 1;
  // Áridos: miles de piedritas de 4 a 14 mm, cada una con su brillo y altura.
  for (let i = 0; i < size * size / 26; i++) {
    const cx = rng() * size, cy = rng() * size, r = 1.1 + rng() * rng() * 2.6, top = 0.45 + rng() * 0.55, t = rng();
    const ir = Math.ceil(r), sq = 0.7 + rng() * 0.6;
    for (let dy = -ir; dy <= ir; dy++) for (let dx = -ir; dx <= ir; dx++) {
      const d = Math.hypot(dx * sq, dy) / r;
      if (d > 1) continue;
      const k = ((Math.floor(cy + dy) & m) * size) + (Math.floor(cx + dx) & m);
      const v = top * Math.sqrt(1 - d * d);
      if (v > h[k]) { h[k] = v; tone[k] = t; }
    }
  }
  const grime = tileNoise(size, 6, 5, 31), fine = tileNoise(size, 256, 2, 77);
  const [cc, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) drawCrack(ctx, rng, size, rng() * size, rng() * size, rng() * 6.28, 14 + rng() * 12, 1.4);
  const cr = ctx.getImageData(0, 0, size, size).data;

  const map = new Uint8Array(size * size * 4), orm = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const crack = cr[i * 4] / 255, stone = h[i];
    let v = 0.2 + stone * 0.11 + (tone[i] - 0.5) * 0.17 * smoothstep(0.1, 0.5, stone) + (grime[i] - 0.5) * 0.12 + (fine[i] - 0.5) * 0.05;
    v *= 1 - crack * 0.7;
    const j = i * 4, c = clamp(v) * 255;
    map[j] = c * 1.0; map[j + 1] = c * 1.0; map[j + 2] = c * 1.02; map[j + 3] = 255;
    orm[j] = clamp(0.55 + stone * 0.5 - crack * 0.6) * 255; // AO
    orm[j + 1] = clamp(0.86 - stone * 0.16 + (grime[i] - 0.5) * 0.22) * 255; // rugosidad
    orm[j + 2] = clamp(stone * 0.8 + 0.1 - crack) * 255; // altura: decide dónde se junta primero el agua
    orm[j + 3] = 255;
    h[i] = stone - crack * 1.6;
  }
  const o = { repeatX: 1 / metres, repeatY: 1 / metres };
  return {
    map: dataTexture(map, size, size, { ...o, srgb: true }),
    normalMap: dataTexture(normalFromHeight(h, size, 0.9), size, size, o),
    ormMap: dataTexture(orm, size, size, o),
  };
}

/** Detalle a gran escala (21 x 42 m): R grietas selladas, G parches, B desgaste, A manchas de aceite. */
export function roadMacroTexture(size = 1024) {
  const rng = mulberry32(91);
  const layer = (draw) => { const [, c] = makeCanvas(size, size); c.fillStyle = '#000'; c.fillRect(0, 0, size, size); draw(c); return c.getImageData(0, 0, size, size).data; };
  const cracks = layer((c) => {
    c.strokeStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round';
    for (let i = 0; i < 6; i++) drawCrack(c, rng, size, rng() * size, rng() * size, rng() < 0.6 ? 1.57 : 0, 14 + rng() * 16, 1.5, 0.5);
    c.lineWidth = 3; // juntas longitudinales entre pasadas de la pavimentadora
    for (const x of [0.333, 0.667]) { c.beginPath(); for (let y = 0; y <= size; y += 16) c.lineTo(x * size + Math.sin(y * 6.283 * 3 / size) * 2.5, y); c.stroke(); }
  });
  const patches = layer((c) => {
    c.filter = 'blur(1px)';
    for (let i = 0; i < 6; i++) {
      const w = 70 + rng() * 150, h = 40 + rng() * 150, x = rng() * (size - w), y = rng() * (size - h), g = 110 + rng() * 145;
      c.fillStyle = `rgb(${g},${g},${g})`; c.fillRect(x, y, w, h);
    }
  });
  const oil = layer((c) => {
    for (let i = 0; i < 50; i++) {
      const x = ((Math.floor(rng() * 6) + 0.5) / 6 + (rng() - 0.5) * 0.03) * size, y = rng() * size, r = 5 + rng() * 26;
      const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(255,255,255,${0.2 + rng() * 0.6})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  const wear = tileNoise(size, 12, 6, 5);
  const d = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) { const j = i * 4; d[j] = cracks[j]; d[j + 1] = patches[j]; d[j + 2] = smoothstep(0.28, 0.72, wear[i]) * 255; d[j + 3] = oil[j]; }
  return dataTexture(d, size, size);
}

/** Losas de acera (tile de 3 m, juntas cada 1.5 m). */
export function concreteTextures(size = 512) {
  const n = tileNoise(size, 8, 6, 12), fine = tileNoise(size, 64, 2, 31), h = new Float32Array(size * size); // hormigón: grano fino, manchas apenas visibles
  const map = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, half = size / 2;
    const e = Math.min(x % half, half - (x % half), y % half, half - (y % half));
    const joint = 1 - smoothstep(1, 4, e);
    const v = clamp(0.44 + (n[i] - 0.5) * 0.13 + (fine[i] - 0.5) * 0.2 - joint * 0.24) * 255;
    map[i * 4] = v; map[i * 4 + 1] = v * 0.985; map[i * 4 + 2] = v * 0.95; map[i * 4 + 3] = 255;
    h[i] = n[i] * 0.2 + fine[i] * 0.35 - joint * 1.2;
  }
  const o = { repeatX: 1 / 3, repeatY: 1 / 3 };
  return { map: dataTexture(map, size, size, { ...o, srgb: true }), normalMap: dataTexture(normalFromHeight(h, size, 2), size, size, o) };
}

/** Césped mojado (tile de 4 m). */
export function grassTextures(size = 512) {
  const rng = mulberry32(3);
  const [c, ctx] = makeCanvas(size, size), [hc, hctx] = makeCanvas(size, size);
  ctx.fillStyle = '#141c0e'; ctx.fillRect(0, 0, size, size);
  hctx.fillStyle = '#000'; hctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 15000; i++) {
    const x = rng() * size, y = rng() * size, a = rng() * 6.28, l = 5 + rng() * 12, t = i / 15000;
    const dx = Math.cos(a) * l, dy = Math.sin(a) * l;
    ctx.strokeStyle = `hsl(${78 + rng() * 34},${26 + rng() * 22}%,${8 + t * 19 + rng() * 6}%)`;
    hctx.strokeStyle = `hsl(0,0%,${t * 80 + rng() * 20}%)`;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * size, py = y + oy * size;
      if (px < -20 || py < -20 || px > size + 20 || py > size + 20) continue;
      for (const k of [ctx, hctx]) { k.beginPath(); k.moveTo(px, py); k.quadraticCurveTo(px + dx * 0.6, py + dy * 0.3, px + dx, py + dy); k.lineWidth = 1.3; k.stroke(); }
    }
  }
  const hd = hctx.getImageData(0, 0, size, size).data, h = new Float32Array(size * size);
  for (let i = 0; i < h.length; i++) h[i] = hd[i * 4] / 255;
  const o = { repeatX: 1 / 4, repeatY: 1 / 4 };
  void hc;
  return { map: canvasTexture(c, { ...o, srgb: true }), normalMap: dataTexture(normalFromHeight(h, size, 1.6), size, size, o) };
}

/** Gotas de agua sobre la carrocería: normal map para la capa clearcoat (tile de ~0.45 m). */
export function dropletNormals(size = 512) {
  const rng = mulberry32(44), h = new Float32Array(size * size), m = size - 1;
  for (let i = 0; i < 1500; i++) {
    const r = 1.6 + Math.pow(rng(), 3) * 8.5, cx = rng() * size, cy = rng() * size, st = 1 + rng() * 0.5, ir = Math.ceil(r * st);
    for (let y = -ir; y <= ir; y++) for (let x = -ir; x <= ir; x++) {
      const d = Math.hypot(x, y / st) / r;
      if (d >= 1) continue;
      const k = ((Math.floor(cy + y) & m) * size) + (Math.floor(cx + x) & m);
      h[k] = Math.max(h[k], Math.sqrt(1 - d * d) * r * 0.45);
    }
  }
  return dataTexture(normalFromHeight(h, size, 0.7), size, size);
}

function leafTexture(draw, size = 512) {
  const [c, ctx] = makeCanvas(size, size);
  draw(ctx, mulberry32(9), size);
  const t = canvasTexture(c, { srgb: true, repeat: false });
  return t;
}
/** Rama de conífera vista de plano. */
export const coniferTexture = () => leafTexture((c, rng, S) => {
  c.lineCap = 'round';
  const needle = (x, y, a, l, t) => {
    c.strokeStyle = `hsl(${108 + rng() * 34},${24 + rng() * 16}%,${13 + t * 17 + rng() * 8}%)`; c.lineWidth = 3.4 + rng() * 2;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  };
  const twig = (x, y, a, len, t) => {
    for (let i = 0; i < len; i += 4) {
      const px = x + Math.cos(a) * i, py = y + Math.sin(a) * i, l = 22 * (1 - i / len * 0.6);
      needle(px, py, a + 0.85, l, t); needle(px, py, a - 0.85, l, t);
    }
    needle(x + Math.cos(a) * len, y + Math.sin(a) * len, a, 16, t);
  };
  // La rama nace abajo (y = S) y crece hacia arriba.
  for (let pass = 0; pass < 2; pass++) for (let y = S - 10; y > 60; y -= 24) {
    const w = (y / S) * 190 * (0.75 + rng() * 0.35) + 26;
    twig(S / 2, y, -Math.PI / 2 + 1.02, w, pass); twig(S / 2, y, -Math.PI / 2 - 1.02, w, pass);
  }
  twig(S / 2, 130, -Math.PI / 2, 90, 1);
});
/** Racimo de hojas anchas (plátanos y arbolado urbano): centro sombreado y brotes iluminados por el sol. */
export const leafyTexture = () => leafTexture((c, rng, S) => {
  for (let i = 0; i < 460; i++) {
    const t = i / 460, a = rng() * 6.28, r = Math.sqrt(rng()) * S * 0.42, x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r, l = 12 + rng() * 14;
    c.save(); c.translate(x, y); c.rotate(rng() * 6.28);
    const warm = rng() < 0.22 ? -14 : 0; // hojas tocadas por el sol o el otoño rioplatense
    c.fillStyle = `hsl(${82 + warm + rng() * 30},${32 + rng() * 20}%,${16 + t * 20 + rng() * 7}%)`;
    c.beginPath(); c.ellipse(0, 0, l, l * 0.5, 0, 0, 6.29); c.fill();
    c.strokeStyle = 'rgba(215,232,165,.18)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-l * 0.85, 0); c.lineTo(l * 0.85, 0); c.stroke();
    c.restore();
  }
});
/** Hoja de palmera. */
export const palmTexture = () => leafTexture((c, rng, S) => {
  c.lineCap = 'round';
  for (let y = S - 6; y > 20; y -= 5) {
    const t = 1 - y / S, l = Math.sin(Math.min(1, t * 1.5 + 0.12) * Math.PI * 0.62) * S * 0.46 * (0.85 + rng() * 0.2);
    for (const s of [-1, 1]) {
      c.strokeStyle = `hsl(${78 + rng() * 26},${32 + rng() * 18}%,${18 + rng() * 16}%)`; c.lineWidth = 5.2 - t * 2.4;
      c.beginPath(); c.moveTo(S / 2, y); c.quadraticCurveTo(S / 2 + s * l * 0.55, y - l * 0.42, S / 2 + s * l, y - l * 0.34); c.stroke();
    }
  }
  c.strokeStyle = '#5c5a30'; c.lineWidth = 7; c.beginPath(); c.moveTo(S / 2, S); c.lineTo(S / 2, 24); c.stroke();
});
/** Mata de pasto alto (pampas / costa). */
export const tuftTexture = () => leafTexture((c, rng, S) => {
  for (let i = 0; i < 140; i++) {
    const t = i / 140, x = S * (0.18 + rng() * 0.64), h = S * (0.36 + rng() * 0.56), dx = (rng() - 0.5) * S * 0.54;
    c.strokeStyle = `hsl(${66 + rng() * 34},${26 + rng() * 20}%,${14 + t * 15 + rng() * 8}%)`; c.lineWidth = 2.6 + rng() * 4.2;
    c.beginPath(); c.moveTo(x, S); c.quadraticCurveTo(x + dx * 0.2, S - h * 0.62, x + dx, S - h); c.stroke();
  }
}, 256);

/** Cartel verde de autopista. */
export function highwaySign(city, exit) {
  const [c, x] = makeCanvas(1024, 384);
  x.fillStyle = '#0b5a3a'; x.fillRect(0, 0, 1024, 384);
  const rng = mulberry32(city.length * 31 + exit.length);
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(0,0,0,${rng() * 0.09})`; x.fillRect(rng() * 1024, 0, 2 + rng() * 9, 384); } // chorreado
  x.strokeStyle = '#e8efe9'; x.lineWidth = 9; x.lineJoin = 'round';
  const box = (a, b, w, h) => { x.beginPath(); x.roundRect(a, b, w, h, 24); x.stroke(); };
  box(12, 12, 486, 360); box(526, 12, 486, 360);
  x.fillStyle = '#eef4ef'; x.textAlign = 'center';
  const fit = (t, cx, y, max, px) => { do { x.font = `700 ${px}px "Helvetica Neue", Arial, sans-serif`; px -= 2; } while (x.measureText(t).width > max); x.fillText(t, cx, y); };
  fit(city, 255, 130, 430, 78); fit('Centro', 255, 212, 400, 56);
  fit(exit, 769, 130, 430, 72); fit('SALIDA 1 km', 769, 212, 400, 50);
  const arrow = (cx, cy, r) => { x.save(); x.translate(cx, cy); x.rotate(r); x.fillRect(-9, -46, 18, 52); x.beginPath(); x.moveTo(-36, 2); x.lineTo(36, 2); x.lineTo(0, 46); x.fill(); x.restore(); };
  arrow(170, 296, 0); arrow(340, 296, 0); arrow(769, 296, -0.85);
  return canvasTexture(c, { srgb: true, repeat: false });
}

const ADS = [
  (x) => { // hamburguesa, como en el cartel del original
    x.fillStyle = '#f3efe4'; x.fillRect(0, 0, 1024, 512);
    const bun = (y, h, top) => { x.fillStyle = '#b8671f'; x.beginPath(); x.roundRect(90, y, 420, h, top ? [150, 150, 26, 26] : [22, 22, 70, 70]); x.fill(); };
    bun(90, 140, true); x.fillStyle = '#5d9e2f'; for (let i = 0; i < 9; i++) { x.beginPath(); x.arc(112 + i * 47, 240, 28, 0, 6.3); x.fill(); }
    x.fillStyle = '#d23a22'; x.fillRect(100, 246, 400, 24); x.fillStyle = '#4b2412'; x.beginPath(); x.roundRect(84, 268, 432, 66, 30); x.fill();
    x.fillStyle = '#f7b32b'; x.fillRect(94, 262, 412, 16); bun(334, 84, false);
    x.fillStyle = '#f7e6c0'; for (let i = 0; i < 16; i++) { x.beginPath(); x.ellipse(170 + (i * 67) % 270, 118 + (i * 29) % 70, 9, 5, 0.5, 0, 6.3); x.fill(); }
    x.fillStyle = '#d5202c'; x.font = '900 118px Arial Black, Arial'; x.textAlign = 'center'; x.fillText('MEGA', 770, 210); x.fillText('BURGA', 770, 320);
    x.font = '700 44px Arial'; x.fillStyle = '#222'; x.fillText('próxima salida', 770, 390);
  },
  (x) => { const g = x.createLinearGradient(0, 0, 1024, 512); g.addColorStop(0, '#12032b'); g.addColorStop(1, '#5b0f73'); x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
    x.fillStyle = '#29f3ff'; x.font = '900 150px Arial Black, Arial'; x.textAlign = 'center'; x.fillText('VOLTA', 512, 250); x.fillStyle = '#ff3fa4'; x.font = '700 62px Arial'; x.fillText('MONOPATINES ELÉCTRICOS', 512, 350); },
  (x) => { x.fillStyle = '#0a1f3d'; x.fillRect(0, 0, 1024, 512); x.fillStyle = '#ffd21f'; x.beginPath(); x.moveTo(560, 40); x.lineTo(400, 280); x.lineTo(500, 280); x.lineTo(430, 480); x.lineTo(660, 210); x.lineTo(545, 210); x.lineTo(640, 40); x.fill();
    x.fillStyle = '#fff'; x.font = '900 120px Arial Black, Arial'; x.textAlign = 'left'; x.fillText('RAYO', 40, 210); x.textAlign = 'right'; x.fillText('COLA', 984, 400); },
  (x) => { x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, 1024, 512); x.fillStyle = '#111'; x.font = '900 104px Arial Black, Arial'; x.textAlign = 'center'; x.fillText('¿ENGANCHADO?', 512, 220); x.font = '600 58px Arial'; x.fillStyle = '#c0201f'; x.fillText('Suéltate antes de la curva', 512, 330); x.fillStyle = '#333'; x.font = '500 34px Arial'; x.fillText('Dirección de Tránsito', 512, 430); },
];
export function billboardTextures() {
  return ADS.map((draw) => { const [c, x] = makeCanvas(1024, 512); draw(x); return canvasTexture(c, { srgb: true, repeat: false }); });
}
