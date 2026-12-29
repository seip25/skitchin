import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT } from '../config.js';
import { box, cyl, merge, part, rod, vertexPBR } from '../utils/geometry.js';
import { hash } from '../utils/math.js';
import { SURF } from './shaders/surface.glsl.js';
import { FRENTE, MURO } from './shaders/frentes.glsl.js';
import { calzada } from './Calzada.js';
import { Atlas } from './CerroAvenida.js';
import { CON, DARK, GLASS, GREY, STEEL, wall, WHITE, WOOD } from './CerroRambla.js';
import { canvasTexture, makeCanvas } from './ProceduralTextures.js';
import { arboleda, PORTE } from './arboles/Arboleda.js';
import { LaTeja } from './LaTeja.js';

/*
 * 18 de Julio de la Plaza Independencia al Obelisco: el Entrevero, Cagancha con su columna, la fuente de los candados frente al bar,
 * la Intendencia con su explanada, el Gaucho, la iglesia del Cordón, la plaza de los Treinta y Tres, la Biblioteca y la Universidad.
 * Desde Carlos Quijano va la ciclovía por el medio. Calles, esquinas, volúmenes y plazas salen de los datos reales; los comercios
 * (también las hamburgueserías) son inventados. Todo en (s, lat): izquierda negativa, como se ve yendo hacia el Obelisco.
 */
const I = Math.PI / 2, D = -Math.PI / 2, yawOf = (k) => (k > 0 ? D : I), FIN = 4200, STEP = 650 / 109;
/** Altura de la cuchilla sobre el agua, tomada en las plazas (las azoteas ensucian el dato en el resto). */
const PROFILE = [[-200, 27.5], [-60, 26.4], [60, 25], [180, 24.4], [280, 25.8], [380, 28.4], [470, 31], [560, 32.2], [650, 31.2], [740, 32], [830, 34.6], [900, 35.2], [980, 36], [1080, 38.6], [1180, 41], [1270, 41.6], [1350, 40.4], [1430, 39.8], [1520, 41.4], [1620, 43.4], [1710, 43.8], [1800, 41.6], [1900, 39.2], [1980, 39], [2060, 40.6], [2140, 40.4], [2220, 39], [2320, 40.6], [2440, 43], [2540, 44], [2640, 43], [2760, 44.6], [2880, 44], [3000, 45], [3100, 46], [3220, 44.8], [3340, 45.6], [3460, 47], [3560, 47.6], [3700, 49.5], [4000, 44]];
const LAPIDO = 443, BAR = 1064, FUENTE = { s: 1056, lat: -10.4 }, IGLESIA = 1479, INTENDENCIA = 1346, GAUCHO = { s: 1475, lat: 22 }, BIBLIO = 2268, UNI = 2312, COLUMNA = { s: 877, lat: -20.5 }, ENTREVERO = { s: 616, lat: -52 };
const BURGAS = [[708, 1, 0], [1144, 1, 1], [1203, -1, 2], [2074, 1, 0], [2827, -1, 1]]; // [s, lado, cadena]
const CINE = 742;

// ------------------------------------------------------------------ gente
const GENTE = (() => {
  const L = [], sin = (s) => (s > 1045 && s < 1070) || s > 3420; let i = 0;
  for (let s = 46; s < 3420; s += 9 + hash(i, 1801) * 11, i++) { if (sin(s)) continue; const k = hash(i, 1802) < 0.58 ? 1 : -1, q = hash(i, 1803), cel = hash(i, 1804) < 0.45; L.push(q < 0.62 ? { k: 'camina', s, lat: k * (13 + hash(i, 1805) * 0.8), to: 14 + hash(i, 1806) * 14, cel } : q < 0.94 ? { k: 'espera', s, lat: k * (14 + hash(i, 1807) * 0.5), yaw: k > 0 ? I : D, cel } : { k: 'robo', s, lat: k * 13, yaw: k > 0 ? I : D, to: [s + 6, k * 14.3] }); }
  for (const [s, l, y, c] of [[1053.6, -11.6, 2.4, 1], [1055, -12.4, 3, 0], [1058.6, -11.2, -2.2, 1], [846, -18, D, 0], [852, -21, 0.6, 1], [600, -17, D, 1], [628, -18, 2, 0]]) L.push({ k: 'espera', s, lat: l, yaw: y, cel: !!c });
  for (const [s, l] of [[128, 14.3], [838, -16.6], [846, -16.6], [854, -16.6], [2226, -14.3], [2234, -14.3], [1640, 14.3], [3020, 14.3]]) L.push({ k: 'vende', s, lat: l, yaw: l > 0 ? I : D }); return L.sort((a, b) => a.s - b.s);
})();

/** Árboles de las plazas: [especie, s, lat, ancho, alto]. */
const VERDE = []; const monte = (n, s0, s1, l0, l1, sp, seed, k = 1, libre) => { for (let i = 0; i < n; i++) { const s = s0 + hash(i, seed) * (s1 - s0), l = l0 + hash(i, seed + 1) * (l1 - l0), q = (0.9 + hash(i, seed + 2) * 0.5) * k; if (!libre?.(s, l)) VERDE.push([sp[Math.floor(hash(i, seed + 3) * sp.length)], s, l, q, q * (0.95 + hash(i, seed + 4) * 0.25)]); } };
monte(20, 574, 662, -100, -20, ['platano', 'tipa', 'paraiso'], 1811, 1, (s, l) => Math.hypot(s - ENTREVERO.s, l - ENTREVERO.lat) < 21); monte(24, 822, 930, 19, 60, ['platano', 'tipa'], 1821, 1.1, (s) => Math.abs(s - 877) < 5); monte(9, 832, 920, -46, -20, ['platano'], 1831, 0.95, (s) => Math.abs(s - 877) < 15);
monte(30, 1916, 2004, -102, -19, ['platano', 'tipa', 'paraiso', 'eucalipto'], 1841, 1.1, (s, l) => Math.abs(s - 1960) < 9 || Math.abs(l + 58) < 4); monte(8, 1294, 1400, 19, 56, ['tipa', 'paraiso'], 1851, 0.95, (s) => Math.abs(s - INTENDENCIA) < 24); monte(9, 1462, 1492, 18, 30, ['paraiso'], 1861, 0.8, (s, l) => Math.hypot(s - GAUCHO.s, l - GAUCHO.lat) < 7);
monte(12, 2476, 2594, 19, 36, ['platano', 'tipa'], 1871); monte(10, 2992, 3092, 19, 44, ['eucalipto', 'paraiso', 'tipa'], 1881); monte(46, 3520, 3880, 22, 120, ['tipa', 'eucalipto', 'pino', 'platano'], 1891, 1.2); monte(46, 3550, 3990, -120, -22, ['tipa', 'eucalipto', 'pino', 'platano'], 1901, 1.2);

/** Datos: relieve, plazas despejadas y edificios que se modelan aparte. */
export function avenida18(R) {
  R.relief = { profile: PROFILE, end: FIN };
  const libre = [[560, 672, -110, -13], [1285, 1412, 13, 72], [IGLESIA - 18, IGLESIA + 18, -56, -13], [1905, 2015, -110, -13], [2250, 2336, 13, 90]];
  R.buildings = R.buildings.filter((b) => !libre.some(([a, z, l, m]) => b.s > a && b.s < z && b.lat > l && b.lat < m));
  R.buildings.push({ s: INTENDENCIA, lat: 82, h: 74, w: 22, d: 62, yaw: 0, muni: 1 }, { s: INTENDENCIA - 42, lat: 86, h: 27, w: 26, d: 24, yaw: 0, muni: 1 }, { s: INTENDENCIA + 42, lat: 86, h: 27, w: 26, d: 24, yaw: 0, muni: 1 }, { s: BIBLIO, lat: 54, h: 15, w: 50, d: 36, yaw: 0, liso: 1 }, { s: UNI, lat: 52, h: 14, w: 54, d: 44, yaw: 0, liso: 1 }, { s: IGLESIA, lat: -39, h: 13, w: 30, d: 15, yaw: 0, liso: 1 }, { s: IGLESIA + 13, lat: -30, h: 7, w: 26, d: 8, yaw: 0 });
  R.buildings.sort((a, b) => a.s - b.s);
  R.quietos = [['taxi', 846, -55.5, 0], ['taxi', 853, -55.5, 0], ['taxiE', 860, -55.5, 0]]; R.solids = [[FUENTE.s, FUENTE.lat, 1.7, 1.6]];
  // los plátanos van pegados al cordón, no contra las fachadas
  const bare = [[1040, 1074, -1], [1290, 1404, 1], [IGLESIA - 14, IGLESIA + 14, -1], [2252, 2334, 1], [866, 888, -1]];
  R.trees = R.trees.map((t, i) => { const s = (R.treeFirst + i) * STEP, k = Math.sign(t); if (!t || bare.some(([a, z, q]) => s > a && s < z && q === k)) return 0; return Math.abs(t) < 15.5 * 20 ? Math.round(k * (calzada18(s) + 1.35) * 20) : t; });
  R.treeSize = 1.15;
}
const calzada18 = (s) => (s < 1062 ? 7.7 : 9.05);

const RUBROS = [['CALZADOS', '#7c2420', '#fff'], ['MODAS', '#17181b', '#f2b9cf'], ['ÓPTICA 18', '#e6eef2', '#1c49ad'], ['TIENDA CENTRO', '#c8202a', '#fff'], ['CASA DE CAMBIO', '#173a86', '#f6c21c'], ['FARMACIA', '#e6eef2', '#1f6b43'], ['LIBROS USADOS', '#5a2f1c', '#f3e6c4'], ['CAFÉ Y MEDIALUNAS', '#3a2418', '#e8c869'], ['GALERÍA', '#23262b', '#e9e6da'], ['HELADERÍA', '#d987a4', '#fff'], ['CELULARES', '#23262b', '#58d0e6'], ['JOYERÍA', '#1b1e22', '#e8c869'], ['DEPORTES', '#1f7a4c', '#fff'], ['PANADERÍA', '#e9dcb8', '#7c2f1c'], ['LENCERÍA', '#6d2f73', '#fff'], ['ELECTRODOMÉSTICOS', '#173a86', '#f6c21c'], ['DISCOS', '#111315', '#ff6a3d'], ['CHIVITOS', '#a8201d', '#f7e7b8'], ['PELUQUERÍA', '#efece4', '#b7386a'], ['PIZZA Y FAINÁ', '#1f6b43', '#fff'], ['ABOGADOS', '#d8d4c8', '#2b3036'], ['QUINIELA', '#1c49ad', '#f6e27a'], ['ROPA DE CUERO', '#4a2c1a', '#e9d9b0'], ['JUGUETERÍA', '#e0a21a', '#8a1f3a'], ['FOTOCOPIAS', '#f0c020', '#17181b'], ['RELOJERÍA', '#2b3a4a', '#e6eef2'], ['COBRANZAS', '#0f7f8c', '#fff'], ['SOMBREROS', '#6b4a2f', '#f3e6c4'], ['MOCHILAS', '#e0701a', '#17181b'], ['PERFUMERÍA', '#f2e3e6', '#8a2f5a']];
const VERTICAL = [['HOTEL', '#8a1f24', '#ffe9b0'], ['CINE', '#17181b', '#ffcf40'], ['BAR', '#1d4c3c', '#f3e6c4'], ['CAFÉ', '#3a2418', '#e8c869'], ['LIBROS', '#1c49ad', '#fff'], ['ÓPTICA', '#e6eef2', '#1c49ad'], ['BINGO', '#6d2f73', '#ffe04a'], ['GALERÍA', '#23262b', '#e9e6da'], ['CAMBIO', '#1f6b43', '#fff'], ['MÚSICA', '#111315', '#ff6a3d'], ['PIZZA', '#c8202a', '#fff'], ['TEATRO', '#4a1220', '#f0c86a']];
/** Hamburgueserías inventadas: nombre, lema, fondo, letra, toldo. */
const CADENAS = [['MACANUDO', 'BURGER', '#c8161d', '#ffc91f', 0xc8161d, 0xffc91f], ['MOSTACHO', 'A LA PARRILLA', '#ffc20e', '#d3121a', 0xffc20e, 0xd3121a], ['BURGA REAL', 'AL FUEGO', '#5a2413', '#ff8a1c', 0x5a2413, 0xff8a1c]];

const BR = { color: 0x6f7c62, rough: 0.5, metal: 0.38 };
/** Piezas de una figura, corridas y giradas a su lugar. */
const mover = (parts, x, y, z, giro = 0, alza = 0) => parts.map((g) => g.rotateX(alza).rotateY(giro).translate(x, y, z));
/** Caballo de bronce que mira hacia -z, con o sin jinete; el piso queda en y = 0. */
function caballo(c, jinete, trote = 0) {
  const o = [part(new THREE.SphereGeometry(0.42, 12, 9), { ...c, scale: [0.85, 0.98, 2], pos: [0, 1.4, 0] }), rod([0, 1.5, -0.62], [0, 2.2, -1.12], 0.17, c, 8), rod([0, 2.24, -1.02], [0, 1.92, -1.58], 0.12, c, 8), rod([0, 2.3, -0.98], [0, 1.72, -0.6], 0.07, c, 6), rod([0, 1.55, 0.78], [0, 0.85, 1.12], 0.06, c, 6), ...[-0.07, 0.07].map((x) => part(new THREE.ConeGeometry(0.045, 0.18, 5), { ...c, pos: [x, 2.42, -1.04] }))];
  for (const [a, b, q] of [[-0.18, -0.55, -0.35 - trote], [0.18, -0.5, 0.14 - trote], [-0.18, 0.55, 0.3], [0.18, 0.52, -0.2]]) o.push(rod([a, 1.25, b], [a, 0.66 + (b < 0 ? trote * 0.5 : 0), b + q], 0.085, c, 6), rod([a, 0.66 + (b < 0 ? trote * 0.5 : 0), b + q], [a, b < 0 ? trote * 0.7 : 0, b + q * 0.35], 0.055, c, 6));
  if (jinete) o.push(cyl(0.2, 0.25, 0.72, 9, { ...c, pos: [0, 2.12, 0.06] }), part(new THREE.SphereGeometry(0.15, 10, 8), { ...c, pos: [0, 2.68, 0.02] }), cyl(0.27, 0.27, 0.04, 14, { ...c, pos: [0, 2.76, 0.02] }), cyl(0.13, 0.15, 0.13, 10, { ...c, pos: [0, 2.83, 0.02] }), rod([-0.2, 1.85, 0.05], [-0.42, 1.1, -0.12], 0.1, c, 7), rod([0.2, 1.85, 0.05], [0.42, 1.1, -0.12], 0.1, c, 7), rod([-0.2, 2.36, 0.02], [-0.16, 1.95, -0.55], 0.065, c, 6), rod([0.2, 2.36, 0.02], jinete === 2 ? [0.5, 3.1, -0.3] : [0.42, 1.95, -0.3], 0.065, c, 6)); return o;
}
/** Persona de bronce de pie, de alto h. */
const figura = (c, h, y = 0, piernas) => [...(piernas ? [-1, 1].map((k) => rod([k * h * 0.075, y, -k * h * 0.03], [k * h * 0.05, y + h * 0.52, 0], h * 0.045, c, 9)) : [cyl(h * 0.075, h * 0.15, h * 0.5, 10, { ...c, pos: [0, y + h * 0.25, 0] })]), cyl(h * 0.12, h * 0.085, h * 0.34, 10, { ...c, pos: [0, y + h * 0.66, 0] }), part(new THREE.SphereGeometry(h * 0.07, 12, 9), { ...c, pos: [0, y + h * 0.92, 0] }), rod([-h * 0.12, y + h * 0.8, 0], [-h * 0.18, y + h * 0.48, h * 0.06], h * 0.034, c, 6)];
/** Fachada clásica con el frente en +x: escalera, columnas, entablamento y frontón. w: ancho, n: columnas. */
function portico(w, n, h, c, m, { esc = 6, sale = 3.2, fronton = 0.2 } = {}) {
  const o = [box(sale + 0.6, 1.3, w + 1, { ...m, pos: [sale / 2 - 0.3, h + 2.1, 0] }), box(sale + 1.4, 0.35, w + 1.8, { ...c, pos: [sale / 2, h + 2.9, 0] }), box(sale + 1, 1.4, w + 1.4, { ...GREY, color: 0x9a958a, pos: [sale / 2, 0.7, 0] })];
  for (let i = 0; i < n; i++) { const z = (i / (n - 1) - 0.5) * (w - 1.2); o.push(cyl(0.44, 0.54, h, 14, { ...c, pos: [sale - 0.7, 1.45 + h / 2, z] }), box(1.3, 0.3, 1.3, { ...c, pos: [sale - 0.7, 1.55, z] }), cyl(0.72, 0.46, 0.75, 10, { ...c, pos: [sale - 0.7, 1.1 + h, z] })); }
  for (let i = 0; i < esc; i++) o.push(box(0.4 * (esc - i) + 0.4, (1.4 / esc) * (i + 1), w * 0.86, { ...GREY, color: 0xa39e92, pos: [sale + 0.5 + 0.2 * (esc - i), (0.7 / esc) * (i + 1), 0] }));
  if (fronton) { const f = new THREE.Shape([[-w / 2 - 0.8, 0], [w / 2 + 0.8, 0], [0, w * fronton]].map(([x, y]) => new THREE.Vector2(x, y))); o.push(part(new THREE.ExtrudeGeometry(f, { depth: 1, bevelEnabled: false }).rotateY(I), { ...c, pos: [sale - 0.5, h + 3.05, 0] })); } return o;
}
/** Reloj, arcos y ventanas: arco de medio punto apoyado en +x. */
const arco = (x, y, z, w, h, c) => [box(0.24, h, w, { ...c, pos: [x, y + h / 2, z] }), cyl(w / 2, w / 2, 0.24, 18, { ...c, rot: [0, 0, I], pos: [x, y + h, z] })];

export class DieciochoDeJulio extends LaTeja {
  constructor(city) { super(city); this.people = GENTE; }

  _compose(R, P, v) {
    this.quietos = R.quietos; this.y0 = () => 0; this.base = () => 0; this.usado = new Set();
    this._suelos(P, v); this._independencia(); this._lapido(R); this._entrevero(); this._cagancha(); this._candados(R); this._intendencia(R); this._gaucho(); this._iglesia(R); this._treintaytres(); this._universidad(R); this._cruces(); this._cine(R);
    for (const [s, k, c] of BURGAS) this._burga(R, s, k, c); this._locales(R); this._calle(R); this._ciclovia(P, v); this._trees(P);
  }

  _art() {
    const A = new Atlas(2048, 2200), W = '#ffffff', T = (...a) => A.text(...a), U = this.atlas = {};
    U.rubro = RUBROS.map(([t, bg, fg]) => T(420, 74, bg, [[t, 0.84, fg]]));
    U.vert = VERTICAL.map(([t, bg, fg]) => A.add(96, 300, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.strokeStyle = fg; x.lineWidth = 5; x.strokeRect(6, 6, w - 12, h - 12); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; const p = (h - 36) / t.length; x.font = `900 ${Math.min(62, p * 1.02)}px Arial Black, Arial`; [...t].forEach((q, i) => x.fillText(q, w / 2, 18 + p * (i + 0.54))); }));
    U.burga = CADENAS.map(([a, b, bg, fg]) => T(520, 104, bg, [[a, 0.66, fg], [b, 0.26, W]]));
    U.icono = CADENAS.map(([, , bg, fg], i) => A.add(170, 170, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.strokeStyle = W; x.lineWidth = 6; x.strokeRect(5, 5, w - 10, h - 10); x.fillStyle = fg;
      if (i === 0) { x.beginPath(); x.arc(85, 84, 52, Math.PI, 0); x.fill(); x.fillRect(33, 106, 104, 20); x.fillStyle = '#5b2a16'; x.fillRect(29, 90, 112, 13); x.fillStyle = '#6fae3a'; x.fillRect(27, 84, 116, 7); x.fillStyle = bg; for (const a of [[62, 58], [85, 48], [108, 58]]) { x.beginPath(); x.ellipse(a[0], a[1], 5, 3, 0, 0, 7); x.fill(); } } // hamburguesa
      else if (i === 1) { for (const k of [-1, 1]) { x.beginPath(); x.moveTo(85, 74); x.bezierCurveTo(85 + k * 22, 52, 85 + k * 52, 72, 85 + k * 66, 58); x.bezierCurveTo(85 + k * 68, 108, 85 + k * 24, 114, 85, 92); x.fill(); } } // bigote
      else { x.beginPath(); x.moveTo(34, 120); x.lineTo(26, 58); x.lineTo(58, 86); x.lineTo(85, 44); x.lineTo(112, 86); x.lineTo(144, 58); x.lineTo(136, 120); x.fill(); x.fillStyle = '#c8202a'; for (const q of [58, 85, 112]) { x.beginPath(); x.arc(q, 106, 7, 0, 7); x.fill(); } } })); // corona
    U.salon = CADENAS.map(([, , bg, fg], i) => A.add(500, 190, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#fff3d6'); g.addColorStop(1, '#c9a878'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = bg; x.fillRect(0, 118, w, 40); for (let j = 0; j < 5; j++) { x.fillStyle = '#1b1c1f'; x.fillRect(16 + j * 97, 22, 84, 50); x.fillStyle = fg; x.beginPath(); x.arc(38 + j * 97, 46, 13, 0, 7); x.fill(); x.fillStyle = W; for (let q = 0; q < 3; q++) x.fillRect(58 + j * 97, 32 + q * 12, 34, 5); } // tableros con el menú
      for (let j = 0; j < 13; j++) { const px = 14 + j * 38 + hash(j, 1911 + i) * 14, t = 98 + hash(j, 1912 + i) * 18; x.fillStyle = ['#2b3036', '#8a2f2a', '#35557d', '#e9e6da', '#3f6b3c'][Math.floor(hash(j, 1913 + i) * 5)]; x.fillRect(px, t, 20, h - t); x.fillStyle = ['#c98d63', '#8d5a3c', '#e0b08a'][j % 3]; x.beginPath(); x.arc(px + 10, t - 9, 9, 0, 7); x.fill(); } x.strokeStyle = '#2a2d31'; x.lineWidth = 6; for (let j = 0; j <= 4; j++) { x.beginPath(); x.moveTo((w / 4) * j, 0); x.lineTo((w / 4) * j, h); x.stroke(); } }));
    U.salonBar = A.add(560, 120, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f3d9a4'); g.addColorStop(1, '#6a4327'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = '#3a2418'; x.fillRect(0, 26, w, 4); x.fillRect(0, 50, w, 4); for (let j = 0; j < 90; j++) { x.fillStyle = ['#2f5a3a', '#8a2f2a', '#c98a2f', '#d9d3c2', '#23467c'][Math.floor(hash(j, 1925) * 5)]; const f = j % 2; x.fillRect(6 + (j >> 1) * 12.3, f ? 34 : 9, 5, 16); } x.fillStyle = '#4a2c1a'; x.fillRect(0, 84, w, 36);
      for (let j = 0; j < 11; j++) { const px = 20 + j * 49 + hash(j, 1926) * 18; x.fillStyle = ['#2b3036', '#8a2f2a', '#35557d', '#e9e6da'][j % 4]; x.fillRect(px, 68, 19, 52); x.fillStyle = ['#c98d63', '#8d5a3c', '#e0b08a'][j % 3]; x.beginPath(); x.arc(px + 9, 60, 8, 0, 7); x.fill(); } });
    U.afiches = A.add(560, 140, (x, w, h) => { x.fillStyle = '#e9cf9a'; x.fillRect(0, 0, w, h); for (let j = 0; j < 7; j++) { const px = 14 + j * 78; if (j === 3) { x.fillStyle = '#3a1d14'; x.fillRect(px, 18, 66, h - 18); x.fillStyle = '#e8c869'; x.fillRect(px + 31, 18, 4, h); continue; } const c = ['#1f3f6b', '#8a1f24', '#d98a2b', '', '#2f6b4a', '#4a2a5a', '#c9b48a'][j]; x.fillStyle = c; x.fillRect(px, 16, 64, 96); x.fillStyle = 'rgba(255,240,200,.85)'; x.beginPath(); x.arc(px + 32, 50, 15 + (j % 3) * 4, 0, 7); x.fill(); x.fillStyle = '#17181b'; x.beginPath(); x.ellipse(px + 32, 82, 13, 24, 0, 0, 7); x.fill(); x.beginPath(); x.arc(px + 32, 52, 9, 0, 7); x.fill(); x.fillStyle = '#f7f1dc'; x.fillRect(px + 8, 98, 48, 6); } });
    U.shut = A.add(300, 180, (x, w, h) => { for (let i = 0; i < h; i += 9) { x.fillStyle = i % 18 ? '#8d9296' : '#666b6f'; x.fillRect(0, i, w, 9); } });
    U.revistas = A.add(300, 180, (x, w, h) => { x.fillStyle = '#16301f'; x.fillRect(0, 0, w, h); for (let i = 0; i < 36; i++) { const c = i % 9, f = Math.floor(i / 9), px = 8 + c * 32, py = 8 + f * 43; x.fillStyle = ['#c8202a', '#e9e6da', '#1c49ad', '#e0a21a', '#1f7a4c', '#b7386a', '#17181b'][(i * 5) % 7]; x.fillRect(px, py, 27, 38); x.fillStyle = 'rgba(255,255,255,.8)'; x.fillRect(px + 3, py + 3, 21, 6); x.fillStyle = '#c98d63'; x.beginPath(); x.arc(px + 14, py + 23, 7, 0, 7); x.fill(); } });
    U.price = A.add(150, 200, (x, w, h) => { x.fillStyle = '#23282a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#8a6a44'; x.lineWidth = 10; x.strokeRect(0, 0, w, h); ['CHIVITO 420', 'PIZZA 110', 'FAINÁ 70', 'CORTADO 95', 'MEDIO Y MEDIO'].forEach((t, i) => { x.fillStyle = ['#f6e27a', '#f3f1ea', '#8fd3a6', '#f3a6a0', '#f3f1ea'][i]; x.font = '700 18px Comic Sans MS, Arial'; x.fillText(t, 16, 40 + i * 33, w - 28); }); });
    U.uy = A.add(180, 120, (x, w, h) => { x.fillStyle = '#f6f8f8'; x.fillRect(0, 0, w, h); x.fillStyle = '#2f62b4'; for (let i = 0; i < 4; i++) x.fillRect(0, (h / 9) * (i * 2 + 1), w, h / 9); x.fillStyle = '#f6f8f8'; x.fillRect(0, 0, 66, 66); x.fillStyle = '#e8b820'; x.beginPath(); x.arc(33, 33, 18, 0, 7); x.fill(); });
    U.bici = A.add(120, 120, (x, w) => { x.fillStyle = '#1c49ad'; x.fillRect(0, 0, w, w); x.strokeStyle = W; x.lineWidth = 7; for (const q of [34, 86]) { x.beginPath(); x.arc(q, 76, 18, 0, 7); x.stroke(); } x.beginPath(); x.moveTo(34, 76); x.lineTo(50, 46); x.lineTo(76, 46); x.lineTo(60, 76); x.lineTo(34, 76); x.moveTo(60, 76); x.lineTo(48, 40); x.moveTo(86, 76); x.lineTo(74, 34); x.lineTo(88, 32); x.stroke(); });
    const placa = (t, s) => T(520, 96, '#1d4c9c', s ? [[t, 0.56, W], [s, 0.3, '#ffe29c']] : [[t, 0.8, W]], { edge: W }); U.indep = placa('PLAZA INDEPENDENCIA'); U.fabini = placa('PLAZA DEL ENTREVERO'); U.cagancha = placa('PLAZA DE CAGANCHA', 'KILÓMETRO CERO'); U.t33 = placa('PLAZA DE LOS TREINTA Y TRES');
    U.fuente = T(520, 96, '#2a2620', [['FUENTE DE LOS CANDADOS', 0.6, '#f0c86a'], ['dejá el tuyo y volvé de a dos', 0.3, '#efe6cf']], { edge: '#f0c86a' }); U.bar = T(520, 84, '#173d2f', [['BAR DEL CANDADO', 0.84, '#f0c86a']], { edge: '#f0c86a' }); U.cine = T(620, 120, '#f7f1dc', [['CINE AVENIDA', 0.5, '#b0161d'], ['HOY · MATINÉ Y TRASNOCHE', 0.34, '#17181b']]);
    U.muni = T(620, 80, '#c9c2b0', [['INTENDENCIA', 0.84, '#3a332a']]); U.biblio = T(620, 70, '#d9d1bd', [['BIBLIOTECA NACIONAL', 0.86, '#4a4234']]); U.uni = T(620, 70, '#d9d1bd', [['VNIVERSIDAD', 0.86, '#4a4234']]); U.feria = T(300, 120, '#c8202a', [['FERIA', 0.5, W], ['LIBROS Y ANTIGÜEDADES', 0.3, '#f6e27a']]);
    U.g1 = A.mural(760, 100, 'EL CENTRO VIVE', 1921, ['#2f8a4c', '#f0b920', '#2c62b4']); U.g2 = A.mural(760, 100, 'MÁS BICIS MENOS HUMO', 1931, ['#1f8fb5', '#2f8a4c']); U.g3 = A.mural(760, 100, 'CORDÓN · MURGA Y CANDOMBE', 1941);
    const map = canvasTexture(A.c, { srgb: true, repeat: false }); map.anisotropy = 8; this.signMat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }

  /** Baldosas y pasto en gris claro: el color lo pone cada paño. Una repetición cada 4 m. */
  _pisos() {
    const pinta = (f) => { const [c, x] = makeCanvas(512, 512); f(x); return canvasTexture(c, { srgb: true }); };
    const losa = pinta((x) => { x.fillStyle = '#8f8f8f'; x.fillRect(0, 0, 512, 512); for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const q = 205 + Math.floor(hash(i * 8 + j, 2041) * 50); x.fillStyle = `rgb(${q},${q},${q})`; x.fillRect(i * 64 + 1.5, j * 64 + 1.5, 61, 61); } for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${hash(i, 2042) < 0.5 ? '40,40,40' : '255,255,255'},${0.04 + hash(i, 2043) * 0.09})`; x.fillRect(hash(i, 2044) * 512, hash(i, 2045) * 512, 1 + hash(i, 2046) * 5, 1 + hash(i, 2047) * 4); } });
    const pasto = pinta((x) => { x.fillStyle = '#a8a8a8'; x.fillRect(0, 0, 512, 512); for (let i = 0; i < 9000; i++) { const q = 90 + Math.floor(hash(i, 2051) * 165), a = hash(i, 2052) * 512, b = hash(i, 2053) * 512; x.strokeStyle = `rgba(${q},${q},${Math.floor(q * 0.86)},.75)`; x.lineWidth = 1 + hash(i, 2054); x.beginPath(); x.moveTo(a, b); x.lineTo(a + (hash(i, 2055) - 0.5) * 9, b - 4 - hash(i, 2056) * 9); x.stroke(); } });
    return [losa, pasto].map((map) => { map.anisotropy = 8; return new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.93 }); });
  }

  _suelos(P, v) {
    const M = (this.pisos ??= this._pisos()), capas = M.map(() => ({ pos: [], col: [], uv: [], idx: [] })), c = new THREE.Color(), mix = (a, b) => [new THREE.Color(a), new THREE.Color(b)], losa = mix(0x8a857a, 0x757067), clara = mix(0xa39c8c, 0x8f897b), roja = mix(0x86604c, 0x74523f), pasto = mix(0x4f7434, 0x6e8142);
    const paño = (s0, s1, l0, l1, [a, b], y, seed) => { const { pos, col, uv, idx } = capas[a === pasto[0] ? 1 : 0], [p, q] = l0 < l1 ? [l0, l1] : [l1, l0], ns = Math.max(1, Math.round((s1 - s0) / 5)), nl = Math.max(1, Math.round((q - p) / 5)), o = pos.length / 3; for (let i = 0; i <= ns; i++) for (let j = 0; j <= nl; j++) { const s = s0 + ((s1 - s0) * i) / ns, l = p + ((q - p) * j) / nl; P.toWorld(s, l, y, v); pos.push(v.x, v.y, v.z); uv.push(l / 4, s / 4); c.copy(a).lerp(b, hash(i * 53 + j, seed)).toArray(col, col.length); if (i && j) { const k = o + i * (nl + 1) + j; idx.push(k - nl - 2, k - nl - 1, k - 1, k - nl - 1, k, k - 1); } } };
    paño(-30, 212, 15, 91, clara, 0.045, 71); paño(572, 662, -15, -104, clara, 0.05, 72); paño(608, 624, -15, -34, roja, 0.07, 73); for (const [a, z, l, m] of [[576, 602, -22, -40], [630, 658, -22, -40], [576, 600, -68, -98], [632, 658, -68, -98]]) paño(a, z, l, m, pasto, 0.09, 74 + a);
    paño(827, 925, -15, -48, losa, 0.06, 75); paño(864, 890, -15, -34, roja, 0.08, 76); paño(870, 884, 15, 62, losa, 0.1, 77); paño(820, 930, 34, 39, losa, 0.095, 78); paño(1290, 1402, 15, 61, clara, 0.05, 79); for (const a of [1300, 1376]) paño(a, a + 18, 24, 50, pasto, 0.09, a);
    paño(IGLESIA - 17, IGLESIA + 17, -15, -25, losa, 0.06, 80); paño(1914, 2006, -15, -106, pasto, 0.06, 81); paño(1954, 1966, -15, -106, losa, 0.085, 82); paño(1914, 2006, -55, -61, losa, 0.09, 83); paño(2252, 2334, 15, 27, clara, 0.05, 84); paño(2474, 2596, 15, 38, losa, 0.05, 85); for (const a of [2484, 2520, 2558]) paño(a, a + 24, 20, 32, pasto, 0.08, a); paño(2990, 3094, 15.6, 46, mix(0x6d6a63, 0x5c5a54), 0.05, 86); paño(1460, 1492, 15, 31, losa, 0.07, 87);
    capas.forEach(({ pos, col, uv, idx }, k) => { const g = new THREE.BufferGeometry(); for (const [n, a, w] of [['position', pos, 3], ['color', col, 3], ['uv', uv, 2], ['normal', pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, w)); g.setIndex(idx); this.city._add(g, M[k], { layer: LAYER_NO_REFLECT }).receiveShadow = true; });
  }

  // ------------------------------------------------------------------ piezas
  _placa(uv, s, l) { this.put([...[-1.6, 1.6].map((x) => rod([x, 0, 0], [x, 2.7, 0], 0.05, STEEL, 6)), box(4.2, 0.82, 0.06, { ...STEEL, pos: [0, 2.6, 0] })], s, l, 0.1); this.sign(4.1, 0.76, uv, s, l, 2.7, 0, [0, 0, 0.05]); }
  _bandera(s, l, H = 10) { this.put([cyl(0.05, 0.09, H, 8, { ...WHITE, pos: [0, H / 2, 0] })], s, l, 0.05); const w = H * 0.24; for (const q of [0.4, 0.4 + Math.PI]) this.sign(w, w * 0.667, this.atlas.uy, s, l, H - w * 0.4, q, [q > 1 ? -w / 2 : w / 2, 0, 0.02]); }
  _bancos(L) { for (const [s, l] of L) this._banco(s, l, l < 0 ? Math.PI : 0); }
  _farol(s, l) { const h = { color: 0x1f2a25, rough: 0.5, metal: 0.5 }; this.put([cyl(0.16, 0.24, 0.5, 8, { ...h, pos: [0, 0.25, 0] }), cyl(0.05, 0.08, 3.4, 8, { ...h, pos: [0, 2, 0] }), ...[-0.42, 0.42].flatMap((x) => [rod([0, 3.5, 0], [x, 3.6, 0], 0.03, h, 5), part(new THREE.SphereGeometry(0.21, 12, 9), { color: 0xfff1d6, glow: 0.9, pos: [x, 3.86, 0] })])], s, l, 0.08); }
  /** Mesas con sombrilla sobre la vereda. */
  _mesas(s, l, n, c1, c2, paso = 3) { for (let i = 0; i < n; i++) { const o = [cyl(0.38, 0.38, 0.04, 14, { color: 0xe9e6da, rough: 0.5, pos: [0, 0.74, 0] }), cyl(0.03, 0.03, 2.3, 6, { ...STEEL, pos: [0, 1.15, 0] }), cyl(0.24, 0.24, 0.05, 10, { ...DARK, pos: [0, 0.03, 0] })]; if (c1) for (let j = 0; j < 8; j++) o.push(part(new THREE.ConeGeometry(1.15, 0.5, 1, 1, false, (j * Math.PI) / 4, Math.PI / 4), { color: j % 2 ? c2 : c1, rough: 0.9, surf: SURF.cloth, pos: [0, 2.36, 0] })); for (const [z, y] of [[-0.72, 0], [0.72, Math.PI]]) o.push(...mover([box(0.4, 0.04, 0.4, { color: c1 ?? 0x7a5a3c, rough: 0.6, pos: [0, 0.45, 0] }), box(0.4, 0.45, 0.04, { color: c1 ?? 0x7a5a3c, rough: 0.6, pos: [0, 0.7, -0.19] }), ...[[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]].map(([x, q]) => box(0.03, 0.45, 0.03, { ...DARK, pos: [x, 0.22, q] }))], 0, 0, z, y)); this.put(o, s + (i - (n - 1) / 2) * paso, l, CURB_H, hash(i, 1951 + s) * 0.6 - 0.3, 0); } }
  _kiosco(s, l, i) { const c = { color: [0x1f5a3a, 0x23467c, 0x7c2420][i % 3], rough: 0.6, metal: 0.2, surf: SURF.metal }, k = Math.sign(l); this.put([box(1.5, 2.3, 2.6, { ...c, pos: [0, 1.15, 0] }), box(1.9, 0.12, 3, { ...DARK, pos: [0, 2.36, 0] }), box(1.2, 0.05, 2.5, { ...c, rot: [0, 0, k * 0.2], pos: [-k * 1.2, 2.2, 0] })], s, l, CURB_H, 0, 0); for (const [w, y, d] of [[2.4, yawOf(k), 0.77], [1.4, 0, 1.32]]) this.sign(w, 1.5, this.atlas.revistas, s, l, CURB_H + 1.35, y, [0, 0, d]); }
  _carrito(s, l, c = 0xc8202a) { this.put([box(0.7, 0.75, 1.3, { color: c, rough: 0.5, pos: [0, 0.75, 0] }), box(0.76, 0.05, 1.36, { color: 0xc9cdd0, rough: 0.25, metal: 0.8, pos: [0, 1.15, 0] }), ...[-0.5, 0.5].map((z) => part(new THREE.TorusGeometry(0.26, 0.04, 6, 14).rotateY(I), { ...DARK, pos: [0.36, 0.28, z] })), ...[-0.6, 0.6].map((z) => rod([0, 1.1, z], [0, 2.1, z], 0.02, STEEL, 5)), box(1.1, 0.06, 1.7, { color: 0xf0ead8, rough: 0.9, surf: SURF.cloth, pos: [0, 2.12, 0] }), ...Array.from({ length: 6 }, (_, i) => cyl(0.05, 0.03, 0.2, 7, { color: 0xb5713a, rough: 0.8, pos: [0.15, 1.28, -0.45 + i * 0.18] }))], s, l, CURB_H, 0, 0); }

  // ------------------------------------------------------------------ Plaza Independencia (el monumento y las palmeras ya están en Uruguay.js)
  _independencia() {
    const U = this.atlas; this._placa(U.indep, 34, 17); this._bandera(92, 24, 20); this._bancos([[50, 18], [64, 18], [116, 18], [132, 18], [150, 18]]); for (const s of [26, 58, 84, 108, 140, 168]) this._farol(s, 16.6);
    for (let s = 22; s < 200; s += 4) if (Math.abs(s - 92) > 8 && Math.abs(s - 150) > 5) this.put([box(0.7, 0.62, 4, { color: 0x3d5a2c, rough: 1, surf: SURF.cloth, pos: [0, 0.31, 0] })], s, 21.5, 0.05, 0, 0);
  }

  /** Torre moderna de los años treinta en la esquina de Río Branco: bandas blancas que doblan la esquina. */
  _lapido(R) {
    const f = this._front(R, LAPIDO, 1); if (!f) return; this.city.frentes.vestir(f.n, { tipo: FRENTE.edificio, tono: 0xe6e1d4, zoc: 0x8d8778, muro: MURO.revoque }); this.city.frentes.despejar(f.n); const b = { color: 0xefebdf, rough: 0.8, surf: SURF.concrete }, o = [], L = f.d; this.usado.add(f.n);
    for (let y = 4.4; y < Math.min(f.h, 45) - 2; y += 3.1) o.push(box(1.5, 1.05, L - 3, { ...b, pos: [0.75, y, 1.5] }), part(new THREE.CylinderGeometry(3, 3, 1.05, 20, 1, false, 0, Math.PI), { ...b, pos: [-1.5, y, -L / 2 + 3] }), part(new THREE.CylinderGeometry(2.7, 2.7, 2.05, 16, 1, true, 0, Math.PI), { ...GLASS, pos: [-1.5, y + 1.55, -L / 2 + 3] }));
    o.push(box(1.2, 11, 2.4, { ...b, pos: [0.6, Math.min(f.h, 45) + 1.5, L / 2 - 4] }), cyl(0.06, 0.1, 9, 6, { ...STEEL, pos: [0.4, Math.min(f.h, 45) + 11, L / 2 - 4] })); this.put(o, f.s, f.lat, 0, Math.PI);
  }

  // ------------------------------------------------------------------ Plaza Fabini: fuente y entrevero de jinetes
  _entrevero() {
    const U = this.atlas, { s, lat } = ENTREVERO, agua = { color: 0x3d6f86, rough: 0.08, metal: 0.25 }, espuma = { color: 0xe8f2f5, rough: 0.4 }, o = [cyl(14.5, 14.8, 0.6, 40, { ...CON, pos: [0, 0.3, 0] }), cyl(13.8, 13.8, 0.06, 40, { ...agua, pos: [0, 0.61, 0] }), cyl(5.8, 6.8, 2.3, 9, { color: 0x7b6a5e, rough: 0.75, surf: SURF.concrete, pos: [0, 1.15, 0] })];
    for (const [x, z, g, a, j, t] of [[-1.7, -1.6, 0.5, 0.42, 2, 0.5], [1.7, -0.6, 3.5, 0.3, 1, 0.4], [0.1, 1.7, 1.9, 0.5, 2, 0.5], [-2.6, 1.6, 4.4, 0.05, 1, 0.1], [2.7, 1.9, 5.6, 0.12, 1, 0.2], [0.3, -3.1, 2.6, -0.15, 0, 0]]) o.push(...mover(caballo(BR, j, t).map((q) => q.scale(1.45, 1.45, 1.45)), x * 1.3, 2.3, z * 1.3, g, a)); for (const [x, z] of [[-3.6, -0.6], [3.7, -1.9], [0.8, 3.7]]) o.push(...mover(figura(BR, 2.5), x * 1.25, 2.3, z * 1.25, x));
    for (let i = 0; i < 40; i++) { const a = (i / 40) * 6.2832, c = Math.cos(a), q = Math.sin(a), H = i % 2 ? 6.4 : 8.6; let p = null; for (let j = 0; j <= 7; j++) { const t = j / 7, r = 12.8 - t * (i % 2 ? 3 : 4.6), n = [c * r, 0.62 + H * t * (1 - t), q * r]; if (p) o.push(rod(p, n, 0.014 + t * 0.026, espuma, 3)); p = n; } o.push(cyl(0.2, 0.28, 0.03, 7, { ...espuma, pos: [c * (i % 2 ? 9.8 : 8.2), 0.645, q * (i % 2 ? 9.8 : 8.2)] })); } this.put(o, s, lat, 0.05);
    this._placa(U.fabini, 580, -16.8); this._bancos([[590, -18.4], [600, -18.4], [632, -18.4], [642, -18.4], [604, -34], [628, -34]]); for (const [a, l] of [[575, -17], [606, -19], [626, -19], [658, -17], [600, -42], [634, -42]]) this._farol(a, l); this._kiosco(652, -17, 0); this._bandera(650, -26, 11);
    for (const [a, l, w] of [[586, -88, 12], [646, -88, 12]]) this.put([box(8, 3.4, w, { ...wall(0xcfc7b4), pos: [0, 1.7, 0] }), box(9.6, 0.3, w + 1.6, { ...CON, pos: [0, 3.5, 0] }), box(0.1, 2.4, w - 1.6, { ...GLASS, pos: [4.03, 1.5, 0] })], a, l, 0.08); this._mesas(592, -23, 3, 0xf0ead8, 0x1f6b43);
  }

  // ------------------------------------------------------------------ Plaza de Cagancha: columna, kilómetro cero y feria de artesanos
  _cagancha() {
    const U = this.atlas, m = { color: 0xddd8cb, rough: 0.55 }, { s, lat } = COLUMNA, o = [cyl(5.4, 5.8, 0.35, 8, { ...GREY, pos: [0, 0.17, 0] }), cyl(4, 4.3, 0.4, 8, { ...GREY, pos: [0, 0.55, 0] }), box(3, 2.6, 3, { ...m, pos: [0, 2, 0] }), box(3.5, 0.35, 3.5, { ...m, pos: [0, 3.4, 0] }), cyl(0.92, 1.12, 0.6, 18, { ...m, pos: [0, 3.85, 0] }), cyl(0.62, 0.82, 8.6, 18, { ...m, pos: [0, 8.4, 0] }), cyl(1.05, 0.66, 0.9, 12, { ...m, pos: [0, 13.1, 0] }), box(2, 0.3, 2, { ...m, pos: [0, 13.7, 0] })];
    o.push(...figura(BR, 3.1, 13.85), rod([0.36, 16.3, 0], [0.75, 17.3, 0.1], 0.1, BR, 6), rod([0.75, 16.2, 0.1], [0.75, 18.6, 0.1], 0.035, BR, 5), box(0.03, 0.7, 1, { ...BR, pos: [0.75, 18.1, -0.42] })); for (let i = 0; i < 8; i++) { const a = i * 0.7854 + 0.39; o.push(cyl(0.09, 0.12, 0.95, 8, { ...DARK, pos: [Math.cos(a) * 5, 0.75, Math.sin(a) * 5] })); } for (let i = 0; i < 8; i++) { const a = i * 0.7854 + 0.39, b = a + 0.7854; o.push(rod([Math.cos(a) * 5, 1.05, Math.sin(a) * 5], [Math.cos(b) * 5, 1.05, Math.sin(b) * 5], 0.03, DARK, 4)); }
    this.put(o, s, lat, 0.06); this._placa(U.cagancha, 834, 16.8); this._placa(U.cagancha, 898, -16.8); [0x7a2f45, 0x1f55b0, 0xe9e8e3, 0x1f7a4c, 0xe0a21a].forEach((c, i) => this._gazebo(838 + i * 4.6, -17.6, c, i)); this._manta(903, -17.4, 5, 1961); this._manta(911, -17.4, 5, 1971);
    this._bancos([[842, 18], [856, 18], [896, 18], [910, 18], [890, -27], [900, -27], [856, 33], [900, 33], [846, -30]]); for (const [a, l] of [[826, 17], [866, 17], [888, 17], [926, 17], [864, -17], [890, -17], [922, -17]]) this._farol(a, l); for (const [a, l] of [[852, 26], [902, 26]]) this.put([cyl(3, 3.2, 0.5, 20, { ...CON, pos: [0, 0.25, 0] }), cyl(2.7, 2.7, 0.05, 20, { color: 0x3d6f86, rough: 0.08, metal: 0.25, pos: [0, 0.5, 0] }), cyl(0.2, 0.35, 1.6, 10, { ...CON, pos: [0, 0.9, 0] }), cyl(1.1, 0.25, 0.35, 16, { ...CON, pos: [0, 1.8, 0] })], a, l, 0.08);
  }

  /** Fuente de piedra en la esquina de Yi, con la reja llena de candados, y las mesas del bar de enfrente. */
  _candados(R) {
    const U = this.atlas, { s, lat } = FUENTE, p = { color: 0xb5a68c, rough: 0.85, surf: SURF.concrete }, h = { color: 0x23302a, rough: 0.5, metal: 0.6 }, o = [cyl(1.5, 1.58, 0.16, 8, { ...GREY, pos: [0, 0.08, 0] }), cyl(1.02, 1.12, 0.62, 8, { ...p, pos: [0, 0.45, 0] }), cyl(0.92, 0.92, 0.04, 16, { color: 0x3d6f86, rough: 0.08, metal: 0.25, pos: [0, 0.76, 0] }), cyl(0.2, 0.3, 1.1, 10, { ...p, pos: [0, 1.3, 0] }), cyl(0.62, 0.2, 0.3, 14, { ...p, pos: [0, 1.95, 0] }), cyl(0.12, 0.16, 0.5, 10, { ...p, pos: [0, 2.3, 0] }), part(new THREE.SphereGeometry(0.17, 12, 9), { ...p, pos: [0, 2.62, 0] })];
    for (let i = 0; i < 8; i++) { const a = i * 0.7854, b = a + 0.7854, A = [Math.cos(a) * 1.38, Math.sin(a) * 1.38], B = [Math.cos(b) * 1.38, Math.sin(b) * 1.38], L = Math.hypot(B[0] - A[0], B[1] - A[1]), g = -Math.atan2(B[1] - A[1], B[0] - A[0]); o.push(cyl(0.04, 0.04, 1.2, 6, { ...h, pos: [A[0], 0.72, A[1]] })); for (const y of [0.3, 0.72, 1.2]) o.push(rod([A[0], y, A[1]], [B[0], y, B[1]], 0.02, h, 5)); for (let j = 1; j < 7; j++) { const t = j / 7; o.push(rod([A[0] + (B[0] - A[0]) * t, 0.2, A[1] + (B[1] - A[1]) * t], [A[0] + (B[0] - A[0]) * t, 1.2, A[1] + (B[1] - A[1]) * t], 0.011, h, 4)); }
      for (let j = 0; j < 30; j++) { const n = i * 30 + j, t = hash(n, 1981), y = 0.26 + hash(n, 1982) * 0.9, c = [0xd8a83a, 0xc9cdd0, 0xb8862a, 0xc8202a, 0x2f62b4, 0xe8c869, 0xd34a76][Math.floor(hash(n, 1983) * 7)]; o.push(box(0.07 + hash(n, 1984) * 0.03, 0.08, 0.04, { color: c, rough: 0.35, metal: 0.7, rot: [0, g, (hash(n, 1985) - 0.5) * 0.7], pos: [A[0] + (B[0] - A[0]) * t + Math.cos(a + 0.39) * 0.03, y, A[1] + (B[1] - A[1]) * t + Math.sin(a + 0.39) * 0.03] })); } }
    this.put(o, s, lat, CURB_H, 0, 0); this.put([rod([-0.9, 0, 0], [-0.9, 1.5, 0], 0.03, h, 5), rod([0.9, 0, 0], [0.9, 1.5, 0], 0.03, h, 5), box(2.1, 0.44, 0.05, { ...h, pos: [0, 1.45, 0] })], s + 2.4, lat - 1.2, CURB_H, 0, 0); this.sign(2, 0.37, U.fuente, s + 2.4, lat - 1.2, CURB_H + 1.45, 0, [0, 0, 0.04]);
    const f = this._front(R, BAR, -1); if (f) { this.usado.add(f.n); this.city.frentes.desde(f.n, 5); const l = -f.lat + 0.1; this.put([box(0.3, 1.1, 13, { ...wall(0x173d2f), pos: [0.1, 3.75, 0] }), ...[-6, -2, 2, 6].map((z) => box(0.34, 3.2, 0.4, { ...WOOD, color: 0x4a3322, pos: [0.1, 1.6, z] })), ...[-4, 0, 4].flatMap((z) => [box(0.14, 0.08, 3.5, { ...WOOD, color: 0x4a3322, pos: [0.12, 2.2, z] }), box(0.14, 2.5, 0.07, { ...WOOD, color: 0x4a3322, pos: [0.12, 1.75, z] })]), ...[-5, -3, -1, 1, 3, 5].map((z, i) => box(1.5, 0.05, 1.96, { color: i % 2 ? 0xf0ead8 : 0x1f6b43, rough: 0.9, surf: SURF.cloth, rot: [0, 0, -0.28], pos: [0.95, 3.1, z] }))], f.s, l, 0.05); this.sign(6.4, 1.03, U.bar, f.s, l, 3.8, I, [0, 0, 0.28]); this.sign(12, 2.6, U.salonBar, f.s, l, 1.75, I, [0, 0, 0.08]); }
    this._mesas(BAR + 1, -13.9, 5, null, 0, 2.5); this._price(1069.5, -12.6, 0.1); this._kiosco(1047, -10.4, 1); R.solids.push([1047, -10.4, 1.6, 1.1]);
  }

  // ------------------------------------------------------------------ Intendencia: torre de ladrillo sobre una explanada
  _intendencia(R) {
    const U = this.atlas, lad = { color: 0x96583f, rough: 0.9, surf: SURF.concrete }, cl = { color: 0xcfc6b2, rough: 0.85, surf: SURF.concrete }, vid = { ...GLASS, color: 0x2e3a42 }; for (const b of R.buildings) if (b.muni) { this.city.frentes.vestir(b.n, { tipo: FRENTE.edificio, tono: 0xa4634a, zoc: 0x8b7a68, muro: MURO.ladrillo }); this.city.frentes.despejar(b.n); this.usado.add(b.n); }
    const o = [box(1.2, 71, 2.6, { ...lad, pos: [0.4, 38, -29.6] }), box(1.2, 71, 2.6, { ...lad, pos: [0.4, 38, 29.6] }), box(1.6, 1.4, 63, { ...cl, pos: [0.4, 74, 0] }), box(9, 0.7, 112, { ...cl, pos: [3.6, 6.4, 0] }), box(9, 0.8, 112, { ...cl, pos: [3.6, 0.4, 0] })]; for (let i = 0; i < 9; i++) o.push(box(0.9, 60, 1.1, { ...lad, pos: [0.4, 41, -24 + i * 6] })); // pilastras de toda la altura
    for (let i = 0; i < 15; i++) o.push(box(1, 5.4, 1, { ...cl, pos: [7.4, 3.4, -52.5 + i * 7.5] })); for (let i = 0; i < 14; i++) o.push(box(0.2, 4.6, 5.6, { ...vid, pos: [0.9, 3.3, -48.7 + i * 7.5] })); for (let i = 0; i < 5; i++) o.push(box(2.6 - i * 0.45, 0.16, 40, { ...CON, pos: [9 - i * 0.2, 0.08 + i * 0.16, 0] })); this.put(o, INTENDENCIA, 71, 0.05, Math.PI); this.sign(20, 2.58, U.muni, INTENDENCIA, 71, 8.4, D, [0, 0, 0.98]);
    // réplica del David, en bronce sobre un cubo claro
    this.put([box(5, 0.4, 5, { ...GREY, pos: [0, 0.2, 0] }), box(2.6, 2.4, 2.6, { ...cl, pos: [0, 1.6, 0] }), ...mover([...figura(BR, 5.2, 0, true), rod([0.6, 4.1, 0], [0.86, 2.6, 0.1], 0.17, BR, 7), rod([-0.62, 4.15, 0], [-0.8, 3.1, -0.2], 0.17, BR, 7), rod([-0.8, 3.1, -0.2], [-0.42, 4.2, -0.35], 0.14, BR, 7)], 0, 2.8, 0, I)], INTENDENCIA, 25, 0.06);
    [1318, 1324, 1330].forEach((s, i) => this._bandera(s, 20, 11 + (i === 1 ? 1.5 : 0))); this._bancos([[1306, 18], [1314, 18], [1366, 18], [1376, 18], [1388, 18]]); for (const s of [1296, 1312, 1338, 1356, 1380, 1398]) this._farol(s, 16.8); for (const s of [1300, 1376]) for (const l of [23.7, 50.3]) this.put([box(0.5, 0.5, 18.6, { ...CON, pos: [0, 0.25, 0] })], s + 9, l, 0.05, 0, 0); this._parada(1392, 14.7);
  }

  /** El Gaucho: estatua ecuestre en la bifurcación con Constituyente. */
  _gaucho() { const g = { color: 0xa08a7c, rough: 0.6, surf: SURF.concrete }; this.put([box(8, 0.35, 10, { ...GREY, pos: [0, 0.17, 0] }), box(5.6, 0.45, 7.6, { ...GREY, pos: [0, 0.55, 0] }), box(3, 3.6, 5, { ...g, pos: [0, 2.6, 0] }), box(3.4, 0.35, 5.4, { ...g, pos: [0, 4.5, 0] }), ...mover([...caballo(BR, 1, 0.35), rod([0.45, 1.7, -0.2], [0.5, 4.2, -0.5], 0.035, BR, 5)].map((q) => q.scale(1.55, 1.55, 1.55)), 0, 4.65, 0.2, 0, 0.04)], GAUCHO.s, GAUCHO.lat, 0.07, 2.5); this._bancos([[1466, 18], [1486, 18]]); }

  // ------------------------------------------------------------------ iglesia del Cordón: dos torres, arcos de medio punto y rosetón
  _iglesia(R) {
    const p = { color: 0xd2c4a4, rough: 0.88, surf: SURF.concrete }, b = { color: 0xe6dcc4, rough: 0.85, surf: SURF.concrete }, t = { color: 0x6e4a3a, rough: 0.8 }, n = { color: 0x23282d, rough: 0.7 }, az = { color: 0x2b4570, rough: 0.2, metal: 0.3 }, madera = { ...WOOD, color: 0x4f3322 }, o = [box(2, 13.5, 13, { ...p, pos: [-1, 6.75, 0] }), box(0.5, 0.5, 13.4, { ...b, pos: [0.1, 9, 0] })];
    const tri = new THREE.Shape([[-6.6, 0], [6.6, 0], [0, 4.6]].map(([x, y]) => new THREE.Vector2(x, y))); o.push(part(new THREE.ExtrudeGeometry(tri, { depth: 2, bevelEnabled: false }).rotateY(I), { ...p, pos: [-2, 13.5, 0] })); for (const k of [-1, 1]) o.push(box(32, 0.3, 8.6, { ...t, rot: [k * 0.609, 0, 0], pos: [-16, 15.7, k * 3.5] }));
    o.push(cyl(1.75, 1.75, 0.3, 24, { ...b, rot: [0, 0, I], pos: [0.05, 11.2, 0] }), cyl(1.4, 1.4, 0.36, 22, { ...az, rot: [0, 0, I], pos: [0.05, 11.2, 0] })); for (let i = 0; i < 6; i++) o.push(rod([0.26, 11.2 + Math.sin(i * 0.5236) * 1.45, Math.cos(i * 0.5236) * 1.45], [0.26, 11.2 - Math.sin(i * 0.5236) * 1.45, -Math.cos(i * 0.5236) * 1.45], 0.06, b, 4));
    for (const [z, w, h] of [[0, 3, 4], [-4.2, 1.9, 3], [4.2, 1.9, 3]]) o.push(...arco(0.02, 0.6, z, w + 0.9, h, b), ...arco(0.12, 0.6, z, w, h, madera)); for (const z of [-4.2, 4.2]) o.push(...arco(0.06, 9.8, z, 0.9, 1.6, az)); for (let i = 0; i < 9; i++) o.push(...arco(0.08, 7.4, -5.2 + i * 1.3, 0.7, 0.7, i % 2 ? p : b)); for (let i = 0; i < 4; i++) o.push(box(0.5 + (4 - i) * 0.4, 0.15, 14, { ...CON, pos: [0.2 + (4 - i) * 0.2, 0.08 + i * 0.15, 0] }));
    for (const k of [-1, 1]) { const z = k * 9.2; o.push(box(5.4, 19, 5.4, { ...p, pos: [-2.4, 9.5, z] }), ...[6.2, 12.4, 19].map((y) => box(6, 0.5, 6, { ...b, pos: [-2.4, y, z] })), ...arco(0.4, 1.6, z, 1.3, 2.6, az), ...arco(0.4, 8.2, z, 1, 2.2, az), part(new THREE.ConeGeometry(4, 5.4, 4).rotateY(Math.PI / 4), { ...t, pos: [-2.4, 21.9, z] }), box(0.14, 1.9, 0.14, { ...DARK, pos: [-2.4, 25.4, z] }), box(0.14, 0.14, 1, { ...DARK, pos: [-2.4, 25.7, z] })); for (let q = 0; q < 4; q++) for (const e of [-1, 1]) o.push(...arco(2.74, 0, e * 1.15, 1.3, 2.7, n).map((g) => g.translate(0, 14, 0).rotateY(q * I).translate(-2.4, 0, z))); }
    this.put(o, IGLESIA, -24, 0.05); for (const b of R.buildings) if (b.liso) { this.city.frentes.vestir(b.n, { tipo: FRENTE.vivienda, tono: b.lat < 0 ? 0xcdbf9e : 0xd3c8ae, zoc: 0xb0a68e, muro: MURO.revoque }); this.city.frentes.despejar(b.n); this.usado.add(b.n); } this._bancos([[1466, -16.5], [1492, -16.5]]);
  }

  _treintaytres() {
    const U = this.atlas, c = { color: 0xb8a68c, rough: 0.8, surf: SURF.concrete }; this._placa(U.t33, 1924, -16.8); this.put([cyl(6, 6.4, 0.4, 8, { ...GREY, pos: [0, 0.2, 0] }), cyl(4.4, 4.7, 0.5, 8, { ...GREY, pos: [0, 0.6, 0] }), box(3, 5.4, 3, { ...c, pos: [0, 3.5, 0] }), box(3.5, 0.4, 3.5, { ...c, pos: [0, 6.3, 0] }), ...mover([...figura(BR, 3.4), rod([0.4, 2.7, 0], [0.75, 3.7, -0.1], 0.11, BR, 6), rod([0.75, 2.4, -0.1], [0.75, 5, -0.1], 0.035, BR, 5), box(0.03, 0.8, 1.2, { ...BR, pos: [0.75, 4.5, 0.5] })], 0, 6.5, 0), ...[-1.9, 1.9].flatMap((z) => mover(figura(BR, 2.1), 1.9, 0.85, z))], 1960, -30, 0.08);
    this._bancos([[1936, -18], [1946, -18], [1974, -18], [1984, -18], [1994, -18], [1952, -40], [1968, -44]]); for (const [s, l] of [[1916, -17], [1951, -17], [1969, -17], [2004, -17], [1951, -46], [1969, -46]]) this._farol(s, l); this._juegos(1986, -40); this._bandera(1950, -22, 11); this._kiosco(1998, -17, 2);
    // cuartel de bomberos al fondo de la plaza
    this.put([box(9, 8, 26, { ...wall(0x7a4036), pos: [-4.5, 4, 0] }), box(9.6, 0.5, 26.6, { ...WHITE, pos: [-4.5, 8.1, 0] }), ...[-8, 0, 8].flatMap((z) => arco(0.05, 0, z, 4.6, 3.2, { color: 0x8a2320, rough: 0.6 })), ...[-10, -5, 0, 5, 10].map((z) => box(0.2, 1.3, 1.2, { ...GLASS, pos: [0.02, 6.6, z] }))], 1960, -97, 0.06);
  }

  // ------------------------------------------------------------------ Biblioteca Nacional y Universidad
  _universidad(R) {
    const U = this.atlas, c = { color: 0xd9cfb6, rough: 0.82 }, m = { color: 0xcfc4a8, rough: 0.85, surf: SURF.concrete }, puerta = { ...WOOD, color: 0x3f2a1c };
    this.put([...portico(30, 8, 9, c, m, { fronton: 0.13, sale: 4 }), ...[-9, 0, 9].flatMap((z) => arco(0.12, 1.4, z, 2.6, 4.6, puerta)), ...[-15, 15].flatMap((z) => mover([box(1.8, 1.8, 1.8, { ...m, pos: [0, 0.9, 0] }), ...figura(BR, 2.6, 1.8), box(0.9, 0.9, 1.1, { ...BR, pos: [0.1, 2.2, 0] })], 7.6, 0, z))], BIBLIO, 29, 0.05, Math.PI); this.sign(15, 1.05, U.biblio, BIBLIO, 29, 11.15, D, [0, 0, 4.06]);
    const o = [...portico(15, 6, 8.2, c, m, { fronton: 0.2, sale: 3 }), box(0.8, 0.8, 44, { ...c, pos: [0.2, 13.2, 0] }), box(0.6, 1.2, 44, { ...m, pos: [0.15, 0.6, 0] }), box(0.6, 0.4, 44, { ...c, pos: [0.15, 6.6, 0] }), ...[-3.6, 0, 3.6].flatMap((z) => arco(0.12, 1.4, z, 2, 4, puerta))]; for (const z of [-19, -15, -11, 11, 15, 19]) o.push(...arco(0.06, 2, z, 1.6, 2.8, { ...GLASS, color: 0x2e3a42 }), box(0.14, 3, 1.5, { ...GLASS, color: 0x2e3a42, pos: [0.06, 9.4, z] }), box(0.34, 0.3, 2.1, { ...c, pos: [0.15, 11.2, z] })); for (const z of [-21.6, -17, -13, -9, 9, 13, 17, 21.6]) o.push(box(0.5, 12, 0.8, { ...c, pos: [0.15, 6.6, z] })); this.put(o, UNI, 25, 0.05, Math.PI); this.sign(9, 1.02, U.uni, UNI, 25, 10.35, D, [0, 0, 3.06]);
    this._bandera(BIBLIO + 19.5, 18, 11); this._bandera(UNI + 16, 18, 11); this._bancos([[2256, 17], [2294, 17.4], [2330, 17.4]]); for (const s of [2252, 2288, 2334]) this._farol(s, 16.6);
    // feria de libros en la boca de Tristán Narvaja
    [[2226, 0x1f55b0], [2230.5, 0xe9e8e3], [2234.8, 0x7a2f45]].forEach(([s, q], i) => this._gazebo(s, -15.3, q, i)); this._manta(2219, -14.2, 4.5, 1991); this._manta(2213, -14.3, 4, 1996); this.put([rod([0, 0, 0], [0, 3, 0], 0.05, STEEL, 6), box(2.2, 0.95, 0.06, { ...DARK, pos: [0, 2.8, 0] })], 2222.6, -12.6, CURB_H, 0, 0); this.sign(2.1, 0.86, U.feria, 2222.6, -12.6, CURB_H + 2.8, 0, [0, 0, 0.05]);
  }

  /** Plazoleta de Fernández Crespo y el estacionamiento con muro pintado de más adelante. */
  _cruces() {
    const U = this.atlas; this._bancos([[2480, 18], [2492, 18], [2514, 18], [2548, 18], [2588, 18]]); for (const s of [2476, 2510, 2552, 2592]) this._farol(s, 16.8); this.put([box(3.4, 0.4, 3.4, { ...GREY, pos: [0, 0.2, 0] }), box(1.5, 2.4, 1.5, { ...wall(0xc2b8a2), pos: [0, 1.6, 0] }), ...figura(BR, 2.2, 2.8)], 2538, 26, 0.08, 0); this._juegos(2572, 27); this._muro(2991, 3052, 15.6, 2.5, 0xb9b4a6, [U.g2, null, U.g1, null, U.g3, null]);
    for (let s = 3070; s < 3094; s += 4) this._reja(s, s + 4, 15.6, wall(0xb9b4a6), 0x2a3230);
  }

  _cine(R) {
    const U = this.atlas, f = this._front(R, CINE, 1); if (!f) return; this.usado.add(f.n); this.city.frentes.desde(f.n, 6); const w = Math.min(f.d - 0.6, 14), o = [box(3, 0.9, w, { color: 0xe9e2cc, rough: 0.6, pos: [1.5, 4.6, 0] }), box(3.1, 0.12, w + 0.1, { color: 0xb0161d, rough: 0.5, pos: [1.5, 5.1, 0] }), box(0.7, 15, 1.4, { color: 0xb0161d, rough: 0.5, pos: [0.4, 13, 0] })]; for (let i = 0; i < 22; i++) o.push(part(new THREE.SphereGeometry(0.09, 6, 5), { color: 0xffe3a0, glow: 3, pos: [3.06, 4.22, (i / 21 - 0.5) * (w - 0.3)] })); for (let i = 0; i < 5; i++) o.push(box(0.2, 3.4, 0.18, { ...DARK, pos: [0.12, 2, (i / 4 - 0.5) * (w - 0.8)] })); this.put(o, f.s, f.lat, 0.05, Math.PI); this.sign(w - 0.6, 3.3, U.afiches, f.s, f.lat, 1.9, D, [0, 0, 0.08]); this.sign(w * 0.92, Math.min(1.7, w * 0.178), U.cine, f.s, f.lat, 5.6, D, [0, 0, 3.12]); for (const q of [0, Math.PI]) this.sign(1.9, 5.9, U.vert[1], f.s, f.lat - 1.6, 10, q, [0, 0, 0.42]);
  }

  // ------------------------------------------------------------------ hamburgueserías inventadas
  _burga(R, s, k, n) {
    const U = this.atlas, f = this._front(R, s, k); if (!f || this.usado.has(f.n)) return; this.usado.add(f.n); this.city.frentes.desde(f.n, 5.6); const [, , , , c1, c2] = CADENAS[n], w = Math.min(f.d - 0.4, 16), l = k * (f.lat - 0.05), P1 = { color: c1, rough: 0.45 }, P2 = { color: c2, rough: 0.45 };
    const o = [box(0.6, 1.5, w, { ...P1, pos: [0.3, 4.2, 0] }), box(0.7, 0.16, w + 0.1, { ...P2, pos: [0.34, 3.4, 0] }), box(0.7, 0.16, w + 0.1, { ...P2, pos: [0.34, 5, 0] }), box(0.4, 0.4, w, { ...DARK, pos: [0.2, 0.2, 0] }), ...[-0.5, 0.5].map((z) => box(0.62, 3.4, 0.7, { ...P1, pos: [0.3, 1.7, z * (w - 0.7)] }))]; for (let i = 0; i < 8; i++) o.push(box(1.35, 0.05, w / 8, { color: i % 2 ? 0xf5efe0 : c1, rough: 0.9, surf: SURF.cloth, rot: [0, 0, -0.32], pos: [1.1, 3.05, (i - 3.5) * (w / 8)] })); this.put(o, f.s, l, 0.05, k > 0 ? Math.PI : 0);
    const y = yawOf(k), m = Math.min(w * 0.72, 9); this.sign(w - 1.5, 2.9, U.salon[n], f.s, l, 1.9, y, [0, 0, 0.12]); this.sign(m, m * 0.2 > 1.45 ? 1.45 : m * 0.2, U.burga[n], f.s, l, 4.2, y, [0, 0, 0.63]);
    const T = k * (f.lat - 1.5), q0 = f.s - w / 2 + 0.6; this.put([box(1.9, 1.9, 0.24, { ...P1, pos: [0, 6.9, 0] }), rod([k * 1.4, 7.4, 0], [0, 7.4, 0], 0.05, STEEL, 6), rod([k * 1.4, 6.4, 0], [0, 6.4, 0], 0.05, STEEL, 6)], q0, T); for (const q of [0, Math.PI]) this.sign(1.8, 1.8, U.icono[n], q0, T, 6.9, q, [0, 0, 0.14]);
    this._mesas(f.s, k * 14.2, Math.max(2, Math.floor(w / 4)), c1, c2, 3.3); this._price(f.s + w / 2 - 0.6, k * 13.4, 0.1);
  }

  /** Comercios: cartel sobre cada vidriera, marquesinas y letreros salientes; las casas bajas van enteras. */
  _locales(R) {
    const U = this.atlas, tono = [0xd8cfb8, 0xc7bca2, 0xb9ab8c, 0xcdbf9e, 0xa8b0a4, 0xc4a890, 0xe0d8c4, 0xb0694c], toldo = [0xa8201d, 0x1f55b0, 0x1f7a4c, 0x7c2420, 0x23262b, 0xe0a21a], F = this.city.frentes; let n = 0, u = -99;
    for (const [i, b] of R.buildings.entries()) {
      if (b.s < 4 || b.s > 3500 || b.d < 4.5 || Math.abs(b.yaw) > 0.2 || this.usado.has(b.n)) continue; const k = Math.sign(b.lat), l = Math.abs(b.lat) - b.w / 2; if (l > 24) continue; const f = this._front(R, b.s, k); if (!f || f.n !== b.n) continue; this.usado.add(b.n); const rub = () => U.rubro[(n++ * 7 + Math.floor(hash(n, 2001) * 3)) % RUBROS.length];
      if (b.h <= 8.4) { const q = hash(i, 2002); this._frente(R, b.s, k, { c: tono[Math.floor(hash(i, 2003) * tono.length)], uv: rub(), win: q < 0.15 ? 'shut' : 1, awn: q > 0.55 ? toldo[Math.floor(hash(i, 2004) * 6)] : 0, bal: b.h > 5.6 && q > 0.7 ? 1 : 0 }); continue; }
      const O = F.obra[b.n], abre = (O.seed * 91.1) % 1 >= 1 - F.shop.value, nb = Math.max(1, Math.floor(b.d / 5.2 + 0.5)), pb = b.d / nb, medio = Math.floor(nb / 2), y = yawOf(k);
      if (abre) for (let j = 0; j < nb; j++) { if (nb > 1 && j === medio) continue; if (hash(i * 17 + j, 2005) < 0.22) continue; const w = Math.min(pb * 0.9, 5.4), a = b.s - k * ((j + 0.5) * pb - b.d / 2); this.sign(w, Math.min(0.95, w * 0.177), rub(), a, k * l, 3.66, y, [0, 0, 0.08]); }
      const q = hash(i, 2006); if (b.d > 8 && q < 0.42) this.put([box(1.7, 0.2, b.d - 0.8, { ...CON, color: q < 0.2 ? 0xcfc9bb : 0x8d897f, pos: [0.85, 4.32, 0] }), box(0.06, 0.34, b.d - 0.7, { color: [0x2a2e32, 0x7c2420, 0x1f5a3c, 0x23467c][i % 4], rough: 0.5, pos: [1.72, 4.32, 0] })], b.s, k * l, 0, k > 0 ? Math.PI : 0);
      if (b.h > 11 && Math.abs(b.s - u) > 13 && hash(i, 2007) < 0.72) { u = b.s; const v = U.vert[Math.floor(hash(i, 2008) * VERTICAL.length)], a = b.s + (hash(i, 2009) - 0.5) * b.d * 0.5, g = k * (l - 1), h = 6.9 + hash(i, 2010) * 2.4; this.put([box(1.16, 3.56, 0.2, { ...DARK, pos: [0, h, 0] }), rod([k * 1, h + 1.2, 0], [0, h + 1.2, 0], 0.04, STEEL, 5), rod([k * 1, h - 1.2, 0], [0, h - 1.2, 0], 0.04, STEEL, 5)], a, g); for (const e of [0, Math.PI]) this.sign(1.08, 3.4, v, a, g, h, e, [0, 0, 0.12]); }
    }
  }

  /** Quioscos, carritos, contenedores y paradas. A la izquierda van junto al cordón; a la derecha, contra la pared, para dejar libre la línea de trucos. */
  _calle(R) {
    const libre = (s, r = 15) => !R.crossings.some((c) => Math.abs(c[0] - s) < r) && !R.names.some((c) => Math.abs(c[0] - s) < 11), arbol = (s, k, r) => { const i = Math.round(s / STEP), t = R.trees[i - R.treeFirst] ?? 0; for (const j of [-1, 0, 1]) { const q = R.trees[i + j - R.treeFirst] ?? 0; if (q && Math.sign(q) === k && Math.abs((i + j) * STEP - s) < r) return true; } return !!t && Math.sign(t) === k; };
    let i = 0; for (let s = 244; s < 3380; s += 74 + hash(i, 2021) * 60, i++) { let a = s; for (let j = 0; j < 12 && (!libre(a) || arbol(a, -1, 2.6) || (a > 1036 && a < 1078)); j++) a += 3; const l = -(calzada.half(a) + 1.5); if (i % 3 === 0) this._kiosco(a, l, i); else if (i % 3 === 1) this._carrito(a, l, [0xc8202a, 0xe0a21a, 0x1f55b0][i % 3]); else this.put([box(1.3, 1.05, 1.9, { color: i % 2 ? 0x6a6f72 : 0x2f6b46, rough: 0.6, metal: 0.3, pos: [0, 0.72, 0] }), box(1.36, 0.12, 1.96, { color: 0x2f3a34, rough: 0.6, rot: [0, 0, 0.06], pos: [0, 1.32, 0] })], a, l, CURB_H, 0, 0); R.solids.push([a, l, 1.6, 1]); }
    for (const [s, l] of [[128, 14.4], [1640, 14.4], [3020, 14.4]]) this._carrito(s, l); for (const s of [396, 690, 960, 1240, 1560, 1850, 2130, 2350, 2640, 2940, 3180]) if (libre(s, 12)) this._parada(s, -14.6); for (const s of [320, 1010, 1210, 1700, 2090, 2400, 2760, 3140]) if (libre(s, 12)) this._parada(s, 14.6);
  }

  // ------------------------------------------------------------------ ciclovía: separadores de goma, balizas y carteles
  _ciclovia(P, v) {
    const a = calzada.to, goma = [], balizas = [], cerca = (s, r) => this.R.crossings.some((c) => s > c[0] - r && s < c[0] + r + 9); for (let s = a + 4, i = 0; s < 3500; s += 2.5, i++) for (const k of [-1, 1]) { if (cerca(s, 6)) continue; goma.push([s, k]); if (i % 6 === 0) balizas.push([s + 1.25, k]); }
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), uno = new THREE.Vector3(1, 1, 1), mat = vertexPBR(), poner = (geo, todos) => { for (let d = a; d < 3500; d += 240) { const L = todos.filter(([s]) => s >= d && s < d + 240); if (!L.length) continue; const m = this._inst(geo.clone(), mat, L.length); L.forEach(([s, k], i) => { P.toWorld(s, k * (calzada.eje(s) + 0.02), 0, v); m.setMatrixAt(i, M.compose(v, q.setFromEuler(e.set(0, -P.heading(s), 0)), uno)); }); m.receiveShadow = m.frustumCulled = true; m.computeBoundingSphere(); m.boundingSphere.radius += 25; } }; // por tramos: lo que queda lejos o atrás no se dibuja
    const N = { color: 0x1a1b1c, rough: 0.85 }, A = { color: 0xf0c020, rough: 0.5 }; poner(merge([box(0.17, 0.09, 1.7, { ...N, pos: [0, 0.045, 0] }), ...[-0.55, 0, 0.55].map((z) => box(0.18, 0.05, 0.16, { ...A, pos: [0, 0.066, z] }))]), goma);
    poner(merge([cyl(0.035, 0.045, 0.74, 8, { color: 0x1f8a4c, rough: 0.5, pos: [0, 0.37, 0] }), cyl(0.047, 0.047, 0.09, 8, { color: 0xf2f4f2, rough: 0.35, glow: 0.12, pos: [0, 0.62, 0] }), cyl(0.047, 0.047, 0.09, 8, { color: 0xf2f4f2, rough: 0.35, glow: 0.12, pos: [0, 0.46, 0] }), cyl(0.09, 0.1, 0.03, 10, { ...N, pos: [0, 0.015, 0] })]), balizas);
    for (const c of this.R.crossings) if (c[0] > 1060 && c[0] < 3400) { const s = c[0] + (c[0] < 1080 ? 26 : 17); this.put([cyl(0.03, 0.03, 2.3, 6, { ...STEEL, pos: [0, 1.15, 0] }), box(0.62, 0.62, 0.04, { ...STEEL, pos: [0, 2.2, 0] })], s, 1.38, 0, 0, 0); for (const g of [0, Math.PI]) this.sign(0.58, 0.58, this.atlas.bici, s, 1.38, 2.2, g, [0, 0, 0.03]); }
  }

  _trees(P) { VERDE.forEach(([e, s, lat, w, h], i) => { const p = PORTE[e]; arboleda.enCalle(P, e, s, lat, -0.05, { giro: hash(i, 2031) * 6.28, ancho: w * p, alto: h * p, tono: hash(i, 2032) * 0.7 }); }); }
  _lote() { return []; }
}
