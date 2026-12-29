import { LAMP_H, LAMP_LAT, LAMP_SPACING, MAX_ROAD_CARS } from '../../config.js';
import { NOISE_GLSL, PUDDLE_GLSL } from './noise.glsl.js';
import { ANCHO_GLSL } from '../Calzada.js';

const f = (x) => x.toFixed(4);

/** Iluminación analítica de TODAS las farolas (no sólo las cercanas): están en posiciones conocidas de la pista. */
export const LAMPS_GLSL = /* glsl */ `
uniform vec3 uLampColor;
vec3 lampPools(vec2 p){
  float k0 = floor(p.y / ${f(LAMP_SPACING)}), sum = 0.0;
  for (int i = -1; i <= 2; i++) {
    float k = k0 + float(i);
    float side = mod(k, 2.0) < 0.5 ? 1.0 : -1.0;
    vec2 d = vec2(p.x - side * (${f(LAMP_LAT)} - uCentro.w), p.y - k * ${f(LAMP_SPACING)});
    float c = ${f(LAMP_H * LAMP_H)} / (dot(d, d) + ${f(LAMP_H * LAMP_H)});
    sum += c * c * c;
  }
  return uLampColor * sum;
}
`;

export const ROAD_VERT_PARS = /* glsl */ `
varying vec2 vRoad;
varying vec4 vPlanarPos;
uniform mat4 uPlanarMatrix;
`;
export const ROAD_VERT_MAIN = /* glsl */ `
vRoad = uv;
vPlanarPos = uPlanarMatrix * modelMatrix * vec4(transformed, 1.0);
`;

export const ROAD_FRAG_PARS = /* glsl */ `
varying vec2 vRoad;
varying vec4 vPlanarPos;
uniform sampler2D uMacro, uPlanarTex;
uniform float uTime, uRain, uPuddleTh, uPlanarOn, uFlash, uWet; uniform vec2 uCross[5]; uniform vec4 uSlab; uniform vec3 uVia, uTierra; // uTierra: calle de tierra desde, hasta; 0 = sin rayas pintadas.
// uSlab: dos tramos de hormigón (s). uVia: mano única desde, hasta; 1 = una sola línea amarilla
// uWet: 0 seco, 1 empapado
uniform vec2 uTile, uFocal;
uniform vec4 uCars[${MAX_ROAD_CARS}];   // lat, s, semiancho, semilargo
uniform vec3 uRiders[6];                 // lat, s, opacidad de la sombra de contacto
uniform vec4 uCarFx[${MAX_ROAD_CARS}];  // sentido, luz trasera, faros, velocidad
${NOISE_GLSL}
${ANCHO_GLSL}
${PUDDLE_GLSL}
${LAMPS_GLSL}

float band(float d, float w, float fw){ return clamp((w + fw * 0.5 - abs(d)) / fw, 0.0, 1.0) * min(1.0, 2.0 * w / fw); }

// Una gota por celda y ciclo: anillo que se expande, con tren de ondas y amortiguación.
vec2 rippleLayer(vec2 p, float t, float seed){
  vec2 c = floor(p), g = fract(p) - 0.5;
  float phase = t + hash12(c + seed);
  float cyc = floor(phase), ph = phase - cyc;
  vec2 rnd = hash22(c + seed * 7.0 + mod(cyc, 61.0) * 3.17);
  if (rnd.x > uRain) return vec2(0.0);           // con menos lluvia caen menos gotas
  vec2 d = g - (rnd - 0.5) * 0.42;
  float r = length(d) + 1e-4, x = (r - ph * 0.34) * 34.0;
  float wave = cos(x * 1.35) * exp(-x * x * 0.16);
  float fade = (1.0 - ph) * (1.0 - ph) * (1.0 - smoothstep(0.36, 0.5, max(abs(g.x), abs(g.y))));
  return d / r * wave * fade;
}
vec2 rainRipples(vec2 p){
  vec2 n = rippleLayer(p * 1.7, uTime * 1.15, 1.0);
  n += rippleLayer(p * 2.3 + 5.3, uTime * 1.35 + 0.37, 2.0);
  n += rippleLayer(p * 3.1 + 9.1, uTime * 1.6 + 0.71, 3.0) * 0.8;
  n += rippleLayer(p * 4.3 + 2.7, uTime * 1.9 + 0.13, 4.0) * 0.6;
  return n;
}

// Flecha de sentido único: una por carril cada 46 m.
float wayArrow(vec2 p, float fw){
  vec2 q = vec2(mod(p.x, 3.5) - 1.75, mod(p.y, 46.0) - 23.0);
  float shaft = max(abs(q.x) - 0.09, abs(q.y + 0.7) - 1.5), head = max(abs(q.x) - (2.4 - q.y) * 0.31, 0.8 - q.y);
  return 1.0 - smoothstep(-fw, fw, min(shaft, head));
}
// Bicicleta pintada en el piso, vista por quien viene pedaleando; adelante lleva una punta de flecha.
float tramo(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }
float biciSuelo(vec2 q){
  vec2 p = vec2(q.x, (q.y + 0.5) * 0.52); float r = 0.032;
  float d = min(abs(length(p - vec2(-0.25, 0.0)) - 0.16), abs(length(p - vec2(0.25, 0.0)) - 0.16));
  d = min(d, min(tramo(p, vec2(-0.25, 0.0), vec2(-0.1, 0.27)), min(tramo(p, vec2(-0.1, 0.27), vec2(0.16, 0.27)), min(tramo(p, vec2(0.0, 0.0), vec2(0.16, 0.27)), min(tramo(p, vec2(-0.1, 0.27), vec2(0.0, 0.0)), min(tramo(p, vec2(-0.25, 0.0), vec2(0.0, 0.0)), min(tramo(p, vec2(0.25, 0.0), vec2(0.14, 0.38)), tramo(p, vec2(0.14, 0.38), vec2(0.27, 0.4)))))))));
  float punta = abs(abs(q.x) * 0.9 + q.y - 1.7) - 0.11; return min(d - r, max(punta, abs(q.x) - 0.34));
}
vec3 planarTap(vec2 uv, float lod){ return textureLod(uPlanarTex, clamp(uv, 0.002, 0.998), lod).rgb; }
`;

// Reemplaza map_fragment: albedo, agua, pintura vial. Deja variables para los chunks siguientes.
export const ROAD_ALBEDO = /* glsl */ `
vec2 rp = vRoad; float ancho = anchoAt(rp.y), eje = ejeAt(rp.y), ax = abs(rp.x), centro = centroAt(rp.y), axl = max(abs(rp.x - centro) - eje, 0.0); // axl: metros desde el borde de la ciclovía
float camDist = length(vViewPosition);
vec4 macro = texture2D(uMacro, vec2(sign(rp.x - centro) * axl / 21.0 + 0.5, rp.y / 42.0));
vec2 tuv = rp * uTile;
vec4 orm = texture2D(roughnessMap, tuv);
vec3 alb = texture2D(map, tuv).rgb;
float big = texture2D(map, tuv * 0.171 + 0.37).g;       // segunda escala: rompe la repetición
alb *= 0.55 + big * 9.0;
alb = mix(alb, alb * 0.5, macro.g * 0.75);              // parches nuevos, más oscuros
alb *= 1.0 - 0.5 * macro.a;                             // aceite en el centro del carril
// Huellas sutiles de rodadura por carril (dos bandas más oscuras/gastadas donde pasan los neumáticos)
float laneOff = abs(mod(axl, 3.5) - 1.75);
float ruts = exp(-pow((laneOff - 0.82) * 3.6, 2.0)) * smoothstep(0.15, 0.45, axl) * (1.0 - smoothstep(ancho - 0.6, ancho - 0.1, abs(rp.x)));
alb *= 1.0 - ruts * 0.14;
alb = mix(alb, vec3(0.006), macro.r * 0.75);            // brea en las grietas

// --- agua ---
#ifdef LIVIANO
float water = 0.0, film = 0.0; if (uWet > 0.0) { // seco no hay nada que calcular
#endif
float field = puddleField(rp) + (0.5 - orm.b) * 0.1 + macro.r * 0.1;
#ifndef LIVIANO
float
#endif
water = smoothstep(uPuddleTh, uPuddleTh + 0.15, field) * smoothstep(0.0, 0.2, uWet);
#ifndef LIVIANO
float
#endif
film = clamp(0.25 + smoothstep(uPuddleTh - 1.1, uPuddleTh + 0.1, field) * 0.75, 0.0, 1.0) * uWet;
#ifdef LIVIANO
}
#endif

// --- pintura vial gastada, con antialiasing analítico ---
float fwx = max(fwidth(rp.x), 1e-4), fwy = max(fwidth(rp.y), 1e-4);
float dash = clamp((2.0 + fwy * 0.5 - abs(mod(rp.y, 12.0) - 6.0)) / fwy, 0.0, 1.0);
dash = mix(dash, 0.333, clamp(fwy / 6.0, 0.0, 1.0));
float oneway = step(uVia.x, rp.y) * step(rp.y, uVia.y);
if ((rp.y > uSlab.x && rp.y < uSlab.y) || (rp.y > uSlab.z && rp.y < uSlab.w)) { // hormigón: losas con juntas, tonos distintos y bacheos de asfalto
  vec2 slab = vec2(floor((rp.x + 10.5) / 3.5), floor(rp.y / 5.0));
  float tone = hash12(slab + 7.0), patchy = step(0.95, hash12(slab * 1.7 + 3.0));
  vec3 con = vec3(0.150, 0.143, 0.127) * (0.84 + 0.26 * tone) * (0.72 + big * 5.5) * (0.82 + 0.36 * orm.b);
  con *= (1.0 - 0.32 * macro.a) * (1.0 - 0.18 * macro.g) * (1.0 - ruts * 0.12);
  float joint = max(band(mod(rp.y + 2.5, 5.0) - 2.5, 0.022, fwy), band(mod(rp.x + 12.25, 3.5) - 1.75, 0.018, fwx));
  con *= (1.0 - 0.6 * joint) * (1.0 - 0.62 * macro.r);
  alb = mix(con, alb, patchy * 0.85);
}
float white = band(ax - ancho + 0.38, 0.07, fwx) + (band(axl - 3.5, 0.065, fwx) * step(7.2, ancho) + band(axl - 7.0, 0.065, fwx) * step(10.0, ancho - eje)) * dash;
white += (band(rp.x, 0.065, fwx) * dash + wayArrow(rp, max(fwx, fwy * 0.5)) * step(ax, floor(ancho / 3.5) * 3.5)) * oneway;
float yellow = (uVia.z > 0.5 ? band(rp.x, 0.08, fwx) : band(ax - 0.15, 0.06, fwx)) * (1.0 - oneway) * step(eje, 0.02);
white *= uTierra.z; yellow *= uTierra.z; float verde = 0.0;
if (eje > 0.02) { // ciclovía de doble mano: piso verde, bordes blancos, raya cortada al medio y una bicicleta por mano cada 36 m
  float mano = rp.x < 0.0 ? -1.0 : 1.0, f = max(fwx, fwy * 0.4); vec2 q = vec2((rp.x - mano * eje * 0.5) * mano, mod(rp.y * mano, 36.0) - 18.0);
  verde = clamp((eje + fwx * 0.5 - ax) / fwx, 0.0, 1.0);
  float corta = mix(clamp((0.6 + fwy * 0.5 - abs(mod(rp.y, 3.0) - 1.5)) / fwy, 0.0, 1.0), 0.4, clamp(fwy / 2.0, 0.0, 1.0));
  white = max(white, band(ax - eje + 0.07, 0.05, fwx)); white = max(white, band(rp.x, 0.035, fwx) * corta);
  if (abs(q.y) < 2.4 && f < 0.4) white = max(white, 1.0 - smoothstep(-f * 0.6, f * 0.6, biciSuelo(q)));
}
for (int i = 0; i < 5; i++) { // cebras y línea de detención de cada sentido
  float cd = rp.y - uCross[i].x; if (abs(cd) > 8.0) continue;
  float inside = clamp((1.95 + fwy * 0.5 - abs(cd)) / fwy, 0.0, 1.0), bars = clamp((0.3 + fwx * 0.5 - abs(mod(rp.x, 1.2) - 0.6)) / fwx, 0.0, 1.0);
  bars = mix(bars, 0.5, clamp(fwx - 0.5, 0.0, 1.0)) * step(ax, ancho - 0.5);
  float line = clamp((0.2 + fwy * 0.5 - abs(cd * mix(sign(rp.x - centro), 1.0, oneway) + 3.4)) / fwy, 0.0, 1.0) * step(0.3, abs(rp.x - centro)) * step(ax, ancho - 0.5);
  float clean = clamp((3.2 - abs(cd)) * 4.0, 0.0, 1.0); white = max(mix(white, 0.0, clean), max(inside * bars, line)); yellow *= 1.0 - clean;
}
float worn = smoothstep(0.12, 0.6, macro.b * 0.75 + orm.b * 0.4) * (1.0 - macro.r * 0.8) * 0.88;
white *= worn; yellow *= worn;
alb = mix(alb, vec3(0.028, 0.125, 0.052) * (0.8 + big * 2.2), verde * (0.62 + 0.38 * worn / 0.88) * (1.0 - macro.r * 0.8));
if (centro < -0.01) { // calle de barrio: polvo y arena que se juntan contra los cordones, más del lado donde se estaciona
  float polvo = (1.0 - smoothstep(0.1, rp.x > 0.0 ? 2.9 : 1.5, ancho - ax + 2.2 * (snoise(rp * vec2(0.5, 0.09)) * 0.5 + big * 4.0 - 0.5))) * smoothstep(0.0, 1.7, -centro);
  alb = mix(alb, vec3(0.168, 0.128, 0.088) * (0.55 + 2.4 * texture2D(map, tuv * 0.53 + 0.11).g + 1.6 * big), polvo * 0.62);
}
float barro = smoothstep(uTierra.x - 4.0, uTierra.x + 4.0, rp.y + 5.0 * (big - 0.12) * 8.0) * step(rp.y, uTierra.y);
if (barro > 0.0) { // tierra apisonada: huellas claras de las ruedas, pedregullo suelto en el medio y en los bordes
  float gr = texture2D(map, tuv * 0.53 + 0.11).g, n1 = snoise(rp * vec2(0.22, 0.05)), n2 = snoise(rp * vec2(0.9, 0.35) + 7.0), n3 = snoise(vec2(rp.x * 0.35 + 3.0, rp.y * 0.021)), dx = laneOff - 0.82 + 0.34 * snoise(vec2(floor(rp.x / 3.5) * 5.0, rp.y * 0.03)), h = 0.42 * exp(-dx * dx * 7.0) * smoothstep(-0.5, 0.7, n3) + 0.42 * smoothstep(-0.5, 0.9, n1) + 0.12 * n2;
  vec3 seco = mix(vec3(0.150, 0.107, 0.066), vec3(0.236, 0.175, 0.112), clamp(h, 0.0, 1.0)) * (0.62 + 2.2 * gr + 2.4 * big); seco *= mix(1.0, 0.72 + 0.56 * orm.b, 1.0 - smoothstep(12.0, 40.0, camDist));
  alb = mix(alb, seco, barro); white *= 1.0 - barro; yellow *= 1.0 - barro;
}
alb = mix(alb, vec3(0.55, 0.56, 0.54), white);
alb = mix(alb, vec3(0.58, 0.34, 0.035), yellow);
float paint = max(max(white, yellow), verde * 0.55);

alb *= mix(1.0, 0.5, film) * mix(1.0, 0.42, water);     // el agua oscurece el poro y absorbe luz
diffuseColor.rgb = alb * mix(1.45, 1.0, uWet); // seco: gris más claro
`;
export const ROAD_ROUGHNESS = /* glsl */ `
float roughnessFactor = mix(orm.g, 0.45 + 0.2 * orm.g, film);
roughnessFactor -= ruts * 0.10;
roughnessFactor = mix(roughnessFactor, 0.38, paint * 0.7);
roughnessFactor = mix(roughnessFactor, 0.3, water);
`;
export const ROAD_NORMAL = /* glsl */ `
vec3 nb = texture2D(normalMap, tuv).xyz * 2.0 - 1.0;
nb.xy *= 1.0 - water * 0.9;
normal = normalize(tbn * vec3(nb.xy * 0.9, nb.z));
`;
export const ROAD_CC_NORMAL = /* glsl */ `
float near = 1.0 - smoothstep(16.0, 48.0, camDist);
vec2 wn = vec2(0.0);
if (near > 0.0 && uRain > 0.0) wn += rainRipples(rp) * near * 0.42;
float wt = uTime * 1.3;
wn += vec2(snoise(rp * vec2(1.3, 0.7) + vec2(wt * 0.5, wt)), snoise(rp * vec2(0.9, 0.8) + vec2(-wt * 0.7, wt * 0.6) + 31.0)) * 0.012;
if (near > 0.0 && water > 0.02) { // estela en V que abren las ruedas y los patines
  for (int i = 0; i < ${MAX_ROAD_CARS}; i++) {
    vec4 c = uCars[i]; if (c.w <= 0.0) continue; vec2 d = rp - c.xy; d.y *= uCarFx[i].x; float b = c.w * 0.65 - d.y; if (b < 0.0 || b > 16.0 || abs(d.x) > 7.0) continue;
    float e = abs(d.x) - c.z * 0.8 - b * 0.2; wn += vec2(sign(d.x), -0.35) * sin(e * 8.0 - b * 0.6) * exp(-e * e * 0.7 - b * 0.2) * min(uCarFx[i].w * 0.1, 1.0) * near * 0.24;
  }
  for (int i = 0; i < 6; i++) { vec2 d = rp - uRiders[i].xy; float b = -d.y + 0.3; if (b < 0.0 || b > 7.0 || abs(d.x) > 3.0) continue; float e = abs(d.x) - 0.12 - b * 0.16; wn += vec2(sign(d.x), -0.3) * sin(e * 20.0) * exp(-e * e * 7.0 - b * 0.45) * uRiders[i].z * near * 0.16; }
}
wn = wn * (0.12 + 0.88 * water) + nb.xy * (1.0 - water) * 0.34;
clearcoatNormal = normalize(tbn * vec3(wn, 1.0));
`;
export const ROAD_PHYSICAL = /* glsl */ `
float farBlur = smoothstep(14.0, 120.0, camDist);
material.clearcoat = mix((0.35 + 0.65 * film) * smoothstep(0.0, 0.6, uWet), 1.0, water); // seco: sin barniz
material.clearcoatRoughness = clamp(mix(0.4 - 0.2 * film + 0.08 * orm.g, 0.02 + 0.07 * farBlur * uRain, water), 0.02, 1.0);
material.clearcoatF0 = vec3(mix(0.03, 0.06, water)); // agua: IOR 1.33 da 0.02, algo exagerado a propósito
`;
export const ROAD_REFLECTION = /* glsl */ `
if (uPlanarOn > 0.5) {
  vec3 vd = -geometryViewDir;
  vec3 r0 = reflect(vd, nonPerturbedNormal), r1 = reflect(vd, clearcoatNormal);
  vec2 off = clamp(-(r1.xy - r0.xy) * uFocal * 0.36, -0.3, 0.3);
  vec2 puv = vPlanarPos.xy / vPlanarPos.w;
  float rr = material.clearcoatRoughness;
  // Lóbulo especular a ras de suelo: se estira en vertical -> estelas de luz típicas del asfalto mojado.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  float spread = rr * 0.34, lod = rr * 9.0;
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = -2; i <= 2; i++) {
    float k = (float(i) + jitter) / 2.5, w = 1.0 - abs(k) * 0.6;
    acc += planarTap(puv + off + vec2(0.0, k * spread), lod) * w; wsum += w;
  }
  float fres = 1.0 + 0.32 * pow(1.0 - max(dot(-vd, clearcoatNormal), 0.0), 3.0);
  clearcoatRadiance = acc / wsum * 1.2 * fres;
  radiance = mix(radiance, planarTap(puv + off * 0.5, 5.5), 0.55 * uWet);
}
`;
/** Versión del celular: sin relieve ni barniz aparte. Mojado, un reflejo del cielo (o de la calle, si hay) movido por ondas de una textura. */
export const ROAD_LIGHTS_END_LIVIANO = /* glsl */ `
#ifdef LIVIANO
reflectedLight.directDiffuse += BRDF_Lambert(material.diffuseColor) * lampPools(rp);
reflectedLight.directDiffuse *= 1.0 - 0.3 * smoothstep(ancho - 1.15, ancho, ax); reflectedLight.indirectDiffuse *= 1.0 - 0.42 * smoothstep(ancho - 1.15, ancho, ax);
if (uWet > 0.0) {
  vec2 on = (texture2D(roughnessMap, rp * 0.31 + vec2(uTime * 0.05, uTime * 0.11)).rb - texture2D(roughnessMap, rp * 0.37 - vec2(uTime * 0.09, uTime * 0.04)).rb) * (0.10 + 0.25 * uRain) * (1.0 - smoothstep(12.0, 60.0, camDist)); vec2 as = (alb.rg - 0.03) * 0.8;
  vec3 nw = normalize(normal + (viewMatrix * vec4(mix(as, on, water).x, 0.0, mix(as, on, water).y, 0.0)).xyz); float cs = saturate(dot(nw, geometryViewDir)), f1 = 1.0 - cs, fr = f1 * f1; fr = 0.035 + 0.9 * fr * fr * f1; float cubre = mix(0.75 * film, 1.0, water);
  vec3 rl = getIBLRadiance(geometryViewDir, nw, mix(0.34, 0.06, water));
  if (uPlanarOn > 0.5) { vec2 puv = vPlanarPos.xy / vPlanarPos.w; vec2 mv = (nw - normal).xy * uFocal * 0.7; rl = mix(rl, planarTap(puv + clamp(mv, -0.2, 0.2), mix(3.5, 0.6, water)) * 1.15, 0.92); }
  reflectedLight.directDiffuse *= 1.0 - fr * cubre; reflectedLight.indirectDiffuse *= 1.0 - fr * cubre; reflectedLight.indirectSpecular = reflectedLight.indirectSpecular * (1.0 - cubre) + rl * fr * cubre;
}
#endif
`;
export const ROAD_LIGHTS_END = /* glsl */ `
float occ = 1.0;
vec3 E = lampPools(rp);
for (int i = 0; i < ${MAX_ROAD_CARS}; i++) {
  vec4 c = uCars[i], fx = uCarFx[i];
  if (c.w <= 0.0) continue;
  vec2 d = rp - c.xy; d.y *= fx.x;
  vec2 q = abs(d) - c.zw + 0.3;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  occ *= 1.0 - 0.93 * (1.0 - smoothstep(-0.4, 0.65, sd));           // sombra de contacto bajo el auto
  float back = -d.y - c.w, front = d.y - c.w;
  if (back > -0.3 && back < 16.0) {
    float s = d.x / (0.95 + back * 0.42);
    E += vec3(1.0, 0.035, 0.015) * fx.y * exp(-s * s) * exp(-back * 0.3) * smoothstep(-0.3, 0.6, back);
  }
  if (front > -0.2 && front < 60.0) {
    float s = d.x / (1.05 + front * 0.15);
    E += vec3(1.0, 0.93, 0.8) * fx.z * exp(-s * s) * exp(-front * 0.06) * smoothstep(0.0, 5.0, front);
  }
}
for (int i = 0; i < 6; i++) { vec2 d = (rp - uRiders[i].xy) * vec2(2.6, 1.9); occ *= 1.0 - uRiders[i].z * 0.78 * exp(-dot(d, d)); }
// Oclusión ambiental realista en la cuneta/encuentro con el cordón
occ *= 1.0 - 0.42 * smoothstep(ancho - 1.15, ancho, abs(rp.x));
reflectedLight.directDiffuse = reflectedLight.directDiffuse * occ + BRDF_Lambert(material.diffuseColor) * E;
reflectedLight.indirectDiffuse *= occ;
reflectedLight.indirectSpecular *= mix(occ, 1.0, 0.25);
clearcoatSpecularDirect *= occ;
`;
