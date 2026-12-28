// Ruido simplex 2D (Ashima/Gustavson, dominio público MIT) + campo de charcos.
export const NOISE_GLSL = /* glsl */ `
vec3 sk_mod289(vec3 x){ return x - floor(x / 289.0) * 289.0; }
vec2 sk_mod289(vec2 x){ return x - floor(x / 289.0) * 289.0; }
vec3 sk_permute(vec3 x){ return sk_mod289((x * 34.0 + 10.0) * x); }
float snoise(vec2 v){
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz; x12.xy -= i1;
  i = sk_mod289(i);
  vec3 p = sk_permute(sk_permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m; m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 a0 = x - floor(x + 0.5);
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
float fbm(vec2 p, int oct){
  float a = 0.5, v = 0.0;
  for (int i = 0; i < 8; i++) { if (i >= oct) break; v += a * snoise(p); p = p * 2.03 + vec2(13.7, -7.3); a *= 0.5; }
  return v;
}
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
`;

// Agua acumulada: FBM estirado a lo largo de la vía + roderas de cada carril + cunetas.
// p = (lat, s) en metros. Espejo exacto de waterAt() en utils/math.js.
export const PUDDLE_GLSL = /* glsl */ `
float puddleField(vec2 p){
  vec2 q = p * vec2(0.16, 0.055);
  float n = snoise(q) * 0.62 + snoise(q * 2.7 + 17.3) * 0.28 + snoise(q * 6.1 - 4.1) * 0.1;
  float lane = abs(fract(p.x / 3.5) - 0.5) * 3.5;
  float r = (lane - 0.8) / 0.35;
  return n + exp(-r * r) * 0.2 + smoothstep(anchoAt(p.y) - 1.9, anchoAt(p.y), abs(p.x)) * 0.5;
}
`;
