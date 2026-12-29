import * as THREE from 'three';
import { BEAM } from '../assets/bakeModel.js';
import { box, cyl, merge, part, rbox, rod, tube, vertexPBR } from '../utils/geometry.js';
import { damp } from '../utils/math.js';
import { BODY, casting, PERSONAS } from '../world/Crossings.js';
import { SURF } from '../world/shaders/surface.glsl.js';
import { CharacterRig, cone, ell, polygonize, pose, smin } from './CharacterRig.js';
import { Popular } from './Populares.js';
import { Rider } from './Rider.js';
import { cabinOf, Vehicle } from './VehicleFactory.js';

/*
 * Tránsito uruguayo: caminera, patrullero, ambulancia y recolector (modelos del juego con otra pintura y equipo), y los que no
 * existen en otro lado: cachila, carro con caballo y motito de reparto. Todos responden a la misma interfaz que Vehicle.
 */
const NEGRO = { color: 0x0c0d0f, rough: 0.55 }, GOMA = { color: 0x0d0e10, rough: 0.78 }, CROMO = { color: 0xc3cbd0, rough: 0.16, metal: 1 }, FIERRO = { color: 0x2a2d30, rough: 0.5, metal: 0.7 };
/** Marca una pieza ya armada: superficie, ranura de color, barniz y, si es rueda, el centro sobre el que gira (y, z). */
function pieza(g, { surf, slot = 0, coat = 0, gira } = {}) {
  const n = g.attributes.position.count, f = g.attributes.aSurf, sp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { if (surf !== undefined) f.setX(i, surf); f.setY(i, slot); f.setZ(i, coat); if (gira) { sp[i * 3] = gira[0]; sp[i * 3 + 1] = gira[1]; sp[i * 3 + 2] = 1; } }
  if (slot > 0 && slot < 90) g.attributes.color.array.fill(1); // el color lo pone la ranura
  g.setAttribute('aSpin', new THREE.BufferAttribute(sp, 3)); return g;
}
const pintura = (g, slot = 1) => pieza(g, { surf: SURF.paint, slot, coat: 0.9 }), vidrio = (g) => pieza(g, { surf: SURF.glass, coat: 1 }), VIDRIO = { color: 0x07090c, rough: 0.05 };

// ------------------------------------------------------------------ balizas
const LUZ = {}; for (const [k, c] of Object.entries({ roja: 0xff1408, azul: 0x1440ff, ambar: 0xff8a00 })) LUZ[k] = [new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.45), roughness: 0.15 }), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(9) })];
let equipo; const material = () => (equipo ??= vertexPBR());
/** Barra de luces: dos lentes que titilan alternadas. */
class Baliza {
  constructor(y, z, a = 'roja', b = a, ancho = 1.15) {
    this.g = new THREE.Group(); this.g.position.set(0, y, z); this.luz = [a, b].map((k) => LUZ[k]); this.t = 0;
    const base = new THREE.Mesh(merge([rbox(ancho * 0.4, 0.1, 0.24, 0.03, { color: 0xd9dde0, rough: 0.3, pos: [0, 0.05, 0] }), rbox(ancho, 0.035, 0.2, 0.012, { ...NEGRO, pos: [0, 0.015, 0] }), ...[-1, 1].map((s) => box(0.05, 0.08, 0.1, { ...NEGRO, pos: [s * ancho * 0.36, -0.03, 0] }))]), material());
    this.lentes = [-1, 1].map((s) => { const m = new THREE.Mesh(rbox(ancho * 0.3, 0.13, 0.25, 0.05, { pos: [s * ancho * 0.35, 0.085, 0] }), this.luz[s < 0 ? 0 : 1][0]); return m; });
    this.g.add(base, ...this.lentes);
  }
  titila(dt, on) { this.t += dt; const f = this.t * 2.6 % 1; this.lentes.forEach((m, i) => { const u = (f + i * 0.5) % 1; m.material = this.luz[i][+(on && u < 0.46 && (u * 16 | 0) % 3 !== 2)]; }); }
}

/** Modelo del juego con pintura de servicio y equipo encima. */
class Servicio extends Vehicle {
  constructor(tipo) { const e = SERVICIO[tipo]; super(e.base, { ...e, tipo }); this.tipo = tipo; this.baliza = e.baliza(); this.chassis.add(this.baliza.g); if (e.caja) { const m = new THREE.Mesh(e.caja(), material()); m.castShadow = m.receiveShadow = true; this.chassis.add(m); } }
  tick(dt, c) { this.baliza.titila(dt, c.sirena); }
}
function cajaRecolector() { // tolva compactadora: perfil lateral extruido
  const s = new THREE.Shape([[-1.62, 0.98], [2.35, 0.98], [3.35, 0.72], [3.62, 0.86], [3.68, 1.5], [3.45, 2.98], [2.6, 3.08], [-1.5, 3.02], [-1.62, 2.9]].map((p) => new THREE.Vector2(...p)));
  const g = new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -1.1).rotateY(-Math.PI / 2), V = { color: 0x1f7a3c, rough: 0.42 };
  return merge([part(g, V), ...[-1.1, -0.2, 0.7, 1.6].flatMap((z) => [-1, 1].map((k) => box(0.05, 1.7, 0.09, { ...V, color: 0x196532, pos: [k * 1.17, 2.0, z] }))), ...[-1, 1].map((k) => box(0.012, 0.16, 3.6, { color: 0xf1f3f2, rough: 0.4, pos: [k * 1.16, 1.22, 0.3] })),
    box(1.9, 0.95, 0.5, { color: 0x060708, rough: 0.95, pos: [0, 1.55, 3.36], rot: [-0.32, 0, 0] }), box(1.7, 0.5, 0.35, { color: 0x3b3f36, rough: 1, pos: [0.1, 1.15, 3.42] }), ...[-0.5, 0.1, 0.55].map((x, i) => part(new THREE.IcosahedronGeometry(0.24, 1), { color: [0x111214, 0x2b2f33, 0xd8d8d2][i], rough: 0.6, pos: [x, 1.45 + i * 0.05, 3.5] })),
    rbox(2.1, 0.09, 0.42, 0.02, { ...FIERRO, pos: [0, 0.55, 3.62] }), ...[-1, 1].flatMap((k) => [rod([k * 1.12, 1.0, 3.7], [k * 1.12, 2.1, 3.5], 0.022, { color: 0xf3c41c, rough: 0.4 }), ...[0, 1, 2, 3].map((i) => box(0.14, 0.1, 0.012, { color: i % 2 ? 0xf1f1f1 : 0xc21a16, rough: 0.4, pos: [k * (0.2 + i * 0.25), 0.79, 3.76] }))])]);
}
const SERVICIO = {
  caminera: { base: 'pickup', paint: 0xf2f3f2, livery: { uy: 'caminera', intl: 'caminera' }, gente: 1, baliza: () => new Baliza(1.86, -0.22, 'roja', 'roja', 1.2) },
  patrulla: { base: 'sedan', paint: 0xf2f3f4, livery: { uy: 'patrulla', intl: 'police' }, gente: 1, baliza: () => new Baliza(1.47, 0.32, 'roja', 'azul') },
  ambulancia: { base: 'van', paint: 0xf4f4f2, livery: { uy: 'ambulancia', intl: 'ambulance' }, gente: 1, baliza: () => new Baliza(2.19, -0.75, 'roja', 'roja', 1.3) },
  basura: { base: 'truck', paint: 0xeceeea, livery: { uy: 'basura', intl: 'basura' }, gente: 1, quita: /truck_box|amber/, caja: cajaRecolector, techo: 3.06, baliza: () => new Baliza(2.52, -2.75, 'ambar', 'ambar', 0.9) },
};

// ------------------------------------------------------------------ base de los que tienen malla propia
class Propio {
  constructor(tipo, spec) { this.kind = this.tipo = tipo; this.spec = spec; this.length = spec.L; this.width = spec.W; this.height = spec.alto; this.lod = 0; this.group = new THREE.Group(); this.chassis = new THREE.Group(); this.group.add(this.chassis); this.deck = () => spec.alto; }
  setRegion() {} setLod(l) { this.lod = l; } repaint() {} roll() {} set tail(x) {} set head(x) {}
  malla(geo, mat, padre = this.chassis) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; padre.add(m); return m; }
}

// ------------------------------------------------------------------ cachila
const CHAPA = [0x1f5a43, 0x7c1f1f, 0x24406e, 0x9a7f49, 0x5a3423, 0x15171a]; let geoCachila;
function cachila() {
  const p = [], R = 0.365, X = 0.67, arco = (z, a0, a1) => new THREE.TorusGeometry(R + 0.09, 0.075, 8, 22, a1 - a0).rotateZ(a0).rotateY(Math.PI / 2).scale(1.9, 1, 1).translate(0, R + 0.01, z);
  p.push(pintura(rbox(0.74, 0.5, 1.12, 0.12, { pos: [0, 0.93, -1.06] })), pintura(rbox(1.34, 0.62, 1.86, 0.1, { pos: [0, 0.97, 0.42] })), pintura(rbox(1.3, 0.62, 1.8, 0.09, { pos: [0, 1.46, 0.44] })), pieza(rbox(1.38, 0.12, 1.98, 0.055, { color: 0x15140f, rough: 0.85, pos: [0, 1.79, 0.42] }))); // capó, cuerpo, cabina y techo de lona
  p.push(pieza(rbox(0.66, 0.62, 0.09, 0.05, { ...CROMO, pos: [0, 0.94, -1.64] })), pieza(box(0.52, 0.48, 0.03, { color: 0x0a0b0c, rough: 0.8, pos: [0, 0.93, -1.69] })), pieza(cyl(0.045, 0.045, 0.07, 14, { ...CROMO, pos: [0, 1.29, -1.64] })));
  for (let i = -3; i <= 3; i++) p.push(pieza(box(0.012, 0.46, 0.012, { ...CROMO, pos: [i * 0.07, 0.93, -1.71] })));
  p.push(vidrio(box(1.12, 0.4, 0.02, { ...VIDRIO, pos: [0, 1.5, -0.465] })), vidrio(box(0.72, 0.28, 0.02, { ...VIDRIO, pos: [0, 1.53, 1.345] })), pintura(box(0.035, 0.4, 0.03, { pos: [0, 1.5, -0.475] })));
  for (const s of [-1, 1]) {
    for (const z of [-0.06, 0.82]) p.push(vidrio(box(0.02, 0.38, 0.68, { ...VIDRIO, pos: [s * 0.652, 1.5, z] })), pieza(rbox(0.03, 0.025, 0.12, 0.01, { ...CROMO, pos: [s * 0.69, 1.12, z + 0.26] })), pieza(box(0.006, 0.86, 0.008, { ...NEGRO, pos: [s * 0.672, 0.92, z + 0.4] })));
    p.push(pieza(box(0.02, 0.03, 1.86, { ...NEGRO, pos: [s * 0.665, 1.265, 0.42] })), pintura(part(arco(-1.13, 0.15, 3.3), { pos: [s * X, 0, 0] }), 2), pintura(part(arco(1.12, -0.15, 3.0), { pos: [s * X, 0, 0] }), 2), pintura(rbox(0.27, 0.05, 1.45, 0.02, { pos: [s * X, 0.36, 0] }), 2));
    p.push(pieza(part(new THREE.SphereGeometry(0.125, 18, 12), { ...CROMO, pos: [s * 0.45, 0.98, -1.62] })), pieza(cyl(0.108, 0.108, 0.03, 20, { color: 0xfff0cf, rough: 0.1, glow: 1, rot: [Math.PI / 2, 0, 0], pos: [s * 0.45, 0.98, -1.735] }), { slot: BEAM.head }));
    p.push(pieza(cyl(0.05, 0.05, 0.05, 14, { color: 0xff1206, rough: 0.2, glow: 1, rot: [Math.PI / 2, 0, 0], pos: [s * 0.62, 0.78, 1.43] }), { slot: BEAM.tail }), pieza(rbox(0.08, 0.09, 0.08, 0.02, { ...NEGRO, pos: [s * 0.62, 0.78, 1.38] })), pieza(rod([s * 0.34, 0.5, 1.2], [s * 0.34, 0.56, 1.72], 0.022, FIERRO)));
    for (const z of [-1.13, 1.12]) { const y = R, w = [part(new THREE.TorusGeometry(R - 0.055, 0.055, 12, 30).rotateY(Math.PI / 2).scale(1.05, 1, 1), GOMA), part(new THREE.TorusGeometry(R - 0.115, 0.022, 8, 28).rotateY(Math.PI / 2), { color: 0xd9c89a, rough: 0.4 }), cyl(0.07, 0.07, 0.1, 14, { ...CROMO, rot: [0, 0, Math.PI / 2] }), ...Array.from({ length: 12 }, (_, i) => cyl(0.011, 0.011, (R - 0.11) * 2, 6, { color: 0xd9c89a, rough: 0.4, rot: [i * Math.PI / 12, 0, 0] }))]; for (const g of w) { g.translate(s * 0.66, y, z); p.push(pieza(g, { gira: [y, z] })); } }
  }
  p.push(pieza(tube([[-0.66, 0.6, 1.66], [-0.4, 0.6, 1.74], [0.4, 0.6, 1.74], [0.66, 0.6, 1.66]], 0.032, CROMO)), pieza(tube([[-0.66, 0.56, -1.76], [-0.4, 0.56, -1.84], [0.4, 0.56, -1.84], [0.66, 0.56, -1.76]], 0.032, CROMO)), pieza(rod([-0.42, 0.9, -1.62], [0.42, 0.9, -1.62], 0.018, CROMO)));
  p.push(pieza(part(new THREE.TorusGeometry(R - 0.06, 0.06, 12, 28), { ...GOMA, pos: [0, 0.98, 1.43] })), pintura(cyl(0.26, 0.26, 0.04, 24, { rot: [Math.PI / 2, 0, 0], pos: [0, 0.98, 1.42] })), pieza(cyl(0.07, 0.07, 0.05, 16, { ...CROMO, rot: [Math.PI / 2, 0, 0], pos: [0, 0.98, 1.45] })));
  p.push(pieza(box(0.8, 0.22, 2.9, { ...NEGRO, rough: 0.95, pos: [0, 0.5, 0] })), pieza(box(1.36, 0.05, 0.1, { ...FIERRO, pos: [0, R, -1.13] })), pieza(box(1.36, 0.05, 0.1, { ...FIERRO, pos: [0, R, 1.12] })), pieza(box(0.44, 0.14, 0.012, { color: 0xf4f6f8, rough: 0.4, pos: [-0.05, 0.7, 1.72] })), pieza(box(0.44, 0.03, 0.014, { color: 0x0a3a94, rough: 0.4, pos: [-0.05, 0.756, 1.722] })));
  for (const [x, y, z, a, h, c] of [[-0.3, 1.94, 0.1, 0.55, 0.2, 0x6e4a26], [0.3, 1.92, 0.55, 0.5, 0.16, 0x7a2f22]]) p.push(pieza(rbox(a, h, 0.62, 0.03, { color: c, rough: 0.75, pos: [x, y, z] })), pieza(box(a + 0.01, h + 0.01, 0.04, { color: 0x2a1c10, rough: 0.7, pos: [x, y, z - 0.15] }))); // valijas atadas al techo
  return merge(p);
}
class Cachila extends Propio {
  constructor() {
    super('cachila', { L: 3.75, W: 1.66, belt: 1.0, yb: 0.28, r: 0.365, axle: [0.74, 2.99], alto: 1.86, H: 0 });
    this.mat = vertexPBR({ coat: true, rim: true, spin: true, slots: 4, cabin: cabinOf('cachila', 0.6), side: THREE.DoubleSide }); this.malla((geoCachila ??= cachila()), this.mat); this.repaint(Math.random);
  }
  repaint(rng) { const c = this.mat.userData.u.uSlot.value; c[0].set(CHAPA[Math.floor(rng() * CHAPA.length)]); c[1].set(0x0f1012); }
  roll(d) { const r = this.mat.userData.u.uRoll; r.value = (r.value - d / 0.365) % (Math.PI * 2); }
  tick(dt, c) { this.chassis.position.y += Math.sin(performance.now() * 0.045) * 0.004; this.chassis.rotation.z += Math.sin(c.s * 1.7) * 0.008; }
  set tail(x) { this.mat.userData.u.uBeam.value.y = x * 5; } set head(x) { this.mat.userData.u.uBeam.value.x = x * 7; }
}

// ------------------------------------------------------------------ carro con caballo
const PELO = { color: 0x5a3118, rough: 0.72 }, CRIN = { color: 0x140d08, rough: 0.9 }, CUERO = { color: 0x24150c, rough: 0.55 }; let geoCarro;
const deSDF = (f, a, b, k, o) => { const m = polygonize(f, a, b, k), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3)); g.setIndex(m.idx); return part(g, o); };
function caballo() {
  const cuerpo = (p) => { let d = smin(ell(p, [0, 1.16, -0.42], [0.25, 0.32, 0.34]), ell(p, [0, 1.15, 0.05], [0.275, 0.3, 0.5]), 0.2); d = smin(d, ell(p, [0, 1.2, 0.5], [0.27, 0.32, 0.34]), 0.18);
    d = smin(d, cone(p, [0, 1.24, -0.6], [0, 1.72, -0.98], 0.19, 0.105), 0.14); d = smin(d, cone(p, [0, 1.76, -1.0], [0, 1.5, -1.36], 0.112, 0.062), 0.05); d = smin(d, ell(p, [0, 1.68, -1.06], [0.085, 0.13, 0.12]), 0.05); for (const s of [-1, 1]) { d = smin(d, cone(p, [s * 0.055, 1.84, -0.97], [s * 0.075, 1.97, -0.99], 0.032, 0.01), 0.02); d = smin(d, ell(p, [s * 0.14, 1.05, 0.56], [0.13, 0.28, 0.2]), 0.12); d = smin(d, ell(p, [s * 0.13, 1.0, -0.48], [0.105, 0.24, 0.15]), 0.12); } return d; };
  const g = [deSDF(cuerpo, [-0.36, 0.7, -1.5], [0.36, 2.02, 0.92], 0.036, PELO)];
  for (let i = 0; i < 9; i++) { const u = i / 8; g.push(rbox(0.045, 0.2, 0.11, 0.02, { ...CRIN, pos: [0.012 * (i % 2 ? 1 : -1), 1.45 + u * 0.44, -0.6 - u * 0.33], rot: [0.75, 0, 0] })); }
  g.push(rbox(0.07, 0.05, 0.2, 0.02, { ...CRIN, pos: [0, 1.85, -1.06], rot: [0.9, 0, 0] }), tube([[0, 1.32, 0.8], [0, 1.22, 0.95], [0.02, 0.85, 1.0], [0, 0.55, 0.97]], 0.055, CRIN, 14, 7));
  for (const s of [-1, 1]) g.push(part(new THREE.SphereGeometry(0.019, 8, 6), { color: 0x050403, rough: 0.05, pos: [s * 0.085, 1.72, -1.1] }), rod([s * 0.09, 1.62, -1.2], [s * 0.16, 1.5, 0.4], 0.009, CUERO), rod([s * 0.33, 0.98, 1.9], [s * 0.33, 1.04, -0.62], 0.028, { color: 0x6d5334, rough: 0.75 }), rbox(0.05, 0.09, 0.09, 0.02, { ...CUERO, pos: [s * 0.075, 1.72, -1.08] }));
  g.push(part(new THREE.TorusGeometry(0.29, 0.05, 8, 20).scale(0.95, 1.18, 1), { ...CUERO, pos: [0, 1.2, -0.56], rot: [-0.35, 0, 0] }), part(new THREE.TorusGeometry(0.295, 0.018, 6, 22).scale(0.98, 1.05, 1.6), { ...CUERO, pos: [0, 1.15, 0.05] }), part(new THREE.TorusGeometry(0.083, 0.01, 6, 16), { ...CUERO, pos: [0, 1.57, -1.26], rot: [-0.95, 0, 0] }));
  return merge(g);
}
const pata = (f) => merge(f ? [cone2([0, 0, 0], [0, -0.5, 0.0], 0.078, 0.047, PELO)] : [cone2([0, 0, 0], [0, -0.44, 0], 0.045, 0.034, CRIN), cyl(0.045, 0.062, 0.09, 12, { color: 0x0d0a08, rough: 0.5, pos: [0, -0.475, -0.012] })]);
const cone2 = (a, b, ra, rb, o) => deSDF((p) => cone(p, a, b, ra, rb), [-0.12, Math.min(a[1], b[1]) - 0.12, -0.12], [0.12, Math.max(a[1], b[1]) + 0.12, 0.12], 0.026, o);
function carro() {
  const M = { color: 0x7a5c38, rough: 0.85 }, p = [box(1.3, 0.05, 1.95, { ...M, pos: [0, 0.74, 1.75] }), rod([-0.68, 0.36, 1.9], [0.68, 0.36, 1.9], 0.035, FIERRO)];
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) p.push(box(0.03, 0.12, 1.95, { ...M, color: [0x7a5c38, 0x2f6a8c, 0x7a5c38][k], pos: [s * 0.65, 0.84 + k * 0.15, 1.75] })); for (const z of [0.8, 1.75, 2.7]) for (const s of [-1, 1]) p.push(box(0.05, 0.5, 0.05, { ...M, pos: [s * 0.625, 0.97, z] }));
  for (let k = 0; k < 3; k++) p.push(box(1.3, 0.12, 0.03, { ...M, pos: [0, 0.84 + k * 0.15, 0.78] })); p.push(box(1.3, 0.12, 0.03, { ...M, pos: [0, 0.84, 2.72] }), box(1.2, 0.05, 0.32, { ...M, pos: [0, 1.24, 0.98] }), box(0.4, 0.14, 0.01, { color: 0xc21a16, rough: 0.3, pos: [0.35, 0.68, 2.74] }), box(0.2, 0.14, 0.012, { color: 0xf1f1f1, rough: 0.3, pos: [0.35, 0.68, 2.74] }));
  const H = (i, k) => { const v = Math.sin(i * 91.7 + k * 37.3) * 4375.5; return v - Math.floor(v); }; // carga: cartón, bolsas y algún fierro
  for (let i = 0; i < 11; i++) p.push(rbox(0.34 + H(i, 1) * 0.3, 0.07 + H(i, 2) * 0.24, 0.36 + H(i, 3) * 0.3, 0.015, { color: [0xa98050, 0x94683c, 0xb99263, 0x8a6238][i % 4], rough: 0.95, pos: [(H(i, 4) - 0.5) * 0.75, 0.92 + (i / 11) * 0.42, 1.45 + H(i, 5) * 1.0], rot: [(H(i, 6) - 0.5) * 0.4, H(i, 7) * 3, (H(i, 8) - 0.5) * 0.3] }));
  for (let i = 0; i < 5; i++) p.push(part(new THREE.IcosahedronGeometry(0.27, 2).scale(1, 0.85, 1.1), { color: [0x101113, 0x24282c, 0xd9d7cf, 0x101113, 0x2a4f8a][i], rough: 0.5, pos: [(H(i, 9) - 0.5) * 0.7, 1.16 + H(i, 10) * 0.3, 1.5 + H(i, 11) * 0.95] })); p.push(rod([0.45, 1.0, 1.2], [0.35, 1.55, 2.95], 0.02, FIERRO));
  return merge(p);
}
const SENTADO = pose({ hipY: 0.86, hipP: 0.05, chP: 0.18, hdP: 0.05, lfX: -0.16, lfY: 0.36, lfZ: -0.42, rfX: 0.16, rfY: 0.36, rfZ: -0.42, lhX: -0.12, lhY: 1.05, lhZ: -0.42, rhX: 0.12, rhY: 1.05, rhZ: -0.42, elbow: 0.2 }), _t = pose({});
class Carro extends Propio {
  constructor() {
    super('carro', { L: 4.3, W: 1.5, belt: 0.9, yb: 0.5, r: 0.33, axle: [3.5, 3.5], alto: 1.5, H: 0 }); this.ph = 0; this.ag = 0;
    const q = this.todo = new THREE.Group(); q.position.z = -0.62; this.chassis.add(q); geoCarro ??= [caballo(), carro(), pata(1), pata(0), merge([-1, 1].flatMap((s) => [part(new THREE.TorusGeometry(0.265, 0.075, 10, 26).rotateY(Math.PI / 2), { ...GOMA, pos: [s * 0.73, 0, 0] }), cyl(0.2, 0.2, 0.06, 18, { color: 0x8c9196, rough: 0.5, metal: 0.8, rot: [0, 0, Math.PI / 2], pos: [s * 0.73, 0, 0] }), ...[0, 1, 2].map((i) => box(0.075, 0.38, 0.05, { ...FIERRO, pos: [s * 0.735, 0, 0], rot: [i * 1.047, 0, 0] }))]))];
    const [a, b, c, d, r] = geoCarro, m = material(); this.bicho = new THREE.Group(); q.add(this.bicho); this.malla(a, m, this.bicho); this.malla(b, m, q); this.rueda = this.malla(r, m, q); this.rueda.position.set(0, 0.34, 1.9);
    this.patas = [[-0.14, -0.46], [0.14, -0.46], [-0.15, 0.55], [0.15, 0.55]].map(([x, z], i) => { const g = new THREE.Group(), f = new THREE.Group(); g.position.set(x, 1.02, z); const m1 = this.malla(c, m, g), m2 = this.malla(d, m, f); f.position.y = -0.5; m1.castShadow = m2.castShadow = i > 1; m1.receiveShadow = m2.receiveShadow = false; (this.finas ??= []).push(m1, m2); g.add(f); this.bicho.add(g); return { g, f, fase: [0, 0.5, 0.5, 0][i], atras: i > 1 }; });
  }
  /** El que lleva las riendas: usa los cuerpos de la gente de la calle. */
  sube(cruces) {
    if (!this.c) { const persona = 2, rig = new CharacterRig(cruces.bodies[persona][BODY.plain][0], casting(9, persona)); rig.root.scale.setScalar(PERSONAS[persona].k); rig.root.position.set(0, 0.4, 1.02); this.todo.add(rig.root); this.c = { rig, persona }; }
    this.cruces = cruces;
  }
  setLod(l) { this.lod = l; this.finas.forEach((m, i) => { m.castShadow = !l; }); }
  roll(d) { this.ph += d * 0.52; this.rueda.rotation.x -= d / 0.34; }
  tick(dt, c) {
    const a = (this.ag = damp(this.ag, Math.min(1, c.v / 2.4), 5, dt)); this.bicho.position.y = Math.abs(Math.sin(this.ph * Math.PI * 2)) * 0.035 * a; this.bicho.rotation.x = Math.sin(this.ph * Math.PI * 4) * 0.012 * a;
    for (const p of this.patas) { const u = (this.ph + p.fase) * Math.PI * 2, s = Math.sin(u), l = Math.max(0, Math.cos(u)); p.g.rotation.x = s * 0.46 * a; p.f.rotation.x = (p.atras ? -1 : 1) * -l * 0.95 * a * (p.atras ? 1 : 1) + (p.atras ? 0.04 : 0); }
    if (!this.c || !this.group.visible) return; this.cruces.wear(this.c, BODY.plain); this.c.rig.setLod(this.lod); Object.assign(_t, SENTADO); _t.lhY += Math.sin(this.ph * 12) * 0.02 * a; _t.rhY = _t.lhY; _t.hdYaw = Math.sin(performance.now() * 0.0006) * 0.5; this.c.rig.blend(_t, 1 - Math.exp(-10 * dt)); this.c.rig.solve();
  }
}

// ------------------------------------------------------------------ motito de reparto
const CAJA = [0xd8261c, 0xf0a412, 0x1f7a3c, 0x1c49ad]; let geoCaja;
class Motito extends Propio {
  constructor(n) {
    super('motito', { L: 2.05, W: 0.8, belt: 0.95, yb: 0.36, r: 0.317, axle: [0.3, 1.75], alto: 1.5, H: 0 }); this.chico = true; this.color = CAJA[n % 4];
    this.rider = new Rider({ ride: 'moto', tint: [0x8a1418, 0x1b1d20, 0x20407a][n % 3], palette: { jacket: this.color, pants: [0x23272e, 0x34506e][n % 2], accent: 0xf2f2f2, skin: [0xa8714f, 0x8a5a3c, 0xc08a68][n % 3], hair: 0x14100c, helmet: [0x17191c, 0xe9e9e6, 0x9c1a1c][n % 3], pack: this.color, light: 0xffffff } });
    this.chassis.add(this.rider.root);
    geoCaja ??= merge([pieza(rbox(0.5, 0.48, 0.5, 0.035, { rough: 0.5, pos: [0, 1.2, 0.92] }), { surf: SURF.paint, slot: 1, coat: 0.4 }), pieza(rbox(0.52, 0.05, 0.52, 0.02, { ...NEGRO, pos: [0, 1.45, 0.92] })), pieza(box(0.36, 0.13, 0.01, { color: 0xf4f4f0, rough: 0.5, pos: [0, 1.24, 1.175] })), pieza(box(0.44, 0.03, 0.012, { color: 0xeaf6d0, glow: 0.5, pos: [0, 1.04, 1.176] })), pieza(rbox(0.3, 0.03, 0.5, 0.01, { ...FIERRO, pos: [0, 0.945, 0.88] })), pieza(box(0.24, 0.13, 0.01, { color: 0xf4f6f8, pos: [0, 0.85, 0.99] })), pieza(box(0.04, 0.14, 0.03, { ...NEGRO, pos: [0, 0.9, 0.97] }))]);
    const m = vertexPBR({ slots: 1 }); m.userData.u.uSlot.value[0].set(this.color); this.malla(geoCaja, m);
  }
  setLod(l) { if (l !== this.lod) { this.lod = l; } this.rider.setLod(l); }
  tick(dt, c) { const s = this.rider.st; Object.assign(s, { v: c.v, mode: 'ride', lean: damp(s.lean, Math.max(-0.4, Math.min(0.4, c.yaw * 2.4 * c.dir)), 6, dt), steer: c.yaw * c.dir * 2 }); this.chassis.rotation.z = -s.lean * 0.9; this.rider.update(dt); }
}

const PROPIOS = { cachila: Cachila, carro: Carro, motito: Motito };
export const crear = (tipo, n, musica) => (SERVICIO[tipo] ? new Servicio(tipo) : PROPIOS[tipo] ? new PROPIOS[tipo](n) : new Popular(tipo, musica));
/** Los que se suman al tránsito común. Con `uy` sólo circulan en los barrios de Uruguay. v: velocidad de crucero. */
export const CRIOLLOS = [
  { tipo: 'caminera', ley: true, uy: true }, { tipo: 'patrulla', ley: true, v: [11, 14] }, { tipo: 'ambulancia', v: [23, 27], fast: true }, { tipo: 'basura', uy: true, v: [8, 9.5], para: true }, { tipo: 'cachila', uy: true, v: [8.5, 10] },
  { tipo: 'carro', uy: true, v: [3, 3.5], derecha: true }, { tipo: 'motito', uy: true, v: [20, 25], fast: true }, { tipo: 'motito', uy: true, v: [19, 23], fast: true }, { tipo: 'motito', uy: true, v: [20, 24], fast: true }, { tipo: 'cachila', uy: true, v: [8, 9.5] },
  { tipo: 'bora', uy: true, v: [15, 19], musica: 1 }, { tipo: 'gol', uy: true, v: [12, 16], musica: 2 }, { tipo: 'corsa', uy: true, v: [11, 14], musica: 3 }, { tipo: 'gol', uy: true }, { tipo: 'corsa', uy: true }, { tipo: 'bora', uy: true }, { tipo: 'gol', uy: true },
];
