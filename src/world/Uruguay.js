import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT, WALK_END } from '../config.js';
import { box, cyl, merge, part, rod, vertexPBR } from '../utils/geometry.js';
import { clamp, hash } from '../utils/math.js';
import { NOISE_GLSL } from './shaders/noise.glsl.js';
import { facadeMaterial } from './shaders/facade.glsl.js';
import cerro from '../data/cerro.json';
import lateja from '../data/lateja.json';
import pasomolino from '../data/pasomolino.json';
import centro from '../data/centro.json';
import trescruces from '../data/trescruces.json';
import playapascual from '../data/playapascual.json';
import ciudadplata from '../data/ciudadplata.json';

/**
 * Barrios reales. Cada .json lo genera tools/uruguay.py a partir de datos abiertos:
 *   calles, esquinas, semáforos, agua y árboles: © colaboradores de OpenStreetMap, vía Overture Maps (ODbL)
 *   contornos de edificios: OpenStreetMap, Microsoft y Google Open Buildings, vía Overture Maps (ODbL)
 *   alturas: Google Open Buildings 2.5D Temporal (CC BY 4.0)
 * La mención en el menú es obligatoria: no la quites si publicas el juego.
 */
export const DATA = { cerro, lateja, pasomolino, centro, trescruces, playapascual, ciudadplata };

const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), i16 = (b) => new Int16Array(bytes(b).buffer);
const cache = {};
/** Decodifica un barrio una sola vez. */
export function realStage(id) {
  if (cache[id]) return cache[id]; const d = DATA[id], v = new DataView(bytes(d.b).buffer), buildings = [];
  for (let o = 0; o < v.byteLength; o += 10) buildings.push({ s: v.getUint16(o, true) / 10 - 300, lat: v.getInt16(o + 2, true) / 20, h: v.getUint16(o + 4, true) / 10, w: v.getUint8(o + 6) / 2, d: v.getUint8(o + 7) / 2, yaw: (v.getInt8(o + 8) / 127) * (Math.PI / 2) });
  const raw = i16(d.st), streets = []; for (let o = 0; o < raw.length;) { const n = raw[o], half = raw[o + 1] / 10, p = []; for (let i = 0; i < n; i++) p.push([raw[o + 2 + i * 2] / 5, raw[o + 3 + i * 2] / 5]); streets.push({ half, p }); o += 2 + n * 2; }
  return (cache[id] = { heads: Float32Array.from(i16(d.h), (x) => x / 5000), buildings, streets, floors: d.f.map(([k, b]) => { const a = i16(b), p = []; for (let i = 0; i < a.length; i += 2) p.push(new THREE.Vector2(a[i] / 2.5, a[i + 1] / 2.5)); return { kind: k, p }; }), crossings: d.c, names: d.n, treeFirst: d.t[0], trees: i16(d.t[1]), tanks: d.k, marks: d.m });
}

const MAXB = 3200, _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const FLOOR = { a: [0xb59a6a, 0.95], v: [0x3f5a28, 0.95] };

/** Edificios, bocacalles, agua, playas e hitos del barrio elegido. Todo es estático: se arma una vez al cargar. */
export class RealCity {
  constructor(scene, path, env) {
    this.path = path; this.env = env; this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group); this.temp = []; this.shop = { value: 0.3 };
    this.blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), facadeMaterial({ real: true, uniforms: { ...env.facadeUniforms, uLitGain: { value: 1.1 }, uShopP: this.shop } }), MAXB);
    this.tanksOnRoof = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.68, 1.35, 12).translate(0, 0.95, 0), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 900);
    for (const m of [this.blocks, this.tanksOnRoof]) { m.frustumCulled = false; this.group.add(m); }
    this.asphalt = new THREE.MeshStandardMaterial({ color: 0x2b2c2d, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    this.floor = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
    this.plain = new THREE.Mesh(new THREE.CircleGeometry(2400, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x4b4f45, roughness: 1 })); this.plain.position.y = -0.5; this.plain.layers.set(LAYER_NO_REFLECT); this.group.add(this.plain);
    this.time = { value: 0 }; this.water = this._water(); this.pbr = vertexPBR();
    this.farU = { uSun: env.mtnUniforms.uSun, uSunCol: env.mtnUniforms.uSunCol, uHaze: env.mtnUniforms.uHaze, uHazeAmt: env.hazeAmt, uFlash: env.mtnUniforms.uFlash };
    this.far = new THREE.ShaderMaterial({ // hitos lejanos: calima propia, como el horizonte, en lugar de la niebla del juego
      uniforms: this.farU, vertexShader: 'attribute vec3 color; attribute vec3 aMat; varying vec3 vC, vN; varying float vD, vG, vY; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vC = color; vG = aMat.z; vN = normalize(mat3(modelMatrix) * normal); vY = w.y; vec4 v = viewMatrix * w; vD = -v.z; gl_Position = projectionMatrix * v; }',
      fragmentShader: 'varying vec3 vC, vN; varying float vD, vG, vY; uniform vec3 uSun, uSunCol, uHaze; uniform float uHazeAmt, uFlash; void main(){ vec3 c = vC * (uSunCol * max(dot(vN, uSun), 0.0) * 0.5 + uHaze * (0.6 + 0.4 * vN.y)) + vC * vG; float hz = (1.0 - exp(-vD * 0.00042)) * (0.75 + 0.25 * exp(-vY / 60.0)) + 0.12; c = mix(c, uHaze * (1.0 + uFlash), clamp(hz * uHazeAmt, 0.0, 0.96)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  }
  _water() { // el Plata es marrón: poco reflejo de frente, mucho rasante
    const m = new THREE.MeshStandardMaterial({ color: 0x5a4c37, roughness: 0.16, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position.xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW; uniform float uTime;\n${NOISE_GLSL}`).replace('#include <normal_fragment_maps>', `
        float wf = exp(-length(vViewPosition) * 0.006); vec2 wq = vec2(snoise(vW * 0.33 + vec2(uTime * 0.35, uTime * 0.2)) + 0.6 * snoise(vW * 0.9 - uTime * 0.5), snoise(vW * 0.31 + vec2(40.0, -uTime * 0.4)) + 0.6 * snoise(vW * 0.83 + uTime * 0.45));
        normal = normalize(normal + (viewMatrix * vec4(wq.x, 0.0, wq.y, 0.0)).xyz * 0.13 * wf);`);
    };
    return m;
  }

  _add(geo, mat, { cast = false, layer } = {}) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.frustumCulled = false; if (layer !== undefined) m.layers.set(layer); this.group.add(m); this.temp.push(m); return m; }
  _block(i, x, y, z, yaw, w, h, d) { this.blocks.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0)), _s.set(w, h, d))); }

  setStage(stage) {
    for (const m of this.temp) { this.group.remove(m); m.geometry.dispose(); } this.temp = []; this.group.visible = !!stage.real; if (!stage.real) return;
    const R = realStage(stage.id), P = this.path; this.shop.value = stage.shops; this.plain.material.color.set(stage.ground ?? 0x4b4f45); let n = 0, t = 0;
    for (const [i, b] of R.buildings.entries()) {
      if (n > MAXB - 40) break; P.toWorld(b.s, b.lat, 0, _p); const yaw = -P.heading(b.s) - b.yaw, x = _p.x, z = _p.z; this._block(n++, x, 0, z, yaw, b.w, b.h, b.d);
      if (Math.abs(b.lat) < 48 && b.h < 16 && b.w > 5 && b.d > 5 && t < 900 && hash(i, 91) < 0.34) { // tanque de agua en la azotea
        const k = 0.8 + hash(i, 92) * 0.35, u = (hash(i, 93) - 0.5) * (b.w - 3), v = (hash(i, 94) - 0.5) * (b.d - 3), c = Math.cos(yaw), q = Math.sin(yaw); this.tanksOnRoof.setMatrixAt(t, _m.compose(_p.set(x + u * c + v * q, b.h, z - u * q + v * c), _q.identity(), _s.setScalar(k))); this.tanksOnRoof.setColorAt(t++, _c.set(hash(i, 95) < 0.55 ? 0x9a968c : hash(i, 95) < 0.8 ? 0x3d6ea3 : 0x2a2c2e));
      }
    }
    n = this._landmarks(R, n, stage); this.blocks.count = n; this.blocks.instanceMatrix.needsUpdate = true; this.tanksOnRoof.count = t; this.tanksOnRoof.instanceMatrix.needsUpdate = true; if (this.tanksOnRoof.instanceColor) this.tanksOnRoof.instanceColor.needsUpdate = true;
    this._streets(R, stage); this._floors(R); this._industry(R);
  }

  /** Bocacalles: cintas de asfalto que siguen la calle real, y su paso a través de la acera. */
  _streets(R) {
    const pos = [], nor = [], idx = [], strip = (L, y) => { const o = pos.length / 3; for (const [ax, az, bx, bz] of L) { pos.push(ax, y, az, bx, y, bz); nor.push(0, 1, 0, 0, 1, 0); } for (let i = 0; i < L.length - 1; i++) { const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
    for (const { half, p } of R.streets) strip(p.map(([x, z], i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * half, nz = (dx / l) * half; return [x - nx, z - nz, x + nx, z + nz]; }), CURB_H + 0.02);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); this._add(g, this.asphalt, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
  }
  _floors(R) {
    const land = { p: [], c: [], i: [] }, wat = { p: [], i: [] };
    for (const { kind, p } of R.floors) { const T = kind === 'w' ? wat : land, o = T.p.length / 3, y = kind === 'w' ? 0.09 : 0.15, tri = THREE.ShapeUtils.triangulateShape(p, []); for (const v of p) { T.p.push(v.x, y, v.y); if (T.c) { _c.set(FLOOR[kind][0]).toArray(T.c, T.c.length); } } for (const f of tri) T.i.push(o + f[0], o + f[1], o + f[2]); }
    for (const [T, mat] of [[land, this.floor], [wat, this.water]]) { if (!T.i.length) continue; const g = new THREE.BufferGeometry(), n = T.p.length / 3; g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3)); if (T.c) g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3)); g.setIndex(T.i); this._add(g, mat, { layer: LAYER_NO_REFLECT }); }
  }
  /** Tanques de combustible en su sitio real y, si son muchos, la antorcha de la refinería. */
  _industry(R) {
    const T = R.tanks.filter((k) => k[0] === 's'), parts = T.map(([, x, z, r]) => cyl(r, r, 13, 22, { color: 0xb9bdb8, pos: [x, 6.5, z] })); for (const [k, x, z] of R.tanks) if (k !== 's') parts.push(cyl(0.5, 1.5, 48, 8, { color: 0xb8423a, pos: [x, 24, z] }));
    if (T.length > 20) { const x = T.reduce((a, k) => a + k[1], 0) / T.length, z = T.reduce((a, k) => a + k[2], 0) / T.length; for (const [dx, h] of [[0, 74], [34, 52], [58, 60]]) parts.push(cyl(1.3, 2.4, h, 10, { color: dx ? 0xc8c4bc : 0x8a8f92, pos: [x + dx, h / 2, z + dx * 0.4] })); parts.push(part(new THREE.ConeGeometry(3, 13, 8), { color: 0xff7a1c, glow: 5, pos: [x, 80, z] })); }
    if (parts.length) this._add(merge(parts), this.far, {});
  }

  _landmarks(R, n, stage) {
    const M = R.marks, stone = { color: 0xb9a78c, rough: 0.75 }, dome = { color: 0x6d5f50, rough: 0.6 }, put = (m, parts, mat, cast) => { const o = this._add(merge(parts), mat, { cast }); o.position.set(m[0], 0, m[1]); o.rotation.y = -(m[6] ?? 0); return o; };
    const near = (m) => m && m[2] > -260 && m[2] < stage.length + 700 && Math.abs(m[3]) < 260;
    const salvo = M['Palacio Salvo'];
    if (near(salvo)) { // cuerpo macizo, torre en la esquina y remates en cúpula
      const [x, z, , , w, d, a] = salvo, c = Math.cos(a), q = Math.sin(a), at = (u, v) => [x + u * c - v * q, z + u * q + v * c], B = (u, v, y, bw, h, bd) => { const [X, Z] = at(u, v); this._block(n++, X, y, Z, -a, bw, h, bd); }, P = [];
      B(0, 0, 0, w, 42, d); B(0, 0, 41, w * 0.86, 9, d * 0.82); // la torre va del lado de la plaza
      const tw = 17, side = [-1, 1].map((k) => [k, Math.hypot(...at(k * (w / 2 - tw / 2), 0).map((e, i) => e - this.path.toWorld(20, 0, 0, new THREE.Vector3()).toArray()[i * 2]))]).sort((e, f) => e[1] - f[1])[0][0], tu = side * (w / 2 - tw / 2); B(tu, 0, 41, tw, 34, tw);
      const turret = (u, v, y, r, h) => P.push(cyl(r, r, h, 14, { ...stone, pos: [u, y + h / 2, v] }), cyl(r * 1.18, r * 1.18, 0.7, 14, { ...stone, pos: [u, y + h, v] }), part(new THREE.SphereGeometry(r * 1.05, 14, 8, 0, 6.3, 0, 1.6), { ...dome, scale: [1, 1.5, 1], pos: [u, y + h, v] }), cyl(0.08, 0.25, r * 1.7, 6, { ...dome, pos: [u, y + h + r * 2.2, v] }));
      for (const i of [-1, 1]) for (const j of [-1, 1]) { turret(tu + (i * tw) / 2, (j * tw) / 2, 58, 2.3, 17); turret((i * w) / 2 - i * 2, (j * d) / 2 - j * 2, 38, 2.6, 13); }
      turret(tu, 0, 74, 6.2, 9); turret(tu, 0, 87, 3.2, 6); for (const y of [12, 24, 41.5]) P.push(box(w + 1, 0.7, d + 1, { ...stone, pos: [0, y, 0] })); put(salvo, P, this.pbr);
    }
    const ob = M.Obelisco;
    if (near(ob)) { const g = { color: 0xb08d7c, rough: 0.55 }, P = [cyl(1.35, 2.6, 38, 3, { ...g, pos: [0, 21, 0] }), part(new THREE.ConeGeometry(1.35, 3, 3), { ...g, pos: [0, 41.5, 0] }), cyl(5, 5.6, 2.4, 6, { ...g, pos: [0, 1.2, 0] }), cyl(9, 9, 0.7, 6, { color: 0x8d8a84, pos: [0, 0.35, 0] })]; for (const k of [0, 1, 2]) { const a = (k * Math.PI * 2) / 3; P.push(cyl(0.45, 0.8, 4.6, 10, { color: 0x3c5148, rough: 0.4, metal: 0.6, pos: [Math.sin(a) * 4.6, 4.6, Math.cos(a) * 4.6] }), part(new THREE.SphereGeometry(0.48, 12, 10), { color: 0x3c5148, rough: 0.4, metal: 0.6, pos: [Math.sin(a) * 4.6, 7.2, Math.cos(a) * 4.6] })); } put(ob, P, this.pbr); }
    const pl = M['Palacio Legislativo'];
    if (pl && Math.abs(pl[3]) < 2100) { // basamento, columnatas y linterna central
      const c = { color: 0xcfc4ae, rough: 0.6 }, dk = { color: 0x4a443b, rough: 0.8 }, w = pl[4], d = pl[5], P = [box(w + 8, 3, d + 8, { ...c, pos: [0, 1.5, 0] }), box(w - 8, 21, d - 8, { ...dk, pos: [0, 13.5, 0] }), box(w, 4.5, d, { ...c, pos: [0, 5, 0] }), box(w, 4, d, { ...c, pos: [0, 24, 0] }), box(w * 0.5, 4, d * 0.6, { ...c, pos: [0, 28, 0] })];
      for (const [len, off, r] of [[w, d / 2 - 2, 0], [w, 2 - d / 2, 0], [d, w / 2 - 2, 1], [d, 2 - w / 2, 1]]) for (let i = 0; i <= 14; i++) { const u = (i / 14 - 0.5) * (len - 6); P.push(cyl(0.95, 1.1, 15, 10, { ...c, pos: r ? [off, 14.6, u] : [u, 14.6, off] })); }
      P.push(box(20, 13, 20, { ...c, pos: [0, 35, 0] }), box(15, 8, 15, { ...dk, pos: [0, 45, 0] }), box(17, 1.5, 17, { ...c, pos: [0, 49.5, 0] }), part(new THREE.ConeGeometry(10, 5, 4), { ...c, rot: [0, Math.PI / 4, 0], pos: [0, 52.5, 0] })); for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if (i || j) P.push(cyl(0.7, 0.8, 8, 8, { ...c, pos: [i * 7.6, 45, j * 7.6] })); put(pl, P, near(pl) ? this.pbr : this.far);
    }
    const an = M['Edificio Joaquín Torres García'];
    if (an && Math.abs(an[3]) < 2800) { // torre de Antel: vela de vidrio de 158 m
      const s = new THREE.Shape([[-19, 0], [19, 0], [19, 60], [15, 110], [4, 150], [-2, 158], [-14, 128], [-19, 80]].map(([x, y]) => new THREE.Vector2(x, y))), P = [part(new THREE.ExtrudeGeometry(s, { depth: 24, bevelEnabled: false }), { color: 0x5f7f93, rough: 0.2, pos: [0, 0, -12] }), box(5, 128, 27, { color: 0xd6d4cc, pos: [-19, 64, 0] })]; for (let y = 8; y < 146; y += 8) P.push(box(37 - Math.max(0, y - 60) * 0.26, 0.9, 24.6, { color: 0xaebfc8, pos: [Math.max(0, y - 90) * -0.05, y, 0] })); P.push(cyl(0.3, 0.6, 20, 6, { color: 0xc0c0c0, pos: [-3, 166, 0] })); put(an, P, this.far);
    }
    const f = M['Fortaleza General Artigas'];
    if (f && Math.abs(f[3]) < 3200) { // el Cerro con la Fortaleza y su faro. Mide 134 m; se exagera a 190 para que asome sobre las casas
      const N = 64, K = 22, pos = [], col = [], mat = [], H = (r) => 190 * Math.pow(Math.max(0, 1 - r), 1.35), v = (i, j) => { const r = j / K, a = (i / N) * 6.2832, k = 1 + 0.14 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7), R0 = 820 * k * r; return [Math.cos(a) * R0, H(r) + Math.sin(a * 9 + j) * 1.6 * r * (1 - r) * 4 - 1, Math.sin(a) * R0]; };
      for (let i = 0; i < N; i++) for (let j = 0; j < K; j++) { const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1); for (const t of [[a, b, c], [b, d, c]]) for (const q of t) { pos.push(...q); const g = hash(i * 31 + j, 7) * 0.05, low = j > K * 0.62 && hash(i * 7 + j * 13, 9) < 0.55; _c.set(low ? 0x8d8172 : 0x4c5a30); col.push(_c.r + g, _c.g + g, _c.b + g); mat.push(1, 0, 0); } }
      const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', pos], ['color', col], ['aMat', mat]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3)); g.computeVertexNormals(); const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) if (nn.getY(i) < 0) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i)); this.far.side = THREE.DoubleSide;
      const h = this._add(g, this.far); h.position.set(f[0], 0, f[1]); const w = { color: 0xe6e0d2 }; put(f, [box(54, 9, 54, { ...w, pos: [0, 191, 0] }), box(30, 5, 30, { ...w, pos: [0, 197, 0] }), cyl(3.4, 4, 13, 14, { ...w, pos: [0, 205, 0] }), cyl(2.4, 2.4, 3, 12, { color: 0xffe9b0, glow: 1.5, pos: [0, 213, 0] }), part(new THREE.ConeGeometry(3, 2.6, 12), { color: 0x8a2f24, pos: [0, 215.6, 0] })], this.far);
    }
    return n;
  }

  /** Nombre de la próxima esquina. */
  corner(id, s) { const n = realStage(id).names; let r = ''; for (const [at, name] of n) if (at > s - 8) { if (at - s < 260) r = name; break; } return r; }
  setLook() {}
  update(cam, time) { if (!this.group.visible) return; this.time.value = time % 900; this.plain.position.x = cam.x; this.plain.position.z = cam.z; }
}
