import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SURF } from '../world/shaders/surface.glsl.js';

/*
 * Funde un .glb de muchos materiales en una única geometría: color, rugosidad, metal, emisión y barniz pasan a
 * atributos por vértice (aMat, aSurf) y todo el modelo se dibuja con una llamada. El archivo no se modifica.
 */

const KIND = [
  [/^bldg_lit/, SURF.lit], [/glass|visor|screen/, SURF.glass], [/^bldg_awning/, SURF.awning], [/^bldg_(wall|trim)/, SURF.concrete],
  [/^(jacket|pants|pack|strap|seat)$/, SURF.cloth], [/^skin$/, SURF.skin], [/^hair$/, SURF.hair],
  [/^(paint|bus_body|truck_box|accent$|helmet|boat_hull|carbon|caliper|brake_caliper|rail_gold|ramp_deck|med_green|wood_bat)/, SURF.paint],
  [/chrome|^rim|^alu|disc$|metal|gold|frame_dark|steel|lamp_pole/, SURF.metal],
];
export const surfaceOf = (name) => KIND.find(([re]) => re.test(name))?.[1] ?? SURF.matte;

export const BEAM = { head: 91, tail: 92 }; // ranuras de emisión regulable: faros y luces de freno

/**
 * slots: { nombre de material -> nº de ranura (1…) }: su color sale del uniform uSlot y se ajusta por instancia.
 * beams: { nombre de material -> BEAM.* }. panes: agrega aPane (u, v, ancho, alto de cada vidrio) para los edificios.
 * Devuelve { geometry, colors } con el color original de cada ranura.
 */
export function bakeModel(root, { slots = {}, beams = {}, spin = false, panes = false } = {}) {
  root.updateMatrixWorld(true);
  const parts = [], colors = {}, v = new THREE.Vector3(), nm = new THREE.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material, name = (m.name || '').toLowerCase(), src = o.geometry, P = src.attributes.position, N = src.attributes.normal, C = src.attributes.color, n = P.count;
    const slot = slots[name] ?? 0, base = m.color, em = m.emissive, maxB = Math.max(base.r, base.g, base.b, 1e-3), beam = beams[name];
    if (slot && !colors[slot]) colors[slot] = base.clone();
    const glow = em ? (Math.max(em.r, em.g, em.b) / maxB) * (beam ? 1 : m.emissiveIntensity ?? 1) : 0, lit = glow > 0 && slot ? m.emissiveIntensity : glow, surf = spin && (beam ? SURF.lamp : name === 'led_sign' && SURF.led) || surfaceOf(name);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), mat = new Float32Array(n * 3), sf = new Float32Array(n * 3);
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray(pos, i * 3); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nor, i * 3);
      const ar = C ? C.getX(i) : 1, ag = C ? C.getY(i) : 1, ab = C ? C.getZ(i) : 1, k = i * 3;
      col[k] = ar * (slot ? 1 : base.r); col[k + 1] = ag * (slot ? 1 : base.g); col[k + 2] = ab * (slot ? 1 : base.b);
      mat[k] = m.roughness ?? 0.5; mat[k + 1] = m.metalness ?? 0; mat[k + 2] = lit; sf[k] = surf; sf[k + 1] = beam ?? slot; sf[k + 2] = m.clearcoat ?? 0;
    }
    const g = new THREE.BufferGeometry(), set = (key, a, s = 3) => g.setAttribute(key, new THREE.BufferAttribute(a, s));
    set('position', pos); set('normal', nor); set('color', col); set('aMat', mat); set('aSurf', sf);
    g.setIndex(src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, i) => i));
    if (spin) { // centro y sentido de la rueda a la que pertenece la pieza
      let w = o; while (w && w !== root && !/^Wheel/i.test(w.name)) w = w.parent;
      const a = new Float32Array(n * 3); if (w && w !== root) { v.setFromMatrixPosition(w.matrixWorld); for (let i = 0; i < n; i++) { a[i * 3] = v.y; a[i * 3 + 1] = v.z; a[i * 3 + 2] = 1; } }
      if (surf === SURF.lamp || surf === SURF.led) lensUV(pos, sf, g.index.array, a); // las ópticas no giran: guarda ahí su cuadrícula
      set('aSpin', a);
    }
    if (panes) set('aPane', surf === SURF.awning ? new Float32Array(n * 4) : paneUV(pos, nor, sf, g.index.array, surf), 4);
    parts.push(g);
  });
  if (panes) { // altura de la primera fila de ventanas: debajo de ella, si el edificio la deja alta, van las vidrieras
    let first = 1; for (const g of parts) { const s = g.attributes.aSurf, p = g.attributes.position; for (let i = 0; i < s.count; i++) if (s.getX(i) === SURF.glass || s.getX(i) === SURF.lit) first = Math.min(first, p.getY(i)); }
    for (const g of parts) { const s = g.attributes.aSurf; for (let i = 0; i < s.count; i++) if (s.getX(i) === SURF.concrete) s.setZ(i, first); }
  }
  const geometry = mergeGeometries(parts, false); geometry.computeBoundingSphere();
  return { geometry, colors };
}

/** Cada óptica suelta (izquierda, derecha…): posición 0…1 dentro de ella y proporción ancho/alto. */
function lensUV(pos, sf, idx, out) {
  for (const { of, b } of islands(pos, idx)) { const dx = b[3] - b[0], dz = b[5] - b[2], a = dx > dz ? 0 : 2, w = Math.max(dx, dz, 1e-4), h = Math.max(b[4] - b[1], 1e-4); for (const i of of) { out[i * 3] = (pos[i * 3 + a] - b[a]) / w; out[i * 3 + 1] = (pos[i * 3 + 1] - b[1]) / h; sf[i * 3 + 2] = w / h; } }
}
/** Piezas sueltas de una malla (vértices soldados por posición): sus índices y su caja. */
function islands(pos, idx) {
  const n = pos.length / 3, id = new Map(), up = Array.from({ length: n }, (_, i) => i), find = (x) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; }, out = new Map();
  for (let i = 0; i < n; i++) { const k = `${Math.round(pos[i * 3] * 2e3)},${Math.round(pos[i * 3 + 1] * 2e3)},${Math.round(pos[i * 3 + 2] * 2e3)}`; if (id.has(k)) up[find(i)] = find(id.get(k)); else id.set(k, i); }
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]); up[find(idx[t + 1])] = a; up[find(idx[t + 2])] = find(a); }
  for (let i = 0; i < n; i++) { const r = find(i); let o = out.get(r); if (!o) out.set(r, (o = { of: [], b: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] })); o.of.push(i); for (let k = 0; k < 3; k++) { o.b[k] = Math.min(o.b[k], pos[i * 3 + k]); o.b[k + 3] = Math.max(o.b[k + 3], pos[i * 3 + k]); } }
  return out.values();
}

/**
 * Coordenadas 0…1 dentro de cada vidrio (pieza suelta) y su tamaño. En molduras sólo reconoce los balcones (losa y baranda de
 * 0,056 de vuelo) y guarda sus medidas en metros: ancho, altura sobre el piso, cota del piso y vuelo.
 * La semilla sale de su posición: es la misma en todos los LOD.
 */
function paneUV(pos, nor, sf, idx, surf) {
  const n = pos.length / 3, id = new Map(), up = Array.from({ length: n }, (_, i) => i), find = (x) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
  for (let i = 0; i < n; i++) { const k = `${Math.round(pos[i * 3] * 2e3)},${Math.round(pos[i * 3 + 1] * 2e3)},${Math.round(pos[i * 3 + 2] * 2e3)}`; if (id.has(k)) up[find(i)] = find(id.get(k)); else id.set(k, i); }
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]); up[find(idx[t + 1])] = a; up[find(idx[t + 2])] = find(a); }
  const box = new Map(), out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const r = find(i); let b = box.get(r); if (!b) box.set(r, b = [9, 9, 9, -9, -9, -9]); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], pos[i * 3 + k]); b[k + 3] = Math.max(b[k + 3], pos[i * 3 + k]); } }
  for (let i = 0; i < n; i++) {
    const b = box.get(find(i));
    if (surf !== SURF.glass && surf !== SURF.lit) {
      const dx = b[3] - b[0], dz = b[5] - b[2], dy = b[4] - b[1], ax = Math.max(Math.abs(b[0]), Math.abs(b[3])) > 0.5 ? 0 : 2, out4 = Math.max(Math.abs(b[ax]), Math.abs(b[ax + 3])), wide = ax ? dx : dz;
      if (surf !== SURF.concrete || dy > 0.034 || wide < 0.1 || wide > 0.2 || out4 < 0.512 || Math.min(dx, dz) > 0.058) continue;
      const yb = dy > 0.018 && dy < 0.026 ? b[1] - 0.008 : b[1], rel = pos[i * 3 + 1] - yb; // la baranda suelta nace 8 mm sobre la base de la losa
      out[i * 4] = pos[i * 3 + (ax ? 0 : 2)]; out[i * 4 + 1] = rel < 0.0105 && Math.min(dx, dz) > 0.02 ? (rel / 0.01 - 1) * 0.18 : Math.max(0, (rel - 0.008) / 0.022) * 0.95; out[i * 4 + 2] = yb + 0.01; out[i * 4 + 3] = Math.max(0, 1 - (out4 - Math.abs(pos[i * 3 + ax])) / 0.056) * 1.05;
      sf[i * 3] = SURF.balcony; continue;
    }
    const a = Math.abs(nor[i * 3]) > Math.abs(nor[i * 3 + 2]) ? 2 : 0, w = Math.max(b[a + 3] - b[a], 1e-4), h = Math.max(b[4] - b[1], 1e-4);
    out[i * 4] = (pos[i * 3 + a] - b[a]) / w; out[i * 4 + 1] = (pos[i * 3 + 1] - b[1]) / h; out[i * 4 + 2] = w; out[i * 4 + 3] = h;
    const s = Math.sin(Math.round((b[0] + b[3]) * 50) * 12.99 + Math.round((b[1] + b[4]) * 50) * 78.23 + Math.round((b[2] + b[5]) * 50) * 37.72) * 43758.5; sf[i * 3 + 2] = s - Math.floor(s);
  }
  return out;
}
