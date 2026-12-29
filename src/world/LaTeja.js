import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT } from '../config.js';
import { box, cyl, part, rod } from '../utils/geometry.js';
import { hash } from '../utils/math.js';
import { SURF } from './shaders/surface.glsl.js';
import { bakeModel } from '../assets/bakeModel.js';
import { bridgeCerro, whitePaint } from './CerroPuente.js';
import { PARKED, parkedMaterial } from '../entities/VehicleFactory.js';
import { LIVIANO } from '../rendering/Liviano.js';
import { Atlas, CerroAvenida, dressed } from './CerroAvenida.js';
import { BRICK, CerroRambla, CON, DARK, GLASS, GREY, STEEL, wall, WHITE, WOOD } from './CerroRambla.js';
import { canvasTexture } from './ProceduralTextures.js';
import { arboleda, PORTE } from './arboles/Arboleda.js';

/*
 * La Teja por Carlos María Ramírez: baja del puente de los Accesos, pasa Camambú, el parque de Humboldt, la feria de Plaza Lafone,
 * el supermercado, los túneles de plátanos y Luis Batlle Berres, y termina donde empieza Paso Molino. Las casas, esquinas y alturas
 * son las reales; los comercios y las pintadas, inventados. Todo en (s, lat): izquierda negativa, como se ve yendo a Paso Molino.
 */
const I = Math.PI / 2, D = -Math.PI / 2, K = 9.7, TURN = 227; // K: línea de árboles y autos en el cantero. TURN: s del Cerro + s de La Teja en el puente
/** Alturas reales sobre el agua. */
const PROFILE = [[-200, 5], [0, 6.5], [90, 8.5], [160, 10.5], [232, 16], [312, 21.5], [392, 23.8], [472, 23], [552, 25.5], [632, 27.6], [712, 26], [792, 25.6], [872, 27.6], [952, 26], [1032, 27], [1112, 29.2], [1272, 31], [1432, 30.6], [1512, 32.6], [1592, 31.4], [1672, 34], [1752, 36.4], [1832, 38.8], [1912, 37.4], [1992, 41.6], [2072, 41.4], [2152, 44.6], [2232, 46], [2392, 46.2], [2472, 45.4], [2552, 43], [2632, 40.4], [2712, 39], [2792, 38.6], [2872, 36], [2952, 33], [3032, 29.4], [3112, 27], [3192, 25], [3272, 21], [3400, 18]];

const cam = (s, lat, to, cel) => ({ k: 'camina', s, lat, to, cel: !!cel }), esp = (s, lat, yaw, cel) => ({ k: 'espera', s, lat, yaw, cel: !!cel }), ven = (s, lat, yaw) => ({ k: 'vende', s, lat, yaw }), robo = (s, lat, yaw, ds, l) => ({ k: 'robo', s, lat, yaw, to: [s + ds, l] });
const GENTE = [
  cam(168, 13, 20, 1), esp(249, -14, D), cam(256, 13, 16), ven(322, -14.3, D), esp(326, -13, 0.6), esp(349.5, -14.2, D, 1), esp(351, -13.6, D), esp(352.6, -14.4, -2.2), esp(354, -13.8, D, 1), cam(300, 13, 18), robo(395, 13, I, 6, 14.3), ven(441, -14.4, D), cam(470, 13.2, 14, 1), esp(531, 14.2, I),
  cam(566, 13, 24), cam(600, -13, 18, 1), robo(672, -13, D, 7, -14.4), esp(757, -14, D), cam(780, 13, 18, 1), esp(812, -14.2, D, 1), cam(870, -13, 20), robo(920, 13, 0.4, 6, 14.3), ven(1070, -17.4, D), cam(1100, 13, 18, 1),
  ven(1170, -15.4, D), esp(1174, -13.3, 0.5), ven(1181, -15.4, D), esp(1186, -13.2, I), ven(1192, -15.4, D), cam(1165, -12.6, 40), ven(1208, -15, D), esp(1212, -13.2, 2.6), esp(1226, -15.2, D, 1), robo(1238, -13, D, 7, -14.4),
  cam(1300, 13, 20, 1), esp(1352, -14, D, 1), cam(1390, -13, 20), ven(1500, 15, I), esp(1505, 14, I), esp(1507, 14.4, 2.4), cam(1540, 13, 16, 1), robo(1610, 13, I, 6, 14.3), cam(1690, -13, 20, 1), cam(1782, 13, 16), cam(1840, -13, 26, 1), robo(1880, 13, 0.3, 7, 14.3),
  esp(1966, -14, D, 1), cam(1985, 13, 18), ven(2017, 14.4, I), esp(2076, 14, I, 1), cam(2130, -13, 20), robo(2205, -13, D, 6, -14.3), cam(2260, 13, 18, 1), esp(2325, -14, D), cam(2380, 13, 18), esp(2462, -14, D, 1), cam(2470, 13, 14, 1), esp(2497, -13.8, D), cam(2530, -13, 24), robo(2580, 13, I, 7, 14.3), esp(2640, -14, D, 1), cam(2690, 13, 20), esp(2752, 14, I), esp(2754, 14.4, 2.5, 1), esp(2756, -14, D),
];

/** Vehículos quietos sobre el cantero: [modelo, s, lat, giro, color]. */
const QUIETOS = [
  ['truck', 166, -K, Math.PI], ['pick', 196, K, 0, 0xf2f2f0], ['sedan', 214, -K, Math.PI, 0x9aa1a8], ['taxiE', 266, K, 0], ['sedan', 274, -K, Math.PI, 0xf2f2f0], ['sedan', 292, K, 0, 0x9aa1a8], ['bus', 312, K, 0], ['sedan', 377, -K, Math.PI, 0x35557d], ['pick', 402, K, 0, 0xc22a24], ['sedan', 424, -K, Math.PI, 0xaab4c0], ['sedan', 474, K, 0, 0xf2f2f0], ['sedan', 486, K, 0, 0x4d5a40],
  ['sedan', 686, -K, Math.PI, 0x9c2f2b], ['sedan', 818, K, 0, 0xd9d5cc], ['taxi', 902, -K, Math.PI], ['sedan', 996, K, 0, 0x2b3036], ['sedan', 1120, K, 0, 0xf2f2f0], ['sedan', 1187, K, 0, 0x9c2f2b], ['sedan', 1195, K, 0, 0x9aa1a8], ['pick', 1206, K, 0, 0x2f6470], ['sedan', 1290, K, 0, 0xf2f2f0], ['sedan', 1299, K, 0, 0x2b3036], ['sedan', 1322, K, 0, 0xc9ccce], ['sedan', 1384, K, 0, 0xf4f4f2], ['sedan', 1396, K, 0, 0x4d5a40], ['pick', 1412, -K, Math.PI, 0xf2f2f0], ['sedan', 1452, -K, Math.PI, 0x35557d], ['sedan', 1492, K, 0, 0xf2f2f0], ['sedan', 1534, K, 0, 0x9aa1a8], ['taxi', 1602, K, 0], ['sedan', 1644, -K, Math.PI, 0xd9d5cc], ['sedan', 1704, K, 0, 0x9c2f2b], ['sedan', 1856, K, 0, 0x35557d], ['bus', 1984, -K, Math.PI], ['sedan', 2028, K, 0, 0xf2f2f0], ['sedan', 2098, -K, Math.PI, 0x2b3036],
  ['sedan', 2146, K, 0, 0x9aa1a8], ['pick', 2232, -K, Math.PI, 0xd9d5cc], ['sedan', 2272, K, 0, 0xf2f2f0], ['sedan', 2352, -K, Math.PI, 0x9c2f2b], ['sedan', 2412, K, 0, 0x9aa1a8], ['taxi', 2458, K, 0], ['sedan', 2512, K, 0, 0x2b3036], ['sedan', 2548, -K, Math.PI, 0xf2f2f0], ['taxi', 2598, K, 0], ['sedan', 2660, -K, Math.PI, 0x35557d], ['pick', 2704, K, 0, 0xf2f2f0],
];
const LARGO = { sedan: 2.5, taxi: 2.5, taxiE: 2.5, pick: 2.9, truck: 4.4, bus: 6.3 };

// Plátanos que cierran la calle por arriba. [s, lat, ancho, alto, tono]
const TREES = [], tunnel = (a, z, step, seed, w = 1.45, h = 1.5) => { for (const k of [-1, 1]) for (let s = a + (k > 0 ? step / 2 : 0), i = 0; s < z; s += step, i++) if (hash(i, seed + k) > 0.1) TREES.push([s + (hash(i, seed + 2 + k) - 0.5) * 2.4, k * K, w * (0.85 + hash(i, seed + 5 + k) * 0.3), h * (0.9 + hash(i, seed + 8 + k) * 0.25), hash(i, seed + 11 + k) < 0.45 ? 1 : 0]); };
tunnel(1276, 1354, 13, 801, 1.35, 1.35); tunnel(1376, 1560, 12.5, 821); tunnel(1788, 1934, 14, 841, 1.35, 1.4); tunnel(2324, 2472, 12.5, 861, 1.5, 1.55); tunnel(2502, 2612, 13, 881, 1.4, 1.45);
for (let i = 0; i < 26; i++) TREES.push([548 + hash(i, 901) * 88, 18 + Math.pow(hash(i, 902), 1.2) * 70, 1.1 + hash(i, 903) * 0.6, 1.2 + hash(i, 904) * 0.6, hash(i, 905) < 0.3 ? 1 : 0]);
for (let i = 0; i < 15; i++) TREES.push([1166 + hash(i, 911) * 84, -(20 + hash(i, 912) * 70), 1.0 + hash(i, 913) * 0.6, 1.1 + hash(i, 914) * 0.5, hash(i, 915) < 0.4 ? 1 : 0]);
for (let i = 0; i < 22; i++) TREES.push([1794 + i * 6 + hash(i, 921) * 3, -(19 + hash(i, 922) * 30), 1.1 + hash(i, 923) * 0.5, 1.3 + hash(i, 924) * 0.5, 0]);
TREES.push([452, 9.7, 1.7, 1.45, 0], [462, 13.8, 1.3, 1.2, 0], [800, 14.4, 1.2, 1.1, 0], [826, 14.4, 1.3, 1.15, 0], [1008, K, 1.5, 1.35, 0], [1022, K, 1.4, 1.3, 0], [100, -24, 1.4, 1.3, 0], [112, 27, 1.6, 1.4, 0], [124, 30, 1.5, 1.35, 0], [138, -26, 1.2, 1.2, 0]);
const PALMS = [[106, 24, 0.5, 0.95], [128, -21, 0.46, 0.8], [1168, -21, 0.6, 1.5], [1178, -26, 0.6, 1.65], [1190, -20.5, 0.58, 1.4], [1202, -27, 0.62, 1.7], [1216, -21, 0.6, 1.55], [1230, -25, 0.6, 1.6], [1244, -21, 0.56, 1.35], [1210, -40, 0.62, 1.7], [1226, -46, 0.6, 1.5]];
const PINOS = Array.from({ length: 15 }, (_, i) => [550 + i * 5.8 + hash(i, 931) * 4, 20 + hash(i, 932) * 40, 9 + hash(i, 933) * 7]).concat([[1184, -48, 14], [1236, -36, 12]]);

const SUPER = { s: 1317, lat: -45, w: 34, d: 58 }, NAFTA = { s: 1072, lat: -23 };

/** Datos del barrio: puente, relieve y lotes que se modelan aparte. */
export function avenidaTeja(R) {
  bridgeCerro(R, TURN); R.relief = { profile: PROFILE, end: 3400 };
  const gone = [[1274, 1356, -66, -14], [1056, 1090, -36, -14], [540, 642, 14, 106], [1158, 1258, -104, -14], [1788, 1928, -40, -14]];
  R.buildings = R.buildings.filter((b) => !gone.some(([a, z, l, m]) => b.s > a && b.s < z && b.lat > l && b.lat < m));
  R.solids = [...QUIETOS.map(([k, s, lat]) => [s, lat, LARGO[k], 1.25]), ...TREES.filter((t) => Math.abs(t[1]) < 11).map((t) => [t[0], t[1], 0.8, 0.6])];
  const bare = [[1270, 1562, 0], [1786, 1938, 0], [2320, 2614, 0], [340, 366, -1], [540, 640, 1], [1058, 1090, -1], [1158, 1258, -1], [440, 470, 1], [522, 540, 1]], step = 650 / 109;
  R.trees = R.trees.map((t, i) => { const s = (R.treeFirst + i) * step, k = Math.sign(t); return t && (bare.some(([a, z, q]) => s > a && s < z && (!q || q === k)) || R.solids.some((p) => Math.sign(p[1]) === k && Math.abs(p[0] - s) < p[2] + 1.6)) ? 0 : t; });
  R.treeSize = 1.25; R.palms = PALMS;
}

export class LaTeja extends CerroRambla {
  constructor(city) { super(city); this.people = GENTE; this.quietos = QUIETOS; }

  _compose(R, P, v) {
    this.y0 = (s, l) => -R.dip(s, l); this._suelos(P, v); this._casas(R); this._entrada(); this._parque(); this._nafta(); this._plaza(); this._super(); this._tunel(); this._batlle(R); this._cables(P, v); this._trees(P, v);
  }

  _art() {
    const A = new Atlas(2048, 2300), W = '#ffffff', T = (...a) => A.text(...a), U = this.atlas = {};
    U.shut = A.add(300, 180, (x, w, h) => { for (let i = 0; i < h; i += 9) { x.fillStyle = i % 18 ? '#8d9296' : '#666b6f'; x.fillRect(0, i, w, 9); } x.strokeStyle = '#2c62b4'; x.lineWidth = 9; x.lineCap = 'round'; x.beginPath(); x.moveTo(30, 130); x.bezierCurveTo(60, 20, 120, 60, 96, 128); x.moveTo(150, 50); x.bezierCurveTo(240, 40, 220, 130, 160, 126); x.stroke(); });
    U.win = A.add(300, 180, (x, w, h) => { x.fillStyle = '#273038'; x.fillRect(0, 0, w, h); for (let i = 0; i < 34; i++) { x.fillStyle = ['#b7483a', '#d8b04a', '#5b8a5a', '#d9d3c2', '#476c98'][(i * 7) % 5]; x.fillRect(12 + (i % 12) * 23, 66 + Math.floor(i / 12) * 36, 15, 22); } x.fillStyle = 'rgba(200,215,225,.14)'; x.fillRect(40, 0, 46, h); x.fillRect(190, 0, 22, h); x.fillStyle = '#8d8a80'; for (const u of [0, 98, 200, 295]) x.fillRect(u, 0, 5, h); });
    U.price = A.add(150, 200, (x, w, h) => { x.fillStyle = '#23282a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#8a6a44'; x.lineWidth = 10; x.strokeRect(0, 0, w, h); x.textAlign = 'left'; ['HAMBURGUESA', 'CHORIZO 160', 'PANCHO 120', 'MILANESA 250', 'REFRESCO 90'].forEach((t, i) => { x.fillStyle = ['#f6e27a', '#f3f1ea', '#8fd3a6', '#f3a6a0', '#f3f1ea'][i]; x.font = '700 18px Comic Sans MS, Arial'; x.fillText(t, 16, 40 + i * 33, w - 28); }); });
    U.flores = A.add(620, 170, (x, w, h) => { x.fillStyle = '#e8e4da'; x.fillRect(0, 0, w, h); for (let i = 0; i < 26; i++) { const c = ['#d4552e', '#e0a21a', '#b7386a', '#2f7fb8', '#c43a2c'][i % 5], px = 20 + hash(i, 951) * (w - 40), py = 25 + hash(i, 952) * (h - 45), r = 11 + hash(i, 953) * 15; x.fillStyle = '#4c8a4a'; x.fillRect(px - 2, py, 4, h - py); x.fillStyle = c; for (let j = 0; j < 8; j++) { const a = j * 0.785; x.beginPath(); x.arc(px + Math.cos(a) * r, py + Math.sin(a) * r, r * 0.45, 0, 7); x.fill(); } x.fillStyle = '#f2d24a'; x.beginPath(); x.arc(px, py, r * 0.5, 0, 7); x.fill(); } });
    U.uy = A.add(180, 120, (x, w, h) => { x.fillStyle = '#f6f8f8'; x.fillRect(0, 0, w, h); x.fillStyle = '#2f62b4'; for (let i = 0; i < 4; i++) x.fillRect(0, (h / 9) * (i * 2 + 1), w, h / 9); x.fillStyle = '#f6f8f8'; x.fillRect(0, 0, 66, 66); x.fillStyle = '#e8b820'; x.beginPath(); x.arc(33, 33, 14, 0, 7); x.fill(); for (let i = 0; i < 16; i++) { x.save(); x.translate(33, 33); x.rotate(i * 0.3927); x.fillRect(15, -2, 11, 4); x.restore(); } });
    U.g1 = A.mural(980, 104, 'LA TEJA VIVE', 111, ['#2f8a4c', '#f0b920', '#2c62b4']); U.g2 = A.mural(980, 104, 'BARRIO OBRERO, BARRIO DE LUCHA', 123); U.g3 = A.mural(980, 104, 'CUIDEMOS LA PLAZA', 131, ['#c8362c', '#2c62b4']); U.g4 = A.mural(980, 104, 'CARNAVAL EN EL BARRIO · MURGA', 143, ['#b7386a', '#1f8fb5', '#e0a21a']); U.g5 = A.mural(620, 104, 'TE QUIERO MAMÁ', 157); U.g6 = A.mural(620, 104, 'ARRIBA LA TEJA', 163, ['#1f5fb0', '#c8362c']);
    U.fuel = T(700, 72, '#f3f3f0', [['COMBUSTIBLES DEL OESTE', 0.8, '#1f6b43']], { edge: '#e0a21a' }); U.tot = A.add(150, 360, (x, w, h) => { x.fillStyle = '#f3f3f0'; x.fillRect(0, 0, w, h); x.fillStyle = '#1f6b43'; x.beginPath(); x.arc(w / 2, 74, 56, 0, 7); x.fill(); x.fillStyle = '#f0b81c'; x.beginPath(); x.moveTo(75, 30); x.quadraticCurveTo(108, 80, 75, 112); x.quadraticCurveTo(42, 80, 75, 30); x.fill(); ['SÚPER', 'PREMIUM', 'GASOIL'].forEach((t, i) => { x.fillStyle = '#22262c'; x.font = '800 20px Arial'; x.fillText(t, 12, 172 + i * 66); x.font = '900 32px Arial'; x.fillText(['76,9', '79,4', '50,1'][i], 40, 204 + i * 66); }); });
    U.super = T(900, 130, '#c8202a', [['SÚPER DEL OESTE', 0.8, W]]); U.superT = T(260, 200, '#f3f3f0', [['SÚPER', 0.5, '#c8202a'], ['DEL OESTE', 0.34, '#c8202a']], { edge: '#c8202a' }); U.plaza = T(520, 100, '#1d4c9c', [['PLAZA LAFONE', 0.8, W]], { edge: W }); U.pino = T(300, 90, '#1b1e22', [['Gob. del Pino', 0.6, W], ['4300 →', 0.34, W]], { font: 'Arial' }); U.toldo = A.add(300, 60, (x, w, h) => { for (let i = 0; i < 10; i++) { x.fillStyle = i % 2 ? '#f2f0e8' : '#1f55b0'; x.fillRect(i * 30, 0, 30, h); } });
    U.kiosco = A.add(620, 190, (x, w, h) => { x.fillStyle = '#1c49ad'; x.fillRect(0, 0, w, h); x.fillStyle = '#b8301f'; x.fillRect(150, 70, w - 150, h - 70); for (let i = 150; i < w; i += 12) { x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(i, 70, 4, h - 70); } x.fillStyle = W; x.fillRect(0, 60, 150, 130); x.fillStyle = '#e0a21a'; x.beginPath(); x.arc(75, 126, 40, 0, 7); x.fill(); x.fillStyle = W; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 40px Arial Black'; x.fillText('KIOSCO DEL PARQUE', w / 2, 32, w * 0.9); });
    const names = { moto: ['MOTOS · REPUESTOS', '#23262b', '#f2b91d'], tienda: ['TIENDA CAMAMBÚ', '#b7386a', W], azul: ['FERRETERÍA', '#1f5fae', W], azul2: ['CASA DE PINTURAS', '#1c49ad', '#f6e27a'], azul3: ['TODO HOGAR', '#1f74cf', W], hamb: ['HAMBURGUESAS', '#a8201d', '#f7e7b8'], poli: ['POLICLÍNICA', '#2c62b4', W], salud: ['CENTRO DE SALUD', '#e9ecec', '#1f7a5a'], almac: ['ALMACÉN', '#1d4c9c', W], negro: ['BARBERÍA', '#17181b', W], pan: ['PANADERÍA', '#e9dcb8', '#7c2f1c'], pelu: ['PELUQUERÍA', '#6d2f73', W], quin: ['QUINIELA', '#1c49ad', '#f6c21c'], farm: ['FARMACIA', '#e6eef2', '#1f6b43'], rep: ['REPUESTOS', '#c3568c', W], rep2: ['AUTOPARTES', '#d9dcdc', '#b0231d'], goma: ['GOMERÍA', '#e0701a', '#17181b'], ofer: ['OFERTAS', '#c9705a', '#2b2320'], vet: ['VETERINARIA', '#127a78', W], bar: ['BAR LA CURVA', '#5a2a1c', '#f3e6c4'], lib: ['LIBRERÍA', '#e0a21a', '#23262b'], bici: ['BICICLETERÍA', '#24272c', '#f2b91d'], fruta: ['FRUTERÍA', '#1f7a4c', '#f6e27a'], cerr: ['CERRAJERÍA', '#e9e6da', '#b0231d'], opt: ['ÓPTICA', '#e6eef2', '#1c49ad'], cotil: ['COTILLÓN', '#b7386a', '#f6e27a'], zapa: ['CALZADOS', '#7c2420', W], helad: ['HELADERÍA', '#d987a4', W], cobra: ['COBRANZAS', '#173a86', '#f6c21c'], elec: ['ELECTRICIDAD', '#e0a21a', '#17181b'] };
    for (const [k, [t, bg, fg]] of Object.entries(names)) U[k] = T(440, 78, bg, [[t, 0.84, fg]]);
    const map = canvasTexture(A.c, { srgb: true, repeat: false }); map.anisotropy = 8; this.signMat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }

  // ------------------------------------------------------------------ suelos: parque, plaza y playas de estacionamiento
  _suelos(P, v) {
    const pos = [], col = [], idx = [], c = new THREE.Color(), mix = (a, b) => [new THREE.Color(a), new THREE.Color(b)], brick = mix(0x86654f, 0x735644), slab = mix(0x77736a, 0x66625a), dirt = mix(0x6f6248, 0x5f5a42), grass = mix(0x4a6a30, 0x66733a);
    const patch = (s0, s1, l0, l1, [a, b], y, seed) => { const [p, q] = l0 < l1 ? [l0, l1] : [l1, l0], ns = Math.max(1, Math.round((s1 - s0) / 6)), nl = Math.max(1, Math.round((q - p) / 7)), o = pos.length / 3; for (let i = 0; i <= ns; i++) for (let j = 0; j <= nl; j++) { const s = s0 + ((s1 - s0) * i) / ns, l = p + ((q - p) * j) / nl; P.toWorld(s, l, y, v); pos.push(v.x, v.y, v.z); c.copy(a).lerp(b, hash(i * 53 + j, seed)).toArray(col, col.length); if (i && j) { const k = o + i * (nl + 1) + j; idx.push(k - nl - 2, k - nl - 1, k - 1, k - nl - 1, k, k - 1); } } };
    patch(546, 638, 15.2, 104, grass, 0.075, 51); patch(588, 594, 15.2, 104, slab, 0.09, 52); patch(1160, 1256, -16.8, -102, grass, 0.075, 53); patch(1160, 1256, -15.2, -17.4, slab, 0.11, 54); patch(1198, 1218, -17.4, -66, brick, 0.1, 55); patch(1160, 1256, -52, -57, brick, 0.095, 56);
    patch(1276, 1355, -15.2, -30, slab, 0.09, 57); patch(1058, 1088, -14.9, -34, slab, 0.09, 58); patch(1790, 1926, -15.6, -70, grass, 0.075, 59); patch(524, 538, 15.2, 24, slab, 0.09, 60); patch(440, 468, 15.2, 19, dirt, 0.08, 61);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); this.city._add(g, this.city.floor, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
  }

  // ------------------------------------------------------------------ frentes: los de las capturas y, entre medio, casas de barrio
  _casas(R) {
    const U = this.atlas, L = [
      [211, -1, { c: 0xb4623a, t: 0x8f4a2c, h: 7.8, bal: 1 }], [197, 1, { c: 0xe6e3da, t: 0xc9c6bc }], [213, 1, { c: 0xc9ccca, t: 0x9a9d9b, porch: 1 }], [250, -1, { c: 0x8f8f8a, t: 0x23262b, uv: U.moto, win: 1, awn: 1, h: 5 }], [276, -1, { c: 0xc8bfae, uv: U.lib, win: 1 }], [292, -1, { c: 0x7f8a90, uv: U.azul3, win: 1, awn: 0x1f55b0, h: 5.4 }], [319, -1, { c: 0xb8ab94, uv: U.zapa, win: 1 }], [361, -1, { c: 0xa9654a, uv: U.quin, win: 1 }],
      [245, 1, { c: 0x9b9d9e, t: 0x6f7274, uv: U.tienda, win: 1, awn: 0xd98aa5, bal: 1, h: 5.4 }], [259, 1, { c: 0xa5a29a, uv: U.cotil, win: 1, awn: 0xd98aa5 }], [268, 1, { c: 0xb8b2a4, uv: U.helad, win: 1 }], [285, 1, { c: 0xcfc6b4, t: 0x1c49ad, uv: U.azul, win: 1, awn: 0x1f55b0 }], [315, 1, { c: 0xd8cdb2, t: 0x1f5fae, uv: U.azul2, win: 1, awn: 0x1f55b0 }], [356, 1, { c: 0xe0d8c4, uv: U.pan, win: 1, awn: 0x8e231f }], [376, 1, { c: 0xb5a488, uv: U.cobra, win: 1 }],
      [423, -1, { c: 0x6f3b52, t: 0x4a2836, uv: U.hamb, win: 1, awn: 0xa8201d }], [452, -1, { c: 0xeceae2, t: 0x2c62b4, uv: U.poli, win: 1, h: 4.4 }], [466, -1, { c: 0xe6e4dc, t: 0x2c62b4 }], [452, 1, { c: 0x9c5540, t: 0x6f3b2c, h: 3.6 }], [491, 1, { c: 0xb7a98e, porch: 1 }], [510, 1, { c: 0xd8d0ba, uv: U.vet, win: 1 }],
      [732, -1, { c: 0x2a5fae, t: 0x173a86, uv: U.almac, win: 1, awn: 0x1f55b0 }], [761, -1, { c: 0x2f68b8, t: 0x1d4c9c, uv: U.fruta, win: 1 }], [789, -1, { c: 0xdfe3e0, t: 0x1f7a5a, uv: U.salud, win: 1, h: 5 }], [810, -1, { c: 0xb8b0a0 }], [747, 1, { c: 0xc0aa88, uv: U.pelu, win: 1 }], [775, 1, { c: 0x9a4a34, t: 0x6f3324, h: 8.4, bal: 1 }], [786, 1, { c: 0xa04e36, t: 0x6f3324, h: 8, bal: 1 }], [807, 1, { c: 0x9a4a34, t: 0x74382a, h: 5 }], [831, 1, { c: 0xa5553c, t: 0x74382a, h: 7.6, bal: 1 }],
      [936, -1, { c: 0xc4b89c, uv: U.bar, win: 1 }], [969, -1, { c: 0xd0c8b6, uv: U.elec, win: 1 }], [1002, -1, { c: 0xbfb49e }], [965, 1, { c: 0x1d1f22, t: 0x34383c, uv: U.negro, win: 1, h: 4.6 }], [977, 1, { c: 0x2a2c30, t: 0x17181b, win: 'shut' }], [1005, 1, { c: 0x9c4a38, t: 0x74382a }], [1027, 1, { c: 0xc9c2b0 }], [1100, 1, { c: 0xd9d2bf, uv: U.bici, win: 'shut' }], [1140, -1, { c: 0xa8b0a4, uv: U.farm, win: 1, awn: 0x1f6b43 }], [1140, 1, { c: 0xc7a97e, uv: U.quin, win: 1 }],
      [1185, 1, { c: 0xb87a58, porch: 1 }], [1200, 1, { c: 0xd8cfb8 }], [1218, 1, { c: 0x9fb0a4, uv: U.lib, win: 1 }], [1286, 1, { c: 0xc4b79a, porch: 1 }], [1307, 1, { c: 0xb0694c }], [1330, 1, { c: 0xcfc6b4 }], [1376, -1, { c: 0xd4cfc2 }], [1387, -1, { c: 0xa7a49a, win: 'shut', uv: U.rep2 }], [1396, 1, { c: 0xd9cba6, uv: U.fruta, win: 1, awn: 0x1f7a4c }], [1494, 1, { c: 0xb5a27e, uv: U.hamb, win: 1 }], [1534, -1, { c: 0x8f959a, uv: U.cerr, win: 'shut' }], [1585, 1, { c: 0xe0d6bc, uv: U.pan, win: 1, awn: 0x8e231f }], [1587, -1, { c: 0xb8745a }], [1624, 1, { c: 0x7f9aa8, uv: U.pelu, win: 1 }], [1694, -1, { c: 0xcdbf9e, uv: U.quin, win: 1 }], [1742, 1, { c: 0xa9b8b4, porch: 1 }],
      [1785, 1, { c: 0xc97a62, t: 0x8a4a3a, uv: U.ofer, win: 'shut', h: 4.8 }], [1794, 1, { c: 0xc97a62, t: 0x8a4a3a }], [1802, 1, { c: 0xc4745c, t: 0x8a4a3a }], [1837, 1, { c: 0xc7bca2, uv: U.vet, win: 1 }], [1866, 1, { c: 0xb0a48c, bal: 1 }], [1930, 1, { c: 0x86857f, t: 0x6a6964, win: 'shut' }], [1911, 1, { c: 0x8d8c86, t: 0x6a6964 }],
      [1953, -1, { c: 0xd9a0b4, t: 0xb7386a, uv: U.rep, win: 1, h: 5.4 }], [1977, -1, { c: 0xe9e6e0, t: 0xc3568c, uv: U.rep2, win: 1, h: 5 }], [1992, -1, { c: 0xe4e0d8, uv: U.moto, win: 1 }], [1966, 1, { c: 0x8a8983, t: 0x6f6e69 }], [2016, 1, { c: 0x5a5d60, t: 0xe0701a, uv: U.goma, win: 'shut' }], [2039, 1, { c: 0xd0c6b0, uv: U.elec, win: 1 }], [2080, -1, { c: 0xc4b89c, uv: U.farm, win: 1, bal: 1 }], [2100, 1, { c: 0xb8664c, uv: U.bar, win: 1, awn: 0x5a2a1c }], [2120, -1, { c: 0xb4bcc0, uv: U.cobra, win: 1 }], [2163, 1, { c: 0xd8cda8, uv: U.pan, win: 1 }], [2198, -1, { c: 0xc9a07c, uv: U.opt, win: 1 }], [2226, -1, { c: 0xa8a39a, bal: 1 }], [2240, 1, { c: 0xc2b69a, uv: U.zapa, win: 1 }], [2287, -1, { c: 0xe0dccf, uv: U.helad, win: 1 }], [2331, 1, { c: 0xb9a184, uv: U.cotil, win: 1 }], [2378, -1, { c: 0xa9b4b8, porch: 1 }], [2408, 1, { c: 0x8f8a7e, uv: U.bici, win: 'shut' }], [2418, -1, { c: 0xd4c39a, uv: U.fruta, win: 1, awn: 0x1f7a4c }], [2441, -1, { c: 0xc3bba8, bal: 1 }], [2457, 1, { c: 0x9a958a }],
      [2472, -1, { c: 0xc8d2d8, uv: U.opt, win: 1 }], [2494, -1, { c: 0xa9cfe2, t: 0xe9ecec, uv: U.farm, win: 1, h: 9.6, bal: 1 }], [2504, -1, { c: 0xb9d6e4, t: 0xe9ecec, uv: U.cobra, win: 1 }], [2502, 1, { c: 0xe0b23c, t: 0xb98a24, h: 5.8, uv: U.lib, win: 1 }], [2474, 1, { c: 0x7a6a58 }], [2566, -1, { c: 0xe2ddd0, uv: U.zapa, win: 1, awn: 0x7c2420 }], [2585, 1, { c: 0xc7a97e, uv: U.quin, win: 1 }], [2600, -1, { c: 0xb4aa98, uv: U.cotil, win: 1 }], [2618, 1, { c: 0xd9d2bf, uv: U.helad, win: 1 }], [2646, 1, { c: 0x9fb0bc, uv: U.azul3, win: 1, awn: 0x1f55b0 }], [2670, 1, { c: 0xc9846a, uv: U.zapa, win: 1 }], [2693, -1, { c: 0xd8d2c4, uv: U.cobra, win: 1, awn: 0x173a86 }], [2704, 1, { c: 0xe0d6bc, uv: U.farm, win: 1 }], [2725, -1, { c: 0xb8b2a4, uv: U.azul, win: 1 }], [2727, 1, { c: 0xa65e48, uv: U.bar, win: 1 }],
    ];
    const done = new Set(), key = (f, k) => `${k}|${f.s}`; for (const [s, k, o] of L) { const f = this._front(R, s, k); if (!f || done.has(key(f, k))) continue; done.add(key(f, k)); this._frente(R, s, k, o); }
    const tono = [0xd8cfb8, 0xc7bca2, 0xb9ab8c, 0xcdbf9e, 0xa8b0a4, 0xb87a58, 0xd4c39a, 0x9fb0b4, 0xc9a07c, 0xe0d8c4, 0xb0694c, 0xbcb6a8, 0xd6d2c6, 0x9a8f7e, 0xc4a890]; // casas sin captura: revoque de barrio
    for (const [i, b] of R.buildings.entries()) { if (b.s < 180 || b.s > 2790 || b.d < 5 || hash(i, 941) > 0.62) continue; const k = Math.sign(b.lat), f = this._front(R, b.s, k); if (!f || f.s !== b.s || f.lat > 20 || f.lat !== Math.abs(b.lat) - b.w / 2 || done.has(key(f, k))) continue; done.add(key(f, k)); const q = hash(i, 942); this._frente(R, b.s, k, { c: tono[Math.floor(hash(i, 943) * tono.length)], porch: q < 0.3 && b.h < 6 ? 1 : 0, bal: q > 0.6 ? 1 : 0, ...(q > 0.8 && { uv: [U.almac, U.pelu, U.elec, U.cerr, U.bici][i % 5], win: i % 2 ? 1 : 'shut' }) }); }
  }

  _muro(a, z, lat, h, color, uvs, seed = 0) { const k = Math.sign(lat), n = Math.max(1, Math.round((z - a) / 10)), L = (z - a) / n; for (let i = 0; i < n; i++) { const s = a + L * (i + 0.5); this.put([box(0.26, h, L + 0.02, { ...wall(color), pos: [0, h / 2, 0] }), box(0.4, 0.12, L + 0.04, { ...CON, pos: [0, h, 0] }), box(0.44, h + 0.2, 0.44, { ...wall(color), pos: [0, h / 2 + 0.1, -L / 2] })], s, lat, 0.05, 0, 0); const uv = uvs?.[(i + seed) % uvs.length]; if (uv) this.sign(L * 0.95, h * 0.72, uv, s, lat, h * 0.52, k > 0 ? D : I, [0, 0, 0.15]); } }
  _reja(a, z, lat, base, color = 0xe2dfd4) { for (let s = a; s < z; s += 4) this.put([box(0.3, 0.7, 4, { ...base, pos: [0, 0.35, 0] }), box(0.05, 0.06, 4, { color, rough: 0.6, pos: [0, 1.75, 0] }), box(0.05, 0.06, 4, { color, rough: 0.6, pos: [0, 0.95, 0] }), ...[0, 1, 2, 3, 4, 5, 6].map((i) => box(0.035, 0.95, 0.035, { color, rough: 0.6, pos: [0, 1.25, -1.72 + i * 0.57] }))], s + 2, lat, 0.05, 0, 0); }
  _price(s, lat, yaw) { this.put([box(0.9, 1.25, 0.05, { ...WOOD, pos: [0, 0.7, 0] }), rod([-0.4, 0, -0.35], [-0.36, 1.2, 0], 0.025, WOOD, 5), rod([0.4, 0, -0.35], [0.36, 1.2, 0], 0.025, WOOD, 5)], s, lat, CURB_H, yaw, 0); this.sign(0.82, 1.1, this.atlas.price, s, lat, CURB_H + 0.72, yaw, [0, 0, 0.04]); }
  _gazebo(s, lat, c, i = 0) { this.put([...[[-1.35, -1.35], [1.35, -1.35], [-1.35, 1.35], [1.35, 1.35]].map(([x, z]) => rod([x, 0, z], [x, 2.3, z], 0.03, WHITE, 6)), part(new THREE.ConeGeometry(2.1, 0.9, 4).rotateY(Math.PI / 4), { color: c, rough: 0.9, pos: [0, 2.75, 0] }), box(2.8, 0.28, 2.8, { color: c, rough: 0.9, pos: [0, 2.24, 0] }), box(0.8, 0.8, 2.2, { color: [0xd8d5cb, 0x8a2f2a, 0x35557d][i % 3], rough: 0.9, surf: SURF.cloth, pos: [0.5, 0.4, 0] }), ...Array.from({ length: 9 }, (_, j) => box(0.28, 0.2, 0.22, { color: [0xc43a2c, 0xe0a21a, 0x3f8a4a, 0xe8e0c8, 0x2f7fb8, 0x6b4fa0][Math.floor(hash(i * 9 + j, 961) * 6)], rough: 0.85, pos: [0.3 + (j % 2) * 0.35, 0.9, -0.95 + j * 0.235] }))], s, lat, CURB_H); }
  /** Manta en la vereda con ropa y cosas usadas. */
  _manta(s, lat, L, seed) { const p = [box(1.3, 0.02, L, { color: [0x35404a, 0x6f4a3a, 0x4a5a3a][seed % 3], rough: 1, surf: SURF.cloth, pos: [0, 0.02, 0] })]; for (let i = 0; i < L * 5; i++) p.push(box(0.16 + hash(i, seed) * 0.24, 0.05 + hash(i, seed + 1) * 0.12, 0.16 + hash(i, seed + 2) * 0.24, { color: [0xb3282a, 0x23467c, 0xd9d4c6, 0x3f6b3c, 0xc98a2f, 0x2b2d33, 0x7a4a86, 0xd34a76, 0x86a9c4][Math.floor(hash(i, seed + 3) * 9)], rough: 0.95, surf: SURF.cloth, rot: [0, hash(i, seed + 4) * 3, 0], pos: [(hash(i, seed + 5) - 0.5) * 1.1, 0.08, (hash(i, seed + 6) - 0.5) * (L - 0.3)] })); this.put(p, s, lat, CURB_H, 0, 0); }
  _parada(s, lat) { if (lat > 0) this.city.paradas.push({ s }); this.put([box(0.1, 2.5, 0.1, { ...DARK, pos: [0.6, 1.25, -1.9] }), box(0.1, 2.5, 0.1, { ...DARK, pos: [0.6, 1.25, 1.9] }), box(0.08, 2.5, 0.08, { ...DARK, pos: [-0.6, 1.25, -1.9] }), box(0.08, 2.5, 0.08, { ...DARK, pos: [-0.6, 1.25, 1.9] }), box(1.7, 0.1, 4.5, { ...DARK, pos: [0, 2.5, 0] }), box(0.05, 1.7, 3.6, { color: 0x35505c, rough: 0.2, metal: 0.3, pos: [0.6, 1.4, 0] }), box(0.4, 0.07, 2.8, { ...WOOD, pos: [0.32, 0.5, 0] })], s, lat, CURB_H, lat < 0 ? Math.PI : 0, 0); }

  // ------------------------------------------------------------------ del puente a Elbio Fernández
  _entrada() {
    const U = this.atlas, f = this._front(this.R, 197, 1); // la casa blanca con el mural de flores
    if (f) { this.sign(Math.min(f.d - 0.6, 11), 2.5, U.flores, f.s, f.lat - 0.1, 1.55, D, [0, 0, 0.14]); this.put([rod([0, 3.4, 0], [-1.4, 5.6, 0], 0.035, STEEL, 6)], f.s, f.lat - 0.1, 0); this.sign(1.7, 1.13, U.uy, f.s, f.lat - 1.5, 5, 0.3, [0.3, 0, 0]); this.sign(1.7, 1.13, U.uy, f.s, f.lat - 1.5, 5, 0.3 + Math.PI, [-0.3, 0, 0]); }
    for (let s = 100; s < 184; s += 4) for (const k of [-1, 1]) this.put([box(0.24, 0.9, 4, { ...wall(k > 0 ? 0xd9d6cc : 0x9a8f82), pos: [0, 0.45, 0] }), box(0.34, 0.1, 4, { ...CON, pos: [0, 0.92, 0] })], s + 2, k * 14.95, Math.max(-0.3, this.y0(s + 2, k * 15)), 0, 0);
    this._parada(352, -14.7); this._manta(318, -14.2, 4.5, 971); this._manta(324, -14.3, 3.5, 975); this._manta(330, -14.2, 4, 979); this._gazebo(312, -15.2, 0x7a2f45, 1); for (let i = 0; i < 9; i++) this.put([box(0.06, 0.9, 0.5, { color: [0xd34a76, 0x35557d, 0xe48b2b, 0xe7e2d6, 0x5a58a8][i % 5], rough: 0.95, surf: SURF.cloth, pos: [0, 1.5, 0] })], 316 + i * 0.62, -15.1, CURB_H, 0, 0); this.put([rod([0, 2, -3], [0, 2, 3], 0.03, STEEL, 5), rod([0, 0, -3], [0, 2, -3], 0.03, STEEL, 5), rod([0, 0, 3], [0, 2, 3], 0.03, STEEL, 5)], 318.5, -15.1, CURB_H, 0, 0);
    this._price(428, -14.4, 0.2); this._price(441, -14.6, -0.15); this._price(444, -13.9, 0.3);
    for (let i = 0; i < 5; i++) this.put([box(0.2, 1.5, 1.3, { color: 0xa8302a, rough: 0.8, pos: [0, 1.9, 0] }), box(0.24, 0.1, 1.5, { ...CON, pos: [0, 1.1, 0] })], 443 + i * 4.2, (this._front(this.R, 452, 1)?.lat ?? 16) - 0.25, 0);
    // kiosco de chapa azul y roja en la esquina de Humboldt
    this.put([box(4.6, 3, 10, { color: 0x1c49ad, rough: 0.6, metal: 0.2, surf: SURF.metal, pos: [0, 1.5, 0] }), box(5.6, 0.16, 11, { color: 0x173a86, rough: 0.6, pos: [-0.3, 3.05, 0] })], 531, 18.6, 0.08); this.sign(9.8, 2.9, U.kiosco, 531, 18.6, 1.52, D, [0, 0, 2.33]);
    this._silla(526, 14.4, 0xc3201e, 4);
  }
  _silla(s, lat, color, n) { for (let i = 0; i < n; i++) this.put([box(0.44, 0.05, 0.44, { color, rough: 0.5, pos: [0, 0.44, 0] }), box(0.05, 0.5, 0.44, { color, rough: 0.5, pos: [0.2, 0.7, 0] }), ...[-0.18, 0.18].flatMap((x) => [-0.18, 0.18].map((z) => box(0.04, 0.44, 0.04, { color, pos: [x, 0.22, z] })))], s + i * 1.05, lat + (i % 2) * 0.5, CURB_H, i * 1.3, 0); }

  // ------------------------------------------------------------------ parque de Humboldt y Rivera Indarte
  _parque() {
    const U = this.atlas; this._muro(553, 636, -15.6, 2.3, 0xb9b4a6, [U.g6, null, U.g5, null, U.g1], 0); for (let s = 553; s < 636; s += 4) this.put([box(0.03, 1.1, 4, { color: 0x6b7479, rough: 0.6, metal: 0.5, pos: [0, 0.55, 0] })], s + 2, -15.6, 2.45, 0, 0);
    for (let s = 548; s < 636; s += 6) this.put([cyl(0.09, 0.1, 0.8, 8, { ...CON, pos: [0, 0.4, 0] }), rod([0, 0.7, 0], [0, 0.7, 6], 0.03, STEEL, 5)], s, 15.4, 0.08, 0, 0);
    for (const [s, l] of [[560, 18], [580, 19], [606, 18], [626, 20], [598, 34]]) this._banco(s, l);
    this._pinos(PINOS); this._juegos(612, 40);
    // complejo de ladrillo: muro bajo y reja
    this._reja(792, 838, 15.3, BRICK, 0x3a3f42); this._reja(770, 784, 15.3, BRICK, 0x3a3f42);
    this.put([box(0.24, 0.5, 9, { ...wall(0x1f7a5a), pos: [0, 0.25, 0] })], 789, -15.2, 0.05, 0, 0);
  }
  _banco(s, l, yaw = 0) { this.put([box(0.5, 0.08, 2, { ...WOOD, pos: [0, 0.46, 0] }), box(0.06, 0.4, 2, { ...WOOD, rot: [0, 0, 0.15], pos: [0.26, 0.76, 0] }), ...[-0.8, 0.8].map((z) => box(0.44, 0.44, 0.1, { ...DARK, pos: [0, 0.22, z] }))], s, l, 0.1, yaw, 0); }
  /** Pinos y, cada tanto, un ciprés. */
  _pinos(list) { list.forEach(([s, l, h], i) => { const c = i % 4 === 1, k = h / (c ? 9.6 : 11.5); arboleda.enCalle(this.city.path, c ? 'cipres' : 'pino', s, l, 0, { giro: hash(i, 694) * 6.28, ancho: c ? Math.min(1.5, k * 1.1) : k, alto: k }); }); }
  _juegos(s, l) {
    const red = { color: 0xc3201e, rough: 0.5 }, yel = { color: 0xe0b01c, rough: 0.4 }; this.put([rod([-1.6, 0, -0.8], [-1.6, 2.5, 0], 0.05, red, 6), rod([-1.6, 0, 0.8], [-1.6, 2.5, 0], 0.05, red, 6), rod([1.6, 0, -0.8], [1.6, 2.5, 0], 0.05, red, 6), rod([1.6, 0, 0.8], [1.6, 2.5, 0], 0.05, red, 6), rod([-1.6, 2.5, 0], [1.6, 2.5, 0], 0.05, yel, 6), ...[-0.8, 0.8].flatMap((x) => [rod([x - 0.2, 2.5, 0], [x - 0.2, 0.6, 0], 0.012, STEEL, 4), rod([x + 0.2, 2.5, 0], [x + 0.2, 0.6, 0], 0.012, STEEL, 4), box(0.45, 0.05, 0.25, { color: 0x1f5fb0, pos: [x, 0.58, 0] })])], s, l, 0.1);
    this.put([box(0.6, 0.06, 3.4, { ...yel, rot: [-0.6, 0, 0], pos: [0, 1, 0] }), box(0.8, 1.9, 0.8, { color: 0x1f7a4c, pos: [0, 0.95, -1.8] }), box(1.1, 0.1, 1.1, { ...red, pos: [0, 2.9, -1.8] }), ...[-0.4, 0.4].map((x) => box(0.07, 1.1, 0.07, { ...yel, pos: [x, 2.4, -1.8] }))], s + 7, l + 2, 0.1);
  }

  // ------------------------------------------------------------------ estación pasando Pedro Giralt
  _nafta() {
    const U = this.atlas, { s, lat } = NAFTA, c1 = { color: 0xecebe5, rough: 0.45 }, c2 = { color: 0xe0a21a, rough: 0.45 }, W = 11, L = 20, p = [box(W, 0.85, L, { ...c1, pos: [0, 5.2, 0] }), box(W + 0.12, 0.22, L + 0.12, { ...c2, pos: [0, 4.92, 0] })];
    for (const z of [-L * 0.28, L * 0.28]) { p.push(box(0.5, 4.8, 0.5, { ...c1, pos: [0, 2.4, z] }), box(1.3, 0.16, 5, { ...CON, pos: [0, 0.1, z] })); for (const q of [-1.4, 1.4]) p.push(box(0.62, 1.75, 1, { ...c1, pos: [0, 1.05, z + q] }), box(0.66, 0.42, 0.8, { ...GLASS, pos: [0, 1.5, z + q] }), box(0.66, 0.24, 1.02, { color: 0x1f6b43, rough: 0.5, pos: [0, 1.96, z + q] })); }
    for (const x of [-3, 3]) for (let z = -7; z < 9; z += 4.6) p.push(box(0.9, 0.05, 0.9, { color: 0xfff6e2, glow: 4, pos: [x, 4.76, z] })); this.put(p, s, lat, 0.08); this.sign(L * 0.7, 0.74, U.fuel, s, lat, 5.28, I, [0, 0, W / 2 + 0.09]); this.sign(W * 0.94, 0.74, U.fuel, s, lat, 5.28, 0, [0, 0, L / 2 + 0.09]);
    this.put([box(6, 3.7, 17, { ...wall(0xc9c9c2), pos: [0, 1.85, 0] }), box(6.2, 0.4, 17.2, { ...c2, pos: [0, 3.75, 0] }), box(0.1, 2.4, 11, { ...GLASS, pos: [3.03, 1.4, 0] })], s, -33, 0.05); this.put([box(1.9, 4.4, 0.3, { ...c1, pos: [0, 4.4, 0] }), box(0.3, 2.3, 0.24, { ...STEEL, pos: [0, 1.1, 0] })], s - 11.5, -15.7, 0.08); this.sign(1.8, 4.3, U.tot, s - 11.5, -15.7, 4.48, 0, [0, 0, 0.17]);
  }

  // ------------------------------------------------------------------ feria de Plaza Lafone
  _plaza() {
    const U = this.atlas; for (let s = 1161; s < 1256; s += 5) if (s < 1200 || s > 1214) { this.put([box(0.5, 1.7, 0.5, { ...BRICK, pos: [0, 0.85, 0] }), box(0.62, 0.12, 0.62, { ...CON, pos: [0, 1.76, 0] })], s, -17, 0.08, 0, 0); if (s + 5 < 1256 && s !== 1196) this.put([box(0.26, 0.45, 4.5, { ...BRICK, pos: [0, 0.22, 2.5] }), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => box(0.035, 1, 0.035, { ...DARK, pos: [0, 0.95, 0.6 + i * 0.55] })), box(0.05, 0.06, 4.5, { ...DARK, pos: [0, 1.45, 2.5] })], s, -17, 0.08, 0, 0); }
    [[1170, 0x1f55b0], [1174.6, 0xe9e8e3], [1181, 0x1f55b0], [1185.6, 0x1f55b0], [1192, 0xe9e8e3], [1208, 0x1f7a4c]].forEach(([s, c], i) => this._gazebo(s, -15.2, c, i)); for (const [s, L, q] of [[1164, 4, 981], [1198, 5, 985], [1204, 4, 989], [1215, 5, 993], [1221, 4.5, 997], [1230, 5, 1001]]) this._manta(s, -14.1, L, q);
    this.put([box(3, 2.7, 5, { color: 0x1f5a3a, rough: 0.7, metal: 0.2, surf: SURF.metal, pos: [0, 1.35, 0] }), box(3.4, 0.14, 5.4, { color: 0x173f2a, rough: 0.7, pos: [0, 2.75, 0] })], 1250, -15.9 - 2.6, 0.08); for (const [s, l] of [[1224, -18.6], [1236, -18.8], [1186, -19], [1206, -30], [1212, -44]]) this._banco(s, l, Math.PI);
    this._juegos(1232, -34); this._juegos(1180, -36); this.put([rod([-1.5, 0, 0], [-1.5, 2.8, 0], 0.05, STEEL, 6), rod([1.5, 0, 0], [1.5, 2.8, 0], 0.05, STEEL, 6), box(3.8, 0.8, 0.06, { ...STEEL, pos: [0, 2.6, 0] })], 1161, -16.4, 0.1); this.sign(3.7, 0.72, U.plaza, 1161, -16.4, 2.7, 0, [0, 0, 0.05]);
    this.put([cyl(2.6, 2.9, 0.5, 18, { ...CON, pos: [0, 0.25, 0] }), box(1.4, 2.2, 1.4, { ...wall(0xc9bda2), pos: [0, 1.5, 0] }), cyl(0.3, 0.42, 1.9, 10, { color: 0x3a5248, rough: 0.4, metal: 0.6, pos: [0, 3.5, 0] }), part(new THREE.SphereGeometry(0.3, 10, 8), { color: 0x3a5248, rough: 0.4, metal: 0.6, pos: [0, 4.65, 0] })], 1208, -54, 0.1);
  }

  // ------------------------------------------------------------------ supermercado blanco y rojo con estacionamiento
  _super() {
    const U = this.atlas, { s, lat, w, d } = SUPER, x = w / 2, red = wall(0xb8262b), p = [box(w, 7, d, { ...WHITE, pos: [0, 3.5, 0] }), box(w + 0.3, 1.1, d + 0.3, { ...red, pos: [0, 6.6, 0] }), box(w + 0.2, 0.9, d + 0.2, { ...red, pos: [0, 0.45, 0] }), box(3.4, 0.4, 22, { ...red, pos: [x + 1.6, 3.6, 0] }), box(0.12, 2.8, 17, { ...GLASS, pos: [x + 0.04, 1.5, 0] }), box(0.6, 3, 16, { ...WHITE, pos: [x + 0.2, 7.6, 0] }), cyl(1.6, 1.6, 0.7, 22, { ...red, rot: [0, 0, I], pos: [x + 0.2, 9, 0] })];
    for (const z of [-10, 0, 10]) p.push(cyl(0.14, 0.14, 3.6, 8, { ...WHITE, pos: [x + 3, 1.8, z] })); for (let z = -d / 2 + 3; z < d / 2; z += 6) if (Math.abs(z) > 11) p.push(box(0.1, 1.4, 3.6, { ...GLASS, pos: [x + 0.04, 4.2, z] })); this.put(p, s, lat, 0.08); this.sign(14.5, 2.1, U.super, s, lat, 7.55, I, [0, 0, x + 0.55]); this.sign(15, 0.9, U.super, s, lat, 3.62, I, [0, 0, x + 3.34]);
    for (const [a, z] of [[1277, 1301], [1309, 1325], [1333, 1355]]) this._reja(a, z, -15.4, red); for (const q of [1301, 1309, 1325, 1333]) this.put([box(0.6, 2, 0.6, { ...red, pos: [0, 1, 0] }), box(0.7, 0.14, 0.7, { ...WHITE, pos: [0, 2.05, 0] })], q, -15.4, 0.05, 0, 0);
    this.put([cyl(0.12, 0.16, 8, 8, { ...STEEL, pos: [0, 4, 0] }), box(3.6, 2.8, 0.3, { ...WHITE, pos: [0, 8, 0] })], 1329, -17, 0.05); this.sign(3.5, 2.7, U.superT, 1329, -17, 8, 0, [0, 0, 0.17]); for (let i = 0; i < 12; i++) this.put([box(8, 0.02, 0.12, { ...WHITE, pos: [0, 0.01, 0] })], 1280 + i * 3, -23.4, 0.12, 0, 0);
    for (const [q, l] of [[1312, K], [1315, K], [1548, K], [2140, K], [1106, -K], [655, K]]) this.put([box(1.3, 1.05, 1.9, { color: 0x6a6f72, rough: 0.6, metal: 0.3, pos: [0, 0.72, 0] }), box(1.36, 0.12, 1.96, { color: 0x2f3a34, rough: 0.6, rot: [0, 0, 0.06], pos: [0, 1.32, 0] })], q, l, CURB_H, 0, 0);
  }

  // ------------------------------------------------------------------ túnel de plátanos, muro pintado
  _tunel() {
    const U = this.atlas; this._muro(1420, 1452, -15.4, 2.6, 0x9aa0a2, [null, U.g5, null]); this._muro(1478, 1558, -15.3, 1.9, 0xa7a296, [null, null, U.g6, null]);
    this.put([box(1.8, 0.07, 2.6, { ...WOOD, pos: [0, 0.78, 0] }), ...[[-0.8, -1.2], [0.8, -1.2], [-0.8, 1.2], [0.8, 1.2]].map(([x, z]) => rod([x, 0, z], [x, 2.3, z], 0.03, STEEL, 5)), box(2.4, 0.06, 3.4, { color: 0x8a2320, rough: 0.9, rot: [0, 0, 0.1], pos: [0, 2.35, 0] })], 1500, 14.9, CURB_H); this._silla(1503, 14.1, 0xc3201e, 6); this._price(1497, 14.2, 0.1);
    this._muro(1790, 1928, -15.5, 2.7, 0xdedbd0, [U.g1, U.g2, U.g3, U.g4, U.g2, U.g1], 0);
    this.put([rod([0, 0, 0], [0, 2.9, 0], 0.04, STEEL, 6), box(1.5, 0.46, 0.05, { ...DARK, pos: [0, 2.6, 0] })], 1783, 11.4, CURB_H, 0, 0); this.sign(1.46, 0.44, U.pino, 1783, 11.4, CURB_H + 2.6, 0, [0, 0, 0.04]);
    for (let i = 0; i < 3; i++) this._muro(866 + i * 12, 876 + i * 12, 15.2, 1.6, [0xb9b4a6, 0xa9a094, 0xc4bfae][i], [U.g5, null], i);
  }

  // ------------------------------------------------------------------ Luis Batlle Berres y Julián Laguna
  _batlle(R) {
    const U = this.atlas; for (let i = 0; i < 12; i++) this.put([part(new THREE.TorusGeometry(0.28, 0.12, 7, 14).rotateX(I), { color: 0x191a1b, rough: 0.9, pos: [0, 0.12, 0] })], 2012 + (i % 3) * 0.8, 14.7, CURB_H + Math.floor(i / 3) * 0.24, 0, 0); this._parada(2072, -14.8); this._parada(2330, -14.8); this._parada(1106, 14.8);
    const f = this._front(R, 2494, -1); if (f) { const h = Math.min(f.h, 10), o = [box(0.9, 0.45, f.d + 0.6, { ...WHITE, pos: [0.25, h - 0.1, 0] }), box(0.5, 0.3, f.d + 0.3, { ...WHITE, pos: [0.16, 4.7, 0] })]; const q = CerroAvenida.prototype._cara.call(this, f, -1); this.put(o, q.s, q.l, 0, q.yaw); }
    for (const [s, l, c] of [[1962, -14.4, 0xc22a24], [2503, 14.4, 0x1f5fb0], [451, -14.6, 0x2b3036]]) this.put([...[-0.52, 0.52].map((z) => part(new THREE.TorusGeometry(0.33, 0.025, 6, 18).rotateY(I), { ...DARK, pos: [0, 0.34, z] })), rod([0, 0.34, 0.52], [0, 0.8, 0.12], 0.02, { color: c, rough: 0.4 }, 5), rod([0, 0.34, -0.52], [0, 0.95, -0.4], 0.02, { color: c, rough: 0.4 }, 5), rod([0, 0.78, 0.12], [0, 0.82, -0.42], 0.02, { color: c, rough: 0.4 }, 5), box(0.12, 0.06, 0.24, { ...DARK, pos: [0, 0.88, 0.16] }), rod([-0.24, 0.98, -0.4], [0.24, 0.98, -0.4], 0.015, DARK, 5)], s, l, CURB_H, 0.2, 0);
  }

  // ------------------------------------------------------------------ postes de madera con cables, a la izquierda
  _cables(P, v, [a, z] = [186, 2760], lat = -11.9) {
    const cab = { color: 0x16181a, rough: 0.7 }, S = []; for (let s = a; s < z; s += 36) S.push(s); S.forEach((s, i) => { this.put([cyl(0.12, 0.17, 9.2, 7, { ...WOOD, color: 0x7a6a56, pos: [0, 4.6, 0] }), box(1.9, 0.1, 0.1, { ...WOOD, pos: [0, 8.6, 0] }), ...(i % 3 === 0 ? [cyl(0.18, 0.185, 0.6, 8, { color: 0xc3282a, rough: 0.9, pos: [0, 0.6, 0] }), cyl(0.18, 0.185, 0.6, 8, { color: 0xe8e6de, rough: 0.9, pos: [0, 1.2, 0] }), cyl(0.18, 0.185, 0.6, 8, { color: 0x2c62b4, rough: 0.9, pos: [0, 1.8, 0] })] : [])], s, lat, CURB_H); if (!i) return; for (const x of [-0.8, 0, 0.8]) { let a = null; for (let j = 0; j <= 4; j++) { const t = j / 4; P.toWorld(S[i - 1] + 36 * t, lat + x, CURB_H + 8.65 - 3.2 * t * (1 - t), v); const b = v.toArray(); if (a) this.solid.push([s, rod(a, b, 0.018, cab, 3)]); a = b; } } });
    this._acometidas(P, v, S, lat);
  }

  _trees(P, v) {
    TREES.forEach(([s, lat, w, h, t], i) => { const e = Math.abs(lat) < 16 ? 'platano' : t ? 'tipa' : ['platano', 'paraiso', 'eucalipto'][Math.floor(hash(i, 502) * 3)], p = PORTE[e]; arboleda.enCalle(P, e, s, lat, Math.min(0, this.y0(s, lat)), { giro: hash(i, 501) * 6.28, ancho: w * p, alto: h * p, tono: t * 0.5 + hash(i, 503) * 0.3 }); });
  }

  _lote(cs) { const lot = []; for (let i = 0; i < 11; i++) if (i % 4 !== 2) lot.push([0, 1281.5 + i * 3 + (i > 6 ? 21 : 0), -23.4, I, cs[(i * 3) % 7]]); lot.push([0, 1066, -19.4, 0, 0xf2f2f0]); return lot; }
  _cocheras() { return []; }
  /** De los estacionados sólo se dibujan los que están a la vista: se rearma la tanda cada 30 m. */
  update(cam) {
    super.update(cam); if (LIVIANO || !this.tandas?.length || (this.vistos && this.vistos.distanceToSquared(cam) < 900)) return; (this.vistos ??= new THREE.Vector3()).copy(cam);
    for (const { m, mat, col } of this.tandas) {
      const n = col.length / 3, a = m.instanceMatrix.array, c = m.instanceColor.array; let k = 0;
      for (let i = 0; i < n; i++) { if ((mat[i * 16 + 12] - cam.x) ** 2 + (mat[i * 16 + 14] - cam.z) ** 2 > 360 * 360) continue; for (let j = 0; j < 16; j++) a[k * 16 + j] = mat[i * 16 + j]; for (let j = 0; j < 3; j++) c[k * 3 + j] = col[i * 3 + j]; k++; }
      m.count = k; m.visible = k > 0; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true;
    }
  }
  _vehicles() {
    this.tandas = []; this.vistos = null;
    const id = (this.job = (this.job ?? 0) + 1), P = this.city.path, v = new THREE.Vector3(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    this.city.avenida.lods.then(([bus, taxi, sedan, pick, truck]) => {
      if (id !== this.job || !this.on) return; const G = this.geo ??= {}, cs = [0xf2f2f0, 0x9aa1a8, 0x9c2f2b, 0x2b3036, 0xd9d5cc, 0x35557d, 0x4d5a40];
      const add = (kind, geo, list) => { if (!list.length) return; const m = this._inst(geo, parkedMaterial(kind), list.length); list.forEach(([, s, lat, yaw, col, y], i) => { P.toWorld(s, lat, 0.12 + (y ?? 0), v); m.setMatrixAt(i, M.compose(v, q.setFromEuler(e.set(0, -P.heading(s) + yaw, 0)), one)); m.setColorAt(i, new THREE.Color(col ?? 0xffffff)); }); this.tandas.push({ m, mat: m.instanceMatrix.array.slice(), col: m.instanceColor.array.slice() }); this.vistos = null; }, of = (k) => this.quietos.filter((x) => x[0] === k);
      const lot = this._lote(cs);
      if (sedan) add('sedan', (G.sedan ??= whitePaint(bakeModel(sedan[1].scene, PARKED).geometry)), [...of('sedan'), ...lot]); if (pick) add('pickup', (G.pick ??= whitePaint(bakeModel(pick[1].scene, PARKED).geometry)), of('pick')); if (truck) add('truck', (G.truck ??= bakeModel(truck[1].scene, PARKED).geometry), of('truck'));
      if (bus) add('bus', (G.bus ??= dressed(bus[1] ?? bus[0], [0xe9ebea, 0x1f6b43, 0xb92a2a])), [...of('bus'), ...this._cocheras()]); if (taxi) { add('taxi', (G.taxi ??= dressed(taxi[1] ?? taxi[0], [0xeeeeea, 0xf0a41c])), of('taxi')); add('taxi', (G.taxiE ??= dressed(taxi[1] ?? taxi[0], [0xf2f2f0, 0xe07a1c])), of('taxiE')); }
    });
  }
}
