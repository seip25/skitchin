import * as THREE from 'three';
import { CURB_H, LAMP_SPACING, LAYER_NO_REFLECT } from '../config.js';
import { box, cyl, merge, part, rod } from '../utils/geometry.js';
import { hash } from '../utils/math.js';
import { SURF } from './shaders/surface.glsl.js';
import { bakeModel } from '../assets/bakeModel.js';
import { loadLods } from '../assets/AssetLoader.js';
import { whitePaint } from './CerroPuente.js';
import { PARKED, parkedMaterial } from '../entities/VehicleFactory.js';
import { canvasTexture, makeCanvas } from './ProceduralTextures.js';
import { arboleda, PORTE } from './arboles/Arboleda.js';
import { FRENTE } from './shaders/frentes.glsl.js';

/*
 * Carlos María Ramírez desde el puente de los Accesos hasta que la ruta dobla por Grecia: puente del Pantanoso, rotonda,
 * paseo comercial, terminal de ómnibus y las dos estaciones. Las posiciones salen de los edificios reales de data/cerro.json;
 * los nombres de comercios y las pintadas son inventados. Todo en (s, lat); `at` lo lleva al mundo.
 */
const FROM = 350, TO = 1240, MID = 800, EDGE = 14.9;
const CON = { color: 0xb1aca0, rough: 0.88, surf: SURF.concrete }, GREY = { color: 0x7d7b74, rough: 0.9, surf: SURF.concrete }, STEEL = { color: 0x4a5157, rough: 0.45, metal: 0.75 };
const GLASS = { color: 0x3c4a54, rough: 0.12, metal: 0.55, surf: SURF.metal }, WOOD = { color: 0x6e553c, rough: 0.9 }, RUST = { color: 0x8a5f48, rough: 0.72, metal: 0.35 };
const TONOS = [0xd8cfb8, 0xc7bca2, 0xc4a890, 0xe0d8c4, 0xb87a58, 0xa8b0a4, 0xd6d2c6, 0x9fb0b4]; // revoques de los comercios
const TERMINAL = 0.47; // la terminal está girada respecto de la avenida

/** Palmeras altas del tramo: rotonda, plaza y esquina del banco. [s, lat, escala, alto] */
export const PALMS = [[676, -37, 0.62, 1.35], [682, -42, 0.6, 1.5], [689, -38, 0.62, 1.4], [697, -45, 0.6, 1.3], [704, -40, 0.64, 1.45], [711, -47, 0.6, 1.4], [939.5, 14.9, 0.5, 1.4], [943, 18.5, 0.46, 1.15], [955, 14.9, 0.46, 0.95], [964, 14.9, 0.46, 0.9], [1005, 25, 0.56, 1.5], [530, -31, 0.55, 0.9], [516, 38, 0.6, 0.85]];
const I = Math.PI / 2, D = -Math.PI / 2; // mirar a la izquierda, a la derecha
/** Gente de la vereda (ver StreetLife). */
export const GENTE = [
  { k: 'robo', s: 771, lat: 13, yaw: 0.4, to: [777, 14.3] }, { k: 'robo', s: 838, lat: -13.2, yaw: D, to: [845, -14.4] }, { k: 'robo', s: 919, lat: 13, yaw: I, to: [925, 14.2] }, { k: 'robo', s: 1016, lat: 13.2, yaw: 0.3, to: [1023, 14.4] }, { k: 'robo', s: 1093, lat: 13, yaw: I, to: [1099, 14.3] },
  ...[[748.8, 14.2, I, 1], [756, 15.2, I, 0], [788.8, 14, I, 0], [790.6, 14.3, I, 1], [792.2, 13.7, 2.6, 0], [884.8, 13.9, I, 1], [887.2, 14.3, 2.4, 0], [972.5, 14.4, I, 1], [984, 14, 2.5, 0], [986.2, 14.6, I, 1], [989.5, 14.1, I, 0], [952, -14, D, 1], [1144.6, 14, I, 1], [1146.4, 14.3, 2.6, 0], [1148.2, 13.7, I, 0], [1149.8, 14.3, I, 1]].map(([s, lat, yaw, cel]) => ({ k: 'espera', s, lat, yaw, cel: !!cel })),
  ...[[694, 15.4, I], [868, -15.6, D], [912, 15.6, I], [931, 14.4, I], [1056, 14.2, I], [1082, 15.6, I]].map(([s, lat, yaw]) => ({ k: 'vende', s, lat, yaw })),
  ...[[708, 13, 22, 0], [824, -13, 20, 0], [893, 13.1, 14, 1], [1034, -13.1, 20, 1], [1104, 13.1, 12, 0], [1062, 13, 12, 1]].map(([s, lat, to, cel]) => ({ k: 'camina', s, lat, to, cel: !!cel })),
];
// Plátanos y tipas grandes. [s, lat, ancho, alto, tono]
const TREES = [[1033, 14.8, 1.0, 1.05, 1], [1051, 14.8, 1.15, 1.1, 1], [1068, 14.8, 1.05, 1.08, 1], [1096, -14.9, 1.25, 0.95, 0], [1106, 14.8, 1.2, 0.92, 0], [1116, -14.9, 1.25, 0.96, 0], [1012, 34, 1.3, 1.25, 1], [1026, 36, 1.2, 1.3, 1], [604, 24, 1.1, 1.05, 1], [626, 27, 0.95, 0.95, 1], [716, -24, 0.9, 0.85, 0], [738, -27, 1, 0.9, 1], [752, -21, 0.85, 0.85, 0], [770, -28, 1.05, 0.95, 0], [786, -22, 0.9, 0.9, 1], [800, -30, 1, 1, 0], [372, 30, 1.1, 1, 0], [398, 33, 0.95, 0.9, 0], [420, -34, 1.1, 0.95, 0], [560, -48, 1.15, 0.9, 0], [588, -40, 0.9, 0.8, 0], [546, 46, 1.2, 0.95, 0], [668, 42, 1, 0.95, 1]];

/** Saca de los datos lo que se modela aparte y los árboles genéricos que quedarían encima. */
export function avenidaCerro(R) {
  const gone = [[700, 746, 22, 64], [735, 752, 14, 20], [943, 969, 14, 50], [968, 994, 14, 42], [1006, 1075, 14, 32], [990, 1024, -34, -14], [1122, 1153, -33, -14]];
  R.buildings = R.buildings.filter((b) => !gone.some(([a, z, l, m]) => b.s > a && b.s < z && b.lat > l && b.lat < m && !(l === 22 && b.h < 12)));
  const bare = [[436, 502, 0], [640, 806, 0], [936, 1010, 0], [985, 1026, -1], [1026, 1112, 0], [1112, 1158, -1]];
  R.trees = R.trees.map((t, i) => { const s = ((R.treeFirst + i) * 650) / 109; return t && bare.some(([a, z, k]) => s > a && s < z && (!k || Math.sign(t) === k)) ? 0 : t; });
  R.palms = PALMS; R.avenida = true;
}

/** Atlas de carteles y pintadas: un solo lienzo, una sola llamada de dibujo. */
export class Atlas {
  constructor(size = 2048, units = 2620) { [this.c, this.x] = makeCanvas(size, size); this.x.scale(size / units, size / units); this.S = size = units; // se dibuja en unidades propias, algo más chicas que un píxel
    this.px = 4; this.py = 4; this.row = 0; this.x.fillStyle = '#888'; this.x.fillRect(0, 0, size, size); }
  add(w, h, draw) {
    if (this.px + w + 4 > this.S) { this.px = 4; this.py += this.row + 6; this.row = 0; }
    const { x, S, px, py } = this; if (py + h > S) throw new Error(`atlas lleno: ${py + h} de ${S}`);
    x.save(); x.beginPath(); x.rect(px, py, w, h); x.clip(); x.translate(px, py); draw(x, w, h); x.restore();
    this.px += w + 6; this.row = Math.max(this.row, h); return [(px + 1) / S, 1 - (py + h - 1) / S, (px + w - 1) / S, 1 - (py + 1) / S];
  }
  /** Cartel de texto: líneas [texto, tamaño relativo, color]. */
  text(w, h, bg, lines, { font = 'Arial Black, Arial', edge } = {}) {
    return this.add(w, h, (x) => {
      x.fillStyle = bg; x.fillRect(0, 0, w, h); if (edge) { x.strokeStyle = edge; x.lineWidth = Math.max(3, h * 0.05); x.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12); }
      x.textAlign = 'center'; x.textBaseline = 'middle'; const tot = lines.reduce((a, l) => a + l[1], 0); let y = (h * (1 - Math.min(1, tot) * 0.98)) / 2;
      for (const [t, k, col] of lines) { const lh = (h * 0.98 * k) / Math.max(1, tot); let px = lh * 0.86; do { x.font = `900 ${px}px ${font}`; px -= 1; } while (x.measureText(t).width > w * 0.92 && px > 6); x.fillStyle = col; x.fillText(t, w / 2, y + lh / 2 + px * 0.04); y += lh; }
    });
  }
  /** Pintada a mano sobre muro blanqueado. */
  mural(w, h, txt, seed, fill) {
    return this.add(w, h, (x) => {
      x.fillStyle = '#dcd8cc'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(${120 + hash(i, seed) * 60},${115 + hash(i, seed) * 50},100,${0.05 + hash(i, seed + 1) * 0.12})`; x.fillRect(hash(i, seed + 2) * w, hash(i, seed + 3) * h, 6 + hash(i, seed + 4) * 70, 2 + hash(i, seed + 5) * h * 0.3); }
      const n = txt.length, step = (w * 0.94) / n; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
      for (let i = 0; i < n; i++) { x.save(); x.translate(w * 0.03 + step * (i + 0.5), h * (0.53 + (hash(i, seed + 6) - 0.5) * 0.08)); x.rotate((hash(i, seed + 7) - 0.5) * 0.14); const px = Math.min(h * 0.92, step * 1.42); x.font = `900 ${px}px Impact, Arial Black`; x.lineWidth = px * 0.1; x.strokeStyle = '#17181c'; if (fill) { x.strokeText(txt[i], 0, 0); x.fillStyle = fill[i % fill.length]; } else x.fillStyle = '#17181c'; x.fillText(txt[i], 0, 0); x.restore(); }
      const g = x.createLinearGradient(0, h * 0.72, 0, h); g.addColorStop(0, 'rgba(70,64,50,0)'); g.addColorStop(1, 'rgba(70,64,50,.45)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    });
  }
}
/** Cartel plano que mira a +z, con su recorte del atlas. */
export function panel(w, h, uv, tilt = 0) { const g = new THREE.PlaneGeometry(w, h).toNonIndexed(), a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) > 0.5 ? uv[2] : uv[0], a.getY(i) > 0.5 ? uv[3] : uv[1]); return tilt ? g.rotateX(tilt) : g; }
export function mergeUV(gs) {
  const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const L = gs.map((x) => x.attributes[k]), out = new Float32Array(L.reduce((n, a) => n + a.array.length, 0)); let o = 0; for (const a of L) { out.set(a.array, o); o += a.array.length; } g.setAttribute(k, new THREE.BufferAttribute(out, L[0].itemSize)); } return g;
}

/** Modelo con pintura propia (ómnibus, taxi): el color de cada ranura queda en los vértices. */
export function dressed(l, pal) {
  const g = bakeModel(l.scene, { slots: { bus_body: 1, paint_accent: 2, paint_stripe: 3, paint: 1, paint_roof: 2 }, ...PARKED }).geometry, c = g.attributes.color, f = g.attributes.aSurf, t = pal.map((x) => new THREE.Color(x));
  for (let i = 0; i < c.count; i++) { const k = f.getY(i); if (k && k < 90) { c.setXYZ(i, c.getX(i) * t[k - 1].r, c.getY(i) * t[k - 1].g, c.getZ(i) * t[k - 1].b); f.setY(i, 0); } } return g;
}

export class CerroAvenida {
  constructor(city) { this.city = city; this.meshes = []; this.lods = Promise.all(['bus', 'taxi', 'sedan', 'pickup', 'truck'].map((k) => loadLods(k))); }

  build(R) {
    const C = this.city, P = C.path, v = new THREE.Vector3(), first = C.temp.length; this.R = R; this.solid = []; this.flat = []; this.on = true;
    const at = this.at = (g, s, lat, y = 0, yaw = 0) => { P.toWorld(s, lat, y, v); return g.rotateY(-P.heading(s) + yaw).translate(v.x, v.y, v.z); };
    this.put = (parts, s, lat, y = 0, yaw = 0) => this.solid.push([s, at(merge(parts), s, lat, y, yaw)]);
    this.sign = (w, h, uv, s, lat, y, yaw = 0, off = [0, 0, 0]) => this.flat.push(at(panel(w, h, uv).translate(...off), s, lat, y, yaw));
    if (!this.atlas) this._art();
    this._ground(P, v); this._edges(); this._roundabout(P, v); this._paseo(); this._shops(R); this._terminal(); this._stations(); this._corner(); this._feria(); this._posts(P, v); this._trees(P, v);
    // piezas fijas en tres tramos, para no dibujar el que queda atrás
    for (const [a, z] of [[0, 700], [700, 940], [940, 9999]]) { const g = this.solid.filter(([s]) => s >= a && s < z).map((x) => x[1]); if (!g.length) continue; const m = C._add(merge(g), C.pbr, { cast: true }); m.receiveShadow = true; m.frustumCulled = true; m.geometry.computeBoundingSphere(); m.geometry.boundingSphere.radius += 25; }
    C._add(mergeUV(this.flat), this.signMat).receiveShadow = true;
    this.meshes = C.temp.slice(first); this.solid = this.flat = null; P.toWorld(MID, 0, 0, this.center = new THREE.Vector3());
    this._vehicles();
  }
  _inst(geo, mat, n) { const m = this.city.puente._inst(geo, mat, n); return m; }

  /** Dibuja el atlas una sola vez. */
  _art() {
    const A = new Atlas(), T = (...a) => A.text(...a), Y = '#f6c21c', B = '#173f8f', W = '#ffffff', U = this.atlas = {};
    U.m1 = A.mural(980, 104, 'EL CERRO VIVE Y LUCHA', 11); U.m2 = A.mural(980, 104, 'AGUANTE LA VILLA', 23, ['#4fa3dc', '#ffffff']); U.m3 = A.mural(980, 104, 'CERRO QUERIDO · CERRO QUERIDO', 37, ['#c8362c', '#2c62b4', '#e0a524']); U.m4 = A.mural(980, 104, 'MI BARRIO, MI FORTALEZA', 41);
    U.m5 = A.mural(620, 104, 'ARRIBA EL BARRIO', 53, ['#d2392e', '#2c62b4']); U.m6 = A.mural(620, 104, 'LA CURVA PRESENTE', 61, ['#2f8a4c', '#f0b920']);
    U.store = T(900, 190, '#1c49ad', [['FERRETERÍA INDUSTRIAL', 0.6, W], ['Un mundo de herramientas', 0.36, Y]]); U.storeF = A.add(190, 190, (x, w, h) => { x.fillStyle = Y; x.fillRect(0, 0, w, h); x.fillStyle = B; x.beginPath(); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, r = i % 2 ? 62 : 84; x.lineTo(95 + Math.cos(a) * r, 95 + Math.sin(a) * r); } x.fill(); x.fillStyle = Y; x.beginPath(); x.arc(95, 95, 30, 0, 7); x.fill(); });
    U.paseo = A.add(620, 200, (x, w, h) => { x.fillStyle = '#d6d8d8'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(90,96,100,.16)'; for (let i = 0; i < w; i += 14) x.fillRect(i, 0, 5, h); x.fillStyle = '#1d1f22'; x.beginPath(); x.moveTo(30, 172); x.lineTo(110, 34); x.lineTo(190, 172); x.fill(); x.fillStyle = '#c4302b'; x.beginPath(); x.moveTo(112, 34); x.lineTo(152, 58); x.lineTo(112, 82); x.fill(); x.fillStyle = '#1d1f22'; x.font = '900 78px Arial Black, Arial'; x.textBaseline = 'middle'; x.fillText('PASEO', 214, 68); x.font = '900 57px Arial Black, Arial'; x.fillText('DE LA VILLA', 214, 142, 392); });
    U.phone = A.add(760, 180, (x, w, h) => { const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#0f3f9e'); g.addColorStop(1, '#1f74cf'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = '#e2261f'; x.fillRect(0, 0, w, 58); x.fillStyle = W; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 42px Arial Black'; x.fillText('SERVICIO TÉCNICO', w / 2, 31); x.font = '900 48px Arial'; x.fillText('CELULARES · FUNDAS · CHIPS', w / 2, 116, w * 0.9); });
    U.taxi = T(300, 100, '#7c2420', [['TAXI', 0.68, '#f3ead6'], ['PARADA DEL CERRO', 0.28, '#f3ead6']], { edge: '#f3ead6' }); U.taxiV = A.add(70, 300, (x, w, h) => { x.fillStyle = '#7c2420'; x.fillRect(0, 0, w, h); x.fillStyle = '#f3ead6'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 54px Arial Black'; [...'TAXI'].forEach((c, i) => x.fillText(c, w / 2, 42 + i * 72)); });
    U.totem = A.add(150, 420, (x, w, h) => { x.fillStyle = '#c1201f'; x.fillRect(0, 0, w, h); ['PASEO', 'SÚPER', 'CALZADOS', 'ÓPTICA', 'JUGUETES', 'HELADOS', 'FARMACIA'].forEach((t, i) => { x.fillStyle = ['#c1201f', '#f1efe8', '#22262c', '#f2b91d', '#f1efe8', '#22262c', '#1d8a57'][i]; x.fillRect(8, 8 + i * 58, w - 16, 52); x.fillStyle = [W, '#c1201f', W, '#22262c', '#1c49ad', '#f2b91d', W][i]; x.font = '900 24px Arial Black, Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, w / 2, 35 + i * 58, w - 24); }); });
    U.bank = T(420, 90, '#173a86', [['BANCO DEL BARRIO', 1, Y]]); U.atm = T(300, 80, '#f4f4f0', [['CAJERO 24 H', 1, '#173a86']]);
    U.bus = T(560, 84, '#1f5fb0', [['TERMINAL DEL CERRO', 1, W]]); U.map = A.add(120, 190, (x, w, h) => { x.fillStyle = '#eef0ee'; x.fillRect(0, 0, w, h); x.lineWidth = 5; ['#c8362c', '#2c62b4', '#2f8a4c', '#e0a524'].forEach((c, i) => { x.strokeStyle = c; x.beginPath(); x.moveTo(8, 40 + i * 32); x.lineTo(44, 60 + i * 22); x.lineTo(80, 44 + i * 36); x.lineTo(114, 70 + i * 26); x.stroke(); }); x.fillStyle = '#1f5fb0'; x.fillRect(0, 0, w, 24); });
    U.fuel1 = T(700, 72, '#f3f3f0', [['ESTACIÓN DE SERVICIO', 0.8, '#c4271f']], { edge: '#c4271f' }); U.fuel2 = T(700, 72, '#16357c', [['COMBUSTIBLES · LUBRICANTES', 0.8, Y]]);
    U.tot1 = A.add(150, 360, (x, w, h) => { x.fillStyle = '#f3f3f0'; x.fillRect(0, 0, w, h); x.fillStyle = '#c4271f'; x.beginPath(); x.arc(w / 2, 74, 56, 0, 7); x.fill(); x.fillStyle = W; x.beginPath(); x.moveTo(75, 30); x.quadraticCurveTo(108, 80, 75, 112); x.quadraticCurveTo(42, 80, 75, 30); x.fill(); this._prices(x, w, 150, '#22262c'); });
    U.tot2 = A.add(150, 360, (x, w, h) => { x.fillStyle = '#16357c'; x.fillRect(0, 0, w, h); x.fillStyle = Y; x.beginPath(); x.moveTo(75, 18); x.quadraticCurveTo(122, 84, 75, 126); x.quadraticCurveTo(28, 84, 75, 18); x.fill(); this._prices(x, w, 150, '#f4f4f0'); });
    U.toys = T(1000, 76, '#d8d2c4', [['BAZAR  ·  JUGUETERÍA  ·  FERRETERÍA  ·  TIENDA  ·  CALZADO', 0.72, '#4b4438']], { font: 'Arial' }); U.toyWin = this._window(A, 420, 170); U.win2 = this._window(A, 420, 170, 1); U.win3 = this._window(A, 420, 170, 2);
    U.meat = T(560, 120, '#2a4fa3', [['CARNICERÍA · FIAMBRERÍA', 0.72, W]], { edge: '#8fb4ec' }); U.bazar = T(560, 130, '#a6ca3e', [['BAZAR LA ESQUINA', 0.62, '#b0231d'], ['más de 80 años en el barrio', 0.3, '#2b2f22']]); U.bread = T(560, 80, '#23262b', [['PANADERÍA LA VUELTA', 0.9, '#e9d9b4']]);
    U.green1 = T(430, 120, '#0d5a34', [['VILLA DEL CERRO  ↑', 0.5, W], ['GRECIA · RAMBLA', 0.38, W]], { font: 'Arial', edge: W }); U.arrow = A.add(200, 70, (x, w, h) => { x.fillStyle = '#16181b'; x.fillRect(0, 0, w, h); x.fillStyle = W; x.beginPath(); x.moveTo(14, 35); x.lineTo(62, 8); x.lineTo(62, 24); x.lineTo(186, 24); x.lineTo(186, 46); x.lineTo(62, 46); x.lineTo(62, 62); x.fill(); });
    U.no = A.add(120, 120, (x) => { x.fillStyle = '#c21f1b'; x.fillRect(0, 0, 120, 120); x.fillStyle = W; x.fillRect(16, 46, 88, 28); }); U.chev = A.add(110, 130, (x, w, h) => { x.fillStyle = '#15171a'; x.fillRect(0, 0, w, h); x.fillStyle = '#f2b705'; x.beginPath(); x.moveTo(20, 14); x.lineTo(58, 14); x.lineTo(94, 65); x.lineTo(58, 116); x.lineTo(20, 116); x.lineTo(56, 65); x.fill(); });
    U.yield = A.add(150, 130, (x, w, h) => { x.fillStyle = '#c21f1b'; x.fillRect(0, 0, w, h); x.fillStyle = '#f4f4f0'; x.beginPath(); x.moveTo(20, 14); x.lineTo(130, 14); x.lineTo(75, 108); x.fill(); x.fillStyle = '#17181c'; x.font = '900 17px Arial'; x.textAlign = 'center'; x.fillText('CEDA EL', 75, 38); x.fillText('PASO', 75, 58); });
    U.court = A.add(900, 260, (x, w, h) => { x.fillStyle = '#a99c80'; x.fillRect(0, 0, w, h); x.fillStyle = '#2f6fd0'; x.beginPath(); x.moveTo(40, 30); x.lineTo(420, 10); x.lineTo(560, 250); x.lineTo(150, 250); x.fill(); x.beginPath(); x.ellipse(730, 120, 140, 90, 0.1, 0, 7); x.fill(); x.fillStyle = '#d4552e'; x.beginPath(); x.arc(470, 80, 66, 0, 7); x.fill(); x.fillStyle = '#efb42a'; x.fillRect(590, 190, 210, 40); x.strokeStyle = '#eef0ee'; x.lineWidth = 6; x.strokeRect(120, 60, 250, 150); x.beginPath(); x.arc(245, 135, 42, 0, 7); x.stroke(); x.strokeStyle = 'rgba(60,54,40,.5)'; x.lineWidth = 2; for (let i = 0; i < 7; i++) { x.beginPath(); x.moveTo(i * 130, 0); x.lineTo(i * 130 + 40, h); x.stroke(); } });
    U.names = {}; const pal = [['#15356f', W], ['#8e231f', '#f6e7c8'], ['#1f6b43', W], ['#e0a21a', '#23262b'], ['#24272c', '#f2b91d'], ['#e9e4d6', '#8e231f'], ['#2b7fb8', W], ['#6d2f73', W]];
    ['KIOSCO', 'ALMACÉN', 'FARMACIA', 'ÓPTICA', 'LIBRERÍA', 'TIENDA', 'COBRANZAS', 'BATERÍAS', 'ROTISERÍA', 'FRUTERÍA', 'PIZZERÍA', 'VETERINARIA', 'QUINIELA', 'ZAPATERÍA', 'PELUQUERÍA', 'HELADERÍA'].forEach((n, i) => { const [bg, fg] = pal[i % 8]; U.names[n] = T(380, 84, bg, [[n, 0.82, fg]]); });
    U.shut = A.add(300, 180, (x, w, h) => { x.fillStyle = '#7d8286'; x.fillRect(0, 0, w, h); for (let i = 0; i < h; i += 9) { x.fillStyle = i % 18 ? '#8d9296' : '#666b6f'; x.fillRect(0, i, w, 5); } x.strokeStyle = '#3f9a4e'; x.lineWidth = 11; x.lineCap = 'round'; x.beginPath(); x.moveTo(30, 130); x.bezierCurveTo(50, 40, 90, 60, 80, 120); x.bezierCurveTo(100, 40, 150, 50, 140, 125); x.moveTo(170, 60); x.bezierCurveTo(230, 40, 230, 120, 170, 122); x.lineTo(250, 124); x.stroke(); });
    const map = canvasTexture(A.c, { srgb: true, repeat: false }); map.anisotropy = 8; this.signMat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.62, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
  _prices(x, w, y, col) { x.fillStyle = col; x.font = '900 25px Arial'; x.textBaseline = 'middle'; x.textAlign = 'left'; ['SÚPER', 'PREMIUM', 'GASOIL'].forEach((t, i) => { x.font = '800 20px Arial'; x.fillText(t, 12, y + 20 + i * 66); x.font = '900 32px Arial'; x.fillText(['76,9', '79,4', '50,1'][i], 40, y + 50 + i * 66); }); }
  /** Vidriera: interior en penumbra con estantes, mercadería, puerta y el reflejo de la calle. */
  _window(A, W, H, soft = 0) {
    return A.add(W, H, (x) => {
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#4a463c'); g.addColorStop(0.25, '#2b2a27'); g.addColorStop(1, '#17181a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      const door = W * 0.62, dw = 62;
      for (let r = 0; r < 3; r++) { const y = H * (0.42 + r * 0.24); let i = 0, u = 6; while (u < W - 10) { const k = soft * 40 + r * 50 + i++, w = 9 + hash(k, 301) * 24, h = 9 + hash(k, 302) * H * 0.17; if (hash(k, 303) < 0.82) { x.fillStyle = `hsl(${hash(k, 304) < 0.6 ? 20 + hash(k, 305) * 35 : hash(k, 305) * 360} ${12 + hash(k, 306) * 34}% ${24 + hash(k, 307) * 30}%)`; if (hash(k, 308) < 0.3) { x.beginPath(); x.arc(u + w / 2, y - w * 0.45, w * 0.45, 0, 7); x.fill(); } else x.fillRect(u, y - h, w, h); } u += w + 3 + hash(k, 309) * 8; } x.fillStyle = '#5a5244'; x.fillRect(0, y, W, 3); }
      x.fillStyle = '#26292b'; x.fillRect(door, H * 0.06, dw, H); x.fillStyle = '#39424a'; x.fillRect(door + 7, H * 0.12, dw - 14, H * 0.8); x.fillStyle = '#c9c2ae'; x.fillRect(door + dw - 15, H * 0.5, 4, 16);
      x.fillStyle = '#d8d2bf'; x.fillRect(16, H * 0.1, 46, 30); x.fillStyle = '#b0302a'; x.fillRect(20, H * 0.1 + 6, 38, 7); x.fillStyle = '#d9b43a'; x.fillRect(W * 0.38, H * 0.13, 38, 26);
      const s = x.createLinearGradient(0, 0, W, H); for (const [p, a] of [[0, 0.2], [0.24, 0.05], [0.26, 0.2], [0.42, 0.16], [0.44, 0.03], [0.75, 0.05], [0.78, 0.18], [1, 0.1]]) s.addColorStop(p, `rgba(190,205,215,${a})`); x.fillStyle = s; x.fillRect(0, 0, W, H);
      x.fillStyle = '#8d8a80'; for (const u of [0, W * 0.31, W * 0.61, W - 5]) x.fillRect(u, 0, 5, H); x.fillRect(0, 0, W, 5); x.fillStyle = '#6a655a'; x.fillRect(0, H - 12, door, 12);
    });
  }

  // ------------------------------------------------------------------ suelo
  _ground(P, v) {
    const pos = [], col = [], idx = [], c = new THREE.Color(), grass = [new THREE.Color(0x4f6a30), new THREE.Color(0x68723c)], marsh = [new THREE.Color(0x4d6330), new THREE.Color(0x726c42)], slab = [new THREE.Color(0x716d63), new THREE.Color(0x605c53)], dirt = [new THREE.Color(0x74674d), new THREE.Color(0x5f683c)];
    const patch = (s0, s1, l0, l1, [a, b], y, seed) => { const ns = Math.max(1, Math.round((s1 - s0) / 6)), nl = Math.max(1, Math.round(Math.abs(l1 - l0) / 8)), o = pos.length / 3; for (let i = 0; i <= ns; i++) for (let j = 0; j <= nl; j++) { P.toWorld(s0 + ((s1 - s0) * i) / ns, l0 + ((l1 - l0) * j) / nl, y, v); pos.push(v.x, v.y, v.z); c.copy(a).lerp(b, hash(i * 53 + j, seed)).toArray(col, col.length); if (i && j) { const k = o + i * (nl + 1) + j; idx.push(...(l1 > l0 ? [k - nl - 2, k - nl - 1, k - 1, k - nl - 1, k, k - 1] : [k - nl - 2, k - 1, k - nl - 1, k - nl - 1, k - 1, k])); } } };
    patch(348, 442, 15.3, 21, grass, 0.07, 1); patch(348, 440, 26, 40, dirt, 0.03, 2); patch(348, 447, -15.3, -150, marsh, 0.05, 3); patch(494, 640, -15.3, -95, marsh, 0.05, 4); patch(494, 690, 15.3, 100, marsh, 0.05, 5);
    patch(690, 806, 15.3, 27, slab, 0.09, 6); patch(746, 806, 27, 44, slab, 0.06, 7); patch(936, 1006, 15.3, 62, slab, 0.09, 8); patch(1000, 1080, 28, 40, grass, 0.05, 9); patch(989, 1025, -15.3, -36, slab, 0.09, 10); patch(1121, 1154, -15.3, -33, slab, 0.09, 11); patch(1080, 1160, 15.3, 20, slab, 0.09, 12);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx);
    this.city._add(g, this.city.floor, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
    const w = [], wi = []; for (const [k, a, z] of [[-1, 448, 493], [1, 446, 482]]) for (let s = a; s <= z; s += 3) for (const l of [15.4, 27]) { P.toWorld(s, k * l, 0.03, v); w.push(v.x, v.y, v.z); const n = w.length / 3; if (l > 20 && s > a) wi.push(n - 4, n - 3, n - 2, n - 3, n - 1, n - 2); } // el Pantanoso llega hasta el puente
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(w, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(w.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); q.setIndex(wi); this.city._add(q, this.city.water, { layer: LAYER_NO_REFLECT });
    this.flat.push(this.at(panel(13, 44, this.atlas.court).rotateX(-Math.PI / 2), 592, 27, 0.17));
  }

  // ------------------------------------------------------------------ guardarraíles y parapetos pintados
  _edges() {
    const rail = (a, z, side, o) => { for (let s = a; s < z; s += 4) this.put([box(0.07, 0.3, 4.06, { ...o, pos: [0, 0.62, 0] }), box(0.1, 0.05, 4.06, { ...o, pos: [-side * 0.02, 0.62, 0] }), box(0.12, 0.7, 0.14, { ...GREY, pos: [side * 0.08, 0.33, 0] })], s + 2, side * EDGE, CURB_H - 0.02); };
    const zinc = { color: 0x9ba1a4, rough: 0.5, metal: 0.6 }; rail(352, 434, 1, zinc); rail(352, 434, -1, RUST); rail(502, 574, 1, RUST); rail(502, 560, -1, RUST); rail(574, 640, 1, zinc);
    const mur = [['m1', 'm2'], ['m4', 'm3']]; // parapetos del Pantanoso, blanqueados y pintados por dentro
    [1, -1].forEach((k, j) => {
      for (let s = 440; s < 496; s += 4) this.put([box(0.34, 1.2, 4.05, { color: 0xc9c5b9, rough: 0.9, surf: SURF.concrete, pos: [0, 0.6, 0] }), box(0.46, 0.1, 4.05, { ...CON, pos: [0, 1.22, 0] })], s + 2, k * EDGE, CURB_H - 0.03);
      for (const [q, s] of [[-1, 438], [1, 498]]) this.put([part(new THREE.CylinderGeometry(1.2, 1.2, 0.34, 3, 1, false).rotateZ(Math.PI / 2).rotateX(Math.PI / 6), { color: 0xc9c5b9, rough: 0.9, scale: [1, 0.7, 1.4], pos: [0, 0.25, q * 0.2] })], s, k * EDGE, 0);
      mur[j].forEach((m, i) => { for (let n = 0; n < 7; n++) { const uv = this.atlas[m], a = uv[0] + ((uv[2] - uv[0]) * n) / 7, b = uv[0] + ((uv[2] - uv[0]) * (n + 1)) / 7, c = 442 + i * 27 + (k > 0 ? 6 - n : n) * 3.75 + 1.9; this.sign(3.76, 1.12, [a, uv[1], b, uv[3]], c, k * (EDGE - 0.19), CURB_H + 0.6, k > 0 ? -Math.PI / 2 : Math.PI / 2); } });
    });
    // muro de chacra con pintadas al bajar el puente
    for (let i = 0; i < 16; i++) this.put([box(0.2, 1.9, 3.9, { ...(i % 3 ? CON : GREY), pos: [0, 0.95, 0] }), box(0.3, 2.1, 0.3, { ...GREY, pos: [0, 1.05, 2] })], 356 + i * 4, 27.5, 0);
    this.sign(9, 1.5, this.atlas.m5, 372, 27.35, 1.05, -Math.PI / 2); this.sign(9, 1.5, this.atlas.m6, 398, 27.35, 1.05, -Math.PI / 2);
  }

  // ------------------------------------------------------------------ rotonda
  _roundabout(P, v) {
    const cs = 664, cl = -15.3, r = 13, n = 22, isl = []; // medio óvalo contra la avenida: el resto lo ocupa la calzada ancha del juego
    for (let i = 0; i < n; i++) { const a = Math.PI + ((i + 0.5) / n) * Math.PI, s = cs - Math.cos(a) * r, l = cl + Math.sin(a) * r; this.put([box(0.36, 0.34, (Math.PI * r) / n + 0.08, { color: i % 2 ? 0xd9d3c0 : 0x1d1e20, rough: 0.85, pos: [0, 0.1, 0] })], s, l, 0.12, Math.atan2(Math.cos(a), -Math.sin(a))); }
    const pts = []; for (let i = 0; i <= 28; i++) { const a = Math.PI + (i / 28) * Math.PI; pts.push([cs - Math.cos(a) * r, cl + Math.sin(a) * r]); }
    for (let i = 1; i < pts.length; i++) isl.push([cs, cl - 0.2], pts[i - 1], pts[i]);
    const pos = [], col = [], c = new THREE.Color(); for (const [s, l] of isl) { P.toWorld(s, l, 0.2, v); pos.push(v.x, v.y, v.z); c.set(0x55703a).multiplyScalar(0.9 + hash(pos.length, 3) * 0.2).toArray(col, col.length); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); this.city._add(g, this.city.floor, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
    const post = (h) => cyl(0.045, 0.05, h, 8, { ...STEEL, pos: [0, h / 2, -0.04] });
    for (const [s, l] of [[652.6, -16.4], [656, -22.5]]) { this.put([post(1.6), box(0.84, 0.98, 0.05, { ...STEEL, pos: [0, 1.35, -0.04] })], s, l, 0.15); this.sign(0.8, 0.94, this.atlas.chev, s, l, 1.5); }
    this.put([box(2.6, 1.5, 0.5, { ...CON, pos: [0, 0.75, 0] }), box(3.1, 0.25, 0.9, { ...GREY, pos: [0, 0.12, 0] })], 668, -23, 0.15); this.sign(2.3, 0.62, this.atlas.green1, 668, -23, 1.15, 0, [0, 0, 0.27]);
    this.put([post(3.2), box(1.1, 0.96, 0.04, { ...STEEL, pos: [0, 2.8, -0.04] })], 645, 14.3, CURB_H); this.sign(1.1, 0.95, this.atlas.yield, 645, 14.3, CURB_H + 2.8);
    // contramano y flechas en las esquinas de la mano única
    for (const s of [696, 872, 940.5, 996, 1095]) for (const k of [1, -1]) { if (k > 0 && s === 940.5) continue; this.put([post(3), box(0.98, 0.36, 0.04, { ...STEEL, pos: [0, 2.75, -0.03] })], s, k * 14.5, CURB_H); this.sign(0.95, 0.33, this.atlas.arrow, s, k * 14.5, CURB_H + 2.75, k > 0 ? -Math.PI / 2 : Math.PI / 2, [0, 0, 0.07]); }
    this.put([post(2.9), box(0.72, 0.72, 0.04, { ...STEEL, pos: [0, 2.5, 0] })], 1158, -14.4, CURB_H); this.sign(0.7, 0.7, this.atlas.no, 1158, -14.4, CURB_H + 2.5, Math.PI, [0, 0, 0.05]);
  }

  // ------------------------------------------------------------------ paseo comercial y parada de taxis
  _paseo() {
    const U = this.atlas, yaw = -0.77, white = { color: 0xc6cac9, rough: 0.6, metal: 0.15 }, blue = { color: 0x1c49ad, rough: 0.5 }, yel = { color: 0xe9b61a, rough: 0.55 }, W = 24, D = 40.5, z = D / 2, x = -W / 2, p = [box(W, 9, D, { ...white, pos: [0, 4.5, 0] }), box(W + 0.5, 0.5, D + 0.5, { ...yel, pos: [0, 9.1, 0] })];
    p.push(box(W + 0.1, 3.1, 0.3, { ...blue, pos: [0, 7, z] }), box(0.3, 3.1, 17, { ...blue, pos: [x, 7, z - 8.5] }), box(W + 0.2, 0.9, 1.6, { ...blue, pos: [0, 4.6, z + 0.7] }), box(1.6, 0.9, 17, { ...blue, pos: [x - 0.7, 4.6, z - 8.5] }));
    for (let i = 0; i < 6; i++) p.push(box(3.3, 3.3, 0.12, { ...GLASS, ...(i % 3 === 1 && { color: 0x8c4a22 }), pos: [-9.8 + i * 3.92, 1.9, z + 0.04] })); for (let i = 0; i < 4; i++) p.push(box(0.12, 3.3, 3.4, { ...GLASS, pos: [x - 0.04, 1.9, z - 2.3 - i * 4] }));
    for (let i = 0; i < 12; i++) p.push(box(0.1, 8.2, 0.3, { ...white, color: 0xaeb4b4, pos: [x - 0.05, 4.4, z - 18.5 - i * 1.8] }));
    this.put(p, 722, 37, 0, yaw); this.sign(16.5, 2.7, U.store, 722, 37, 7.05, yaw, [2.6, 0, z + 0.18]); this.sign(3.4, 3.4, U.storeF, 722, 37, 7.1, yaw, [-9.2, 0, z + 0.2]);
    this.flat.push(this.at(panel(11.5, 3.7, U.paseo).rotateY(-Math.PI / 2).translate(x - 0.14, 6.6, z - 25), 722, 37, 0, yaw));
    // reja baja del estacionamiento y banderas del súper
    for (let s = 746; s < 798; s += 4) this.put([box(0.24, 0.6, 4, { ...GREY, pos: [0, 0.3, 0] }), box(0.05, 0.05, 4, { ...STEEL, pos: [0, 1.65, 0] }), ...[0, 1, 2, 3, 4].map((i) => box(0.035, 1.1, 0.035, { ...STEEL, pos: [0, 1.1, -1.6 + i * 0.8] }))], s + 2, 19.6, 0.08);
    for (let i = 0; i < 5; i++) this.put([cyl(0.04, 0.05, 6.4, 6, { ...STEEL, pos: [0, 3.2, 0] }), box(0.95, 2.7, 0.03, { color: i % 2 ? 0xe9e6df : 0xc3201e, rough: 0.8, pos: [0.5, 4.8, 0] }), box(0.7, 0.4, 0.05, { color: i % 2 ? 0xc3201e : 0xe9e6df, rough: 0.8, pos: [0.5, 5, 0] })], 756 + i * 9, 20.4, 0.06);
    this.put([box(2.5, 7.3, 0.34, { color: 0xa31b1a, rough: 0.5, pos: [0, 5, 0] }), box(0.3, 1.6, 0.3, { ...STEEL, pos: [-0.8, 0.8, 0] }), box(0.3, 1.6, 0.3, { ...STEEL, pos: [0.8, 0.8, 0] })], 801, 17.2, 0.08); this.sign(2.4, 7, U.totem, 801, 17.2, 5.05, 0, [0, 0, 0.19]);
    // garita de la parada de taxis: ladrillo rojo, techo de tejas y ventanal
    const red = { color: 0x9a352b, rough: 0.85, surf: SURF.concrete }, tile = { color: 0xa9482f, rough: 0.8 }, t = [box(3, 1.15, 9.4, { ...red, pos: [0, 0.57, 0] }), box(2.8, 1.5, 9.2, { ...GLASS, pos: [0, 1.9, 0] }), box(3.1, 0.35, 9.5, { ...red, color: 0xb8412f, pos: [0, 2.8, 0] }), box(4.6, 0.12, 10.4, { ...tile, rot: [0, 0, 0.12], pos: [-0.5, 3, 0] })];
    for (let i = 0; i < 8; i++) t.push(box(0.1, 1.55, 0.09, { ...red, pos: [-1.43, 1.9, -4.5 + i * 1.28] })); for (let i = 0; i < 17; i++) t.push(box(4.6, 0.1, 0.14, { ...tile, color: 0x8b3a26, rot: [0, 0, 0.12], pos: [-0.5, 3.09, -5 + i * 0.63] }));
    t.push(box(0.12, 1.15, 3.3, { color: 0x5f1c19, pos: [-0.6, 3.95, 0] }), box(0.9, 2.05, 0.08, { color: 0x4f6f7c, rough: 0.6, pos: [-1.1, 1.05, 4.72] }));
    this.put(t, 744, 17.2, 0.08); this.sign(3.2, 1.07, U.taxi, 744, 17.2, 4.03, -Math.PI / 2, [0, 0, 0.7]); this.sign(3.2, 1.07, U.taxi, 744, 17.2, 4.03, 0, [-0.6, 0.02, 1.8]);
    this.put([box(0.1, 1.1, 0.1, { ...STEEL, pos: [0, 0.5, 0] }), box(0.62, 2.45, 0.08, { color: 0x5f1c19, pos: [0, 2.2, 0] })], 752.5, 14.5, CURB_H); this.sign(0.55, 2.35, U.taxiV, 752.5, 14.5, CURB_H + 2.2, 0, [0, 0, 0.05]);
    // pórtico verde de destinos
    this.put([cyl(0.1, 0.13, 6.6, 8, { ...STEEL, pos: [0, 3.3, 0] }), box(6.4, 0.12, 0.12, { ...STEEL, pos: [-3.1, 6.5, 0] }), box(4.4, 1.3, 0.06, { ...STEEL, pos: [-4.2, 5.7, -0.02] })], 822, 14.6, CURB_H); this.sign(4.3, 1.2, U.green1, 822, 14.6, 5.84, 0, [-4.2, 0, 0.03]);
  }

  // ------------------------------------------------------------------ comercios sobre las casas reales
  /** Frente de la casa real más cercana a la vereda en s: { lat, h, d, s } */
  _front(R, s, side) { let b = null; for (const q of R.buildings) if (Math.sign(q.lat) === side && Math.abs(q.s - s) < q.d / 2 + 0.5 && Math.abs(q.yaw) < 0.2) { const f = Math.abs(q.lat) - q.w / 2; if (f > 13.5 && f < 27 && (!b || f < b.lat)) b = { lat: f, h: q.h, d: q.d, s: q.s, w: q.w, yaw: q.yaw, n: q.n }; } return b; }
  /** Centro de la cara que da a la vereda, con el giro propio de la casa: { s, l, yaw }. */
  _cara(f, k) { return { s: f.s + k * (f.w / 2) * Math.sin(f.yaw), l: k * (f.lat + (f.w / 2) * (1 - Math.cos(f.yaw))), yaw: -f.yaw }; }
  _shops(R) {
    const U = this.atlas, yawOf = (k) => (k > 0 ? -Math.PI / 2 : Math.PI / 2);
    const shop = (s, k, uv, { win, awn, w: ww } = {}) => {
      const f = this._front(R, s, k); if (!f) return; const w = Math.min(ww ?? 6.5, f.d - 0.6), h = 1.05, y = Math.min(f.h - 0.75, 3.7), c = this._cara(f, k), l = c.l; f.s = c.s;
      this.city.frentes.vestir(f.n, { tipo: win ? FRENTE.local : FRENTE.cortina, tono: TONOS[Math.floor(hash(f.n, 615) * TONOS.length)] });
      this.put([box(0.16, h + 0.12, w + 0.12, { ...STEEL, color: 0x2a2e32, pos: [0, y, 0] })], f.s, l, 0, c.yaw); this.sign(w, h, uv, f.s, l, y, yawOf(k) + c.yaw, [0, 0, 0.1]);
      if (!win) this.sign(Math.min(w * 0.6, 5), Math.min(2.5, y - 0.75), U.shut, f.s, l, Math.min(2.5, y - 0.75) / 2 + 0.2, yawOf(k) + c.yaw, [k * f.d * -0.14, 0, 0.03]);
      if (awn) { const p = []; for (let i = 0; i < 8; i++) p.push(box(1.5, 0.05, w / 8, { color: i % 2 ? 0xe4dfd2 : awn, rough: 0.85, rot: [0, 0, k * -0.28], pos: [-k * 0.75, y - 0.85, (i - 3.5) * (w / 8)] })); this.put(p, f.s, l, 0, c.yaw); }
    };
    const N = U.names; this.sign(14, 3.3, U.phone, 814, -15.7, 2.1, Math.PI / 2, [0, 0, 0.16]); this.put([box(0.24, 3.8, 14.4, { color: 0x15408e, rough: 0.8, pos: [0, 1.9, 0] })], 814, -15.7, 0);
    [[831, -1, 'KIOSCO', 1, 0xc3201e], [841, -1, 'ALMACÉN', 1], [878, -1, 'FARMACIA', 1, 0x1f6b43], [899, -1, 'ÓPTICA', 1], [923, -1, 'LIBRERÍA', 1], [933, -1, 'PELUQUERÍA', 0], [951, -1, 'TIENDA', 1, 0x15356f], [969, -1, 'COBRANZAS', 1], [1043, -1, 'BATERÍAS', 0], [1060, -1, 'ROTISERÍA', 1, 0x8e231f], [1076, -1, 'FRUTERÍA', 1, 0x1f6b43],
      [804, 1, 'HELADERÍA', 1, 0x2b7fb8], [853, 1, 'PIZZERÍA', 1, 0x8e231f], [864, 1, 'VETERINARIA', 0], [896, 1, 'QUINIELA', 1], [920, 1, 'ZAPATERÍA', 1, 0x15356f], [1100, 1, 'TIENDA', 1]].forEach(([s, k, n, win, awn]) => shop(s, k, N[n], { win, awn }));
    // galería techada con el cartel corrido: bazar, juguetería, ferretería…
    const p = [box(3.4, 0.16, 30, { color: 0x6f6a60, rough: 0.9, pos: [0, 3.5, 0] }), box(0.12, 0.95, 30, { color: 0xcfc8b8, rough: 0.85, pos: [-1.72, 3.75, 0] }), box(3.2, 0.05, 30, { color: 0x7b3a30, rough: 0.8, pos: [0, 0.06, 0] }), box(0.2, 3.4, 30, { color: 0x4f463b, rough: 0.9, pos: [1.7, 1.7, 0] })];
    for (let i = 0; i < 7; i++) p.push(cyl(0.05, 0.05, 3.5, 8, { color: 0xc6c3ba, rough: 0.6, pos: [-1.6, 1.75, -14 + i * 4.65] })); for (let i = 0; i < 12; i++) p.push(box(0.05, 1.5, 0.05, { ...RUST, pos: [-1.6, 4.9, -13.8 + i * 2.5] })); p.push(box(0.05, 0.05, 28, { ...RUST, pos: [-1.6, 5.6, 0] }));
    this.put(p, 1123, 17.2, 0.08); this.sign(29, 0.9, U.toys, 1123, 17.2, 3.83, -Math.PI / 2, [0, 0, 1.8]); for (let i = 0; i < 4; i++) if (i !== 1) this.sign(6.8, 2.7, [U.toyWin, 0, U.win3, U.win2][i], 1123, 17.2, 1.6, -Math.PI / 2, [-10.8 + i * 7.2, 0, -1.58]); else this.sign(6.8, 2.8, U.shut, 1123, 17.2, 1.6, -Math.PI / 2, [-10.8 + i * 7.2, 0, -1.58]);
  }

  // ------------------------------------------------------------------ banco, terminal y edificio de la estatua
  _terminal() {
    const U = this.atlas, dark = { color: 0x43474c, rough: 0.55, metal: 0.25 }, lite = { color: 0x8a949d, rough: 0.55, metal: 0.25 }, p = [box(17, 6.8, 23, { ...dark, pos: [0, 3.4, 0] }), box(2.6, 7.3, 2.6, { ...lite, pos: [-7.4, 3.65, 10.4] }), box(17.2, 0.3, 23.2, { ...lite, pos: [0, 6.9, 0] })];
    for (let i = 0; i < 6; i++) p.push(box(17.1, 0.04, 23.1, { color: 0x2f3337, pos: [0, 1.1 * (i + 1), 0] })); p.push(box(0.1, 0.8, 9, { color: 0xb9c4c8, rough: 0.4, pos: [-8.56, 2.9, 0] }), box(9, 0.8, 0.1, { color: 0xb9c4c8, rough: 0.4, pos: [1, 2.9, 11.56] }), box(0.12, 2.5, 3.4, { ...GLASS, pos: [-8.56, 1.35, -7.8] }));
    this.put(p, 956.5, 24.2, 0.05); this.sign(4.6, 1, U.bank, 956.5, 24.2, 5.6, -Math.PI / 2, [-6.5, 0, 8.62]); this.sign(4.6, 1, U.bank, 956.5, 24.2, 5.6, 0, [-3, 0, 11.62]); this.sign(3.3, 0.9, U.atm, 956.5, 24.2, 3.3, -Math.PI / 2, [7.8, 0, 8.63]);
    // dos andenes techados que se internan en la manzana
    const roof = { color: 0x23272c, rough: 0.6, metal: 0.3 }, fas = { color: 0x1f5fb0, rough: 0.5 }, deck = (L, W) => {
      const q = [box(L, 0.28, W, { ...roof, pos: [0, 5.1, 0] }), box(L + 0.1, 0.75, 0.12, { ...fas, pos: [0, 5.35, W / 2] }), box(L + 0.1, 0.75, 0.12, { ...fas, pos: [0, 5.35, -W / 2] }), box(L, 0.2, W - 2.4, { ...CON, color: 0x8f8a7f, pos: [0, 0.1, 0] })];
      q.push(box(1.7, 6.6, 1.1, { ...CON, pos: [-L / 2 + 0.6, 3.3, -W / 2 + 0.7] }), box(1.7, 6.6, 1.1, { ...CON, pos: [-L / 2 + 0.6, 3.3, W / 2 - 0.7] }), box(1.7, 1.9, W, { ...CON, pos: [-L / 2 + 0.6, 5.9, 0] }));
      for (let x = -L / 2 + 5; x < L / 2; x += 5) { q.push(cyl(0.16, 0.16, 5, 10, { ...CON, pos: [x, 2.5, 0] }), box(1.9, 0.09, 0.5, { ...WOOD, pos: [x + 2.4, 0.62, 0.55] }), box(1.9, 0.5, 0.07, { ...WOOD, pos: [x + 2.4, 0.95, 0.28] }), box(1.5, 0.4, 0.4, { ...GREY, pos: [x + 2.4, 0.4, 0.5] }), box(2.6, 0.07, 0.22, { color: 0xfff3da, glow: 2.4, pos: [x + 2.4, 4.93, -1] })); } return q; };
    this.put(deck(36, 6.4), 976, 31.5, 0.07, -TERMINAL); this.put(deck(30, 5.6), 991.5, 36, 0.07, -TERMINAL);
    this.flat.push(this.at(panel(6, 0.95, U.bus).rotateY(-Math.PI / 2).translate(-18.28, 6, 0), 976, 31.5, 0, -TERMINAL), this.at(panel(5.4, 0.85, U.bus).rotateY(-Math.PI / 2).translate(-15.28, 6, 0), 991.5, 36, 0, -TERMINAL));
    this.sign(1, 1.6, U.map, 998, 15.2, 1.9); this.put([box(1.1, 1.75, 0.08, { ...STEEL, pos: [0, 1.75, -0.05] }), box(0.1, 1, 0.1, { ...STEEL, pos: [0, 0.4, -0.05] })], 998, 15.2, 0.12);
    // edificio viejo de dos plantas, muro, reja y estatua ecuestre
    const old = { color: 0xb9ab8c, rough: 0.92, surf: SURF.concrete }, trim = { color: 0xcfc4a8, rough: 0.9, surf: SURF.concrete }, slat = { color: 0x7a5538, rough: 0.8 }, L = 66, b = [box(12.4, 8.2, L, { ...old, pos: [0, 4.1, 0] }), box(12.9, 0.55, L + 0.6, { ...trim, pos: [0, 8, 0] }), box(12.7, 0.3, L + 0.3, { ...trim, pos: [0, 4.5, 0] }), box(12.7, 0.9, L + 0.3, { ...old, color: 0x94876c, pos: [0, 0.45, 0] })];
    for (let i = 0; i < 14; i++) { const z = -L / 2 + 3.6 + i * 4.55; b.push(box(0.1, 2.9, 2, { ...GLASS, pos: [-6.22, 2.7, z] }), box(0.14, 1.35, 1.9, { ...slat, pos: [-6.23, 1.95, z] }), box(0.1, 2.2, 2, { ...GLASS, pos: [-6.22, 6.2, z] }), box(0.24, 0.16, 2.4, { ...trim, pos: [-6.28, 1.18, z] }), box(0.24, 0.16, 2.4, { ...trim, pos: [-6.28, 4.24, z] })); for (const u of [-0.5, 0, 0.5]) b.push(box(0.05, 2.9, 0.06, { ...STEEL, pos: [-6.3, 2.7, z + u] })); b.push(box(0.3, 8, 0.5, { ...trim, pos: [-6.25, 4, z + 2.27] })); }
    for (const x of [-3, 1, 4]) b.push(box(1.4, 1.6, 0.1, { ...GLASS, pos: [x, 6.1, L / 2 + 0.03] })); this.put(b, 1041, 23, 0.04);
    for (let s = 1001; s < 1077; s += 4) this.put([box(0.26, 0.85, 4.02, { ...CON, pos: [0, 0.42, 0] }), box(0.05, 0.05, 4.02, { ...STEEL, color: 0x24282b, pos: [0, 2.15, 0] }), ...[0, 1, 2, 3, 4, 5].map((i) => box(0.035, 1.35, 0.035, { ...STEEL, color: 0x24282b, pos: [0, 1.45, -1.66 + i * 0.66] }))], s + 2, 15.35, 0.02);
    this.sign(8, 0.8, U.m5, 1006, 15.35, 0.45, -Math.PI / 2, [0, 0, 0.15]); this.sign(8, 0.8, U.m6, 1016, 15.35, 0.45, -Math.PI / 2, [0, 0, 0.15]);
    this._horseman(1003, 19.8);
  }
  /** Jinete de bronce sobre pedestal rosado. */
  _horseman(s, lat) {
    const br = { color: 0x4f7a68, rough: 0.5, metal: 0.45 }, pk = { color: 0xa5705c, rough: 0.8, surf: SURF.concrete }, S = (r, sc, pos, rot) => part(new THREE.SphereGeometry(r, 12, 9), { ...br, scale: sc, pos, rot });
    this.put([box(3, 0.4, 4.2, { ...pk, pos: [0, 0.2, 0] }), box(2, 2.5, 3.2, { ...pk, pos: [0, 1.6, 0] }), box(2.4, 0.25, 3.6, { ...pk, pos: [0, 2.95, 0] }), S(0.52, [0.85, 0.95, 1.9], [0, 4.55, 0]), rod([0, 4.7, -0.8], [0, 5.6, -1.35], 0.24, br), S(0.22, [0.8, 0.85, 1.9], [0, 5.7, -1.6], [0.5, 0, 0]),
      ...[[-0.25, -0.7], [0.25, -0.7], [-0.25, 0.75], [0.25, 0.75]].flatMap(([x, z], i) => (i === 1 ? [rod([x, 4.4, z], [x, 3.95, z - 0.55], 0.1, br), rod([x, 3.95, z - 0.55], [x, 3.55, z - 0.35], 0.08, br)] : [rod([x, 4.4, z], [x, 3.08, z], 0.1, br)])), rod([0, 4.7, 0.9], [0, 3.7, 1.25], 0.09, br),
      rod([0, 4.9, 0.1], [0, 5.9, 0.05], 0.25, br), S(0.18, 1, [0, 6.25, 0.02]), cyl(0.32, 0.32, 0.05, 12, { ...br, pos: [0, 6.38, 0.02] }), rod([-0.22, 5.1, 0], [-0.5, 4.3, -0.15], 0.11, br), rod([0.22, 5.1, 0], [0.5, 4.3, -0.15], 0.11, br), rod([0.24, 5.8, 0], [0.3, 5.3, -0.55], 0.08, br), rod([-0.24, 5.8, 0], [-0.3, 5.3, -0.55], 0.08, br)], s, lat, 0.05, 0.5);
  }

  // ------------------------------------------------------------------ estaciones sin marca
  _stations() {
    const U = this.atlas, make = (s, lat, W, L, white, band, logo, sign, tot, shopLat) => {
      const c1 = { color: white, rough: 0.45 }, c2 = { color: band, rough: 0.45 }, p = [box(W, 0.85, L, { ...c1, pos: [0, 5.2, 0] }), box(W + 0.12, 0.2, L + 0.12, { ...c2, pos: [0, 5.35, 0] })];
      for (const z of [-L * 0.28, L * 0.28]) { p.push(box(0.5, 4.8, 0.5, { ...c1, pos: [0, 2.4, z] }), box(1.3, 0.16, 5, { ...CON, pos: [0, 0.1, z] }), cyl(0.09, 0.09, 0.9, 8, { color: 0xe0b01c, pos: [0, 0.55, z - 2.8] }), cyl(0.09, 0.09, 0.9, 8, { color: 0xe0b01c, pos: [0, 0.55, z + 2.8] })); for (const q of [-1.4, 1.4]) p.push(box(0.62, 1.75, 1, { ...c1, pos: [0, 1.05, z + q] }), box(0.66, 0.42, 0.8, { ...GLASS, pos: [0, 1.5, z + q] }), box(0.66, 0.24, 1.02, { ...c2, pos: [0, 1.96, z + q] })); }
      for (const x of [-W * 0.28, W * 0.28]) for (let z = -L / 2 + 3; z < L / 2 - 1; z += 4.4) p.push(box(0.9, 0.05, 0.9, { color: 0xfff6e2, glow: 4, pos: [x, 4.76, z] }));
      this.put(p, s, lat, 0.08); this.sign(L * 0.62, 0.72, sign, s, lat, 5.28, Math.PI / 2, [0, 0, W / 2 + 0.09]); this.sign(W * 0.94, 0.72, sign, s, lat, 5.28, 0, [0, 0, L / 2 + 0.09]);
      const sh = [box(6, 3.7, L * 0.8, { color: 0xc9c9c2, rough: 0.8, surf: SURF.concrete, pos: [0, 1.85, 0] }), box(6.2, 0.4, L * 0.8 + 0.2, { ...c2, pos: [0, 3.75, 0] }), box(0.1, 2.4, L * 0.55, { ...GLASS, pos: [3.03, 1.4, 0] })]; this.put(sh, s, shopLat, 0.05);
      this.put([box(1.9, 4.4, 0.3, { ...c1, pos: [0, 4.4, 0] }), box(0.3, 2.3, 0.24, { ...STEEL, pos: [0, 1.1, 0] })], s - L / 2 - 1.5, -15.7, 0.08); this.sign(1.8, 4.3, tot, s - L / 2 - 1.5, -15.7, 4.48, 0, [0, 0, 0.17]);
    };
    make(1008, -21.5, 11, 23, 0xe9e8e3, 0xc4271f, null, U.fuel1, U.tot1, -32); make(1136, -22.6, 12.4, 20, 0x1b3f90, 0xf0b81c, null, U.fuel2, U.tot2, -32.6);
  }

  // ------------------------------------------------------------------ esquina de Grecia
  _corner() {
    const U = this.atlas, R = this.R, put = (s, k, uv, w, h, y, awn) => { const f = this._front(R, s, k); const lat = f ? f.lat - 0.12 : 16.2; this.put([box(0.2, h + 0.16, w + 0.16, { color: 0x3b4046, rough: 0.6, metal: 0.4, pos: [0, y, 0] })], f?.s ?? s, k * lat, 0); this.sign(w, h, uv, f?.s ?? s, k * lat, y, k > 0 ? -Math.PI / 2 : Math.PI / 2, [0, 0, 0.12]); if (awn) this.sign(w * 0.9, 2.3, U.win2, f?.s ?? s, k * lat, 1.45, k > 0 ? -Math.PI / 2 : Math.PI / 2, [0, 0, 0.02]); };
    put(1154, 1, U.meat, 9.5, 2, 4, true); put(1163, 1, U.bazar, 8, 1.9, 4.1, true); put(1232, -1, U.bread, 9, 1.25, 3.7, true);
  }

  // ------------------------------------------------------------------ ropa en la reja, puestos y sillas
  _feria() {
    const col = (i, k) => [0xb3282a, 0x23467c, 0xd9d4c6, 0x3f6b3c, 0xc98a2f, 0x2b2d33, 0x7a4a86, 0x86a9c4, 0xa86a4a, 0xe3c55b][Math.floor(hash(i, k) * 10)], cloth = (i, k) => ({ color: col(i, k), rough: 0.95, surf: SURF.cloth });
    for (let i = 0; i < 44; i++) {
      const s = 1036 + i * 0.86, up = hash(i, 401) < 0.6, o = cloth(i, 402), y = up ? 1.62 : 1.5;
      this.put(up ? [box(0.05, 0.72, 0.5, { ...o, pos: [0, y, 0] }), box(0.05, 0.42, 0.2, { ...o, rot: [0.5, 0, 0], pos: [0, y + 0.1, 0.32] }), box(0.05, 0.42, 0.2, { ...o, rot: [-0.5, 0, 0], pos: [0, y + 0.1, -0.32] })] : [box(0.05, 0.2, 0.42, { ...o, pos: [0, y + 0.42, 0] }), box(0.05, 0.86, 0.19, { ...o, rot: [0.06, 0, 0], pos: [0, y, 0.12] }), box(0.05, 0.86, 0.19, { ...o, rot: [-0.06, 0, 0], pos: [0, y, -0.12] })], s, 15.14 - (i % 2) * 0.05, 0.02);
    }
    const chair = (c) => [box(0.5, 0.04, 0.46, { ...c, pos: [0, 0.42, 0] }), box(0.04, 0.5, 0.46, { ...c, rot: [0, 0, -0.25], pos: [0.27, 0.68, 0] }), ...[-0.22, 0.22].flatMap((z) => [rod([-0.24, 0, z], [0.24, 0.44, z], 0.014, STEEL, 5), rod([0.24, 0, z], [-0.24, 0.44, z], 0.014, STEEL, 5)])];
    this.put(chair({ color: 0x7b3f8c, rough: 0.8 }), 1042, 14.5, CURB_H); this.put(chair({ color: 0xb9c2c4, rough: 0.8 }), 1059.5, 14.5, CURB_H);
    const crate = (x, y, z, c) => [box(0.55, 0.34, 0.5, { ...WOOD, color: 0x9a7348, pos: [x, y, z] }), box(0.47, 0.06, 0.42, { color: c, rough: 0.7, pos: [x, y + 0.18, z] })];
    const stall = (s, lat, roof, fruit) => { // mesa, cajones y sombrilla de lona
      const p = [box(0.9, 0.07, 2.4, { ...WOOD, pos: [0, 0.8, 0] }), ...[[-0.36, -1.1], [0.36, -1.1], [-0.36, 1.1], [0.36, 1.1]].map(([x, z]) => rod([x, 0, z], [x, 2.45, z], 0.025, STEEL, 5)), box(1.5, 0.05, 2.9, { color: roof, rough: 0.9, rot: [0, 0, 0.1], pos: [0, 2.5, 0] })];
      for (let i = 0; i < 4; i++) p.push(...crate(0, 1.02, -0.9 + i * 0.6, fruit[i % fruit.length]), ...(i % 2 ? crate(-0.1, 0.2, -0.9 + i * 0.6, fruit[(i + 1) % fruit.length]) : [])); this.put(p, s, lat, CURB_H - 0.02);
    };
    stall(1082, 14.7, 0x2f6fb4, [0xd03a26, 0xe39a1f, 0x5f9a36, 0xe5c83a]); stall(912, 14.7, 0x2d7f55, [0xe39a1f, 0x8f2436, 0x6fa23c]); stall(868, -14.7, 0xc2352c, [0xe8e0c8, 0xc98a3f]);
    const b = [box(0.7, 0.7, 1.1, { ...WOOD, color: 0x8b6841, pos: [0, 0.35, 0] })]; for (let i = 0; i < 9; i++) { const x = (hash(i, 411) - 0.5) * 0.6, z = (i / 8 - 0.5) * 1, t = (hash(i, 412) - 0.5) * 0.4, c = [0xe4583d, 0x6b4fa0, 0x2f7fc0, 0x3f9a4a, 0xe2b428][i % 5]; b.push(rod([x, 0.5, z], [x + t, 1.5, z + t * 0.5], 0.014, { color: 0x5aa03c, rough: 0.6 }, 5), box(0.12, 0.2, 0.32, { color: c, rough: 0.9, pos: [x + t, 1.58, z + t * 0.5] })); } this.put(b, 929, 14.7, CURB_H); // escobas
    for (let i = 0; i < 26; i++) this.put([box(0.55, 0.3, 0.75, { color: [0xd34a76, 0xe7e2d6, 0x5a58a8, 0xe48b2b, 0x3f9a7a][i % 5], rough: 0.75, pos: [0, 0.15, 0] })], 694 + (i % 7) * 0.82, 16.6 + (i % 2) * 0.1, 0.1 + Math.floor(i / 7) * 0.31); // bolsas apiladas
    const shelter = [box(0.1, 2.5, 0.1, { ...STEEL, pos: [0.6, 1.25, -1.9] }), box(0.1, 2.5, 0.1, { ...STEEL, pos: [0.6, 1.25, 1.9] }), box(1.6, 0.1, 4.4, { ...STEEL, color: 0x5b3a2c, pos: [0, 2.5, 0] }), box(0.05, 1.7, 3.6, { color: 0x35505c, rough: 0.2, metal: 0.3, pos: [0.6, 1.4, 0] }), box(0.4, 0.07, 2.6, { ...WOOD, pos: [0.32, 0.5, 0] }), box(1.1, 1.8, 0.14, { color: 0xc9502c, rough: 0.5, glow: 0.15, pos: [0.05, 1.3, 2] })];
    for (const [s, k] of [[790, 1], [1146, 1], [886, 1]]) { this.put(shelter.map((g) => g.clone()), s, k * 14.75, CURB_H, 0); this.sign(1, 1.6, this.atlas.map, s, k * 14.75, CURB_H + 1.3, 0, [0.05, 0, 2.08]); }
  }

  // ------------------------------------------------------------------ postes de madera, cables y columnas pintadas
  _posts(P, v) {
    const bands = [[0.55, 0xe8e6de], [1.15, 0x4d9ed8], [1.75, 0xe8e6de]];
    for (let k = Math.ceil(570 / LAMP_SPACING); k * LAMP_SPACING < 1180; k++) { const side = k % 2 ? -1 : 1; this.put(bands.map(([y, c]) => cyl(0.155, 0.165, 0.6, 10, { color: c, rough: 0.85, pos: [0, y, 0] })), k * LAMP_SPACING, side * 11.65, CURB_H * 0); }
    const pole = (s, lat) => [cyl(0.12, 0.17, 9.2, 8, { ...WOOD, color: 0x7a6a56, rot: [0.015, 0, (hash(s, 5) - 0.5) * 0.04], pos: [0, 4.6, 0] }), box(1.9, 0.1, 0.1, { ...WOOD, pos: [0, 8.6, 0] }), ...bands.map(([y, c]) => cyl(0.18, 0.185, 0.6, 8, { color: c, rough: 0.9, pos: [0, y, 0] }))];
    const list = [580, 618, 655, 700, 735, 770, 808, 846, 884, 922, 975, 1010, 1046, 1080, 1112, 1150]; list.forEach((s) => this.put(pole(s), s, 14.75, CURB_H));
    const cab = { color: 0x16181a, rough: 0.7 }; for (let i = 1; i < list.length; i++) for (const x of [-0.8, 0, 0.8]) { let a = null; const n = 5; for (let j = 0; j <= n; j++) { const t = j / n, s = list[i - 1] + (list[i] - list[i - 1]) * t; P.toWorld(s, 14.75 + x, CURB_H + 8.7 - 4 * t * (1 - t) * 0.85, v); const b = v.toArray(); if (a) this.solid.push([s, rod(a, b, 0.018, cab, 3)]); a = b; } }
  }

  _trees(P, v) {
    const G = this.city.puente.plants, M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), k = new THREE.Vector3(), low = [];
    TREES.forEach(([s, lat, w, h, a], i) => { const t = a ? 'platano' : Math.abs(lat) < 16 ? 'paraiso' : hash(i, 502) < 0.6 ? 'tipa' : 'eucalipto', p = PORTE[t]; arboleda.enCalle(P, t, s, lat, 0, { giro: hash(i, 501) * 6.28, ancho: w * p, alto: h * p, tono: a * 0.7 }); });
    for (let i = 0; i < 150; i++) { const s = 350 + hash(i, 511) * 340, side = hash(i, 512) < 0.55 ? -1 : 1, lat = side * (17.5 + Math.pow(hash(i, 513), 1.5) * 62); if ((s > 438 && s < 502 && Math.abs(lat) < 70) || (side > 0 && s < 442 && lat < 45) || (side > 0 && s > 520 && s < 640 && lat < 36) || (side < 0 && s > 636)) continue; low.push([s, lat, 0.45 + hash(i, 514) * 0.7, hash(i, 515)]); }
    const B = this._inst(G.bush, G.leaf, low.length), c = new THREE.Color(); B.castShadow = false; low.forEach(([s, lat, z, a], i) => { P.toWorld(s, lat, -0.3, v); B.setMatrixAt(i, M.compose(v, q.setFromEuler(e.set(0, a * 6.28, 0)), k.set(z * 1.3, z * 0.75, z * 1.3))); B.setColorAt(i, c.setRGB(1 + a * 0.7, 1 + a * 0.25, 0.8)); });
  }

  /** Ómnibus en la terminal, taxis en la parada, autos estacionados y el camión de la estación. */
  _vehicles() {
    const id = (this.job = (this.job ?? 0) + 1), P = this.city.path, v = new THREE.Vector3(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    this.lods.then((all) => {
      if (id !== this.job || !this.on) return; const G = this.geo ??= {}, dress = (key, l, pal) => (G[key] ??= dressed(l, pal));
      const add = (kind, geo, list) => { const m = this._inst(geo, parkedMaterial(kind), list.length); list.forEach(([s, lat, yaw, col], i) => { P.toWorld(s, lat, 0.1, v); m.setMatrixAt(i, M.compose(v, q.setFromEuler(e.set(0, -P.heading(s) + yaw, 0)), one)); m.setColorAt(i, new THREE.Color(col ?? 0xffffff)); }); this.meshes.push(m); };
      const [bus, taxi, sedan, pick, truck] = all, T = Math.PI / 2 - TERMINAL;
      if (bus) { add('bus', dress('busA', bus[0], [0xe8b820, 0x1d4fa6, 0x1d4fa6]), [[986, 27, T], [978, 43, T], [1001.5, 41, T]]); add('bus', dress('busB', bus[0], [0xe9ebea, 0x1b2c55, 0xb92a2a]), [[970.5, 26, T], [1008, 26, T + 0.05]]); }
      if (taxi) add('taxi', dress('taxi', taxi[0], [0xeeeeea, 0xf0a41c]), [[757, 17, 0], [763, 17, 0], [769, 17, 0], [1140, 23.4, Math.PI]]);
      if (sedan) add('sedan', (G.sedan ??= whitePaint(bakeModel(sedan[1].scene, PARKED).geometry)), [[752, 24, 1.57, 0xf2f2f0], [758, 24, 1.57, 0x9aa1a8], [764, 24, 1.57, 0x9c2f2b], [773, 24, 1.57, 0x2b3036], [779, 24, 1.57, 0xd9d5cc], [788, 24, 1.57, 0x35557d], [1004, -27, 0, 0xc9ccce]]);
      if (pick) add('pickup', (G.pick ??= whitePaint(bakeModel(pick[1].scene, PARKED).geometry)), [[687, 19.8, 0.5, 0xc22a24], [681, 23, 0.7, 0x2f6470], [784, 30, 1.57, 0xf2f2f0]]);
      if (truck) add('truck', (G.truck ??= bakeModel(truck[1].scene, PARKED).geometry), [[1014, -18.2, 0]]);
    });
  }

  setLook(look) { this.night = look.lamps; if (this.signMat) this.signMat.emissiveIntensity = 0.05 + 0.5 * look.lamps; }
  update(cam) { if (!this.center) return; const on = this.center.distanceToSquared(cam) < 1050 * 1050; if (on !== this.shown) { this.shown = on; for (const m of this.meshes) m.visible = on; } }
}
