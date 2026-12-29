import * as THREE from 'three';
import { fbm, lerp } from '../utils/math.js';
import { rbox, tube, vertexPBR } from '../utils/geometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SURF } from '../world/shaders/surface.glsl.js';

/*
 * Personaje procedural: el cuerpo es un campo de distancia (SDF) con uniones suaves y arrugas de tela,
 * poligonizado con Surface Nets y ligado a un esqueleto plano de 16 huesos. La animación es por
 * IK (caderas, manos y pies como objetivos), así una misma malla patina, maneja una moto o cuelga de un auto.
 * Unidades en metros, mira a -Z, derecha = +X.
 */

// ------------------------------------------------------------------ SDF
const V = (x, y, z) => [x, y, z];
export function cone(p, a, b, ra, rb) { // cápsula con radio interpolado
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}
export const ell = (p, c, r) => { const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2], k = Math.hypot(x, y, z); return (k - 1) * Math.min(r[0], r[1], r[2]) * (0.6 + 0.4 * k); };
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const rb3 = (p, c, h, r) => { const x = Math.abs(p[0] - c[0]) - h[0] + r, y = Math.abs(p[1] - c[1]) - h[1] + r, z = Math.abs(p[2] - c[2]) - h[2] + r; return Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0) - r; };

/** Surface Nets: malla suave con normales tomadas del gradiente del campo. */
export function polygonize(sdf, min, max, cell) {
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / cell) + 1), [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz), at = (x, y, z) => x + nx * (y + ny * z);
  const p = [0, 0, 0];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { p[0] = min[0] + x * cell; p[1] = min[1] + y * cell; p[2] = min[2] + z * cell; F[at(x, y, z)] = sdf(p); }
  const vid = new Int32Array(F.length).fill(-1), pos = [], idx = [];
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let mask = 0; const d = [];
    for (let i = 0; i < 8; i++) { const v = F[at(x + (i & 1), y + ((i >> 1) & 1), z + (i >> 2))]; d.push(v); if (v < 0) mask |= 1 << i; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, c = 0;
    for (let i = 0; i < 8; i++) for (const b of [1, 2, 4]) { const j = i | b; if (j === i || (d[i] < 0) === (d[j] < 0)) continue; const t = d[i] / (d[i] - d[j]); sx += (i & 1) + (b === 1 ? t : 0); sy += ((i >> 1) & 1) + (b === 2 ? t : 0); sz += (i >> 2) + (b === 4 ? t : 0); c++; }
    vid[at(x, y, z)] = pos.length / 3; pos.push(min[0] + (x + sx / c) * cell, min[1] + (y + sy / c) * cell, min[2] + (z + sz / c) * cell);
  }
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; f ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c); };
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const s = F[at(x, y, z)] < 0;
    if (s !== F[at(x + 1, y, z)] < 0) quad(vid[at(x, y - 1, z - 1)], vid[at(x, y, z - 1)], vid[at(x, y, z)], vid[at(x, y - 1, z)], s);
    if (s !== F[at(x, y + 1, z)] < 0) quad(vid[at(x - 1, y, z - 1)], vid[at(x - 1, y, z)], vid[at(x, y, z)], vid[at(x, y, z - 1)], s);
    if (s !== F[at(x, y, z + 1)] < 0) quad(vid[at(x - 1, y - 1, z)], vid[at(x, y - 1, z)], vid[at(x, y, z)], vid[at(x - 1, y, z)], s);
  }
  const nor = new Float32Array(pos.length), e = cell * 0.55;
  for (let i = 0; i < pos.length; i += 3) {
    const g = [0, 1, 2].map((k) => { const a = [pos[i], pos[i + 1], pos[i + 2]], b = [...a]; a[k] += e; b[k] -= e; return sdf(a) - sdf(b); }), l = Math.hypot(...g) || 1;
    nor[i] = g[0] / l; nor[i + 1] = g[1] / l; nor[i + 2] = g[2] / l;
  }
  return { pos: new Float32Array(pos), nor, idx };
}

// ------------------------------------------------------------------ esqueleto en pose de reposo
const J = {
  hips: V(0, 0.95, 0), spine: V(0, 1.1, 0.005), chest: V(0, 1.3, 0.015), neck: V(0, 1.5, 0.01), head: V(0, 1.6, -0.01),
  shL: V(-0.19, 1.43, 0.01), elL: V(-0.35, 1.2, 0.01), wrL: V(-0.5, 0.99, 0.01), shR: V(0.19, 1.43, 0.01), elR: V(0.35, 1.2, 0.01), wrR: V(0.5, 0.99, 0.01),
  hiL: V(-0.1, 0.92, 0), knL: V(-0.13, 0.51, 0), anL: V(-0.14, 0.13, 0), hiR: V(0.1, 0.92, 0), knR: V(0.13, 0.51, 0), anR: V(0.14, 0.13, 0),
};
const BONES = ['hips', 'spine', 'chest', 'head', 'uaL', 'faL', 'haL', 'uaR', 'faR', 'haR', 'thL', 'shinL', 'ftL', 'thR', 'shinR', 'ftR'];
const SEGS = { hips: ['hips', 'spine'], spine: ['spine', 'chest'], chest: ['chest', 'neck'], head: ['neck', 'head'], uaL: ['shL', 'elL'], faL: ['elL', 'wrL'], haL: ['wrL', 'wrL'], uaR: ['shR', 'elR'], faR: ['elR', 'wrR'], haR: ['wrR', 'wrR'], thL: ['hiL', 'knL'], shinL: ['knL', 'anL'], ftL: ['anL', 'anL'], thR: ['hiR', 'knR'], shinR: ['knR', 'anR'], ftR: ['anR', 'anR'] };
const ORIGIN = { hips: 'hips', spine: 'spine', chest: 'chest', head: 'neck', uaL: 'shL', faL: 'elL', haL: 'wrL', uaR: 'shR', faR: 'elR', haR: 'wrR', thL: 'hiL', shinL: 'knL', ftL: 'anL', thR: 'hiR', shinR: 'knR', ftR: 'anR' };
const mirror = (p) => [-p[0], p[1], p[2]];

// Regiones de color; la paleta de cada corredor asigna un color a cada una.
export const REGION = { jacket: 0, pants: 1, skin: 2, glove: 3, boot: 4, helmet: 5, pack: 6, accent: 7, rubber: 8, metal: 9, visor: 10, light: 11, hair: 12, raw: 13 }; // raw: color propio del modelo (ojos)
const PBR = [[0.6, 0], [0.72, 0], [0.45, 0], [0.5, 0], [0.38, 0], [0.16, 0], [0.5, 0], [0.3, 0], [0.7, 0], [0.22, 1], [0.05, 0.3], [0.4, 0], [0.7, 0], [0.12, 0]];
const SURFACE = [SURF.cloth, SURF.cloth, SURF.skin, SURF.matte, SURF.matte, SURF.paint, SURF.cloth, SURF.paint, SURF.matte, SURF.metal, SURF.glass, SURF.matte, SURF.hair, SURF.matte];

function skinned(mesh, region, bones) {
  const count = mesh.pos.length / 3, si = new Uint16Array(count * 4), sw = new Float32Array(count * 4), ids = bones.map((b) => BONES.indexOf(b));
  for (let i = 0; i < count; i++) {
    const p = [mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]];
    const w = bones.map((b, k) => { const [a, c] = SEGS[b]; const d = a === c ? Math.hypot(p[0] - J[a][0], p[1] - J[a][1], p[2] - J[a][2]) : cone(p, J[a], J[c], 0, 0); return [ids[k], 1 / Math.pow(d + 0.012, 5)]; }).sort((x, y) => y[1] - x[1]).slice(0, 4);
    const t = w.reduce((s, x) => s + x[1], 0);
    w.forEach(([id, v], k) => { si[i * 4 + k] = id; sw[i * 4 + k] = v / t; });
  }
  return finishPart(mesh.pos, mesh.nor, region, si, sw, mesh.idx);
}
function finishPart(pos, nor, region, si, sw, idx) {
  const g = new THREE.BufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.setAttribute('region', new THREE.BufferAttribute(new Float32Array(n).fill(region), 1));
  if (idx) g.setIndex(idx); else g.setIndex([...Array(n).keys()]);
  return g;
}
/** Pieza rígida pegada a un hueso. */
function rigid(geometry, region, bone) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry, n = g.attributes.position.count, id = BONES.indexOf(bone), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = id; sw[i * 4] = 1; }
  return finishPart(new Float32Array(g.attributes.position.array), new Float32Array(g.attributes.normal.array), region, si, sw);
}

/** Pliegues de tela: crestas de ruido en diagonal, no anillos regulares. */
const wrinkle = (p, f, a) => { const u = p[0] * 9 + p[2] * 11, w = p[1] * f * 0.16; return a * (1.3 - 2.6 * Math.abs(fbm(u * 0.55 + w * 0.5, w - u * 0.35, 3)) * 1.6); };

/** footwear: 'inline' (patines), 'shoe' (zapatillas) */
export function buildCharacterGeometry({ cell = 0.016, footwear = 'inline', pack = true, helmet = true, skateParts = true } = {}) {
  const parts = [], R = REGION, armL = ['chest', 'uaL', 'faL', 'haL'], armR = ['chest', 'uaR', 'faR', 'haR'];
  // Campera con capucha
  const sleeve = (p, s) => { const m = s < 0 ? p : mirror(p); let d = cone(m, J.shL, J.elL, 0.082, 0.064); d = smin(d, cone(m, J.elL, J.wrL, 0.064, 0.046), 0.03); d = smin(d, cone(m, [-0.488, 1.008, 0.01], [-0.5, 0.992, 0.01], 0.052, 0.052), 0.012); return d; };
  const jacket = (p) => {
    let d = cone(p, [0, 1.0, 0.005], [0, 1.12, 0], 0.155, 0.142);
    d = smin(d, ell(p, [0, 1.32, 0.008], [0.21, 0.2, 0.138]), 0.12);
    d = smin(d, cone(p, [-0.16, 1.43, 0.012], [0.16, 1.43, 0.012], 0.078, 0.078), 0.08);
    d = smin(d, cone(p, [0, 0.935, 0.004], [0, 0.955, 0.004], 0.158, 0.158), 0.02); // elástico
    d = smin(d, smin(sleeve(p, -1), sleeve(p, 1), 0.01), 0.05);
    d = smin(d, ell(p, [0, 1.475, 0.092], [0.125, 0.085, 0.075]), 0.035); // capucha caída
    d = smin(d, cone(p, [-0.05, 1.5, -0.045], [0.05, 1.5, -0.045], 0.045, 0.045), 0.04);
    const elbow = Math.exp(-Math.pow((Math.abs(p[0]) - 0.35) / 0.09, 2)), waist = Math.exp(-Math.pow((p[1] - 1.03) / 0.07, 2));
    return Math.max(d + wrinkle(p, 120, 0.0022 + 0.0032 * Math.max(elbow, waist)), 0.868 - p[1]);
  };
  parts.push(skinned(polygonize(jacket, [-0.6, 0.74, -0.24], [0.6, 1.62, 0.24], cell), R.jacket, ['hips', 'spine', 'chest', 'uaL', 'faL', 'uaR', 'faR']));
  // Pantalón cargo
  for (const s of [-1, 1]) {
    const pants = (p0) => {
      const p = s < 0 ? p0 : mirror(p0);
      let d = cone(p, [-0.085, 0.9, 0], J.knL, 0.108, 0.082); d = smin(d, cone(p, J.knL, [-0.14, 0.235, 0.012], 0.082, 0.088), 0.04);
      d = smin(d, ell(p, [-0.05, 0.94, 0.012], [0.118, 0.1, 0.128]), 0.05); d = smin(d, rb3(p, [-0.2, 0.66, 0.005], [0.022, 0.075, 0.06], 0.015), 0.02);
      const cuff = Math.exp(-Math.pow((p[1] - 0.29) / 0.07, 2)), knee = Math.exp(-Math.pow((p[1] - 0.52) / 0.07, 2));
      return d + wrinkle(p, 105, 0.0024 + 0.0036 * Math.max(cuff, knee));
    };
    const x = s < 0 ? [-0.27, 0.08] : [-0.08, 0.27], S = s < 0 ? 'L' : 'R';
    parts.push(skinned(polygonize(pants, [x[0], 0.15, -0.17], [x[1], 1.08, 0.18], cell), R.pants, ['hips', 'th' + S, 'shin' + S]));
    // Guante cerrado sobre una barra
    const glove = (p0) => { const p = s < 0 ? p0 : mirror(p0); let d = cone(p, [-0.498, 0.99, 0.01], [-0.535, 0.93, 0.005], 0.036, 0.04); for (let f = 0; f < 4; f++) { const z = -0.026 + f * 0.021; d = smin(d, cone(p, [-0.548, 0.915, z], [-0.55, 0.868, z], 0.0135, 0.012), 0.008); d = smin(d, cone(p, [-0.55, 0.868, z], [-0.522, 0.853, z], 0.012, 0.0105), 0.004); } return smin(d, cone(p, [-0.52, 0.94, -0.03], [-0.505, 0.885, -0.052], 0.0145, 0.0115), 0.012); };
    parts.push(skinned(polygonize(glove, s < 0 ? [-0.61, 0.82, -0.09] : [0.43, 0.82, -0.09], s < 0 ? [-0.43, 1.04, 0.08] : [0.61, 1.04, 0.08], Math.min(cell * 0.7, 0.012)), R.glove, ['ha' + S]));
    // Calzado
    const cx = s * 0.14, inline = footwear === 'inline';
    if (!inline || skateParts) {
      const boot = (p) => {
        let d = cone(p, [cx, 0.115, 0.045], [cx, 0.1, -0.13], 0.052, 0.043); d = smin(d, cone(p, [cx, 0.13, 0.028], [cx, inline ? 0.31 : 0.2, 0.04], 0.057, 0.062), 0.03);
        if (inline) { d = smin(d, rb3(p, [cx, 0.235, 0.03], [0.064, 0.02, 0.072], 0.012), 0.01); d = smin(d, rb3(p, [cx, 0.155, -0.02], [0.057, 0.013, 0.07], 0.008), 0.008); }
        return Math.max(d, 0.072 - p[1]);
      };
      parts.push(skinned(polygonize(boot, [cx - 0.09, 0.05, -0.2], [cx + 0.09, 0.4, 0.13], cell * 0.8), R.boot, ['ft' + S, 'shin' + S]));
      const push = (g, r) => parts.push(rigid(g.translate(cx, 0, 0), r, 'ft' + S));
      if (inline) {
        const frame = new THREE.ExtrudeGeometry(new THREE.Shape([[-0.15, 0.078], [0.11, 0.078], [0.125, 0.045], [-0.165, 0.045]].map((v) => new THREE.Vector2(...v))), { depth: 0.034, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2 });
        push(frame.rotateY(-Math.PI / 2).translate(0.017, 0, 0), R.metal);
        for (let w = 0; w < 4; w++) {
          const z = -0.132 + w * 0.079;
          push(new THREE.TorusGeometry(0.0265, 0.0125, 10, 24).rotateY(Math.PI / 2).translate(0, 0.039, z), R.accent);
          push(new THREE.CylinderGeometry(0.019, 0.019, 0.022, 14).rotateZ(Math.PI / 2).translate(0, 0.039, z), R.metal);
        }
        push(new THREE.BoxGeometry(0.128, 0.018, 0.03).translate(0, 0.235, -0.045), R.accent);
      } else push(rbox(0.098, 0.034, 0.29, 0.015).translate(0, 0.078, -0.045), R.rubber);
    }
  }
  // Cabeza, cuello, casco y antiparras
  const headF = (p) => { let d = ell(p, [0, 1.68, -0.005], [0.082, 0.108, 0.098]); d = smin(d, ell(p, [0, 1.625, -0.045], [0.058, 0.055, 0.058]), 0.045); d = smin(d, cone(p, [0, 1.46, 0.012], [0, 1.6, 0], 0.058, 0.054), 0.03); d = smin(d, cone(p, [0, 1.672, -0.098], [0, 1.647, -0.112], 0.011, 0.016), 0.016); return d; };
  parts.push(skinned(polygonize(headF, [-0.13, 1.43, -0.16], [0.13, 1.83, 0.13], cell * 0.75), R.skin, ['chest', 'head']));
  if (helmet) {
    const helm = (p) => { const o = ell(p, [0, 1.705, 0.004], [0.122, 0.118, 0.142]), cut = Math.max(1.688 - p[1] - 0.35 * Math.max(p[2] - 0.02, -0.02), -10); let d = Math.max(o, cut); for (const x of [-0.045, 0, 0.045]) d = Math.max(d, -rb3(p, [x, 1.815, 0.02], [0.009, 0.03, 0.075], 0.008)); return smin(d, rb3(p, [0, 1.702, -0.135], [0.09, 0.008, 0.035], 0.007), 0.015); };
    parts.push(skinned(polygonize(helm, [-0.16, 1.6, -0.2], [0.16, 1.86, 0.18], cell * 0.75), R.helmet, ['head']));
    const gog = (p) => Math.max(ell(p, [0, 1.677, -0.02], [0.098, 0.06, 0.112]), rb3(p, [0, 1.677, -0.11], [0.078, 0.032, 0.05], 0.022));
    parts.push(skinned(polygonize(gog, [-0.12, 1.6, -0.16], [0.12, 1.75, -0.03], cell * 0.7), R.visor, ['head']));
    parts.push(rigid(new THREE.TorusGeometry(0.096, 0.011, 8, 32).rotateX(Math.PI / 2).scale(1.02, 1.6, 1.08).translate(0, 1.677, -0.004), R.accent, 'head'));
  }
  if (pack) {
    const bag = (p) => smin(rb3(p, [0, 1.255, 0.2], [0.135, 0.19, 0.075], 0.055), rb3(p, [0, 1.19, 0.275], [0.1, 0.095, 0.035], 0.03), 0.02) + wrinkle(p, 50, 0.0018);
    parts.push(skinned(polygonize(bag, [-0.18, 1.02, 0.08], [0.18, 1.5, 0.35], cell), R.pack, ['chest']));
    for (const s of [-1, 1]) parts.push(rigid(tube([[s * 0.1, 1.42, 0.17], [s * 0.115, 1.505, 0.06], [s * 0.125, 1.47, -0.08], [s * 0.13, 1.33, -0.145], [s * 0.15, 1.18, -0.1], [s * 0.15, 1.12, 0.12]], 0.013, {}, 24, 6), R.rubber, 'chest'));
    parts.push(rigid(rbox(0.16, 0.014, 0.012, 0.005).translate(0, 1.335, 0.277), R.light, 'chest'), rigid(rbox(0.014, 0.12, 0.012, 0.005).translate(0, 1.19, 0.312), R.light, 'chest'));
  }
  const g = mergeGeometries(parts.map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'skinIndex', 'skinWeight', 'region'].includes(k)) p.deleteAttribute(k); return p; }));
  // aMat (rugosidad, metal, emisión) por región; el color se asigna por corredor.
  const n = g.attributes.position.count, mat = new Float32Array(n * 3), reg = g.attributes.region;
  for (let i = 0; i < n; i++) { const r = reg.getX(i); mat[i * 3] = PBR[r][0]; mat[i * 3 + 1] = PBR[r][1]; mat[i * 3 + 2] = r === R.light ? 7 : 0; }
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
  return g;
}

const COLOR_KEYS = Object.keys(REGION);
const DEFAULT_PALETTE = { jacket: 0x5b2a86, pants: 0x2b3038, skin: 0xa8714f, glove: 0x15171a, boot: 0x1c1e22, helmet: 0x16181c, pack: 0x23262b, accent: 0xff5a1f, rubber: 0x111214, metal: 0xaab2b8, visor: 0x201008, light: 0xff2a18, raw: 0xffffff };

const TINT = COLOR_KEYS.length + 1; // última ranura: el color del corredor en casco, patines y vehículo
/** Ranura de cada material en los accesorios .glb (casco, mochila, patines). */
export const GEAR_SLOTS = { helmet: REGION.helmet + 1, accent: TINT, pack: REGION.pack + 1, light: REGION.light + 1, boot: REGION.boot + 1 };

const dressedCache = new WeakMap();
/**
 * Deja un cuerpo listo para dibujar: el color por vértice guarda sólo oclusión y variación, y cada región apunta a una
 * ranura de la paleta, así todos los corredores comparten la geometría. extras = [{ geometry, bone }]: accesorios rígidos
 * (en el espacio de su hueso) que se funden con el cuerpo y siguen el esqueleto sin sumar llamadas de dibujo.
 */
export function dress(geo, extras) {
  if (geo.attributes.aSurf) return geo;
  if (!extras && dressedCache.has(geo)) return dressedCache.get(geo);
  const g = new THREE.BufferGeometry(); g.setIndex(geo.index);
  for (const [k, a] of Object.entries(geo.attributes)) if (k !== 'region' && k !== 'aAO') g.setAttribute(k, a); // buffers compartidos
  const reg = geo.attributes.region, n = reg.count, col = new Float32Array(n * 3), sf = new Float32Array(n * 3), pos = geo.attributes.position, nor = geo.attributes.normal, aoAttr = geo.attributes.aAO;
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i); let r = reg.getX(i), v = aoAttr ? aoAttr.getX(i) : 1;
    if (r < 2 || r === 6) v *= 0.88 + 0.22 * fbm(x * 9 + 3, y * 9 + pos.getZ(i) * 6, 3) - 0.12 * Math.max(0, -nor.getY(i)); // tela + AO Blender
    const k = !aoAttr && r === 0 && y > 1.335 && y < 1.372 && Math.abs(x) < 0.24 ? REGION.accent : r; // franja en el pecho/espalda
    if (aoAttr?.itemSize === 3) for (let c = 0; c < 3; c++) col[i * 3 + c] = aoAttr.getComponent(i, c); // tinte horneado
    else col.fill(k === r ? v : 1, i * 3, i * 3 + 3); sf[i * 3] = SURFACE[r]; sf[i * 3 + 1] = k + 1;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(sf, 3));
  let out = g;
  if (extras?.length) {
    const parts = [g.index ? g : g.clone().setIndex([...Array(n).keys()])];
    for (const { geometry, bone } of extras) {
      const e = geometry.clone(), m = e.attributes.position.count, id = BONES.indexOf(bone), si = new Uint16Array(m * 4), sw = new Float32Array(m * 4);
      for (let i = 0; i < m; i++) { si[i * 4] = id; sw[i * 4] = 1; }
      for (const k of Object.keys(e.attributes)) if (!g.attributes[k]) e.deleteAttribute(k);
      e.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); e.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      e.translate(...J[ORIGIN[bone]]); if (!e.index) e.setIndex([...Array(m).keys()]);
      parts.push(e);
    }
    out = mergeGeometries(parts, false);
  } else dressedCache.set(geo, out);
  return out;
}

/** Convierte un .glb de cuerpo esculpido en Blender al esqueleto de 16 huesos, conservando la AO horneada. */
export function buildGeometryFromGLB(gltf, { includeShoes = true } = {}) {
  gltf.scene.updateMatrixWorld(true);
  const R = REGION, boneMap = [
    [/^torso/i, ['hips', 'spine', 'chest', 'uaL', 'faL', 'uaR', 'faR']],
    [/^arm_L/i, ['chest', 'uaL', 'faL', 'haL']],
    [/^arm_R/i, ['chest', 'uaR', 'faR', 'haR']],
    [/^hand_L/i, ['haL']],
    [/^hand_R/i, ['haR']],
    [/^leg_L/i, ['hips', 'thL', 'shinL']],
    [/^leg_R/i, ['hips', 'thR', 'shinR']],
    [/^foot_L/i, ['ftL', 'shinL']],
    [/^foot_R/i, ['ftR', 'shinR']],
    [/^head/i, ['chest', 'head']],
    [/^hair/i, ['head']],
  ];
  const parts = [], vTmp = new THREE.Vector3(), nTmp = new THREE.Vector3(), nMat = new THREE.Matrix3();
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    // En glTF multi-material, el mesh padre guarda el nombre (p. ej. "leg_L") y los hijos son primitivas
    const label = [o.name, o.parent?.name].find((n) => n && boneMap.some(([re]) => re.test(n))) || o.name || '';
    if (!includeShoes && /^foot_/i.test(label)) return;
    const match = boneMap.find(([re]) => re.test(label));
    const bones = match ? match[1] : ['hips', 'spine', 'chest'];
    const matName = (o.material?.name || '').toLowerCase();
    const region = /^hair/i.test(label) ? R.hair : R[matName] ?? R.jacket;
    if (o.geometry.attributes.skinWeight) { // cuerpo con pesos propios, ya en pose de reposo: el hueso es el índice en BONES
      const a = o.geometry.attributes, n = a.position.count, get = (at, k, f = (v) => v, T = Float32Array) => { const r = new T(n * k); for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) r[i * k + c] = f(at.getComponent(i, c)); return new THREE.BufferAttribute(r, k); };
      const part = finishPart(get(a.position, 3).array, get(a.normal, 3).array, region, get(a.skinIndex, 4, (v) => v, Uint16Array).array, get(a.skinWeight, 4).array, [...o.geometry.index.array]);
      part.setAttribute('aAO', get(a.color, 3, (v) => v * 2)); parts.push(part); return; // el color guarda la mitad del tinte
    }
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const posA = src.attributes.position, norA = src.attributes.normal, colA = src.attributes.color;
    const count = posA.count;
    const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
    const si = new Uint16Array(count * 4), sw = new Float32Array(count * 4);
    const ao = new Float32Array(count);
    const ids = bones.map((b) => BONES.indexOf(b));
    nMat.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < count; i++) {
      vTmp.fromBufferAttribute(posA, i).applyMatrix4(o.matrixWorld);
      nTmp.fromBufferAttribute(norA, i).applyMatrix3(nMat).normalize();
      pos[i * 3] = vTmp.x; pos[i * 3 + 1] = vTmp.y; pos[i * 3 + 2] = vTmp.z;
      nor[i * 3] = nTmp.x; nor[i * 3 + 1] = nTmp.y; nor[i * 3 + 2] = nTmp.z;
      ao[i] = colA ? colA.getX(i) : 1;
      const p = [vTmp.x, vTmp.y, vTmp.z];
      const w = bones.map((b, k) => {
        const [a, c] = SEGS[b];
        const d = a === c ? Math.hypot(p[0] - J[a][0], p[1] - J[a][1], p[2] - J[a][2]) : cone(p, J[a], J[c], 0, 0);
        return [ids[k], 1 / Math.pow(Math.max(0, d) + 0.012, 5)];
      }).sort((x, y) => y[1] - x[1]).slice(0, 4);
      const tot = w.reduce((s, x) => s + x[1], 0) || 1;
      w.forEach(([id, val], k) => { si[i * 4 + k] = id; sw[i * 4 + k] = val / tot; });
    }
    const part = finishPart(pos, nor, region, si, sw);
    part.setAttribute('aAO', new THREE.BufferAttribute(ao, 1));
    parts.push(part);
  });
  const g = mergeGeometries(parts, false);
  const n = g.attributes.position.count, mat = new Float32Array(n * 3), reg = g.attributes.region;
  for (let i = 0; i < n; i++) { const r = reg.getX(i); mat[i * 3] = PBR[r][0]; mat[i * 3 + 1] = PBR[r][1]; mat[i * 3 + 2] = r === R.light ? 7 : 0; }
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
  return g;
}

/** Un material por corredor (su paleta va en uniforms); todos comparten el mismo programa. */
export function characterMaterial(palette = {}, tint) {
  const m = vertexPBR({ slots: TINT, rim: true, side: THREE.DoubleSide }), c = m.userData.u.uSlot.value;
  COLOR_KEYS.forEach((k, i) => c[i].set(palette[k] ?? (k === 'hair' ? palette.helmet : undefined) ?? DEFAULT_PALETTE[k] ?? DEFAULT_PALETTE.helmet));
  c[TINT - 1].set(tint ?? palette.accent ?? DEFAULT_PALETTE.accent);
  return m;
}

// ------------------------------------------------------------------ pose + IK
export const POSE_KEYS = ['hipX', 'hipY', 'hipZ', 'hipP', 'hipYaw', 'hipR', 'chP', 'chYaw', 'chR', 'hdP', 'hdYaw', 'hdR',
  'lfX', 'lfY', 'lfZ', 'lfP', 'lfYaw', 'lfR', 'rfX', 'rfY', 'rfZ', 'rfP', 'rfYaw', 'rfR', 'lhX', 'lhY', 'lhZ', 'rhX', 'rhY', 'rhZ', 'elbow', 'knee'];
/** P = pitch (positivo: inclina hacia adelante), Yaw positivo: hacia la izquierda, R = roll. */
export const pose = (o) => Object.assign(Object.fromEntries(POSE_KEYS.map((k) => [k, 0])), o);

const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), qA = new THREE.Quaternion();
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
/** Base ortonormal con Y = dir y Z lo más cercano posible a pole. */
function basis(dir, pole, out) { Y.copy(dir).normalize(); X.crossVectors(Y, pole).normalize(); Z.crossVectors(X, Y); return out.makeBasis(X, Y, Z); }

export class CharacterRig {
  constructor(geometry, palette = {}, tint) {
    this.bones = BONES.map((name) => { const b = new THREE.Bone(); b.name = name; b.position.fromArray(J[ORIGIN[name]]); return b; });
    this.root = new THREE.Group();
    this.b = Object.fromEntries(this.bones.map((b) => [b.name, b]));
    this.mesh = new THREE.SkinnedMesh(dress(geometry), characterMaterial(palette, tint));
    this.bones.forEach((b) => this.mesh.add(b)); // esqueleto plano: cada hueso recibe directamente su transformación
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.2); // fija: evita recalcularla con el esqueleto
    this.root.add(this.mesh); this.lod = 0;
    this.P = pose({ hipY: 0.95, lfX: -0.12, rfX: 0.12 });
    // Bases de reposo por hueso de extremidad
    this.rest = {};
    const limb = (n, a, b, pole) => { this.rest[n] = basis(v1.fromArray(J[b]).sub(v2.fromArray(J[a])), pole, new THREE.Matrix4()).clone().invert(); };
    const back = new THREE.Vector3(0, 0, 1), fwd = new THREE.Vector3(0, 0, -1);
    for (const s of ['L', 'R']) { limb('ua' + s, 'sh' + s, 'el' + s, back); limb('fa' + s, 'el' + s, 'wr' + s, back); limb('th' + s, 'hi' + s, 'kn' + s, fwd); limb('shin' + s, 'kn' + s, 'an' + s, fwd); }
    this.qh = new THREE.Quaternion(); this.qc = new THREE.Quaternion(); this.qm = new THREE.Quaternion();
    this.len = { ua: v1.fromArray(J.shL).distanceTo(v2.fromArray(J.elL)), fa: v1.fromArray(J.elL).distanceTo(v2.fromArray(J.wrL)), th: v1.fromArray(J.hiL).distanceTo(v2.fromArray(J.knL)), sh: v1.fromArray(J.knL).distanceTo(v2.fromArray(J.anL)) };
  }

  /** Cambia la geometría de un rig ya creado preservando su esqueleto y accesorios acoplados. */
  setGeometry(geometry) {
    this.lods = null; this.lod = 0;
    this.mesh.geometry = dress(geometry); // sin bind(): volvería a tomar como reposo la pose del momento
  }

  /** Versiones livianas del cuerpo. Comparten esqueleto y material (la paleta) con la completa. */
  setLods(geometries) { this.lods = [this.mesh.geometry, ...geometries.map((g) => dress(g))]; }
  setLod(l) { if (this.lods?.[l] && l !== this.lod) { this.lod = l; this.mesh.geometry = this.lods[l]; } }

  /** Mezcla hacia una pose objetivo. k = 1 la aplica de inmediato. */
  blend(target, k) { const P = this.P; for (const n of POSE_KEYS) P[n] = lerp(P[n], target[n], k); }

  _limb(up, low, root, target, pole, l1, l2, endQuat, end) {
    const d = v1.copy(target).sub(root), dist = Math.min(d.length(), (l1 + l2) * 0.998); d.normalize();
    const c = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), h = l1 * Math.sqrt(Math.max(0, 1 - c * c));
    const p = v2.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const mid = v3.copy(root).addScaledVector(d, l1 * c).addScaledVector(p, h), tip = v4.copy(root).addScaledVector(d, dist);
    // El plano de flexión define la torsión: la "cara" trasera del codo / delantera de la rodilla mira hacia el pole.
    const set = (bone, a, b) => { const B = this.b[bone]; B.position.copy(a); basis(X.copy(b).sub(a).clone(), p, mA); B.quaternion.setFromRotationMatrix(mB.multiplyMatrices(mA, this.rest[bone])); };
    set(up, root.clone(), mid); set(low, mid.clone(), tip);
    const E = this.b[end]; E.position.copy(tip); E.quaternion.copy(endQuat ?? this.b[low].quaternion);
  }

  solve() {
    const P = this.P, B = this.b, eul = CharacterRig._e, off = (o, from, q, out) => out.fromArray(J[o]).sub(CharacterRig._t.fromArray(J[from])).applyQuaternion(q);
    this.qh.setFromEuler(eul.set(-P.hipP, P.hipYaw, P.hipR, 'YXZ')); this.qc.setFromEuler(eul.set(-P.chP, P.chYaw, P.chR, 'YXZ')); this.qm.slerpQuaternions(this.qh, this.qc, 0.5);
    const hip = new THREE.Vector3(P.hipX, P.hipY, P.hipZ), t = new THREE.Vector3();
    B.hips.position.copy(hip); B.hips.quaternion.copy(this.qh);
    B.spine.position.copy(hip).add(off('spine', 'hips', this.qh, t)); B.spine.quaternion.copy(this.qm);
    B.chest.position.copy(B.spine.position).add(off('chest', 'spine', this.qm, t)); B.chest.quaternion.copy(this.qc);
    B.head.position.copy(B.chest.position).add(off('neck', 'chest', this.qc, t)); B.head.quaternion.setFromEuler(eul.set(-P.hdP, P.hdYaw, P.hdR, 'YXZ'));
    for (const [s, sx, k] of [['L', -1, 'l'], ['R', 1, 'r']]) {
      const sh = B.chest.position.clone().add(off('sh' + s, 'chest', this.qc, t));
      const pole = new THREE.Vector3(sx * (0.55 + P.elbow), -0.75, 0.6).applyQuaternion(this.qc);
      this._limb('ua' + s, 'fa' + s, sh, new THREE.Vector3(P[k + 'hX'], P[k + 'hY'], P[k + 'hZ']), pole, this.len.ua, this.len.fa, null, 'ha' + s);
      const hj = hip.clone().add(off('hi' + s, 'hips', this.qh, t)), q = qA.setFromEuler(eul.set(-P[k + 'fP'], P[k + 'fYaw'], P[k + 'fR'], 'YXZ')).clone();
      // El objetivo del pie es la planta: el tobillo está 13 cm por encima, girando con el pie.
      const an = new THREE.Vector3(0, 0.13, 0).applyQuaternion(q).add(new THREE.Vector3(P[k + 'fX'], P[k + 'fY'], P[k + 'fZ']));
      const kp = new THREE.Vector3(sx * (0.25 + P.knee), 0.1, -1).applyQuaternion(this.qh);
      this._limb('th' + s, 'shin' + s, hj, an, kp, this.len.th, this.len.sh, q, 'ft' + s);
    }
  }
}
CharacterRig._e = new THREE.Euler(); CharacterRig._t = new THREE.Vector3();
