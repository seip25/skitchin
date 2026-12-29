import * as THREE from 'three';
import { canvasTexture, makeCanvas } from '../world/ProceduralTextures.js';

/*
 * Pinturas de los vehículos de servicio (caminera, patrullero, ambulancia, recolector). Se proyectan sobre la chapa blanca del modelo
 * desde los costados y desde atrás, así no hacen falta UV ni otro .glb. Los diseños son inventados: sin escudos ni marcas.
 */
const AN = 2048, LAT = 448, POST = 512, AL = LAT * 2 + POST; // filas: lado derecho, lado izquierdo, y abajo cola | trompa

/** pinta(q) dibuja en metros: q.lado ('der' | 'izq' | 'cola' | 'trompa'), q.poli([[d, y]…], color), q.texto(t, d, y, alto, color, fuente). d: metros desde la trompa, o x en cola y trompa. */
function lienzo(L, W, H, pinta) {
  const [cv, x] = makeCanvas(AN, AL); x.clearRect(0, 0, AN, AL);
  const zonas = { der: [0, 0, AN, LAT, (d) => 1 - d / L], izq: [0, LAT, AN, LAT, (d) => d / L], cola: [0, LAT * 2, AN / 2, POST, (d) => 0.5 + d / W], trompa: [AN / 2, LAT * 2, AN / 2, POST, (d) => 0.5 - d / W] };
  for (const [lado, [x0, y0, w, h, u]] of Object.entries(zonas)) {
    const at = (d, y) => [x0 + u(d) * w, y0 + (1 - y / H) * h], ancho = lado === 'der' || lado === 'izq' ? L : W;
    x.save(); x.beginPath(); x.rect(x0, y0, w, h); x.clip();
    pinta({ lado, costado: ancho === L, poli: (pts, col) => { x.fillStyle = col; x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(...at(...p)) : x.moveTo(...at(...p)))); x.fill(); },
      texto: (t, d, y, alto, col, fuente = '900 100px "Arial Black", Arial') => { const [px, py] = at(d, y), ky = (alto / H) * h / 74, kx = ky * ((w / ancho) / (h / H)); x.save(); x.translate(px, py); x.scale(kx, ky); x.font = fuente; x.fillStyle = col; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 0, 4); x.restore(); } });
    x.restore();
  }
  return canvasTexture(cv, { srgb: true, repeat: false });
}
const franja = (q, a, b, y0, y1, col) => q.poli([[a, y0], [b, y0], [b, y1], [a, y1]], col);
/** Barras inclinadas hacia adelante dentro de una franja. */
const barras = (q, d, n, paso, ancho, y0, y1, col) => { for (let i = 0; i < n; i++) { const a = d + i * paso, k = (y1 - y0) * 0.75; q.poli([[a + k, y0], [a + k + ancho, y0], [a + ancho, y1], [a, y1]], col); } };

const AZUL = '#141d45', AMBAR = '#f2a516', ITALICA = 'italic 900 100px "Arial Black", Arial';
const MARRON = '#a9713c', NARANJA = '#f09a12', SERIF = '900 100px Rockwell, "Roboto Slab", Georgia, serif';
const PINTURAS = {
  caminera: (q) => {
    if (q.costado) {
      q.poli([[0.25, 0.86], [1.4, 0.78], [5.5, 0.78], [5.5, 1.1], [1.4, 1.1], [0.25, 0.99]], MARRON); barras(q, 0.55, 3, 0.27, 0.15, 0.8, 1.08, NARANJA); barras(q, 4.75, 3, 0.25, 0.14, 0.78, 1.1, NARANJA);
      q.texto('CAMINERA', 2.72, 0.945, 0.21, '#fff', SERIF); q.texto('007', 1.2, 1.17, 0.09, NARANJA);
    } else if (q.lado === 'cola') { franja(q, -1, 1, 0.8, 1.1, MARRON); q.texto('CAMINERA', 0, 0.95, 0.17, '#fff', SERIF); } else for (const k of [-1, 1]) barras(q, k * 0.72 - 0.15, 2, 0.17, 0.09, 0.5, 0.66, NARANJA);
  },
  patrulla: (q) => {
    if (q.costado) { // azul marino con bloques naranjas inclinados en las puntas y la palabra grande en las puertas
      q.poli([[0.62, 0.6], [4.32, 0.68], [4.24, 0.94], [0.55, 0.84]], AZUL); barras(q, 0.6, 3, 0.2, 0.11, 0.625, 0.815, AMBAR); barras(q, 3.6, 3, 0.21, 0.12, 0.69, 0.9, AMBAR);
      q.texto('POLICÍA', 2.32, 0.765, 0.205, '#fff', ITALICA); franja(q, 2.62, 3.42, 0.47, 0.57, AZUL); q.texto('MÓVIL 1830', 3.02, 0.52, 0.066, '#fff', ITALICA);
    } else if (q.lado === 'cola') { q.texto('POLICÍA', 0, 0.99, 0.125, AZUL, ITALICA); q.texto('DE TU BARRIO', 0, 0.8, 0.055, AZUL, ITALICA); for (const k of [-1, 1]) barras(q, k * 0.7 - 0.17, 3, 0.11, 0.07, 0.42, 0.56, AMBAR); } else q.texto('POLICÍA', 0, 0.84, 0.1, AZUL, ITALICA);
  },
  police: (q) => {
    if (q.costado) { q.poli([[0.1, 0.2], [1.62, 0.2], [1.72, 1.1], [0.1, 1.1]], '#14171c'); q.poli([[3.62, 0.2], [4.75, 0.2], [4.75, 1.2], [3.72, 1.2]], '#14171c'); q.texto('POLICE', 2.65, 0.72, 0.2, '#14171c'); } else { franja(q, -1, 1, 0.2, 1.3, '#14171c'); if (q.lado === 'cola') q.texto('POLICE', 0, 0.94, 0.1, '#fff'); }
  },
  ambulancia: (q) => {
    if (q.costado) { franja(q, 0.2, 5.3, 0.86, 1.06, '#d8261c'); franja(q, 0.2, 5.3, 0.78, 0.83, '#f3b81c'); q.texto('AMBULANCIA', 3.75, 1.52, 0.22, '#d8261c'); q.poli([[1.3, 0.96], [2.3, 0.96], [2.42, 1.12], [2.56, 0.72], [2.68, 1.02], [2.74, 0.96], [5, 0.96], [5, 0.93], [2.7, 0.93], [2.57, 0.62], [2.42, 1.02], [2.33, 0.93], [1.3, 0.93]], '#fff'); }
    else if (q.lado === 'cola') { franja(q, -1.01, 1.01, 0.86, 1.06, '#d8261c'); q.texto('AMBULANCIA', 0, 1.16, 0.12, '#d8261c'); }
  },
  basura: (q) => { if (q.costado) { barras(q, 0.3, 5, 0.3, 0.16, 0.95, 1.12, '#e8720c'); } },
};
PINTURAS.ambulance = (q) => PINTURAS.ambulancia({ ...q, texto: (t, ...a) => q.texto('AMBULANCE', ...a) });

const hechas = {};
/** Uniforms de una pintura, compartiendo la textura entre todos los que la usan. */
export function librea(nombre, { L, W, H }) { return { uLib: { value: (hechas[nombre] ??= lienzo(L, W, H, PINTURAS[nombre])) }, uLibR: { value: new THREE.Vector3(L, W, H) } }; }

/** Va dentro del material de superficies: tiñe sólo la chapa pintada. */
export const LIBREA_GLSL = /* glsl */ `
  if (skT == 3.0) { vec3 ln = normalize(vLocN); vec2 lu = vec2(-1.0); float ly = 1.0 - clamp(vLoc.y / uLibR.z, 0.0, 1.0);
    if (abs(ln.x) > 0.5) lu = ln.x > 0.0 ? vec2(0.5 - vLoc.z / uLibR.x, ly * ${LAT}.0) : vec2(0.5 + vLoc.z / uLibR.x, ${LAT}.0 + ly * ${LAT}.0);
    else if (abs(ln.z) > 0.55) lu = vec2(ln.z > 0.0 ? 0.25 + vLoc.x / uLibR.y * 0.5 : 0.75 - vLoc.x / uLibR.y * 0.5, ${LAT * 2}.0 + ly * ${POST}.0);
    if (lu.x > 0.0) { vec4 lb = texture2D(uLib, vec2(lu.x, 1.0 - lu.y / ${AL}.0)); diffuseColor.rgb *= mix(vec3(1.0), lb.rgb, lb.a); } }`;
