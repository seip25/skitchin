import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT } from '../config.js';
import { box, cyl, part, rod } from '../utils/geometry.js';
import { hash } from '../utils/math.js';
import { SURF } from './shaders/surface.glsl.js';
import { Atlas } from './CerroAvenida.js';
import { BRICK, CON, DARK, GLASS, GREY, STEEL, wall, WHITE, WOOD } from './CerroRambla.js';
import { canvasTexture } from './ProceduralTextures.js';
import { arboleda, PORTE } from './arboles/Arboleda.js';
import { LaTeja } from './LaTeja.js';
import { dipMolino, via, ZONA } from './Viaducto.js';

/*
 * Paso Molino por Agraciada: baja de Belvedere, sube al viaducto sobre la vía y los comercios, cruza el Miguelete junto al Prado,
 * pasa las quintas, Bulevar Artigas, el colegio, las plazas de Bella Vista, baja a los galpones de Arroyo Seco y termina con el
 * Palacio Legislativo al fondo. Calles, esquinas, volúmenes y alturas son los reales; comercios, murales y pintadas, inventados.
 * Todo en (s, lat): izquierda negativa, como se ve yendo hacia el Palacio.
 */
const I = Math.PI / 2, D = -Math.PI / 2, K = 9.7, FIN = 5300;
/** Alturas reales sobre el agua; entre 470 y 905 va por arriba del viaducto. */
const PROFILE = [[-200, 43], [-80, 40.5], [0, 39.4], [80, 38.4], [160, 36], [240, 33], [320, 29.6], [400, 26.8], [470, 25.2], [540, 25.4], [600, 25], [660, 24.2], [720, 23], [770, 21.6], [815, 19.4], [860, 16.2], [905, 12.6], [945, 10.4], [1000, 9.6], [1120, 9.4], [1200, 9.8], [1360, 10.8], [1440, 12], [1520, 13], [1600, 12.6], [1760, 14.4], [1840, 16], [2000, 15.6], [2080, 17.6], [2240, 18.4], [2400, 19.4], [2480, 21], [2560, 20.4], [2640, 22], [2800, 23], [2880, 21.6], [2960, 24.6], [3040, 24.4], [3120, 26], [3280, 25.8], [3360, 24.4], [3440, 23.8], [3520, 21.6], [3600, 17.2], [3680, 14], [3760, 13], [3920, 12.6], [4000, 10.6], [4080, 11.8], [4240, 13.4], [4320, 16.4], [4480, 18], [4640, 21], [4720, 22], [4880, 22], [4960, 19.4], [5200, 19.6], [5360, 23]];

const cam = (s, lat, to, cel) => ({ k: 'camina', s, lat, to, cel: !!cel }), esp = (s, lat, yaw, cel) => ({ k: 'espera', s, lat, yaw, cel: !!cel }), ven = (s, lat, yaw) => ({ k: 'vende', s, lat, yaw }), robo = (s, lat, yaw, ds, l) => ({ k: 'robo', s, lat, yaw, to: [s + ds, l] });
const GENTE = [
  cam(70, 13, 20, 1), cam(110, -13, 18), esp(152, 14, I, 1), ven(214, 14.3, I), esp(218, 13.2, -0.6), cam(240, -13, 22, 1), robo(262, 13, I, 6, 14.3), cam(300, 13, 18), ven(322, -14.3, D), esp(326, -13.1, 0.5), esp(340, -14, D, 1), cam(352, 13, 22, 1), esp(398, 14.1, I), esp(400, 14.4, 2.5, 1), ven(412, 14.3, I), ven(420, 14.3, I), esp(424, 13, -0.8), cam(418, -13, 20), robo(436, -13, D, 6, -14.3),
  ven(914, 14.4, I), ven(921, 14.4, I), esp(918, 13, -0.4), esp(925, 13.1, 0.6, 1), ven(930, 14.4, I), cam(908, 12.4, 26), esp(1008, -14, D, 1), esp(1010, -14.4, -2.3), cam(1012, 13, 20, 1), esp(1066, 14, I), esp(1068, 13.7, I, 1), esp(1070, 14.2, 2.4), cam(1080, -13, 18), robo(1128, 13, I, 6, 14.3), ven(1180, 14.4, I), cam(1216, 13, 20), esp(1290, -14, D, 1), cam(1330, -13, 20, 1),
  cam(1410, 13, 18), cam(1500, -13, 22, 1), esp(1602, 14, I), cam(1660, 13, 20), robo(1700, -13, D, 7, -14.3), esp(1760, -14.2, D, 1), cam(1800, 13, 20, 1), cam(1935, -13, 22), cam(1960, 12.6, 26, 1), esp(2052, -14, D), cam(2150, 13, 18, 1), esp(2230, 14, I, 1), cam(2300, -13, 22), ven(2430, 14.3, I), esp(2434, 13.1, -0.4), esp(2438, 14, I, 1), cam(2500, 13, 20, 1),
  esp(2566, -14, D), esp(2568, -14.4, -2.3, 1), esp(2570.5, -13.8, D), cam(2640, -13, 20), robo(2700, 13, I, 6, 14.3), cam(2760, 13, 20, 1), esp(2880, 14.4, I), esp(2882, 14.1, 2.4, 1), cam(2900, -13, 18), cam(3000, 13, 22), esp(3060, 14, I, 1), cam(3140, -12.8, 24, 1), esp(3200, -14, D), cam(3330, 13, 20), robo(3410, -13, D, 6, -14.3), ven(3476, 14.3, I), cam(3500, 13, 20, 1),
  cam(3630, 13, 26), cam(3700, -13, 20, 1), robo(3742, 13, I, 7, 14.3), esp(3830, -14, D, 1), cam(3900, 13, 20), esp(4030, 14, I), cam(4080, 13, 20, 1), cam(4160, -13, 22), esp(4262, 14, I, 1), cam(4330, -13, 20, 1), ven(4406, 14.3, I), cam(4480, 13, 22), cam(4560, -13, 20), esp(4640, 14, I, 1), cam(4700, 13, 22, 1), cam(4740, -13, 20),
];

/** Árboles puestos a mano: [especie, s, lat, ancho, alto]. */
const VERDE = [];
const monte = (n, s0, s1, l0, l1, sp, seed, k = 1) => { for (let i = 0; i < n; i++) { const s = s0 + hash(i, seed) * (s1 - s0), l = l0 + hash(i, seed + 1) * (l1 - l0), q = (0.95 + hash(i, seed + 2) * 0.55) * k; VERDE.push([sp[Math.floor(hash(i, seed + 3) * sp.length)], s, l, q, q * (0.95 + hash(i, seed + 4) * 0.3)]); } };
monte(26, 905, 952, -110, -18, ['tipa', 'eucalipto', 'platano'], 1101, 1.15); monte(34, 1000, 1036, -118, -20, ['tipa', 'platano', 'eucalipto', 'paraiso'], 1111, 1.2); monte(18, 996, 1026, 20, 96, ['tipa', 'paraiso'], 1121, 1.1); monte(9, 850, 900, -80, -50, ['tipa', 'paraiso'], 1131); monte(10, 646, 730, -110, -98, ['eucalipto', 'pino'], 1141);
monte(46, 1884, 2052, 22, 84, ['tipa', 'platano', 'eucalipto', 'pino', 'cipres'], 1151, 1.2); monte(9, 1736, 1786, -27, -18, ['tipa', 'paraiso'], 1161); monte(12, 1848, 1890, -80, -19, ['tipa', 'platano', 'paraiso'], 1171, 1.1); monte(20, 2858, 2960, 20, 56, ['tipa', 'platano', 'paraiso'], 1181, 1.1); monte(20, 3130, 3256, -66, -20, ['tipa', 'platano', 'eucalipto'], 1191, 1.1); monte(6, 4062, 4106, 18, 32, ['tipa', 'paraiso'], 1201);
const PALMS = [...[2136, 2142, 2148, 2154, 2160].map((s, i) => [s, -24 - i * 13, 0.56, 1.25 + hash(i, 1211) * 0.3]), [1740, -18.5, 0.55, 1.3], [1752, -18.5, 0.55, 1.45], [2832, 20, 0.56, 1.4], [2846, 21, 0.56, 1.3], [2874, 18, 0.6, 1.5], [2904, 18, 0.6, 1.45], [2946, 19, 0.58, 1.5], [3150, -19, 0.6, 1.5], [3172, -19, 0.6, 1.4], [3206, -19, 0.6, 1.55], [3228, -19, 0.6, 1.4], [1978, 30, 0.6, 1.6], [1958, 30, 0.6, 1.7]];
const CAPILLA = { s: 2608, lat: -29 }, QUINTA = [1880, 2056], GALPON = [3616, 3768], DILIGENCIA = { s: 1014, lat: -36 };

const LARGO = { sedan: 2.5, taxi: 2.5, taxiE: 2.5, pick: 2.9, truck: 4.4, bus: 6.3 };
/** Autos estacionados junto al cordón, fuera del viaducto, el arroyo y las esquinas. */
function estacionados(R) {
  const L = [], c = [0xf2f2f0, 0x9aa1a8, 0x9c2f2b, 0x2b3036, 0xd9d5cc, 0x35557d, 0x4d5a40]; let i = 0;
  for (let s = 40; s < 4740; s += 15 + hash(i, 1221) * 26, i++) { const k = hash(i, 1222) < 0.55 ? 1 : -1; if ((s > 462 && s < 1006) || R.crossings.some((q) => Math.abs(q[0] - s) < 17) || R.names.some((q) => Math.abs(q[0] - s) < 11) || hash(i, 1223) < 0.22) continue; const h = hash(i, 1224), m = h < 0.7 ? 'sedan' : h < 0.84 ? 'pick' : h < 0.93 ? 'taxi' : h < 0.97 ? 'taxiE' : 'truck'; L.push([m, s, k * K, k > 0 ? 0 : Math.PI, ...(m === 'sedan' || m === 'pick' ? [c[Math.floor(hash(i, 1225) * 7)]] : [])]); }
  return L;
}

/** Datos del barrio: relieve, viaducto y lotes que se modelan aparte. */
export function avenidaMolino(R) {
  R.viaducto = true; R.dip = dipMolino;
  R.relief = { profile: PROFILE, end: FIN, early: [860, 1090], prepare: (Q, P) => { const v = new THREE.Vector3(), L = [[956, -18.5], [987, -18.5], [983, 18.5], [961, 18.5]]; Q.floors.push({ kind: 'w', p: L.map(([s, l]) => { P.toWorld(s, l, 0, v); return new THREE.Vector2(v.x, v.z); }) }); } };
  R.crossings = R.crossings.filter((c) => c[0] < 462 || c[0] > 1010);
  // la fila de comercios deja lugar a la callecita que corre al pie del viaducto
  R.buildings = R.buildings.map((b) => { const a = Math.abs(b.lat); return b.s > 480 && b.s < 802 && a < 95 ? { ...b, lat: b.lat + Math.sign(b.lat) * 3.5 * Math.min(1, (95 - a) / 40) } : b; });
  const tapa = (b) => { const r = Math.max(b.w, b.d) / 2, a = Math.abs(b.lat); if (a < 235 && Math.abs(via(b.lat) - b.s) / 1.43 < 5.5 + r * 0.95) return true; if (b.s > 935 && b.s < 1008 && a < 60 && Math.abs(b.s - 972) < 18 + b.d / 2) return true; return false; };
  const libre = [[1880, 2060, 14, 46], [CAPILLA.s - 17, CAPILLA.s + 17, -52, -14], [GALPON[0] - 4, GALPON[1] + 4, 14, 38], [846, 900, -58, -14], [640, 734, -90, -14]];
  R.buildings = R.buildings.filter((b) => !tapa(b) && !libre.some(([a, z, l, m]) => b.s > a && b.s < z && b.lat > l && b.lat < m));
  for (let s = GALPON[0], i = 0; s < GALPON[1] - 2; s += 25.4, i++) R.buildings.push({ s: s + 12.7, lat: 27, h: 8.6 + (i % 2) * 0.5, w: 23, d: 25.2, yaw: 0, galpon: true });
  R.buildings.sort((a, b) => a.s - b.s);
  R.quietos = estacionados(R); R.solids = R.quietos.map(([k, s, lat]) => [s, lat, LARGO[k], 1.25]);
  const step = 650 / 109, bare = [[466, 1004, 0], [QUINTA[0], QUINTA[1], 1], [CAPILLA.s - 14, CAPILLA.s + 14, -1]];
  R.trees = R.trees.map((t, i) => { const s = (R.treeFirst + i) * step, k = Math.sign(t); return t && (bare.some(([a, z, q]) => s > a && s < z && (!q || q === k)) || R.solids.some((p) => Math.sign(p[1]) === k && Math.abs(p[0] - s) < p[2] + 1.6)) ? 0 : t; });
  R.treeSize = 1.2; R.palms = [...(R.palms ?? []), ...PALMS];
}

/** Retrato de mural inventado: planos de color, sin copiar a nadie. */
function retrato(x, w, h, i) {
  const fondo = ['#1f6f78', '#d98a2b', '#a23b3b', '#3c4f86', '#5b7f45', '#8a4f7d'][i % 6], piel = ['#c98d63', '#8d5a3c', '#e0b08a', '#a86f4a', '#6f452f', '#d49c78'][i % 6], pelo = ['#1d1a1c', '#dcd6cc', '#5a3422', '#241c18', '#b9b2a8', '#7a3b22'][i % 6], ropa = ['#e9d9b0', '#2f4d5c', '#e3b23c', '#d2553f', '#f0ece0', '#27563f'][i % 6], c = w / 2;
  x.fillStyle = fondo; x.fillRect(0, 0, w, h); x.globalAlpha = 0.35; for (let j = 0; j < 9; j++) { x.fillStyle = j % 2 ? '#ffffff' : '#111111'; x.beginPath(); x.arc(hash(j, 1300 + i) * w, hash(j, 1310 + i) * h, 14 + hash(j, 1320 + i) * 46, 0, 7); x.globalAlpha = 0.06; x.fill(); } x.globalAlpha = 1;
  x.fillStyle = pelo; x.beginPath(); x.ellipse(c, h * 0.36, w * 0.27, h * 0.23, 0, 0, 7); x.fill(); if (i % 2) x.fillRect(c - w * 0.27, h * 0.36, w * 0.54, h * 0.24);
  x.fillStyle = ropa; x.beginPath(); x.moveTo(0, h); x.quadraticCurveTo(w * 0.08, h * 0.68, c, h * 0.66); x.quadraticCurveTo(w * 0.92, h * 0.68, w, h); x.fill();
  x.fillStyle = piel; x.fillRect(c - w * 0.09, h * 0.52, w * 0.18, h * 0.18); x.beginPath(); x.ellipse(c, h * 0.4, w * 0.2, h * 0.2, 0, 0, 7); x.fill();
  x.fillStyle = 'rgba(30,14,10,.24)'; x.beginPath(); x.ellipse(c + w * 0.1, h * 0.42, w * 0.1, h * 0.18, 0, 0, 7); x.fill(); x.fillStyle = pelo; x.beginPath(); x.ellipse(c, h * 0.25, w * 0.21, h * 0.075, 0, 0, 7); x.fill();
  x.fillStyle = '#1b1512'; for (const k of [-1, 1]) { x.beginPath(); x.ellipse(c + k * w * 0.08, h * 0.385, w * 0.026, h * 0.011, 0, 0, 7); x.fill(); x.fillRect(c + k * w * 0.08 - w * 0.035, h * 0.352, w * 0.07, h * 0.01); }
  x.strokeStyle = 'rgba(60,24,16,.75)'; x.lineWidth = w * 0.013; x.beginPath(); x.moveTo(c + w * 0.01, h * 0.39); x.lineTo(c + w * 0.03, h * 0.45); x.lineTo(c - w * 0.01, h * 0.455); x.stroke(); x.strokeStyle = '#8c3a34'; x.lineWidth = w * 0.022; x.beginPath(); x.arc(c, h * 0.47, w * 0.075, 0.45, 2.7); x.stroke();
}

const RUBROS = [['CALZADOS', '#7c2420', '#fff'], ['MODAS', '#17181b', '#f2b9cf'], ['ÓPTICA', '#e6eef2', '#1c49ad'], ['TIENDA EL PASO', '#c8202a', '#fff'], ['BAZAR', '#e0a21a', '#17181b'], ['FARMACIA', '#e6eef2', '#1f6b43'], ['LIBRERÍA', '#1c49ad', '#f6e27a'], ['MUEBLERÍA', '#5a3b22', '#f3e6c4'], ['ROPA DE BEBÉ', '#8fc4dc', '#23334a'], ['HELADERÍA', '#d987a4', '#fff'], ['CELULARES', '#23262b', '#58d0e6'], ['JOYERÍA', '#1b1e22', '#e8c869'], ['DEPORTES', '#1f7a4c', '#fff'], ['PANADERÍA', '#e9dcb8', '#7c2f1c'], ['LENCERÍA', '#6d2f73', '#fff'], ['ELECTRODOMÉSTICOS', '#173a86', '#f6c21c'], ['COTILLÓN', '#b7386a', '#f6e27a'], ['TELAS', '#d8cdb0', '#4a2836'], ['PELUQUERÍA', '#efece4', '#b7386a'], ['BAR EL VIADUCTO', '#1d4c3c', '#f3e6c4'], ['FERRETERÍA', '#1f5fae', '#fff'], ['QUINIELA', '#173a86', '#f6c21c'], ['ROTISERÍA', '#a8201d', '#f7e7b8'], ['PAÑALERA', '#e07a1c', '#fff'], ['AUTOPARTES', '#d9dcdc', '#b0231d'], ['VETERINARIA', '#127a78', '#fff'], ['GOMERÍA', '#e0701a', '#17181b'], ['COBRANZAS', '#1c49ad', '#fff'], ['FLORERÍA', '#e6efe0', '#3f7a3a'], ['CERRAJERÍA', '#e9e6da', '#b0231d']];

export class PasoMolino extends LaTeja {
  constructor(city) { super(city); this.people = GENTE; }

  _compose(R, P, v) {
    this.quietos = R.quietos; this.y0 = (s, l) => -R.dip(s, l); this.base = (f, k) => -R.dip(f.s, k * (f.lat + f.w / 2));
    this._suelos(P, v); this._casas(R); this._murales(R); this._plazaDeportes(); this._terminal(); this._feria(); this._prado(); this._colegio(R); this._quinta(); this._plazas(); this._galpones(); this._calle(R); this._postes(P, v); this._trees(P, v);
  }

  _art() {
    const A = new Atlas(2048, 2200), W = '#ffffff', T = (...a) => A.text(...a), U = this.atlas = {};
    U.rubro = RUBROS.map(([t, bg, fg]) => T(420, 74, bg, [[t, 0.84, fg]])); U.cara = [0, 1, 2, 3, 4, 5].map((i) => A.add(290, 400, (x, w, h) => retrato(x, w, h, i)));
    U.shut = A.add(300, 180, (x, w, h) => { for (let i = 0; i < h; i += 9) { x.fillStyle = i % 18 ? '#8d9296' : '#666b6f'; x.fillRect(0, i, w, 9); } });
    U.price = A.add(150, 200, (x, w, h) => { x.fillStyle = '#23282a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#8a6a44'; x.lineWidth = 10; x.strokeRect(0, 0, w, h); ['REMERAS 250', 'MEDIAS 3x100', 'GORROS 190', 'CHORIZO 160', 'TORTAS 40'].forEach((t, i) => { x.fillStyle = ['#f6e27a', '#f3f1ea', '#8fd3a6', '#f3a6a0', '#f3f1ea'][i]; x.font = '700 18px Comic Sans MS, Arial'; x.fillText(t, 16, 40 + i * 33, w - 28); }); });
    U.pitch = A.add(500, 320, (x, w, h) => { for (let i = 0; i < 10; i++) { x.fillStyle = i % 2 ? '#4d7a34' : '#5a893c'; x.fillRect((w / 10) * i, 0, w / 10 + 1, h); } x.strokeStyle = '#eef0e8'; x.lineWidth = 3; x.strokeRect(12, 12, w - 24, h - 24); x.beginPath(); x.moveTo(w / 2, 12); x.lineTo(w / 2, h - 12); x.stroke(); x.beginPath(); x.arc(w / 2, h / 2, 42, 0, 7); x.stroke(); for (const a of [12, w - 82]) x.strokeRect(a, h / 2 - 80, 70, 160); });
    U.court = A.add(330, 190, (x, w, h) => { x.fillStyle = '#2f6fd0'; x.fillRect(0, 0, w, h); x.fillStyle = '#c9482c'; x.fillRect(0, 0, w, 16); x.fillRect(0, h - 16, w, 16); x.strokeStyle = '#eef0ee'; x.lineWidth = 5; x.strokeRect(20, 26, w - 40, h - 52); x.beginPath(); x.moveTo(w / 2, 26); x.lineTo(w / 2, h - 26); x.stroke(); x.beginPath(); x.arc(w / 2, h / 2, 28, 0, 7); x.stroke(); });
    U.uy = A.add(180, 120, (x, w, h) => { x.fillStyle = '#f6f8f8'; x.fillRect(0, 0, w, h); x.fillStyle = '#2f62b4'; for (let i = 0; i < 4; i++) x.fillRect(0, (h / 9) * (i * 2 + 1), w, h / 9); x.fillStyle = '#f6f8f8'; x.fillRect(0, 0, 66, 66); x.fillStyle = '#e8b820'; x.beginPath(); x.arc(33, 33, 18, 0, 7); x.fill(); });
    U.g1 = A.mural(760, 100, 'PASO MOLINO VIVE', 1401, ['#2f8a4c', '#f0b920', '#2c62b4']); U.g2 = A.mural(760, 100, 'EL PRADO ES DE TODOS', 1411); U.g3 = A.mural(760, 100, 'BELLA VISTA · MURGA Y TABLADO', 1421, ['#b7386a', '#1f8fb5', '#e0a21a']); U.g4 = A.mural(620, 100, 'ARROYO SECO', 1431, ['#c8362c', '#2c62b4']);
    const placa = (t, s) => T(520, 96, '#1d4c9c', s ? [[t, 0.56, W], [s, 0.3, '#ffe29c']] : [[t, 0.8, W]], { edge: W }); U.est = T(620, 100, '#efece0', [['PASO MOLINO', 0.8, '#24457c']], { edge: '#24457c' }); U.dep = placa('PLAZA DE DEPORTES'); U.prado = placa('PRADO', 'ARROYO MIGUELETE'); U.bella = placa('PLAZA BELLA VISTA'); U.suarez = placa('PLAZA SUÁREZ');
    U.term = T(520, 90, '#1f6b43', [['TERMINAL PASO MOLINO', 0.8, W]]); U.esc = T(520, 84, '#e9ecec', [['ESCUELA PÚBLICA', 0.8, '#1f4f8c']]); U.cole = T(620, 90, '#d9cba6', [['COLEGIO DEL BULEVAR', 0.8, '#5a2a1c']]); U.gal = T(900, 100, '#8c4636', [['DEPÓSITO ARROYO SECO', 0.82, '#efe6cf']]); U.super = T(620, 100, '#1f5fae', [['SÚPER AGRACIADA', 0.8, W]]); U.nob = T(300, 120, '#c8202a', [['FERIA', 0.5, W], ['TODOS LOS DÍAS', 0.3, '#f6e27a']]);
    const map = canvasTexture(A.c, { srgb: true, repeat: false }); map.anisotropy = 8; this.signMat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }

  _suelos(P, v) {
    const pos = [], col = [], idx = [], c = new THREE.Color(), mix = (a, b) => [new THREE.Color(a), new THREE.Color(b)], lad = mix(0x86654f, 0x735644), losa = mix(0x77736a, 0x66625a), tierra = mix(0x7a684c, 0x67583f), pasto = mix(0x4a6a30, 0x66733a);
    const paño = (s0, s1, l0, l1, [a, b], y, seed) => { const [p, q] = l0 < l1 ? [l0, l1] : [l1, l0], ns = Math.max(1, Math.round((s1 - s0) / 6)), nl = Math.max(1, Math.round((q - p) / 6)), o = pos.length / 3; for (let i = 0; i <= ns; i++) for (let j = 0; j <= nl; j++) { const s = s0 + ((s1 - s0) * i) / ns, l = p + ((q - p) * j) / nl; P.toWorld(s, l, y + (s > ZONA.S0 && s < ZONA.S1 && Math.abs(l) > 15.3 ? this.y0(s, l) : 0), v); pos.push(v.x, v.y, v.z); c.copy(a).lerp(b, hash(i * 53 + j, seed)).toArray(col, col.length); if (i && j) { const k = o + i * (nl + 1) + j; idx.push(k - nl - 2, k - nl - 1, k - 1, k - nl - 1, k, k - 1); } } };
    paño(848, 900, -19, -44, losa, 0.05, 71); paño(1006, 1022, -28, -44, lad, 0.06, 72); paño(1000, 1036, -23, -26, tierra, 0.05, 73); paño(QUINTA[0], QUINTA[1], 15.8, 82, pasto, 0.075, 74); paño(1964, 1972, 15.2, 50, tierra, 0.1, 75); paño(2140, 2148, -15.2, -132, lad, 0.09, 76); paño(CAPILLA.s - 15, CAPILLA.s + 15, -14.6, -19, losa, 0.15, 77);
    paño(2862, 2908, 27, 31, lad, 0.1, 78); paño(2882, 2888, 15.2, 57, lad, 0.105, 79); paño(3176, 3200, -15.2, -48, lad, 0.1, 80); paño(1748, 1766, -15.2, -26, lad, 0.1, 81); paño(1862, 1868, -15.2, -76, lad, 0.1, 82); paño(GALPON[0], GALPON[1], 13.6, 15.6, losa, 0.15, 83);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); this.city._add(g, this.city.floor, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
  }

  /** Frentes: casi todo comercio en Belvedere y el viaducto, mezcla en el resto. */
  _casas(R) {
    const U = this.atlas, tono = [0xd8cfb8, 0xc7bca2, 0xb9ab8c, 0xcdbf9e, 0xa8b0a4, 0xb87a58, 0xd4c39a, 0x9fb0b4, 0xc9a07c, 0xe0d8c4, 0xb0694c, 0xbcb6a8, 0xd6d2c6, 0x9a8f7e, 0xc4a890, 0x7f9aa8], toldo = [0xa8201d, 0x1f55b0, 0x1f7a4c, 0x7c2420, 0x23262b, 0xe0a21a], hecho = new Set(), clave = (s, k) => `${k}|${s}`; let n = 0;
    const cuanto = (s) => (s < 470 ? 0.86 : s < 905 ? 0.96 : s < 1300 ? 0.55 : s < 2300 ? 0.26 : s < 2800 ? 0.5 : s < 3400 ? 0.34 : s < 4000 ? 0.45 : 0.5);
    for (const [i, b] of R.buildings.entries()) {
      if (b.galpon || b.s < 10 || b.s > 4860 || b.d < 5) continue; const k = Math.sign(b.lat), f = this._front(R, b.s, k); if (!f || f.s !== b.s || f.lat !== Math.abs(b.lat) - b.w / 2 || hecho.has(clave(f.s, k))) continue; hecho.add(clave(f.s, k));
      const q = hash(i, 1501), com = q < cuanto(b.s); if (!com && b.h > 9.5) continue; const cerr = com && hash(i, 1502) < 0.2, uv = com ? U.rubro[(n++ * 7 + Math.floor(hash(i, 1503) * 3)) % RUBROS.length] : undefined;
      this._frente(R, b.s, k, { c: tono[Math.floor(hash(i, 1504) * tono.length)], uv, ...(com && { win: cerr ? 'shut' : 1 }), ...(com && !cerr && hash(i, 1505) < 0.5 && { awn: toldo[Math.floor(hash(i, 1506) * toldo.length)] }), bal: b.h > 5.6 && hash(i, 1507) < 0.5 ? 1 : 0 });
    }
  }

  /** Retratos sobre las medianeras que miran al viaducto y pintadas en muros bajos. */
  _murales(R) {
    const U = this.atlas; let n = 0; // la cara del costado que se ve al subir: mira hacia atrás (s menor)
    for (const [i, b] of R.buildings.entries()) {
      if (n >= 6 || b.s < 380 || b.s > 930 || Math.abs(b.lat) - b.w / 2 > 27 || b.h < 6.2 || b.w < 7) continue; const c = b.s - b.d / 2, k = Math.sign(b.lat); if (R.buildings.some((q, j) => j !== i && Math.sign(q.lat) === k && Math.abs(q.lat - b.lat) < (q.w + b.w) / 2 - 1 && q.s < b.s && q.s + q.d / 2 > c - 6 && q.h > 3)) continue;
      const h = Math.min(b.h - 0.9, 8.4), w = Math.min(b.w - 1, h * 0.725); this.sign(w, w / 0.725, U.cara[n++], b.s, b.lat, this.y0(b.s, b.lat) + b.h - 0.5 - w / 1.45, -b.yaw, [0, 0, b.d / 2 + 0.06]);
    }
    this._muro(1888, 1956, 15.5, 1.3, 0xc9c2b0); this._muro(1974, 2052, 15.5, 1.3, 0xc9c2b0); this._muro(3790, 3812, -15.4, 2.6, 0xb9b4a6, [U.g4, null]); this._muro(1118, 1134, 15.4, 2.4, 0xc4bca8, [U.g2]); this._muro(3032, 3052, 15.4, 2.4, 0xb9b4a6, [U.g3]);
  }

  // ------------------------------------------------------------------ al pie del viaducto
  _plazaDeportes() {
    const U = this.atlas, y = (s, l) => this.y0(s, l) + 0.1; this.sign(74, 46, U.pitch, 684, -62, 0, 0, [0, 0, 0]); const g = this.flat.pop(); // la cancha va acostada
    { const P = this.city.path, a = new THREE.Vector3(), p = [], uv = [], [u0, v0, u1, v1] = U.pitch, N = 12, M = 8, S = (i) => 664 + (i / N) * 66, L = (j) => -44 - (j / M) * 44; for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) for (const [d, e] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) { const s = S(i + d), l = L(j + e); P.toWorld(s, l, y(s, l), a); p.push(a.x, a.y, a.z); uv.push(u0 + ((u1 - u0) * (i + d)) / N, v0 + ((v1 - v0) * (j + e)) / M); } g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); this.flat.push(g); }
    for (const s of [665, 729]) this.put([rod([0, 0, -3.6], [0, 2.4, -3.6], 0.06, WHITE, 6), rod([0, 0, 3.6], [0, 2.4, 3.6], 0.06, WHITE, 6), rod([0, 2.4, -3.6], [0, 2.4, 3.6], 0.06, WHITE, 6)], s, -66, y(s, -66), I);
    for (const [s, l] of [[660, -42], [732, -42], [660, -90], [732, -90]]) this.put([cyl(0.12, 0.2, 13, 8, { ...STEEL, pos: [0, 6.5, 0] }), box(1.8, 0.9, 0.3, { color: 0xfff2d8, glow: 1.4, pos: [0, 12.8, 0] })], s, l, y(s, l));
    for (let s = 648; s < 734; s += 4) this.put([box(0.3, 0.8, 4.04, { ...wall(0x8fa9b8), pos: [0, 0.4, 0] }), box(0.04, 0.05, 4, { ...STEEL, pos: [0, 2.6, 0] }), ...[0, 1, 2, 3].map((i) => box(0.05, 1.9, 0.05, { ...STEEL, pos: [0, 1.7, -1.5 + i] }))], s + 2, -19.4, this.y0(s + 2, -19.4), 0, 0);
    this.put([box(0.2, 1.3, 6.6, { ...DARK, pos: [0, 3.4, 0] }), ...[-2.6, 2.6].map((z) => rod([0, 0, z], [0, 3, z], 0.06, STEEL, 6))], 690, -19.8, this.y0(690, -19.8)); this.sign(6.4, 1.18, U.dep, 690, -19.8, this.y0(690, -19.8) + 3.4, I, [0, 0, 0.12]); this._juegosEn(652, -30); this._juegosEn(716, -28);
  }
  _juegosEn(s, l) { const put = this.put, y = this.y0(s, l); this.put = (p, a, b, h, ...r) => put(p, a, b, h + y, ...r); this._juegos(s, l); this.put = put; }

  _terminal() {
    const U = this.atlas, y = this.y0(872, -32); this.put([box(6, 0.24, 40, { color: 0xc9cdc8, rough: 0.5, metal: 0.3, surf: SURF.metal, pos: [0, 4, 0] }), box(6.1, 0.4, 40.1, { color: 0x1f6b43, rough: 0.5, pos: [0, 3.75, 0] }), ...[-17, -8.5, 0, 8.5, 17].map((z) => box(0.35, 4, 0.35, { ...CON, pos: [0, 2, z] })), box(1.6, 0.2, 38, { ...CON, pos: [0, 0.1, 0] }), ...[-13, -4, 5, 14].map((z) => box(0.5, 0.08, 3, { ...WOOD, pos: [0, 0.65, z] }))], 872, -26, this.y0(872, -26)); this.sign(9, 1.5, U.term, 872, -26, this.y0(872, -26) + 4.7, I, [0, 0, 3.05]); this.yTerm = y;
    // parada de taxis en la callecita
    this.put([box(0.08, 2.6, 0.08, { ...DARK, pos: [0, 1.3, 0] }), box(0.9, 0.5, 0.06, { color: 0xe0a21a, glow: 0.6, pos: [0, 2.4, 0] })], 780, -15.8, this.y0(780, -15.8), 0, 0);
  }

  /** Puestos fijos: ropa, gorros y chucherías antes de subir y al bajar del viaducto. */
  _feria() {
    const U = this.atlas, col = [0x1f55b0, 0xe9e8e3, 0xc8202a, 0x1f7a4c, 0xe0a21a, 0x7a2f45];
    [[322, -14.4], [328, -14.4], [408, 14.4], [413, 14.4], [418, 14.4], [423, 14.4], [912, 14.4], [917, 14.4], [922, 14.4], [927, 14.4], [932, 14.4], [1178, 14.4], [3474, 14.4], [4404, 14.4]].forEach(([s, l], i) => this._gazebo(s, l + Math.sign(l) * 0.9, col[i % 6], i)); for (const [s, l, L, q] of [[336, -14.2, 4.5, 1601], [400, 14.2, 4, 1611], [938, 14.2, 4.5, 1621], [214, 14.3, 3.5, 1631], [2430, 14.3, 4, 1641]]) this._manta(s, l, L, q);
    for (const [s, l] of [[405, 13.6], [910, 13.6], [330, -13.4]]) this._price(s, l, 0.2); this.put([rod([0, 0, 0], [0, 3, 0], 0.05, STEEL, 6), box(2.2, 0.95, 0.06, { ...DARK, pos: [0, 2.8, 0] })], 906, 13.2, CURB_H, 0, 0); this.sign(2.1, 0.86, U.nob, 906, 13.2, CURB_H + 2.8, 0, [0, 0, 0.05]);
  }

  // ------------------------------------------------------------------ el Prado: monumento de la diligencia
  _prado() {
    const U = this.atlas, { s, lat } = DILIGENCIA, y = this.y0(s, lat), br = { color: 0x4a4636, rough: 0.42, metal: 0.65 }, o = [box(4.4, 0.9, 15, { ...GREY, pos: [0, 0.45, 0] }), box(3.4, 0.5, 14, { ...CON, pos: [0, 1.1, 0] })], Y = 1.35;
    o.push(box(1.7, 1.7, 2.9, { ...br, pos: [0, Y + 1.75, 4] }), box(1.9, 0.14, 3.3, { ...br, pos: [0, Y + 2.66, 4] }), box(1.3, 0.5, 1.4, { ...br, pos: [0, Y + 2.95, 4.4] }), box(1.5, 0.5, 0.8, { ...br, pos: [0, Y + 1.9, 2.1] }), box(0.35, 0.8, 0.3, { ...br, pos: [0.2, Y + 2.5, 2.2] }), part(new THREE.SphereGeometry(0.17, 8, 6), { ...br, pos: [0.2, Y + 3.05, 2.2] }));
    for (const x of [-0.95, 0.95]) for (const [z, r] of [[5.1, 0.78], [2.6, 0.6]]) { o.push(part(new THREE.TorusGeometry(r, 0.07, 6, 18).rotateY(I), { ...br, pos: [x, Y + r, z] })); for (let i = 0; i < 4; i++) o.push(rod([x, Y + r + Math.sin(i * 0.785) * r, z + Math.cos(i * 0.785) * r], [x, Y + r - Math.sin(i * 0.785) * r, z - Math.cos(i * 0.785) * r], 0.03, br, 4)); }
    for (const [x, z] of [[-0.6, -0.4], [0.6, -0.1], [-0.6, -3], [0.6, -2.7], [0, -5.4]]) { const c = { ...br, color: 0x524b38 }, h = Y + 1.35; o.push(part(new THREE.SphereGeometry(0.42, 10, 8), { ...c, scale: [0.85, 0.95, 2], pos: [x, h, z] }), rod([x, h + 0.1, z - 0.65], [x, h + 0.85, z - 1.15], 0.17, c, 7), rod([x, h + 0.9, z - 1.05], [x, h + 0.6, z - 1.6], 0.12, c, 7), rod([x, h + 0.1, z + 0.75], [x, h - 0.5, z + 1.05], 0.05, c, 5)); for (const [a, b, q] of [[-0.18, -0.55, -0.35], [0.18, -0.5, 0.12], [-0.18, 0.55, 0.3], [0.18, 0.5, -0.2]]) o.push(rod([x + a, h - 0.2, z + b], [x + a, Y + 0.62, z + b + q], 0.08, c, 5), rod([x + a, Y + 0.62, z + b + q], [x + a, Y, z + b + q * 0.4], 0.055, c, 5)); }
    this.put(o, s, lat, y, 0.5); this.put([rod([-1.4, 0, 0], [-1.4, 2.6, 0], 0.05, STEEL, 6), rod([1.4, 0, 0], [1.4, 2.6, 0], 0.05, STEEL, 6), box(3.6, 0.72, 0.06, { ...STEEL, pos: [0, 2.5, 0] })], 1006, -16.4, this.y0(1006, -16.4)); this.sign(3.5, 0.65, U.prado, 1006, -16.4, this.y0(1006, -16.4) + 2.5, 0, [0, 0, 0.05]);
    const banco = (a, l, g) => { const h = this.y0(a, l), put = this.put; this.put = (p, b, c, e, ...r) => put(p, b, c, e + h, ...r); this._banco(a, l, g); this.put = put; }; for (const [a, l] of [[1002, -21], [1012, -21.4], [1022, -21], [1006, 22], [930, -22], [920, -22]]) banco(a, l, l < 0 ? Math.PI : 0); this._parada(1010, -14.7); this._parada(1068, 14.7); this._parada(400, -14.7); this._parada(2232, 14.7); this._parada(3062, 14.7); this._parada(4264, 14.7);
  }

  // ------------------------------------------------------------------ escuela, colegio y capilla
  _bandera(s, l, y = 0) { this.put([cyl(0.05, 0.07, 8, 8, { ...WHITE, pos: [0, 4, 0] })], s, l, y); for (const q of [0.4, 0.4 + Math.PI]) this.sign(1.9, 1.27, this.atlas.uy, s, l, y + 7.2, q, [q > 1 ? -1 : 1, 0, 0.02]); }
  _colegio(R) {
    const U = this.atlas, f = this._front(R, 1080, 1); if (f) { this.sign(7, 1.13, U.esc, f.s, f.lat, 4.6, D, [0, 0, 0.16]); this._bandera(f.s - 7, f.lat - 0.9); } const g = this._front(R, 2570, -1) ?? this._front(R, 2560, -1); if (g) this.sign(9, 1.3, U.cole, g.s, -g.lat, 5, I, [0, 0, 0.16]); this._bandera(2588, -15.4);
    // capilla: nave a dos aguas, torre con aguja, rosetón y pórtico (neogótica sencilla, no copia una iglesia)
    const { s, lat } = CAPILLA, p = { color: 0xc9b893, rough: 0.88, surf: SURF.concrete }, b = { color: 0xe2d8bf, rough: 0.85, surf: SURF.concrete }, t = { color: 0x4d5257, rough: 0.6 }, x0 = 10, o = [box(20, 10, 13, { ...p, pos: [0, 5, 0] })], a = 0.82;
    for (const k of [-1, 1]) o.push(box(20.6, 0.25, 10, { ...t, rot: [k * a, 0, 0], pos: [0, 13.4, k * 3.3] })); o.push(part(new THREE.ExtrudeGeometry(new THREE.Shape([[-6.5, 0], [6.5, 0], [0, 6.95]].map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.8, bevelEnabled: false }).rotateY(I), { ...p, pos: [x0 - 0.75, 10, 0] }));
    for (const z of [-6.2, -2.6, 2.6, 6.2]) o.push(box(0.8, 11, 0.8, { ...b, pos: [x0 + 0.1, 5.5, z] }), part(new THREE.ConeGeometry(0.6, 1.8, 4), { ...b, pos: [x0 + 0.1, 11.9, z] })); o.push(cyl(1.7, 1.7, 0.2, 24, { ...b, rot: [0, 0, I], pos: [x0 + 0.1, 10.6, 0] }), cyl(1.35, 1.35, 0.26, 20, { color: 0x2f4f86, rough: 0.2, metal: 0.3, glow: 0.12, rot: [0, 0, I], pos: [x0 + 0.12, 10.6, 0] })); for (let i = 0; i < 6; i++) o.push(rod([x0 + 0.28, 10.6 + Math.sin(i * 0.5236) * 1.4, Math.cos(i * 0.5236) * 1.4], [x0 + 0.28, 10.6 - Math.sin(i * 0.5236) * 1.4, -Math.cos(i * 0.5236) * 1.4], 0.06, b, 4));
    o.push(box(0.5, 4.2, 3.4, { ...b, pos: [x0 + 0.05, 2.5, 0] }), cyl(1.7, 1.7, 0.5, 20, { ...b, rot: [0, 0, I], pos: [x0 + 0.05, 4.6, 0] }), box(0.2, 3.6, 2.5, { ...WOOD, color: 0x4f3322, pos: [x0 + 0.3, 2.2, 0] }), cyl(1.25, 1.25, 0.2, 20, { ...WOOD, color: 0x4f3322, rot: [0, 0, I], pos: [x0 + 0.3, 4, 0] })); for (let i = 0; i < 4; i++) o.push(box(0.4 + i * 0.5, 0.16, 5 - i * 0.1, { ...CON, pos: [x0 + 1.5 - i * 0.24, 0.55 - i * 0.14, 0] }));
    for (const z of [-4.4, 4.4]) o.push(box(0.14, 3.6, 1, { color: 0x2b4570, rough: 0.2, metal: 0.3, pos: [x0 + 0.06, 5.6, z] }), cyl(0.5, 0.5, 0.14, 14, { color: 0x2b4570, rough: 0.2, metal: 0.3, rot: [0, 0, I], pos: [x0 + 0.06, 7.4, z] }));
    o.push(box(5, 20, 5, { ...p, pos: [x0 - 3, 10, -9.2] }), box(5.5, 0.6, 5.5, { ...b, pos: [x0 - 3, 14.4, -9.2] }), box(5.5, 0.6, 5.5, { ...b, pos: [x0 - 3, 20, -9.2] }), part(new THREE.ConeGeometry(3.4, 10, 4).rotateY(Math.PI / 4), { ...t, pos: [x0 - 3, 25.3, -9.2] }), box(0.16, 2, 0.16, { ...DARK, pos: [x0 - 3, 31, -9.2] }), box(0.16, 0.16, 1.1, { ...DARK, pos: [x0 - 3, 31.3, -9.2] })); for (const q of [0, 1, 2, 3]) o.push(part(new THREE.BoxGeometry(0.16, 3.6, 1.6).translate(2.5, 0, 0).rotateY(q * I), { color: 0x1d2125, rough: 0.8, pos: [x0 - 3, 17.3, -9.2] }), part(new THREE.ConeGeometry(0.55, 2, 4), { ...b, pos: [x0 - 3 + (q % 2 ? 2.3 : -2.3), 21.2, -9.2 + (q > 1 ? 2.3 : -2.3)] })); this.put(o, s, lat, 0);
  }

  // ------------------------------------------------------------------ la quinta: muro, reja, portón y caserón entre los árboles
  _quinta() {
    const hierro = 0x2a3230; for (const [a, z] of [[1888, 1956], [1974, 2052]]) for (let s = a; s < z; s += 4) this.put([box(0.06, 0.07, 4, { color: hierro, rough: 0.5, metal: 0.6, pos: [0, 1.5, 0] }), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => box(0.04, 1.75, 0.04, { color: hierro, rough: 0.5, metal: 0.6, pos: [0, 0.9, -1.75 + i * 0.5] }))], s + 2, 15.5, 1.35, 0, 0);
    for (const s of [1958, 1972]) this.put([box(1.1, 4, 1.1, { ...WHITE, pos: [0, 2, 0] }), box(1.4, 0.25, 1.4, { ...CON, pos: [0, 4.1, 0] }), part(new THREE.SphereGeometry(0.45, 12, 9), { ...CON, pos: [0, 4.6, 0] })], s, 15.7, 0.05, 0, 0); this.put(Array.from({ length: 22 }, (_, i) => box(0.05, 2.9 + 0.5 * Math.sin((i / 21) * Math.PI), 0.05, { color: hierro, rough: 0.5, metal: 0.6, pos: [0, 1.6 + 0.25 * Math.sin((i / 21) * Math.PI), -6 + i * 0.57] })), 1965, 15.7, 0.05, 0, 0);
    const c = wall(0xddd2ba), m = { color: 0xf0eadb, rough: 0.85, surf: SURF.concrete }, o = [box(16, 9.5, 24, { ...c, pos: [0, 4.75, 0] }), box(16.8, 0.6, 24.8, { ...m, pos: [0, 9.6, 0] }), box(16.4, 0.4, 24.4, { ...m, pos: [0, 5, 0] }), box(5, 4, 5, { ...c, pos: [1, 11.8, 0] }), box(5.6, 0.4, 5.6, { ...m, pos: [1, 13.9, 0] }), box(3.4, 0.4, 14, { ...m, pos: [-9.4, 5, 0] }), box(3.4, 0.5, 14, { ...m, pos: [-9.4, 0.25, 0] })]; for (const z of [-6.4, -2.2, 2.2, 6.4]) o.push(cyl(0.28, 0.32, 4.4, 12, { ...m, pos: [-10.6, 2.7, z] })); for (const z of [-9.6, -5.6, 0, 5.6, 9.6]) for (const y of [2.6, 7.3]) o.push(box(0.14, 2.6, 1.3, { ...GLASS, pos: [-8.04, y, z] }), box(0.2, 0.2, 1.8, { ...m, pos: [-8.1, y + 1.5, z] })); this.put(o, 1968, 60, 0.05);
  }

  // ------------------------------------------------------------------ plazas de Bella Vista y Suárez, y plazoletas
  _estatua(s, l, H, alto = 2.6) { const b = { color: 0x3f4a40, rough: 0.42, metal: 0.6 }; this.put([box(5, 0.35, 5, { ...GREY, pos: [0, 0.17, 0] }), box(3.4, 0.4, 3.4, { ...GREY, pos: [0, 0.55, 0] }), box(1.9, H, 1.9, { ...wall(0xc2b8a2), pos: [0, 0.75 + H / 2, 0] }), box(2.3, 0.3, 2.3, { ...CON, pos: [0, 0.85 + H, 0] }), cyl(0.34, 0.5, alto * 0.62, 10, { ...b, pos: [0, 1 + H + alto * 0.31, 0] }), cyl(0.3, 0.36, alto * 0.26, 10, { ...b, pos: [0, 1 + H + alto * 0.72, 0] }), part(new THREE.SphereGeometry(alto * 0.085, 12, 9), { ...b, pos: [0, 1 + H + alto * 0.94, 0] }), rod([0.3, 1 + H + alto * 0.8, 0], [0.55, 1 + H + alto * 0.45, -0.3], 0.09, b, 6), rod([-0.3, 1 + H + alto * 0.8, 0], [-0.4, 1 + H + alto * 0.42, 0.05], 0.09, b, 6)], s, l, 0.08, l > 0 ? D : I); }
  _placa(uv, s, l) { const k = Math.sign(l); this.put([...[-1.6, 1.6].map((x) => rod([x, 0, 0], [x, 2.7, 0], 0.05, STEEL, 6)), box(4.2, 0.82, 0.06, { ...STEEL, pos: [0, 2.6, 0] })], s, l, 0.1); this.sign(4.1, 0.76, uv, s, l, 2.7, 0, [0, 0, 0.05]); this._banco(s + 8, l + k * 2, k < 0 ? Math.PI : 0); this._banco(s + 16, l + k * 2, k < 0 ? Math.PI : 0); }
  _plazas() {
    const U = this.atlas; this._placa(U.bella, 2860, 16.6); this._estatua(2885, 34, 3); this._juegos(2868, 42); this._juegos(2932, 30); this._placa(U.suarez, 3142, -16.6); this._estatua(3188, -31, 5.4, 3.2); this._juegos(3222, -30); for (const [s, l] of [[2874, 25], [2896, 25], [2940, 22], [3176, -26], [3200, -26], [3160, -34], [1742, -20], [1772, -19.5], [1856, -19], [1876, -19], [4074, 19], [4092, 19]]) this._banco(s, l, l < 0 ? Math.PI : 0); this._estatua(1757, -21.5, 1.6, 1.5); this._juegos(1874, -34);
  }

  // ------------------------------------------------------------------ depósitos de ladrillo de Arroyo Seco
  _galpones() {
    const U = this.atlas, [a, z] = GALPON, lad = { color: 0x8c4636, rough: 0.92, surf: SURF.concrete }, cl = { color: 0xb9a78c, rough: 0.88, surf: SURF.concrete }; for (const b of this.R.buildings) if (b.galpon) { this.city.frentes.vestir(b.n, { tipo: 2, tono: 0x8c4636, zoc: 0x6a5a50 }); this.city.frentes.despejar(b.n); }
    for (let s = a, i = 0; s < z - 2; s += 25.4, i++) { const m = s + 12.7, o = [box(0.5, 9.2, 25.3, { ...lad, pos: [0, 4.6, 0] }), box(0.8, 0.45, 25.4, { ...cl, pos: [0, 8.6, 0] }), box(0.66, 0.9, 25.4, { ...cl, pos: [0, 0.45, 0] }), part(new THREE.CylinderGeometry(7, 7, 0.55, 24, 1, false, 0, Math.PI).rotateX(I).rotateZ(-I).rotateY(0), { ...lad, rot: [0, I, 0], scale: [1, 0.42, 1], pos: [0, 9, 0] })];
      for (const q of [-9.6, -3.2, 3.2, 9.6]) { const puerta = i % 3 === 1 && Math.abs(q) < 5, w = 3.6, h = puerta ? 4.2 : 3, y = puerta ? 2.1 : 3.6, c = puerta ? { color: 0x3f5a4a, rough: 0.6, metal: 0.3, surf: SURF.metal } : { ...GLASS, color: 0x39454c }; o.push(box(0.3, h, w, { ...c, pos: [-0.16, y, q] }), cyl(w / 2, w / 2, 0.3, 20, { ...c, rot: [0, 0, I], pos: [-0.16, y + h / 2, q] }), box(0.4, 0.22, w + 0.5, { ...cl, pos: [-0.2, y - h / 2, q] })); if (!puerta) for (const e of [-0.9, 0, 0.9]) o.push(box(0.34, h + 1.4, 0.07, { ...DARK, pos: [-0.18, y + 0.5, q + e] })); } for (const q of [-12.6, -6.4, 0, 6.4]) o.push(box(0.85, 8.8, 0.75, { ...lad, color: 0x7d3d2f, pos: [-0.05, 4.4, q] })); this.put(o, m, 15.3, 0.05); }
    this.sign(17, 1.7, U.gal, 3692, 15.3, 7.6, D, [0, 0, 0.5]);
  }

  /** Bicicletas, contenedores, baldosas de la calle y el súper con playa. */
  _calle(R) {
    const U = this.atlas; for (const [i, s] of [66, 246, 356, 1100, 1312, 1486, 1620, 1826, 2210, 2350, 2540, 2716, 2990, 3340, 3560, 3850, 4120, 4300, 4520, 4690].entries()) { const k = i % 2 ? 1 : -1; if (R.solids.some((p) => Math.sign(p[1]) === k && Math.abs(p[0] - s) < p[2] + 1.4)) continue; this.put([box(1.3, 1.05, 1.9, { color: i % 3 ? 0x6a6f72 : 0x2f6b46, rough: 0.6, metal: 0.3, pos: [0, 0.72, 0] }), box(1.36, 0.12, 1.96, { color: 0x2f3a34, rough: 0.6, rot: [0, 0, 0.06], pos: [0, 1.32, 0] })], s, k * K, CURB_H, 0, 0); R.solids.push([s, k * K, 1.1, 0.9]); }
    let g = null; for (const b of R.buildings) if (b.s > 4200 && b.s < 4400 && b.lat > 0 && b.lat - b.w / 2 < 27 && (!g || b.d > g.d)) g = b; if (g) this.sign(16, 2.6, U.super, g.s, g.lat, Math.min(g.h - 1.6, 9), D - g.yaw, [0, 0, g.w / 2 + 0.3]);
    const E = this.city.viaducto.estacion; if (E) for (const q of [0, Math.PI]) this.sign(5, 0.8, U.est, E.s, E.l, E.h + 4.6, E.giro + q + I, [0, 0, q ? -5.4 : 8.7]);
  }

  _postes(P, v) { this._cables(P, v, [10, 456], -11.9); this._cables(P, v, [1150, 1720], -11.9); this._cables(P, v, [3420, 4140], -11.9); }

  _trees(P) { VERDE.forEach(([e, s, lat, w, h], i) => { const p = PORTE[e]; arboleda.enCalle(P, e, s, lat, this.y0(s, lat) - 0.05, { giro: hash(i, 1701) * 6.28, ancho: w * p, alto: h * p, tono: hash(i, 1702) * 0.7 }); }); }
  _lote() { return []; }
  /** Ómnibus que esperan en la terminal: [s, lat, giro, altura]. */
  _cocheras() { return [[856, -34], [871, -34], [886, -34], [864, -40.5]].map(([s, l], i) => [0, s, l, i % 2 ? Math.PI : 0, null, this.y0(s, l)]); }
}
