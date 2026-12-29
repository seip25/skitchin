import * as THREE from 'three';
import { LAYER_NO_REFLECT } from '../config.js';
import { box, cyl, merge, part, rod, vertexPBR } from '../utils/geometry.js';
import { hash } from '../utils/math.js';
import { FRENTE, frenteGeometry, frenteMaterial, MURO } from './shaders/frentes.glsl.js';
import { SURF } from './shaders/surface.glsl.js';
import { relieve } from './Relieve.js';
import { LIVIANO } from '../rendering/Liviano.js';

/*
 * Edificios de los barrios uruguayos: un cubo por edificio con su color, terminación y medianeras, más lo que cuelga de los frentes
 * (balcones, toldos, aires y antenas). Cada pieza es una sola malla instanciada con lo que hay cerca de la cámara, que se vuelve
 * a juntar cada tantos metros.
 */

const CASAS = [0xd8cfb8, 0xc7b68e, 0xcdb98a, 0xe0d8c4, 0xc4a27e, 0xb87a58, 0xa65e48, 0x8ea8b0, 0x98a88e, 0xd9b870, 0xc98a6a, 0xa9bca8, 0xdedad0, 0x7f9cb0, 0xb3a78e, 0xc9947e, 0x9a958a];
const TORRES = [0xcfc4a8, 0xb8ab90, 0xd4cbb6, 0xa39d90, 0xc6b08a, 0xaea38e, 0x958e80, 0xc4b496, 0xae9276, 0xd2ccbe, 0x8f8a84, 0xb98f78];
const LADRILLO = [0x9a5038, 0x8c4632, 0xa65c42], TOLDOS = [0x1d3f6e, 0x7c2420, 0x1f5a3c, 0x8a6a2a, 0x3b3f45, 0xb8b2a2], NEGRO = 0x1b1d20;
const VISTA = { balcon: 280, toldo: 240, aire: 120, antena: 160 }, SALTO = 20, TOPE = { balcon: 5200, toldo: 700, aire: 1500, antena: 500 };

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const fract = (x) => x - Math.floor(x);

/** Unidad exterior de aire acondicionado, con ménsulas, reja del ventilador y caños. Mira a +z y apoya la espalda en z = 0. */
function aire() {
  const B = { color: 0xcfccc2, rough: 0.55 }, N = { color: 0x24272a, rough: 0.7 }, F = { color: 0x6d7072, rough: 0.5, metal: 0.5 }, p = [box(0.8, 0.56, 0.28, { ...B, pos: [0, 0, 0.22] }), cyl(0.215, 0.215, 0.012, 10, { ...N, rot: [Math.PI / 2, 0, 0], pos: [-0.12, 0, 0.364] }), cyl(0.06, 0.06, 0.02, 6, { ...B, rot: [Math.PI / 2, 0, 0], pos: [-0.12, 0, 0.372] })];
  for (const x of [-0.28, 0.28]) p.push(box(0.035, 0.035, 0.42, { ...F, pos: [x, -0.3, 0.2] })); for (let i = 0; i < 3; i++) p.push(box(0.42, 0.01, 0.014, { ...B, rot: [0, 0, (i * Math.PI) / 3], pos: [-0.12, 0, 0.374] }));
  p.push(rod([0.36, -0.2, 0.1], [0.46, -0.42, 0.02], 0.02, { color: 0xb9b5aa, rough: 0.9 }, 3), rod([0.46, -0.42, 0.02], [0.46, -1.25, 0.02], 0.02, { color: 0xb9b5aa, rough: 0.9 }, 3)); return merge(p);
}
/** Antena de plato con su caño. Mira a +z. */
function antena() {
  const g = new THREE.SphereGeometry(0.62, 12, 4, 0, 6.2832, 0, 0.62).rotateX(-Math.PI / 2).translate(0, 0, 0.62), P = { color: 0xb4b5b1, rough: 0.5, metal: 0.2 }, F = { color: 0x55595c, rough: 0.5, metal: 0.6 }, t = [-0.5, 0, 0]; const back = g.clone(); back.index.array.reverse(); back.attributes.normal.array.forEach((v, i, a) => { a[i] = -v; });
  return merge([part(g, { ...P, rot: t, pos: [0, 0.95, 0.05] }), part(back, { ...P, rot: t, pos: [0, 0.95, 0.05] }), rod([0, 0, 0], [0, 0.98, 0], 0.025, F, 6), rod([0, 0.72, 0.15], [0, 1.2, 0.5], 0.012, F, 4), box(0.07, 0.07, 0.12, { ...F, pos: [0, 1.2, 0.5] })]);
}
/** Toldo de lona de 1 m de ancho: se estira con la instancia. */
function toldo() { const L = { color: 0xffffff, rough: 0.92, surf: SURF.cloth }, p = []; for (let i = 0; i < 6; i++) { const o = { ...L, color: i % 2 ? 0xffffff : 0xc9c9c9 }; p.push(box(1 / 6, 0.03, 1.3, { ...o, rot: [0.36, 0, 0], pos: [(i - 2.5) / 6, -0.23, 0.6] }), box(1 / 6, 0.2, 0.015, { ...o, pos: [(i - 2.5) / 6, -0.56, 1.2] })); } return merge(p); }

/** Losa y baranda, 1 m de ancho y 1 de fondo. aBar.x = 1 en la baranda; el resto son metros para dibujar los barrotes. */
function balcon() {
  const pos = [], nor = [], bar = [], idx = [], quad = (v, n, b) => { const o = pos.length / 3; v.forEach((a, i) => { pos.push(...a); nor.push(...n); bar.push(b, i === 0 || i === 3 ? 0 : 1, i > 1 ? 1 : 0); }); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const a = 0.5, y0 = -0.13;
  quad([[-a, y0, 1], [a, y0, 1], [a, 0, 1], [-a, 0, 1]], [0, 0, 1], 0); quad([[a, y0, 1], [a, y0, 0], [a, 0, 0], [a, 0, 1]], [1, 0, 0], 0); quad([[-a, y0, 0], [-a, y0, 1], [-a, 0, 1], [-a, 0, 0]], [-1, 0, 0], 0);
  quad([[-a, y0, 0], [a, y0, 0], [a, y0, 1], [-a, y0, 1]], [0, -1, 0], 0); quad([[-a, 0, 1], [a, 0, 1], [a, 0, 0], [-a, 0, 0]], [0, 1, 0], 0);
  const h = 1.02, i = 0.98; quad([[-a, 0, i], [a, 0, i], [a, h, i], [-a, h, i]], [0, 0, 1], 1); quad([[a, 0, i], [a, 0, 0], [a, h, 0], [a, h, i]], [1, 0, 0], 2); quad([[-a, 0, 0], [-a, 0, i], [-a, h, i], [-a, h, 0]], [-1, 0, 0], 2);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aBar', new THREE.Float32BufferAttribute(bar, 3)); g.setIndex(idx); return g;
}
/** El color de la instancia es el de la baranda: oscuro = hierro calado, claro = antepecho macizo. */
function balconMat() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, side: THREE.DoubleSide }); m.defines.HILL_RIGID = '';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aBar; varying vec3 vBar;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBar = vec3(aBar.x, aBar.y * length(instanceMatrix[aBar.x > 1.5 ? 2 : 0].xyz), aBar.z * 1.02);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBar;').replace('#include <color_fragment>', `#include <color_fragment>
      bool hierro = dot(diffuseColor.rgb, vec3(0.33)) < 0.1; vec2 bw = max(fwidth(vBar.yz), vec2(1e-4));
      if (vBar.x > 0.5) { if (hierro) { float bx = abs(fract(vBar.y / 0.12) - 0.5) * 0.12, fino = max(0.008, bw.x * 0.42); if (0.06 - bx > fino && vBar.z < 0.97 - bw.y * 0.5 && vBar.z > 0.09) discard; } else diffuseColor.rgb *= 0.86 + 0.14 * smoothstep(0.0, 0.5, vBar.z); }
      else diffuseColor.rgb = vec3(0.43, 0.415, 0.385);`);
  };
  m.customProgramCacheKey = () => 'balcon'; return m;
}

export class Frentes {
  constructor(group, max, { env, shop }) {
    const g = frenteGeometry(); this.shop = shop; this.max = max;
    for (const [n, k] of [['aFac', 4], ['aTono', 4], ['aZoc', 3]]) g.setAttribute(n, (this[n] = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k)));
    this.mesh = new THREE.InstancedMesh(g, frenteMaterial({ uniforms: { ...env.facadeUniforms, uComercio: shop } }), max); this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.userData.tope = 480; group.add(this.mesh);
    const liso = vertexPBR(), I = (k, geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, TOPE[k]); m.count = 0; m.userData.vivo = true; m.frustumCulled = false; m.receiveShadow = true; m.layers.set(LAYER_NO_REFLECT); m.setColorAt(0, _c.set(0xffffff)); group.add(m); return m; }; liso.defines = { ...liso.defines, HILL_RIGID: '' };
    this.piezas = { balcon: I('balcon', balcon(), balconMat()), toldo: I('toldo', toldo(), liso), aire: I('aire', aire(), liso), antena: I('antena', antena(), liso) };
    this.vaciar();
  }

  vaciar() { this.lista = { balcon: [], toldo: [], aire: [], antena: [] }; this.obra = []; this.cx = 1e9; }

  /** Cubo suelto o edificio. `o`: tipo, tono, muro, ciega (medianeras), vereda (±1 si da a la avenida), zoc (zócalo). */
  bloque(i, x, y, z, yaw, w, h, d, o = {}) {
    this.mesh.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0)), _s.set(w, h, d)));
    const seed = o.seed ?? hash(i, 610), tipo = o.tipo ?? (h > 8.4 ? FRENTE.edificio : FRENTE.casa), q = hash(i, 611), muro = o.muro ?? (q < (tipo ? 0.1 : 0.17) ? MURO.ladrillo : q > 0.8 ? MURO.gastado : MURO.revoque);
    const L = muro === MURO.ladrillo ? LADRILLO : tipo === FRENTE.edificio ? TORRES : CASAS; this.obra[i] = { x, y, z, yaw, w, h, d, seed: Math.fround(seed), tipo, k: o.vereda ?? 0 };
    this.aFac.setXYZW(i, seed, tipo, o.ciega ? 1 : 0, o.vereda ?? 0); _c.set(o.tono ?? L[Math.floor(hash(i, 612) * L.length)]); if (o.tono === undefined) _c.multiplyScalar(0.88 + 0.2 * hash(i, 613)); this.aTono.setXYZW(i, _c.r, _c.g, _c.b, muro); this._zoc(i, o.zoc);
  }
  _zoc(i, zoc) { if (zoc !== undefined) _c.set(zoc); else _c.multiplyScalar(0.52); this.aZoc.setXYZ(i, _c.r, _c.g, _c.b); }

  /** Un frente de las capturas: cambia color y reparto del edificio i. */
  vestir(i, { tipo, tono, zoc, balcones, muro }) { const b = this.obra[i]; b.tipo = tipo; b.balcones = balcones; this.aFac.setY(i, tipo); _c.set(tono); this.aTono.setXYZW(i, _c.r, _c.g, _c.b, muro ?? (hash(i, 614) < 0.3 ? MURO.gastado : MURO.revoque)); this._zoc(i, zoc); }

  /** La planta baja del edificio i está modelada aparte: no se le cuelga nada por debajo de y. */
  desde(i, y) { if (this.obra[i]) this.obra[i].bajo = y; }
  /** El edificio i lleva un frente modelado aparte: no se le cuelga nada. */
  despejar(i) { if (this.obra[i]) this.obra[i].k = 0; }

  /** Punto del frente que da a la avenida: r metros hacia la derecha de quien lo mira. */
  _cuelga(que, b, r, y, sale, sx, sy, sz, color = 0xffffff, giro = 0) {
    if (y < b.bajo) return;
    const lx = -b.k * (b.w / 2 + sale), lz = b.k * r, c = Math.cos(b.yaw), s = Math.sin(b.yaw), x = b.x + lx * c + lz * s, z = b.z - lx * s + lz * c, Y = b.y + y + Math.min(1, y / b.h) * (relieve.at(b.x, b.z) - relieve.at(x, z));
    _m.compose(_p.set(x, Y, z), _q.setFromEuler(_e.set(0, b.yaw - (b.k * Math.PI) / 2 + giro, 0)), _s.set(sx, sy, sz)); this.lista[que].push({ x, z, m: _m.toArray(), c: new THREE.Color(color) });
  }

  /** Con todos los edificios puestos, cuelga las piezas de los que dan a la avenida y sube los datos. */
  cerrar(n) {
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = this.aFac.needsUpdate = this.aTono.needsUpdate = this.aZoc.needsUpdate = true; this.lista = { balcon: [], toldo: [], aire: [], antena: [] };
    for (let i = 0; i < n; i++) { const b = this.obra[i]; if (!b?.k) continue; const D = b.d, R = (j) => hash(i * 131 + j, 620), alto = b.h + Math.max(b.y, 0);
      if (b.tipo === FRENTE.edificio) this._edificio(b, D, alto, R); else if (b.tipo === FRENTE.casa) this._casa(b, D, alto, R);
      else if (alto > 6.2) { const m = Math.max(1, Math.floor(D / 3)), p = D / m, cl = R(3) < 0.5 ? NEGRO : 0xb5b0a4; for (let j = 0; j < m; j++) { if (b.balcones) this._cuelga('balcon', b, (j + 0.5) * p - D / 2, 3.93, 0, 1.7, 1, 0.8, cl); } }
      if (R(5) < (b.tipo === FRENTE.edificio ? 0.5 : 0.3)) this._cuelga('antena', b, (R(6) - 0.5) * D * 0.7, b.h - 0.5, -0.8, 1, 1, 1, 0xffffff, -0.9 - b.k * 0.6); }
    this.cx = 1e9;
  }
  _casa(b, D, alto, R) { // mismas cuentas que el shader
    const n = Math.max(1, Math.floor(alto / 2.7)), hp = alto / n; let quedan = 2; const m = Math.max(1, Math.floor(D / (2.7 + fract(b.seed * 17.3) * 1.1) + 0.5)), p = D / m; if (hp < 2.6) return;
    for (let f = 0; f < n; f++) for (let j = 1; j < m; j++) if (R(20 + f * 40 + j) < 0.13 && quedan-- > 0) this._cuelga('aire', b, j * p - D / 2, f * hp + Math.min(2.6, hp - 0.75), 0, 1, 1, 1);
  }
  _edificio(b, D, alto, R) {
    const base = Math.min(4.2, alto * 0.5), n = Math.max(1, Math.floor((alto - base - 0.5) / 2.95 + 0.5)), hp = (alto - base - 0.5) / n, est = fract(b.seed * 7.31), m = Math.max(1, Math.floor(D / (est < 0.3 ? 2.9 : est < 0.62 ? 3.6 : 2.5) + 0.5)), p = D / m, H = est < 0.3 ? 0.6 : p * 0.36, con = est < 0.62 && fract(b.seed * 13.9) < 0.75, color = est < 0.3 || R(1) < 0.55 ? NEGRO : 0xb9b4a8;
    for (let f = 0; f < n; f++) for (let j = 0; j < m; j++) { const r = (j + 0.5) * p - D / 2, y0 = base + f * hp;
      if (con && y0 + hp <= alto) this._cuelga('balcon', b, r, y0 + 0.02, 0, 2 * Math.min(H + 0.35, p * 0.5), 1, 0.95, color);
      if (R(100 + f * 50 + j) < 0.2) { if (est >= 0.62) this._cuelga('aire', b, r, y0 + 0.42, 0, 1, 1, 1); else if (j && p - 2 * H > 0.95) this._cuelga('aire', b, r - p / 2, y0 + 2.3, 0, 1, 1, 1); } }
    if (fract(b.seed * 91.1) < 1 - this.shop.value) return; const nb = Math.max(1, Math.floor(D / 5.2 + 0.5)), pb = D / nb, medio = Math.floor(nb * 0.5), tl = TOLDOS[Math.floor(R(2) * TOLDOS.length)];
    for (let j = 0; j < nb; j++) if (j !== medio && R(60 + j) < 0.42) this._cuelga('toldo', b, (j + 0.5) * pb - D / 2, 3.14, 0, pb * 0.88, 1, 1, R(70 + j) < 0.5 ? tl : TOLDOS[Math.floor(R(80 + j) * TOLDOS.length)]);
  }

  /** Junta en cada malla lo que está a la vista; solo cuando la cámara avanzó. */
  update(cam) {
    if (Math.abs(cam.x - this.cx) + Math.abs(cam.z - this.cz) < SALTO) return; this.cx = cam.x; this.cz = cam.z;
    for (const [k, L] of Object.entries(this.lista)) { const M = this.piezas[k], a = M.instanceMatrix, c = M.instanceColor, R2 = (VISTA[k] * (LIVIANO ? 0.5 : 1)) ** 2; let n = 0;
      for (const o of L) { const dx = o.x - cam.x, dz = o.z - cam.z; if (dx * dx + dz * dz > R2 || n >= TOPE[k]) continue; a.array.set(o.m, n * 16); o.c.toArray(c.array, n * 3); n++; }
      M.count = n; M.visible = n > 0; for (const [t, w] of [[a, 16], [c, 3]]) { t.clearUpdateRanges(); if (n) t.addUpdateRange(0, n * w); t.needsUpdate = true; } }
  }
}
