import * as THREE from 'three';
import { mulberry32 } from '../../utils/math.js';

/*
 * Hojas y cortezas dibujadas al cargar, una vez por especie. Las hojas van sobre fondo transparente relleno con su color medio
 * (si no, a lo lejos aparece un borde negro). La esquina de abajo a la izquierda es opaca: ahí apuntan los vértices de corteza.
 */
export const OPACO = 0.004, CORTE = 0.012, BORDE = 0.02; // uv de la corteza, límite entre corteza y hoja, margen de cada tarjeta

function hojas(W, H, draw, seed = 9) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.lineCap = 'round'; draw(x, mulberry32(seed));
  const src = x.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H * 4), m = [0, 0, 0]; let n = 0;
  for (let i = 0; i < src.length; i += 4) if (src[i + 3] > 200) { m[0] += src[i]; m[1] += src[i + 1]; m[2] += src[i + 2]; n++; }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = (j * W + i) * 4, b = ((H - 1 - j) * W + i) * 4, o = src[a + 3], k = o / 255; for (let q = 0; q < 3; q++) out[b + q] = src[a + q] * k + (m[q] / n) * (1 - k); out[b + 3] = o;
  }
  for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) out[(j * W + i) * 4 + 3] = 255;
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}

const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
/** Hoja con la punta hacia +x: contorno, media hoja en sombra y nervadura. */
function hoja(c, x, y, a, l, forma, [h, s, b], nervio = 0.16) {
  c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = hsl(h, s, b); c.beginPath(); forma(c, l); c.fill();
  c.save(); c.clip(); c.fillStyle = 'rgba(0,12,0,.17)'; c.fillRect(-l, 0, l * 3, l * 2); c.restore();
  c.strokeStyle = `rgba(222,232,170,${nervio})`; c.lineWidth = Math.max(1, l * 0.035); c.beginPath(); c.moveTo(0, 0); c.lineTo(l * 0.9, 0); c.stroke(); c.restore();
}
const PALMEADA = [[0, 0], [0.02, -0.3], [-0.12, -0.52], [0.2, -0.44], [0.34, -0.62], [0.46, -0.33], [0.66, -0.3], [0.68, -0.14], [1, 0]];
const palmeada = (c, l) => { PALMEADA.forEach(([x, y], i) => (i ? c.lineTo(x * l, y * l) : c.moveTo(0, 0))); for (let i = PALMEADA.length - 2; i > 0; i--) c.lineTo(PALMEADA[i][0] * l, -PALMEADA[i][1] * l); c.closePath(); };
const lanza = (w) => (c, l) => { c.moveTo(0, 0); c.quadraticCurveTo(l * 0.35, -l * w, l, 0); c.quadraticCurveTo(l * 0.35, l * w, 0, 0); };
const hoz = (c, l) => { c.moveTo(0, 0); c.quadraticCurveTo(l * 0.4, -l * 0.2, l, l * 0.12); c.quadraticCurveTo(l * 0.45, l * 0.06, 0, 0); };
const oval = (c, l) => c.ellipse(l * 0.5, 0, l * 0.5, l * 0.24, 0, 0, 6.29);

/** Rama vista de plano: nace abajo al centro, abre ramitas a los lados y pone `una(x, y, ángulo, tono 0..1)` de atrás para adelante. */
function rama(c, r, x0, S, { lados = 9, paso = 22, abre = 0.95, largo = 0.4, capas = 3, palo = '#5b4c38', grosor = 5, margen = 30, hondo = 0.5 }, una) {
  const lin = [], put = (x, y, a, L, w) => { const p = [[x, y]]; let q = a; const n = Math.max(3, Math.round(L / 14)), g = (r() - 0.5) * 0.09; for (let i = 0; i < n; i++) { q += g + (r() - 0.5) * 0.08; x += Math.cos(q) * L / n; y += Math.sin(q) * L / n; p.push([x, y, q]); } lin.push([p, w]); return p; };
  const eje = put(x0 + S / 2, S - 2, -Math.PI / 2 + (r() - 0.5) * 0.1, S * 0.8, grosor);
  for (let i = 0; i < lados; i++) { const t = (i + 0.7) / lados, p = eje[Math.min(eje.length - 2, Math.max(1, Math.round(t * (eje.length - 1))))], sd = i % 2 ? 1 : -1; put(p[0], p[1], (p[2] ?? -1.57) + sd * (abre + (r() - 0.5) * 0.4), S * largo * (1 - 0.62 * t * t) * (0.8 + r() * 0.35), grosor * 0.55); }
  c.strokeStyle = palo; for (const [p, w] of lin) { c.lineWidth = w; c.beginPath(); p.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
  const lim = (x, y, m) => x > x0 + m && x < x0 + S - m && y > m && y < S - m;
  for (let k = 0; k < capas; k++) for (const [p] of lin) { let acc = r() * paso; for (let i = 1; i < p.length; i++) { const [ax, ay] = p[i - 1], [bx, by, q] = p[i], L = Math.hypot(bx - ax, by - ay); for (acc += L; acc > paso; acc -= paso) { const sd = r() < 0.5 ? -1 : 1, x = bx + (r() - 0.5) * 16, y = by + (r() - 0.5) * 16; if (lim(x, y, margen)) una(x, y, q + sd * (0.35 + r() * 0.95), capas > 1 ? k / (capas - 1) : 1); } } const [x, y, q] = p[p.length - 1]; if (lim(x, y, margen)) una(x, y, q, 1); }
  // adentro de la rama hay sombra y en las puntas sol: es lo que queda de la textura cuando se la ve de lejos
  const g = c.createRadialGradient(x0 + S / 2, S * 0.9, S * 0.08, x0 + S / 2, S * 0.86, S * 0.8); g.addColorStop(0, `rgba(4,10,0,${hondo})`); g.addColorStop(0.55, `rgba(4,10,0,${hondo * 0.42})`); g.addColorStop(0.8, 'rgba(255,250,190,0)'); g.addColorStop(1, 'rgba(255,250,190,.16)'); c.save(); c.globalCompositeOperation = 'source-atop'; c.fillStyle = g; c.fillRect(x0, 0, S, S); c.restore();
}
/** Hoja compuesta: un nervio con pares de folíolos. */
function pinada(c, r, x, y, a, L, pares, l, forma, tono, cae = 0) { for (let i = 0; i <= pares; i++) { const t = (i + 0.6) / (pares + 0.6), q = a + cae * t, px = x + Math.cos(q) * L * t, py = y + Math.sin(q) * L * t, k = l * (0.72 + 0.45 * Math.sin(t * 2.7)); if (i === pares) hoja(c, px, py, q, k, forma, tono(), 0.1); else for (const s of [-1, 1]) hoja(c, px, py, q + s * (0.95 + r() * 0.25), k, forma, tono(), 0.1); } }

const dos = (fn, seed) => hojas(1024, 512, (c, r) => { for (const x0 of [0, 512]) { c.save(); c.beginPath(); c.rect(x0 + 4, 4, 504, 508); c.clip(); fn(c, r, x0, 512); c.restore(); } }, seed);
export const HOJAS = {
  platano: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 7, paso: 37, largo: 0.44, margen: 36 }, (x, y, a, t) => hoja(c, x, y, a, 36 + r() * 24, palmeada, [74 + r() * 24, 30 + r() * 14, 15 + t * 14 + r() * 9])), 11),
  otonal: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 7, paso: 74, largo: 0.36, palo: '#4e4334', margen: 78 }, (x, y, a, t) => { const b = 24 + t * 16 + r() * 8, h = 38 + r() * 16; pinada(c, r, x, y, a, 62 + r() * 34, 5, 25, lanza(0.42), () => [h + r() * 8, 52 + r() * 16, b + r() * 6], 0.3 * (r() - 0.5)); }), 12),
  paraiso: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 7, paso: 74, largo: 0.36, palo: '#4e4334', margen: 78 }, (x, y, a, t) => { const b = 14 + t * 13 + r() * 6, h = 84 + r() * 20; pinada(c, r, x, y, a, 62 + r() * 34, 5, 25, lanza(0.42), () => [h + r() * 8, 36 + r() * 12, b + r() * 6], 0.3 * (r() - 0.5)); }), 12),
  palo: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 8, paso: 46, largo: 0.42, palo: '#5a4a3c', margen: 46, hondo: 0.3 }, (x, y, a, t) => { if (r() < 0.36) return hoja(c, x, y, a, 26 + r() * 16, lanza(0.3), [84 + r() * 22, 28 + r() * 12, 16 + t * 14 + r() * 8]); for (let i = 0; i < 5; i++) hoja(c, x, y, a + i * 1.257, 17 + r() * 9, lanza(0.42), [318 + r() * 12, 40 + r() * 18, 52 + t * 12 + r() * 10], 0.1); }), 19),
  tipa: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 8, paso: 64, largo: 0.36, palo: '#3f372c', grosor: 4, margen: 72 }, (x, y, a, t) => { const b = 16 + t * 13 + r() * 7, h = 72 + r() * 18; pinada(c, r, x, y, a, 58 + r() * 26, 7, 19, oval, () => [h + r() * 6, 38 + r() * 12, b + r() * 6], 0.5 * (r() - 0.5)); }), 13),
  eucalipto: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 7, paso: 33, abre: 0.75, largo: 0.42, palo: '#7a5a48', grosor: 4, margen: 44, hondo: 0.35 }, (x, y, a, t) => hoja(c, x, y, a + (r() - 0.5) * 0.5, 52 + r() * 34, hoz, [92 + r() * 34, 14 + r() * 13, 20 + t * 15 + r() * 9])), 14),
  pino: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 7, paso: 62, largo: 0.42, capas: 3, palo: '#5a4030', grosor: 6, margen: 60 }, (x, y, a, t) => { for (let i = 0; i < 22; i++) { const q = a + (r() - 0.5) * 2.3, l = 34 + r() * 34; c.strokeStyle = hsl(80 + r() * 26, 24 + r() * 14, 14 + t * 13 + r() * 10); c.lineWidth = 1.8 + r() * 1.3; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(q) * l * 0.6, y + Math.sin(q) * l * 0.6, x + Math.cos(q + 0.12) * l, y + Math.sin(q + 0.12) * l); c.stroke(); } }), 15),
  cipres: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 13, paso: 13, abre: 0.62, largo: 0.36, capas: 3, palo: '#3c3426' }, (x, y, a, t) => { for (let i = 0; i < 5; i++) { const q = a + (r() - 0.5) * 1.1, l = 16 + r() * 16; c.strokeStyle = hsl(98 + r() * 26, 24 + r() * 12, 11 + t * 11 + r() * 8); c.lineWidth = 4 + r() * 3; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(q) * l, y + Math.sin(q) * l); c.stroke(); } }), 16),
  abeto: () => dos((c, r, x0, S) => rama(c, r, x0, S, { lados: 19, paso: 7, abre: 1.0, largo: 0.44, capas: 3, palo: '#4a3a2a', grosor: 6 }, (x, y, a, t) => { const l = 15 + r() * 11; c.strokeStyle = hsl(108 + r() * 32, 22 + r() * 14, 12 + t * 12 + r() * 9); c.lineWidth = 3 + r() * 1.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }), 17),
  arbusto: () => hojas(512, 512, (c, r) => rama(c, r, 0, 512, { lados: 13, paso: 11, largo: 0.44 }, (x, y, a, t) => hoja(c, x, y, a, 20 + r() * 14, oval, [80 + r() * 26, 30 + r() * 14, 14 + t * 15 + r() * 9])), 18),
  /** Hoja de palmera (Phoenix) y, al lado, la misma ya seca. */
  phoenix: () => hojas(512, 1024, (c, r) => { for (const [x0, seca] of [[0, 0], [256, 1]]) {
    const m = x0 + 128, S = 1024; c.strokeStyle = seca ? '#6d5738' : '#8b8450'; c.lineWidth = 9; c.beginPath(); c.moveTo(m, S); c.lineTo(m, 300); c.stroke(); c.lineWidth = 5; c.beginPath(); c.moveTo(m, 300); c.lineTo(m, 30); c.stroke();
    for (let k = 0; k < 2; k++) for (let y = S - 60; y > 26; y -= 15) { const t = 1 - y / S, l = Math.min(1, 0.32 + t * 3) * Math.pow(1 - t, 0.42) * 118 * (0.84 + r() * 0.2); for (const s of [-1, 1]) { const u = (0.42 + r() * 0.3 + t * 0.4), ex = m + s * l * Math.cos(u * 0.8), ey = y - l * Math.sin(u) * 1.05; c.fillStyle = seca ? hsl(34 + r() * 8, 28 + r() * 12, 20 + k * 9 + r() * 12) : hsl(74 + r() * 26, 24 + r() * 14, 17 + k * 10 + r() * 11); const w = 3.6; c.beginPath(); c.moveTo(m, y + w); c.quadraticCurveTo(m + s * l * 0.5, y - l * 0.22, ex, Math.max(6, ey)); c.quadraticCurveTo(m + s * l * 0.45, y - l * 0.36, m, y - w); c.fill(); } } } }, 19),
  /** Abanico de Washingtonia, verde y seco. */
  washi: () => dos((c, r, x0, S) => { const seca = x0 > 0, m = x0 + S / 2, y0 = S * 0.6; c.strokeStyle = seca ? '#6d5738' : '#7d7a42'; c.lineWidth = 11; c.beginPath(); c.moveTo(m, S); c.lineTo(m, y0); c.stroke();
    for (let k = 0; k < 2; k++) for (let i = 0; i < 38; i++) { const q = ((i + r() * 0.6) / 38 - 0.5) * 4.7, l = S * (0.44 + r() * 0.1) * (1 - 0.18 * Math.abs(q) / 2.4), a = q - Math.PI / 2, ex = m + Math.cos(a) * l, ey = y0 + Math.sin(a) * l + Math.abs(Math.sin(q)) * 22; c.fillStyle = seca ? hsl(33 + r() * 9, 26 + r() * 14, 20 + k * 8 + r() * 13) : hsl(78 + r() * 24, 27 + r() * 13, 18 + k * 9 + r() * 11); const nx = -Math.sin(a) * 13, ny = Math.cos(a) * 13, mx = m + Math.cos(a) * l * 0.55, my = y0 + Math.sin(a) * l * 0.55; c.beginPath(); c.moveTo(m, y0); c.lineTo(mx + nx, my + ny); c.lineTo(ex, ey); c.lineTo(mx - nx, my - ny); c.closePath(); c.fill(); } }, 20),
};

let mata; export const arbustoTexture = () => (mata ??= HOJAS.arbusto());

// ------------------------------------------------------------------ cortezas (repetibles; el alfa guarda la altura)
function ruido(rng, S) { return (nx, ny) => { const v = Float32Array.from({ length: nx * ny }, rng), f = (t) => t * t * (3 - 2 * t); return (x, y) => { const u = (x / S) * nx, w = (y / S) * ny, i = Math.floor(u), j = Math.floor(w), a = f(u - i), b = f(w - j), i1 = (i + 1) % nx, j1 = (j + 1) % ny; return (v[j * nx + i] * (1 - a) + v[j * nx + i1] * a) * (1 - b) + (v[j1 * nx + i] * (1 - a) + v[j1 * nx + i1] * a) * b; }; }; }
function corteza(px, seed) {
  const S = 256, N = ruido(mulberry32(seed), S), f = px(N, S), out = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const [r, g, b, h] = f(x, y), k = (y * S + x) * 4; out[k] = Math.max(0, Math.min(255, r)); out[k + 1] = Math.max(0, Math.min(255, g)); out[k + 2] = Math.max(0, Math.min(255, b)); out[k + 3] = Math.max(1, Math.min(255, h * 255)); }
  const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), paso = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, luz = (c, k, h) => [c[0] * k, c[1] * k, c[2] * k, h];
/** Surcos: grietas hondas donde el ruido cruza 0,5. */
const surcos = (nx, ny, claro, hondo, seed) => () => corteza((N) => { const a = N(nx, ny), b = N(nx * 2, ny * 2), g = N(64, 64), m = N(5, 5); return (x, y) => { const v = Math.abs(a(x, y) * 0.68 + b(x, y) * 0.32 - 0.5) * 2, h = paso(0.03, 0.34, v), c = mix(hondo, claro, h); return luz(c, 0.72 + 0.3 * m(x, y) + 0.24 * g(x, y), 0.12 + 0.72 * h + 0.16 * g(x, y)); }; }, seed);
export const CORTEZAS = {
  platano: () => corteza((N) => { const a = N(5, 4), b = N(13, 11), c = N(34, 30), g = N(80, 80), p = N(4, 5), q = N(12, 12); return (x, y) => { // placas que se desprenden: crema, gris verdoso y pardo
    const u = a(x, y) * 0.6 + b(x, y) * 0.28 + c(x, y) * 0.12, w = p(x, y) * 0.62 + q(x, y) * 0.38, cr = paso(0.53, 0.56, u), pa = paso(0.57, 0.6, w); let k = mix([134, 128, 106], [192, 184, 152], cr); k = mix(k, [97, 88, 68], pa * (1 - cr * 0.6)); const borde = Math.min(Math.abs(u - 0.545), Math.abs(w - 0.585)); return luz(k, (0.86 + 0.24 * g(x, y)) * (0.82 + 0.18 * paso(0, 0.02, borde)), 0.35 + 0.3 * (1 - cr) + 0.22 * pa + 0.08 * g(x, y)); }; }, 21),
  eucalipto: () => corteza((N) => { const a = N(9, 2), b = N(26, 3), c = N(5, 5), g = N(70, 30); return (x, y) => { const v = a(x, y) * 0.55 + b(x, y) * 0.45, t = paso(0.5, 0.62, v); return luz(mix([168, 157, 138], [122, 97, 78], t), 0.8 + 0.2 * c(x, y) + 0.14 * g(x, y), 0.4 + 0.35 * t + 0.1 * g(x, y)); }; }, 22),
  tipa: surcos(9, 6, [108, 94, 78], [38, 32, 27], 23), paraiso: surcos(15, 3, [122, 106, 88], [56, 44, 35], 24), pino: surcos(9, 6, [126, 98, 78], [66, 48, 38], 25), abeto: surcos(12, 7, [92, 76, 64], [40, 32, 28], 26),
  palma: () => corteza((N, S) => { const g = N(64, 64), m = N(6, 6); return (x, y) => { const f = 6, k = 8, v = (y / S) * k, j = Math.floor(v), u = (x / S) * f + (j % 2) * 0.5, a = Math.abs((u % 1) - 0.5) * 2, b = v % 1, h = paso(1, 0.55, a * 0.62 + Math.abs(b - 0.45) * 1.15); return luz(mix([52, 42, 32], [128, 110, 86], h), 0.7 + 0.28 * m(x, y) + 0.24 * g(x, y), 0.1 + 0.8 * h); }; }, 27),
  washi: () => corteza((N, S) => { const g = N(64, 64), m = N(7, 3), w = N(16, 16); return (x, y) => { const b = ((y / S) * 14 + w(x, y) * 0.35) % 1, h = paso(0, 0.28, b) * paso(1, 0.8, b); return luz(mix([92, 80, 66], [146, 132, 112], h), 0.72 + 0.26 * m(x, y) + 0.2 * g(x, y), 0.3 + 0.5 * h); }; }, 28),
};
