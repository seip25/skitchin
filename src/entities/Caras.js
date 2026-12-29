import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rod } from '../utils/geometry.js';
import { hash } from '../utils/math.js';
import { REGION } from './CharacterRig.js';

/*
 * Caras de los rivales. Todos comparten el cuerpo del .glb; acá a cada uno se le cambian los rasgos (mandíbula, nariz, pómulos,
 * labios, cejas), el físico, y se le suman barba, pelo, antiparras o tapabocas. Todo queda fundido en la misma malla: no agrega
 * llamadas de dibujo. Medidas en metros sobre la pose de reposo: ojos en y 1.645, punta de la nariz 1.597, boca 1.56, mentón 1.52.
 */
const A_Z = (z) => z + 0.06; // la nuca queda más tapada que la garganta
const G = (v, c, w) => Math.exp(-(((v - c) / w) ** 2)), sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const R = REGION, HEAD = 3, CHEST = 2; // índices de hueso

/** lentes: 'visor' (los del modelo) | 'nada' | 'redondos' | 'antiparras'. barba: { alto, bigote, chiva, patilla } en mm de espesor. */
export const CARAS = {
  KUERVO: { ancho: -0.05, mandibula: -0.04, largo: 0.006, nariz: 0.8, puente: 0.9, pomulo: 0.9, cejas: 1.15, lentes: 'nada', tapa: R.glove, pelo: 'lacio' },
  VOLTIA: { ancho: -0.06, mandibula: -0.12, menton: 0.1, nariz: -0.7, narizAncho: -0.12, labios: 0.7, pomulo: 0.5, cejas: 0.62, cuello: -0.1, flaco: -0.004, lentes: 'visor', pelo: 'carre' },
  MALDITA: { ancho: -0.03, mandibula: -0.09, nariz: -0.3, narizAncho: 0.16, labios: 1, pomulo: 0.8, cejas: 0.7, cuello: -0.1, flaco: -0.003, lentes: 'nada', pintura: 'guerra', boca: [0.75, 0.16, 0.22], pelo: 'trenzas' },
  TURBINA: { ancho: 0.03, mandibula: 0.12, menton: 0.8, nariz: 0.5, puente: 0.6, cejas: 1.25, cuello: 0.1, flaco: 0.004, lentes: 'antiparras', sombra: 0.55 },
  ROXX: { ancho: 0, mandibula: -0.08, menton: 0.2, nariz: -0.5, labios: 0.8, pomulo: 0.3, cejas: 0.75, cuello: -0.08, lentes: 'visor', pelo: 'rulos', pecas: true },
  'BÚFALO': { ancho: 0.1, mandibula: 0.17, menton: 0.5, nariz: 0.6, narizAncho: 0.4, cejas: 1.5, cuello: 0.24, flaco: 0.011, lentes: 'nada', barba: { alto: 1.614, espesor: 0.013, bigote: 1 }, casco: 'cuernos' },
  REPARTO: { ancho: 0.05, mandibula: 0.02, menton: -0.4, nariz: 1, narizAncho: 0.22, puente: 0.3, cejas: 1.35, cuello: 0.08, flaco: 0.003, lentes: 'redondos', sombra: 0.3, barba: { alto: 0, espesor: 0.009, bigote: 1 } },
  SKARLET: { ancho: -0.05, mandibula: -0.14, menton: 0.3, nariz: -0.8, narizAncho: -0.02, labios: 1.1, pomulo: 1, cejas: 0.6, cuello: -0.12, flaco: -0.005, lentes: 'nada', boca: [0.95, 0.12, 0.3], pelo: 'cola' },
  'TÓXICO': { ancho: -0.07, mandibula: -0.02, menton: 1, largo: 0.009, nariz: 0.3, puente: 1.2, pomulo: 1.2, cejas: 1, flaco: -0.003, lentes: 'antiparras', barba: { alto: 0, espesor: 0.012, chiva: 1 }, casco: 'cresta' },
};

/** Mueve un punto de la cabeza según los rasgos. */
function rasgo(c, r, x, y, z, o) {
  const h = sm(1.485, 1.525, y) * (1 - sm(1.66, 1.71, y)), f = sm(-0.03, -0.1, z), a = Math.abs(x), wn = G(x, 0, 0.021) * G(y, 1.6, 0.022) * sm(-0.13, -0.15, z);
  let X = x * (1 + (c.ancho ?? 0) * h + (c.mandibula ?? 0) * G(y, 1.545, 0.03) * h + (c.narizAncho ?? 0) * wn + (c.cuello ?? 0) * G(y, 1.5, 0.028)), Y = y, Z = z;
  Z -= (c.nariz ?? 0) * 0.007 * wn + (c.puente ?? 0) * 0.005 * G(x, 0, 0.011) * G(y, 1.622, 0.013) * f + (c.labios ?? 0) * 0.0032 * G(x, 0, 0.021) * G(y, 1.561, 0.011) * f + (c.menton ?? 0) * 0.007 * G(x, 0, 0.03) * G(y, 1.526, 0.016) * f;
  Y -= (c.nariz ?? 0) * 0.002 * wn + (c.largo ?? 0) * sm(1.6, 1.53, y) * sm(1.48, 1.52, y) * f;
  const p = (c.pomulo ?? 0) * G(a, 0.052, 0.018) * G(y, 1.607, 0.014) * f; X += Math.sign(x) * 0.0045 * p; Z -= 0.003 * p;
  const q = (c.pomulo ?? 0) * G(a, 0.048, 0.016) * G(y, 1.565, 0.016) * f; X -= Math.sign(x) * 0.004 * q; // mejilla hundida bajo el pómulo
  if (r === R.hair && y < 1.672 && z < -0.09) Y = 1.6555 + (Y - 1.6555) * (c.cejas ?? 1);
  o[0] = X; o[1] = Y; o[2] = Z;
}

/** Cuánta barba hay en un punto (0..1). */
function vello(b, x, y, z) {
  const a = Math.abs(x), labio = 1 - sm(0.8, 1.25, Math.hypot(a / 0.027, (y - 1.5605) / 0.0085)); let k = 0;
  if (b.alto) k = sm(-0.005, 0.006, 1.572 + (b.alto - 1.572) * sm(0.035, 0.066, a) - y) * sm(1.496, 1.512, y) * sm(0.0, -0.025, z);
  if (b.chiva) k = Math.max(k, (1 - sm(0.017, 0.027, a)) * sm(1.552, 1.546, y) * sm(1.5, 1.512, y) * sm(-0.08, -0.1, z));
  if (b.bigote) k = Math.max(k, sm(0.038, 0.03, a) * sm(1.5665, 1.5705, y + a * 0.22) * sm(1.587, 1.581, y + a * 0.25) * sm(-0.09, -0.11, z));
  return k * (1 - labio);
}

// ------------------------------------------------------------------ piezas nuevas, con los mismos atributos que el cuerpo
/** v: [{ p, n, w }] w: peso hacia el pecho (el resto sigue a la cabeza). mat: [rugosidad, metal]. */
function pieza(pos, nor, idx, region, { luz = 1, mat = [0.55, 0], pecho = null } = {}) {
  const n = pos.length / 3, g = new THREE.BufferGeometry(), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), ao = new Float32Array(n * 3), mt = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const w = pecho ? pecho[i] : 0, l = typeof luz === 'number' ? luz : luz[i]; si[i * 4] = HEAD; si[i * 4 + 1] = CHEST; sw[i * 4] = 1 - w; sw[i * 4 + 1] = w; ao.fill(l, i * 3, i * 3 + 3); mt[i * 3] = mat[0]; mt[i * 3 + 1] = mat[1]; }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3)); g.setAttribute('region', new THREE.BufferAttribute(new Float32Array(n).fill(region), 1));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setAttribute('aAO', new THREE.BufferAttribute(ao, 3)); g.setAttribute('aMat', new THREE.BufferAttribute(mt, 3)); g.setIndex(idx); return g;
}
const solido = (geo, region, pos, rot, mat, luz) => { const g = geo.index ? geo : geo.setIndex([...Array(geo.attributes.position.count).keys()]); if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot))); g.translate(...pos); return pieza(g.attributes.position.array, g.attributes.normal.array, [...g.index.array], region, { mat, luz }); };

/** Mechones: tubos chatos que se afinan en la punta. Los de abajo acompañan un poco al pecho, así el pelo no queda duro. */
function mechones(list, lod) {
  const lados = [6, 4, 3][lod], pos = [], nor = [], idx = [], luz = [], pecho = [], P = new THREE.Vector3(), T = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1), alt = new THREE.Vector3(1, 0, 0);
  for (const m of list) {
    const seg = (m.seg ?? [9, 6, 4])[lod], c = new THREE.CatmullRomCurve3(m.p.map((q) => new THREE.Vector3(...q))), base = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg; c.getPoint(t, P); c.getTangent(t, T); A.crossVectors(T, Math.abs(T.z) > 0.92 ? alt : up).normalize(); B.crossVectors(A, T).normalize(); if (m.gira) { const g = m.gira, ca = Math.cos(g), sa = Math.sin(g), Ax = A.clone(); A.multiplyScalar(ca).addScaledVector(B, sa); B.multiplyScalar(ca).addScaledVector(Ax, -sa); }
      const r = m.r * (m.perfil ? m.perfil(t) : (0.75 + 0.35 * Math.sin(Math.PI * Math.min(1, t * 1.3))) * (1 - 0.82 * t ** 3));
      for (let k = 0; k < lados; k++) { const a = (k / lados) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), ch = m.chato ?? 0.6, nx = A.x * ca * ch + B.x * sa, ny = A.y * ca * ch + B.y * sa, nz = A.z * ca * ch + B.z * sa, l = Math.hypot(nx, ny, nz); pos.push(P.x + (A.x * ca + B.x * sa * ch) * r, P.y + (A.y * ca + B.y * sa * ch) * r, P.z + (A.z * ca + B.z * sa * ch) * r); nor.push(nx / l, ny / l, nz / l); luz.push(m.luz * (0.72 + 0.4 * t)); pecho.push((m.blando ?? 0.5) * sm(1.56, 1.36, P.y)); }
    }
    for (let i = 0; i < seg; i++) for (let k = 0; k < lados; k++) { const a = base + i * lados + k, b = base + i * lados + ((k + 1) % lados), d = a + lados, e = b + lados; idx.push(a, d, b, b, d, e); }
  }
  return pieza(pos, nor, idx, R.hair, { luz, pecho, mat: [0.5, 0] });
}

const h = (i, k) => hash(i, 500 + k), j = (i, k, a) => (h(i, k) - 0.5) * 2 * a;
/** Nuca: el pelo sale de abajo del borde del casco. a: ángulo alrededor de la cabeza (0 atrás, ±π/2 las orejas). */
const nuca = (a, y = 1.602, k = 1) => [Math.sin(a) * 0.087 * k, y, 0.002 + Math.cos(a) * 0.072 * k];
const PELOS = {
  lacio(lod) { const n = [44, 26, 13][lod], out = []; for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n - 0.5) * 3.3, L = 0.21 + h(i, 1) * 0.05, s = Math.sin(a), c = Math.max(0, Math.cos(a)), fuera = 1 + j(i, 2, 0.05); out.push({ p: [nuca(a, 1.612, 0.97), nuca(a + j(i, 3, 0.05), 1.555, 1.03 * fuera), [s * 0.108 * fuera, 1.5, 0.018 + c * 0.095 * fuera], [s * 0.125 + j(i, 4, 0.01), 1.61 - L, 0.02 + c * 0.125 + j(i, 5, 0.012)]], r: 0.0125 * [1, 1.4, 2.2][lod], chato: 0.42, luz: 0.75 + h(i, 6) * 0.5 }); } return out; },
  carre(lod) { const n = [40, 24, 12][lod], out = []; for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n - 0.5) * 3.7, s = Math.sin(a), c = Math.cos(a), L = 0.092 + 0.02 * (1 - Math.max(0, c)) + h(i, 1) * 0.01; out.push({ p: [nuca(a, 1.612, 0.97), nuca(a, 1.572, 1.13), [s * 0.103, 1.54, 0.006 + c * 0.085], [s * 0.086 + j(i, 2, 0.004), 1.612 - L, 0.004 + c * 0.066]], r: 0.0125 * [1, 1.4, 2.2][lod], chato: 0.42, luz: 0.8 + h(i, 6) * 0.45, blando: 0 }); } return out; },
  cola(lod) { const n = [26, 14, 7][lod], out = []; for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 * 3.1, e = 0.35 + h(i, 1) * 0.65, x = Math.cos(a) * e, y = Math.sin(a) * e; out.push({ p: [[x * 0.012, 1.585 + y * 0.012, 0.078], [x * 0.026, 1.572 + y * 0.018, 0.125], [x * 0.04, 1.51 + y * 0.02, 0.162 + y * 0.022], [x * 0.036, 1.42, 0.17 + y * 0.022], [x * 0.016 + j(i, 3, 0.012), 1.345 - h(i, 4) * 0.04, 0.158 + y * 0.012]], r: 0.0115 * [1, 1.4, 2][lod], luz: 0.75 + h(i, 6) * 0.5, blando: 0.45 }); } return out.concat(base(lod)); },
  trenzas(lod) { const out = base(lod); for (const s of [-1, 1]) for (let c = 0; c < 3; c++) { const N = 13, p = []; for (let i = 0; i <= N; i++) { const t = i / N, f = t * 15 + (c * Math.PI * 2) / 3, g = 0.0095 * (1 - t * 0.35); p.push([s * (0.088 + 0.034 * Math.sin(t * 2.2)) + Math.sin(f) * g, 1.6 - t * 0.27, 0.02 - 0.15 * sm(0.1, 0.75, t) + Math.sin(f * 2) * g * 0.55]); } out.push({ p, r: 0.0112, chato: 0.85, luz: 1 + c * 0.35, blando: 0.75, seg: [44, 26, 12], perfil: (t) => 1 - 0.45 * t ** 4 }); } return out; },
  rulos(lod) { const n = [62, 34, 16][lod], out = []; for (let i = 0; i < n; i++) { const a = (((i * 0.618) % 1) - 0.5) * 3.9, s = Math.sin(a), c = Math.cos(a), y0 = 1.612 - h(i, 1) * 0.03, L = 0.075 + h(i, 2) * 0.075, sal = 1.05 + h(i, 3) * 0.22, p = []; for (let k = 0; k <= 6; k++) { const t = k / 6, f = t * 9 + i, rr = 0.011 * t ** 0.5; p.push([s * 0.09 * (1 + (sal - 1) * Math.sin(t * 2.2)) + Math.cos(f) * rr, y0 - L * t, 0.004 + c * 0.078 * (1 + (sal - 1) * 1.5 * Math.sin(t * 2.2)) + Math.sin(f) * rr]); } out.push({ p, r: 0.0088 * [1, 1.45, 2.4][lod], chato: 0.8, luz: 0.7 + h(i, 6) * 0.55, blando: 0.15 }); } return out; },
};
/** Pelo tirante hacia atrás, el que asoma cuando está atado. */
const base = (lod) => { const n = [22, 14, 8][lod]; return Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n - 0.5) * 3.1; return { p: [nuca(a, 1.615, 0.96), nuca(a * 0.96, 1.596, 0.985), nuca(a * 0.9, 1.576, 0.965)], r: 0.0115 * [1, 1.4, 2][lod], chato: 0.35, luz: 0.7 + h(i, 6) * 0.35, blando: 0 }; }); };

const ACCESORIOS = {
  redondos() { const out = []; for (const s of [-1, 1]) out.push(solido(new THREE.TorusGeometry(0.0215, 0.0019, 8, 28), R.metal, [s * 0.0335, 1.641, -0.1535], [0, s * -0.2, 0], [0.25, 1]), solido(rod([s * 0.0545, 1.645, -0.1485], [s * 0.094, 1.648, -0.03], 0.0015, {}, 6), R.metal, [0, 0, 0], null, [0.25, 1])); out.push(solido(new THREE.TorusGeometry(0.0105, 0.0018, 6, 12, Math.PI), R.metal, [0, 1.642, -0.1565], null, [0.25, 1])); return out; },
  /** Antiparras de esquí o de moto: marco de goma, vidrio espejado y la cinta alrededor del casco. */
  antiparras() {
    const placa = (e, alto, region, mat, luz) => { const pos = [], idx = [], N = 28, M = 7; for (let i = 0; i <= N; i++) for (let k = 0; k <= M; k++) { const u = (i / N) * 2 - 1, v = (k / M) * 2 - 1, a = u * 1.28, naso = Math.exp(-((u / 0.17) ** 2)) * (v < 0 ? 0.42 : 0), al = alto * (1 - 0.32 * Math.abs(u) ** 4), b = (1 - v ** 4) * (1 - Math.abs(u) ** 9); pos.push(Math.sin(a) * (0.083 + e * b), 1.643 + v * al * (1 - naso), -0.052 - Math.cos(a) * (0.096 + e * b) - (region === R.visor ? 0.004 * b : 0)); if (i < N && k < M) { const q = i * (M + 1) + k; idx.push(q, q + M + 1, q + 1, q + 1, q + M + 1, q + M + 2); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); const n = g.attributes.normal; if (n.getZ(Math.floor(n.count / 2)) > 0) for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return pieza(g.attributes.position.array, n.array, idx, region, { mat, luz }); };
    return [placa(0.012, 0.0315, R.accent, [0.6, 0], 0.9), placa(0.0165, 0.0245, R.visor, [0.08, 0.6], 1.3)];
  },
  cuernos() { const out = []; for (const s of [-1, 1]) { const N = 10, L = 9, pos = [], nor = [], idx = [], luz = []; for (let i = 0; i <= N; i++) { const t = i / N, a = t * 1.75, cx = s * (0.088 + Math.sin(a) * 0.058), cy = 1.7 + (1 - Math.cos(a)) * 0.062, r = 0.0215 * (1 - t * 0.93) * (1 + 0.05 * Math.sin(t * 34)), tx = Math.cos(a), ty = Math.sin(a); for (let k = 0; k < L; k++) { const b = (k / L) * 6.283, u = Math.cos(b), w = Math.sin(b), nx = -s * ty * u, ny = tx * u; pos.push(cx + nx * r, cy + ny * r, -0.045 + w * r - t * 0.02); nor.push(nx, ny, w); luz.push(t < 0.7 ? 1.9 : 1.9 - (t - 0.7) * 5); if (i < N) { const q = i * L, k2 = (k + 1) % L; idx.push(q + k, q + L + k, q + k2, q + k2, q + L + k, q + L + k2); } } } out.push(pieza(pos, nor, idx, R.raw, { luz: luz.map((l) => l * 0.42), mat: [0.42, 0] })); } return out; },
  cresta() { return Array.from({ length: 9 }, (_, i) => { const a = -0.95 + i * 0.27, c = [0, 1.69 + Math.cos(a) * 0.088, -0.038 + Math.sin(a) * 0.125], g = new THREE.ConeGeometry(0.015, 0.062 + 0.012 * Math.sin(i * 0.4), 9, 3); g.scale(0.55, 1, 1.25); g.translate(0, 0.02, 0); return solido(g, R.accent, c, [a, 0, 0], [0.45, 0]); }); },
};

const hechas = new WeakMap();
/** Cuerpo con la cara de `nombre`. Conserva los atributos del original, así dress() y las versiones livianas siguen igual. */
export function conCara(geo, nombre, lod = 0) {
  const c = CARAS[nombre]; if (!c || !geo.index || geo.attributes.aAO?.itemSize !== 3) return geo; if (!hechas.has(geo)) hechas.set(geo, {}); const memo = hechas.get(geo); if (memo[nombre]) return memo[nombre];
  const A = geo.attributes, n = A.position.count, P = A.position.array.slice(), N = A.normal.array.slice(), C = A.aAO.array.slice(), M = A.aMat.array.slice(), reg = A.region, o = [0, 0, 0], t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), nn = new THREE.Vector3(), q = new THREE.Vector3(), e = 0.0015;
  for (let i = 0; i < n; i++) {
    const r = reg.getX(i), x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; nn.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]);
    if (r === R.jacket || r === R.pants) { const g = (c.flaco ?? 0) * (r === R.jacket ? 0.35 + 0.65 * sm(0.17, 0.24, Math.abs(x)) : 0.7) * sm(0.86, 0.95, r === R.jacket ? y + Math.abs(x) * 0.3 : 1) * (y > 1.47 ? 0.3 : 1); P[i * 3] += nn.x * g; P[i * 3 + 1] += nn.y * g; P[i * 3 + 2] += nn.z * g; continue; }
    if (y < 1.45 || Math.abs(x) > 0.13) continue;
    const d = (v) => { rasgo(c, r, v.x, v.y, v.z, o); return new THREE.Vector3(...o); }; q.set(x, y, z); const p0 = d(q); t1.set(-nn.y, nn.x, 0); if (t1.lengthSq() < 0.01) t1.set(0, -nn.z, nn.y); t1.normalize(); t2.crossVectors(nn, t1);
    const u = d(q.clone().addScaledVector(t1, e)).sub(p0), v = d(q.clone().addScaledVector(t2, e)).sub(p0); u.cross(v); if (u.dot(nn) < 0) u.negate(); u.normalize(); p0.toArray(P, i * 3); u.toArray(N, i * 3);
    if (r !== R.skin) continue;
    const tinte = (R0, G0, B0, k) => { C[i * 3] *= 1 + (R0 - 1) * k; C[i * 3 + 1] *= 1 + (G0 - 1) * k; C[i * 3 + 2] *= 1 + (B0 - 1) * k; };
    if (c.boca) { const k = 1 - sm(0.75, 1.15, Math.hypot(x / 0.027, (y - 1.561) / 0.0095)); if (z < -0.11 && k > 0) { tinte(c.boca[0] * 1.5, c.boca[1] * 1.5, c.boca[2] * 1.5, k); M[i * 3] = M[i * 3] * (1 - k) + 0.3 * k; } }
    if (c.sombra && z < 0) tinte(0.5, 0.54, 0.6, c.sombra * vello({ alto: 1.612, bigote: 1 }, x, y, z)); // barba de dos días
    if (c.pintura === 'guerra' && z < -0.09) tinte(0.08, 0.07, 0.09, 0.92 * G(y, 1.643, 0.0125) * sm(0.074, 0.062, Math.abs(x)));
    if (c.pecas && z < -0.09 && hash(i, 77) < 0.45) tinte(0.68, 0.55, 0.45, 0.75 * G(y, 1.606, 0.013));
  }
  const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(A)) g.setAttribute(k, a); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('aAO', new THREE.BufferAttribute(C, 3)); g.setAttribute('aMat', new THREE.BufferAttribute(M, 3));
  // Triángulos que se quedan (sin los lentes del modelo, si usa otros) y los de piel que sirven de molde para barba y tapabocas.
  const I = geo.index.array, keep = [], piel = []; for (let i = 0; i < I.length; i += 3) { const a = I[i], r = reg.getX(a), y = A.position.getY(a); if (c.lentes !== 'visor' && (r === R.visor || (r === R.accent && y > 1.6 && y < 1.68))) continue; keep.push(I[i], I[i + 1], I[i + 2]); if (r === R.skin && y > 1.46 && y < 1.64 && A.position.getZ(a) < 0.03) piel.push(I[i], I[i + 1], I[i + 2]); }
  g.setIndex(keep); const partes = [g];
  /** Cáscara sobre la piel: el espesor baja a menos de cero en el borde y ahí se mete bajo la cara, sin dientes. */
  const cascara = (mascara, espesor, region, mat, luz) => {
    const pos = [], nor = [], idx = [], L = [], O = A.position; let tri = []; for (let i = 0; i < piel.length; i += 3) tri.push([0, 1, 2].map((k) => { const v = piel[i + k]; return [O.getX(v), O.getY(v), O.getZ(v), P[v * 3], P[v * 3 + 1], P[v * 3 + 2], N[v * 3], N[v * 3 + 1], N[v * 3 + 2]]; }));
    const mk = (v) => mascara(v[0], v[1], v[2]), toca = (t, m = 0.02) => { const [a, b, d] = t; return Math.max(mk(a), mk(b), mk(d), mk(a.map((v, k) => (v + b[k] + d[k]) / 3)), mk(a.map((v, k) => (v + b[k]) / 2)), mk(b.map((v, k) => (v + d[k]) / 2)), mk(a.map((v, k) => (v + d[k]) / 2))) > m; };
    for (let s = 0; s < Math.max(0, (region === R.hair ? 2 : 1) - lod); s++) { tri = tri.filter((t) => toca(t)); const m = (a, b) => a.map((v, k) => (v + b[k]) / 2); tri = tri.flatMap(([a, b, d]) => { const ab = m(a, b), bd = m(b, d), da = m(d, a); return [[a, ab, da], [ab, b, bd], [da, bd, d], [ab, bd, da]]; }); }
    const visto = new Map(), alta = (v) => { const key = v.slice(0, 3).map((x) => Math.round(x * 2e5)).join(); if (visto.has(key)) return visto.get(key); const k = mascara(v[0], v[1], v[2]), l = Math.hypot(v[6], v[7], v[8]) || 1, i = pos.length / 3, d = (k - 0.22) * espesor * (1 + (region === R.hair ? 0.35 * (hash(i, 91) - 0.5) : 0)); pos.push(v[3] + (v[6] / l) * d, v[4] + (v[7] / l) * d - (region === R.hair ? 0.25 * d : 0), v[5] + (v[8] / l) * d); nor.push(v[6] / l, v[7] / l, v[8] / l); L.push(luz * (region === R.hair ? 0.7 + 0.6 * hash(i, 92) : 1)); visto.set(key, i); return i; };
    for (const t of tri) if (Math.max(...t.map(mk)) > 0.02) idx.push(...t.map(alta)); if (!idx.length) return; const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); ng.setIndex(idx); ng.computeVertexNormals(); const nv = ng.attributes.normal; for (let i = 0; i < nv.count; i++) if (nv.getX(i) * nor[i * 3] + nv.getY(i) * nor[i * 3 + 1] + nv.getZ(i) * nor[i * 3 + 2] < 0) nv.setXYZ(i, -nv.getX(i), -nv.getY(i), -nv.getZ(i)); partes.push(pieza(pos, nv.array, idx, region, { luz: L, mat }));
  };
  if (c.barba) cascara((x, y, z) => vello(c.barba, x, y, z), c.barba.espesor, R.hair, [0.7, 0], 0.95);
  if (c.tapa !== undefined) cascara((x, y, z) => sm(1.624, 1.614, y + Math.abs(x) * 0.12) * sm(1.494, 1.512, y + 0.25 * Math.max(0, A_Z(z))), 0.0075, c.tapa, [0.9, 0], 1.25);
  if (c.pelo) partes.push(mechones(PELOS[c.pelo](lod), lod));
  if (ACCESORIOS[c.lentes]) partes.push(...ACCESORIOS[c.lentes]()); if (c.casco) partes.push(...ACCESORIOS[c.casco]());
  const orden = Object.keys(g.attributes); for (const x of partes) for (const k of Object.keys(x.attributes)) if (!orden.includes(k)) x.deleteAttribute(k);
  return (memo[nombre] = mergeGeometries(partes, false));
}
