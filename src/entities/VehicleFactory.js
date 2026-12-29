import * as THREE from 'three';
import { clamp, lerp, mulberry32, smoothstep } from '../utils/math.js';
import { box, cyl, merge, part, rbox, rod, tube, vertexPBR } from '../utils/geometry.js';
import { LIVIANO, simplifica } from '../rendering/Liviano.js';
import { canvasTexture, dropletNormals, makeCanvas } from '../world/ProceduralTextures.js';
import { ASSETS, fitToLength, loadLods, loadModel } from '../assets/AssetLoader.js';
import { BEAM, bakeModel } from '../assets/bakeModel.js';
import { LOOK } from '../world/shaders/surface.glsl.js';
import { librea } from './Libreas.js';

/*
 * Autos procedurales. La carrocería es un loft: para cada distancia d desde la trompa se arma una sección
 * transversal a partir del perfil lateral (techo), la línea de cintura y el ancho. Sobre esa malla se
 * proyecta un atlas pintado en <canvas> (vidrios, juntas de puertas, manijas, parrilla, ópticas, patente).
 *
 * Para usar un .glb: poner la ruta en assets/AssetLoader.js; Vehicle.attachModel() hace el reemplazo.
 */
const PAINTS = [0x6b1f8a, 0x8d1017, 0x0f2f6b, 0xd8dcdf, 0x15181b, 0x5d666d, 0x0e4a3a, 0xb8520c, 0x8a93a0, 0x2a4f7a, 0xc9b28a, 0x3a0f14];

// roof: perfil superior [d, altura]; ws/rw: [inicio, fin] de parabrisas y luneta; pillars: separadores de ventanillas.
export const VEHICLES = {
  sedan: { L: 4.75, W: 1.86, belt: 0.93, yb: 0.2, axle: [0.92, 3.78], r: 0.335, track: 0.8, roofW: 0.57,
    roof: [[0, 0.6], [0.06, 0.7], [0.45, 0.82], [1.3, 0.97], [2.15, 1.36], [2.65, 1.44], [3.15, 1.42], [3.95, 1.13], [4.5, 1.09], [4.7, 1.03], [4.75, 0.9]], ws: [1.42, 2.3], rw: [3.12, 3.9], side: [1.75, 3.72], pillars: [2.72], bar: false },
  sport: { L: 4.45, W: 1.92, belt: 0.86, yb: 0.17, axle: [0.86, 3.5], r: 0.35, track: 0.83, roofW: 0.52,
    roof: [[0, 0.5], [0.06, 0.6], [0.5, 0.74], [1.35, 0.88], [2.15, 1.19], [2.6, 1.25], [3.1, 1.21], [3.95, 1.0], [4.3, 1.0], [4.42, 0.96], [4.45, 0.85]], ws: [1.45, 2.3], rw: [2.95, 3.85], side: [1.8, 3.4], pillars: [], bar: true },
  suv: { L: 4.8, W: 1.95, belt: 1.1, yb: 0.27, axle: [0.92, 3.8], r: 0.39, track: 0.83, roofW: 0.66,
    roof: [[0, 0.78], [0.06, 0.92], [0.4, 1.04], [1.2, 1.14], [1.95, 1.62], [2.4, 1.71], [3.6, 1.71], [4.3, 1.65], [4.62, 1.5], [4.74, 1.18], [4.8, 1.0]], ws: [1.3, 2.05], rw: null, side: [1.65, 4.35], pillars: [2.5, 3.5], bar: true, rearWin: [1.14, 1.56, 0.62] },
  van: { L: 5.3, W: 2.02, belt: 1.16, yb: 0.3, axle: [0.95, 4.15], r: 0.36, track: 0.85, roofW: 0.86,
    roof: [[0, 0.78], [0.06, 0.95], [0.35, 1.12], [0.8, 1.28], [1.5, 2.0], [1.85, 2.14], [3.4, 2.18], [5.0, 2.16], [5.22, 2.1], [5.27, 1.95], [5.3, 1.7]], ws: [0.82, 1.55], rw: null, side: [1.2, 2.45], pillars: [], bar: false, rearWin: [1.28, 1.84, 0.72], doors2: true },
};
VEHICLES.taxi = { ...VEHICLES.sedan, paint: 0xe0a008, taxi: true };
VEHICLES.pickup = { L: 5.5, W: 2.0, belt: 1.12, yb: 0.36, axle: [1.0, 4.4], r: 0.42, track: 0.86, roofW: 0.66, bed: [3.35, 5.3],
  roof: [[0, 0.86], [0.06, 1.0], [0.4, 1.12], [1.35, 1.2], [2.0, 1.68], [2.4, 1.8], [2.95, 1.8], [3.2, 1.7], [3.32, 1.2], [3.5, 1.17], [5.4, 1.17], [5.5, 1.05]], ws: [1.45, 2.12], rw: [3.12, 3.32], side: [1.75, 3.05], pillars: [2.55], bar: false };
const BOXY = {
  bus: { L: 11.6, W: 2.52, H: 3.1, yb: 0.34, axle: [2.5, 8.7], r: 0.48, track: 1.02, paint: null },
  truck: { L: 7.6, W: 2.36, H: 3.25, yb: 0.5, axle: [1.2, 5.9], r: 0.47, track: 0.95, paint: 0xdadfe2 },
};
Object.assign(VEHICLES, BOXY);

const interp = (pts, d) => { // Hermite monótona sobre el perfil
  let i = 0; while (i < pts.length - 2 && d > pts[i + 1][0]) i++;
  const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], sl = (k) => (k < 0 || k >= pts.length - 1 ? 0 : (pts[k + 1][1] - pts[k][1]) / (pts[k + 1][0] - pts[k][0]));
  const s = sl(i), tan = (a, b) => (a * b <= 0 ? 0 : (2 * a * b) / (a + b)), m0 = i === 0 ? s : tan(sl(i - 1), s), m1 = i === pts.length - 2 ? s : tan(s, sl(i + 1));
  const h = x1 - x0, t = clamp((d - x0) / h), t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
};

// ------------------------------------------------------------------ carrocería por loft
function loftBody(v) {
  const { L, W } = v, half = W / 2, st = [];
  for (const e of [0, 0.015, 0.05, 0.1, 0.17, 0.26, 0.38]) st.push(e, L - e);
  for (let d = 0.52; d < L - 0.42; d += 0.1) st.push(d);
  st.sort((a, b) => a - b);
  const sec = (d) => {
    const nose = smoothstep(0, 0.75, d), tail = smoothstep(0, 0.5, L - d), e0 = Math.min(d, L - d), cap = Math.sqrt(1 - Math.pow(1 - clamp(e0 / 0.12), 2)); // canto redondeado
    const w = half * (0.86 + 0.14 * nose) * (0.93 + 0.07 * tail) - (1 - cap) * 0.09;
    const top = interp(v.roof, d) - (1 - cap) * 0.03, belt = Math.min(v.belt + 0.05 * (d / L), top - 0.035), yb = v.yb + (1 - cap) * 0.07 + 0.09 * (1 - smoothstep(0, 0.5, d)) + 0.1 * (1 - smoothstep(0, 0.6, L - d));
    const cab = clamp((top - v.belt - 0.06) / 0.32), rw = lerp(w - 0.13, v.roofW + 0.04 * (1 - cab), cab), mid = lerp(yb, belt, 0.55);
    return [[0, yb], [w - 0.2, yb], [w - 0.05, yb + 0.035], [w - 0.012, yb + 0.12], [w - 0.022, mid - 0.06], [w, mid + 0.04], [w + 0.004, belt - 0.11], [w - 0.02, belt - 0.025], [w - 0.055, belt], [lerp(w - 0.09, w - 0.1, cab), belt + 0.02 * cab + 0.003],
      [lerp(w - 0.11, lerp(w - 0.1, rw, 0.5), cab), lerp(top - 0.012, lerp(belt, top, 0.5), cab)], [rw + 0.02, top - 0.075 * cab - 0.006], [rw - 0.05, top - 0.018 * cab], [rw * 0.5, top + 0.008], [0, top + 0.016]];
  };
  const round = (p) => { const o = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; o.push([lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)], [lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)]); } o.push(p[p.length - 1]); return o; };
  const pos = [], idx = []; let n = 0;
  for (const d of st) { const h = round(sec(d)); n = h.length; for (const [x, y] of h) pos.push(x, y, d - L / 2); for (const [x, y] of h) pos.push(-x, y, d - L / 2); }
  for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < n - 1; j++) {
    const a = i * 2 * n + j, b = a + 2 * n; idx.push(a, a + 1, b, b, a + 1, b + 1);
    const c = a + n, d = b + n; idx.push(c, d, c + 1, d, d + 1, c + 1);
  }
  for (const [i, f] of [[0, 1], [st.length - 1, 0]]) { // tapas
    const o = i * 2 * n;
    for (let j = 0; j < n - 1; j++) { const a = o + j, b = o + j + 1, c = a + n, d = b + n; f ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c); }
  }
  return finishBody(pos, idx, v, interp(v.roof, L * 0.55));
}
function finishBody(pos, idx, v) {
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g = g.toNonIndexed();
  return projectUV(g, v);
}

// Atlas: fila superior = laterales; fila inferior = trasera | frente | techo.
export const ATLAS = { w: 2048, h: 1024, side: [0, 0, 2048, 512], rear: [0, 512, 640, 512], front: [640, 512, 640, 512], top: [1280, 512, 768, 512] };
const height = (v) => v.H ? v.H + 0.05 : Math.max(...v.roof.map((r) => r[1])) + 0.06;
/** Metros -> píxeles del atlas por región. */
function mapper(v) {
  const H = height(v), P = 4;
  const m = (r, a, b) => [r[0] + P + a * (r[2] - 2 * P), r[1] + P + b * (r[3] - 2 * P)];
  return { H, side: (d, y) => m(ATLAS.side, d / v.L, 1 - y / H), rear: (x, y) => m(ATLAS.rear, x / v.W + 0.5, 1 - y / H), front: (x, y) => m(ATLAS.front, 0.5 - x / v.W, 1 - y / H), top: (x, d) => m(ATLAS.top, d / v.L, x / v.W + 0.5) };
}
function projectUV(g, v) {
  const M = mapper(v), p = g.attributes.position, uv = new Float32Array(p.count * 2), uv1 = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), cz = (a.z + b.z + c.z) / 3 + v.L / 2;
    const cap = cz > v.L - 0.3 && n.z > 0.45 ? 'rear' : cz < 0.4 && n.z < -0.6 ? 'front' : Math.abs(n.x) > 0.52 ? 'side' : 'top';
    [a, b, c].forEach((q, k) => {
      const [u, w] = cap === 'side' ? M.side(q.z + v.L / 2, q.y) : cap === 'rear' ? M.rear(q.x, q.y) : cap === 'front' ? M.front(q.x, q.y) : M.top(q.x, q.z + v.L / 2);
      uv[(i + k) * 2] = u / ATLAS.w; uv[(i + k) * 2 + 1] = 1 - w / ATLAS.h;
      const t = cap === 'side' ? [q.z, q.y] : cap === 'top' ? [q.x, q.z] : [q.x, q.y]; uv1[(i + k) * 2] = t[0] / 0.42; uv1[(i + k) * 2 + 1] = t[1] / 0.42;
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  return g;
}

function boxyBody(v, kind) {
  const parts = [];
  const push = (g) => { g.deleteAttribute('color'); g.deleteAttribute('aMat'); parts.push(g); };
  if (kind === 'bus') push(rbox(v.W, v.H - v.yb, v.L, 0.16, { pos: [0, (v.H + v.yb) / 2, 0] }));
  else {
    push(rbox(v.W, v.H - 1.0, v.L - 2.05, 0.05, { pos: [0, (v.H + 1.0) / 2, 1.0] })); // caja
    push(rbox(2.1, 1.75, 1.8, 0.2, { pos: [0, v.yb + 0.875, -v.L / 2 + 0.92] })); // cabina
  }
  return projectUV(merge(parts), v);
}

// ------------------------------------------------------------------ atlas pintado
/** map (color), orm (R = máscara de pintura, G = rugosidad, B = metal), emi (R = freno, G = faros, B = blanco propio). */
function paintAtlas(kind, v, region = 'intl') {
  const uy = region === 'uy';
  const M = mapper(v), [cm, c] = makeCanvas(ATLAS.w, ATLAS.h), [co, o] = makeCanvas(ATLAS.w, ATLAS.h), [ce, e] = makeCanvas(ATLAS.w, ATLAS.h), rng = mulberry32(kind.length * 7 + (uy ? 31 : 5)), L = v.L, W = v.W;
  c.fillStyle = '#fff'; c.fillRect(0, 0, 2048, 1024); o.fillStyle = 'rgb(255,70,0)'; o.fillRect(0, 0, 2048, 1024); e.fillStyle = '#000'; e.fillRect(0, 0, 2048, 1024);
  const poly = (x, map, pts, r = 0) => { const q = pts.map((p) => map(...p)); x.beginPath(); if (!r) q.forEach((p, i) => (i ? x.lineTo(...p) : x.moveTo(...p))); else q.forEach((p, i) => { const a = q[(i + q.length - 1) % q.length], m = [(a[0] + p[0]) / 2, (a[1] + p[1]) / 2]; if (!i) x.moveTo(...m); const n = q[(i + 1) % q.length]; x.arcTo(...p, (p[0] + n[0]) / 2, (p[1] + n[1]) / 2, r); }); x.closePath(); };
  const fill = (map, pts, { col = '#0a0d10', orm = null, em = null, r = 0, line = 0 }) => { for (const [x, s] of [[c, col], [o, orm], [e, em]]) { if (!s) continue; poly(x, map, pts, r); x.fillStyle = x.strokeStyle = s; if (line) { x.lineWidth = line; x.stroke(); } else x.fill(); } };
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const // Lo oscuro conserva la máscara de pintura (R = 255): negro x color = negro, y así no aparece un halo blanco en los bordes.
    GLASS = 'rgb(255,10,0)', TRIM = 'rgb(255,150,0)', CHROME = 'rgb(0,42,255)', PLASTIC = 'rgb(255,175,0)';
  const glass = (map, pts, r = 14) => {
    fill(map, pts, { col: '#050607', orm: TRIM, r, line: 9 });
    fill(map, pts, { col: '#07090c', orm: GLASS, r });
  };
  const seam = (map, pts) => fill(map, pts, { col: 'rgba(0,0,0,.82)', orm: 'rgb(255,190,0)', line: 2.6, r: 12 });

  // --- trasera: lo que más se ve jugando
  const lens = (pts, r = 12, ring = true) => {
    fill(M.rear, pts, { col: '#070202', orm: TRIM, r, line: 13 });
    fill(M.rear, pts, { col: '#3d0204', orm: 'rgb(0,30,0)', r });
    fill(M.rear, pts, { col: '#120102', orm: 'rgb(0,60,0)', r, line: 5 });
    const q = pts.map((p) => M.rear(...p)), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    e.save(); poly(e, M.rear, pts, r); e.clip(); e.fillStyle = 'rgb(70,0,0)'; e.fillRect(x0, y0, x1 - x0, y1 - y0);
    for (let x = x0 + 5; x < x1; x += 9) for (let y = y0 + 5; y < y1; y += 9) { e.fillStyle = `rgb(${150 + rng() * 60},0,0)`; e.beginPath(); e.arc(x, y, 3.2, 0, 6.3); e.fill(); }
    if (ring) { e.strokeStyle = 'rgb(255,0,0)'; e.lineWidth = 9; poly(e, M.rear, pts, r); e.stroke(); }
    e.restore();
  };
  const plate = (map, x, y) => {
    fill(map, rect(x - 0.27, y - 0.075, x + 0.27, y + 0.075), { col: uy ? '#f4f6f8' : '#e9e6da', orm: 'rgb(0,90,0)', r: 5, em: 'rgb(0,0,26)' });
    if (uy) fill(map, rect(x - 0.265, y + 0.036, x + 0.265, y + 0.073), { col: '#003594', orm: 'rgb(0,90,0)' }); // franja azul Mercosur Uruguay
    const [px, py] = map(x, y), [ax] = map(x - 0.27, y), [bx] = map(x + 0.27, y); c.fillStyle = uy ? '#11161f' : '#17224a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = uy ? '900 36px "Arial Narrow", Arial' : '900 40px "Arial Narrow", Arial';
    const txt = uy ? (kind === 'taxi' ? 'STX 1842' : ['SAA 4821', 'SBA 7319', 'MAA 2045', 'SJA 3190', 'SBA 6014'][Math.floor(rng() * 5)]) : ['SK8 R4T', 'BXB 57T', 'H1T CH', 'TOW 911', 'RA1N Y'][Math.floor(rng() * 5)];
    c.fillText(txt, px, py + (uy ? 6 : 2), Math.abs(bx - ax) * 0.9);
  };
  const bumper = (map, y0, y1) => { fill(map, rect(-W / 2, y0, W / 2, y1), { col: '#0c0d0f', orm: PLASTIC }); };

  if (kind === 'bus') {
    c.fillStyle = uy ? '#eceef0' : '#e8ebec'; c.fillRect(0, 0, 2048, 1024); o.fillStyle = 'rgb(0,70,0)'; o.fillRect(0, 0, 2048, 1024);
    const band = (map, a, b) => {
      if (uy) {
        // Ómnibus montevideano (STM): base plata-blanca, faja roja clásica, filete grafito y cinta celeste STM
        fill(map, rect(a, 0.34, b, 1.15), { col: '#b81822', orm: 'rgb(0,68,0)' });
        fill(map, rect(a, 1.15, b, 1.24), { col: '#222830', orm: 'rgb(0,75,0)' });
        fill(map, rect(a, 1.24, b, 1.32), { col: '#1e82d2', orm: 'rgb(0,70,0)' });
        fill(map, rect(a, 2.66, b, 2.74), { col: '#b81822', orm: 'rgb(0,68,0)' });
      } else {
        fill(map, rect(a, 0.34, b, 1.2), { col: '#0d4c8c', orm: 'rgb(0,70,0)' });
        fill(map, rect(a, 1.2, b, 1.27), { col: '#f2b01e', orm: 'rgb(0,70,0)' });
      }
    };
    band(M.side, 0, L); band(M.rear, -W / 2, W / 2); band(M.front, -W / 2, W / 2);
    if (uy) {
      const [sx, sy] = M.side(L * 0.52, 0.8); c.fillStyle = '#f4f6f7'; c.font = '900 72px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('STM · MONTEVIDEO', sx, sy);
    }
    glass(M.side, rect(0.5, 1.42, L - 0.45, 2.6));
    fill(M.side, rect(0.55, 1.5, L - 0.5, 2.52), { col: '#2a2417', orm: GLASS, em: 'rgb(0,0,120)' });
    for (let d = 1.7; d < L - 0.6; d += 1.38) fill(M.side, rect(d, 1.42, d + 0.09, 2.6), { col: '#050607', orm: TRIM, em: '#000' });
    for (let i = 0; i < 12; i++) { const d = 1.3 + rng() * (L - 2.4), [x, y] = M.side(d, 1.95); for (const k of [c, e]) { k.fillStyle = k === c ? '#070809' : '#000'; k.beginPath(); k.ellipse(x, y, 15, 26, 0, 0, 6.3); k.fill(); k.fillRect(x - 24, y + 24, 48, 90); } }
    for (const d of [1.1, 6.2]) seam(M.side, rect(d, 0.42, d + 1.2, 2.62));
    glass(M.rear, rect(-1.0, 1.75, 1.0, 2.55)); for (const s of [-1, 1]) { lens(rect(s * 1.02, 0.85, s * 1.18, 1.62)); } lens(rect(-0.4, 2.74, 0.4, 2.82), 4);
    for (let i = 0; i < 7; i++) fill(M.rear, rect(-0.75, 0.72 + i * 0.09, 0.75, 0.76 + i * 0.09), { col: '#07111b', orm: TRIM });
    plate(M.rear, 0, 1.4); bumper(M.rear, 0.3, 0.46);
    for (const [map] of [[M.rear], [M.front]]) {
      fill(map, rect(-0.8, 2.66, 0.8, 2.98), { col: '#050505', orm: GLASS });
      if (map === M.front || uy) {
        const [x, y] = map(0, 2.82), label = map === M.front ? (uy ? '125 CERRO' : '99 CENTRO') : '125';
        for (const k of [c, e]) { k.fillStyle = k === c ? '#ffb020' : 'rgb(0,0,255)'; k.font = '700 50px monospace'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(label, x, y); }
      }
    }
    glass(M.front, rect(-1.12, 1.25, 1.12, 2.6), 26); for (const s of [-1, 1]) fill(M.front, rect(s * 0.72, 0.62, s * 1.12, 0.86), { col: '#cfd8df', orm: 'rgb(0,20,0)', em: 'rgb(0,255,0)', r: 10 }); bumper(M.front, 0.3, 0.52);
  } else if (kind === 'truck') {
    for (const [map, a, b] of [[M.side, 2.05, L], [M.rear, -W / 2, W / 2]]) { fill(map, rect(a, 1, b, 3.25), { col: '#dfe3e4', orm: 'rgb(0,95,0)' }); for (let i = 0; i < 70; i++) { const x = lerp(a, b, rng()), h = rng() * 1.8; fill(map, rect(x, 3.2 - h, x + 0.015 + rng() * 0.03, 3.2), { col: `rgba(60,55,45,${rng() * 0.16})` }); } }
    c.save(); { const [x, y] = M.side(4.9, 2.2); c.fillStyle = uy ? '#0e3c78' : '#c4161c'; c.font = uy ? '900 132px Arial Black, Arial' : '900 170px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(uy ? 'DEL PLATA' : 'MAXAM', x, y); c.fillStyle = uy ? '#3aa6e8' : '#1b2c55'; c.fillRect(x - 420, y + 100, 840, 16); c.fillRect(x - 420, y + 126, 840, 7); } c.restore();
    fill(M.rear, rect(-1.06, 1.12, 1.06, 3.1), { col: '#7d868c', orm: 'rgb(0,95,120)', line: 7 }); seam(M.rear, [[0, 1.12], [0.004, 1.12], [0.004, 3.1], [0, 3.1]]);
    for (const x of [-0.16, 0.16]) fill(M.rear, rect(x - 0.02, 1.14, x + 0.02, 3.08), { col: '#9aa3a8', orm: CHROME });
    for (const s of [-1, 1]) { lens(rect(s * 0.86, 1.02, s * 1.14, 1.12), 4); lens(rect(s * 0.98, 3.14, s * 1.12, 3.2), 3); } for (let i = -5; i < 6; i++) fill(M.rear, rect(i * 0.18 - 0.06, 1.16, i * 0.18 + 0.06, 1.2), { col: i % 2 ? '#d8dadb' : '#b01118', orm: 'rgb(0,70,0)' });
    fill(M.side, rect(0, 0.5, 2.02, 2.3), { col: '#ffffff', orm: 'rgb(255,70,0)' }); glass(M.side, [[0.45, 1.42], [1.4, 1.42], [1.4, 2.08], [0.62, 2.08]]); seam(M.side, rect(0.4, 0.75, 1.5, 2.16)); glass(M.front, rect(-0.92, 1.35, 0.92, 2.12), 18);
    fill(M.front, rect(-0.6, 0.75, 0.6, 1.15), { col: '#0b0c0d', orm: TRIM }); for (const s of [-1, 1]) fill(M.front, rect(s * 0.66, 0.72, s * 1.0, 0.95), { col: '#cfd8df', orm: 'rgb(0,20,0)', em: 'rgb(0,255,0)', r: 8 }); bumper(M.front, 0.45, 0.66);
  } else {
    const B = v.belt, roofAt = (d) => interp(v.roof, d), [s0, s1] = v.side, yb = v.yb;
    // Taxi de Montevideo: carrocería negra brillante con techo, parantes y franja amarilla clásica.
    if (kind === 'taxi' && uy) {
      c.fillStyle = '#14171a'; c.fillRect(0, 0, 2048, 1024); o.fillStyle = 'rgb(0,52,0)'; o.fillRect(0, 0, 2048, 1024);
      fill(M.side, rect(1.25, B + 0.03, 3.98, M.H), { col: '#f4ba08', orm: 'rgb(0,58,0)' });
      fill(M.top, rect(-W / 2, 1.35, W / 2, 3.95), { col: '#f4ba08', orm: 'rgb(0,58,0)' });
      fill(M.rear, rect(-W / 2, B + 0.08, W / 2, M.H), { col: '#f4ba08', orm: 'rgb(0,58,0)' });
      fill(M.side, rect(1.9, B - 0.34, 2.85, B - 0.14), { col: '#f4ba08', orm: 'rgb(0,68,0)', r: 8 });
      const [tx, ty] = M.side(2.38, B - 0.24); c.fillStyle = '#111418'; c.font = '900 42px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('TAXI', tx, ty);
    }
    // lateral
    const topY = (d) => roofAt(d) - 0.115, pts = [[s0, B + 0.075]];
    for (let i = 0; i <= 10; i++) { const d = lerp(s0 + (v.belt > 1.1 ? 0.35 : 0.5), s1 - (v.rearWin ? 0.14 : 0.45), i / 10); pts.push([d, topY(d)]); } pts.push([s1, B + 0.085]);
    glass(M.side, pts, 0);
    for (const p of v.pillars) fill(M.side, [[p - 0.045, B + 0.05], [p + 0.045, B + 0.05], [p + 0.02, topY(p) + 0.02], [p - 0.05, topY(p) + 0.02]], { col: '#050607', orm: TRIM });
    fill(M.side, [[s0 - 0.05, B + 0.06], [s1 + 0.02, B + 0.07]], { col: '#b9c1c6', orm: CHROME, line: 4 });
    const doors = [s0 + 0.02, v.pillars[0] ?? Math.min(s1 - 0.1, s0 + 1.25), ...(v.pillars.length ? [Math.min(v.pillars[1] ?? 99, s1 - 0.28)] : [])];
    for (let i = 0; i < doors.length - 1; i++) { seam(M.side, [[doors[i], B + 0.04], [doors[i + 1], B + 0.05], [doors[i + 1], yb + 0.17], [doors[i] + 0.03, yb + 0.17]]); fill(M.side, rect(doors[i + 1] - 0.27, B - 0.11, doors[i + 1] - 0.07, B - 0.07), { col: '#777f85', orm: CHROME, r: 6 }); }
    if (v.doors2) { seam(M.side, rect(2.55, yb + 0.12, 3.75, 2.0)); fill(M.side, rect(3.75, 1.22, 5.1, 1.25), { col: 'rgba(0,0,0,.7)', orm: TRIM }); }
    fill(M.side, rect(0, 0, L, yb + 0.12), { col: '#0b0c0d', orm: PLASTIC });
    for (const d of v.axle) { const [x, y] = M.side(d, v.r), [x2] = M.side(d + v.r + 0.09, v.r), [, y2] = M.side(d, v.r * 2 + 0.09); for (const [k, s] of [[c, '#08090a'], [o, PLASTIC]]) { k.fillStyle = s; k.beginPath(); k.ellipse(x, y, x2 - x, y - y2, 0, 0, 6.3); k.fill(); } }
    fill(M.side, rect(L - 0.3, B - 0.2, L, B - 0.04), { col: '#3d0204', orm: 'rgb(0,30,0)', em: 'rgb(200,0,0)', r: 6 }); fill(M.side, rect(0, B - 0.27, 0.34, B - 0.17), { col: '#cfd8df', orm: 'rgb(0,20,0)', em: 'rgb(0,150,0)', r: 6 });
    { const [x, y] = M.side(L - 0.95, B - 0.02); seam(M.side, rect(L - 1.02, B - 0.14, L - 0.86, B + 0.0)); void x; void y; } // tapa de combustible
    // techo, parabrisas, luneta
    const cabW = (d) => { const t = clamp((roofAt(d) - v.belt - 0.06) / 0.32); return lerp(W / 2 - 0.13, v.roofW, t); };
    glass(M.top, [[-cabW(v.ws[0]) - 0.02, v.ws[0]], [cabW(v.ws[0]) + 0.02, v.ws[0]], [cabW(v.ws[1]) - 0.03, v.ws[1]], [-cabW(v.ws[1]) + 0.03, v.ws[1]]], 0);
    if (v.rw) { glass(M.top, [[-cabW(v.rw[0]) + 0.05, v.rw[0]], [cabW(v.rw[0]) - 0.05, v.rw[0]], [cabW(v.rw[1]) - 0.02, v.rw[1]], [-cabW(v.rw[1]) + 0.02, v.rw[1]]], 0); for (let i = 1; i < 9; i++) { const d = lerp(v.rw[0] + 0.06, v.rw[1] - 0.06, i / 9); fill(M.top, [[-cabW(d) + 0.12, d], [cabW(d) - 0.12, d]], { col: 'rgba(120,60,30,.35)', line: 1.5 }); } }
    if (kind !== 'van' && kind !== 'taxi') fill(M.top, rect(-0.42, v.ws[1] + 0.14, 0.42, v.ws[1] + 0.72), { col: '#06080a', orm: GLASS, r: 10 });
    seam(M.top, [[-W / 2 + 0.17, 0.2], [W / 2 - 0.17, 0.2], [W / 2 - 0.15, v.ws[0] - 0.05], [-W / 2 + 0.15, v.ws[0] - 0.05]]);
    if (v.rw && !v.bed) seam(M.top, [[-W / 2 + 0.2, v.rw[1] + 0.05], [W / 2 - 0.2, v.rw[1] + 0.05], [W / 2 - 0.2, L], [-W / 2 + 0.2, L]]);
    if (v.bed) fill(M.top, rect(-W / 2 + 0.17, v.bed[0], W / 2 - 0.17, v.bed[1]), { col: '#0a0b0c', orm: 'rgb(0,200,0)', r: 8 });
    // trasera
    const ty = v.rearWin ? v.belt : interp(v.roof, L - 0.06), W2 = W / 2;
    bumper(M.rear, 0, yb + 0.3); seam(M.rear, rect(-W2 + 0.33, yb + 0.33, W2 - 0.33, ty - 0.02));
    if (v.rearWin) { const [a, b, w] = v.rearWin; if (kind === 'van') { for (const s of [-1, 1]) glass(M.rear, rect(s * 0.06, a, s * w, b), 16); seam(M.rear, [[0, yb + 0.34], [0.004, yb + 0.34], [0.004, 2.05], [0, 2.05]]); for (const s of [-1, 1]) fill(M.rear, rect(s * 0.05, 1.05, s * 0.09, 1.2), { col: '#0b0c0d', orm: TRIM }); } else glass(M.rear, [[-w - 0.06, a], [w + 0.06, a], [w - 0.04, b], [-w + 0.04, b]], 18); }
    if (kind === 'van') for (const s of [-1, 1]) lens(rect(s * (W2 - 0.2), 0.86, s * (W2 - 0.05), 1.46), 10);
    else if (v.bed) for (const s of [-1, 1]) lens(rect(s * (W2 - 0.24), 0.72, s * (W2 - 0.05), 1.1), 10);
    else if (v.bar) { lens([[-W2 + 0.1, ty - 0.2], [W2 - 0.1, ty - 0.2], [W2 - 0.1, ty - 0.1], [-W2 + 0.1, ty - 0.1]], 8); for (const s of [-1, 1]) lens(rect(s * (W2 - 0.42), ty - 0.27, s * (W2 - 0.08), ty - 0.08), 12); }
    else for (const s of [-1, 1]) { lens([[s * (W2 - 0.52), ty - 0.23], [s * (W2 - 0.07), ty - 0.27], [s * (W2 - 0.08), ty - 0.07], [s * (W2 - 0.5), ty - 0.09]], 10); fill(M.rear, rect(s * (W2 - 0.5), ty - 0.2, s * (W2 - 0.4), ty - 0.12), { col: '#d9dde0', orm: 'rgb(0,30,0)', em: '#000', r: 4 }); }
    plate(M.rear, 0, v.bed ? yb + 0.2 : ty - 0.38); fill(M.rear, rect(-0.34, ty - 0.275, 0.34, ty - 0.245), { col: '#aab2b7', orm: CHROME, r: 3 });
    { const [x, y] = M.rear(0, ty - 0.13); c.fillStyle = '#c8d0d5'; o.fillStyle = CHROME; for (const k of [c, o]) { k.beginPath(); k.ellipse(x, y, 17, 13, 0, 0, 6.3); k.fill(); } }
    for (const s of [-1, 1]) fill(M.rear, rect(s * 0.62, yb + 0.12, s * 0.8, yb + 0.17), { col: '#5a0306', orm: 'rgb(0,50,0)', r: 3 });
    // frente
    const fy = interp(v.roof, 0.03); bumper(M.front, 0, yb + 0.14); fill(M.front, rect(-0.52, yb + 0.16, 0.52, fy - 0.1), { col: '#08090a', orm: TRIM, r: 14 });
    for (let y = yb + 0.2; y < fy - 0.13; y += 0.05) fill(M.front, rect(-0.49, y, 0.49, y + 0.015), { col: '#8f989e', orm: CHROME });
    for (const s of [-1, 1]) fill(M.front, [[s * 0.55, fy - 0.17], [s * (W2 - 0.12), fy - 0.15], [s * (W2 - 0.12), fy - 0.02], [s * 0.6, fy - 0.07]], { col: '#dfe6ea', orm: 'rgb(0,18,0)', em: 'rgb(0,255,0)', r: 8 });
    plate(M.front, 0, yb + 0.255);
  }
  return { map: canvasTexture(cm, { srgb: true, repeat: false }), orm: canvasTexture(co, { repeat: false }), emi: canvasTexture(ce, { repeat: false }) };
}

// ------------------------------------------------------------------ piezas sueltas
const RUBBER = { color: 0x0d0e10, rough: 0.72 }, DARK = { color: 0x0a0b0c, rough: 0.6 }, CHROMED = { color: 0xc3cbd0, rough: 0.14, metal: 1 };
function wheel(r, w, style = 0) {
  const p = [], out = (g) => g.rotateZ(-Math.PI / 2);
  const prof = [[r * 0.64, -w / 2], [r * 0.93, -w / 2], [r * 0.985, -w * 0.4], [r, -w * 0.3], [r, w * 0.3], [r * 0.985, w * 0.4], [r * 0.93, w / 2], [r * 0.64, w / 2]].map((a) => new THREE.Vector2(...a));
  p.push(part(out(new THREE.LatheGeometry(prof, 30)), RUBBER));
  for (const k of [-0.26, 0, 0.26]) p.push(part(out(new THREE.CylinderGeometry(r * 1.001, r * 1.001, w * 0.035, 30, 1, true).translate(0, k * w, 0)), { color: 0x020202, rough: 0.9 }));
  const rim = { color: style === 2 ? 0x2a2d31 : 0xa7b0b6, rough: 0.2, metal: 1 };
  p.push(part(out(new THREE.LatheGeometry([[r * 0.6, -w * 0.5], [r * 0.65, w * 0.42], [r * 0.67, w * 0.5], [r * 0.63, w * 0.5], [r * 0.59, w * 0.3], [r * 0.57, -w * 0.45]].map((a) => new THREE.Vector2(...a)), 30)), rim));
  p.push(part(out(new THREE.CylinderGeometry(r * 0.44, r * 0.44, 0.02, 28).translate(0, w * 0.05, 0)), { color: 0x55595c, rough: 0.35, metal: 1 }));
  p.push(part(out(new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.01, 28).translate(0, -w * 0.1, 0)), { color: 0x050506, rough: 0.9 }));
  const n = style === 1 ? 10 : 5;
  for (let i = 0; i < n; i++) for (const s of style === 1 ? [0] : [-0.13, 0.13]) { const a = (i / n) * 6.283 + s; p.push(box(w * 0.16, r * 0.5, r * (style === 1 ? 0.085 : 0.075), { ...rim, pos: [w * 0.36, r * 0.36, 0] }).applyMatrix4(new THREE.Matrix4().makeRotationX(a))); }
  p.push(part(out(new THREE.CylinderGeometry(r * 0.13, r * 0.16, w * 0.2, 16).translate(0, w * 0.36, 0)), rim));
  return merge(p);
}
/** Eje completo: dos ruedas espejadas en una sola malla. */
function axle(r, w, track, style) { const a = wheel(r, w, style).translate(track, 0, 0), b = wheel(r, w, style).rotateY(Math.PI).translate(-track, 0, 0); return merge([a, b]); }

function details(kind, v) {
  const p = [], { L, W } = v, zr = L / 2, body = { color: 0x101214, rough: 0.55 };
  // interior oscuro de los pasarruedas y bajos
  const top = kind === 'bus' ? 1.1 : kind === 'truck' ? 1.0 : v.belt - 0.16;
  p.push(box(W - 0.62, top - v.yb - 0.02, L - 0.5, { ...DARK, rough: 0.95, pos: [0, (top + v.yb) / 2, 0] }), box(W - 0.35, 0.12, L - 0.35, { ...DARK, rough: 0.95, pos: [0, v.yb + 0.08, 0] }));
  if (v.belt) {
    const y = v.yb + 0.2, B = v.belt;
    p.push(rbox(W - 0.06, 0.2, 0.2, 0.07, { ...body, pos: [0, y + 0.02, zr - 0.035] })); // parachoques trasero: de aquí se cuelga el patinador
    p.push(rbox(W - 0.5, 0.035, 0.1, 0.015, { color: 0x3b4146, rough: 0.35, metal: 0.8, pos: [0, y + 0.125, zr] }), rbox(W - 0.1, 0.16, 0.16, 0.06, { ...body, pos: [0, v.yb + 0.1, -zr + 0.05] }));
    for (const s of v.bed ? [1] : [-1, 1]) { const q = [s * (W / 2 - 0.42), v.yb + 0.07, zr - 0.02]; p.push(cyl(0.045, 0.045, 0.2, 18, { ...CHROMED, rot: [Math.PI / 2, 0, 0], pos: q }), cyl(0.036, 0.036, 0.21, 16, { color: 0x030303, rough: 1, rot: [Math.PI / 2, 0, 0], pos: q })); }
    for (const s of [-1, 1]) { const mz = v.side[0] - L / 2 + 0.28; p.push(rbox(0.2, 0.14, 0.11, 0.045, { ...body, pos: [s * (W / 2 + 0.07), B + 0.15, mz] }), box(0.16, 0.1, 0.01, { color: 0x9fb4c0, rough: 0.03, metal: 1, pos: [s * (W / 2 + 0.07), B + 0.15, mz + 0.057] }), rod([s * (W / 2 - 0.08), B + 0.07, mz - 0.02], [s * (W / 2 + 0.02), B + 0.12, mz], 0.02, body)); }
    const wz = v.ws[0] - L / 2 + 0.03, wy = interp(v.roof, v.ws[0]) + 0.035; for (const s of [-0.55, 0.12]) p.push(rod([s, wy, wz], [s + 0.5, wy + 0.055, wz + 0.09], 0.011, DARK, 6));
    const ry = Math.max(...v.roof.map((r) => r[1]));
    if (kind === 'sedan' || kind === 'suv' || kind === 'taxi') p.push(rbox(0.05, 0.07, 0.16, 0.022, { ...body, pos: [0, interp(v.roof, 3.2) + 0.045, 3.2 - L / 2], rot: [0.25, 0, 0] })); // antena
    if (kind === 'suv' || kind === 'van') for (const s of [-1, 1]) p.push(tube([[s * (v.roofW - 0.04), ry - 0.03, 2.2 - L / 2], [s * (v.roofW - 0.04), ry + 0.045, 2.4 - L / 2], [s * (v.roofW - 0.04), ry + 0.045, 4.0 - L / 2], [s * (v.roofW - 0.04), ry - 0.05, 4.25 - L / 2]], 0.017, CHROMED));
    if (kind === 'sport') { p.push(rbox(1.5, 0.03, 0.24, 0.012, { ...body, rough: 0.25, pos: [0, 1.2, zr - 0.22], rot: [-0.12, 0, 0] })); for (const s of [-0.55, 0.55]) p.push(box(0.03, 0.2, 0.13, { ...body, pos: [s, 1.1, zr - 0.24] })); for (let i = -3; i <= 3; i++) p.push(box(0.014, 0.1, 0.24, { ...body, pos: [i * 0.17, v.yb + 0.03, zr - 0.06] })); }
    if (v.taxi) p.push(rbox(0.66, 0.17, 0.22, 0.05, { color: 0xffc845, glow: 2.4, rough: 0.3, pos: [0, 1.55, 0.1] }), rbox(0.72, 0.03, 0.28, 0.01, { ...body, pos: [0, 1.46, 0.1] }));
    if (v.bed) { for (const s of [-1, 1]) p.push(rbox(0.09, 0.07, 1.95, 0.025, { ...body, pos: [s * (W / 2 - 0.12), 1.19, 1.58] })); p.push(tube([[-0.78, 1.15, 0.72], [-0.7, 1.86, 0.62], [0.7, 1.86, 0.62], [0.78, 1.15, 0.72]], 0.035, { ...body, metal: 0.6, rough: 0.3 })); p.push(rbox(0.7, 0.36, 0.55, 0.05, { color: 0x6b4a28, rough: 0.8, pos: [0.3, 1.22, 1.3] })); }
  } else if (kind === 'bus') {
    p.push(rbox(W + 0.04, 0.24, 0.24, 0.08, { ...body, pos: [0, 0.48, zr - 0.02] }), rbox(1.7, 0.26, 2.6, 0.1, { color: 0xc9cfd2, rough: 0.4, pos: [0, v.H + 0.1, 1.6] }), rbox(1.5, 0.2, 1.6, 0.08, { color: 0xc9cfd2, rough: 0.4, pos: [0, v.H + 0.08, -2.6] }));
    for (const s of [-1, 1]) p.push(tube([[s * 1.2, 2.7, -zr + 0.1], [s * 1.42, 2.72, -zr - 0.18], [s * 1.45, 2.45, -zr - 0.2]], 0.02, body), rbox(0.2, 0.4, 0.09, 0.03, { ...body, pos: [s * 1.45, 2.25, -zr - 0.2] }));
  } else {
    p.push(rbox(W - 0.1, 0.12, 0.12, 0.03, { color: 0x8b1015, rough: 0.4, pos: [0, 0.62, zr - 0.02] }), box(0.1, 0.5, 0.1, { ...body, pos: [-0.7, 0.8, zr - 0.06] }), box(0.1, 0.5, 0.1, { ...body, pos: [0.7, 0.8, zr - 0.06] }), rod([-0.8, 0.8, -zr + 2], [-0.8, 0.8, zr - 0.1], 0.07, body), rod([0.8, 0.8, -zr + 2], [0.8, 0.8, zr - 0.1], 0.07, body), rbox(0.5, 0.45, 1.0, 0.1, { ...CHROMED, rough: 0.3, pos: [-0.85, 0.72, -0.6] }));
    for (const s of [-1, 1]) p.push(rbox(0.1, 0.4, 0.2, 0.04, { ...body, pos: [s * 1.2, 1.75, -zr + 0.35] }), rod([s * 1.0, 1.9, -zr + 0.4], [s * 1.2, 1.9, -zr + 0.35], 0.02, body), box(0.55, 0.5, 0.03, { ...RUBBER, pos: [s * 0.85, 0.45, zr - 0.35] }));
  }
  return merge(p);
}

const cache = new Map(), texCache = new Map();
let droplets, detailMat;
function texFor(kind, v, region = 'intl') {
  const key = `${kind}:${region}`;
  if (texCache.has(key)) return texCache.get(key);
  const t = paintAtlas(kind, v, region);
  texCache.set(key, t); return t;
}
function assets(kind) {
  if (cache.has(kind)) return cache.get(kind);
  const v = VEHICLES[kind], style = kind === 'sport' ? 2 : kind === 'suv' || kind === 'pickup' ? 0 : 1, w = kind === 'bus' || kind === 'truck' ? 0.32 : kind === 'sport' ? 0.27 : 0.23;
  const a = { v, body: v.roof ? loftBody(v) : boxyBody(v, kind), details: details(kind, v), axle: axle(v.r, w, v.track, style), tex: texFor(kind, v, 'intl'), height: height(v) };
  cache.set(kind, a); return a;
}

function bodyMaterial(a, paint) {
  droplets ??= dropletNormals();
  if (droplets.channel !== 1) droplets.channel = 1;
  const m = new THREE.MeshPhysicalMaterial({ color: paint, map: a.tex.map, roughnessMap: a.tex.orm, metalnessMap: a.tex.orm, emissiveMap: a.tex.emi, emissive: 0xffffff, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.04, clearcoatNormalMap: droplets, clearcoatNormalScale: new THREE.Vector2(0.3, 0.3) });
  const u = m.userData.u = { uTail: { value: 1 }, uHead: { value: 1 }, uArch: { value: new THREE.Vector4(a.v.axle[0] - a.v.L / 2, a.v.axle[1] - a.v.L / 2, a.v.r, a.v.r + 0.055) }, uArchX: { value: a.v.W / 2 - 0.33 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj; uniform float uTail, uHead, uArchX; uniform vec4 uArch;')
      .replace('#include <map_fragment>', `
        // Pasarruedas recortados analíticamente: borde perfecto sin geometría extra.
        if (abs(vObj.x) > uArchX && min(distance(vObj.zy, vec2(uArch.x, uArch.z)), distance(vObj.zy, vec2(uArch.y, uArch.z))) < uArch.w) discard;
        vec4 ormT = texture2D(roughnessMap, vRoughnessMapUv);
        vec3 tx = texture2D(map, vMapUv).rgb;
        float dirt = (1.0 - smoothstep(0.2, 0.75, vObj.y)) * 0.5;                 // mugre de ruta en los bajos
        diffuseColor.rgb = mix(mix(tx, tx * diffuse, ormT.r), vec3(0.035, 0.032, 0.028), dirt);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(ormT.g, 0.7, dirt);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max(ormT.b, ormT.r * 0.35 * smoothstep(0.3, 0.8, tx.g)) * (1.0 - dirt);')
      .replace('#include <emissivemap_fragment>', `vec3 em = texture2D(emissiveMap, vEmissiveMapUv).rgb;
        totalEmissiveRadiance = vec3(1.0, 0.028, 0.012) * em.r * em.r * uTail * 7.0 + vec3(1.0, 0.94, 0.82) * em.g * uHead * 9.0 + tx * em.b * 2.2;`);
  };
  m.customProgramCacheKey = () => 'carbody';
  return m;
}

/** Ranuras de color que cambian por vehículo. Las usan todos sus niveles de detalle. */
const CAR_SLOTS = { paint: 1, paint_roof: 2, paint_accent: 3, paint_stripe: 4 }, carGeo = {}, carFit = {};
function bakedCar(kind, length, level, gltf, quita = null) {
  return (carGeo[kind + level + (quita ?? '')] ??= (() => {
    const holder = new THREE.Group(), model = gltf.scene.clone(true);
    if (level) { model.scale.copy(carFit[kind].scale); model.position.copy(carFit[kind].position); } else carFit[kind] = fitToLength(model, length);
    if (quita) { const fuera = []; model.traverse((o) => { if (o.isMesh && quita.test(o.material.name)) fuera.push(o); }); for (const o of fuera) o.removeFromParent(); }
    holder.add(model); return bakeModel(holder, { slots: kind === 'bus' ? { ...CAR_SLOTS, bus_body: CAR_SLOTS.paint } : CAR_SLOTS, beams: { headlight: BEAM.head, taillight: BEAM.tail }, spin: true });
  })());
}

/** Letras de 5 × 7 puntos: cinco columnas por letra, el bit bajo es la fila de arriba. */
const FONT = { 0: [62, 81, 73, 69, 62], 3: [33, 65, 69, 75, 49], 4: [24, 20, 18, 127, 16], 6: [60, 74, 73, 73, 48], 7: [1, 113, 9, 5, 3], 8: [54, 73, 73, 73, 54], 9: [6, 73, 73, 41, 30], B: [127, 73, 73, 73, 54], D: [127, 65, 65, 34, 28], G: [62, 65, 73, 73, 122], J: [32, 64, 65, 63, 1], L: [127, 64, 64, 64, 64], M: [127, 2, 12, 2, 127], N: [127, 4, 8, 16, 127], P: [127, 9, 9, 9, 6], S: [70, 73, 73, 73, 49], U: [63, 64, 64, 64, 63], V: [31, 32, 64, 32, 31], 1: [0, 66, 127, 64, 0], 2: [66, 97, 81, 73, 70], 5: [39, 69, 69, 69, 57], C: [62, 65, 65, 65, 34], E: [127, 73, 73, 73, 65], R: [127, 9, 25, 41, 70], O: [62, 65, 65, 65, 62], T: [1, 1, 127, 1, 1], A: [126, 17, 17, 17, 126], X: [99, 20, 8, 20, 99], I: [0, 65, 127, 65, 0], Y: [7, 8, 112, 8, 7], ' ': [0, 0, 0] };
const TRUCK_DECK = [[0, 1.75], [0.9, 2.4], [1.5, 2.9], [1.95, 3.25], [7.6, 3.25]];
const BUS_SIGN = { intl: '25 CITY' };
const ledText = (t) => { const c = [...t].flatMap((k) => [...FONT[k], 0]).slice(0, 64), n = Math.max(0, c.length - 1); while (c.length < 64) c.push(0); return { uLed: { value: c }, uLedN: { value: n } }; };

/** Cabina de cada vehículo para cabin.glsl.js: z delantera y trasera, semiancho, techo · cintura, asiento, z de la primera fila, paso · filas, x de butaca. */
const CABIN = {
  sedan: [-0.72, 1.5, 0.8, 1.4, 0.93, 0.5, 0.2, 0.95, 2, 0.38], suv: [-0.85, 2.3, 0.84, 1.66, 1.12, 0.68, 0.1, 1.0, 2, 0.41], van: [-1.5, -0.35, 0.88, 2.1, 1.22, 0.86, -0.6, 1.0, 1, 0.45],
  sport: [-0.55, 1.4, 0.82, 1.2, 0.86, 0.33, 0.42, 1.0, 1, 0.38], pickup: [-1.05, 0.62, 0.86, 1.74, 1.14, 0.72, -0.2, 0.75, 2, 0.42], bus: [-5.8, 5.8, 1.24, 2.62, 1.2, 0.98, -4.75, 0.9, 12, 0.72], truck: [-3.78, -1.95, 1.04, 2.24, 1.34, 0.98, -2.45, 1.0, 1, 0.5],
};
export { CABIN as CABINAS };
CABIN.taxi = CABIN.sedan; CABIN.cachila = [-0.46, 1.34, 0.64, 1.74, 1.28, 0.78, 0.28, 0.8, 2, 0.3];
export const cabinOf = (kind, people) => { const c = CABIN[kind]; return { uCabA: { value: new THREE.Vector4(...c.slice(0, 4)) }, uCabB: { value: new THREE.Vector4(...c.slice(4, 8)) }, uCabC: { value: new THREE.Vector4(c[8], c[9], people, Math.random() * 50) }, uCabLamp: kind === 'bus' ? LOOK.uBusLamp : NO_LAMP, ...ledText(kind === 'bus' ? BUS_SIGN.intl : kind === 'taxi' ? 'TAXI' : ''), uLedDark: { value: +(kind === 'bus') } }; }, NO_LAMP = { value: 0 };

const parked = {};
/** Material de los vehículos quietos o lejanos, instanciados: mismos reflejos y vidrios, sin nadie adentro y con las luces apagadas. */
export function parkedMaterial(kind) {
  if (!parked[kind]) { const m = parked[kind] = vertexPBR({ coat: true, rim: true, spin: true, slots: 1, cabin: cabinOf(kind, 0), side: THREE.DoubleSide }); m.userData.u.uBeam.value.set(0.02, 0.12); }
  return parked[kind];
}
export const PARKED = { beams: { headlight: BEAM.head, taillight: BEAM.tail }, spin: true }; // opciones de bakeModel que pide ese material

// Ómnibus de Montevideo sin logos: [carrocería, pollera, filete]
const UY_BUS = [
  [0xe9ebea, 0x1b2c55, 0xb92a2a, '125 CERRO'], [0xe8b820, 0x1d4fa6, 0x1d4fa6, '195 PRADO'], [0xe9ebea, 0xb81822, 0x1e82d2, '128 PASO'], [0xd8d2bd, 0xb9252b, 0xb9252b, '306 CASABO'], [0xc3202a, 0xb01a24, 0xf0ece0, 'D10 CENTRO'], [0xf0b81c, 0xe0a010, 0xc3202a, '427 PORTON'],
  [0xf2f3f0, 0x1f7f48, 0xf0b920, 'SAN JOSE'], [0xf2f3f0, 0x23529e, 0xe87a1c, 'LAS PIEDRAS'], [0x2a7fc0, 0xf2f3f0, 0xf2f3f0, 'LIBERTAD'], // interdepartamentales
  [0xe85f1c, 0xd9531a, 0x23262b, 'PASCUAL'], // los naranjas de Playa Pascual: ver TrafficSystem
];

/** Instancia de vehículo: grupo con carrocería, accesorios y dos ejes. */
export class Vehicle {
  /** esp: { paint, livery: { uy, intl }, gente, quita } de los vehículos de servicio (Criollos.js). */
  constructor(kind, esp = null) {
    const a = assets(kind), v = a.v;
    this.kind = this.tipo = kind; this.esp = esp; this.spec = this.base = v; this.region = 'intl'; this.length = v.L; this.width = v.W; this.height = a.height - 0.06;
    // Altura a la que pisa el patinador si aterriza encima.
    // Alturas pisables: siguen los modelos (caja abierta de la pickup, cabina con deflector del camión).
    this.deck = (d) => (v.bed && d > v.bed[0] + 0.12 && d < v.bed[1] - 0.08 ? 0.79 : v.roof ? interp(v.roof, clamp(d, 0, v.L)) : kind === 'truck' ? interp(TRUCK_DECK, clamp(d, 0, v.L)) : v.H);
    this.material = bodyMaterial(a, 0xffffff);
    detailMat ??= vertexPBR();
    this.group = new THREE.Group(); this.chassis = new THREE.Group();
    this.body = new THREE.Mesh(a.body, this.material); this.trim = new THREE.Mesh(a.details, detailMat);
    this.axles = v.axle.map((d) => { const m = new THREE.Mesh(a.axle, detailMat); m.position.set(0, v.r, d - v.L / 2); return m; });
    this.chassis.add(this.body, this.trim); this.group.add(this.chassis, ...this.axles);
    for (const m of [this.body, this.trim, ...this.axles]) { m.castShadow = m.receiveShadow = true; }
    this.repaint(Math.random);
    if (ASSETS[kind]) loadModel(kind).then((g) => { if (!g) return; this.attachModel(g); loadLods(kind).then((l) => l && this.attachLods(l)); });
  }
  /** Cambia el diseño regional (p. ej. 'uy' para ómnibus STM, taxis negro/amarillo y chapas Mercosur). */
  setRegion(region) {
    if (this.region === region) return;
    this.region = region;
    const t = texFor(this.kind, this.spec, region);
    this.material.map = t.map; this.material.roughnessMap = t.orm; this.material.metalnessMap = t.orm; this.material.emissiveMap = t.emi;
    this._applyModelRegion();
  }
  _librea() { return librea(this.esp.livery[this.region], { L: this.length, W: this.width, H: this.spec.H ?? Math.max(...this.spec.roof.map((r) => r[1])) }); }
  _applyModelRegion() {
    if (!this.modelLoaded) return;
    if (this.esp) { if (this.esp.livery) this.modelMat.userData.u.uLib.value = this._librea().uLib.value; return; }
    const uy = this.region === 'uy', c = this.modelMat.userData.u.uSlot.value, S = CAR_SLOTS;
    if (this.kind === 'taxi') {
      this.material.color.set(uy ? 0xeeeeea : 0xe0a008); c[S.paint_roof - 1].set(uy ? 0xf0a41c : 0xe0a008); // taxi montevideano actual: blanco con techo amarillo
    } else if (this.kind === 'bus') {
      const u = this.modelMat.userData.u, t = ledText(uy ? UY_BUS[this.busLivery ?? 0][3] : BUS_SIGN.intl); u.uLed.value = t.uLed.value; u.uLedN.value = t.uLedN.value;
      const l = uy ? UY_BUS[this.busLivery ?? 0] : [null, 0x0d4c8c, 0xf2b01e]; c[S.paint_accent - 1].set(l[1]); c[S.paint_stripe - 1].set(l[2]); this.material.color.set(l[0] ?? 0xebeef0);
    }
  }
  /** Sustituye la malla procedural por un .glb (ver AssetLoader.js), fundido en una sola malla: una llamada por auto y por pase. */
  attachModel(gltf) {
    const b = bakedCar(this.kind, this.base.L, 0, gltf, this.esp?.quita), S = CAR_SLOTS;
    const m = this.modelMat = vertexPBR({ coat: true, rim: true, spin: true, slots: 4, livery: this.esp?.livery && this._librea(), cabin: cabinOf(this.kind, this.esp?.gente ?? (this.kind === 'bus' ? 0.75 : this.kind === 'taxi' ? 0.6 : 0.45)), side: THREE.DoubleSide }), u = m.userData.u;
    for (const k in b.colors) u.uSlot.value[k - 1].copy(b.colors[k]);
    u.uSlot.value[S.paint - 1] = this.material.color; // el mismo objeto: repaint() y setRegion() llegan solos
    this.lod = 0; this.lods = [b.geometry]; this.modelLoaded = true;
    this.model = new THREE.Mesh(b.geometry, m); this.model.castShadow = this.model.receiveShadow = true;
    this._applyModelRegion();
    this.body.visible = this.trim.visible = false; this.axles.forEach((x) => (x.visible = false)); this.chassis.add(this.model);
  }
  /** Versiones livianas del modelo ya montado: misma escala y apoyo que el completo. */
  attachLods(gltfs) { gltfs.forEach((g, i) => this.lods.push(bakedCar(this.kind, this.base.L, i + 1, g, this.esp?.quita).geometry)); }
  setLod(l) { if (LIVIANO && this.lods?.length > 2) { this.lods[3] ??= simplifica(this.lods[2], this.length * 0.055); l++; } if (this.lods?.[l] && l !== this.lod) { this.lod = l; this.model.geometry = this.lods[l]; } }
  repaint(rng) {
    if (this.esp) { this.material.color.set(this.esp.paint); return; }
    if (this.modelLoaded && this.kind === 'taxi' && this.region === 'uy') { this.material.color.set(0xeeeeea); return; }
    if (this.modelLoaded && this.kind === 'bus' && this.region === 'uy') { this.busLivery = this.zona === 'playapascual' && rng() < 0.7 ? 9 : Math.floor(rng() * 9); this._applyModelRegion(); return; }
    this.material.color.set(this.spec.paint ?? PAINTS[Math.floor(rng() * PAINTS.length)]);
  }
  set tail(x) {
    this.material.userData.u.uTail.value = x;
    if (this.modelMat) this.modelMat.userData.u.uBeam.value.y = x * 5.5;
  }
  set head(x) {
    this.material.userData.u.uHead.value = x;
    if (this.modelMat) this.modelMat.userData.u.uBeam.value.x = x * 8;
  }
  roll(d) {
    const da = d / this.spec.r;
    for (const a of this.axles) a.rotation.x -= da;
    if (this.modelMat) { const r = this.modelMat.userData.u.uRoll; r.value = (r.value - da) % (Math.PI * 2); }
  }
}

// ------------------------------------------------------------------ vehículos personales (rivales y jugador)
/** Devuelve { geo, wheels:[{geo,pos,r}], hands, feet } en el espacio del corredor (mira a -Z). */
export function buildRide(kind, tint = 0x29b8ff) {
  const alu = { color: 0x3a4046, rough: 0.28, metal: 0.9 }, blk = { color: 0x101214, rough: 0.6 }, col = { color: tint, rough: 0.2, metal: 0.4 };
  const lamp = (p, s = [0.09, 0.05, 0.03]) => box(...s, { color: 0xfff2da, glow: 14, pos: p }), stop = (p, s = [0.09, 0.03, 0.02]) => box(...s, { color: 0xff1a10, glow: 8, pos: p });
  const small = (r, w) => merge([part(new THREE.TorusGeometry(r - w / 2, w / 2, 12, 30).rotateY(Math.PI / 2), RUBBER), cyl(r * 0.62, r * 0.62, w * 0.7, 20, { ...alu, rot: [0, 0, Math.PI / 2] }), cyl(r * 0.2, r * 0.2, w * 1.1, 12, { ...CHROMED, rot: [0, 0, Math.PI / 2] }), box(w * 0.75, r * 1.1, r * 0.16, { ...col })]);
  if (kind === 'scooter') { // monopatín eléctrico
    return { hands: [[-0.23, 1.06, -0.4], [0.23, 1.06, -0.4]], wheels: [{ geo: small(0.115, 0.055), pos: [0, 0.115, -0.52] }, { geo: small(0.115, 0.055), pos: [0, 0.115, 0.42] }], r: 0.115,
      geo: merge([rbox(0.17, 0.065, 0.74, 0.025, { ...alu, pos: [0, 0.15, -0.02] }), box(0.14, 0.006, 0.62, { color: 0x08090a, rough: 0.95, pos: [0, 0.185, 0] }), box(0.012, 0.018, 0.6, { ...col, glow: 5, pos: [-0.086, 0.14, 0] }), box(0.012, 0.018, 0.6, { ...col, glow: 5, pos: [0.086, 0.14, 0] }),
        rod([0, 0.16, -0.36], [0, 0.27, -0.5], 0.032, alu, 12), rod([0, 0.24, -0.5], [0, 1.05, -0.415], 0.024, alu, 14), rod([-0.27, 1.06, -0.41], [0.27, 1.06, -0.41], 0.014, alu), rod([-0.28, 1.06, -0.41], [-0.15, 1.06, -0.41], 0.02, blk), rod([0.15, 1.06, -0.41], [0.28, 1.06, -0.41], 0.02, blk),
        tube([[0, 0.24, -0.4], [0, 0.265, -0.52], [0, 0.18, -0.66]], 0.032, blk), tube([[0, 0.17, 0.3], [0, 0.265, 0.42], [0, 0.2, 0.55]], 0.032, blk), rod([-0.045, 0.27, -0.5], [-0.045, 0.115, -0.52], 0.012, alu), rod([0.045, 0.27, -0.5], [0.045, 0.115, -0.52], 0.012, alu), lamp([0, 0.95, -0.46], [0.06, 0.05, 0.03]), stop([0, 0.225, 0.555]), rbox(0.07, 0.025, 0.05, 0.008, { color: 0x0d2030, glow: 0.8, pos: [0, 1.085, -0.4] })]) };
  }
  if (kind === 'eskate') { // skate eléctrico
    const deck = new THREE.CapsuleGeometry(0.118, 0.72, 8, 20).rotateX(Math.PI / 2).scale(1, 0.11, 1); { const p = deck.attributes.position; for (let i = 0; i < p.count; i++) { const z = Math.abs(p.getZ(i)); if (z > 0.3) p.setY(i, p.getY(i) + (z - 0.3) * (z - 0.3) * 1.1); } deck.computeVertexNormals(); }
    const w = merge([-1, 1].map((s) => cyl(0.048, 0.048, 0.055, 22, { ...col, rough: 0.4, rot: [0, 0, Math.PI / 2], pos: [s * 0.125, 0, 0] })));
    return { hands: null, wheels: [{ geo: w, pos: [0, 0.048, -0.3] }, { geo: w, pos: [0, 0.048, 0.3] }], r: 0.048,
      geo: merge([part(deck, { color: 0x15171a, rough: 0.9, pos: [0, 0.125, 0] }), rbox(0.13, 0.03, 0.4, 0.01, { ...blk, pos: [0, 0.095, 0] }), ...[-0.3, 0.3].flatMap((z) => [rod([-0.1, 0.05, z], [0.1, 0.05, z], 0.013, CHROMED), rbox(0.07, 0.05, 0.07, 0.01, { ...alu, pos: [0, 0.085, z] })]), box(0.2, 0.008, 0.012, { color: 0xff2010, glow: 8, pos: [0, 0.14, 0.475] }), box(0.2, 0.008, 0.012, { color: 0xffffff, glow: 10, pos: [0, 0.14, -0.475] }), box(0.01, 0.012, 0.44, { ...col, glow: 6, pos: [-0.1, 0.102, 0] }), box(0.01, 0.012, 0.44, { ...col, glow: 6, pos: [0.1, 0.102, 0] })]) };
  }
  if (kind === 'moto') { // naked eléctrica
    const w = (r, t) => merge([part(new THREE.TorusGeometry(r - t / 2, t / 2, 14, 36).rotateY(Math.PI / 2).scale(1.15, 1, 1), RUBBER), part(new THREE.TorusGeometry(r - t - 0.012, 0.018, 10, 36).rotateY(Math.PI / 2).scale(2, 1, 1), col), ...Array.from({ length: 5 }, (_, i) => box(0.03, (r - t) * 2, 0.026, { ...alu, rot: [i * 0.628, 0, 0] })), cyl(0.12, 0.12, 0.012, 26, { ...CHROMED, rot: [0, 0, 1.571], pos: [0.075, 0, 0] }), cyl(0.05, 0.05, 0.16, 16, { ...alu, rot: [0, 0, 1.571] })]);
    const tank = new THREE.SphereGeometry(1, 28, 18).scale(0.17, 0.15, 0.32);
    return { hands: [[-0.34, 1.0, -0.42], [0.34, 1.0, -0.42]], wheels: [{ geo: w(0.315, 0.13), pos: [0, 0.315, -0.74] }, { geo: w(0.32, 0.18), pos: [0, 0.32, 0.7] }], r: 0.317,
      geo: merge([part(tank, { ...col, pos: [0, 0.88, -0.16], rot: [-0.12, 0, 0] }), rbox(0.24, 0.36, 0.46, 0.06, { ...blk, metal: 0.5, rough: 0.35, pos: [0, 0.5, -0.05] }), ...[0, 1, 2, 3, 4].map((i) => box(0.27, 0.014, 0.4, { ...alu, pos: [0, 0.38 + i * 0.06, -0.05] })), rbox(0.24, 0.08, 0.5, 0.035, { color: 0x0b0c0d, rough: 0.55, pos: [0, 0.86, 0.32], rot: [0.08, 0, 0] }), part(new THREE.ConeGeometry(0.12, 0.42, 4).rotateX(Math.PI / 2).scale(1, 0.5, 1), { ...col, pos: [0, 0.93, 0.66], rot: [0.2, 0, 0] }), stop([0, 0.93, 0.8], [0.16, 0.03, 0.02]),
        ...[-1, 1].flatMap((s) => [rod([s * 0.1, 0.96, -0.46], [s * 0.1, 0.32, -0.74], 0.026, CHROMED, 12), rod([s * 0.1, 0.66, -0.59], [s * 0.1, 0.32, -0.74], 0.035, blk, 12), rod([s * 0.1, 0.45, 0.2], [s * 0.1, 0.32, 0.7], 0.03, alu, 10), rod([s * 0.08, 0.5, 0.16], [s * 0.05, 0.84, 0.5], 0.018, alu), rod([s * 0.09, 0.93, -0.42], [s * 0.1, 0.55, -0.2], 0.022, col), rod([s * 0.1, 1.0, -0.47], [s * 0.38, 1.0, -0.41], 0.014, alu), rod([s * 0.26, 1.0, -0.435], [s * 0.39, 1.0, -0.405], 0.02, blk), rod([s * 0.12, 0.4, 0.12], [s * 0.24, 0.4, 0.12], 0.014, alu), rod([s * 0.3, 1.01, -0.42], [s * 0.4, 1.16, -0.44], 0.007, blk, 6), rbox(0.12, 0.07, 0.02, 0.01, { ...blk, pos: [s * 0.42, 1.18, -0.44] })]),
        rbox(0.2, 0.17, 0.11, 0.05, { ...blk, pos: [0, 0.94, -0.56] }), part(new THREE.CylinderGeometry(0.066, 0.066, 0.02, 24).rotateX(Math.PI / 2), { color: 0xfff2da, glow: 14, pos: [0, 0.94, -0.62] }), rbox(0.14, 0.02, 0.32, 0.01, { ...blk, pos: [0, 0.665, -0.76], rot: [0.1, 0, 0] }), rbox(0.14, 0.02, 0.3, 0.01, { ...blk, pos: [0, 0.68, 0.72], rot: [-0.15, 0, 0] }), rbox(0.2, 0.05, 0.02, 0.01, { ...blk, pos: [0, 0.68, 0.86] })]) };
  }
  if (kind === 'bmx') { // bicicleta eléctrica de reparto
    const w = merge([part(new THREE.TorusGeometry(0.265, 0.026, 10, 36).rotateY(Math.PI / 2), RUBBER), part(new THREE.TorusGeometry(0.235, 0.012, 8, 36).rotateY(Math.PI / 2), alu), ...Array.from({ length: 9 }, (_, i) => cyl(0.0022, 0.0022, 0.47, 5, { ...CHROMED, rot: [i * 0.349, 0, 0] })), cyl(0.045, 0.045, 0.09, 14, { ...blk, rot: [0, 0, 1.571] })]);
    return { hands: [[-0.31, 1.02, -0.4], [0.31, 1.02, -0.4]], wheels: [{ geo: w, pos: [0, 0.291, -0.58] }, { geo: w, pos: [0, 0.291, 0.46] }], r: 0.291,
      geo: merge([rod([0, 0.75, -0.42], [0, 0.32, 0.02], 0.026, col, 12), rod([0, 0.8, -0.4], [0, 0.72, 0.18], 0.022, col, 12), rod([0, 0.32, 0.02], [0, 0.86, 0.22], 0.02, col, 12), ...[-1, 1].flatMap((s) => [rod([s * 0.05, 0.32, 0.02], [s * 0.05, 0.291, 0.46], 0.012, col), rod([s * 0.03, 0.72, 0.18], [s * 0.05, 0.291, 0.46], 0.01, col), rod([s * 0.045, 0.7, -0.44], [s * 0.045, 0.291, -0.58], 0.014, alu), rod([s * 0.05, 0.98, -0.44], [s * 0.36, 1.02, -0.4], 0.012, alu), rod([s * 0.24, 1.02, -0.415], [s * 0.36, 1.02, -0.4], 0.018, blk)]), rod([0, 0.7, -0.44], [0, 0.98, -0.42], 0.018, alu), rbox(0.15, 0.05, 0.26, 0.022, { ...blk, pos: [0, 0.9, 0.24] }), cyl(0.09, 0.09, 0.012, 26, { ...alu, rot: [0, 0, 1.571], pos: [0.06, 0.32, 0.02] }), rbox(0.09, 0.1, 0.34, 0.03, { ...blk, pos: [0, 0.58, -0.18], rot: [0.78, 0, 0] }), rbox(0.42, 0.4, 0.4, 0.04, { ...col, rough: 0.5, metal: 0, pos: [0, 1.0, 0.62] }), box(0.36, 0.05, 0.01, { color: 0xffffff, glow: 1.4, pos: [0, 1.03, 0.825] }), lamp([0, 0.86, -0.5], [0.06, 0.06, 0.03]), stop([0, 0.76, 0.8])]) };
  }
  return null; // 'inline': los patines ya son parte del personaje
}
