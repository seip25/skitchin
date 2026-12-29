import * as THREE from 'three';
import { clamp } from '../utils/math.js';
import { NIEBLA, terminaEnPantalla } from '../rendering/Liviano.js'; // en el celular recorta los trozos de Three: tiene que correr antes que lo de acá abajo

/*
 * Subidas y bajadas. Toda la lógica del juego (física, tráfico, reflejos) sigue en un mundo plano; la altura se suma al dibujar,
 * en el vértice, según su (x, z) y relativa a la del jugador. Así un auto, una casa o una persona quedan apoyados sin que nadie
 * tenga que saberlo, y lo cercano queda siempre alrededor de y = 0. La CPU usa el mismo campo para la cámara y las luces.
 */
const CELL = 8, SEA = 0;
const blank = new THREE.DataTexture(new Float32Array(1), 1, 1, THREE.RedFormat, THREE.FloatType); blank.needsUpdate = true;
const U = { uHill: { value: blank }, uHillA: { value: new THREE.Vector4(0, 0, 1 / CELL, 0) }, uHillN: { value: new THREE.Vector3(1, 1, 0) } };
const SHADOW = { ...U, uHillA: { value: new THREE.Vector4(0, 0, 1 / CELL, 0) } }; // la sombra se calcula una vez por cuadro, siempre con relieve

export const HILL_GLSL = /* glsl */ `
#ifndef HILL_GLSL
#define HILL_GLSL
uniform highp sampler2D uHill; uniform vec4 uHillA; uniform vec3 uHillN; // origen, 1/celda, activo · ancho, alto, altura del jugador
float hillDy(vec2 p){
  if (uHillA.w < 0.5) return 0.0;
  vec2 q = clamp((p - uHillA.xy) * uHillA.z, vec2(0.0), uHillN.xy - 1.001); ivec2 i = ivec2(q); vec2 f = q - vec2(i);
  return mix(mix(texelFetch(uHill, i, 0).r, texelFetch(uHill, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(uHill, i + ivec2(0, 1), 0).r, texelFetch(uHill, i + ivec2(1, 1), 0).r, f.x), f.y) - uHillN.z;
}
#endif
`;

// Todos los materiales incluidos en Three pasan por estos trozos, también los de sombra.
// HILL_LEVEL: instancias con el techo a nivel y el pie siguiendo el terreno. HILL_RIGID: la instancia entera se mueve con su origen.
const C = THREE.ShaderChunk;
C.common += HILL_GLSL;
C.project_vertex = C.project_vertex.replace('mvPosition = modelViewMatrix * mvPosition;', `
vec2 hillP = (modelMatrix * mvPosition).xz;
#if defined( HILL_RIGID ) && defined( USE_INSTANCING )
  hillP = (modelMatrix * instanceMatrix[3]).xz;
#elif defined( HILL_LEVEL ) && defined( USE_INSTANCING )
  if (position.y > 0.5) hillP = (modelMatrix * instanceMatrix[3]).xz;
#endif
float hillD = hillDy(hillP);
mvPosition = modelViewMatrix * mvPosition; mvPosition.xyz += viewMatrix[1].xyz * hillD;`);
C.worldpos_vertex = C.worldpos_vertex.replace('worldPosition = modelMatrix * worldPosition;', 'worldPosition = modelMatrix * worldPosition; worldPosition.y += hillD;');

const link = (m, sh) => Object.assign(sh.uniforms, m?.isMeshDepthMaterial || m?.isMeshDistanceMaterial ? SHADOW : U, NIEBLA);
const plain = function (sh) { link(this, sh); terminaEnPantalla(this, sh); };
Object.defineProperty(THREE.Material.prototype, 'onBeforeCompile', {
  configurable: true, get() { return this._compile ?? plain; },
  set(f) { const g = function (sh, r) { link(this, sh); f.call(this, sh, r); terminaEnPantalla(this, sh); }; g.toString = () => f.toString(); this._compile = g; },
});

/** Curva suave que pasa por los puntos [s, altura] sin rebotes entre ellos. */
function curve(P) {
  const n = P.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 || i === n - 1 || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (s) => {
    if (s <= P[0][0]) return P[0][1]; if (s >= P[n - 1][0]) return P[n - 1][1]; let i = 0; while (P[i + 1][0] < s) i++;
    const h = P[i + 1][0] - P[i][0], t = (s - P[i][0]) / h, a = t * t, b = a * t; return (2 * b - 3 * a + 1) * P[i][1] + (b - 2 * a + t) * h * m[i] + (3 * a - 2 * b) * P[i + 1][1] + (b - a) * h * m[i + 1];
  };
}

class Relieve {
  constructor() { this.on = false; this.ref = 0; this.v = new THREE.Vector3(); }

  /** R.relief = { profile: [[s, altura]…], end }. Resuelve un campo suave entre la avenida y el agua. */
  setStage(R, path) {
    this.on = !!R?.relief; this.path = path; U.uHillA.value.w = SHADOW.uHillA.value.w = this.on ? 1 : 0; this.setRef(0, 0); if (!this.on) return;
    if (this.R !== R) { this.R = R; this._solve(R, path); }
  }

  _solve(R, path) {
    R.relief.prepare?.(R, path); // costa y explanadas que dependen del trazado
    const f = this.profile = curve(R.relief.profile), v = this.v, end = R.relief.end; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let s = -200; s <= end; s += 20) { path.toWorld(s, 0, 0, v); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
    x0 = Math.floor((x0 - 520) / CELL) * CELL; z0 = Math.floor((z0 - 520) / CELL) * CELL; const W = Math.ceil((x1 + 520 - x0) / CELL) + 1, H = Math.ceil((z1 + 520 - z0) / CELL) + 1, N = W * H;
    const h = new Float32Array(N), fix = new Uint8Array(N), near = new Float32Array(N).fill(1e9), wet = new Uint8Array(N);
    // la avenida: cada celda toma la altura del punto del eje que tiene más cerca
    for (let s = -200; s <= end; s += 3) { const a = path.heading(s), sx = Math.sin(a), sz = -Math.cos(a); path.toWorld(s, 0, 0, v); const cx = v.x, cz = v.z;
      for (let j = Math.floor((cz - z0 - 200) / CELL); j <= (cz - z0 + 200) / CELL; j++) for (let i = Math.floor((cx - x0 - 200) / CELL); i <= (cx - x0 + 200) / CELL; i++) { if (i < 0 || j < 0 || i >= W || j >= H) continue; const dx = x0 + i * CELL - cx, dz = z0 + j * CELL - cz, d = dx * dx + dz * dz, k = j * W + i; if (d < near[k]) { near[k] = d; h[k] = f(s + dx * sx + dz * sz); } } }
    for (let k = 0; k < N; k++) if (near[k] < 27 * 27) fix[k] = 1;
    // el agua: nivel constante, con una celda de margen; el Pantanoso junto a la avenida se deja libre
    for (const { kind, p } of R.floors) { if (kind !== 'w') continue; for (let j = 0; j < H; j++) { const z = z0 + j * CELL, X = []; for (let a = 0, b = p.length - 1; a < p.length; b = a++) if (p[a].y > z !== p[b].y > z) X.push(p[a].x + ((z - p[a].y) / (p[b].y - p[a].y)) * (p[b].x - p[a].x)); X.sort((a, b) => a - b); for (let q = 0; q + 1 < X.length; q += 2) for (let i = Math.max(0, Math.ceil((X[q] - x0) / CELL)); i < W && x0 + i * CELL <= X[q + 1]; i++) wet[j * W + i] = 1; } }
    const free = (k) => near[k] < 150 * 150 && k > 0 && this._early(k, W, x0, z0, path); this.wet = wet;
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const k = j * W + i; if (!wet[k] || free(k)) continue; for (const o of [0, 1, -1, W, -W, W + 1, W - 1, 1 - W, -1 - W]) if (near[k + o] > 27 * 27) { h[k + o] = SEA; fix[k + o] = 1; } }
    for (const [s, l, w, d, y] of R.relief.pads ?? []) { const a = path.heading(s), c = Math.cos(a), e = Math.sin(a); path.toWorld(s, l, 0, v); const r = Math.hypot(w, d) / 2; for (let j = Math.floor((v.z - r - z0) / CELL); j <= (v.z + r - z0) / CELL; j++) for (let i = Math.floor((v.x - r - x0) / CELL); i <= (v.x + r - x0) / CELL; i++) { const x = x0 + i * CELL - v.x, z = z0 + j * CELL - v.z; if (Math.abs(x * c + z * e) < w / 2 && Math.abs(x * e - z * c) < d / 2) { const k = j * W + i; h[k] = y; fix[k] = 1; } } }
    for (let i = 0; i < W; i++) for (const k of [i, (H - 1) * W + i]) { h[k] = SEA; fix[k] = 1; } for (let j = 0; j < H; j++) for (const k of [j * W, j * W + W - 1]) { h[k] = SEA; fix[k] = 1; }
    // relleno: membrana tensa entre lo fijo (de grueso a fino)
    for (const st of [16, 8, 4, 2, 1]) for (let it = 0; it < (st > 1 ? 26 : 34); it++) for (let j = (it & 1) ? H - 2 : 1; j > 0 && j < H - 1; j += (it & 1) ? -1 : 1) for (let i = 1; i < W - 1; i++) { const k = j * W + i; if (fix[k]) continue; const l = i >= st ? k - st : j * W, r = i + st < W ? k + st : j * W + W - 1, u = j >= st ? k - st * W : i, d = j + st < H ? k + st * W : (H - 1) * W + i; h[k] = (h[l] + h[r] + h[u] + h[d]) * 0.25; }
    Object.assign(this, { h, W, H, x0, z0, near, sum: null }); this.tex?.dispose();
    const t = this.tex = new THREE.DataTexture(h, W, H, THREE.RedFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    U.uHill.value = t; for (const u of [U, SHADOW]) u.uHillA.value.set(x0, z0, 1 / CELL, 1); U.uHillN.value.set(W, H, 0);
  }
  /** ¿La celda está junto al comienzo de la pista? Ahí el arroyo pasa a la altura de la calle. */
  _early(k, W, x0, z0, path) { const E = this.R.relief.early; if (!E) return false; const x = x0 + (k % W) * CELL, z = z0 + Math.floor(k / W) * CELL, v = this.v; for (let s = E[0]; s < E[1]; s += 20) { path.toWorld(s, 0, 0, v); if ((v.x - x) ** 2 + (v.z - z) ** 2 < 150 * 150) return true; } return false; }

  /** Altura absoluta del terreno en un punto del mundo: misma cuenta que el shader. */
  at(x, z) {
    if (!this.on) return 0; const { W, H, h } = this, u = clamp((x - this.x0) / CELL, 0, W - 1.001), w = clamp((z - this.z0) / CELL, 0, H - 1.001), i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j, k = j * W + i;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + W] * (1 - a) + h[k + W + 1] * a) * b;
  }
  /** Cuánto se corre en pantalla un punto respecto del mundo plano. */
  dy(x, z) { return this.on ? this.at(x, z) - this.ref : 0; }
  atRoad(s, lat = 0) { if (!this.on) return 0; const p = this.path.toWorld(s, lat, 0, this.v); return this.at(p.x, p.z); }
  /** Pendiente de la avenida (subida > 0). */
  slope(s) { return this.on ? (this.atRoad(s + 5) - this.atRoad(s - 5)) / 10 : 0; }
  setRef(x, z) { this.ref = this.on && this.h ? this.at(x, z) : 0; U.uHillN.value.z = this.ref; }
  /** Apaga el relieve mientras se dibuja el reflejo, que vive en el mundo plano. */
  flat(fn) { const a = U.uHillA.value; if (!this.on) return fn(); a.w = 0; try { return fn(); } finally { a.w = 1; } }

  /** Terreno en baldosas: fino junto a la avenida, grueso a lo lejos. Devuelve geometrías ya en el mundo. */
  terrain() {
    const { W, H, near, wet, x0, z0 } = this, B = 8, T = 64, out = [];
    for (let J = 0; J < H - 1; J += T) for (let I = 0; I < W - 1; I += T) {
      const pos = [], idx = [], id = new Map(), at = (i, j) => { const k = j * W + i; let n = id.get(k); if (n === undefined) { id.set(k, (n = pos.length / 3)); const deep = wet[k] && wet[Math.max(0, k - 1)] && wet[Math.min(wet.length - 1, k + 1)] && wet[Math.max(0, k - W)] && wet[Math.min(wet.length - 1, k + W)]; pos.push(x0 + i * CELL, deep ? -1.6 : -0.05, z0 + j * CELL); } return n; };
      for (let j = J; j < Math.min(J + T, H - 1); j += B) for (let i = I; i < Math.min(I + T, W - 1); i += B) {
        const e = Math.min(i + B, W - 1), g = Math.min(j + B, H - 1), mid = Math.min(near[j * W + i], near[j * W + e], near[g * W + i], near[g * W + e]), st = mid < 215 * 215 ? 1 : B;
        for (let b = j; b < g; b += st) for (let a = i; a < e; a += st) { const a1 = Math.min(a + st, e), b1 = Math.min(b + st, g), p = at(a, b), q = at(a1, b), r = at(a, b1), t = at(a1, b1); idx.push(p, r, q, q, r, t); }
      }
      out.push(this._geo(pos, idx));
    }
    const X = [-6000, x0, x0 + (W - 1) * CELL, 6000], Z = [-6000, z0, z0 + (H - 1) * CELL, 6000], pos = [], idx = []; // más allá del campo todo está a nivel del mar
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { if (i === 1 && j === 1) continue; const o = pos.length / 3; pos.push(X[i], -0.05, Z[j], X[i + 1], -0.05, Z[j], X[i], -0.05, Z[j + 1], X[i + 1], -0.05, Z[j + 1]); idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    out.push(this._geo(pos, idx)); return out;
  }
  _geo(pos, idx) {
    const g = new THREE.BufferGeometry(), n = new Float32Array(pos.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setIndex(idx); g.computeBoundingSphere(); g.boundingSphere.radius += 40; return g;
  }
  /** Parte triángulos grandes para que puedan seguir el terreno. p: [x, y, z…], tri: índices. Sólo cerca de la avenida. */
  refine(p, tri, max = 11, extra = null) {
    if (!this.on) return tri; const mid = new Map(), out = [], stack = [], { W, H, x0, z0 } = this; for (let i = 0; i < tri.length; i += 3) { const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]], up = (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) > 0; stack.push(up || !extra ? [a, b, c] : [a, c, b]); } // cara hacia arriba: si no, el suelo queda a oscuras (el agua va como viene)
    if (!this.sum) { const S = this.sum = new Int32Array(W * H); for (let j = 0; j < H; j++) { let r = 0; for (let i = 0; i < W; i++) { r += this.near[j * W + i] < 200 * 200 ? 1 : 0; S[j * W + i] = r + (j ? S[(j - 1) * W + i] : 0); } } } // tabla acumulada: ¿este rectángulo toca la zona de la avenida?
    const S = this.sum, touch = (xa, xb, za, zb) => { const i0 = Math.max(0, Math.floor((xa - x0) / CELL)), i1 = Math.min(W - 1, Math.ceil((xb - x0) / CELL)), j0 = Math.max(0, Math.floor((za - z0) / CELL)), j1 = Math.min(H - 1, Math.ceil((zb - z0) / CELL)); if (i1 < i0 || j1 < j0) return false; const at = (i, j) => (i < 0 || j < 0 ? 0 : S[j * W + i]); return at(i1, j1) - at(i0 - 1, j1) - at(i1, j0 - 1) + at(i0 - 1, j0 - 1) > 0; };
    const len = (a, b) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 2] - p[b * 3 + 2]);
    const half = (a, b) => { const k = a < b ? a * 4194304 + b : b * 4194304 + a; let m = mid.get(k); if (m === undefined) { m = p.length / 3; p.push((p[a * 3] + p[b * 3]) / 2, (p[a * 3 + 1] + p[b * 3 + 1]) / 2, (p[a * 3 + 2] + p[b * 3 + 2]) / 2); if (extra) for (let c = 0; c < 3; c++) extra.push((extra[a * 3 + c] + extra[b * 3 + c]) / 2); mid.set(k, m); } return m; };
    while (stack.length) { // siempre se corta el lado más largo: los triángulos no se afinan y termina seguro
      const [a, b, c] = stack.pop(), ab = len(a, b), bc = len(b, c), ca = len(c, a), L = Math.max(ab, bc, ca), X = [p[a * 3], p[b * 3], p[c * 3]], Z = [p[a * 3 + 2], p[b * 3 + 2], p[c * 3 + 2]];
      if (L <= max || !touch(Math.min(...X), Math.max(...X), Math.min(...Z), Math.max(...Z))) { out.push(a, b, c); continue; }
      if (L === ab) { const m = half(a, b); stack.push([a, m, c], [m, b, c]); } else if (L === bc) { const m = half(b, c); stack.push([a, b, m], [a, m, c]); } else { const m = half(c, a); stack.push([a, b, m], [m, b, c]); }
    }
    return out;
  }
}
export const relieve = new Relieve();
