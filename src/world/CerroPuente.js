import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT } from '../config.js';
import { box, cyl, merge, part, rod, vertexPBR } from '../utils/geometry.js';
import { hash, lerp, smoothstep } from '../utils/math.js';
import { foliageMaterial, SURF } from './shaders/surface.glsl.js';
import { bush } from './Roadside.js';
import { arboleda, especieDe, PORTE } from './arboles/Arboleda.js';
import { arbustoTexture } from './arboles/texturas.js';
import { bakeModel } from '../assets/bakeModel.js';
import { loadLods } from '../assets/AssetLoader.js';
import { PARKED, parkedMaterial } from '../entities/VehicleFactory.js';
import { canvasTexture, makeCanvas } from './ProceduralTextures.js';

/*
 * Puente de Carlos María Ramírez sobre los Accesos, a la entrada del Cerro.
 * La calzada del juego es plana: en vez de levantar la avenida se hunde el terreno que la rodea. Así el manejo, el tráfico
 * y los reflejos no cambian. Todo se mide en (s, lat); `span` es el tramo sin terraplén, el que queda en el aire.
 */
const DEEP = 6.4, S0 = 10, S1 = 350, SPAN = [140, 226], EDGE = 15.4, FAR = 430;
// Accesos: eje de cada calzada en lat = 0 y cuánto se corre por metro de lat (cruzan apenas en diagonal). dir = sentido.
const ROADS = [{ s: 169, k: -0.05, half: 5.4, dir: 1 }, { s: 188, k: -0.05, half: 5.4, dir: -1 }], SERVICE = { s: 201.5, k: -0.02, half: 3.9 };

/** Metros que baja el terreno en (s, lat). Bajo el tablero sólo baja en el vano. */
export function dipCerro(s, lat) {
  const a = Math.abs(lat), base = DEEP * smoothstep(S0 + 6, 112, s) * (1 - smoothstep(248, S1 - 8, s)) * (1 - smoothstep(300, FAR - 12, a));
  if (a < EDGE - 0.05 && s >= S0 && s <= S1 && base < 0.5) return 0.5; // nunca al ras de la calzada
  if (base <= 0) return 0;
  const bank = smoothstep(0, 9, Math.max(SPAN[0] - s, s - SPAN[1])); // 0 en el vano, 1 donde hay terraplén
  if (a >= EDGE) return base * lerp(1, Math.min(1, (a - EDGE) / (base * 1.35 + 0.01)), bank);
  return Math.max(0.5, base * (1 - bank));
}

/** El mismo puente visto desde La Teja: se recorre al revés, y `turn` es la suma de las dos medidas (s del Cerro + s de La Teja). */
const via = (path, turn) => (turn === undefined ? path : { toWorld: (s, lat, y, v) => path.toWorld(turn - s, -lat, y, v), heading: (s) => path.heading(turn - s) + Math.PI });

/** Datos del barrio con el puente: sin cebra ni árboles sobre el tablero, y sin casas metidas en el terraplén. */
export function bridgeCerro(R, turn) {
  R.turn = turn; const back = turn !== undefined, at = (s) => (back ? turn - s : s);
  R.dip = back ? (s, lat) => dipCerro(turn - s, -lat) : dipCerro;
  R.crossings = R.crossings.filter((c) => at(c[0]) < 60 || at(c[0]) > 300);
  R.buildings = R.buildings.filter((q) => {
    const b = back ? { ...q, s: turn - q.s, lat: -q.lat } : q; if (b.s < S0 || b.s > S1) return true;
    if (b.s > 208 && b.s < 240 && b.lat > 30 && b.lat < 100) return false; // el bloque de ladrillo se modela aparte
    const r = Math.max(b.w, b.d) * 0.55, D = dipCerro(b.s, Math.sign(b.lat) * (Math.abs(b.lat) + r));
    return D < 0.6 || Math.abs(b.lat) - r > EDGE + D * 1.35 + 0.5;
  });
  const step = 650 / 109; // separación de la grilla de árboles (Roadside)
  R.trees = R.trees.map((v, j) => { const s = at((R.treeFirst + j) * step); return s > S0 + 20 && s < S1 - 30 && Math.abs(v / 20) < 26 ? 0 : v; });
}

/** Calles y pastos del barrio dentro de la zona hundida: siguen el terreno, y las que chocan con el terraplén terminan antes. */
export function dipStreets(road, streets, turn) {
  const path = via(road, turn);  const v = new THREE.Vector3(), axis = []; for (let s = S0 - 30; s <= S1 + 30; s += 3) { path.toWorld(s, 0, 0, v); axis.push([s, v.x, v.z, Math.cos(path.heading(s)), Math.sin(path.heading(s))]); }
  const locate = (x, z) => { let b = 1e9, r = axis[0]; for (const a of axis) { const d = (a[1] - x) ** 2 + (a[2] - z) ** 2; if (d < b) { b = d; r = a; } } const dx = x - r[1], dz = z - r[2]; return [r[0] + dx * r[4] - dz * r[3], dx * r[3] + dz * r[4]]; };
  const out = [], inside = ([s, l]) => s > S0 && s < S1 && Math.abs(l) < FAR;
  for (const t of streets) {
    if (!t.p.some(([x, z]) => inside(locate(x, z)))) { out.push(t); continue; }
    const mid = t.p.map(([x, z]) => locate(x, z)); if (t.half > 5 && mid.every(([s]) => s > 150 && s < 208)) continue; // los Accesos se dibujan completos aparte
    let run = []; const close = () => { if (run.length > 1) out.push({ half: t.half, p: run.map((q) => [q[0], q[1]]), y: run.map((q) => q[2]) }); run = []; };
    for (let i = 0; i < t.p.length; i++) {
      const [x, z] = t.p[i], [px, pz] = t.p[Math.max(0, i - 1)], n = i ? Math.max(1, Math.ceil(Math.hypot(x - px, z - pz) / 3)) : 1;
      for (let k = i ? 1 : 0; k <= (i ? n : 0); k++) { const X = px + (x - px) * (k / n), Z = pz + (z - pz) * (k / n), [s, l] = locate(X, Z), a = Math.abs(l), D = dipCerro(s, Math.sign(l) * (a + 14)); if (D > 2.6 && a < EDGE + D * 1.35 + 1 && (s < SPAN[0] || s > SPAN[1])) close(); else run.push([X, Z, -dipCerro(s, Math.sign(l) * Math.max(a, EDGE))]); }
    }
    close();
  }
  return { streets: out, inside: (x, z) => inside(locate(x, z)) };
}

/** Recorta del suelo plano la zona hundida; el terreno propio la reemplaza. */
export function holeFor(road, turn) {
  const path = via(road, turn);  const m = (S0 + S1) / 2, c = path.toWorld(m, 0, 0, new THREE.Vector3()), h = path.heading(m);
  return { center: new THREE.Vector4(c.x, c.z, Math.cos(h), Math.sin(h)), half: new THREE.Vector2(FAR - 14, (S1 - S0) / 2 - 6) };
}

/** Pinta de blanco la carrocería para que el color de cada auto salga de su instancia. */
const KINDS = ['sedan', 'van', 'pickup'];
export function whitePaint(g) { const c = g.attributes.color, f = g.attributes.aSurf; for (let i = 0; i < c.count; i++) if (Math.round(f.getX(i)) === SURF.paint) c.setXYZ(i, 0.82, 0.82, 0.82); return g; }

export class CerroPuente {
  constructor(city) { this.city = city; this.cars = null; this.fleet = []; this.lods = Promise.all(KINDS.map((k) => loadLods(k))); }

  build(R) {
    const C = this.city, first = C.temp.length, P = this.P = via(C.path, R.turn), v = new THREE.Vector3();
    const at = (g, s, lat, y, yaw = 0) => { P.toWorld(s, lat, y, v); return g.rotateY(-P.heading(s) + yaw).translate(v.x, v.y, v.z); };
    const con = { color: 0xb3aea2, rough: 0.85, surf: SURF.concrete }, dark = { color: 0x85827a, rough: 0.9, surf: SURF.concrete }, paint = { color: 0xc9c5b8, rough: 0.6 };
    this._terrain(P, v);
    this._highway(P, v, at);

    // --- tablero, estribos y pilas
    const deck = [];
    for (let s = S0 + 10; s < S1 - 24; s += 8) for (const q of [-1, 1]) deck.push(at(box(0.5, 1.15, 8.1, { ...con, pos: [q * (EDGE - 0.1), -0.44, 0] }), s + 4, 0, 0));
    for (let s = SPAN[0] - 2; s < SPAN[1] + 2; s += 9) deck.push(at(box(EDGE * 2, 0.75, 9.1, { ...dark, pos: [0, -0.72, 0] }), s + 4.5, 0, 0));
    for (const s of [SPAN[0] - 1, SPAN[1] + 1]) deck.push(at(box(EDGE * 2 + 1.2, DEEP + 0.6, 1.4, { ...con, pos: [0, -DEEP / 2 - 0.5, 0] }), s, 0, 0));
    for (const s of [158, 178.5, 197, 210]) { deck.push(at(box(EDGE * 2 - 1, 0.9, 1.5, { ...con, pos: [0, -1.4, 0] }), s, 0, 0)); for (const x of [-11, -3.7, 3.7, 11]) deck.push(at(cyl(0.5, 0.5, DEEP - 1.4, 12, { ...con, pos: [x, -1.6 - (DEEP - 1.4) / 2, 0] }), s, 0, 0)); }
    C._add(merge(deck), C.pbr, { cast: true });

    // --- baranda: travesaños finos sobre dados de hormigón, como la real
    const L = 2.5, panel = merge([
      box(0.32, 0.5, 0.36, { ...con, pos: [0, 0.2, 0] }), box(0.13, 0.62, 0.13, { ...paint, pos: [0, 0.74, 0] }),
      box(0.12, 0.09, L, { ...paint, pos: [0, 1.06, L / 2] }), box(0.08, 0.07, L, { ...paint, pos: [0, 0.42, L / 2] }),
      ...[1, 2, 3, 4, 5].map((k) => box(0.05, 0.58, 0.05, { ...paint, pos: [0, 0.73, (k / 6) * L] })),
    ]);
    const n = Math.floor((S1 - S0 - 40) / L), rails = this._inst(panel, C.pbr, n * 2), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < n; i++) for (const k of [0, 1]) { const s = S0 + 14 + (i + 1) * L; P.toWorld(s, (k ? 1 : -1) * (EDGE - 0.7), CURB_H, v); rails.setMatrixAt(i * 2 + k, m.compose(v, q.setFromEuler(e.set(0, -P.heading(s), 0)), one)); }

    this._brick(at);
    // --- antena, señal de los Accesos y columnas altas de la ruta (hormigón con base naranja)
    const tall = merge([cyl(0.13, 0.27, 12.5, 10, { ...con, pos: [0, 6.25, 0] }), cyl(0.29, 0.31, 1.5, 10, { color: 0xc98a2e, rough: 0.7, pos: [0, 0.75, 0] }), rod([0, 12.3, 0], [0, 12.7, -2.4], 0.06, dark), rod([0, 12.3, 0], [0, 12.7, 2.4], 0.06, dark), box(0.26, 0.12, 0.8, { color: 0xffe2b0, glow: 4.5, pos: [0, 12.68, -2.5] }), box(0.26, 0.12, 0.8, { color: 0xffe2b0, glow: 4.5, pos: [0, 12.68, 2.5] })]);
    const lats = [-270, -230, -190, -150, -110, -70, -34, 34, 70, 110, 150, 190, 230, 270], poles = this._inst(tall, C.pbr, lats.length);
    lats.forEach((lat, i) => { const s = 178.5 + ROADS[0].k * lat; P.toWorld(s, lat, -dipCerro(s, lat), v); poles.setMatrixAt(i, m.compose(v, q.setFromEuler(e.set(0, -P.heading(s), 0)), one)); });
    const mast = []; for (const [x, z] of [[-0.5, -0.5], [0.5, -0.5], [0, 0.6]]) mast.push(rod([x, 0, z], [x * 0.35, 34, z * 0.35], 0.05, { color: 0xb8493a, rough: 0.6 }, 5));
    for (let y = 2; y < 34; y += 2.6) mast.push(rod([-0.5 * (1 - y / 52), y, -0.5 * (1 - y / 52)], [0.5 * (1 - y / 52), y + 1.3, -0.5 * (1 - y / 52)], 0.03, { color: 0xd9d5cc }, 4), rod([0.5 * (1 - y / 52), y, -0.5 * (1 - y / 52)], [0, y + 1.3, 0.6 * (1 - y / 52)], 0.03, { color: 0xd9d5cc }, 4));
    C._add(at(merge(mast), 268, 42, -dipCerro(268, 42)), C.pbr, { cast: true });
    this._green(P, v);
    if (R.turn === undefined) this._sign(at, 84, 'CERRO', 'ACCESOS · RUTA 1'); else this._sign((g, s, lat, y, yaw = 0) => { C.path.toWorld(s, lat, y, v); return g.rotateY(-C.path.heading(s) + yaw).translate(v.x, v.y, v.z); }, 104, 'LA TEJA', 'PASO MOLINO', '↑');
    this._traffic();
    this.meshes = C.temp.slice(first);
  }

  _inst(geo, mat, n) { const i = new THREE.InstancedMesh(geo, mat, n); i.frustumCulled = false; i.castShadow = i.receiveShadow = true; this.city.group.add(i); this.city.temp.push(i); return i; }

  _terrain(P, v) {
    const lats = []; for (const a of [0, 8, 15.3, 15.6, 17, 18.6, 20.4, 22.4, 24.4, 27, 31, 38, 48, 62, 80, 105, 135, 170, 210, 250, 290, 320, 350, 380, 410, FAR]) lats.push(...(a ? [-a, a] : [0])); lats.sort((a, b) => a - b);
    const pos = [], col = [], idx = [], c = new THREE.Color(), grass = new THREE.Color(0x4a6130), dry = new THREE.Color(0x65693e), yard = new THREE.Color(0x5a5a4b), ss = []; for (let s = S0; s <= S1; s += 4) ss.push(s);
    for (const [i, s] of ss.entries()) for (const [j, lat] of lats.entries()) {
      P.toWorld(s, lat, -dipCerro(s, lat) - 0.045, v); pos.push(v.x, v.y, v.z);
      const town = s < 146 && Math.abs(lat) > 30 ? 1 : 0; // manzanas: tierra y patios; el resto, pasto
      c.copy(grass).lerp(dry, hash(i * 97 + j, 31) * 0.7).lerp(yard, town * 0.75).toArray(col, col.length);
      if (i && j) { const a = i * lats.length + j; idx.push(a - 1 - lats.length, a - lats.length, a - 1, a - lats.length, a, a - 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const N = g.attributes.normal; for (let i = 0; i < N.count; i++) if (N.getY(i) < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
    this.city._add(g, this.city.floor, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
  }

  _highway(P, v, at) {
    const C = this.city, pos = [], nor = [], idx = [], line = [], white = { color: 0xd8d8d2, rough: 0.7 }, y = (s, lat) => -dipCerro(s, lat);
    const lats = []; for (let l = -(FAR - 20); l <= FAR - 20; l += 6) lats.push(l);
    const strip = (R, half, off = 0, to = [-1e4, 1e4]) => { const o = pos.length / 3; let n = 0; for (const lat of lats) { if (lat < to[0] || lat > to[1]) continue; for (const q of [-1, 1]) { const s = R.s + R.k * lat + off + q * half; P.toWorld(s, lat, y(R.s + R.k * lat, lat) + 0.07, v); pos.push(v.x, v.y, v.z); nor.push(0, 1, 0); } if (n++) { const a = o + (n - 2) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } } };
    for (const R of ROADS) strip(R, R.half); strip(SERVICE, SERVICE.half, 0, [-86, 116]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    if (!this.concrete) { this.concrete = C._asphalt(); this.concrete.color.set(0x77756e); } // los Accesos son de hormigón claro
    C._add(g, this.concrete, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
    for (const R of ROADS) for (let l = -290; l < 290; l += 9) {
      const s = R.s + R.k * l, h = y(s, l) + 0.15;
      for (const q of [-1.7, 1.7]) line.push(at(box(3.4, 0.02, 0.15, white), s + q, l, h));
      for (const q of [-5, 5]) line.push(at(box(9.1, 0.02, 0.14, white), s + q, l, h));
    }
    C._add(merge(line), (this.paintMat ??= vertexPBR({ polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 })), { layer: LAYER_NO_REFLECT });
  }

  /** El edificio de ladrillo con torre de hormigón y caño celeste que se ve a la derecha del puente. */
  _brick(at) {
    const s = 226, y = -dipCerro(s, 70), brick = { color: 0xb4653f, rough: 0.88, surf: SURF.concrete }, con = { color: 0x9b9a93, rough: 0.9, surf: SURF.concrete }, W = 50, H = 13.4, x0 = 9, p = [];
    const win = { color: 0x20272d, rough: 0.2, metal: 0.3, surf: SURF.paint }, blue = { color: 0x2a6fc4, rough: 0.4 }, z = 8.5; // z > 0 mira hacia el puente
    p.push(box(W, H, 15, { ...brick, pos: [x0 + W / 2, H / 2, 0] }), box(W + 0.5, 0.45, 15.5, { ...con, color: 0x6f6257, pos: [x0 + W / 2, H + 0.15, 0] }), box(W + 0.3, 1.5, 15.3, { ...con, pos: [x0 + W / 2, 0.75, 0] }));
    p.push(box(9, 16.8, 13, { ...con, pos: [4.6, 8.4, 0.6] }), box(9.4, 1.6, 13.4, { ...con, color: 0x5f6468, pos: [4.6, 0.8, 0.6] }));
    for (let i = 0; i < 12; i++) for (const [h, yy, off] of [[3.1, 10.3, 0], [3.1, 5.4, 1.5]]) p.push(box(0.75, h, 0.12, { ...win, ...(hash(i, h * yy) < 0.3 && { color: 0x8f7a52, glow: 0.7 }), pos: [x0 + 3 + i * 3.9 + off, yy, 7.53] }));
    for (let i = 0; i < 4; i++) p.push(box(0.12, 3, 0.8, { ...win, pos: [x0 + W + 0.03, 8, -5 + i * 3.3] }));
    p.push(part(new THREE.CylinderGeometry(0.95, 0.95, W - 4, 16), { ...blue, rot: [0, 0, Math.PI / 2], pos: [x0 + W / 2 - 1, 2.3, z + 1.4] }));
    for (let i = 0; i < 9; i++) p.push(box(0.5, 1.6, 1.5, { ...con, pos: [x0 + 3 + i * 5.4, 0.8, z + 1.4] }), part(new THREE.CylinderGeometry(1.03, 1.03, 0.22, 16), { ...blue, color: 0x1d549c, rot: [0, 0, Math.PI / 2], pos: [x0 + 3 + i * 5.4, 2.3, z + 1.4] }));
    // muro bajo con pintadas (colores sueltos, sin letras)
    const tag = [0xb9b4a8, 0xaaa69b, 0xb9b4a8, 0x9c7f80, 0xb9b4a8, 0x8496a0, 0xc4bfb2, 0xa8a48f]; for (let i = 0; i < 22; i++) p.push(box(3.3, 1.9, 0.22, { color: tag[Math.floor(hash(i, 23) * tag.length)], rough: 0.92, surf: SURF.concrete, pos: [-4 + i * 3.3, 0.95, z + 6.2] }));
    for (const x of [11, 21, 33]) p.push(rod([x, H, -3], [x, H + 4.5, -3], 0.04, { color: 0x60666b }, 5));
    this.city._add(at(merge(p), s, 38, y), this.city.pbr, { cast: true }).receiveShadow = true;
  }

  /** Arbustos del cantero central y árboles sueltos en los pastos. */
  _green(P, v) {
    const C = this.city, G = this.plants ??= { bush: bush(), leaf: foliageMaterial(arbustoTexture(), C.time) }, spots = [], low = [];
    for (let i = 0; i < 26; i++) { const lat = (i / 25 - 0.5) * 420, s = 178.5 + ROADS[0].k * lat + (hash(i, 11) - 0.5) * 3; if (Math.abs(lat) > 20 && hash(i, 12) < 0.72) low.push([s, lat, 0.75 + hash(i, 13) * 0.6]); }
    for (let i = 0; i < 44; i++) { const side = i % 2 ? 1 : -1, s = 212 + hash(i, 14) * 118, lat = side * (30 + hash(i, 15) * 170); if ((lat > 34 && lat < 108 && s < 246) || Math.abs(lat) < 34 || (side < 0 && s < 250 && lat > -92)) continue; spots.push([s, lat, 0.7 + hash(i, 16) * 0.75]); }
    spots.push([262, 27, 1.55], [150, 118, 1.2], [214, 118, 1.1]);
    const put = (geo, mat, list, sink) => { if (!list.length) return; const m = this._inst(geo, mat, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), k = new THREE.Vector3(); list.forEach(([s, lat, z], i) => { P.toWorld(s, lat, -dipCerro(s, lat) - sink, v); m.setMatrixAt(i, M.compose(v, q.setFromEuler(e.set(0, hash(i, 17) * 6.28, 0)), k.set(z, z * (0.9 + hash(i, 18) * 0.3), z))); }); };
    spots.forEach(([s, lat, z], i) => { const e = especieDe('pasto', hash(i, 19)), k = z * PORTE[e]; arboleda.enCalle(P, e, s, lat, -dipCerro(s, lat) - 0.05, { giro: hash(i, 17) * 6.28, ancho: k, alto: k * (0.9 + hash(i, 18) * 0.3), tono: hash(i, 20) * 0.6 }); });
    put(G.bush, G.leaf, low, 0.2);
  }

  _sign(at, s, title, sub, go = '↘') {
    if (this.title !== title) { this.title = title; this.signMat?.map.dispose(); this.signMat?.dispose(); const [c, x] = makeCanvas(768, 320); x.fillStyle = '#0d5a34'; x.fillRect(0, 0, 768, 320); x.strokeStyle = '#eef4ee'; x.lineWidth = 9; x.strokeRect(12, 12, 744, 296); x.fillStyle = '#fff'; x.textBaseline = 'middle';
    x.font = '800 104px Arial, sans-serif'; x.fillText(title, 52, 104); x.fillText('↑', 640, 104); x.font = '700 56px Arial, sans-serif'; x.fillText(sub, 52, 232); x.fillText(go, 660, 232);
    const map = canvasTexture(c, { srgb: true, repeat: false }); this.signMat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.4 }); }
    const metal = { color: 0x7f878c, rough: 0.45, metal: 0.7 };
    this.city._add(at(new THREE.PlaneGeometry(4.6, 1.92).translate(0, 4.4, 0.08), s, 13.4, CURB_H), this.signMat);
    this.city._add(at(merge([box(4.7, 2, 0.08, { ...metal, pos: [0, 4.4, 0] }), cyl(0.07, 0.08, 4.4, 8, { ...metal, pos: [-1.3, 2.2, -0.08] }), cyl(0.07, 0.08, 4.4, 8, { ...metal, pos: [1.3, 2.2, -0.08] })]), s, 13.4, CURB_H), this.city.pbr, { cast: true });
  }

  /** Autos que pasan por debajo: un modelo liviano instanciado por tipo, sin física. */
  _traffic() {
    this.fleet = []; const id = (this.job = (this.job ?? 0) + 1);
    this.lods.then((all) => {
      if (id !== this.job || !this.on) return;
      const tint = [0xf2f2f0, 0x9aa1a8, 0x2b3036, 0x9c2f2b, 0xd9d5cc, 0x35557d];
      all.forEach((l, k) => {
        if (!l) return; const n = k ? 5 : 9, geo = this.geo ??= []; geo[k] ??= whitePaint(bakeModel(l[1].scene, PARKED).geometry);
        const mesh = this._inst(geo[k], parkedMaterial(KINDS[k]), n), list = []; mesh.userData.vivo = true;
        for (let i = 0; i < n; i++) { const R = ROADS[(i + k) % 2]; list.push({ R, q: i % 4 < 2 ? 2.6 : -1.4, lat: (hash(i, 61 + k) - 0.5) * 2 * 330, v: 19 + hash(i, 71 + k) * 8 }); mesh.setColorAt(i, new THREE.Color(tint[Math.floor(hash(i, 81 + k) * tint.length)])); }
        this.fleet.push({ mesh, list });
      });
    });
  }
  update(dt, cam) {
    if (!this.fleet.length) return;
    const P = this.P, m = this._m ??= new THREE.Matrix4(), q = this._q ??= new THREE.Quaternion(), e = this._e ??= new THREE.Euler(), v = this._v ??= new THREE.Vector3(), one = this._one ??= new THREE.Vector3(1, 1, 1);
    P.toWorld(180, 0, 0, v); const near = v.distanceToSquared(cam) < 520 * 520;
    for (const { mesh, list } of this.fleet) {
      mesh.visible = near; if (!near) continue;
      list.forEach((c, i) => { c.lat += c.v * c.R.dir * dt; if (Math.abs(c.lat) > 340) c.lat = -340 * c.R.dir; const s = c.R.s + c.R.k * c.lat - c.q * c.R.dir; P.toWorld(s, c.lat, 0.12 - dipCerro(s, c.lat), v); mesh.setMatrixAt(i, m.compose(v, q.setFromEuler(e.set(0, -P.heading(s) - c.R.dir * Math.PI / 2, 0)), one)); });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
