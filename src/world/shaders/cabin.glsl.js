/*
 * Lo que se ve a través de los vidrios de un vehículo, sin geometría ni transparencias: desde cada píxel del vidrio se sigue
 * la mirada dentro de una cabina descrita por distancias (butacas, volante, conductor, pasajeros) hasta chocar o salir por
 * la ventanilla de enfrente. Espacio del modelo: la trompa mira a -Z y el conductor va a la izquierda (-X).
 */
export const CABIN_GLSL = /* glsl */ `
uniform vec4 uCabA, uCabB, uCabC; // z delantera, z trasera, semiancho, techo · cintura, asiento, z primera fila, paso · filas, x de butaca, gente, semilla
uniform float uCabLamp, uLed[64], uLedN, uLedDark; varying vec3 vRay;
float cH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float cBox(vec3 p, vec3 b, float r){ vec3 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, max(d.y, d.z)), 0.0) - r; }
float cCap(vec3 p, vec3 a, vec3 b, float r){ vec3 q = p - a, k = b - a; return length(q - k * clamp(dot(q, k) / dot(k, k), 0.0, 1.0)) - r; }
/* x = distancia, y = material: 1 tapizado, 2 piel, 3 ropa, 4 plástico, 5 pelo */
vec2 cMap(vec3 p, out float who){
  float row = clamp(floor((p.z - uCabB.z) / uCabB.w + 0.5), 0.0, uCabC.x - 1.0), side = p.x < 0.0 ? 0.0 : 1.0;
  vec3 q = vec3(abs(p.x) - uCabC.y, p.y - uCabB.y, p.z - uCabB.z - row * uCabB.w); vec3 b = q; b.z -= (q.y - 0.05) * 0.2;
  float d = min(cBox(b - vec3(0.0, 0.3, 0.06), vec3(0.23, 0.3, 0.06), 0.05), cBox(q - vec3(0.0, 0.0, -0.22), vec3(0.23, 0.07, 0.26), 0.05)); d = min(d, cBox(b - vec3(0.0, 0.7, 0.05), vec3(0.12, 0.09, 0.05), 0.04));
  vec2 r = vec2(d, 1.0); who = cH(vec2(row * 3.0 + side, uCabC.w));
  bool driver = row < 0.5 && side < 0.5 && uCabC.z > 0.0;
  if (driver || who < uCabC.z - 0.15) {
    vec3 h = q - vec3((who - 0.5) * 0.06, 0.70, -0.13); float head = length(h * vec3(1.12, 0.88, 1.0)) - 0.105, hair = max(length((h - vec3(0.0, 0.025, 0.02)) * vec3(1.1, 0.95, 1.0)) - 0.118, -h.y - h.z * -0.9 - 0.01);
    float body = cCap(q, vec3(0.0, 0.18, -0.07), vec3(0.0, 0.42, -0.06), 0.165); body = min(body, cCap(vec3(abs(q.x), q.yz), vec3(0.2, 0.46, -0.07), vec3(0.24, 0.2, driver ? -0.3 : -0.12), 0.055));
    body = min(body, cCap(q, vec3(0.0, 0.5, -0.09), vec3(0.0, 0.62, -0.12), 0.055));
    if (head < r.x) r = vec2(head, 2.0); if (hair < r.x) r = vec2(hair, 5.0); if (body < r.x) r = vec2(body, 3.0);
  }
  if (row < 0.5 && side < 0.5) { vec3 w = q - vec3(0.0, 0.33, -0.56); w.yz = mat2(0.94, -0.34, 0.34, 0.94) * w.yz; float ring = length(vec2(length(w.xy) - 0.18, w.z)) - 0.016; if (ring < r.x) r = vec2(ring, 4.0); }
  float dash = cBox(p - vec3(0.0, uCabB.x - 0.16, uCabA.x + 0.2), vec3(uCabA.z, 0.16, 0.36), 0.08); if (dash < r.x) r = vec2(dash, 4.0);
  return r;
}
/* rgb = luz que llega del interior; a = cuánto se ve la calle por la ventanilla de enfrente */
vec4 cabin(vec3 ro, vec3 rd, vec3 amb, float lamp, float detail){
  vec3 lo = vec3(-uCabA.z, uCabB.y - 0.35, uCabA.x), hi = vec3(uCabA.z, uCabA.w, uCabA.y), inv = 1.0 / (rd + vec3(equal(rd, vec3(0.0))) * 1e-4);
  vec3 tb = max((lo - ro) * inv, (hi - ro) * inv); float tx = max(min(tb.x, min(tb.y, tb.z)), 0.0), t = 0.02, who = 0.0, ww = 0.0; vec4 res; vec2 m = vec2(1.0, 0.0); vec3 sky = amb * 1.25 + vec3(1.0, 0.92, 0.78) * lamp;
  if (detail > 0.0) for (int i = 0; i < 26; i++) { m = cMap(ro + rd * t, who); if (m.x < 0.006 || t > tx) break; t += max(m.x, 0.012); }
  if (t < tx && m.x < 0.03 && detail > 0.0) {
    vec3 p = ro + rd * t, cloth = 0.5 + 0.5 * cos(6.283 * (who * 7.0 + vec3(0.0, 0.33, 0.67))); float up = clamp((cMap(p + vec3(0.0, 0.09, 0.0), ww).x - m.x) / 0.09, 0.0, 1.0), sd = clamp((cMap(p - rd * 0.09, ww).x - m.x) / 0.09, 0.0, 1.0);
    vec3 c = m.y < 1.5 ? vec3(0.11, 0.108, 0.11) : m.y < 2.5 ? mix(vec3(0.30, 0.17, 0.11), vec3(0.52, 0.34, 0.25), fract(who * 5.3)) : m.y < 3.5 ? mix(vec3(0.16), cloth, 0.35) * 0.8 : m.y < 4.5 ? vec3(0.03) : vec3(0.035, 0.025, 0.02);
    res = vec4(c * sky * (0.22 + 0.55 * up + 0.35 * sd), 0.0);
  } else {
  vec3 e = ro + rd * tx; float win = smoothstep(uCabB.x - 0.01, uCabB.x + 0.02, e.y) * (1.0 - smoothstep(uCabA.w - 0.1, uCabA.w - 0.07, e.y));
  float z = (e.z - uCabB.z) / uCabB.w; if (abs(rd.x) * tx > 0.3 && abs(e.z - uCabA.x) > 0.02 && abs(e.z - uCabA.y) > 0.02) win *= smoothstep(0.05, 0.075, abs(fract(z + 0.4) - 0.5) * uCabB.w * step(-0.6, z) + step(z, -0.6)); // parantes
  if (abs(e.x) > uCabA.z - 0.02 || abs(e.z - uCabA.x) < 0.02 || abs(e.z - uCabA.y) < 0.02) res = vec4(vec3(0.035) * sky * (1.0 - win), win);
  else res = vec4((e.y > uCabB.x ? vec3(0.16, 0.155, 0.145) * (0.35 + lamp) : vec3(0.018)) * sky, 0.0);
  }
  return res;
}`;
