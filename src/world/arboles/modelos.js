import * as THREE from 'three';
import { clamp, lerp, mulberry32, smoothstep } from '../../utils/math.js';
import { BORDE, OPACO } from './texturas.js';

/*
 * Árboles por especie. Primero se decide la copa (lóbulos con grupos de hojas) y de ahí sale el ramaje: cada lóbulo tiene su rama
 * gruesa, cada zona su rama media y cada grupo su ramita, así las hojas siempre cuelgan de algo. Las tres versiones (cerca, media
 * distancia, lejos) salen del mismo esqueleto: con menos hojas, más grandes, y la silueta no cambia.
 */
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), GOLD = 2.39996;

/** Una sola malla con tronco y hojas. aExt = uv de corteza, cuánto se mueve con el viento y fase de su rama. */
class Malla {
  constructor() { this.p = []; this.n = []; this.t = []; this.a = []; this.e = []; this.i = []; }
  get size() { return this.p.length / 3; }
  v(p, n, u, v, ao, bu, bv, flex, fase) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.t.push(u, v); this.a.push(ao); this.e.push(bu, bv, flex, fase); }
  /** Tronco o rama: puntos, radio en cada uno, lados, vueltas de corteza. */
  tubo(P, R, lados, { nu = 1, tile = 1.3, flex = [0, 0], fase = 0, ao = () => 1, raiz = 0 } = {}) {
    if (lados < 3) return; const base = this.size, T = V(), N = V(1, 0, 0), B = V(), q = V(), d = V(); let len = 0; const m = P.length - 1;
    for (let k = 0; k <= m; k++) {
      T.subVectors(P[Math.min(m, k + 1)], P[Math.max(0, k - 1)]).normalize(); N.addScaledVector(T, -N.dot(T)); if (N.lengthSq() < 1e-4) N.set(0, 0, 1).addScaledVector(T, -T.z); N.normalize(); B.crossVectors(T, N); if (k) len += P[k].distanceTo(P[k - 1]);
      for (let j = 0; j <= lados; j++) { const a = (j / lados) * Math.PI * 2, y = P[k].y, r = R[k] * (1 + (raiz ? raiz * Math.exp(-Math.max(0, y + 0.1) / 0.28) * (0.75 + 0.5 * Math.cos(a * 4 + 0.7)) : 0)); d.set(0, 0, 0).addScaledVector(N, Math.cos(a)).addScaledVector(B, Math.sin(a)); q.copy(P[k]).addScaledVector(d, r); this.v(q, d, OPACO, OPACO, ao(q), (j / lados) * nu, len / tile, lerp(flex[0], flex[1], k / m), fase); }
    }
    const w = lados + 1; for (let k = 0; k < m; k++) for (let j = 0; j < lados; j++) { const a = base + k * w + j; this.i.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
  }
  /** Tarjeta de hojas plegada por la mitad. cols: 3 = con pliegue, 2 = plana. */
  carta(p, up, cara, w, h, tile, cols, sombra, flex, fase) {
    const base = this.size, s = V().crossVectors(up, cara).normalize(), f = V().crossVectors(s, up).normalize(), q = V(), n = V(), u0 = tile * 0.5 + BORDE, u1 = tile * 0.5 + 0.5 - BORDE;
    for (let j = 0; j < 2; j++) for (let i = 0; i < cols; i++) { const x = i / (cols - 1) - 0.5; q.copy(p).addScaledVector(s, x * w).addScaledVector(up, j * h).addScaledVector(f, (0.5 - Math.abs(x)) * w * 0.34 - j * h * 0.12); const ao = sombra(q, n); this.v(q, n, lerp(u0, u1, x + 0.5), lerp(BORDE, 1 - BORDE, j), ao, 0, 0, flex * (0.6 + 0.4 * j), fase); }
    for (let i = 0; i < cols - 1; i++) { const a = base + i; this.i.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols); }
  }
  /** Hoja larga que se arquea (palmera, rama de abeto). d: rumbo, e: elevación, cae: cuánto baja hasta la punta. */
  fronda(p, az, e, L, W, cae, seg, pliegue, [u0, u1], cols, ao0, flex, fase, gordo = 0.35) {
    const base = this.size, side = V(Math.cos(az), 0, Math.sin(az)), q = p.clone(), t = V(), n = V(), v = V(), nn = V();
    for (let k = 0; k <= seg; k++) {
      const g = k / seg, a = Math.max(-1.5, e - cae * g * g); t.set(-Math.sin(az) * Math.cos(a), Math.sin(a), Math.cos(az) * Math.cos(a)); n.crossVectors(side, t).normalize(); if (n.y < 0) n.negate();
      for (let i = 0; i < cols; i++) { const x = i / (cols - 1) - 0.5; v.copy(q).addScaledVector(side, x * W).addScaledVector(n, -Math.abs(x) * W * pliegue); nn.copy(n).multiplyScalar(1 - gordo).addScaledVector(t, gordo).addScaledVector(side, x * 0.7); nn.y += 0.35; nn.normalize(); this.v(v, nn, lerp(u0, u1, x + 0.5), lerp(BORDE, 1 - BORDE, g), ao0 * (0.62 + 0.38 * g), 0, 0, flex * g, fase); }
      q.addScaledVector(t, L / seg);
    }
    for (let k = 0; k < seg; k++) for (let i = 0; i < cols - 1; i++) { const a = base + k * cols + i; this.i.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols); }
  }
  geometria() {
    const g = new THREE.BufferGeometry(); for (const [k, d, n] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.t, 2], ['aAo', this.a, 1], ['aExt', this.e, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(d, n)); g.setIndex(this.i); return g;
  }
}
const curva = (a, c, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, k = 1 - t; return V(k * k * a.x + 2 * k * t * c.x + t * t * b.x, k * k * a.y + 2 * k * t * c.y + t * t * b.y, k * k * a.z + 2 * k * t * c.z + t * t * b.z); });

/** Árbol con copa de lóbulos. `lob(r)`: [[x, y, z, radio, alto/2, grupos]…]; `sale`: tramo del tronco del que nacen las ramas. */
function copa({ alto, radio, sale = [0.7, 1], lob, hoja, cartas = 4, fuera = 0.6, cae = 0, nu = 3, tile = 1.3, raiz = 0.7, torcido = 0.25, suelto = 0.55, subidas = 0.75, lejos = 1.95, sinRamas = false, guia = false }, seed) {
  const r = mulberry32(seed), az = () => r() * Math.PI * 2, L = lob(r).map(([x, y, z, a, b, n]) => ({ c: V(x, y, z), a, b, n })), tot = L.reduce((s, l) => s + l.n, 0), centro = V(); for (const l of L) centro.addScaledVector(l.c, l.n / tot);
  let R = 0.1, H = 0.1; for (const l of L) { R = Math.max(R, Math.hypot(l.c.x - centro.x, l.c.z - centro.z) + l.a); H = Math.max(H, Math.abs(l.c.y - centro.y) + l.b); }
  // tronco
  const ang = az(), TP = [], TR = [], nT = 7; for (let i = 0; i <= nT; i++) { const t = i / nT, y = lerp(-0.35, alto, t), w = Math.sin(t * 3.1) * torcido * 0.5 + t * t * torcido * 0.5; TP.push(V(Math.cos(ang) * w + Math.sin(t * 7 + ang) * 0.03, y, Math.sin(ang) * w)); TR.push(radio * lerp(1, guia ? 0.3 : 0.62, Math.pow(t, 0.8))); }
  const enTronco = (t) => { const k = clamp(t) * nT, i = Math.min(nT - 1, Math.floor(k)); return TP[i].clone().lerp(TP[i + 1], k - i); };
  const gajos = [], ramas = [], ramitas = [], grupos = [];
  for (const [li, l] of L.entries()) {
    const fase = (li * 0.618) % 1, pts = [];
    for (let i = 0; i < l.n; i++) { let best = null, bd = -1; for (let k = 0; k < 9; k++) { const u = lerp(-0.62, 1, Math.pow(r(), 0.8)), a = az(), q = Math.sqrt(1 - Math.min(1, u * u)), s = lerp(suelto, 1, Math.cbrt(r())), p = V(q * Math.cos(a) * l.a * s, u * l.b * s, q * Math.sin(a) * l.a * s); let d = 1e9; for (const o of pts) d = Math.min(d, p.distanceTo(o)); d *= 0.7 + 0.3 * clamp(V().copy(p).add(l.c).sub(centro).length() / R); if (d > bd) { bd = d; best = p; } } pts.push(best); }
    for (const p of pts) p.add(l.c);
    if (!sinRamas) {
      const a = enTronco(lerp(sale[0], sale[1], guia ? clamp((l.c.y - l.b * 0.6) / alto) : (li + 0.5) / L.length)), b = l.c.clone(); b.y -= l.b * 0.35; const D = a.distanceTo(b), c = a.clone().lerp(b, 0.42); c.y += D * 0.16 * subidas; c.x += (r() - 0.5) * D * 0.2; c.z += (r() - 0.5) * D * 0.2;
      const g0 = Math.min(radio * 0.62, radio * 0.95 * Math.sqrt(l.n / tot) * 1.15), G = curva(a, c, b, 5); gajos.push([G, G.map((_, i) => g0 * lerp(1, 0.34, i / 5)), fase]);
      const K = Math.max(2, Math.round(l.n / 3.2)), S = pts.slice(0, K).map((p) => ({ p, g: [] })); for (const p of pts) S.reduce((m, s) => (p.distanceTo(s.p) < p.distanceTo(m.p) ? s : m)).g.push(p);
      S.forEach((s, i) => { if (!s.g.length) return; const o = G[2 + (i % 4)], m = V(); for (const p of s.g) m.addScaledVector(p, 1 / s.g.length); const e = o.clone().lerp(m, 0.68), k = o.clone().lerp(e, 0.5); k.y += o.distanceTo(e) * 0.14 * subidas; k.x += (r() - 0.5) * 0.3; k.z += (r() - 0.5) * 0.3; const C = curva(o, k, e, 3), g = Math.max(0.016, g0 * 0.36); ramas.push([C, C.map((_, i) => g * lerp(1, 0.42, i / 3)), fase]); for (const p of s.g) { const a0 = C[2 + (r() < 0.6 ? 1 : 0)], kk = a0.clone().lerp(p, 0.5); kk.y += a0.distanceTo(p) * 0.12 * subidas; ramitas.push([curva(a0, kk, p, 2), [g * 0.42, g * 0.3, 0.006], fase]); } });
    }
    for (const p of pts) { const C = []; for (let k = 0; k < cartas; k++) { const o = V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(hoja * 0.55).add(p), out = o.clone().sub(l.c).multiplyScalar(0.7 / l.a).add(o.clone().sub(centro).multiplyScalar(0.5 / R)).normalize(), up = V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.5).addScaledVector(out, fuera); up.y += -cae + 0.12; up.normalize(); const cara = out.addScaledVector(V(r() - 0.5, r() - 0.5, r() - 0.5), 0.8); cara.addScaledVector(up, -cara.dot(up)); if (cara.lengthSq() < 0.01) cara.set(up.y, up.z, up.x); C.push([o, up, cara.normalize(), hoja * (0.8 + r() * 0.4), r() < 0.5 ? 0 : 1]); } grupos.push([p, l, C, fase]); }
  }
  const aoRama = (q) => clamp(1.06 - 0.5 * smoothstep(centro.y - H * 1.05, centro.y, q.y)) * (0.66 + 0.34 * smoothstep(-0.1, 0.9, q.y)), cop = Math.max(0.1, alto);
  return [0, 1, 2].map((lod) => {
    const M = new Malla(), k = [1, 1.34, lejos][lod]; M.tubo(lod === 2 ? TP.filter((_, i) => i % 3 !== 2) : TP, lod === 2 ? TR.filter((_, i) => i % 3 !== 2) : TR, [12, 7, 4][lod], { nu, tile, raiz: lod < 2 ? raiz : 0, ao: aoRama });
    for (const [P, Q, f] of gajos) { const s = lod === 2 ? [0, 3, 5] : lod ? [0, 2, 4, 5] : [0, 1, 2, 3, 4, 5]; M.tubo(s.map((i) => P[i]), s.map((i) => Q[i]), [7, 4, 3][lod], { nu: Math.max(1, Math.round(nu * 0.5)), tile, flex: [0, 0.35], fase: f, ao: aoRama }); }
    if (lod < 2) for (const [P, Q, f] of ramas) M.tubo(lod ? [P[0], P[2], P[3]] : P, lod ? [Q[0], Q[2], Q[3]] : Q, [5, 3][lod], { tile, flex: [0.2, 0.55], fase: f, ao: aoRama });
    if (!lod) for (const [P, Q, f] of ramitas) M.tubo(P, Q, 3, { tile, flex: [0.5, 0.8], fase: f, ao: aoRama });
    for (const [gi, [p, l, C, f]] of grupos.entries()) for (const [ci, [o, up, cara, h, tile2]] of C.entries()) {
      if (lod === 1 && (ci + gi) % 2) continue; if (lod === 2 && ci) continue;
      const s = (q, n) => { n.copy(q).sub(p).multiplyScalar(0.5 / hoja).addScaledVector(V().copy(q).sub(l.c), 0.75 / l.a).addScaledVector(V().copy(q).sub(centro), 0.55 / R); n.y += 0.28; n.normalize(); const d = Math.hypot((q.x - centro.x) / R, (q.y - centro.y) / H, (q.z - centro.z) / R), e = V().copy(q).sub(l.c); e.x /= l.a; e.y /= l.b; e.z /= l.a; return lerp(0.4, 1, smoothstep(0.3, 1, d)) * lerp(0.5, 1, smoothstep(0.35, 1.05, e.length())) * lerp(0.68, 1, smoothstep(-1, 0.7, e.y)); };
      M.carta(o.clone().addScaledVector(up, -h * k * 0.38), up, cara, h * k, h * k, tile2, lod === 0 ? 3 : 2, s, 0.9, f);
    }
    return M.geometria();
  });
}

/** Rueda de lóbulos alrededor del tronco. */
const rueda = (r, n, rad, y, a, b, k, giro = r() * 6.28) => Array.from({ length: n }, (_, i) => { const q = giro + (i / n) * 6.283 + (r() - 0.5) * 0.5, d = rad * (0.82 + r() * 0.36); return [Math.cos(q) * d, y + (r() - 0.5) * 0.9, Math.sin(q) * d, a * (0.82 + r() * 0.36), b * (0.85 + r() * 0.3), k + Math.round((r() - 0.5) * 2)]; });

function abeto(seed) {
  const r = mulberry32(seed), H = 13, F = []; for (let l = 0; l < 25; l++) { const t = l / 24, y = 1.3 + t * (H - 2.1), R = (1 - t) * 3.1 + 0.5, n = Math.round(lerp(7, 4, t)); for (let i = 0; i < n; i++) F.push([y + (r() - 0.5) * 0.4, (i / n) * 6.283 + l * 1.9 + r() * 0.6, lerp(-0.22, 0.75, t * t) + (r() - 0.5) * 0.25, R * (0.72 + r() * 0.45), t, r() < 0.5 ? 0 : 1]); }
  return [0, 1, 2].map((lod) => { const M = new Malla(), y = [-0.3, 0.3, H * 0.3, H * 0.65, H]; M.tubo(y.map((v) => V(0, v, 0)), [0.27, 0.22, 0.16, 0.09, 0.02], [9, 6, 4][lod], { nu: 2, raiz: lod < 2 ? 0.5 : 0, ao: (q) => 0.55 + 0.3 * (q.y / H) });
    F.forEach(([h, az, e, L, t, k], i) => { if (lod === 1 && i % 5 > 2) return; if (lod === 2 && i % 3) return; const g = [1, 1.16, 1.3][lod]; M.fronda(V(0, h, 0), az, e, L * (lod === 2 ? 1.05 : 1), L * 0.92 * g + 0.15, 0.55 * (1 - t), lod ? 1 : 2, 0.35, [k * 0.5 + BORDE, k * 0.5 + 0.5 - BORDE], 3, 0.55 + 0.45 * t, 0.5, (i * 0.618) % 1, 0.62); });
    return M.geometria(); });
}
/** Palmera de la rambla: tronco grueso con marcas en rombo, corona tupida y hojas secas colgando. */
function phoenix(seed) {
  const r = mulberry32(seed), H = 8.6, top = V(0.22, H, 0.08), F = Array.from({ length: 62 }, (_, i) => { const t = i / 61; return [i * GOLD, lerp(1.35, -0.62, Math.pow(t, 0.8)) + (r() - 0.5) * 0.2, 3.3 + r() * 0.7, lerp(0.75, 1.15, t) + r() * 0.25, t]; }), S = Array.from({ length: 16 }, (_, i) => [i * GOLD + 0.4, -0.95 - r() * 0.35, 1.7 + r() * 0.8]);
  return [0, 1, 2].map((lod) => { const M = new Malla(), y = [-0.3, 0.25, 0.9, H * 0.35, H * 0.7, H - 0.9, H - 0.35, H + 0.1]; M.tubo(y.map((v) => V(0.22 * Math.pow(clamp(v / H), 2), v, 0.08 * clamp(v / H))), [0.46, 0.4, 0.33, 0.31, 0.32, 0.36, 0.5, 0.26], [14, 8, 5][lod], { nu: 1, tile: 1.7, raiz: lod < 2 ? 0.25 : 0, ao: (q) => 0.95 - 0.45 * smoothstep(H - 2.2, H, q.y) });
    F.forEach(([az, e, L, cae, t], i) => { if (lod === 1 && i % 2) return; if (lod === 2 && i % 4) return; M.fronda(top, az, e, L, [1.0, 1.25, 1.7][lod], cae, [6, 4, 2][lod], 0.42, [BORDE * 0.5, 0.5 - BORDE * 0.5], 3, lerp(1, 0.52, t), 0.75, (i * 0.618) % 1, 0.1); });
    if (lod < 2) S.forEach(([az, e, L], i) => { if (lod && i % 2) return; M.fronda(V(top.x, H - 0.25, top.z), az, e, L, 0.8, 0.3, 2, 0.2, [0.5 + BORDE * 0.5, 1 - BORDE * 0.5], 3, 0.5, 0.3, (i * 0.618) % 1, 0.1); });
    return M.geometria(); });
}
/** Palmera alta y fina (Washingtonia): abanicos y pollera de hojas secas. */
function washi(seed) {
  const r = mulberry32(seed), H = 11.4, bx = 0.3 + r() * 0.3, top = V(bx, H, 0.1), F = Array.from({ length: 34 }, (_, i) => { const t = i / 33; return [i * GOLD, lerp(1.3, -0.5, Math.pow(t, 0.85)) + (r() - 0.5) * 0.25, 1.75 + r() * 0.35, t]; }), S = Array.from({ length: 26 }, (_, i) => [i * GOLD, -1.1 - r() * 0.3, 1.25 + r() * 0.4, H - 0.2 - (i / 26) * 1.5]);
  return [0, 1, 2].map((lod) => { const M = new Malla(), y = [-0.3, 0.2, 1, H * 0.35, H * 0.7, H]; M.tubo(y.map((v) => V(bx * Math.pow(clamp(v / H), 1.8), v, 0.1 * clamp(v / H))), [0.34, 0.28, 0.21, 0.17, 0.15, 0.15], [11, 7, 4][lod], { nu: 1, tile: 1.5, raiz: lod < 2 ? 0.35 : 0, ao: (q) => 0.97 - 0.4 * smoothstep(H - 2.4, H - 0.6, q.y) });
    F.forEach(([az, e, L, t], i) => { if (lod === 1 && i % 5 > 2) return; if (lod === 2 && i % 3) return; const g = [1, 1.15, 1.4][lod]; M.fronda(top, az, e, L * (lod === 2 ? 1.08 : 1), 1.45 * g, 0.9, lod === 0 ? 3 : 2, 0.3, [BORDE, 0.5 - BORDE], 3, lerp(1, 0.6, t), 0.7, (i * 0.618) % 1, 0.15); });
    S.forEach(([az, e, L, h], i) => { if (lod && i % (lod + 1)) return; M.fronda(V(top.x, h, top.z), az, e, L, 0.9 * (1 + lod * 0.2), 0.25, 1, 0.25, [0.5 + BORDE, 1 - BORDE], 3, 0.62, 0.2, (i * 0.618) % 1, 0.4); });
    return M.geometria(); });
}

/** Cada especie: textura de hojas, corteza, cuántos ejemplares distintos, matiz [r, g, b] y su geometría en 3 versiones. */
export const ESPECIES = {
  platano: { n: 2, hojas: 'platano', corteza: 'platano', tono: [1.04, 1, 0.84], hacer: (s) => copa({ alto: 4.7, radio: 0.27, hoja: 1.3, cartas: 5, sale: [0.74, 1], nu: 2, lob: (r) => [[(r() - 0.5) * 0.8, 8.4, (r() - 0.5) * 0.8, 1.75, 1.35, 13], ...rueda(r, 5, 2.25, 6.9, 1.6, 1.3, 11), ...rueda(r, 3, 2.7, 5.5, 1.25, 0.95, 7)] }, s) },
  tipa: { n: 1, hojas: 'tipa', corteza: 'tipa', tono: [1.1, 1.04, 0.72], hacer: (s) => copa({ alto: 4.1, radio: 0.34, hoja: 1.5, cartas: 5, sale: [0.8, 1], nu: 2, torcido: 0.6, subidas: 1.15, fuera: 0.8, cae: 0.12, lob: (r) => [[(r() - 0.5) * 1.2, 9.3, (r() - 0.5) * 1.2, 1.9, 0.85, 10], ...rueda(r, 4, 2.2, 8.7, 1.65, 0.85, 9), ...rueda(r, 5, 4.0, 7.5, 1.55, 0.75, 8)] }, s) },
  // palo borracho en flor: copa redonda y rosada
  palo: { n: 1, hojas: 'palo', corteza: 'paraiso', tono: [0.98, 0.94, 1.22], hacer: (s) => copa({ alto: 2.7, radio: 0.4, hoja: 1.3, cartas: 6, sale: [0.8, 1], nu: 2, torcido: 0.3, subidas: 1, cae: 0.3, lob: (r) => [[0, 6.4, 0, 1.7, 1.05, 12], ...rueda(r, 5, 2.1, 5.3, 1.5, 1.05, 12), ...rueda(r, 4, 2.7, 3.9, 1.15, 0.8, 8)] }, s) },
  otonal: { n: 1, hojas: 'otonal', corteza: 'paraiso', tono: [1.04, 0.98, 0.8], hacer: (s) => copa({ alto: 2.6, radio: 0.22, hoja: 1.15, cartas: 4, sale: [0.8, 1], nu: 2, torcido: 0.4, subidas: 1, cae: 0.2, lob: (r) => [[0, 6, 0, 1.4, 0.95, 10], ...rueda(r, 5, 1.9, 5, 1.3, 0.95, 10)] }, s) },
  pelado: { n: 2, hojas: 'otonal', corteza: 'paraiso', tono: [0.92, 0.88, 0.84], hacer: (s) => copa({ alto: 2.3, radio: 0.24, hoja: 0.62, cartas: 1, sale: [0.8, 1], nu: 2, torcido: 0.5, subidas: 1.2, cae: 0, lob: (r) => [[0, 6, 0, 1.5, 1.3, 15], ...rueda(r, 6, 1.9, 5.1, 1.4, 1.25, 14)] }, s) }, // sin hojas: sólo el ramaje
  paraiso: { n: 1, hojas: 'paraiso', corteza: 'paraiso', tono: [0.96, 1, 0.84], hacer: (s) => copa({ alto: 2.9, radio: 0.23, hoja: 1.35, cartas: 5, sale: [0.84, 1], nu: 2, torcido: 0.35, subidas: 1, cae: 0.18, lob: (r) => [[0, 6.6, 0, 1.6, 0.95, 11], ...rueda(r, 5, 2.05, 5.6, 1.45, 0.95, 11), ...rueda(r, 3, 2.7, 4.6, 1.0, 0.65, 5)] }, s) },
  eucalipto: { n: 1, hojas: 'eucalipto', corteza: 'eucalipto', tono: [0.95, 1, 0.95], hacer: (s) => copa({ alto: 10.2, radio: 0.36, hoja: 1.4, cartas: 5, sale: [0.3, 1], guia: true, nu: 2, tile: 2.2, torcido: 0.5, cae: 0.85, fuera: 0.45, subidas: 1.4, lob: (r) => [[0.3, 12.2, 0, 1.35, 1.4, 11], ...rueda(r, 3, 1.7, 10.4, 1.25, 1.15, 9), ...rueda(r, 3, 2.3, 8.2, 1.25, 1.05, 9), ...rueda(r, 2, 2.4, 6.0, 1.0, 0.8, 6)] }, s) },
  pino: { n: 1, hojas: 'pino', corteza: 'pino', tono: [1, 1, 0.9], hacer: (s) => copa({ alto: 9.2, radio: 0.27, hoja: 1.25, cartas: 5, sale: [0.45, 1], guia: true, nu: 2, torcido: 0.55, subidas: 0.7, fuera: 0.9, cae: -0.35, lob: (r) => [[0.4, 10.7, 0, 1.4, 0.8, 11], ...rueda(r, 4, 1.75, 9.6, 1.3, 0.7, 9), ...rueda(r, 4, 2.3, 8.0, 1.15, 0.6, 7), ...rueda(r, 2, 1.9, 6.4, 0.85, 0.45, 4)] }, s) },
  cipres: { n: 1, hojas: 'cipres', corteza: 'pino', tono: [0.95, 1, 0.92], hacer: (s) => copa({ alto: 8.4, radio: 0.17, hoja: 1.05, cartas: 4, sinRamas: true, guia: true, nu: 1, torcido: 0.05, fuera: 0.25, cae: -1.1, lejos: 1.7, lob: () => [[0, 1.7, 0, 0.72, 1.3, 13], [0, 3.4, 0, 0.84, 1.4, 14], [0, 5.2, 0, 0.72, 1.4, 12], [0, 6.9, 0, 0.5, 1.3, 9], [0, 8.4, 0, 0.24, 1.0, 5]] }, s) },
  abeto: { n: 1, hojas: 'abeto', corteza: 'abeto', tono: [0.95, 1, 0.94], hacer: abeto },
  phoenix: { n: 1, hojas: 'phoenix', corteza: 'palma', tono: [1, 1, 0.88], hacer: phoenix },
  washi: { n: 1, hojas: 'washi', corteza: 'washi', tono: [1, 1, 0.88], hacer: washi },
};
