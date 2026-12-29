import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT } from '../config.js';
import { box, cyl, merge, part, rod } from '../utils/geometry.js';
import { hash } from '../utils/math.js';
import { SURF } from './shaders/surface.glsl.js';
import { bakeModel } from '../assets/bakeModel.js';
import { dipCerro, whitePaint } from './CerroPuente.js';
import { PARKED, parkedMaterial } from '../entities/VehicleFactory.js';
import { Atlas, CerroAvenida, mergeUV, panel } from './CerroAvenida.js';
import { canvasTexture } from './ProceduralTextures.js';
import { relieve } from './Relieve.js';
import { arboleda, especieDe, PORTE } from './arboles/Arboleda.js';
import { FRENTE } from './shaders/frentes.glsl.js';

/*
 * Segunda mitad del Cerro: depósitos y fábricas a la derecha del Pantanoso, calle Grecia con las sedes de Cerro y Rampla,
 * Estadio Olímpico, rambla de Suiza, playa y Parque Vaz Ferreira. Comercios inventados; las dos sedes van por nombre y colores,
 * sin copiar escudos. Todo en (s, lat); las piezas altas se nivelan para que un edificio no se incline con la cuesta.
 */
const END = 5200, I = Math.PI / 2, D = -Math.PI / 2, yawOf = (k) => (k > 0 ? D : I);
export const CON = { color: 0xb1aca0, rough: 0.88, surf: SURF.concrete }, GREY = { color: 0x7d7b74, rough: 0.9, surf: SURF.concrete }, STEEL = { color: 0x4a5157, rough: 0.45, metal: 0.75 }, DARK = { color: 0x1d2023, rough: 0.6, metal: 0.4 };
export const GLASS = { color: 0x3c4a54, rough: 0.12, metal: 0.55, surf: SURF.metal }, WOOD = { color: 0x6e553c, rough: 0.9 }, BRICK = { color: 0x8f4534, rough: 0.92, surf: SURF.concrete }, WHITE = { color: 0xe2dfd4, rough: 0.88, surf: SURF.concrete };
export const wall = (color) => ({ color, rough: 0.9, surf: SURF.concrete });
const SEDE = { cerro: 2592, rampla: 2751 }, CANCHA = { s: 3318, lat: -138, y: 14.5 };

/** Alturas reales de la avenida (metros sobre el agua), con el lomo del puente. */
const PROFILE = [[-200, 4], [0, 3.2], [60, 3.2], [180, 6], [300, 3.2], [380, 2.2], [620, 2.2], [700, 2.6], [800, 3.6], [930, 8], [1100, 13], [1220, 14], [1355, 15], [1460, 9], [1560, 12], [1650, 13], [1750, 15], [1850, 15], [1950, 13], [2040, 15], [2137, 17], [2235, 22], [2333, 25], [2450, 22.5], [2530, 23], [2626, 25.5], [2724, 27], [2822, 23], [2915, 16.5], [3010, 20], [3110, 25], [3200, 26], [3311, 23], [3400, 17], [3470, 9.5], [3540, 5.6], [3640, 6.2], [3760, 4.4], [3870, 5.6], [3960, 4], [4060, 3.6], [4200, 4], [4350, 5.5], [4500, 8], [4620, 10], [4800, 12]];

const cam = (s, lat, to, cel) => ({ k: 'camina', s, lat, to, cel: !!cel }), esp = (s, lat, yaw, cel) => ({ k: 'espera', s, lat, yaw, cel: !!cel }), ven = (s, lat, yaw) => ({ k: 'vende', s, lat, yaw });
const GENTE = [
  esp(1252, -14, D, 1), cam(1300, 13, 14, 1), ven(1283, -14.6, D), cam(1420, -13, 18), esp(1478, 14, I, 1), ven(1771, -14.4, D), cam(1810, 13, 16, 1), { k: 'robo', s: 1905, lat: 13, yaw: I, to: [1911, 14.3] }, cam(2060, -13, 18, 1), cam(2230, 13, 16), { k: 'robo', s: 2410, lat: -13.1, yaw: D, to: [2417, -14.4] },
  esp(2586, 14, I), esp(2588, 14.4, 2.4, 1), esp(2597.5, 13.8, I), ven(2664, 14.4, I), esp(2745, -14, D), esp(2747, -14.4, -2.4, 1), esp(2756.5, -13.9, D), esp(2771, 14.2, I), cam(2860, -13, 16, 1), ven(3078, 14.4, I), cam(3180, 13, 16), esp(3322, -14, D, 1), esp(3328, -14.3, 0.4), cam(3366, -13, 9, 1),
  cam(3530, -13, 26), cam(3620, 13, 14, 1), cam(3700, -13, 26, 1), esp(3782, -14.4, D), cam(3850, -13, 20), esp(3902, -14, D, 1), esp(3904, -14.4, -2.3), cam(3985, -13, 24), esp(4052, -14, D), cam(4110, -13, 30, 1), cam(4240, -13, 24), cam(4330, 13, 20, 1), cam(4440, -13, 24), esp(4560, 14, I), esp(4562, 14.3, 2.5, 1), esp(4590, -14, D), esp(4593, 14, I), esp(4597, 13.8, 2.6),
];
// Plátanos de Grecia, eucaliptos de la costa, pinos y sauces del parque. [s, lat, ancho, alto, tono]
const TREES = [[1372, 15, 1.2, 1.15, 0], [1386, 22, 1.3, 1.2, 0], [2745, 14.9, 0.95, 0.9, 1], [2778, -14.9, 1.05, 1, 1], [2792, -14.9, 0.95, 0.95, 1], [2862, 14.9, 1.3, 1.2, 0], [3296, 14.9, 1.25, 1.15, 1], [3316, 14.9, 1.2, 1.2, 0], [3290, -14.9, 1.15, 1.15, 0]];
for (let i = 0; i < 12; i++) TREES.push([3412 + i * 9 + hash(i, 601) * 5, -(19 + hash(i, 602) * 24), 0.85 + hash(i, 603) * 0.4, 1.15 + hash(i, 604) * 0.4, 0]);
for (let i = 0; i < 18; i++) if (i % 3) TREES.push([3530 + i * 19 + hash(i, 605) * 8, -(23 + hash(i, 606) * 9), 0.75 + hash(i, 607) * 0.4, 1.2 + hash(i, 608) * 0.5, 0]);
for (let i = 0; i < 64; i++) TREES.push([4175 + i * 11.5 + hash(i, 611) * 6, 21 + Math.pow(hash(i, 612), 1.3) * 62, 0.85 + hash(i, 613) * 0.6, 1 + hash(i, 614) * 0.55, hash(i, 615) < 0.2 ? 1 : 0]);
for (let i = 0; i < 16; i++) TREES.push([4320 + i * 24 + hash(i, 621) * 9, -(34 + hash(i, 622) * 32), 0.8 + hash(i, 623) * 0.4, 0.9 + hash(i, 624) * 0.3, 0]);
const PALMS = [[3556, -18, 0.5, 1.1], [3572, -19, 0.52, 0.95], [3590, -18, 0.48, 1.2], [3690, -18, 0.54, 1.15], [3712, -18, 0.5, 1.25], [3734, -18, 0.54, 1.1], [3756, -18, 0.5, 1.2], [3876, -24, 0.56, 1.25], [3896, -30, 0.52, 1.1], [3918, -23, 0.56, 1.3], [3938, -29, 0.5, 1.2]];

/** Distancia de la avenida al agua frente a Suiza. */
const ORILLA = (s, r) => 38 + 7 * Math.sin(s * 0.021) + 6 * r + 40 * Math.max(0, 1 - (s - 3486) / 60);
function where(P, [x, z], v) { let b = 1e9, r = [0, 0]; for (let s = 3100; s < 3560; s += 4) { P.toWorld(s, 0, 0, v); const d = (v.x - x) ** 2 + (v.z - z) ** 2; if (d < b) { b = d; const a = P.heading(s), dx = x - v.x, dz = z - v.z; r = [s + dx * Math.sin(a) - dz * Math.cos(a), dx * Math.cos(a) + dz * Math.sin(a)]; } } return r; }
/** Agua, playa y verdes que dependen del trazado; se arma una sola vez. */
function costa(R, P) {
  const v = new THREE.Vector3(), poly = (kind, L) => R.floors.push({ kind, p: L.map(([s, l]) => { P.toWorld(s, l, 0, v); return new THREE.Vector2(v.x, v.z); }) }), shore = [];
  for (let s = 3486; s <= 3966; s += 12) shore.push([s, -ORILLA(s, hash(s, 631))]);
  poly('w', [...shore, [3966, -176], [3486, -176]]);
  poly('v', [...shore.map(([s, l]) => [s, l + 4]).reverse(), [3490, -20.5], [3966, -20.5]].reverse());
  poly('v', [[3382, -16], [3462, -16], [3462, -62], [3382, -62]]);
  poly('v', [[3244, -78], [3392, -78], [3392, -198], [3244, -198]]);
  R.streets = R.streets.flatMap((t) => { const runs = []; let run = []; for (const q of t.p) { const [s, l] = where(P, q, v); if (s > 3236 && s < 3398 && l < -72 && l > -215) { if (run.length > 1) runs.push({ ...t, p: run }); run = []; } else run.push(q); } if (run.length > 1) runs.push({ ...t, p: run }); return runs; }); // la cancha corta la calle de atrás
}

/** Datos del barrio: relieve, lotes que se modelan aparte y empresas en lugar de casas junto al Pantanoso. */
export function ramblaCerro(R) {
  R.relief = { profile: PROFILE, end: END, early: [380, 580], prepare: costa, pads: [[CANCHA.s, CANCHA.lat, 116, 150, CANCHA.y]] };
  const gone = [[100, 706, 0, 82], [SEDE.cerro - 12, SEDE.cerro + 22, 14, 30], [SEDE.rampla - 18, SEDE.rampla + 14, -34, -14], [3290, 3352, -100, -14], [3232, 3402, -250, -62], [3196, 3230, -36, -14]];
  R.buildings = R.buildings.filter((b) => !gone.some(([a, z, l, m]) => b.s > a && b.s < z && b.lat > l && b.lat < m));
  // primera línea de casas de Suiza y la rambla, del lado de tierra
  R.buildings = R.buildings.filter((b) => !(b.s > 3524 && b.s < 4040 && b.lat > 0 && b.lat - b.w / 2 < 30));
  for (let s = 3530, i = 0; s < 4034; i++) { const d = 8 + Math.floor(hash(i, 711) * 7), c = s + d / 2; if ([3556, 3657, 3756, 3857, 3957].some((q) => Math.abs(c - q) < d / 2 + 6.5)) { s += 3; continue; } if (hash(i, 712) > 0.1) { const w = 9 + Math.floor(hash(i, 713) * 5); R.buildings.push({ s: c, lat: 15.1 + w / 2 + (hash(i, 714) < 0.25 ? 2.5 : 0), h: hash(i, 715) < 0.7 ? 3.4 + hash(i, 716) * 1.4 : 6.2 + hash(i, 716) * 1.6, w, d, yaw: 0 }); } s += d + 0.4; }
  R.buildings.push({ s: 2572.5, lat: 20.6, h: 4.2, w: 11, d: 13, yaw: 0 }, { s: 2606.5, lat: 20.6, h: 6.4, w: 11, d: 9, yaw: 0 });
  R.buildings.sort((a, b) => a.s - b.s);
  const bare = [[1244, 1292, 0], [1362, 1396, 1], [SEDE.cerro - 16, SEDE.cerro + 16, 1], [SEDE.rampla - 20, SEDE.rampla + 20, -1], [2736, 2782, 0], [2855, 2872, 1], [3284, 3372, -1], [3290, 3322, 1]];
  R.trees = R.trees.map((t, i) => { const s = ((R.treeFirst + i) * 650) / 109; return t && bare.some(([a, z, k]) => s > a && s < z && (!k || Math.sign(t) === k)) ? 0 : t; });
  R.palms = [...(R.palms ?? []), ...PALMS];
}

export class CerroRambla {
  constructor(city) { this.city = city; this.on = false; this.people = GENTE; this.meshes = []; }
  _inst(geo, mat, n) { return this.city.puente._inst(geo, mat, n); }
  _front(R, s, k) { return CerroAvenida.prototype._front.call(this, R, s, k); }

  build(R) {
    const C = this.city, P = C.path, v = new THREE.Vector3(), first = C.temp.length; this.R = R; this.solid = []; this.flat = [];
    const place = (g, s, lat, y, yaw, level) => { // level: todo lo que pasa de 60 cm conserva la horizontal del origen
      P.toWorld(s, lat, y, v); const x = v.x, z = v.z; g.rotateY(-P.heading(s) + yaw).translate(x, y, z); if (!level) return g;
      const p = g.attributes.position, h = relieve.at(x, z); for (let i = 0; i < p.count; i++) if (level === 2 || p.getY(i) > y + 0.6) p.setY(i, p.getY(i) + h - relieve.at(p.getX(i), p.getZ(i))); return g; };
    this.put = (parts, s, lat, y = 0, yaw = 0, level = 1) => this.solid.push([s, place(merge(parts), s, lat, y, yaw, level)]);
    this.sign = (w, h, uv, s, lat, y, yaw = 0, off = [0, 0, 0]) => { let g = panel(w, h, uv).translate(off[0], off[1] + y, off[2]); this.flat.push(place(g, s, lat, 0, yaw, 2)); };
    if (!this.atlas) this._art();
    this._compose(R, P, v);
    const big = (m) => { m.receiveShadow = m.frustumCulled = true; m.geometry.computeBoundingSphere(); m.geometry.boundingSphere.radius += 25; return m; };
    for (let a = 0; a < 5000; a += 420) { const g = this.solid.filter(([s]) => s >= a && s < a + 420).map((q) => q[1]); if (g.length) big(C._add(merge(g), C.pbr, { cast: true })); }
    big(C._add(mergeUV(this.flat), this.signMat)); this.meshes = C.temp.slice(first).filter((m) => m.geometry.boundingSphere && !m.isInstancedMesh && m.material === C.pbr); this.solid = this.flat = null; this._vehicles();
  }

  _compose(R, P, v) {
    this._patches(P, v); this._industria(); this._grecia(R); this._sedes(); this._estadio(P, v); this._costanera(); this._playa(); this._parque(); this._bahia(P); this._trees(P, v);
  }

  _art() {
    const A = new Atlas(2048, 2400), W = '#ffffff', T = (...a) => A.text(...a), U = this.atlas = {}; this.n = {};
    const stripes = (w, h, cs, dir = 1) => A.add(w, h, (x) => cs.forEach((c, i) => { x.fillStyle = c; dir ? x.fillRect((w / cs.length) * i, 0, w / cs.length + 1, h) : x.fillRect(0, (h / cs.length) * i, w, h / cs.length + 1); }));
    U.cerro = T(900, 110, '#f4f7f8', [['CLUB ATLÉTICO CERRO', 0.9, '#1f6fb5']], { edge: '#5fb0e0' }); U.cerro2 = T(420, 90, '#4fa3d8', [['SEDE SOCIAL', 0.8, W]]); U.cerroF = stripes(180, 120, ['#5fb0e0', '#f6f8f8', '#5fb0e0', '#f6f8f8', '#5fb0e0']);
    U.rampla = T(900, 110, '#c5242a', [['RAMPLA JUNIORS F.C.', 0.9, W]], { edge: '#f2f0e6' }); U.rampla2 = T(420, 90, '#0f5a34', [['SEDE SOCIAL', 0.8, W]]); U.ramplaF = stripes(180, 120, ['#c5242a', '#12693d', '#c5242a', '#12693d'], 0);
    U.estadio = T(900, 120, '#0f5a34', [['ESTADIO OLÍMPICO', 0.86, W]], { edge: '#c5242a' }); U.estFlecha = T(430, 110, '#0d5a34', [['←  ESTADIO OLÍMPICO', 0.8, W]], { font: 'Arial', edge: W });
    U.parque = T(700, 120, '#5a3b22', [['PARQUE VAZ FERREIRA', 0.8, '#f3e6c4']], { edge: '#f3e6c4' }); U.playa = T(430, 170, '#1f5fb0', [['PLAYA DEL CERRO', 0.5, W], ['PROHIBIDO PERROS EN LA ARENA', 0.24, '#f6d34a']], { edge: W }); U.rambla = T(520, 100, '#1d4c9c', [['RAMBLA JOSÉ GURVICH', 0.8, W]], { edge: W });
    U.pitch = A.add(640, 410, (x, w, h) => { for (let i = 0; i < 10; i++) { x.fillStyle = i % 2 ? '#4d7a34' : '#5a893c'; x.fillRect((w / 10) * i, 0, w / 10 + 1, h); } x.strokeStyle = '#eef0e8'; x.lineWidth = 3; x.strokeRect(14, 14, w - 28, h - 28); x.beginPath(); x.moveTo(w / 2, 14); x.lineTo(w / 2, h - 14); x.stroke(); x.beginPath(); x.arc(w / 2, h / 2, 55, 0, 7); x.stroke(); for (const [a, b] of [[14, 98], [w - 112, 98]]) x.strokeRect(a, h / 2 - 120, b, 240); for (const a of [14, w - 48]) x.strokeRect(a, h / 2 - 55, 34, 110); });
    U.court = A.add(330, 190, (x, w, h) => { x.fillStyle = '#2f6fd0'; x.fillRect(0, 0, w, h); x.fillStyle = '#c9482c'; x.fillRect(0, 0, w, 16); x.fillRect(0, h - 16, w, 16); x.strokeStyle = '#eef0ee'; x.lineWidth = 5; x.strokeRect(20, 26, w - 40, h - 52); x.beginPath(); x.moveTo(w / 2, 26); x.lineTo(w / 2, h - 26); x.stroke(); x.beginPath(); x.arc(w / 2, h / 2, 28, 0, 7); x.stroke(); });
    U.price = A.add(150, 200, (x, w, h) => { x.fillStyle = '#23282a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#8a6a44'; x.lineWidth = 10; x.strokeRect(0, 0, w, h); x.textAlign = 'left'; ['POLLO  390', 'MILANESA 250', 'CHIVITO 420', 'PIZZA  180', 'TORTAS 40'].forEach((t, i) => { x.fillStyle = ['#f6e27a', '#f3f1ea', '#8fd3a6', '#f3a6a0', '#f3f1ea'][i]; x.font = '700 18px Comic Sans MS, Arial'; x.fillText(t, 16, 40 + i * 33, w - 28); }); });
    U.brick = A.add(300, 150, (x, w, h) => { x.fillStyle = '#a29384'; x.fillRect(0, 0, w, h); for (let j = 0; j < 12; j++) for (let i = -1; i < 11; i++) { const q = hash(i * 13 + j, 641) * 34; x.fillStyle = `rgb(${132 + q},${62 + q * 0.6},${46 + q * 0.5})`; x.fillRect(i * 30 + (j % 2) * 15, j * 12.6, 28, 11); } });
    U.shut = A.add(300, 180, (x, w, h) => { for (let i = 0; i < h; i += 9) { x.fillStyle = i % 18 ? '#8d9296' : '#666b6f'; x.fillRect(0, i, w, 9); } x.strokeStyle = '#b8323a'; x.lineWidth = 9; x.lineCap = 'round'; x.beginPath(); x.moveTo(40, 120); x.bezierCurveTo(70, 30, 110, 70, 92, 125); x.moveTo(140, 60); x.bezierCurveTo(220, 40, 210, 120, 150, 120); x.stroke(); });
    U.win = A.add(300, 180, (x, w, h) => { x.fillStyle = '#273038'; x.fillRect(0, 0, w, h); for (let i = 0; i < 34; i++) { x.fillStyle = ['#b7483a', '#d8b04a', '#5b8a5a', '#d9d3c2', '#476c98'][i % 5]; x.fillRect(12 + (i % 12) * 23, 66 + Math.floor(i / 12) * 36, 15, 22); } x.fillStyle = 'rgba(200,215,225,.14)'; x.fillRect(40, 0, 46, h); x.fillRect(190, 0, 22, h); x.fillStyle = '#8d8a80'; for (const u of [0, 98, 200, 295]) x.fillRect(u, 0, 5, h); });
    U.mural1 = A.add(620, 170, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f0b35a'); g.addColorStop(1, '#d4587a'); x.fillStyle = g; x.fillRect(0, 0, w, h); x.fillStyle = '#2b5f8f'; x.beginPath(); x.moveTo(0, h); x.bezierCurveTo(140, 40, 260, 40, 420, h); x.fill(); x.fillStyle = '#f5e8c4'; x.fillRect(188, 52, 44, 22); x.fillStyle = '#f7e35c'; x.beginPath(); x.arc(520, 56, 32, 0, 7); x.fill(); for (let i = 0; i < 7; i++) { x.fillStyle = ['#e94f37', '#3f9a4a', '#f7f2e4', '#5b3f8c', '#1f8fb5', '#e0a21a', '#d4587a'][i]; const p = 340 + i * 38; x.beginPath(); x.arc(p, 104, 11, 0, 7); x.fill(); x.fillRect(p - 11, 116, 22, 54); } });
    U.mural2 = A.mural(620, 104, 'LA PLAZA ES DE TODOS', 71, ['#d2392e', '#2c62b4', '#2f8a4c', '#f0b920']); U.mural3 = A.mural(620, 104, 'CERRO · MAR Y SOL', 83, ['#4fa3dc', '#f0b920']); U.mural4 = A.mural(620, 104, 'ARRIBA RAMPLA', 91, ['#c5242a', '#12693d']); U.goma = A.mural(420, 104, 'GOMERÍA', 97, ['#c8362c']);
    const names = { bebe: ['MUNDO BEBÉ', '#3a3f45', '#f2f0e6'], super: ['SÚPER DEL CERRO', '#173a86', W], cobra: ['COBRANZAS', '#1c49ad', '#f6c21c'], vet: ['VETERINARIA', '#127a78', W], comite: ['COMITÉ VECINAL', '#e9e2c0', '#2c62b4'], roti: ['ROTISERÍA', '#a8201d', '#f7e7b8'], banco: ['BIBLIOTECA', '#e9e6da', '#1f4f8c'], kiosco: ['KIOSCO · PARRILLA', '#c3201e', '#f7e7b8'], ferre: ['FERRETERÍA', '#1c7a55', '#f6e27a'], panal: ['PAÑALERA', '#e07a1c', W], fruta: ['FRUTAS LA CUESTA', '#1f5fae', '#f6e27a'], centro: ['CENTRO COMUNAL', '#b7386a', W], almac: ['ALMACÉN', '#2c5f3c', W], pan: ['PANADERÍA', '#e9dcb8', '#7c2f1c'], bar: ['BAR LA RAMBLA', '#1d4c6c', '#f3e6c4'], salon: ['SALÓN', '#8b8272', '#3a342a'], pelu: ['PELUQUERÍA', '#6d2f73', W], bici: ['BICICLETERÍA', '#24272c', '#f2b91d'], logis: ['LOGÍSTICA DEL OESTE', '#17408a', W], metal: ['METALÚRGICA PANTANOSO', '#d9dcdc', '#b0231d'], frigo: ['FRIGORÍFICO LA VILLA', '#f0efe8', '#1b4f8a'], lana: ['BARRACA DE LANAS', '#7c3b28', '#f3e6c4'], depo: ['DEPÓSITO 4', '#e0a21a', '#23262b'], envas: ['ENVASES DEL SUR', '#1c7a55', W] };
    for (const [k, [t, bg, fg]] of Object.entries(names)) U[k] = T(440, 78, bg, [[t, 0.84, fg]]);
    const map = canvasTexture(A.c, { srgb: true, repeat: false }); map.anisotropy = 8; this.signMat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }

  // ------------------------------------------------------------------ suelos con color por vértice
  _patches(P, v) {
    const pos = [], col = [], idx = [], c = new THREE.Color(), mix = (a, b) => [new THREE.Color(a), new THREE.Color(b)], brick = mix(0x8d6a58, 0x7a5a4b), slab = mix(0x77736a, 0x66625a), dirt = mix(0x6f6653, 0x5f5a4c), sand = mix(0xb89c6c, 0xa98e62), grass = mix(0x4f6a30, 0x65703a);
    const patch = (s0, s1, l0, l1, [a, b], y, seed) => { const [p, q] = l0 < l1 ? [l0, l1] : [l1, l0], ns = Math.max(1, Math.round((s1 - s0) / 6)), nl = Math.max(1, Math.round((q - p) / 7)), o = pos.length / 3; for (let i = 0; i <= ns; i++) for (let j = 0; j <= nl; j++) { const s = s0 + ((s1 - s0) * i) / ns, l = p + ((q - p) * j) / nl; P.toWorld(s, l, y - (s < 352 ? dipCerro(s, l) : 0), v); pos.push(v.x, v.y, v.z); c.copy(a).lerp(b, hash(i * 53 + j, seed)).toArray(col, col.length); if (i && j) { const k = o + i * (nl + 1) + j; idx.push(k - nl - 2, k - nl - 1, k - 1, k - nl - 1, k, k - 1); } } };
    patch(248, 346, 32, 74, dirt, 0.08, 21); patch(352, 440, 41, 78, slab, 0.07, 22); patch(500, 574, 44, 84, dirt, 0.08, 23); patch(598, 692, 44, 88, slab, 0.09, 24);
    patch(3291, 3350, -15.2, -78, slab, 0.1, 25); patch(3384, 3460, -15.2, -24, brick, 0.12, 26); patch(3494, 3862, -15.2, -20.5, brick, 0.12, 27); patch(3862, 3958, -15.2, -40, brick, 0.13, 28); patch(3962, 4146, -15.2, -23, sand, 0.09, 29); patch(4146, 4640, -15.2, -18, brick, 0.1, 30); patch(4160, 4700, 15.2, 90, grass, 0.075, 31); patch(4556, 4640, 15.2, 34, brick, 0.13, 32);
    patch(SEDE.cerro - 10, SEDE.cerro + 8, 13.9, 18, slab, 0.15, 33); patch(SEDE.rampla - 16, SEDE.rampla + 12, -13.9, -18, slab, 0.15, 34);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); this.city._add(g, this.city.floor, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
  }

  // ------------------------------------------------------------------ derecha del Pantanoso: sólo empresas
  _industria() {
    const U = this.atlas, y0 = (s, l) => -(s < 352 ? dipCerro(s, l) : 0);
    /** Nave de chapa: w a lo ancho (lat), d a lo largo, techo a dos aguas y portones hacia la avenida. */
    const nave = (s, lat, w, d, h, color, roof, uv, { bays = 2, chim } = {}) => {
      const m = { color, rough: 0.62, metal: 0.25, surf: SURF.metal }, r = { color: roof, rough: 0.6, metal: 0.35, surf: SURF.metal }, a = 0.16, p = [box(w, h, d, { ...m, pos: [0, h / 2 - 1, 0] }), box(w + 0.2, 1.3, d + 0.2, { ...CON, pos: [0, 0.35, 0] })], hw = w / 2 / Math.cos(a) + 0.3;
      for (const k of [-1, 1]) p.push(box(hw, 0.14, d + 0.9, { ...r, rot: [0, 0, -k * a], pos: [(k * w) / 4, h - 1 + Math.tan(a) * (w / 4) + 0.05, 0] }));
      for (const k of [-1, 1]) p.push(part(new THREE.CylinderGeometry(1, 1, 0.1, 3).rotateX(Math.PI / 2).rotateZ(0), { ...m, scale: [w / 1.732, (Math.tan(a) * w) / 3, 1], pos: [0, h - 1 + (Math.tan(a) * w) / 6 - 0.05, (k * d) / 2] }));
      for (let z = -d / 2 + 1; z < d / 2; z += 1.5) p.push(box(0.08, h - 1.4, 0.12, { ...m, color: roof, pos: [-w / 2 - 0.03, h / 2 - 0.4, z] })); for (let z = -d / 2 + 4; z < d / 2 - 2; z += 6) p.push(box(0.1, 0.9, 3.2, { ...GLASS, pos: [-w / 2 - 0.06, h - 2, z] }));
      for (let i = 0; i < bays; i++) { const z = ((i + 0.5) / bays - 0.5) * d * 0.8; p.push(box(0.16, 4, 4.4, { color: 0x596066, rough: 0.55, metal: 0.4, pos: [-w / 2 - 0.08, 2, z] }), box(0.22, 0.3, 5, { color: 0xe0b01c, pos: [-w / 2 - 0.1, 4.15, z] })); }
      if (chim) p.push(cyl(0.5, 0.65, h + 7, 12, { ...BRICK, pos: [w / 4, (h + 7) / 2, d / 3] })); this.put(p, s, lat, y0(s, lat)); this.sign(Math.min(d * 0.55, 13), Math.min(d * 0.55, 13) * 0.177, uv, s, lat, y0(s, lat) + h - 3.2 + (h < 8 ? 0.8 : 0), D, [0, 0, w / 2 + 0.2]);
    };
    nave(120, 47, 20, 26, 8, 0xa9b0b2, 0x6f7a80, U.envas); nave(270, 52, 22, 32, 9, 0x8fa3b4, 0x4f6474, U.logis, { bays: 3 }); nave(318, 55, 24, 34, 9.5, 0xb8b2a2, 0x84614f, U.lana);
    nave(372, 57, 24, 32, 9, 0xc9cbc6, 0x52636c, U.metal, { chim: true }); nave(416, 56, 22, 34, 8.5, 0xb4a27c, 0x6d5a45, U.depo, { bays: 3 }); nave(536, 62, 26, 50, 10, 0xd6d8d4, 0x5d6d78, U.frigo, { bays: 4, chim: true }); nave(630, 66, 24, 42, 9, 0x7f9aa8, 0x475a66, U.logis, { bays: 3 }); nave(676, 62, 20, 28, 8, 0xc2b8a4, 0x8a5a46, U.envas);
    for (const [s, l] of [[570, 50], [577, 51], [574, 58]]) this.put([cyl(2.6, 2.6, 11, 20, { color: 0xc3c8c8, rough: 0.45, metal: 0.55, pos: [0, 5.5, 0] }), part(new THREE.ConeGeometry(2.8, 1.8, 20), { color: 0x9ca3a5, rough: 0.5, metal: 0.5, pos: [0, 11.9, 0] }), ...[2.4, 5, 7.6].map((y) => cyl(2.66, 2.66, 0.12, 20, { ...STEEL, pos: [0, y, 0] }))], s, l);
    const reja = (a, z, l) => { for (let s = a; s < z; s += 4) this.put([box(0.22, 0.5, 4, { ...CON, pos: [0, 0.25, 0] }), box(0.03, 1.7, 3.9, { color: 0x6b7479, rough: 0.6, metal: 0.5, pos: [0, 1.3, 0] }), box(0.09, 2.5, 0.09, { ...STEEL, pos: [0, 1.25, 2] })], s + 2, l, y0(s + 2, l), 0, 0); }; reja(504, 576, 43); reja(600, 640, 43); reja(652, 690, 43); reja(252, 300, 31.5);
    for (let i = 0; i < 26; i++) { const s = 604 + hash(i, 651) * 84, l = 46 + hash(i, 652) * 5; this.put([box(1.1, 0.14, 1.2, { ...WOOD, pos: [0, 0.1, 0] }), box(1, 0.9, 1.1, { color: [0x9a7348, 0x476c98, 0xb7b1a4][i % 3], rough: 0.85, pos: [0, 0.62, 0] })], s, l, 0.06, hash(i, 653)); }
    for (const [s, l, c] of [[516, 47, 0xa33a2a], [523, 47, 0x2c5f8f], [262, 34.5, 0x2f7a55], [608, 47.4, 0xc07a24]]) this.put([box(2.44, 2.6, 6.1, { color: c, rough: 0.6, metal: 0.3, surf: SURF.metal, pos: [0, 1.32, 0] }), ...[-2, -1, 0, 1, 2].map((z) => box(2.5, 2.2, 0.12, { color: c, rough: 0.7, metal: 0.3, pos: [0, 1.32, z * 1.2] }))], s, l, y0(s, l) + 0.06);
  }

  // ------------------------------------------------------------------ calle Grecia: frentes sobre las casas reales
  /** Viste la casa más cercana: color, cornisa, cartel, vidriera o cortina, puerta y toldo. */
  /** Cables que bajan de cada poste a los frentes más cercanos de las dos veredas. */
  _acometidas(P, v, postes, lat) {
    const cab = { color: 0x16181a, rough: 0.7 }; postes.forEach((s, i) => { for (const k of [-1, 1]) for (const d of k < 0 ? [-9, 8] : [4]) { if (hash(i * 7 + d, 616 + k) > (k < 0 ? 0.62 : 0.4)) continue; const f = this._front(this.R, s + d, k); if (!f || Math.abs(f.s - s) > 22) continue;
      const A = P.toWorld(s, lat, CURB_H + 8.3, v).toArray(), y = Math.min(f.h - 0.5, 5.4), B = P.toWorld(f.s + (s + d - f.s) * 0.8, k * f.lat, y, v).toArray(), C = (t) => [0, 1, 2].map((j) => A[j] + (B[j] - A[j]) * t - (j === 1 ? 2.2 * t * (1 - t) : 0)); let a = A; for (let j = 1; j <= 5; j++) { const b = C(j / 5); this.solid.push([s, rod(a, b, 0.024, cab, 3)]); a = b; } } });
  }

  /** Viste la casa real de esa vereda: color, puerta y ventana o vidriera, y le cuelga cartel, toldo, porche y balcones. */
  _frente(R, s, k, { c = 0xd8d2c2, t = 0x9a958a, uv, win, awn, bal, porch } = {}) {
    const U = this.atlas, f = this._front(R, s, k); if (!f) return null; const w = f.d - 0.1, q = CerroAvenida.prototype._cara.call(this, f, k), y = Math.min(f.h - 0.75, 3.5), yw = yawOf(k) + q.yaw, z = this.base?.(f, k) ?? 0, o = [];
    this.city.frentes.vestir(f.n, { tipo: win === 'shut' ? FRENTE.cortina : win || uv ? FRENTE.local : FRENTE.vivienda, tono: c, zoc: t, balcones: !!bal });
    if (porch) o.push(box(2.2, 0.14, w * 0.7, { color: 0x8a4a38, rough: 0.85, rot: [0, 0, k * -0.14], pos: [-k * 1.05, 2.85, -w * 0.1] }), rod([-k * 2, 0, -w * 0.42], [-k * 2, 2.7, -w * 0.42], 0.06, WHITE, 6), rod([-k * 2, 0, w * 0.22], [-k * 2, 2.7, w * 0.22], 0.06, WHITE, 6));
    if (awn) for (let i = 0; i < 6; i++) o.push(box(1.35, 0.05, (w * 0.7) / 6, { color: awn === 1 ? 0x868b8c : i % 2 ? 0xe4dfd2 : awn, rough: 0.85, surf: awn === 1 ? SURF.metal : SURF.cloth, rot: [0, 0, k * -0.28], pos: [-k * 0.7, y - 0.65, -w * 0.12 + (i - 2.5) * ((w * 0.7) / 6)] }));
    if (o.length) this.put(o, q.s, q.l, z, q.yaw); const cw = Math.min(w * 0.86, 6.4); if (uv) { this.sign(cw, cw * 0.177, uv, q.s, q.l, y + z, yw, [0, 0, 0.1]); this.put([box(0.09, cw * 0.177 + 0.08, cw + 0.08, { ...STEEL, color: 0x2a2e32, pos: [-k * 0.045, y, 0] })], q.s, q.l, z, q.yaw); }
    if (win === 'shut') this.sign(w * 0.56, Math.min(2.3, y - 0.6), U.shut, q.s, q.l, Math.min(2.3, y - 0.6) / 2 + 0.05 + z, yw, [k * w * -0.14, 0, 0.03]); return { ...f, l: q.l };
  }

  _grecia(R) {
    const U = this.atlas;
    const frente = (s, k, o) => this._frente(R, s, k, o);
    const L = [[1250, -1, { c: 0xe8e6de, t: 0x173a86, uv: U.super, win: 1 }], [1252, 1, { c: 0x4a4e53, uv: U.bebe, win: 1, awn: 0x3a3f45 }], [1264, 1, { c: 0xb8c4cc, t: 0xb0302a, uv: U.almac, win: 1 }], [1272, 1, { c: 0xb0694c }], [1291, 1, { c: 0x8c8f8f, uv: U.cobra, win: 1 }], [1300, -1, { c: 0xd9cfb4, porch: 1 }], [1345, -1, { c: 0x1f7f7d, t: 0x2b3334, uv: U.vet, win: 1 }], [1400, -1, { c: 0xcfae5c }], [1412, 1, { c: 0xc9a764 }], [1428, -1, { c: 0xc7bca2 }], [1472, 1, { c: 0x85888a, uv: U.almac, win: 1, awn: 1 }], [1484, -1, { c: 0x9a5a44 }], [1520, 1, { c: 0xb9ab8c }], [1560, -1, { c: 0x9fb2a0, uv: U.pelu, win: 1 }], [1610, 1, { c: 0xcabda0, porch: 1 }], [1660, -1, { c: 0xb7c1c6, uv: U.pan, win: 1, awn: 0x8e231f }], [1716, 1, { c: 0xc48d6a }],
      [1776, 1, { c: 0xe6dcae, t: 0x7fb2d8, uv: U.comite, wood: 1 }], [1792, 1, { c: 0x8a5f48, uv: U.bici, win: 'shut' }], [1772, -1, { c: 0xb5b0a4, uv: U.goma, win: 'shut' }], [1840, -1, { c: 0xd8c9a0 }], [1885, 1, { c: 0xa8b7a4, uv: U.almac, win: 1 }], [1940, -1, { c: 0xc97f5c, porch: 1 }], [2000, 1, { c: 0xd9d5c8, uv: U.pelu, win: 1, awn: 0x15356f }], [2070, -1, { c: 0x8fa9b8 }], [2125, 1, { c: 0xcbb48a }], [2180, -1, { c: 0xe0d9c4, uv: U.pan, win: 1, awn: 0xc3201e }], [2250, 1, { c: 0xa65e48 }], [2300, -1, { c: 0xb9c4b0, uv: U.bici, win: 'shut' }], [2372, 1, { c: 0xd4c39a, porch: 1 }], [2440, -1, { c: 0xc9a07c }], [2500, 1, { c: 0x9db0b6, uv: U.almac, win: 1 }], [2572, 1, { c: 0xd8cda8, porch: 1 }], [2550, -1, { c: 0xe2dccb }],
      [2664, 1, { c: 0xa8201d, t: 0x6e1512, uv: U.roti, win: 1, awn: 0xa8201d }], [2712, 1, { c: 0xd2cdbf, bal: 1 }], [2700, -1, { c: 0xb3c2cc, uv: U.pelu, win: 1 }], [2768, 1, { c: 0xc9442e, uv: U.kiosco, win: 1, awn: 0xc3201e }], [2788, 1, { c: 0x2c7a64, t: 0x1f5fae, uv: U.ferre, win: 'shut' }], [2806, -1, { c: 0x2c5f9c }], [2846, -1, { c: 0xe6d9a8 }], [2858, -1, { c: 0xdcb548 }], [2872, -1, { c: 0xd99a9c }], [2874, 1, { c: 0xd9d6cc, t: 0x8b877c }], [2930, 1, { c: 0xb8a684 }], [2960, -1, { c: 0xa7b89c, porch: 1 }], [3010, 1, { c: 0xc48a5e }],
      [3074, -1, { c: 0xe07a1c, uv: U.panal, win: 1 }], [3076, 1, { c: 0x2b67b0, uv: U.fruta, win: 1, awn: 0x1f5fae }], [3092, 1, { c: 0xd6d2c6, win: 'shut', uv: U.pelu, bal: 1 }], [3130, -1, { c: 0xcfc6ae }], [3240, 1, { c: 0xb0694c }], [3284, -1, { c: 0x5f8a56, porch: 1 }], [3330, 1, { c: 0xd8cfb8 }], [3365, -1, { c: 0xd987a4, t: 0xb7386a, uv: U.centro, win: 1 }], [3372, 1, { c: 0xe8e5dc, t: 0xc08a32 }], [3400, 1, { c: 0x7fa6b8 }], [3420, 1, { c: 0xd9a04c, porch: 1 }], [3440, 1, { c: 0xb8635a }],
      [3560, 1, { c: 0x9b9484, t: 0x6f695c, uv: U.salon, win: 'shut' }], [3590, 1, { c: 0xc9b48c }], [3630, 1, { c: 0xa9b8b4, porch: 1 }], [3680, 1, { c: 0xd8cdb0 }], [3720, 1, { c: 0xc58a68 }], [3760, 1, { c: 0xd6c79e, porch: 1 }], [3800, 1, { c: 0xb4c0c4 }], [3860, 1, { c: 0xe0d8c4, uv: U.bar, win: 1, awn: 0x1d4c6c }], [3930, 1, { c: 0xc7b69a, porch: 1 }], [3984, 1, { c: 0x62b04a, t: 0x3f7a30 }], [4010, 1, { c: 0xd9d2bf }]];
    for (const [s, k, o] of L) frente(s, k, o);
    const price = (s, lat, y = 1.35, yaw) => { this.put([box(0.9, 1.25, 0.05, { ...WOOD, pos: [0, 0.7, 0] }), rod([-0.4, 0, -0.35], [-0.36, 1.2, 0], 0.025, WOOD, 5), rod([0.4, 0, -0.35], [0.36, 1.2, 0], 0.025, WOOD, 5)], s, lat, CURB_H, yaw, 0); this.sign(0.82, 1.1, U.price, s, lat, CURB_H + 0.72, yaw, [0, 0, 0.04]); };
    price(2659, 14.6, 1, 0.2); price(2762, 14.7, 1, -0.2); price(3070, -14.7, 1, 0.3); price(1287, -14.8, 1, 0.1); price(3083, 14.7, 1, 0.1);
    // puesto con gazebo azul, carrito negro y parada de ómnibus
    const gaz = (s, lat, c) => this.put([...[[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]].map(([x, z]) => rod([x, 0, z], [x, 2.3, z], 0.03, WHITE, 6)), part(new THREE.ConeGeometry(2.05, 0.9, 4).rotateY(Math.PI / 4), { color: c, rough: 0.9, pos: [0, 2.75, 0] }), box(2.7, 0.25, 2.7, { color: c, rough: 0.9, pos: [0, 2.25, 0] }), box(0.8, 0.9, 2, { color: 0xd8d5cb, rough: 0.7, pos: [0.4, 0.45, 0] })], s, lat, CURB_H); gaz(1283, -16.4, 0x1f55b0); gaz(4046, -17.4, 0xc9482c); gaz(4570, 18, 0x1f7a4c);
    this.put([box(2, 2.1, 4, { color: 0x1b1d20, rough: 0.5, pos: [0, 1.5, 0] }), box(0.08, 0.9, 2.2, { color: 0xf0d9a0, glow: 0.5, pos: [1.02, 1.7, 0] }), box(1, 0.06, 2.6, { color: 0xc3201e, rough: 0.8, rot: [0, 0, -0.2], pos: [1.45, 2.4, 0] }), ...[-1, 1].map((k) => cyl(0.32, 0.32, 0.2, 14, { ...DARK, rot: [0, 0, I], pos: [k * 0.95, 0.32, 0.6] }))], 1490, -16.2, CURB_H);
    for (const [s, k] of [[1246, -1], [2040, 1], [2470, -1], [3040, 1], [3700, 1], [4216, 1]]) this.put([rod([0, 0, 0], [0, 2.7, 0], 0.035, STEEL, 6), box(0.5, 0.62, 0.04, { color: 0x1f5fb0, rough: 0.5, pos: [0, 2.4, 0] }), box(0.4, 0.18, 0.05, { ...WHITE, pos: [0, 2.48, 0] })], s, k * 14.5, CURB_H, 0, 0);
    // gomería: pila de cubiertas; escuela de ladrillo; ex banco; edificio de cinco pisos
    for (let i = 0; i < 9; i++) this.put([part(new THREE.TorusGeometry(0.26, 0.11, 7, 14).rotateX(I), { color: 0x191a1b, rough: 0.9, pos: [0, 0.12, 0] })], 1777 + (i % 3) * 0.75, -14.9, CURB_H + Math.floor(i / 3) * 0.22, 0, 0);
    const esc = [box(12, 4.6, 24, { ...BRICK, pos: [6, 2.3, 0] }), box(12.4, 0.35, 24.4, { ...WHITE, pos: [6, 4.7, 0] })]; for (let i = 0; i < 5; i++) esc.push(box(0.1, 1.7, 2.6, { ...GLASS, pos: [-0.03, 2.3, -9 + i * 3.6] })); for (const f of [this._front(R, 1378, 1)]) { const lat = f && f.lat < 24 ? f.lat - 0.2 : 19; if (f) this.city.frentes.despejar(f.n); if (!f || f.lat > 18) this.put(esc, 1378, lat); this.sign(7, 1.9, U.mural1, 1378, lat, 1.9, D, [6.5, 0, 0.16]); }
    const fb = this._front(R, 2668, -1); if (fb) { this.city.frentes.despejar(fb.n); const h = Math.min(7.4, Math.max(5.6, fb.h)), w = fb.d, o = [box(0.3, h, w, { ...wall(0xdfe3e2), pos: [0, h / 2, 0] }), box(0.9, 0.4, w + 0.5, { ...wall(0x7fa8c4), pos: [0.2, h - 0.2, 0] }), box(0.7, 0.3, w + 0.3, { ...wall(0xc9d2d4), pos: [0.15, h - 1.4, 0] }), box(0.4, 2.7, 1.7, { ...WOOD, pos: [0.05, 1.35, 0] }), cyl(0.85, 0.85, 0.4, 20, { ...WOOD, rot: [0, 0, I], pos: [0.05, 2.7, 0] })]; for (const z of [-0.46, -0.2, 0.2, 0.46]) o.push(box(0.55, h - 1.5, 0.5, { ...wall(0x7fa8c4), pos: [0.12, (h - 1.5) / 2, z * w] })); for (const z of [-0.33, 0.33]) o.push(box(0.36, 2.3, 1, { ...GLASS, pos: [0.02, 2, z * w] })); this.put(o, fb.s, -(fb.lat - 0.12)); this.sign(w * 0.7, w * 0.124, U.banco, fb.s, -(fb.lat - 0.12), h - 0.95, I, [0, 0, 0.7]); }
    const mod = [box(11, 15.5, 14, { ...wall(0xc9c7c0), pos: [0, 7.75, 0] }), box(11.3, 0.4, 14.3, { ...GREY, pos: [0, 15.5, 0] })]; for (let f = 1; f < 5; f++) mod.push(box(1.5, 0.18, 12.6, { ...CON, pos: [-6.1, f * 3, 0] }), box(0.06, 0.95, 12.6, { color: 0x86a4ad, rough: 0.1, metal: 0.4, surf: SURF.metal, pos: [-6.8, f * 3 + 0.55, 0] }), box(0.1, 2.2, 11.6, { ...GLASS, pos: [-5.54, f * 3 + 1.25, 0] })); const m = this._front(R, 2690, 1); if (m) this.put(mod, 2690, 22.4);
    for (const [s, k] of [[2848, 1], [2852, 1], [3150, -1], [2215, 1]]) this.put([box(1.3, 1.05, 1.9, { color: 0x4d5a52, rough: 0.7, pos: [0, 0.72, 0] }), box(1.36, 0.12, 1.96, { color: 0x2f3a34, rough: 0.6, rot: [0, 0, 0.06], pos: [0, 1.32, 0] }), ...[-0.5, 0.5].flatMap((x) => [-0.7, 0.7].map((z) => cyl(0.1, 0.1, 0.08, 8, { ...DARK, rot: [0, 0, I], pos: [x, 0.1, z] })))], s, k * 14.1, CURB_H, 0, 0);
    // sillas de plástico rojo en la parrilla
    for (let i = 0; i < 6; i++) this.put([box(0.44, 0.05, 0.44, { color: 0xc3201e, rough: 0.5, pos: [0, 0.44, 0] }), box(0.05, 0.5, 0.44, { color: 0xc3201e, rough: 0.5, pos: [0.2, 0.7, 0] }), ...[-0.18, 0.18].flatMap((x) => [-0.18, 0.18].map((z) => box(0.04, 0.44, 0.04, { color: 0xc3201e, pos: [x, 0.22, z] })))], 2765 + i * 1.1, 14.3 + (i % 2) * 0.5, CURB_H, i * 1.3, 0);
    // postes de madera con cables a la derecha
    const P = this.city.path, v = new THREE.Vector3(), cab = { color: 0x16181a, rough: 0.7 }, S = []; for (let s = 1195; s < 3480; s += 36) S.push(s); S.forEach((s, i) => { this.put([cyl(0.12, 0.17, 9, 7, { ...WOOD, color: 0x7a6a56, pos: [0, 4.5, 0] }), box(1.9, 0.1, 0.1, { ...WOOD, pos: [0, 8.4, 0] })], s, 14.75, CURB_H); if (!i) return; for (const x of [-0.8, 0, 0.8]) { let a = null; for (let j = 0; j <= 4; j++) { const t = j / 4; P.toWorld(S[i - 1] + 36 * t, 14.75 + x, CURB_H + 8.45 - 3.4 * t * (1 - t), v); const b = v.toArray(); if (a) this.solid.push([s, rod(a, b, 0.018, cab, 3)]); a = b; } } });
    // plaza de la escuela, sobre la bajada a Suiza
    for (let s = 3386; s < 3452; s += 11) { this.put([box(0.24, 1.5, 11, { ...WHITE, pos: [0, 0.75, 0] })], s + 5.5, -25, 0); this.sign(10.4, 1.35, (s / 11) % 2 < 1 ? U.mural2 : U.mural1, s + 5.5, -25, 0.8, I, [0, 0, 0.13]); this.put([box(0.5, 0.45, 2.2, { ...CON, pos: [0, 0.22, 0] })], s + 4, -18, 0.12, 0, 0); }
  }

  // ------------------------------------------------------------------ las dos sedes
  _sedes() {
    const U = this.atlas;
    const flag = (s, lat, uv, h = 4.2) => { this.put([rod([0, 0, 0], [0, h, 0], 0.05, STEEL, 6)], s, lat, 8.2, 0, 1); this.sign(2.4, 1.5, uv, s, lat, 8.2 + h - 0.9, 0.35, [1.25, 0, 0]); this.sign(2.4, 1.5, uv, s, lat, 8.2 + h - 0.9, 0.35 + Math.PI, [-1.25, 0, 0]); };
    { // C. A. Cerro: a la derecha, blanco y celeste a bastones, balcón corrido
      const s = SEDE.cerro, lat = 21.6, cel = wall(0x5aa9d8), w = 12, d = 17, x = -w / 2, p = [box(w, 8.2, d, { ...WHITE, pos: [0, 4.1, 0] }), box(w + 0.5, 0.45, d + 0.5, { ...cel, pos: [0, 8.2, 0] }), box(0.5, 1.5, 11.5, { ...WHITE, pos: [x + 0.1, 9, 0] }), box(0.7, 0.25, 12, { ...cel, pos: [x + 0.1, 9.8, 0] }), box(w + 0.2, 0.9, d + 0.2, { ...wall(0x2c6fa8), pos: [0, 0.45, 0] })];
      for (let i = 0; i < 9; i++) p.push(box(0.26, 7.1, 0.95, { ...cel, pos: [x - 0.08, 4.5, -8 + i * 2] })); p.push(box(1.5, 0.22, 9, { ...CON, pos: [x - 0.75, 4.15, 0] }), box(0.08, 0.08, 9, { ...DARK, pos: [x - 1.42, 5.2, 0] })); for (let i = 0; i < 24; i++) p.push(box(0.05, 1, 0.05, { ...DARK, pos: [x - 1.42, 4.7, -4.4 + i * 0.383] }));
      p.push(box(0.4, 3, 3.4, { ...GLASS, pos: [x - 0.06, 1.55, 0] }), box(0.5, 0.3, 4, { ...cel, pos: [x - 0.1, 3.2, 0] }), box(0.12, 3, 0.12, { ...WHITE, pos: [x - 0.28, 1.55, 0] })); for (const z of [-5.6, 5.6]) p.push(box(0.42, 1.8, 2.2, { ...GLASS, pos: [x - 0.06, 2, z] }), box(0.5, 0.14, 2.6, { ...WHITE, pos: [x - 0.12, 1.05, z] })); for (const z of [-3, 0, 3]) p.push(box(0.42, 2.2, 1.6, { ...GLASS, pos: [x - 0.06, 5.5, z] }));
      this.put(p, s, lat, 0.1); this.sign(10.6, 1.3, U.cerro, s, lat, 9.05, D, [0, 0, w / 2 + 0.18]); this.sign(3.9, 0.84, U.cerro2, s, lat, 3.72, D, [0, 0, w / 2 + 0.42]); flag(s - 7.4, 16.4, U.cerroF); flag(s + 7.4, 16.4, U.cerroF);
      this.sign(9, 1.5, U.mural3, s + 1, lat, 2.2, 0, [0, 0, d / 2 + 1.12]); for (const z of [-2.4, 2.4]) this.put([box(0.3, 0.12, 0.4, { color: 0xfff2d0, glow: 3, pos: [0, 3.3, 0] })], s + z, 15.2, 0.1);
    }
    { // Rampla Juniors: a la izquierda en Barcelona, frente verde con molduras y puerta en arco
      const s = SEDE.rampla, lat = -21.8, g = wall(0x2f7d52), lt = wall(0xd9dcc8), red = wall(0xb8262b), w = 12.4, d = 22, x = w / 2, p = [box(w, 8.4, d, { ...g, pos: [0, 4.2, 0] }), box(w + 0.9, 0.35, d + 0.9, { ...lt, pos: [0, 8.1, 0] }), box(w + 0.5, 0.25, d + 0.5, { ...lt, pos: [0, 7.5, 0] }), box(w + 0.3, 0.9, d + 0.3, { ...wall(0x1d4a32), pos: [0, 0.45, 0] }), box(0.6, 1.2, d, { ...g, pos: [x - 0.1, 8.8, 0] }), box(0.8, 0.22, d + 0.2, { ...lt, pos: [x - 0.1, 9.45, 0] })];
      p.push(cyl(2.5, 2.5, 0.6, 28, { ...g, rot: [0, 0, I], pos: [x - 0.1, 9.4, 0] }), cyl(1.55, 1.55, 0.7, 28, { ...lt, rot: [0, 0, I], pos: [x - 0.05, 9.9, 0] }), cyl(1.3, 1.3, 0.76, 28, { ...red, rot: [0, 0, I], pos: [x - 0.05, 9.9, 0] })); // óvalo liso donde iría el escudo
      for (const z of [-10.6, -6.2, -2.6, 2.6, 6.2, 10.6]) p.push(box(0.42, 6.5, 0.62, { ...lt, pos: [x + 0.08, 4.2, z] }), box(0.6, 0.4, 0.95, { ...lt, pos: [x + 0.12, 7.2, z] }), box(0.6, 0.5, 0.9, { ...lt, pos: [x + 0.12, 1.1, z] }));
      p.push(box(0.36, 2.7, 2.6, { ...GLASS, pos: [x + 0.02, 1.5, 0] }), cyl(1.3, 1.3, 0.36, 24, { ...GLASS, rot: [0, 0, I], pos: [x + 0.02, 2.85, 0] }), part(new THREE.TorusGeometry(1.45, 0.17, 8, 20, Math.PI).rotateY(I), { ...lt, pos: [x + 0.14, 2.85, 0] }), box(0.1, 2.7, 0.1, { ...lt, pos: [x + 0.24, 1.5, 0] }));
      for (let i = 0; i < 12; i++) p.push(box(1.6, 0.05, 0.16, { color: i % 2 ? 0x9aa2a2 : 0x7f8787, rough: 0.5, metal: 0.5, rot: [0, 0, -0.2], pos: [x + 0.95, 4.6, -1.9 + i * 0.345] })); // chapa acanalada sobre la entrada
      for (const z of [-8.4, -4.4, 4.4, 8.4]) { p.push(box(0.34, 2.3, 1.6, { ...GLASS, pos: [x + 0.02, 2.3, z] }), cyl(0.8, 0.8, 0.34, 20, { ...GLASS, rot: [0, 0, I], pos: [x + 0.02, 3.45, z] }), part(new THREE.TorusGeometry(0.92, 0.11, 6, 16, Math.PI).rotateY(I), { ...lt, pos: [x + 0.12, 3.45, z] }), box(0.5, 0.16, 2.1, { ...lt, pos: [x + 0.12, 1.12, z] }), box(0.34, 1.5, 1.5, { ...GLASS, pos: [x + 0.02, 5.9, z] }), box(0.46, 0.14, 1.9, { ...lt, pos: [x + 0.1, 5.05, z] })); for (const q of [-0.4, 0, 0.4]) p.push(box(0.42, 2.3, 0.04, { ...DARK, pos: [x + 0.04, 2.3, z + q] })); }
      this.put(p, s, lat, 0.1); this.sign(9.8, 1.2, U.rampla, s, lat, 6.2, I, [0, 0, x + 0.42]); this.sign(2.9, 0.62, U.rampla2, s, lat, 5.2, I, [0, 0, x + 0.42]); this.sign(9, 1.5, U.mural4, s, lat, 2.3, 0, [0, 0, d / 2 + 0.2]); flag(s - 9.6, -16.2, U.ramplaF); flag(s + 9.6, -16.2, U.ramplaF);
    }
  }

  // ------------------------------------------------------------------ Estadio Olímpico, abajo contra el agua
  _estadio(P, v) {
    const U = this.atlas, { s, lat } = CANCHA, red = wall(0xb8262b), g = wall(0x1f7a4a), put = (p, ds, dl, yaw = 0) => this.put(p, s + ds, lat + dl, 0.1, yaw, 0);
    { const q = panel(100, 64, U.pitch).rotateX(-I).rotateY(I - P.heading(s)); P.toWorld(s, lat, 0.22, v); this.flat.push(q.translate(v.x, v.y, v.z)); }
    const grada = (L, rows, c) => { const p = []; for (let i = 0; i < rows; i++) p.push(box(0.95, 0.5 * (i + 1), L, { ...(i % 3 === 2 ? c : CON), pos: [i * 0.9, 0.25 * (i + 1), 0] })); for (let z = -L / 2 + 6; z < L / 2; z += 12) p.push(box(rows * 0.9, 0.25, 1, { ...GREY, rot: [0, 0, 0.507], pos: [rows * 0.42, rows * 0.25 + 0.35, z] })); return p; };
    put(grada(92, 5, red), 0, 36.5); put(grada(56, 12, g), 56, 0, I); put(grada(56, 12, red), -56, 0, D); put(grada(70, 5, g), 0, -36.5, Math.PI);
    const tribuna = [box(7, 0.25, 34, { color: 0x1f7a4a, rough: 0.6, metal: 0.3, rot: [0, 0, 0.08], pos: [5.5, 8.4, 0] }), box(1.5, 2.2, 8, { ...WHITE, pos: [6.4, 3.6, 0] }), box(0.1, 1, 7.4, { ...GLASS, pos: [5.6, 3.9, 0] })]; for (let z = -16; z <= 16; z += 8) tribuna.push(rod([8.6, 0, z], [8.6, 8.8, z], 0.14, STEEL, 8)); put(tribuna, 0, 36.5);
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const p = [rod([-0.7, 0, -0.7], [-0.25, 24, -0.25], 0.12, STEEL, 5), rod([0.7, 0, -0.7], [0.25, 24, -0.25], 0.12, STEEL, 5), rod([-0.7, 0, 0.7], [-0.25, 24, 0.25], 0.12, STEEL, 5), rod([0.7, 0, 0.7], [0.25, 24, 0.25], 0.12, STEEL, 5), box(0.5, 3, 5.4, { ...DARK, pos: [0, 25, 0] })]; for (let y = 2; y < 24; y += 3) { const k = 0.7 - (y / 24) * 0.45; p.push(box(k * 2, 0.07, k * 2, { ...STEEL, pos: [0, y, 0] })); } for (let i = 0; i < 12; i++) p.push(box(0.2, 0.7, 0.9, { color: 0xfff6e0, glow: 2.6, pos: [-b * 0.3, 24.1 + Math.floor(i / 4), -2 + (i % 4) * 1.33] })); put(p, a * 50, b * 41, 0); }
    for (const a of [-1, 1]) put([rod([-3.66, 0, 0], [-3.66, 2.44, 0], 0.07, WHITE, 6), rod([3.66, 0, 0], [3.66, 2.44, 0], 0.07, WHITE, 6), rod([-3.66, 2.44, 0], [3.66, 2.44, 0], 0.07, WHITE, 6)], a * 47.8, 0);
    for (let i = -7; i <= 7; i++) put([box(0.25, 1.5, 9.6, { ...(i % 2 ? g : red), pos: [0, 0.75, 0] })], i * 9.6 * 0.95, 52, 0); this.sign(26, 3.4, U.estadio, s, lat + 46.4, 10.4, D + Math.PI, [0, 0, 0.3]); this.put([box(0.3, 3.8, 27, { ...DARK, pos: [0, 10.4, 0] }), ...[-12, 0, 12].map((z) => box(0.3, 9, 0.3, { ...STEEL, pos: [0, 4.5, z] }))], s, lat + 46.4, 0, 0, 0);
    // arco de entrada sobre Grecia y cartel de llegada
    const arco = [box(0.9, 6.4, 0.9, { ...g, pos: [0, 3.2, -13] }), box(0.9, 6.4, 0.9, { ...g, pos: [0, 3.2, 13] }), box(0.7, 1.9, 27, { ...DARK, pos: [0, 6.6, 0] }), box(1.1, 0.5, 1.1, { ...red, pos: [0, 0.25, -13] }), box(1.1, 0.5, 1.1, { ...red, pos: [0, 0.25, 13] })]; this.put(arco, 3326, -17, 0.1); this.sign(24, 1.8, U.estadio, 3326, -17, 6.7, I, [0, 0, 0.38]);
    for (const q of [-1, 1]) for (let i = 0; i < 10; i++) this.put([box(0.22, 1.5, 5.6, { ...(i % 2 ? red : g), pos: [0, 0.75, 0] })], 3321 + q * 29, -20 - i * 5.6, 0, I, 0);
    this.put([rod([0, 0, 0], [0, 4, 0], 0.07, STEEL, 6), box(3.6, 1, 0.06, { ...STEEL, pos: [-0.2, 3.6, 0] })], 3268, -14.7, CURB_H); this.sign(3.5, 0.9, U.estFlecha, 3268, -14.7, CURB_H + 3.6, 0, [-0.2, 0, 0.05]);
  }

  // ------------------------------------------------------------------ rambla de Suiza
  _costanera() {
    const U = this.atlas, L = -20.5, farol = (s, l) => this.put([cyl(0.06, 0.09, 6.4, 8, { ...DARK, pos: [0, 3.2, 0] }), box(1.3, 0.1, 0.26, { ...DARK, pos: [0.5, 6.4, 0] }), box(0.7, 0.04, 0.2, { color: 0xfff1d2, glow: 3, pos: [0.7, 6.34, 0] })], s, l, 0.1);
    for (let s = 3496; s < 3640; s += 4) { this.put([box(0.34, 0.7, 4, { ...BRICK, pos: [0, 0.35, 0] }), box(0.42, 0.08, 4, { ...CON, pos: [0, 0.74, 0] })], s + 2, L, 0.08, 0, 0); if (s % 12 === 4) this.put([box(0.6, 1.2, 0.6, { ...BRICK, pos: [0, 0.6, 0] }), box(0.7, 0.12, 0.7, { ...CON, pos: [0, 1.24, 0] })], s, L, 0.08, 0, 0); }
    for (let s = 3640; s < 3862; s += 5) this.put([box(0.55, 1.25, 0.55, { ...WHITE, pos: [0, 0.62, 0] }), box(0.1, 0.62, 0.14, { ...GREY, pos: [0.27, 0.78, 0] }), box(0.1, 0.14, 0.4, { ...GREY, pos: [0.27, 0.86, 0] }), box(0.3, 0.45, 5, { ...WHITE, pos: [0, 0.22, 2.5] }), rod([0, 0.7, 0], [0, 0.7, 5], 0.045, WHITE, 6), rod([0, 1.02, 0], [0, 1.02, 5], 0.045, WHITE, 6)], s, L, 0.08, 0, 0);
    for (let s = 3510; s < 3956; s += 32) farol(s, -16.4);
    for (let i = 0; i < 90; i++) { const s = 3492 + hash(i, 661) * 470, l = -(ORILLA(s, hash(i, 662)) - 1), r = 0.6 + hash(i, 663) * 1.5; this.put([part(new THREE.IcosahedronGeometry(r, 0), { color: [0x5d574c, 0x6f675a, 0x4b463e][i % 3], rough: 0.95, surf: SURF.concrete, scale: [1.2, 0.55, 1], rot: [hash(i, 664), hash(i, 665) * 6, 0], pos: [0, 0.1, 0] })], s, l, 0, 0, 0); } // pedregal
    // juegos y canchita azul
    { const P = this.city.path, v = new THREE.Vector3(), q = panel(15, 26, U.court).rotateX(-I).rotateY(-P.heading(3786)); P.toWorld(3786, -29.5, 0.2, v); this.flat.push(q.translate(v.x, v.y, v.z)); }
    for (const k of [-1, 1]) this.put([rod([0, 0, 0], [0, 3, 0], 0.07, STEEL, 6), box(1.8, 1.1, 0.06, { ...WHITE, pos: [0, 3.2, 0] }), part(new THREE.TorusGeometry(0.23, 0.02, 5, 14).rotateX(I), { color: 0xd4552e, pos: [0, 2.85, -k * 0.3] })], 3786 + k * 12, -29.5, 0.1);
    this.put([rod([-1.6, 0, -0.8], [-1.6, 2.5, 0], 0.05, { color: 0xc3201e }, 6), rod([-1.6, 0, 0.8], [-1.6, 2.5, 0], 0.05, { color: 0xc3201e }, 6), rod([1.6, 0, -0.8], [1.6, 2.5, 0], 0.05, { color: 0xc3201e }, 6), rod([1.6, 0, 0.8], [1.6, 2.5, 0], 0.05, { color: 0xc3201e }, 6), rod([-1.6, 2.5, 0], [1.6, 2.5, 0], 0.05, { color: 0xe0b01c }, 6), ...[-0.8, 0.8].flatMap((x) => [rod([x - 0.2, 2.5, 0], [x - 0.2, 0.6, 0], 0.012, STEEL, 4), rod([x + 0.2, 2.5, 0], [x + 0.2, 0.6, 0], 0.012, STEEL, 4), box(0.45, 0.05, 0.25, { color: 0x1f5fb0, pos: [x, 0.58, 0] })])], 3756, -26, 0.1); this.put([box(0.6, 0.06, 3.2, { color: 0xe0b01c, rough: 0.4, rot: [-0.6, 0, 0], pos: [0, 1, 0] }), box(0.7, 1.9, 0.7, { color: 0x1f7a4c, pos: [0, 0.95, -1.6] })], 3750, -30, 0.1);
    // plaza con pérgola antes de la playa
    { const p = []; for (let i = 0; i < 6; i++) for (const x of [-2, 2]) p.push(box(0.4, 2.9, 0.4, { ...BRICK, pos: [x, 1.45, -12.5 + i * 5] })); for (const x of [-2, 2]) p.push(box(0.2, 0.26, 28, { ...WOOD, pos: [x, 3, 0] })); for (let i = 0; i < 24; i++) p.push(box(5.4, 0.16, 0.12, { ...WOOD, pos: [0, 3.2, -13.4 + i * 1.165] })); for (let i = 0; i < 4; i++) p.push(box(0.6, 0.46, 2.6, { ...CON, pos: [0, 0.23, -9 + i * 6] })); this.put(p, 3906, -32, 0.12); }
    for (const [s, l] of [[3530, -18], [3562, -18], [3672, -18], [3726, -18], [3832, -18]]) this.put([box(0.5, 0.08, 2, { ...WOOD, pos: [0, 0.46, 0] }), box(0.06, 0.4, 2, { ...WOOD, rot: [0, 0, 0.15], pos: [0.26, 0.76, 0] }), ...[-0.8, 0.8].map((z) => box(0.44, 0.44, 0.1, { ...DARK, pos: [0, 0.22, z] }))], s, l, 0.1, 0, 0);
    // refugio de colores y muro de piedra al otro lado
    this.put([...[0, 1, 2, 3, 4].map((i) => box(0.1, 2.3, 0.8, { color: [0xd4552e, 0xe0b01c, 0x1f7a4c, 0x1f5fb0, 0xb7386a][i], rough: 0.7, pos: [0.6, 1.2, -1.6 + i * 0.8] })), box(1.7, 0.12, 4.3, { ...CON, pos: [0, 2.45, 0] }), box(0.4, 0.08, 3, { ...WOOD, pos: [0.3, 0.5, 0] })], 3700, 14.6, CURB_H);
    for (let s = 3484; s < 3528; s += 4) this.put([box(0.4, 1.1, 4, { ...wall([0x8b8478, 0x7c766b][(s / 4) % 2]), pos: [0, 0.55, 0] }), box(0.5, 0.1, 4, { ...CON, pos: [0, 1.12, 0] })], s + 2, 15.4, 0.05, 0, 0);
    this.put([rod([-1.9, 0, 0], [-1.9, 3.2, 0], 0.06, STEEL, 6), rod([1.9, 0, 0], [1.9, 3.2, 0], 0.06, STEEL, 6), box(4.4, 0.9, 0.06, { ...STEEL, pos: [0, 2.9, 0] })], 3956, -17.4, 0.1); this.sign(4.3, 0.83, U.rambla, 3956, -17.4, 3, 0, [0, 0, 0.05]);
  }

  _playa() {
    const U = this.atlas, muro = (a, z, l) => { for (let s = a; s < z; s += 4) { this.put([box(0.32, 0.62, 4, { ...BRICK, pos: [0, 0.31, 0] }), box(0.42, 0.08, 4, { ...CON, pos: [0, 0.66, 0] })], s + 2, l, 0.08, 0, 0); if (((s - a) / 4) % 3 === 0) this.put([box(0.56, 1.15, 0.56, { ...BRICK, pos: [0, 0.57, 0] }), box(0.66, 0.12, 0.66, { ...CON, pos: [0, 1.2, 0] })], s, l, 0.08, 0, 0); } }; muro(3964, 4030, -23.4); muro(4042, 4146, -23.4); muro(4146, 4550, -18.4);
    this.put([rod([-1.4, 0, 0], [-1.4, 2.6, 0], 0.06, WOOD, 6), rod([1.4, 0, 0], [1.4, 2.6, 0], 0.06, WOOD, 6), box(3.4, 1.4, 0.06, { ...STEEL, pos: [0, 2.2, 0] })], 3990, -18, 0.1); this.sign(3.3, 1.3, U.playa, 3990, -18, 2.3, 0, [0, 0, 0.05]);
    this.put([cyl(0.2, 0.32, 15, 10, { ...CON, pos: [0, 7.5, 0] }), box(0.3, 1, 3.6, { ...DARK, pos: [0, 15, 0] }), ...[-1.3, -0.4, 0.5, 1.4].map((z) => box(0.2, 0.7, 0.7, { color: 0xfff6e0, glow: 2.4, pos: [-0.2, 15, z] }))], 4022, -26, 0.05);
    for (let s = 3976; s < 4560; s += 34) this.put([cyl(0.06, 0.09, 7.4, 8, { ...DARK, pos: [0, 3.7, 0] }), box(1.5, 0.1, 0.28, { ...DARK, pos: [0.6, 7.4, 0] }), box(0.8, 0.04, 0.22, { color: 0xfff1d2, glow: 3, pos: [0.9, 7.33, 0] })], s, -17, 0.1);
    for (let i = 0; i < 14; i++) { const s = 3988 + hash(i, 671) * 140, l = -(34 + hash(i, 672) * 22), c = [0xc3201e, 0x1f5fb0, 0xe0b01c, 0x2f8a4c][i % 4]; this.put([rod([0, 0, 0], [0.15, 2.1, 0], 0.025, WHITE, 5), part(new THREE.ConeGeometry(1.25, 0.5, 8, 1, true), { color: c, rough: 0.9, pos: [0.15, 2.1, 0] }), box(0.8, 0.03, 1.8, { color: [0xe9e4d6, 0x86a9c4, 0xd98a5c][i % 3], rough: 0.95, surf: SURF.cloth, pos: [0.9, 0.03, 0] })], s, l, 0.1, 0, 0); }
    // portón con techo de tejas y reja roja
    this.put([box(0.6, 2.8, 0.6, { ...WHITE, pos: [0, 1.4, -2.2] }), box(0.6, 2.8, 0.6, { ...WHITE, pos: [0, 1.4, 2.2] }), box(1.8, 0.14, 5.6, { color: 0xa9482f, rough: 0.8, rot: [0, 0, 0.35], pos: [-0.7, 3, 0] }), box(1.8, 0.14, 5.6, { color: 0xa9482f, rough: 0.8, rot: [0, 0, -0.35], pos: [0.7, 3, 0] }), box(0.08, 2.1, 3.8, { color: 0x8e231f, rough: 0.6, metal: 0.3, pos: [0, 1.1, 0] })], 4064, 16.4, 0.05);
    for (let s = 4070; s < 4122; s += 4) this.put([box(0.24, 0.5, 4, { ...WHITE, pos: [0, 0.25, 0] }), ...[0, 1, 2, 3, 4, 5].map((i) => box(0.04, 1.3, 0.04, { color: 0x9c2622, pos: [0, 1.1, -1.7 + i * 0.68] })), box(0.05, 0.05, 4, { color: 0x9c2622, pos: [0, 1.7, 0] })], s + 2, 16.4, 0.05, 0, 0);
  }

  // ------------------------------------------------------------------ Parque Vaz Ferreira
  _parque() {
    const U = this.atlas; for (const [s, l] of [[4176, 19], [4556, 18.5]]) { this.put([box(0.7, 2.6, 0.7, { ...BRICK, pos: [-4.4, 1.3, 0] }), box(0.7, 2.6, 0.7, { ...BRICK, pos: [4.4, 1.3, 0] }), box(9.4, 1.7, 0.24, { ...WOOD, color: 0x5a3b22, pos: [0, 2.3, 0] })], s, l + 2, 0.1); this.sign(8, 1.37, U.parque, s, l + 2, 2.4, 0, [0, 0, 0.14]); }
    for (let i = 0; i < 12; i++) { const s = 4200 + i * 32, l = 19 + hash(i, 681) * 9; this.put([box(2, 0.1, 0.9, { ...WOOD, pos: [0, 0.76, 0] }), box(1.8, 0.7, 0.16, { ...CON, pos: [0, 0.36, 0] }), box(2, 0.08, 0.36, { ...WOOD, pos: [0, 0.45, 0.8] }), box(2, 0.08, 0.36, { ...WOOD, pos: [0, 0.45, -0.8] })], s, l, 0.08, hash(i, 682) * 2, 0); if (i % 3 === 1) this.put([box(1, 1, 0.8, { ...BRICK, pos: [0, 0.5, 0] }), box(0.36, 1.3, 0.4, { ...BRICK, pos: [0, 1.5, -0.15] })], s + 4, l + 3, 0.08, 0.4, 0); }
    for (let i = 0; i < 34; i++) { const h = (8 + hash(i, 693) * 6) / 11.5; arboleda.enCalle(this.city.path, 'pino', 4190 + i * 13 + hash(i, 691) * 8, (i % 5 === 4 ? -1 : 1) * (24 + hash(i, 692) * 46), 0, { giro: i * 2.4, ancho: h * (0.9 + hash(i, 694) * 0.3), alto: h }); }
  }

  // ------------------------------------------------------------------ del otro lado de la bahía: frigorífico en ruinas y barcos rojos
  _bahia(P) {
    const G = [], add = (parts, x, z, yaw, y = 0) => { const g = merge(parts).rotateY(yaw).translate(x, y, z), p = g.attributes.position, h = relieve.at(x, z); for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + h - relieve.at(p.getX(i), p.getZ(i))); G.push(g); }, ruin = wall(0x8d8375), old = wall(0x74695c);
    const f = [box(64, 15, 20, { ...ruin, pos: [0, 7.5, 0] }), box(34, 22, 18, { ...old, pos: [-22, 11, -6] }), box(26, 9, 24, { ...ruin, pos: [44, 4.5, 2] }), cyl(1.5, 2.3, 42, 14, { ...BRICK, pos: [16, 21, -12] }), cyl(1.7, 1.7, 1, 14, { ...GREY, pos: [16, 41.5, -12] })]; for (let i = 0; i < 13; i++) for (let j = 0; j < 3; j++) if (hash(i * 3 + j, 701) > 0.12) f.push(box(3, 2.7, 0.3, { color: 0x24221f, rough: 0.9, pos: [-29 + i * 4.8, 3 + j * 4.6, 10.02] }), box(3, 2.7, 0.3, { color: 0x24221f, rough: 0.9, pos: [-29 + i * 4.8, 3 + j * 4.6, -10.02] }));
    for (let i = 0; i < 9; i++) f.push(box(2 + hash(i, 702) * 5, 1 + hash(i, 703) * 2.4, 19, { ...ruin, pos: [-28 + i * 7, 15.6, 0] })); add(f, -2990, -2360, 1.25);
    const ship = (L) => [box(8, 5, L, { color: 0x9c2622, rough: 0.6, pos: [0, 1.6, 0] }), part(new THREE.CylinderGeometry(4, 4, 5, 3).rotateY(Math.PI), { color: 0x9c2622, rough: 0.6, scale: [1, 1, 1.6], pos: [0, 1.6, -L / 2 - 1.6] }), box(8.1, 1, L, { color: 0x23262a, pos: [0, -0.4, 0] }), box(6.4, 6, 7, { ...WHITE, pos: [0, 7, L / 2 - 6] }), box(5, 2.4, 4, { ...WHITE, pos: [0, 11, L / 2 - 6] }), box(5.1, 0.9, 4.1, { ...GLASS, pos: [0, 11.3, L / 2 - 6] }), cyl(0.9, 1, 4, 10, { color: 0xe0b01c, pos: [0, 12, L / 2 - 2.6] }), rod([0, 4, -L / 4], [0, 16, -L / 4], 0.2, WHITE, 6), rod([0, 6, -L / 4], [0, 14, L / 8], 0.13, WHITE, 5)];
    add(ship(46), -2890, -2010, 0.5, -0.6); add(ship(38), -2925, -2080, 0.7, -0.6); add(ship(30), -2860, -1660, 2.4, -0.6);
    const m = this.city._add(merge(G), this.city.pbr, {}); m.name = 'bahia';
  }

  _trees(P, v) {
    TREES.forEach(([s, lat, w, h, t], i) => { const e = s < 3400 ? 'platano' : s < 3900 ? 'eucalipto' : lat < 0 ? (hash(i, 503) < 0.6 ? 'pino' : 'eucalipto') : especieDe('pasto', hash(i, 503)), p = PORTE[e]; arboleda.enCalle(P, e, s, lat, 0, { giro: hash(i, 501) * 6.28, ancho: w * p, alto: Math.min(h, w * 1.35) * p, tono: t * 0.6 + hash(i, 504) * 0.3 }); });
  }

  /** Autos estacionados en la rambla, camiones de las empresas y ómnibus en la playa. */
  _vehicles() {
    const id = (this.job = (this.job ?? 0) + 1), P = this.city.path, v = new THREE.Vector3(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    this.city.avenida.lods.then(([, , sedan, pick, truck]) => {
      if (id !== this.job || !this.on) return; const G = this.geo ??= {};
      const add = (kind, geo, list) => { const m = this._inst(geo, parkedMaterial(kind), list.length); list.forEach(([s, lat, yaw, col], i) => { P.toWorld(s, lat, 0.12 - (s < 352 ? dipCerro(s, lat) : 0), v); m.setMatrixAt(i, M.compose(v, q.setFromEuler(e.set(0, -P.heading(s) + yaw, 0)), one)); m.setColorAt(i, new THREE.Color(col ?? 0xffffff)); }); };
      const cs = [0xf2f2f0, 0x9aa1a8, 0x9c2f2b, 0x2b3036, 0xd9d5cc, 0x35557d, 0x4d5a40], lot = []; for (let i = 0; i < 9; i++) lot.push([3870 + i * 7.2 + (i > 4 ? 9 : 0), -18.2, 0, cs[i % 7]]); for (let i = 0; i < 6; i++) lot.push([3311 + i * 5.4, -52 - (i % 2) * 9, 1.57, cs[(i * 3) % 7]]); for (let i = 0; i < 6; i++) lot.push([4576 + i * 6.4, 27, 0.5, cs[(i * 2 + 1) % 7]]);
      if (sedan) add('sedan', (G.sedan ??= whitePaint(bakeModel(sedan[1].scene, PARKED).geometry)), lot); if (pick) add('pickup', (G.pick ??= whitePaint(bakeModel(pick[1].scene, PARKED).geometry)), [[610, 53, 1.57, 0xf2f2f0], [4590, 31, 2.2, 0xc22a24], [3318, -74, 0.2, 0x2f6470]]);
      if (truck) add('truck', (G.truck ??= bakeModel(truck[1].scene, PARKED).geometry), [[276, 37, 1.57], [376, 41, 1.57], [424, 42, 1.57], [524, 53, 0], [548, 45.4, 1.57], [636, 50, 1.57], [660, 50, 1.57]]);
    });
  }

  setLook(look) { if (this.signMat) this.signMat.emissiveIntensity = 0.05 + 0.5 * look.lamps; }
  update(cam) { for (const m of this.meshes) { const b = m.geometry.boundingSphere; m.visible = b.center.distanceTo(cam) - b.radius < 620; } }
}
