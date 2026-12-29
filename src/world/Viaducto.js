import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT, VIADUCTO } from '../config.js';
import { box, cyl, merge, part, rod } from '../utils/geometry.js';
import { hash, smoothstep } from '../utils/math.js';
import { bordeEn } from './Calzada.js';
import { SURF } from './shaders/surface.glsl.js';

/*
 * Viaducto de Paso Molino: Agraciada pasa por arriba de la vía del tren y de la zona comercial, con una callecita a cada lado,
 * y enseguida cruza el arroyo Miguelete. Como en el puente del Cerro, la calzada no se toca: se hunde el terreno que la rodea,
 * y el relieve pone la subida. Todo en (s, lat). VANO es el tramo sobre pilas; el resto apoya en muros verticales.
 */
export const ZONA = { S0: 440, S1: 1024, FAR: 200 }, VANO = [556, 806];
const ALTO = [[494, 0], [520, 2.2], [560, 4.7], [600, 6], [640, 6.6], [720, 6.8], [770, 6.2], [815, 4.7], [860, 2.5], [892, 0.6], [900, 0]];
/** Orillas reales del Miguelete: [lat, s desde, s hasta]. */
const RIO = [[-230, 948, 1004], [-170, 960, 1002], [-130, 966, 1000], [-90, 970, 998], [-50, 966, 992], [-18, 958, 986], [18, 960, 982], [50, 953, 972], [90, 943, 958], [130, 931, 945], [170, 916, 932], [230, 894, 916]];
export const AGUA = 3.3; const HONDO = 4.4, MURO = { color: 0xaaa598, rough: 0.88, surf: SURF.concrete }, OSC = { color: 0x7f7c74, rough: 0.9, surf: SURF.concrete }, FIERRO = { color: 0x59636a, rough: 0.5, metal: 0.7 };

const entre = (T, x, k = 1) => { if (x <= T[0][0]) return T[0][k]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return T[i - 1][k] + ((T[i][k] - T[i - 1][k]) * (x - T[i - 1][0])) / (T[i][0] - T[i - 1][0]); return T[T.length - 1][k]; };
export const borde = (s) => bordeEn(s, VIADUCTO) + 0.3;
const lejos = (a) => 1 - smoothstep(118, 186, a);
const cauce = (s, lat) => HONDO * (1 - smoothstep(-3, 9, Math.max(entre(RIO, lat, 1) - s, s - entre(RIO, lat, 2))));

/** Metros que baja el terreno en (s, lat). Bajo el tablero sólo donde hay vano o agua. */
export function dipMolino(s, lat) {
  const a = Math.abs(lat), f = lejos(a); if (s <= ZONA.S0 || s >= ZONA.S1 || f <= 0) return 0;
  const h = entre(ALTO, s), r = cauce(s, lat); if (a >= borde(s)) return Math.max(h, r) * f;
  return Math.max(0.5, s > VANO[0] && s < VANO[1] ? h : r);
}
/** Vía del tren, en diagonal: s del cruce según el costado. */
export const via = (lat) => 618 + 1.02 * lat;

/** Convierte puntos del mundo a (s, lat) dentro de la zona. */
function ubicador(path) {
  const v = new THREE.Vector3(), eje = []; for (let s = ZONA.S0 - 60; s <= ZONA.S1 + 60; s += 3) { path.toWorld(s, 0, 0, v); const h = path.heading(s); eje.push([s, v.x, v.z, Math.cos(h), Math.sin(h)]); }
  return (x, z) => { let b = 1e9, r = eje[0]; for (const a of eje) { const d = (a[1] - x) ** 2 + (a[2] - z) ** 2; if (d < b) { b = d; r = a; } } const dx = x - r[1], dz = z - r[2]; return [r[0] + dx * r[4] - dz * r[3], dx * r[3] + dz * r[4]]; };
}

/** Bocacalles de la zona: siguen el terreno, pasan bajo el vano y terminan contra los muros. */
export function callesBajas(path, streets) {
  const donde = ubicador(path), dentro = ([s, l]) => s > ZONA.S0 && s < ZONA.S1 && Math.abs(l) < ZONA.FAR, out = [];
  for (const t of streets) {
    if (!t.p.some(([x, z]) => dentro(donde(x, z)))) { out.push(t); continue; }
    let run = []; const cerrar = () => { if (run.length > 1) out.push({ half: t.half, p: run.map((q) => [q[0], q[1]]), y: run.map((q) => q[2]) }); run = []; };
    for (let i = 0; i < t.p.length; i++) {
      const [x, z] = t.p[i], [px, pz] = t.p[Math.max(0, i - 1)], n = i ? Math.max(1, Math.ceil(Math.hypot(x - px, z - pz) / 3)) : 1;
      for (let k = i ? 1 : 0; k <= (i ? n : 0); k++) { const X = px + (x - px) * (k / n), Z = pz + (z - pz) * (k / n), [s, l] = donde(X, Z), a = Math.abs(l), b = borde(s), D = dipMolino(s, Math.sign(l || 1) * Math.max(a, b)); if (a < b + 0.4 && D > 0.6 && (s < VANO[0] || s > VANO[1])) cerrar(); else run.push([X, Z, -D]); }
    }
    cerrar();
  }
  const nivel = (x, z) => { const [s, l] = donde(x, z); return s > ZONA.S0 && s < ZONA.S1 ? AGUA * lejos(Math.abs(l)) : 0; };
  return { streets: out, inside: (x, z) => dentro(donde(x, z)), nivel };
}

/** Recorte del suelo plano; el terreno propio lo reemplaza. */
export function huecoMolino(path) {
  const m = (ZONA.S0 + ZONA.S1) / 2, c = path.toWorld(m, 0, 0, new THREE.Vector3()), h = path.heading(m);
  return { center: new THREE.Vector4(c.x, c.z, Math.cos(h), Math.sin(h)), half: new THREE.Vector2(ZONA.FAR - 14, (ZONA.S1 - ZONA.S0) / 2 - 18) };
}

export class Viaducto {
  constructor(city) { this.city = city; this.on = false; this.tren = null; }

  build(R) {
    const C = this.city, P = this.P = C.path, v = new THREE.Vector3(), D = this.dip = R.dip;
    this.at = (g, s, lat, y, yaw = 0) => { P.toWorld(s, lat, y, v); return g.rotateY(-P.heading(s) + yaw).translate(v.x, v.y, v.z); };
    this._terreno(P, v); this._laterales(P, v); this._tablero(D); this._via(P, v); this._lejania(R, P, v);
  }

  _terreno(P, v) {
    const fijo = [10.4, 12.6, 15.4, 18.4, 22, 26.5, 32, 39, 47, 56, 66, 78, 92, 108, 124, 140, 156, 172, 188, ZONA.FAR], pos = [], col = [], idx = [], c = new THREE.Color(), pasto = new THREE.Color(0x4b6a30), seco = new THREE.Color(0x66703c), patio = new THREE.Color(0x5c5a50), piso = new THREE.Color(0x74726a), barro = new THREE.Color(0x5d5442), ss = [];
    for (let s = ZONA.S0; s <= ZONA.S1; s += 4) ss.push(s); const n = (3 + fijo.length) * 2 + 1;
    for (const [i, s] of ss.entries()) {
      const b = borde(s), m = [b * 0.5, b - 0.05, b + 0.02, ...fijo.map((l, j) => Math.max(l, b + 0.1 + j * 0.2))], L = [...m.map((l) => -l).reverse(), 0, ...m];
      for (const [j, lat] of L.entries()) {
        const d = dipMolino(s, lat), a = Math.abs(lat); P.toWorld(s, lat, -d - 0.045, v); pos.push(v.x, v.y, v.z);
        const verde = (lat < -19 && s > via(lat) + 9 && s < 734) || (a > 15 && s > 902 && !(lat > 60 && s > 990)) || (lat < -22 && s > 846 && s < 903) ? 1 : 0, r = hash(i * 97 + j, 31);
        if (a < b) c.copy(piso); else if (verde) c.copy(pasto).lerp(seco, r * 0.7); else c.copy(patio).lerp(piso, r * 0.5); if (cauce(s, lat) > 1.4) c.lerp(barro, 0.75); c.toArray(col, col.length);
        if (i && j) { const q = i * n + j; idx.push(q - 1 - n, q - n, q - 1, q - n, q, q - 1); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const N = g.attributes.normal; for (let i = 0; i < N.count; i++) if (N.getY(i) < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
    this.city._add(g, this.city.floor, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
  }

  /** Barrio de relleno más allá de los datos: desde arriba del viaducto se ve la ciudad, no un llano vacío. */
  _lejania(R, P, v) {
    const agua = R.floors.filter((f) => f.kind === 'w').map((f) => f.p), moja = (x, z) => agua.some((p) => { let d = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i].y > z !== p[j].y > z && x < ((p[j].x - p[i].x) * (z - p[i].y)) / (p[j].y - p[i].y) + p[i].x) d = !d; return d; });
    const casas = [], lejos = [], fin = new Map(), clave = (s, k) => `${k}|${Math.floor(s / 60)}`; for (const b of R.buildings) { const c = clave(b.s, Math.sign(b.lat)); fin.set(c, Math.max(fin.get(c) ?? 0, Math.abs(b.lat) + b.w / 2)); }
    const muro = [0xd2cab8, 0xbfb49c, 0xc9c4b8, 0xa8867a, 0xb7bdbb, 0x98938a], copa = [0x3f6130, 0x4c6c34, 0x35542b, 0x5a743c]; let n = 0;
    for (const k of [-1, 1]) for (let s = 60; s < 1560; s += 15) for (let l = 236; l < 930; l += 16) {
      const r = hash(++n, 2101), a = s + hash(n, 2102) * 5, b = l + hash(n, 2103) * 5; if (s % 90 < 14 || (l - 236) % 96 < 14 || r > 0.62 - l * 0.0002 || b < (fin.get(clave(a, k)) ?? 0) + 12) continue; P.toWorld(a, k * b, 0, v); if (moja(v.x, v.z) || moja(v.x + 9, v.z) || moja(v.x - 9, v.z)) continue;
      const g = r < 0.15 ? part(new THREE.IcosahedronGeometry(1, 0), { color: copa[n % 4], rough: 1, scale: [5 + r * 22, 4 + r * 16, 5 + r * 22], pos: [0, 4.5, 0] }) : (() => { const h = 3.4 + hash(n, 2104) ** 3 * 9; return box(10 + hash(n, 2105) * 4, h + 1.5, 9 + hash(n, 2106) * 5, { color: muro[n % 6], rough: 0.95, surf: SURF.concrete, pos: [0, h / 2 - 0.75, 0] }); })();
      casas.push(this.at(g, a, k * b, 0));
    }
    for (const k of [-1, 1]) for (let i = 0; i < 90; i++) { const alto = i % 3 === 0, h = alto ? 26 + hash(i, 2111 + k) * 34 : 14 + hash(i, 2112 + k) * 12, w = alto ? 16 + hash(i, 2113) * 14 : 60 + hash(i, 2114) * 90; lejos.push(this.at(alto ? box(w, h, w * 0.6, { color: muro[i % 6], rough: 1, pos: [0, h / 2 - 1, 0] }) : part(new THREE.IcosahedronGeometry(1, 2), { color: copa[i % 4], rough: 1, scale: [w * 0.35, h, w * 0.9], pos: [0, -2, 0] }), -700 + i * 34 + hash(i, 2115) * 20, k * (1150 + hash(i, 2116 + k) * 800), 0)); }
    this.fondo = [this.city._add(merge(casas), this.city.pbr, {}), this.city._add(merge(lejos), this.city.far, {})];
  }

  /** Callecita de servicio a cada lado, con su cordón y la vereda de los comercios. */
  _laterales(P, v) {
    const C = this.city, asf = { p: [], i: [] }, ver = { p: [], c: [], i: [] }, c = new THREE.Color(), A = 482, Z = 902, cruza = (s, k) => Math.abs(s - (k > 0 ? 588 : 583)) < 5 || Math.abs(s - 798) < 5 || Math.abs(s - via(k * 17)) < 7;
    for (const k of [-1, 1]) for (let s = A; s <= Z; s += 4) {
      const b = Math.min(15.2, borde(s) + 0.05), y = (l) => -dipMolino(s, k * Math.max(l, borde(s))), o = asf.p.length / 3, q = ver.p.length / 3;
      for (const l of [b, 12.8 > b ? 12.8 : b + 0.1, 15.4]) { P.toWorld(s, k * l, y(l) + 0.06, v); asf.p.push(v.x, v.y, v.z); }
      for (const [l, h] of [[15.4, 0.05], [15.42, 0.19], [18.6, 0.19]]) { P.toWorld(s, k * l, y(l) + h, v); ver.p.push(v.x, v.y, v.z); c.set(0x827e74).multiplyScalar(0.86 + hash(s + k, 77) * 0.2).toArray(ver.c, ver.c.length); }
      if (s === A) continue; for (const j of [0, 1]) { asf.i.push(o + j - 3, o + j - 2, o + j, o + j - 2, o + j + 1, o + j); if (!cruza(s - 2, k)) ver.i.push(q + j - 3, q + j - 2, q + j, q + j - 2, q + j + 1, q + j); }
    }
    const malla = (T, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(T.p.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); if (T.c) g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3)); g.setIndex(T.i); C._add(g, mat, { layer: LAYER_NO_REFLECT }).receiveShadow = true; };
    malla(asf, C.asphalt); malla(ver, C.floor);
  }

  _tablero(D) {
    const p = [], at = this.at, libre = (s) => Math.abs(s - 587) > 6 && Math.abs(s - 797) > 6 && Math.abs(s - 618) > 13;
    for (let s = 494; s < 900; s += 4) for (const k of [-1, 1]) { // muros de contención, vigas y baranda
      const m = s + 2, b = borde(m), h = dipMolino(m, k * (b + 1)), vano = m > VANO[0] && m < VANO[1], giro = -k * Math.atan2(borde(s + 4) - borde(s), 4);
      if (vano) p.push(at(box(0.45, 1.25, 4.06, { ...MURO, pos: [0, -0.5, 0] }), m, k * (b - 0.05), 0)); else p.push(at(box(0.42, h + 0.75, 4.12, { ...MURO, pos: [0, -(h + 0.75) / 2 + 0.13, 0] }), m, k * (b - 0.03), 0, giro));
      p.push(at(merge([box(0.24, 0.62, 4.06, { ...MURO, color: 0xbdb8aa, pos: [0, 0.31, 0] }), box(0.07, 0.07, 4.06, { ...FIERRO, pos: [0, 1.02, 0] }), box(0.06, 0.42, 0.06, { ...FIERRO, pos: [0, 0.8, -1] }), box(0.06, 0.42, 0.06, { ...FIERRO, pos: [0, 0.8, 1] })]), m, k * (b - 0.35), CURB_H, giro));
    }
    for (let s = VANO[0]; s < VANO[1]; s += 5) p.push(at(box(18.9, 0.7, 5.06, { ...OSC, pos: [0, -0.7, 0] }), s + 2.5, 0, 0));
    for (const s of VANO) p.push(at(box(19.4, 6, 1.1, { ...MURO, pos: [0, -3.4, 0] }), s, 0, 0));
    for (let s = 572; s < 800; s += 17) { const q = libre(s) ? s : s + 9, h = D(q, 0); if (!libre(q)) continue; p.push(at(box(17.6, 0.8, 1.3, { ...MURO, pos: [0, -1.4, 0] }), q, 0, 0)); for (const x of [-6.4, 6.4]) p.push(at(box(1.5, h - 1.6, 1, { ...MURO, pos: [x, -1.7 - (h - 1.6) / 2, 0] }), q, 0, 0)); }
    // puente chico sobre el arroyo
    for (let s = 944; s < 1000; s += 4) { p.push(at(box(30.6, 0.6, 4.06, { ...OSC, pos: [0, -0.62, 0] }), s + 2, 0, 0)); for (const k of [-1, 1]) p.push(at(merge([box(0.4, 1, 4.06, { ...MURO, pos: [0.0, -0.4, 0] }), box(0.26, 0.5, 4.06, { ...MURO, color: 0xc4bfb0, pos: [0, 0.35, 0] }), box(0.3, 0.12, 4.06, { ...MURO, color: 0xc4bfb0, pos: [0, 1.12, 0] }), ...[-1.5, -0.5, 0.5, 1.5].map((z) => box(0.16, 0.5, 0.16, { ...MURO, color: 0xc4bfb0, pos: [0, 0.82, z] }))]), s + 2, k * 15.1, CURB_H)); }
    for (const s of [952, 992]) p.push(at(box(30.4, HONDO, 1.2, { ...MURO, pos: [0, -HONDO / 2 - 0.4, 0] }), s, 0, 0));
    this.city._add(merge(p), this.city.pbr, { cast: true }).receiveShadow = true;
  }

  /** Vía doble, andenes, barreras y el tren. */
  _via(P, v) {
    const C = this.city, at = this.at, p = [], giro = Math.atan2(-1, 1.02), y = (s, l) => -dipMolino(s, l), balasto = { color: 0x6f675c, rough: 1, surf: SURF.concrete }, riel = { color: 0x8a8178, rough: 0.35, metal: 0.85 }, dur = { color: 0x9a958a, rough: 0.9, surf: SURF.concrete };
    this.pendiente = (l) => Math.atan2(y(via(l + 4), l + 4) - y(via(l - 4), l - 4), 11.4);
    for (let l = -208; l < 208; l += 4) { const m = l + 2, s = via(m), h = y(s, m), L = 5.8; p.push(at(box(8.4, 0.34, L, { ...balasto, pos: [0, 0.02, 0] }), s, m, h, giro)); for (const x of [-2, 2]) { for (const q of [-0.72, 0.72]) p.push(at(box(0.09, 0.14, L, { ...riel, pos: [x + q, 0.3, 0] }), s, m, h, giro)); if (Math.abs(m) < 120) for (let z = -2.4; z < 2.9; z += 0.95) p.push(at(box(2.3, 0.1, 0.22, { ...dur, pos: [x, 0.2, z] }), s, m, h, giro)); } }
    for (const [a, z, x] of [[-86, -36, 6.3], [36, 84, -6.3]]) for (let l = a; l < z; l += 4) { const s = via(l + 2), h = y(s, l + 2); p.push(at(merge([box(3.6, 1, 5.8, { ...dur, pos: [x, 0.5, 0] }), box(0.3, 0.05, 5.8, { color: 0xe0b52c, rough: 0.7, pos: [x - Math.sign(x) * 1.55, 1.02, 0] })]), s, l + 2, h, giro)); if ((l - a) % 16 === 0) p.push(at(merge([cyl(0.06, 0.08, 4.6, 8, { ...FIERRO, pos: [x + Math.sign(x) * 1.2, 3.2, 0] }), box(0.8, 0.1, 0.3, { color: 0xfff0d0, glow: 3, pos: [x + Math.sign(x) * 0.8, 5.5, 0] })]), s, l + 2, h, giro)); }
    // estación: galpón de ladrillo con alero y techo a dos aguas
    { const l = -58, s = via(l), h = y(s, l), lad = { color: 0x8c4636, rough: 0.9, surf: SURF.concrete }, teja = { color: 0x7c3827, rough: 0.8 }, o = [box(5, 3.8, 18, { ...lad, pos: [11, 2.9, 0] }), box(5.2, 0.5, 18.2, { ...dur, pos: [11, 1.2, 0] })];
      for (const q of [-1, 1]) o.push(box(3.3, 0.14, 19.4, { ...teja, rot: [0, 0, -q * 0.5], pos: [11 + q * 1.45, 5.5, 0] })); o.push(box(3.2, 0.12, 18, { ...teja, rot: [0, 0, 0.1], pos: [7.2, 4, 0] })); for (const z of [-7.5, -2.5, 2.5, 7.5]) o.push(cyl(0.07, 0.07, 3, 8, { ...FIERRO, pos: [6, 2.5, z] }), box(0.1, 2.2, 1.3, { color: z === 2.5 ? 0x4a5f3c : 0x2a3238, rough: 0.4, pos: [8.46, 2.2, z] })); p.push(at(merge(o), s, l, h, giro)); this.estacion = { s, l, h, giro }; }
    // barreras y luces del paso a nivel sobre cada callecita
    for (const k of [-1, 1]) for (const e of [-1, 1]) { const l = k * (e * k > 0 ? 10.4 : 15.8), s = via(l) + e * 9, h = y(s, k * 12), dir = l > 0 ? -1 : 1, o = [box(0.4, 1.1, 0.4, { ...OSC, pos: [0, 0.55, 0] }), cyl(0.06, 0.06, 3, 8, { ...FIERRO, pos: [0, 1.5, 0] })]; for (const r of [0.785, -0.785]) o.push(box(1.2, 0.16, 0.05, { color: 0xe9e6da, rough: 0.6, rot: [0, 0, r], pos: [0, 2.8, 0.1] })); for (let i = 0; i < 5; i++) o.push(box(0.1, 0.9, 0.1, { color: i % 2 ? 0xe9e6da : 0xc22a24, rough: 0.6, pos: [0.2, 1.5 + i * 0.9, 0] })); p.push(at(merge(o), s, l, h, dir > 0 ? 0 : Math.PI)); }
    C._add(merge(p), C.pbr, { cast: true }).receiveShadow = true; this._tren();
  }

  _tren() {
    const C = this.city, chapa = { color: 0x24457c, rough: 0.35, metal: 0.4, surf: SURF.metal }, claro = { color: 0xe6e3d8, rough: 0.4, metal: 0.3, surf: SURF.metal }, vid = { color: 0x1b2329, rough: 0.12, metal: 0.5 }, neg = { color: 0x1a1c1e, rough: 0.7 }, L = 17, boj = (o) => { for (const z of [-L * 0.33, L * 0.33]) { o.push(box(2, 0.5, 3, { ...neg, pos: [0, 0.55, z] })); for (const x of [-0.75, 0.75]) for (const q of [-0.95, 0.95]) o.push(cyl(0.45, 0.45, 0.12, 12, { ...neg, rot: [0, 0, Math.PI / 2], pos: [x, 0.45, z + q] })); } return o; };
    const coche = [box(2.8, 1.4, L, { ...chapa, pos: [0, 1.6, 0] }), box(2.82, 1.4, L, { ...claro, pos: [0, 2.95, 0] }), box(2.6, 0.25, L - 0.2, { color: 0x8d9296, rough: 0.5, pos: [0, 3.76, 0] })]; for (let i = 0; i < 9; i++) coche.push(box(2.86, 0.8, 1.25, { ...(i % 4 === 2 ? { ...vid, color: 0xc9b98a, glow: 0.35 } : vid), pos: [0, 2.95, -L / 2 + 1.7 + i * 1.7] }));
    const loco = [box(2.7, 0.5, L, { ...neg, pos: [0, 1.15, 0] }), box(2, 2, L * 0.62, { ...chapa, pos: [0, 2.4, 1.9] }), box(2.8, 2.7, 4.2, { ...chapa, pos: [0, 2.75, -5.8] }), box(2.84, 0.28, L * 0.99, { color: 0xe0a21a, rough: 0.5, pos: [0, 1.52, 0] }), box(2.84, 0.9, 3, { ...vid, pos: [0, 3.35, -5.8] }), box(2.2, 0.9, 0.1, { ...vid, pos: [0, 3.35, -7.94] }), box(1.2, 0.3, 0.12, { color: 0xfff2d0, glow: 5, pos: [0, 2.3, -7.95] }), cyl(0.2, 0.2, 0.5, 8, { ...neg, pos: [0, 3.6, 2] })];
    const inst = (g, n) => { const m = new THREE.InstancedMesh(merge(boj(g)), C.pbr, n); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.userData.vivo = true; C.group.add(m); C.temp.push(m); return m; }; this.tren = { loco: inst(loco, 1), coches: inst(coche, 3), l: 40 };
  }

  update(dt, cam) {
    const T = this.tren; if (!T) return; const P = this.P, M = (this._m ??= new THREE.Matrix4()), q = (this._q ??= new THREE.Quaternion()), e = (this._e ??= new THREE.Euler(0, 0, 0, 'YXZ')), v = (this._v ??= new THREE.Vector3()), uno = (this._u ??= new THREE.Vector3(1, 1, 1));
    P.toWorld(618, 0, 0, v); T.loco.visible = T.coches.visible = v.distanceToSquared(cam) < 460 * 460; for (const m of this.fondo) m.visible = v.distanceToSquared(cam) < 1100 * 1100; T.l += dt * 7; if (T.l > 330) T.l = -196; if (!T.loco.visible) return;
    for (let i = 0; i < 4; i++) { const l = T.l - i * 12.6, s = via(l) + 1.43, k = l - 1.4, fuera = l > 196 || l < -196; P.toWorld(s, k, 0.36 - dipMolino(s, k), v); e.set(this.pendiente(l), -P.heading(s) + Math.atan2(-1, 1.02), 0); uno.setScalar(fuera ? 0 : 1); (i ? T.coches : T.loco).setMatrixAt(i ? i - 1 : 0, M.compose(v, q.setFromEuler(e), uno)); }
    T.loco.instanceMatrix.needsUpdate = T.coches.instanceMatrix.needsUpdate = true;
  }
}
