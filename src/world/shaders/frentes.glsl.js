import * as THREE from 'three';
import { LOOK } from './surface.glsl.js';
import { canvasTexture } from '../ProceduralTextures.js';

/*
 * Fachadas de los barrios uruguayos. Un solo cubo con cornisa y pretil sirve para todo edificio: el dibujo se resuelve en metros
 * sobre cada cara. Las aberturas tienen fondo de verdad (paralaje dentro del muro y sombra del sol en el hueco) y el revoque
 * envejece donde envejece uno real: bajo la cornisa, bajo los antepechos y al pie.
 *
 * Por instancia: aFac = semilla, tipo, caras ciegas, vereda · aTono = color de pintura, terminación.
 * Las cuentas de pisos y panos se repiten en Frentes.js para colgar aires y balcones: si cambian acá, cambian allá.
 */

/** Tipo de frente (aFac.y). */
export const FRENTE = { casa: 0, edificio: 1, vivienda: 2, local: 3, cortina: 4 };
/** Terminación del muro (aTono.w). */
export const MURO = { revoque: 0, ladrillo: 1, gastado: 2 };

const RUBROS = ['FARMACIA', 'PANADERÍA', 'LIBRERÍA', 'ÓPTICA', 'KIOSCO', 'CAFETERÍA', 'TIENDA', 'ZAPATERÍA', 'FERRETERÍA', 'PELUQUERÍA', 'ROTISERÍA', 'LAVADERO', 'BAR', 'JOYERÍA', 'MODAS', 'CASA DE CAMBIO'];
const FIRMAS = ['Koba', 'NEXO', 'Tifa 12', 'zurdo'];
let letras;
/** Rubros genéricos y firmas de aerosol, uno por renglón: solo se usa como máscara. */
function carteles() {
  if (letras) return letras; const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = 512; c.height = 1280;
  x.fillStyle = '#000'; x.fillRect(0, 0, 512, 1280); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  RUBROS.forEach((t, i) => { x.font = `${i % 3 === 1 ? '700 44px Georgia, serif' : i % 3 === 2 ? 'italic 800 44px Arial' : '900 42px Arial Black, Arial'}`; x.fillText(t, 256, i * 64 + 34, 480); });
  FIRMAS.forEach((t, i) => { x.save(); x.translate(256, (16 + i) * 64 + 34); x.transform(2.1, -0.12, -0.3, 1, 0, 0); x.font = `700 ${i % 2 ? 44 : 50}px Segoe Script, Brush Script MT, Comic Sans MS, cursive`; x.fillText(t, 0, 0, 210); x.lineWidth = 3; x.strokeStyle = '#fff'; x.beginPath(); x.moveTo(-95, 24); x.quadraticCurveTo(10, 14, 100, 22); x.stroke(); x.restore(); });
  letras = canvasTexture(c, { repeat: false }); letras.anisotropy = 8; return letras;
}

/** Cubo unitario con lo que no escala aparte, en metros (aOff): cornisa que vuela, pretil y azotea hundida. */
export function frenteGeometry() {
  const pos = [], nor = [], off = [], parte = [], idx = [];
  const quad = (v, n, p) => { const o = pos.length / 3; for (const [a, b] of v) { pos.push(...a); off.push(...b); nor.push(...n); parte.push(p); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const H = 0.34, V = 0.13, T = 0.2, R = -0.5; // alto y vuelo de la cornisa, espesor del pretil, azotea
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const tx = nz, tz = -nx, P = (k, y, out, dy) => [[(nx + tx * k) / 2, y, (nz + tz * k) / 2], [(nx + tx * k) * out, dy, (nz + tz * k) * out]]; // k = −1 izquierda, 1 derecha, vista de frente
    const F = (y0, o0, d0, y1, o1, d1, n, p) => quad([P(-1, y0, o0, d0), P(1, y0, o0, d0), P(1, y1, o1, d1), P(-1, y1, o1, d1)], n, p), N = [nx, 0, nz];
    F(0, 0, 0, 1, 0, -H, N, 0); F(1, V, -H, 1, V, 0, N, 1); F(1, 0, -H, 1, V, -H, [0, -1, 0], 1); F(1, V, 0, 1, -T, 0, [0, 1, 0], 1);
    F(1, -T, 0, 1, -T, R, [-nx, 0, -nz], 1);
  }
  quad([[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, z]) => [[x / 2, 1, z / 2], [-x * T, R, -z * T]]), [0, 1, 0], 2);
  const g = new THREE.BufferGeometry(), A = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); A('position', pos, 3); A('normal', nor, 3); A('aOff', off, 3); A('aParte', parte, 1); g.setIndex(idx); return g;
}

const VERT = /* glsl */ `
attribute vec3 aOff; attribute float aParte; attribute vec4 aFac, aTono; attribute vec3 aZoc;
varying vec3 vFac, vFacN, vMed; varying float vAlt, vPar; flat varying vec4 vDat, vTon; flat varying vec3 vZoc;`;

const FRAG = /* glsl */ `
varying vec3 vFac, vFacN, vMed; varying float vAlt, vPar; flat varying vec4 vDat, vTon; flat varying vec3 vZoc;
uniform float uLit, uLitGain, uShop, uSkin, uWall, uComercio; uniform sampler2D uGrain, uLetras; uniform vec3 uHaze;
float h1(float a){ return fract(sin(a * 91.345 + 4.13) * 4378.5453); }
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
/* cobertura de un rectángulo centrado, filtrada por el tamaño del píxel */
float caja(vec2 p, vec2 h, vec2 w){ vec2 d = clamp((h - abs(p)) / w + 0.5, 0.0, 1.0); return d.x * d.y; }
float linea(float d, float a, float w){ return clamp((a - abs(d)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * a / w + 0.15); }
/* tablillas o barras repetidas cada t metros, con fracción f llena; de lejos queda el promedio */
float barras(float x, float t, float f, float w){ float d = abs(fract(x / t) - 0.5) * t; return mix(clamp((f * t * 0.5 - (t * 0.5 - d)) / w + 0.5, 0.0, 1.0), f, smoothstep(0.35, 0.9, w / t)); }

/* Dentro de los if se lee con nivel explícito: con derivadas implícitas la GPU calcularía todas las ramas en cada píxel. m = metros por píxel, t = texeles por metro */
vec4 lee(sampler2D s, vec2 uv, float m, float t){ return textureLod(s, uv, max(log2(m * t), 0.0)); }
/* Firma de aerosol en una caja de 2,4 × 0,8 m centrada en p. */
float firma(vec2 p, float k, float m){ vec2 t = p / vec2(2.4, 0.8) + 0.5; if (any(lessThan(t, vec2(0.02))) || any(greaterThan(t, vec2(0.98)))) return 0.0; return lee(uLetras, vec2(t.x, 1.0 - (16.0 + floor(k * 3.99) + 1.0 - t.y) / 20.0), m, 213.0).r; }

/* Vidriera: estantes y mercadería con fondo real, vistos a través del vidrio. */
vec3 vidriera(vec2 q, vec2 h, vec2 off, float s, vec2 w, out float luz){
  float prof = 1.3; vec2 f = q - off * prof; vec3 c; luz = 1.0;
  if (f.y < -h.y) { float t = (q.y + h.y) / max(q.y - f.y, 1e-3); c = vec3(0.30, 0.27, 0.23) * (0.55 + 0.45 * (1.0 - t)); luz = 0.6; }
  else if (f.y > h.y) { float t = (h.y - q.y) / max(f.y - q.y, 1e-3), x = q.x - off.x * prof * t; c = vec3(0.62) ; luz = 0.7 + 2.2 * step(abs(fract(x * 0.7) - 0.5), 0.13) * step(abs(t - 0.5), 0.22); }
  else if (abs(f.x) > h.x) { c = vec3(0.44, 0.41, 0.36); luz = 0.55; }
  else {
    float alto = 0.42, e = floor((f.y + h.y) / alto), y = fract((f.y + h.y) / alto) * alto, paso = 0.16 + 0.14 * h2(vec2(e, s)), i = floor(f.x / paso), k = h2(vec2(i, e) + s), x = (fract(f.x / paso) - 0.5) * paso;
    vec3 cosa = mix(vec3(0.40, 0.35, 0.28), 0.32 + 0.24 * cos(6.283 * (vec3(0.0, 0.33, 0.62) + h2(vec2(e, i * 0.21) + s * 1.7))), 0.34) * (0.6 + 0.6 * k);
    float hay = step(abs(x), paso * (0.3 + 0.16 * k)) * step(y, alto * (0.35 + 0.5 * h2(vec2(i, e) - s))) * step(0.14, k);
    c = mix(vec3(0.36, 0.33, 0.28), cosa, hay); c = mix(c, vec3(0.5, 0.46, 0.4), step(alto - 0.035, y)); c = mix(c, vec3(0.34, 0.31, 0.27), smoothstep(0.06, 0.2, max(w.x, w.y))); luz = 0.75 + 0.25 * y / alto;
  }
  return c;
}`;

const PINTA = /* glsl */ `
  float sd = vDat.x, tipo = vDat.y, techo = step(1.5, vPar), alto = vMed.y, y = vAlt, tope = alto - y;
  vec3 facN = normalize(vNormal), facB = normalize(viewMatrix[1].xyz), facT = cross(facB, facN); vec2 tilt = vec2(0.0);
  bool enX = abs(vFacN.x) > 0.5; float muro = 1.0 - step(0.5, vPar), signo = enX ? -sign(vFacN.x) : sign(vFacN.z), r = signo * (enX ? vFac.z : vFac.x), ancho = enX ? vMed.z : vMed.x;
  float cara = sd * 37.0 + (enX ? 3.0 : 7.0) + signo; bool ciega = (enX ? 0.0 : 1.0) * vDat.z > 0.5;
  vec2 P = vec2(r, y), w = max(fwidth(P), vec2(1e-4)); float px = max(w.x, w.y), pt = max(fwidth(vFac.x), fwidth(vFac.z));
  vec3 E = normalize(vViewPosition); vec2 off = clamp(vec2(dot(E, facT), dot(E, facB)) / max(dot(E, facN), 0.12), -4.0, 4.0);
  vec3 solV = vec3(0.0); float solK = 0.0;
  #if NUM_DIR_LIGHTS > 0
    solV = vec3(dot(directionalLights[0].direction, facT), dot(directionalLights[0].direction, facB), dot(directionalLights[0].direction, facN)); solK = smoothstep(0.02, 0.12, solV.z) * smoothstep(0.15, 1.2, dot(directionalLights[0].color, vec3(0.33)));
  #endif
  vec2 sol = solV.xy / max(solV.z, 0.08);
  vec4 gr = px < 0.07 ? lee(uGrain, P * 0.5 + sd, px, 128.0) : vec4(0.5), gm = lee(uGrain, P * 0.043 + sd * 3.1, px, 11.0), gc = px < 0.35 ? lee(uGrain, P * 0.21 + sd * 1.7, px, 54.0) : vec4(0.5); // un solo nivel de detalle: son manchas, no hace falta anisotropía
  float veta = lee(uGrain, vec2(r * 0.021 + sd, y * 0.006 + sd), w.x, 5.4).a, uso = fract(sd * 71.3), esEd = step(0.5, tipo) * step(tipo, 1.5);
  if (vTon.w > 1.5) uso = 0.75 + 0.25 * uso; else uso *= 0.72;

  // ---- revoque: pintura, parches, lo que chorrea y lo que sube
  vec3 pint = vTon.rgb, cemento = vec3(0.40, 0.385, 0.36) * (0.88 + 0.24 * gc.b), wall = pint; float rug = 0.86;
  bool ladr = vTon.w > 0.5 && vTon.w < 1.5; if (ciega && fract(sd * 19.7) < 0.7) { ladr = fract(sd * 19.7) < 0.24; wall = ladr ? vec3(0.42, 0.2, 0.13) : cemento * 1.02; }
  if (ladr) {
    vec2 b = vec2(r / 0.26, y / 0.085); float fila = floor(b.y); b.x += mod(fila, 2.0) * 0.5; vec2 bw = w / vec2(0.26, 0.085), f = abs(fract(b) - 0.5);
    float junta = 1.0 - clamp((0.47 - f.x) / bw.x + 0.5, 0.0, 1.0) * clamp((0.42 - f.y) / bw.y + 0.5, 0.0, 1.0), lejos = smoothstep(0.3, 1.0, max(bw.x, bw.y));
    wall *= mix(0.72 + 0.56 * h2(floor(b) + sd), 1.0, lejos); wall = mix(wall, vec3(0.44, 0.42, 0.38), mix(junta, 0.24, lejos) * 0.75); rug = 0.93;
  } else {
    wall *= ciega ? 0.90 + 0.18 * gm.b : 0.76 + 0.46 * gm.b; wall *= 0.90 + 0.2 * gc.b; wall *= 0.92 + 0.16 * gr.g; // brochazos y grano
    float borra = step(0.62, fract(sd * 43.0)) * caja(P - vec2((fract(sd * 97.0) - 0.5) * ancho * 0.6, 1.15), vec2(1.3 + uso, 0.62 + 0.3 * uso) * (0.92 + 0.12 * gc.b), w + 0.05) * muro; wall = mix(wall, wall * 0.86 + 0.035, borra); // grafiti tapado con otra mano
    float fk = fract(sd * 211.0), fx = (fract(sd * 97.0) - 0.5) * ancho * 0.6; if (uso > 0.3 && fk < 0.45 && y < 2.4) wall = mix(wall, 0.10 + 0.09 * cos(6.283 * (fk * 5.0 + vec3(0.0, 0.33, 0.67))), firma(P - vec2(fx + 0.5, 1.35), fk * 2.2, px) * 0.85 * muro);
    float salta = gm.b * 0.56 + gc.b * 0.34 + (gr.b - 0.5) * 0.16 + (gr.g - 0.5) * 0.07 + 0.05 + 0.12 * (1.0 - smoothstep(0.2, 1.8, y)) + 0.05 * (1.0 - smoothstep(0.0, 1.2, tope)), corte = 1.02 - 0.42 * uso, pela = smoothstep(corte, corte + 0.018 + px, salta);
    float borde = smoothstep(corte - 0.03, corte, salta) - pela; wall = mix(wall, cemento, pela * 0.85); wall *= 1.0 - borde * 0.16 * (1.0 - smoothstep(0.02, 0.1, px)); rug += pela * 0.08;
  }
  float zoc = (esEd > 0.5 ? 0.0 : fract(sd * 29.0) < 0.42 ? 1.05 : 0.38) * muro, zk = clamp((zoc - y) / w.y + 0.5, 0.0, 1.0) * step(0.1, zoc); if (!ciega) wall = mix(wall, zoc > 1.0 || tipo > 1.5 ? vZoc : cemento * 0.82, zk * 0.88);
  float cae = smoothstep(0.38, 0.8, veta) * (exp(-max(tope - 0.3, 0.0) * 0.42) + 0.22 * gm.b), sube = 1.0 - smoothstep(0.05, 0.5 + 0.9 * gm.b, y);
  wall = mix(wall, wall * vec3(0.50, 0.485, 0.45), (0.35 + 0.55 * uso) * min(cae, 1.0)); wall = mix(wall, wall * vec3(0.60, 0.60, 0.53), sube * (0.35 + 0.4 * uso) * muro); wall *= 0.80 + 0.20 * smoothstep(0.0, 1.6, y);

  if (ciega && alto > 8.4) { float lz = abs(fract((y - 4.2) / 2.95) - 0.5) * 2.95, l = clamp((lz - 1.36) / w.y + 0.5, 0.0, 1.0); wall = mix(wall, cemento * 1.05, l * 0.6); wall *= 1.0 - 0.12 * step(0.5, h2(vec2(floor((y - 4.2) / 2.95), sd * 9.0))); }

  float win = 0.0, brillo = 0.0, rayo = 1.0; vec3 luzV = vec3(0.0), vid = mix(vec3(0.025, 0.036, 0.048), uHaze * 0.24 + vec3(0.028, 0.048, 0.068), 0.62);
  vec3 calida = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.86, 0.66), h1(cara));
  // sombra de la cornisa: hasta donde el sol, saliendo del muro, la vuelve a encontrar
  float corn = (0.13 * max(sol.y, 0.0)); rayo = mix(1.0, clamp((tope - 0.34 - corn) / (w.y + 0.03) + 0.5, 0.0, 1.0), muro * solK);

  if (muro > 0.5) {
    // ---- reparto: qué abertura toca en este punto
    vec2 C = vec2(0.0), H = vec2(0.0); float clase = 0.0, k = 0.0, paso = 3.0, fondo = 0.15, piso = 0.0; // 1 ventana · 2 puerta · 3 portón · 4 puerta-ventana · 5 vidriera · 6 cortina · 7 ventiluz · 8 hall
    float cartel = 0.0, base = 0.0; float comercio = step(1.0 - uComercio, fract(sd * 91.1));
    if (ciega) {
      paso = max(ancho / max(1.0, floor(ancho / 4.5)), 0.5); float i = floor((r + ancho * 0.5) / paso); piso = floor(y / 2.9); k = h2(vec2(i, piso) + cara);
      C = vec2(-ancho * 0.5 + (i + 0.35 + 0.3 * k) * paso, piso * 2.9 + 1.95); if (k > 0.68 && C.y + 0.6 < alto && ancho > 4.0) { clase = 7.0; H = vec2(0.32, 0.26); }
    } else if (tipo > 1.5 && enX) { // frentes de las capturas: puerta de un lado, ventanas o vidriera del otro
      float lado = signo, arr = step(3.6, y) * step(6.2, alto); k = h1(cara);
      if (arr > 0.5) { paso = ancho / max(1.0, floor(ancho / 3.0)); float i = floor((r + ancho * 0.5) / paso); piso = 1.0; C = vec2(-ancho * 0.5 + (i + 0.5) * paso, 4.95); k = h2(vec2(i, 5.0) + cara); clase = 4.0; H = vec2(0.55, 1.02); if (C.y + 1.3 > alto) clase = 0.0; }
      else if (lado * r > ancho * 0.25 || tipo > 3.5) { C = vec2(lado * ancho * 0.34, 1.08); clase = 2.0; H = vec2(0.46, min(1.08, alto * 0.38)); C.y = H.y; }
      else if (tipo > 2.5) { float a = ancho * 0.28, nv = max(1.0, floor(a / 1.3)); C = vec2(-lado * ancho * 0.14, 1.42); clase = 5.0; H = vec2(a, min(1.02, alto * 0.32)); }
      else { C = vec2(lado * (lado * r < -ancho * 0.12 ? -0.28 : 0.04) * ancho, 1.72); clase = 1.0; H = vec2(min(0.62, ancho * 0.1), min(0.72, alto * 0.24)); k = h2(vec2(C.x, 2.0) + cara); }
    } else if (esEd > 0.5) {
      base = min(4.2, alto * 0.5); float n = max(1.0, floor((alto - base - 0.5) / 2.95 + 0.5)), hp = (alto - base - 0.5) / n;
      if (y < base) {
        paso = ancho / max(1.0, floor(ancho / 5.2 + 0.5)); float i = floor((r + ancho * 0.5) / paso); k = h2(vec2(i, 1.0) + cara); C.x = -ancho * 0.5 + (i + 0.5) * paso;
        float medio = floor(floor(ancho / 5.2 + 0.5) * 0.5); if (i == medio) { clase = 8.0; H = vec2(min(1.25, paso * 0.36), 1.3); C.y = 1.3; }
        else if (comercio > 0.5) { clase = k < 0.24 ? 6.0 : 5.0; H = vec2(paso * 0.44, 1.32); C.y = 1.6; cartel = 1.0; if (clase > 5.5) { C.y = 1.42; H.y = 1.42; } }
        else { clase = 1.0; H = vec2(min(0.85, paso * 0.3), 0.75); C.y = 1.9; }
      } else if (tope > 0.4) {
        float est = fract(sd * 7.31), pw = est < 0.3 ? 2.9 : est < 0.62 ? 3.6 : 2.5; paso = ancho / max(1.0, floor(ancho / pw + 0.5)); float i = floor((r + ancho * 0.5) / paso); piso = 1.0 + floor((y - base) / hp); k = h2(vec2(i, piso) + cara);
        float y0 = base + (piso - 1.0) * hp; C = vec2(-ancho * 0.5 + (i + 0.5) * paso, y0 + 1.58);
        if (est < 0.3) { clase = 4.0; H = vec2(0.6, 1.12); C.y = y0 + 1.16; } else if (est < 0.62) { clase = 4.0; H = vec2(paso * 0.36, 1.12); C.y = y0 + 1.16; fondo = 0.3; } else { clase = 1.0; H = vec2(paso * 0.31, 0.72); }
        // losa entre pisos y su sombra
        float ys = y - y0, losa = clamp((0.09 - abs(ys)) / w.y + 0.5, 0.0, 1.0) * step(est, 0.62); wall = mix(wall, wall * 1.12 + 0.02, losa); tilt.y += (ys > 0.0 ? 0.35 : -0.35) * losa * (1.0 - smoothstep(0.03, 0.15, px));
        #define BALCON (enX && abs(vDat.w) > 0.5 && signo * vDat.w > 0.0)
        if (est < 0.62 && BALCON && fract(sd * 13.9) < 0.75) { float hb = (hp - 0.02) - ys, sale = 0.95; rayo *= mix(1.0, clamp((hb - sale * max(sol.y, 0.0)) / (w.y + 0.04) + 0.5, 0.0, 1.0), solK * step(y + hp, alto) * step(abs(r - C.x + sol.x * hb / max(sol.y, 0.2)), min(H.x + 0.35, paso * 0.5))); }
      }
    } else { // casa: puerta, ventanas y a veces garaje; en la planta alta, puertas-ventana
      float n = max(1.0, floor(alto / 2.7)), hp = alto / n; paso = ancho / max(1.0, floor(ancho / (2.7 + fract(sd * 17.3) * 1.1) + 0.5)); float i = floor((r + ancho * 0.5) / paso), np = floor(ancho / paso + 0.5), alta = smoothstep(3.2, 4.8, hp);
      piso = min(floor(y / hp), n - 1.0); k = h2(vec2(i, piso) + cara); C = vec2(-ancho * 0.5 + (i + 0.5) * paso, piso * hp); float pi_ = floor(h1(cara + 2.0) * np), ga = floor(h1(cara + 5.0) * np);
      if (paso > 1.7 && hp > 2.2) {
        if (piso < 0.5 && i == pi_) { clase = 2.0; H = vec2(0.47, 1.06 + 0.42 * alta); C.y += H.y; }
        else if (piso < 0.5 && i == ga && paso > 2.8 && h1(cara + 8.0) < 0.45) { clase = 3.0; H = vec2(1.2, 1.1); C.y += H.y; }
        else if (k < 0.1) clase = 0.0;
        else if ((piso > 0.5 && k > 0.62) || alta > 0.6) { clase = 4.0; H = vec2(0.5, 1.02 + 0.3 * alta); C.y += H.y + (piso > 0.5 ? 0.08 : 0.42); }
        else { clase = 1.0; H = vec2(min(0.66, paso * 0.27), 0.62); C.y += min(1.62, hp - 1.0); }
      }
    }

    if (clase > 0.5) {
      vec2 p = P - C; float aire = 1.0 - smoothstep(0.12, 0.5, px); if (clase > 6.5 && clase < 7.5) fondo = 0.1; if (clase > 4.5 && clase < 6.5) fondo = 0.12;
      // marco de material alrededor, antepecho que vuela y su chorreado
      float moldura = step(0.5, fract(sd * 11.0)) * step(clase, 4.5) * (tipo < 0.5 || tipo > 1.5 ? 1.0 : step(fract(sd * 7.31), 0.3)), m = caja(p, H, w), aro = caja(p - vec2(0.0, 0.02), H + vec2(0.13, 0.12), w) - m;
      if (moldura > 0.5) { wall = mix(wall, mix(pint * 1.12, vec3(0.62, 0.60, 0.56), 0.6) * (0.9 + 0.15 * gc.b), aro); vec2 ap = abs(p) - H; tilt += sign(p) * vec2(step(ap.y, ap.x), step(ap.x, ap.y)) * smoothstep(0.09, 0.13, max(ap.x, ap.y)) * aro * 0.5 * aire; }
      if (clase < 1.5) { float ay = p.y + H.y + 0.045, ant = clamp((0.045 - abs(ay)) / w.y + 0.5, 0.0, 1.0) * clamp((H.x + 0.14 - abs(p.x)) / w.x + 0.5, 0.0, 1.0); wall = mix(wall, vec3(0.56, 0.54, 0.5) * (0.85 + 0.3 * gc.b), ant); tilt.y += ant * 0.25 * aire;
        float bajo = -(ay + 0.045); wall *= 1.0 - step(0.0, bajo) * (1.0 - smoothstep(H.x, H.x + 0.12, abs(p.x))) * ((0.25 + 0.3 * uso) * smoothstep(0.35, 0.8, veta) * exp(-bajo * 1.6) + solK * 0.35 * (1.0 - smoothstep(0.05 * max(sol.y, 0.0), 0.05 * max(sol.y, 0.0) + 0.03, bajo))); }
      // hueco: lo que se ve a través de la abertura, al fondo del muro
      vec2 q = p - off * fondo; float dentro = caja(q, H, w), sombra = 1.0 - solK * (1.0 - caja(q + sol * fondo, H, w + 0.03)); vec3 jamba = mix(pint, vec3(0.5), 0.3) * (q.y > H.y ? 0.4 : q.y < -H.y ? 0.95 : 0.66), c = vec3(0.0); float v = 0.0, det = 1.0 - smoothstep(0.02, 0.09, px);
      vec3 madera = fract(sd * 61.0) < 0.42 ? vec3(0.23, 0.115, 0.055) : fract(sd * 61.0) < 0.62 ? vec3(0.055, 0.13, 0.095) : fract(sd * 61.0) < 0.8 ? vec3(0.36, 0.35, 0.33) : vec3(0.10, 0.16, 0.24);
      float noche = step(1.0 - uLit * 0.82, fract(k * 5.3));
      if (clase < 1.5 || (clase > 3.5 && clase < 4.5) || clase > 6.5 && clase < 7.5) {
        bool chica = clase > 6.5; float hojas = max(1.0, floor(H.x / 0.62 + 0.5)), hx = 2.0 * H.x / (hojas * 2.0); vec3 marco = fract(sd * 83.0) < 0.5 ? vec3(0.62, 0.62, 0.6) : fract(sd * 83.0) < 0.75 ? vec3(0.07, 0.07, 0.075) : madera * 1.3;
        float mc = 1.0 - caja(q, H - 0.05, w); mc = max(mc, linea((fract((q.x + H.x) / hx) - 0.5) * hx - 0.5 * hx * sign(fract((q.x + H.x) / hx) - 0.5), 0.022, w.x)); if (clase > 3.5 && !chica) mc = max(mc, linea(q.y - H.y * 0.52, 0.02, w.y));
        // cortina de tela detrás del vidrio, con pliegues
        vec2 t = q - off * 0.16; float tipoC = fract(k * 13.7), pl = 0.5 + 0.5 * sin(t.x * 34.0 + 3.0 * sin(t.x * 7.0 + k * 9.0)), abre = tipoC < 0.3 ? 2.0 : tipoC < 0.62 ? 0.52 * H.x : -1.0; float tela = (1.0 - step(abs(t.x), abre) ) * step(tipoC, 0.62) + step(0.62, tipoC) * step(tipoC, 0.8) * step(-0.1 * H.y, t.y); tela = clamp(tela, 0.0, 1.0);
        vec3 pano = mix(vec3(0.42, 0.40, 0.36), vec3(0.36, 0.27, 0.2), step(0.7, fract(k * 31.0))) * mix(0.78, 0.6 + 0.4 * pl, det); vec3 adentro = mix(vid, pano * 0.42, tela * 0.75);
        // persiana de enrollar: baja hasta distinta altura
        float baja = chica ? -1.0 : fract(k * 7.7) < 0.42 ? fract(k * 23.0) * 2.4 - 0.2 : -1.0, per = baja > 0.0 ? clamp((q.y - (H.y - baja * 2.0 * H.y)) / w.y + 0.5, 0.0, 1.0) : 0.0, tab = barras(q.y, 0.052, 0.72, w.y); vec3 lama = (fract(sd * 37.0) < 0.6 ? vec3(0.50, 0.48, 0.43) : madera * 1.25) * mix(0.62, 1.05, tab);
        c = mix(adentro, marco * (0.85 + 0.2 * gc.b), mc); v = (1.0 - mc); c = mix(c, lama, per); v *= 1.0 - per; tilt.y += per * dentro * det * (fract(q.y / 0.052) - 0.5) * 0.5; luzV = calida * (0.10 + 0.5 * tela + 0.18 * (1.0 - tela) * smoothstep(-H.y, H.y, t.y)) * noche * v;
      } else if (clase < 2.5) { // puerta de madera: tableros, umbral y banderola de vidrio arriba
        float ban = H.y - 0.36, arriba = step(ban, q.y) * step(1.0, H.y); vec2 t = vec2(abs(q.x) - H.x * 0.5, mod(q.y + H.y, 0.72) - 0.36); float tb = caja(t, vec2(H.x * 0.33, 0.25), w), fil = caja(t, vec2(H.x * 0.33, 0.25) + 0.03, w) - tb; c = madera * (0.75 + 0.5 * lee(uGrain, vec2(q.x * 0.6, q.y * 0.07) + sd, px, 150.0).a) * (1.0 - 0.45 * fil * det) * (1.0 - 0.5 * linea(q.x, 0.008, w.x)); tilt += det * fil * sign(t) * 0.4;
        c = mix(c, vec3(0.55, 0.45, 0.22), caja(q - vec2(0.07, -0.05), vec2(0.02, 0.05), w)); float b = arriba * caja(q - vec2(0.0, H.y - 0.18), vec2(H.x - 0.05, 0.13), w); c = mix(c, vid, b); v = b; luzV = calida * 0.4 * noche * b; rug = mix(rug, 0.62, m);
      } else if (clase < 3.5) { float t = barras(q.y, 0.16, 0.86, w.y); c = mix(madera * 1.2, vec3(0.44, 0.45, 0.45), step(0.4, fract(sd * 53.0))) * mix(0.55, 1.0, t) * (0.8 + 0.35 * gc.b); tilt.y += det * dentro * (fract(q.y / 0.16) - 0.5) * 0.3; rug = mix(rug, 0.6, m);
      } else if (clase < 5.5) { float lz; vec3 in_ = vidriera(q, H, off, k * 57.0, w, lz); float pa = max(1.0, floor(H.x / 0.75 + 0.5)), a = 2.0 * H.x / pa, mc = max(1.0 - caja(q, H - 0.045, w), linea((fract((q.x + H.x) / a) - 0.5) * a - 0.5 * a * sign(fract((q.x + H.x) / a) - 0.5), 0.018, w.x));
        c = mix(mix(vid * 0.55, in_ * (0.22 + 0.10 * uWall), 0.66), vec3(0.16, 0.165, 0.17), mc); v = (1.0 - mc) * 0.8; luzV = in_ * calida * lz * (1.0 - mc) * mix(0.10, 1.35, uShop);
      } else if (clase < 6.5) { float o = fract(q.y / 0.11), t = mix(0.62 + 0.38 * smoothstep(0.0, 0.35, o) * (1.0 - 0.4 * smoothstep(0.75, 1.0, o)), 0.86, smoothstep(0.03, 0.09, w.y)); c = vec3(0.33, 0.34, 0.345) * t * (0.75 + 0.45 * gc.b) * (0.9 + 0.2 * gm.b); tilt.y += (1.0 - smoothstep(0.008, 0.03, w.y)) * dentro * cos(o * 6.283) * 0.22; rug = mix(rug, 0.7, m);
        if (k > 0.05) c = mix(c, 0.22 + 0.2 * cos(6.283 * (k * 13.0 + vec3(0.0, 0.35, 0.65))), firma(q + vec2(0.0, 0.3), fract(k * 17.0), px) * 0.9);
      } else { float mc = max(1.0 - caja(q, H - 0.06, w), max(linea(q.x, 0.03, w.x), linea(q.y - H.y * 0.55, 0.025, w.y))); vec3 hall = mix(vec3(0.30, 0.25, 0.19), vec3(0.12, 0.10, 0.09), smoothstep(-0.2, -H.y, q.y - off.y * 0.9)); c = mix(mix(vid, hall, 0.5), vec3(0.30, 0.24, 0.12), mc); v = (1.0 - mc) * 0.8; luzV = calida * hall * 2.2 * (1.0 - mc) * mix(0.12, 1.0, uShop); }
      c *= mix(1.0, 0.55, 1.0 - sombra) * (0.72 + 0.28 * smoothstep(0.0, 0.3, H.y - q.y)); luzV *= dentro * m; jamba *= sombra * 0.4 + 0.6;
      wall = mix(wall, mix(jamba, c, dentro), m); win = v * dentro * m; tilt *= 1.0 - 0.8 * win; brillo = win;
      // reja por delante del vidrio
      if (((clase < 1.5 && esEd < 0.5 && piso < 0.5) || (clase > 6.5 && clase < 7.5 && y < 3.2) || (clase > 3.5 && clase < 4.5 && y < 3.4 && esEd < 0.5)) && fract(k * 3.9 + sd * 5.0) < 0.72) {
        vec2 g = p + off * 0.05; float mk = caja(g, H + 0.03, w), bar = max(barras(g.x - 0.055, 0.115, 0.15, w.x), max(linea(abs(g.y) - H.y * 0.78, 0.012, w.y), linea(g.y, 0.012, w.y))); bar *= mk; vec3 hierro = fract(sd * 47.0) < 0.6 ? vec3(0.035, 0.036, 0.04) : vec3(0.55, 0.54, 0.51); wall = mix(wall, hierro, bar); win *= 1.0 - bar; luzV *= 1.0 - bar; }
    }

    // ---- comercio: cartel con letras y lo que cuelga del frente
    if (cartel > 0.5) { vec2 p = P - vec2(C.x, 3.52), H2 = vec2(paso * 0.46, 0.36); float m = caja(p, H2, w), tono = fract(k * 13.7); vec3 f = tono < 0.18 ? vec3(0.05, 0.11, 0.27) : tono < 0.36 ? vec3(0.36, 0.06, 0.06) : tono < 0.52 ? vec3(0.05, 0.20, 0.13) : tono < 0.66 ? vec3(0.55, 0.36, 0.08) : tono < 0.82 ? vec3(0.09, 0.095, 0.105) : vec3(0.60, 0.57, 0.50);
      vec2 t = p / vec2(min(H2.x, 2.3) * 2.0, H2.y * 2.0) + 0.5; float fila = floor(fract(k * 41.0) * 16.0), letra = all(greaterThan(t, vec2(0.02))) && all(lessThan(t, vec2(0.98))) ? lee(uLetras, vec2(t.x, 1.0 - (fila + 1.0 - t.y) / 20.0), px * 0.8, 512.0 / (min(H2.x, 2.3) * 2.0)).r : 0.0; vec3 lc = tono > 0.82 ? vec3(0.12, 0.10, 0.10) : vec3(0.86, 0.83, 0.76), cc = mix(f * (0.85 + 0.25 * gc.b), lc, letra);
      if (clase > 6.5) m = 0.0; wall = mix(wall * (1.0 - 0.35 * solK * caja(p + vec2(0.0, 0.12), H2, w + 0.03) * (1.0 - m)), cc, m); luzV += cc * m * uShop * (0.35 + 0.9 * letra) * step(0.25, k) * 0.8; rug = mix(rug, 0.5, m); }
    if (!ciega && clase < 0.5 || abs(P.x - C.x) > H.x + 0.16) { // caño de bajada, medidores y cables grapados al muro
      float cx = signo * (ancho * 0.5 - 0.3), d = P.x - cx, cano = step(0.45, fract(sd * 23.0)) * clamp((0.05 - abs(d)) / w.x + 0.5, 0.0, 1.0) * step(0.3, tope); vec3 pvc = fract(sd * 67.0) < 0.5 ? vec3(0.50, 0.49, 0.46) : wall * 0.92; wall = mix(wall, pvc * (0.75 + 0.25 * step(0.03, abs(mod(y, 1.6) - 0.8))), cano); tilt.x += cano * clamp(d / 0.05, -1.0, 1.0) * 0.9 * (1.0 - smoothstep(0.02, 0.08, w.x));
      float sc = clamp((0.09 - abs(d + 0.09 + sol.x * 0.05)) / (w.x + 0.02), 0.0, 1.0) * solK * step(0.45, fract(sd * 23.0)); wall *= 1.0 - 0.25 * sc * (1.0 - cano);
      if (esEd < 0.5) { vec2 q = P - vec2(-signo * (ancho * 0.5 - 0.55), 1.45); float mm = caja(q, vec2(0.19, 0.27), w) * step(0.5, fract(sd * 31.0)); wall = mix(wall, vec3(0.38, 0.39, 0.39) * (0.8 + 0.3 * gc.b), mm); wall = mix(wall, vec3(0.06, 0.07, 0.08), mm * caja(q - vec2(0.0, 0.08), vec2(0.09, 0.07), w)); wall *= 1.0 - 0.5 * (caja(q + vec2(0.0, 0.02), vec2(0.215, 0.3), w) * step(0.5, fract(sd * 31.0)) - mm); } }
    if (!ciega && ancho > 3.0) { float yc = (esEd > 0.5 ? 4.28 : min(2.75 + 0.5 * fract(sd * 5.0), alto - 0.6)), x = r / 2.2 + sd, comba = 0.07 * abs(sin(x * 3.1416)); float cab = max(linea(y - yc + comba, 0.011, w.y), linea(y - yc + comba * 1.6 + 0.05, 0.007, w.y)) * step(0.3, fract(sd * 3.3)); wall = mix(wall, vec3(0.03), cab * 0.85); }
  } else if (vPar < 1.5) { wall = mix(tipo > 1.5 ? vZoc : pint * 1.06, cemento * 1.2, 0.35) * (0.86 + 0.24 * gc.b) * (1.0 - 0.35 * smoothstep(0.45, 0.9, veta)); if (ladr && !ciega) wall = cemento; rayo = 1.0; }
  // azotea: membrana roja, gris o aluminizada
  float cual = fract(sd * 17.3); vec3 roofCol = cual < 0.34 ? vec3(0.30, 0.10, 0.07) : cual < 0.7 ? vec3(0.21, 0.21, 0.20) : vec3(0.42, 0.42, 0.41); if (techo > 0.5) wall = roofCol * (0.7 + 0.6 * lee(uGrain, vFac.xz * 0.06 + sd, pt, 15.0).b) * (0.92 + 0.16 * step(0.03, fract(vFac.x)));
  wall *= mix(1.0, 0.62, 1.0 - rayo); wall *= 1.0 - 0.32 * uSkin * (0.45 + 0.55 * gm.b) * (1.0 - win);
  float gana = min(0.92, 0.40 + uWall * 0.226); wall *= mix(gana, 1.0, win);
  // grano del revoque: solo de cerca
  if (px < 0.03 && win < 0.5) { float e = 0.012; tilt += vec2(gr.g - lee(uGrain, (P + vec2(e, 0.0)) * 0.5 + sd, px, 128.0).g, gr.g - lee(uGrain, (P + vec2(0.0, e)) * 0.5 + sd, px, 128.0).g) * 0.55 * (1.0 - smoothstep(0.012, 0.03, px)); }
  diffuseColor.rgb = wall;`;

export function frenteMaterial({ uniforms }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }); m.defines.HILL_LEVEL = '';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uGrain: LOOK.uGrain, uSkin: LOOK.uSkin, uLetras: { value: carteles() } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERT}`).replace('#include <begin_vertex>', `
      vec3 fs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)), fo = aOff; fo.xz = clamp(fo.xz, -0.45 * fs.xz, 0.45 * fs.xz); fo.y = max(fo.y, -0.45 * fs.y);
      vec3 transformed = position + fo / fs; vFac = position * fs + fo; vFacN = normal; vMed = fs; vMed.y += max(instanceMatrix[3].y, 0.0); vZoc = aZoc; vAlt = vFac.y + max(instanceMatrix[3].y, 0.0); vPar = aParte; vDat = aFac; vTon = aTono;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG}`)
      .replace('#include <map_fragment>', PINTA)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(rug + (gm.b - 0.5) * 0.2, 0.3, 1.0) * (1.0 - 0.42 * uSkin), 0.06 + 0.08 * gm.g, win);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = win * 0.22;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (vPar < 1.5) normal = normalize(normal + facT * tilt.x + facB * tilt.y);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = luzV * uLitGain;');
  };
  m.customProgramCacheKey = () => 'frentes'; return m;
}
