export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Interpolación exponencial independiente del framerate. */
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash determinista [0,1) para (entero, sal). Coloca props sin guardar estado. */
export function hash(i, salt = 0) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995); h ^= h >>> 15; h = Math.imul(h, 0x27d4eb2d); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// --- Simplex 2D -----------------------------------------------------------------------------
// Port exacto del snoise() de shaders/noise.glsl.js: la permutación usa enteros < 2^24, así que
// CPU y GPU coinciden y la física sabe si un patín está pisando el mismo charco que se dibuja.
const m289 = (x) => x - Math.floor(x / 289) * 289;
const perm = (x) => m289((x * 34 + 10) * x);
const fract = (x) => x - Math.floor(x);

export function snoise(vx, vy) {
  const s = (vx + vy) * 0.366025403784439;
  let ix = Math.floor(vx + s), iy = Math.floor(vy + s);
  const t = (ix + iy) * 0.211324865405187;
  const x0 = vx - ix + t, y0 = vy - iy + t;
  const i1x = x0 > y0 ? 1 : 0, i1y = 1 - i1x;
  const x1 = x0 + 0.211324865405187 - i1x, y1 = y0 + 0.211324865405187 - i1y;
  const x2 = x0 - 0.577350269189626, y2 = y0 - 0.577350269189626;
  ix = m289(ix); iy = m289(iy);
  const corner = (x, y, ox, oy) => {
    let m = Math.max(0.5 - (x * x + y * y), 0);
    if (m === 0) return 0;
    const p = perm(perm(iy + oy) + ix + ox);
    m *= m; m *= m;
    const gx = 2 * fract(p * 0.024390243902439) - 1;
    const h = Math.abs(gx) - 0.5;
    const a0 = gx - Math.floor(gx + 0.5);
    return m * (1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h)) * (a0 * x + h * y);
  };
  return 130 * (corner(x0, y0, 0, 0) + corner(x1, y1, i1x, i1y) + corner(x2, y2, 1, 1));
}

export function fbm(x, y, oct = 5, gain = 0.5, lac = 2.03) {
  let a = 0.5, v = 0;
  for (let i = 0; i < oct; i++) { v += a * snoise(x, y); x = x * lac + 13.7; y = y * lac - 7.3; a *= gain; }
  return v;
}

/** Umbral del campo de charcos para un nivel 0..1 (mismo cálculo que en el shader). */
export const puddleThreshold = (level) => lerp(1.15, -0.2, level);

/** Profundidad de agua 0..1 en coordenadas de pista. Debe coincidir con puddleField() en GLSL. */
export function waterAt(lat, s, level, half = 10.5) {
  const qx = lat * 0.16, qy = s * 0.055;
  let n = snoise(qx, qy) * 0.62 + snoise(qx * 2.7 + 17.3, qy * 2.7 + 17.3) * 0.28 + snoise(qx * 6.1 - 4.1, qy * 6.1 - 4.1) * 0.1;
  const lane = Math.abs(fract(lat / 3.5) - 0.5) * 3.5;
  const r = (lane - 0.8) / 0.35;
  n += Math.exp(-r * r) * 0.2 + smoothstep(half - 1.9, half, Math.abs(lat)) * 0.5;
  const th = puddleThreshold(level);
  return smoothstep(th, th + 0.24, n);
}
