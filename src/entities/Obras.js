import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT } from '../config.js';
import { relieve } from '../world/Relieve.js';
import { calzada } from '../world/Calzada.js';
import { nearCrossing } from '../world/Crossings.js';
import { canvasTexture, makeCanvas } from '../world/ProceduralTextures.js';
import { box, cyl, merge, part, rbox, rod, vertexPBR } from '../utils/geometry.js';
import { clamp, hash } from '../utils/math.js';
import { SURF } from '../world/shaders/surface.glsl.js';

/*
 * Lo que hay que esquivar en una calle montevideana: pozos (los hondos, con la rama o la cubierta que puso un vecino), lomadas,
 * volquetas y obras con conos. La calle se divide en tramos de TRAMO metros y a cada uno le toca, según su número, una cosa o nada.
 * Los autos cambian de carril con tiempo, los rivales lo esquivan y al jugador lo frena, lo tira o lo hace volar.
 */
const TRAMO = 92, N = 5, ATRAS = 45, ALTO_LOMADA = 0.13, LARGO_LOMADA = 1.9, LARGO_OBRA = 25;
const TURNOS = ['pozo', 'lomada', 'pozo', 'obra', 'pozo', null, 'volqueta', 'pozo', 'lomada', 'obra', 'pozo', 'volqueta', null]; // qué le toca a cada tramo, en ronda
const FIERRO = { color: 0x2a2d30, rough: 0.5, metal: 0.7 }, _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _s = new THREE.Vector3();

// ------------------------------------------------------------------ mallas
/** Pozo de 1 m de radio: queda al ras, el hueco lo cuentan el color y las normales inclinadas hacia adentro. */
function pozo(k) {
  const M = 40, R = [0, 0.36, 0.66, 0.88, 0.96, 1.1], C = [0x100e0b, 0x15120e, 0x1f1a15, 0x2c2621, 0x6b665f, 0x46433f].map((c) => new THREE.Color(c)), pos = [], nor = [], col = [], mat = [], idx = [], n = new THREE.Vector3();
  for (let j = 0; j < R.length; j++) for (let i = 0; i < M; i++) {
    const a = (i / M) * Math.PI * 2, w = 1 + (hash(i, 900 + k) - 0.5) * 0.2 + (hash(i >> 2, 905 + k) - 0.5) * 0.36 + Math.sin(a * 2 + k) * 0.12 + Math.sin(a * 5 + k * 2) * 0.05, r = R[j] * (j ? w : 0), h = j === 5 ? 0.004 : 0.012 + (j === 4 ? 0.012 : 0), t = [0, 0.15, 0.75, 1.5, 0.2, -0.3][j]; n.set(-Math.cos(a) * t, 1, -Math.sin(a) * t).normalize();
    pos.push(Math.cos(a) * r, h, Math.sin(a) * r); nor.push(n.x, n.y, n.z); const f = 0.8 + hash(i * 7 + j, 910 + k) * 0.4; col.push(C[j].r * f, C[j].g * f, C[j].b * f); mat.push(j < 2 ? 0.25 : 0.95, 0, 0);
  }
  for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < M; i++) { const a = j * M + i, b = j * M + ((i + 1) % M); idx.push(a, b, a + M, b, b + M, a + M); }
  const g = new THREE.BufferGeometry(), at = (x) => new THREE.Float32BufferAttribute(x, 3); g.setAttribute('position', at(pos)); g.setAttribute('normal', at(nor)); g.setAttribute('color', at(col)); g.setAttribute('aMat', at(mat)); g.setAttribute('aSurf', at(new Array(pos.length).fill(0).map((_, i) => (i % 3 ? 0 : SURF.concrete)))); g.setIndex(idx); return g;
}
const trapo = (x, y, z) => box(0.02, 0.26, 0.3, { color: 0xd01f18, rough: 0.9, pos: [x, y, z], rot: [0.15, 0.3, 0.2] });
function rama() { // la rama clavada en el pozo: aviso de vecino
  const p = [rod([0, -0.1, 0], [0.1, 1.5, 0.06], 0.026, { color: 0x4a3524, rough: 0.95 })];
  for (let i = 0; i < 9; i++) { const y = 0.45 + i * 0.12, a = i * 2.4, r = 0.32 + hash(i, 920) * 0.22, q = [0.06 + Math.cos(a) * r, y + 0.2, 0.04 + Math.sin(a) * r]; p.push(rod([0.05, y, 0.03], q, 0.009, { color: 0x5a412c, rough: 0.95 }, 5)); for (let j = 0; j < 4; j++) p.push(part(new THREE.IcosahedronGeometry(0.09, 0).scale(1.5, 0.35, 1), { color: [0x4c6b26, 0x3c5a22, 0x6a7d30][(i + j) % 3], rough: 0.85, pos: [q[0] + (hash(i * 5 + j, 921) - 0.5) * 0.26, q[1] + (hash(i * 5 + j, 922) - 0.5) * 0.2, q[2] + (hash(i * 5 + j, 923) - 0.5) * 0.26], rot: [j, i, j * 2] })); }
  p.push(trapo(0.16, 1.44, 0.06)); return merge(p);
}
const cubierta = () => merge([part(new THREE.TorusGeometry(0.29, 0.1, 12, 28), { color: 0x101113, rough: 0.85, pos: [0, 0.3, 0], rot: [0.12, 0.4, 0] }), rod([0, 0, 0.05], [0.06, 1.25, 0.05], 0.018, { color: 0x8a6a42, rough: 0.9 }), trapo(0.1, 1.14, 0.16)]);
function lomada() { // 1 m de ancho: se estira hasta los cordones
  const p = [], F = 24, H = (u) => ALTO_LOMADA * Math.sin(u * Math.PI) ** 0.8, n = 10;
  for (let i = 0; i < F; i++) { const v = [], x0 = i / F - 0.5, x1 = x0 + 1 / F, k = (i % 2 ? 0.16 : -0.16) * LARGO_LOMADA; for (let j = 0; j < n; j++) { const a = j / n, b = (j + 1) / n, z = (u) => (u - 0.5) * LARGO_LOMADA; v.push(x0, H(a), z(a), x0, H(b), z(b), x1, H(b), z(b), x0, H(a), z(a), x1, H(b), z(b), x1, H(a), z(a)); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); p.push(part(g, { color: i % 2 ? 0xe0a814 : 0x2b2a29, rough: 0.88, surf: SURF.concrete })); }
  return merge(p);
}
function volqueta() {
  const A = { color: 0xd99a12, rough: 0.55, metal: 0.1, surf: SURF.paint }, L = 1.75, W = 0.92, B = 1.2, H = 1.25, T = 0.04, p = [];
  const cara = (pts) => { const v = []; for (const [a, b, c] of [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]]) v.push(...pts[a], ...pts[b], ...pts[c]); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); return part(g, A); };
  for (const s of [-1, 1]) { p.push(cara([[s * W, 0.03, -B], [s * W, 0.03, B], [s * W, H, L], [s * W, H, -L]]), cara([[-W, 0.03, s * B], [W, 0.03, s * B], [W, H, s * L], [-W, H, s * L]]), rbox(T * 2, 0.09, L * 2 + 0.1, 0.02, { ...A, pos: [s * W, H, 0] }), rbox(W * 2 + 0.1, 0.09, T * 2, 0.02, { ...A, pos: [0, H, s * L] })); for (const z of [-0.95, -0.3, 0.35, 1]) p.push(box(0.07, 1.02, 0.08, { ...A, color: 0xb87f0c, pos: [s * (W + 0.03), 0.7, z] })); for (const z of [-0.85, 0.85]) p.push(cyl(0.05, 0.05, 0.16, 12, { ...FIERRO, pos: [s * (W + 0.1), 0.95, z], rot: [0, 0, 1.571] })); for (let i = 0; i < 6; i++) p.push(box(0.28, 0.13, 0.012, { color: i % 2 ? 0xf1f1ee : 0xc21a16, rough: 0.35, glow: 0.12, pos: [(i - 2.5) * 0.28, 1.05, s * (L - 0.075)], rot: [s * 0.45, 0, 0] })); }
  p.push(box(W * 2, 0.05, B * 2, { ...FIERRO, pos: [0, 0.03, 0] })); // escombro que asoma
  for (let i = 0; i < 26; i++) { const x = (hash(i, 930) - 0.5) * 1.5, z = (hash(i, 931) - 0.5) * 2.9, r = 0.14 + hash(i, 932) * 0.2, h = 1.02 + (1 - (z / 1.6) ** 2) * 0.34; p.push(i % 3 ? part(new THREE.IcosahedronGeometry(r, 0), { color: [0x9a938a, 0x7d776f, 0xa8553a, 0xb7b0a4][i % 4], rough: 0.95, surf: SURF.concrete, pos: [x, h, z], rot: [i, i * 2, 0] }) : box(0.24, 0.12, 0.3, { color: 0xa24e34, rough: 0.92, surf: SURF.concrete, pos: [x, h + 0.08, z], rot: [i * 0.4, i, 0.3] })); }
  p.push(box(0.09, 0.03, 1.9, { color: 0x9b7748, rough: 0.9, pos: [0.3, 1.5, 0.5], rot: [0.35, 0.5, 0] }), rod([-0.5, 1.1, -0.6], [-0.95, 1.85, -1.3], 0.03, { color: 0xc9cdd0, rough: 0.5 })); return merge(p);
}
/** Contenedor verde de la intendencia: panza con nervios, tapa curva, brazos de hierro y las cintas rojas y blancas. La calle queda hacia -X. */
function contenedor() {
  const V = { color: 0x5b8a34, rough: 0.62, surf: SURF.paint }, V2 = { ...V, color: 0x4b7529 }, L = 1.86, p = [], Z = L / 2, FE = { color: 0x5d6468, rough: 0.55, metal: 0.8 };
  const perfil = (pts, largo, o, r = 0.03) => part(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((q) => new THREE.Vector2(...q))), { depth: largo - r * 2, bevelSize: r, bevelThickness: r, bevelSegments: 3, curveSegments: 4 }).translate(0, 0, -largo / 2 + r), o);
  p.push(perfil([[-0.4, 0.14], [-0.3, 0.1], [0.32, 0.1], [0.42, 0.14], [0.5, 1.12], [-0.52, 1.06]], L, V)); const arco = [[-0.57, 1.05]]; for (let i = 0; i <= 9; i++) { const a = i / 9; arco.push([-0.56 + a * 0.66, 1.12 + Math.sin(a * 1.5708) * 0.42]); } arco.push([0.5, 1.55], [0.52, 1.13]); p.push(perfil(arco, L + 0.06, { ...V, color: 0x6a9a40 }, 0.02));
  p.push(rbox(0.09, 0.1, L + 0.12, 0.035, { color: 0x141618, rough: 0.8, pos: [-0.6, 1.08, 0] }), box(0.07, 0.06, L + 0.1, { ...FE, pos: [0.5, 1.56, 0] }));
  for (let i = 0; i < 6; i++) { const y = 0.28 + i * 0.13, x = -0.44 - (y - 0.14) * 0.125; p.push(rbox(0.03, 0.028, L * 0.62, 0.012, { ...V2, pos: [x - 0.018, y, 0.12] })); } for (let i = 0; i < 4; i++) { const a = 0.2 + i * 0.24, c = [-0.56 + a * 0.66, 1.12 + Math.sin(a * 1.5708) * 0.42]; p.push(rbox(0.05, 0.024, L * 0.86, 0.01, { ...V2, pos: [c[0], c[1] + 0.022, 0], rot: [0, 0, Math.atan2(0.42 * 1.5708 * Math.cos(a * 1.5708), 0.66)] })); }
  for (const s of [-1, 1]) { p.push(box(0.13, 1.36, 0.05, { ...FE, pos: [0.2, 0.86, s * (Z + 0.05)], rot: [0, 0, -0.06] }), cyl(0.045, 0.045, 0.2, 14, { ...FE, rot: [1.571, 0, 0], pos: [0.17, 1.18, s * (Z + 0.1)] }), box(0.62, 0.05, 0.04, { ...FE, pos: [0, 0.2, s * (Z + 0.03)] })); for (const x of [-0.27, 0.3]) p.push(box(0.14, 0.12, 0.12, { ...FE, pos: [x, 0.06, s * (Z - 0.2)] })); }
  const pega = (z, y, w, h, color, girado = 0) => { const x = -0.452 - (y - 0.14) * 0.125 - 0.024, g = box(0.006, h, w, { color, rough: 0.35, glow: color === 0xf2f2ee ? 0.08 : 0.05 }); if (girado) g.rotateX(girado); g.rotateZ(0.124); g.translate(x - (color === 0xf2f2ee ? 0 : 0.004), y, z); p.push(g); };
  for (const s of [-1, 1]) { pega(s * 0.76, 0.6, 0.25, 0.56, 0xf2f2ee); for (let i = 0; i < 3; i++) for (const k of [-1, 1]) pega(s * 0.76 + k * 0.056, 0.42 + i * 0.19, 0.145, 0.085, 0xcf1c18, k * -0.62); } // cintas en V
  pega(0.36, 0.76, 0.27, 0.27, 0xf2f2ee); for (const [z, y, w, h] of [[0.32, 0.76, 0.024, 0.13], [0.36, 0.814, 0.085, 0.022], [0.36, 0.76, 0.075, 0.022], [0.36, 0.706, 0.085, 0.022]]) pega(z, y, w, h, 0x15171a); for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; pega(0.36 + Math.cos(a) * 0.112, 0.76 + Math.sin(a) * 0.112, 0.024, 0.048, 0xcf1c18, -a); } pega(0.36, 0.76, 0.022, 0.21, 0xcf1c18, 0.785); // prohibido estacionar
  for (let i = 0; i < 9; i++) pega(-0.32 + Math.sin(i * 1.9) * 0.13, 0.42 + i * 0.045, 0.02, 0.085, 0x101214, Math.cos(i * 1.7) * 0.9); // garabato
  for (const [y, z, r, c] of [[0.17, -1.18, 0.23, 0x101214], [0.14, -1.42, 0.17, 0xd9d8d0]]) p.push(part(new THREE.IcosahedronGeometry(r, 2).scale(1, 0.8, 1.05), { color: c, rough: 0.5, pos: [0.18, y, z] })); // bolsas que alguien dejó al lado
  return merge(p);
}
const cono = () => merge([rbox(0.38, 0.035, 0.38, 0.015, { color: 0xe2500c, rough: 0.6, pos: [0, 0.018, 0] }), cyl(0.028, 0.14, 0.68, 20, { color: 0xf05a10, rough: 0.5, pos: [0, 0.36, 0] }), cyl(0.066, 0.092, 0.15, 20, { color: 0xf4f4f0, rough: 0.3, glow: 0.12, pos: [0, 0.44, 0] })]);
function valla() {
  const p = []; for (const y of [0.55, 0.98]) for (let i = 0; i < 9; i++) p.push(box(0.27, 0.2, 0.03, { color: i % 2 ? 0xf2f2ee : 0xcf2016, rough: 0.4, glow: 0.1, pos: [(i - 4) * 0.27, y, 0] }));
  for (const s of [-1, 1]) p.push(box(0.06, 1.15, 0.05, { color: 0xdedcd4, rough: 0.6, pos: [s * 1.0, 0.58, 0.04] }), box(0.08, 0.06, 0.7, { color: 0xdedcd4, rough: 0.6, pos: [s * 1.0, 0.04, 0.04] }), cyl(0.07, 0.07, 0.05, 14, { color: 0xff9a10, glow: 5, rot: [1.571, 0, 0], pos: [s * 1.0, 1.22, 0.03] })); return merge(p);
}
function zanja() { // tierra removida, caños y un montón de escombro
  const p = [part(new THREE.PlaneGeometry(2.5, 9, 6, 16).rotateX(-1.5708).translate(0, 0.016, 0), { color: 0x3a2c20, rough: 1, surf: SURF.concrete }), part(new THREE.PlaneGeometry(0.95, 7.4).rotateX(-1.5708).translate(-0.4, 0.02, 0), { color: 0x0f0b08, rough: 1 })];
  for (let i = 0; i < 42; i++) { const a = hash(i, 940) * 6.283, d = Math.sqrt(hash(i, 941)), x = 0.62 + Math.cos(a) * d * 0.62, z = -0.6 + Math.sin(a) * d * 2.6, r = 0.13 + hash(i, 942) * 0.2; p.push(part(new THREE.IcosahedronGeometry(r, 0), { color: [0x6b5138, 0x4c3a29, 0x8a7a68, 0x5c4630][i % 4], rough: 1, surf: SURF.concrete, pos: [x, (1 - d) * 0.62 + 0.04, z], rot: [i, i * 1.7, 0] })); }
  for (let i = 0; i < 4; i++) p.push(cyl(0.11, 0.11, 2.6, 16, { color: 0xe07a24, rough: 0.5, rot: [1.571, 0, 0], pos: [0.35 + (i % 3) * 0.23, 0.12 + (i === 3 ? 0.2 : 0), 3.1] })); return merge(p);
}
function cartel(pinta) { const [c, x] = makeCanvas(256, 256); x.clearRect(0, 0, 256, 256); x.translate(128, 128); x.rotate(Math.PI / 4); x.fillStyle = '#111'; x.fillRect(-86, -86, 172, 172); pinta(x); x.setTransform(1, 0, 0, 1, 0, 0); return canvasTexture(c, { srgb: true, repeat: false }); }
const FONDO = (x, c) => { x.fillStyle = c; x.fillRect(-80, -80, 160, 160); x.strokeStyle = '#111'; x.lineWidth = 6; x.strokeRect(-71, -71, 142, 142); x.rotate(-Math.PI / 4); x.fillStyle = '#111'; };

export class Obras {
  constructor(scene, path) {
    this.path = path; this.foco = new THREE.Vector3(); this.on = false; this.group = new THREE.Group(); scene.add(this.group); const mat = vertexPBR(), piso = vertexPBR({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const inst = (geo, m, n, sombra = true) => { const x = new THREE.InstancedMesh(geo, m, n); x.boundingSphere = new THREE.Sphere(); x.count = 0; x.visible = false; x.castShadow = x.userData.sombra = sombra; if (!sombra) x.layers.set(LAYER_NO_REFLECT); x.receiveShadow = true; this.group.add(x); return x; };
    const sen = (pinta) => { const t = cartel(pinta); return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.14, alphaTest: 0.5, roughness: 0.45, side: THREE.DoubleSide }); }, chapa = new THREE.PlaneGeometry(0.95, 0.95).translate(0, 2.05, 0.03);
    this.m = {
      pozoA: inst(pozo(1), piso, 14, false), pozoB: inst(pozo(2), piso, 14, false), rama: inst(rama(), mat, 6), cubierta: inst(cubierta(), mat, 6), lomada: inst(lomada(), mat, N, false), volqueta: inst(volqueta(), mat, N), contenedor: inst(contenedor(), mat, 10), cono: inst(cono(), mat, 64), valla: inst(valla(), mat, N * 2), zanja: inst(zanja(), mat, N),
      palo: inst(merge([rod([0, 0, 0], [0, 2.4, 0], 0.03, { color: 0x8f959a, rough: 0.5, metal: 0.7 })]), mat, N * 2, false), sLomada: inst(chapa, sen((x) => { FONDO(x, '#f2b90f'); x.beginPath(); x.moveTo(-58, 26); x.lineTo(-32, 26); x.quadraticCurveTo(0, -42, 32, 26); x.lineTo(58, 26); x.lineTo(58, 36); x.lineTo(-58, 36); x.fill(); }), N), sObra: inst(chapa, sen((x) => { FONDO(x, '#ef7414'); x.beginPath(); x.arc(-4, -46, 12, 0, 7); x.fill(); x.lineWidth = 13; x.strokeStyle = '#111'; x.lineCap = 'round'; x.beginPath(); x.moveTo(-8, -28); x.lineTo(-20, 8); x.lineTo(-34, 44); x.moveTo(-20, 8); x.lineTo(2, 42); x.moveTo(-8, -22); x.lineTo(18, -2); x.stroke(); x.lineWidth = 6; x.beginPath(); x.moveTo(-14, -16); x.lineTo(40, 26); x.stroke(); x.beginPath(); x.moveTo(22, 44); x.lineTo(44, 14); x.lineTo(66, 44); x.fill(); }), N),
    };
    this.tramos = Array.from({ length: N }, () => ({ i: -1, cosas: [], conos: [], tachos: [] })); this.cierres = []; this.obs = []; this.lomas = []; this.obreros = []; this.fijos = [];
  }

  setStage(stage, paradas, autos) { this.fijos = (autos ?? []).map(([, s, lat, L]) => ({ k: 'auto', s, lat, dir: 1, W: 1.8, L: L * 2 - 0.4 })); this.paradas = paradas || []; this.latAntes = 0; this.on = !!stage.real; this.sal = stage.id.length * 31 + stage.id.charCodeAt(0); this.meta = stage.length; this.stage = stage; for (const t of this.tramos) { t.i = -1; t.cosas = []; t.conos = []; t.tachos = []; } this._listas(); this._dibuja(); }

  /** ¿Entra algo entre s y s + largo sin pisar una cebra, una rampa ni una baranda? */
  _libre(s, largo, R, ancho = false) {
    for (let d = -6; d <= largo + 6; d += 4) if (nearCrossing(s + d, 9.5)) return false; if (this.paradas.some((q) => s < q.s + 6 && s + largo > q.s - 22)) return false;
    for (const r of R.ramps) if ((ancho || r.lat > 1) && Math.abs(r.lat) < 9 && r.s + r.L / 2 + 4 > s && r.s - r.L / 2 - 12 < s + largo) return false;
    for (const r of R.rails) if ((ancho || r.lat > 1) && Math.abs(r.lat) < 9 && r.s1 + 6 > s && r.s0 - 4 < s + largo) return false; return true;
  }

  _arma(t, i, R) {
    t.i = i; t.cosas = []; t.conos = []; t.tachos = []; const h = (k) => hash(i, this.sal + k), base = i * TRAMO; if (base < 170 || base > this.meta - 150) return;
    const toca = TURNOS[(i + this.sal) % TURNOS.length], dir = h(2) < 0.72 ? 1 : -1, lanes = calzada.lanes(base), busca = (largo, ancho) => { for (let d = 0; d < TRAMO - largo - 4; d += 7) { const s = base + ((h(3) * (TRAMO - largo) + d) % (TRAMO - largo)); if (this._libre(s, largo, R, ancho) && calzada.lanes(s) === lanes && calzada.lanes(s + largo + 60) === lanes && calzada.lanes(s - 60) === lanes) return s; } return null; };
    this._tachos(t, i, R);
    if (toca === 'pozo') { // pozos: uno a tres, y el hondo avisado
      const n = 1 + Math.floor(h(4) * 2.6), s = busca(14); if (s === null) return; for (let k = 0; k < n; k++) { const half = calzada.half(s), eje = calzada.eje(s), hondo = k === 0 && h(5) < 0.55; t.cosas.push({ k: 'pozo', s: s + k * (3 + h(6 + k) * 4), lat: calzada.estaciona(s) ? (dir > 0 ? -1.1 + h(10 + k) * 3.4 : -4.3 + h(10 + k) * 2) : dir * clamp(eje + 0.9 + h(10 + k) * (half - eje - 1.8), 0, half - 0.8), r: hondo ? 0.62 + h(14) * 0.14 : 0.34 + h(15 + k) * 0.22, hondo, aviso: hondo ? (h(20) < 0.6 ? 'rama' : 'cubierta') : null, yaw: h(21 + k) * 6, g: h(24 + k) < 0.5 ? 'pozoA' : 'pozoB' }); }
    } else if (toca === 'lomada') { const s = calzada.eje(base) || base + TRAMO > (this.stage.tierra?.[0] ?? 1e9) ? /* ni en la ciclovía ni en la calle de tierra */ null : busca(3, true); if (s !== null) t.cosas.push({ k: 'lomada', s: s + 1.5, lat: 0, half: calzada.half(s) }); }
    else if (!toca || (lanes < 2 && !(toca === 'volqueta' && calzada.estaciona(base) && calzada.estaciona(base + TRAMO))) || this.stage.oneWay && base > this.stage.oneWay[0] - 120 && base < this.stage.oneWay[1] + 120) return;
    else if (toca === 'volqueta') { const fila = calzada.estaciona(base), d = fila ? 1 : dir; let s = busca(6); if (fila) { s = null; for (let u = base + h(3) * 40; u < base + TRAMO - 6 && s === null; u += 1.5) if (this._libre(u, 6, R) && !this.fijos.some((q) => Math.abs(q.s - u - 3) < q.L / 2 + 2.3)) s = u; } if (s !== null) t.cosas.push({ k: 'volqueta', s: s + 3, lat: d * (calzada.half(s) - 1.25), dir: d, fila, W: 1.95, L: 3.6 }); }
    else {
      const s = busca(LARGO_OBRA + 8); if (s === null) return; const half = calzada.half(s), a = dir > 0 ? s + 5 : s + 5 + LARGO_OBRA, S = (d) => a + d * dir, o = { k: 'obra', s: S(LARGO_OBRA / 2 + 2), a, dir, half, lat: dir * (half - 1.9), W: 3, L: 14 }; t.cosas.push(o);
      for (let k = 0; k < 6; k++) t.conos.push([S(k * 2), dir * (half - 0.4 - k * 0.66)]); for (let k = 1; k < 6; k++) t.conos.push([S(10 + k * 2.8), dir * (half - 3.72)]); t.conos = t.conos.map(([x, l], k) => ({ s: x, lat: l, y: 0, rx: 0, rz: 0, yaw: hash(i * 13 + k, 960) * 6, vuela: null, piso: false }));
    }
  }

  /** Contenedores: cada dos a cuatro cuadras, pegados al cordón de la derecha de cada mano. A veces van de a dos. */
  _tachos(t, i, R) {
    for (const dir of [1, -1]) { if (dir < 0 && calzada.estaciona(i * TRAMO + 46)) continue; const h = (k) => hash(i, 990 + k + this.sal + (dir > 0 ? 0 : 40)), j = (i + (dir > 0 ? 0 : 2) + Math.floor(hash(Math.floor(i / 3), 987 + this.sal) * 2)) % 3; if (j || (dir < 0 && this.stage.oneWay && i * TRAMO > this.stage.oneWay[0] - 60 && i * TRAMO < this.stage.oneWay[1] + 60)) continue; const n = h(1) < 0.3 ? 2 : 1;
      for (let k = 0; k < 18; k++) { const s = i * TRAMO + ((h(2) * 80 + k * 7) % 80), half = calzada.half(s), lat = dir * (half - 0.58); if (s > this.meta - 90 || s < 70 || [-3, 0, 3, 5].some((d) => nearCrossing(s + d, 8.5)) || [...R.ramps.map((r) => [r.s - r.L / 2 - 7, r.s + r.L / 2 + 5, r.lat]), ...R.rails.map((r) => [r.s0 - 5, r.s1 + 4, r.lat])].some(([a, b, l]) => s + n * 2.1 > a && s - 1 < b && Math.abs(l - lat) < 1.9) || Math.abs(calzada.half(s + 8) - half) > 0.05 || Math.abs(calzada.half(s - 8) - half) > 0.05) continue; if ((R.solids ?? []).some((q) => Math.abs(q[0] - s) < q[2] + 3 && Math.abs(q[1] - lat) < q[3] + 0.8)) continue;
        for (let q = 0; q < n; q++) t.tachos.push({ k: 'contenedor', s: s + q * 2.12, lat, dir, W: 1.16, L: 1.95, yaw: (h(5 + q) - 0.5) * 0.09, rz: 0, vz: 0, corre: 0 }); break; } }
  }
  _contenedor(c, p, traffic, rivals, dt) {
    this._macizo(c, p, rivals, c.L, c.W, c.s, '¡CONTENEDOR!'); if (c.golpe) { c.vz += c.golpe * c.dir * 3.4; c.corre = c.golpe * 1.6; c.golpe = 0; }
    if (Math.abs(c.rz) + Math.abs(c.vz) + c.corre < 0.012) { c.rz = c.vz = c.corre = 0; return false; } c.vz += (-c.rz * 130 - c.vz * 7) * dt; c.rz += c.vz * dt; c.s += c.corre * dt; c.corre = Math.max(0, c.corre - 4 * dt); return true; // se hamaca y se arrastra un poco
  }

  /** Lo que miran los demás: carriles cerrados, obstáculos para esquivar y lomadas. */
  _listas() {
    this.cierres = []; this.obs = []; this.lomas = []; this.obreros = [];
    for (const t of this.tramos) for (const c of [...t.cosas, ...t.tachos]) {
      if (c.k === 'obra') { this.cierres.push({ dir: c.dir, s0: Math.min(c.a, c.a + c.dir * LARGO_OBRA) - 2, s1: Math.max(c.a, c.a + c.dir * LARGO_OBRA) + 2 }); this.obs.push({ s: c.s - 2 * c.dir, lat: c.lat, v: 0, dir: 1, L: 18, W: 3.6, c }); this.obreros.push(c); }
      else if (c.k === 'volqueta') { if (!c.fila) this.cierres.push({ dir: c.dir, s0: c.s - 3, s1: c.s + 3 }); this.obs.push({ s: c.s, lat: c.lat, v: 0, dir: 1, L: c.L, W: c.W, c }); }
      else if (c.k === 'contenedor') this.obs.push({ s: c.s, lat: c.lat, v: 0, dir: 1, L: c.L, W: c.W, c });
      else if (c.k === 'pozo') this.obs.push({ s: c.s, lat: c.lat, v: 0, dir: 1, L: 1, W: c.r, c }); else if (c.k === 'lomada') this.lomas.push(c);
    }
    for (const c of this.fijos) if (c.s > (this.pie ?? 0) - 120 && c.s < (this.pie ?? 0) + 480) this.obs.push({ s: c.s, lat: c.lat, v: 0, dir: 1, L: c.L, W: c.W, c });
  }
  /** ¿Está tomado este tramo para otra cosa? */
  ocupa(s, r) { return this.obs.some((o) => o.c.k !== 'auto' && Math.abs(o.s - s) < o.L / 2 + r) || this.lomas.some((l) => Math.abs(l.s - s) < r); }
  /** Altura de una lomada bajo ese punto. */
  alto(s) { for (const l of this.lomas) { const u = (s - l.s) / LARGO_LOMADA + 0.5; if (u > 0 && u < 1) return ALTO_LOMADA * Math.sin(u * Math.PI) ** 0.8; } return 0; }

  update(dt, p, traffic, rivals, R) {
    if (!this.on) return; const a = Math.max(0, Math.floor((p.s - ATRAS) / TRAMO)); let nuevo = false;
    for (let i = a; i < a + N; i++) { const t = this.tramos[i % N]; if (t.i !== i) { this._arma(t, i, R); t.tachos = t.tachos.filter((k) => !t.cosas.some((c) => Math.abs(c.s - k.s) < ({ obra: 24, lomada: 13 }[c.k] ?? 7) && (c.k === 'lomada' || c.lat * k.lat > 0))); nuevo = true; } } if (nuevo) this._listas();
    for (const t of this.tramos) { for (const c of t.cosas) this[`_${c.k}`](c, p, traffic, rivals); for (const c of t.tachos) if (this._contenedor(c, p, traffic, rivals, dt)) nuevo = true; for (const c of t.conos) if (this._cono(c, dt, p, traffic, rivals)) nuevo = true; }
    for (const c of this.fijos) { this._macizo(c, p, rivals, c.L, c.W, c.s, '¡AUTO ESTACIONADO!'); c.golpe = 0; }
    const S = this.stage.separador, k = Math.sign(p.lat) || 1; if (S && k !== this.latAntes && this.latAntes && p.y < 0.12 && p.v > 3 && p.s > S[0] && p.s < S[1] && !nearCrossing(p.s, 8.5)) { p.v *= 0.92; p.shake = Math.max(p.shake, 0.7); this.onPozo?.(false); } this.latAntes = k; // el cordón del medio se siente en las ruedas
    this.pie = p.s; if (nuevo || Math.abs(p.s - (this.visto ?? -1e6)) > 12) { this.visto = p.s; this.path.toWorld(p.s, p.lat, 0, this.foco); this._dibuja(); }
  }

  // ------------------------------------------------------------------ choques
  _pozo(c, p, traffic) {
    for (const k of traffic.cars) if (k.pozo !== c && Math.abs(k.s - c.s) < k.L / 2 + 0.3 && Math.abs(Math.abs(k.lat - c.lat) - k.W * 0.36) < c.r + 0.16) { k.pozo = c; k.salto = c.hondo ? 0.06 : 0.035; if (p.car === k) { p.shake = 1; p.stamina -= c.hondo ? 12 : 6; this.onPozo?.(false); } }
    if (c.pisado || p.y > 0.12 || Math.abs(p.s - c.s) > c.r + 0.2 || Math.abs(p.lat - c.lat) > c.r + 0.1 || (p.mode !== 'ride' && p.mode !== 'drift')) return; c.pisado = true; const moto = p.rider.kind === 'moto';
    if (c.hondo && p.v > (moto ? 21 : 9) && p.safe <= 0) { p.crash(10, '¡POZO!'); return; } p.v *= c.hondo ? 0.68 : 0.84; p.vl += (Math.sign(p.lat - c.lat) || 1) * 2.4; p.shake = Math.max(p.shake, 0.9); this.onPozo?.(true);
  }
  _lomada(c, p, traffic, rivals) {
    for (const k of traffic.cars) if (k.loma !== c && Math.abs(k.s - c.s) < k.L / 2) { k.loma = c; k.salto = 0.09; if (p.car === k) { p.shake = 0.9; p.stamina -= 5; } }
    if (p.v < 6 || p.s < c.s - 0.4 || p.s > c.s + 1.2 || p.y > 0.2 || (p.mode !== 'ride' && p.mode !== 'drift') || c.t > 0 && performance.now() - c.t < 900) return; c.t = performance.now();
    p.y = ALTO_LOMADA; p._jump(clamp(2.3 + p.v * 0.13, 3, 5.6) * (p.holdT > 0 && p.holdT < 0.5 ? 1.25 : 1), false, true); p.tricks.add('LOMADA', 90);
  }
  /** Bloque macizo: de frente te tira, de refilón te corre. */
  _macizo(c, p, rivals, L, W, s, cartel) {
    const ox = W / 2 + 0.28 - Math.abs(p.lat - c.lat), os = L / 2 + 0.3 - Math.abs(p.s - s);
    if (ox > 0 && os > 0 && p.y < 1.25 && p.mode !== 'crash' && p.mode !== 'skitch' && p.mode !== 'roof') { const k = Math.sign(p.lat - c.lat) || -c.dir; if (ox > 0.35 && os < 1.2 && p.v > 6 && p.safe <= 0) { p.crash(clamp(p.v * 1.2, 12, 30), cartel); p.v *= 0.2; p.s -= os; } else { p.lat += k * Math.min(ox, 0.3); p.vl = k * 4; p.v *= 0.97; p.shake = Math.max(p.shake, 0.5); p.on.scrape?.(p); } if (p.mode === 'crash') { c.golpe = 1; this.onEstampa?.(null, c); } }
    if (p.mode === 'crash' && ox > 0 && os > 0 && p.y < 1) { p.v *= 0.6; p.lat += (Math.sign(p.lat - c.lat) || -c.dir) * 0.05; }
    for (const r of rivals.list) { const rx = W / 2 + 0.2 - Math.abs(r.lat - c.lat), rs = L / 2 + 0.2 - Math.abs(r.s - s); if (rx > 0 && rs > 0 && r.mode === 'ride' && !r.red && !r.car && !r.hop) { const k = Math.sign(r.lat - c.lat) || -c.dir; if (r.empuje > 0 && r.v > 5 && Math.abs(r.lat - c.lat) < W / 2 + 0.12) { c.golpe = 1; const de = r.empujo; r.s -= rs + 0.45; rivals.estampa(r, k); this.onEstampa?.(r, c, de); continue; } r.lat += k * Math.min(rx, 0.22); r.vl = k * 3; r.v *= 0.985; } }
  }
  _volqueta(c, p, traffic, rivals) { this._macizo(c, p, rivals, c.L, c.W, c.s, '¡VOLQUETA!'); }
  _obra(c, p, traffic, rivals) { this._macizo(c, p, rivals, 13.6, 2.9, c.a + c.dir * 18, '¡OBRA!'); }
  /** Los conos vuelan cuando alguien se los lleva puestos. Devuelve true si se movió. */
  _cono(c, dt, p, traffic, rivals) {
    const f = c.vuela; if (f) { f.vy -= 14 * dt; c.s += f.vs * dt; c.lat += f.vl * dt; c.y += f.vy * dt; c.rx += f.w * dt; if (c.y <= 0.13 && f.vy < 0) { c.y = 0.13; f.vy *= -0.35; f.vs *= 0.55; f.vl *= 0.55; f.w *= 0.5; if (Math.abs(f.vs) < 0.6) { c.vuela = null; c.piso = true; c.rx = 1.45; } } return true; }
    const pega = (o, v, ancho) => { c.vuela = { vs: v * (0.6 + Math.random() * 0.4), vl: (Math.sign(c.lat - o.lat) || 1) * (1 + Math.random() * 2.4), vy: 2.5 + Math.random() * 2.5, w: 7 + Math.random() * 8 }; c.piso = false; };
    if (p.y < 0.7 && p.v > 3 && p.mode !== 'skitch' && Math.abs(p.s - c.s) < 0.55 && Math.abs(p.lat - c.lat) < 0.5) { pega(p, p.v); if (p.mode !== 'crash') { p.v *= 0.96; p.shake = Math.max(p.shake, 0.35); p.addScore(25, 'CONO', 0.3); } this.onCono?.(); return true; }
    if (c.piso) return false; for (const r of rivals.list) if (r.v > 4 && Math.abs(r.s - c.s) < 0.5 && Math.abs(r.lat - c.lat) < 0.4) { pega(r, r.v); return true; }
    for (const k of traffic.cars) if (k.v > 3 && Math.abs(k.s - c.s) < k.L / 2 && Math.abs(k.lat - c.lat) < k.W / 2) { pega(k, k.v * k.dir); return true; } return false;
  }

  // ------------------------------------------------------------------ dibujo
  cerca(b) { return b.center.distanceTo(this.foco) < b.radius + 60; }
  _dibuja() {
    const n = {}, M = this.m, pone = (k, s, lat, y = 0, yaw = 0, sx = 1, sy = 1, sz = sx, rx = 0, rz = 0) => { const i = n[k] ?? 0, x = M[k]; if (i >= x.instanceMatrix.count) return; n[k] = i + 1; this.path.toWorld(s, lat, y, _v); _q.setFromEuler(_e.set(rx, -this.path.heading(s) + yaw, rz)); x.setMatrixAt(i, _m.compose(_v, _q, _s.set(sx, sy, sz))); };
    for (const t of this.tramos) {
      for (const c of t.cosas) {
        if ((c.s ?? c.a) - (this.pie ?? 0) > 260 || (c.s ?? c.a) - (this.pie ?? 0) < -70) continue; const cara = c.dir < 0 ? Math.PI : 0;
        if (c.k === 'pozo') { pone(c.g, c.s, c.lat, 0, c.yaw, c.r, 1); if (c.aviso) pone(c.aviso, c.s, c.lat, 0, c.yaw); }
        else if (c.k === 'lomada') { pone('lomada', c.s, 0, 0, 0, c.half * 2 - 0.5, 1, 1); for (const d of [1, -1]) { pone('palo', c.s - d * 9, d * (c.half + 0.55), CURB_H, d < 0 ? Math.PI : 0); pone('sLomada', c.s - d * 9, d * (c.half + 0.55), CURB_H, d < 0 ? Math.PI : 0); } }
        else if (c.k === 'volqueta') pone('volqueta', c.s, c.lat, 0, cara);
        else { const at = (d) => c.a + d * c.dir; pone('valla', at(11.2), c.lat, 0, cara); pone('valla', at(LARGO_OBRA), c.lat, 0, cara); pone('zanja', at(18), c.lat, 0, cara); pone('palo', at(-7), c.dir * (c.half + 0.55), CURB_H, cara); pone('sObra', at(-7), c.dir * (c.half + 0.55), CURB_H, cara); }
      }
      for (const c of t.tachos) if (c.s - (this.pie ?? 0) < 200 && c.s - (this.pie ?? 0) > -70) pone('contenedor', c.s, c.lat, Math.abs(c.rz) * 0.4, c.yaw + (c.dir < 0 ? Math.PI : 0), 1, 1, 1, 0, c.rz * c.dir);
      for (const c of t.conos) if (Math.abs(c.s - (this.pie ?? 0) - 65) < 105) pone('cono', c.s, c.lat, c.y, c.yaw, 1, 1, 1, c.rx);
    }
    for (const k in M) { const x = M[k]; x.count = n[k] ?? 0; x.visible = x.count > 0; if (!x.count) continue; x.instanceMatrix.needsUpdate = true;
      const b = x.boundingSphere, e = x.instanceMatrix.array; b.makeEmpty(); for (let i = 0; i < x.count; i++) b.expandByPoint(_v.set(e[i * 16 + 12], e[i * 16 + 13], e[i * 16 + 14])); b.radius += 6 + (relieve.on ? 34 : 0); // el relieve lo sube el shader
      if (x.userData.sombra) x.castShadow = this.cerca(b); }
  }
}
