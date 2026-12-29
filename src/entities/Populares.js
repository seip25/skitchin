import * as THREE from 'three';
import { SURF } from '../world/shaders/surface.glsl.js';
import { CABINAS, Vehicle } from './VehicleFactory.js';

/*
 * Los autos de todos los días en Montevideo: un tricuerpo de los 2000, un hatch de cinco puertas y uno chico de paragolpes negros.
 * Salen de la sedán y la camioneta del juego: se remodela la chapa por tramos (piso, cintura, techo) y las ruedas se achican
 * parejas sobre su eje para que sigan redondas. Sin marcas. `musica`: tema que lleva puesto, para Audio.js.
 */
const PLATA = [0xb9bec2, 0xa7adb2, 0xd5d7d6], FORMAS = {
  bora: { de: 'sedan', L: 4.38, W: 1.74, r: 0.315, y: [[0, 0], [0.19, 0.17], [0.93, 0.92], [1.46, 1.45]], cola: 0.045, color: [...PLATA, 0x15171a, 0x1d2f57, 0x7a1016, 0x2f3438] },
  gol: { de: 'suv', L: 3.9, W: 1.65, r: 0.285, y: [[0, 0], [0.27, 0.17], [1.1, 0.9], [1.73, 1.42]], barras: 1.665, trompa: 0.1, z: [[-2.4, -1.95], [-1.48, -1.19], [-0.85, -0.66], [0.9, 0.86], [1.4, 1.26], [2.4, 1.93]], porton: 0.42, parrilla: true, color: [...PLATA, 0xf0f0ec, 0xa31a1a, 0x1c3f86, 0x15171a, 0x2d5a3a] },
  corsa: { de: 'suv', L: 3.73, W: 1.61, r: 0.275, y: [[0, 0], [0.27, 0.17], [1.1, 0.89], [1.73, 1.41]], barras: 1.665, trompa: 0.12, z: [[-2.4, -1.86], [-1.48, -1.19], [-0.85, -0.64], [0.9, 0.84], [1.4, 1.24], [2.4, 1.84]], porton: 0.5, parrilla: true, negro: 0.56, color: [0xb59f78, 0xb59f78, 0xf0f0ec, 0x8d1a1c, 0xa7adb2, 0x24406e] },
};
const tramo = (T, v) => { for (let i = 1; i < T.length; i++) if (v <= T[i][0] || i === T.length - 1) { const [a, b] = T[i - 1], [c, d] = T[i]; return b + ((v - a) / (c - a)) * (d - b); } return v; };

const hechas = new Map();
function remodela(geo, f, base) {
  const clave = f.nombre + geo.uuid; if (hechas.has(clave)) return hechas.get(clave); const kz = f.L / base.L, kx = f.W / base.W, kr = f.r / base.r;
  const g = geo.index ? geo.toNonIndexed() : geo.clone(), p = g.attributes.position, n = g.attributes.normal, sp = g.attributes.aSpin, sf = g.attributes.aSurf, col = g.attributes.color, mt = g.attributes.aMat, N = p.count, v = new THREE.Vector3(), keep = [];
  for (let t = 0; t < N; t += 3) {
    const y = (p.getY(t) + p.getY(t + 1) + p.getY(t + 2)) / 3, z = (p.getZ(t) + p.getZ(t + 1) + p.getZ(t + 2)) / 3, gira = sp.getZ(t) > 0.5;
    if (f.barras && !gira && Math.min(p.getY(t), p.getY(t + 1), p.getY(t + 2)) > f.barras && (sf.getY(t) < 0.5 || sf.getY(t) > 1.5)) continue; // sin las barras del techo de la camioneta
    if (f.parrilla && !gira && sf.getX(t) === SURF.metal && z < -base.L / 2 + 0.5) for (let k = t; k < t + 3; k++) { col.setXYZ(k, 0.02, 0.021, 0.024); mt.setXYZ(k, 0.5, 0, 0); } // parrilla negra, sin cromados
    keep.push(t); if (f.negro && !gira && sf.getY(t) === 1 && y < f.negro * 1.18 && Math.abs(z) > base.L / 2 - 0.62) for (let k = t; k < t + 3; k++) { sf.setXYZ(k, SURF.matte, 0, 0); col.setXYZ(k, 0.012, 0.013, 0.015); mt.setXYZ(k, 0.62, 0, 0); } // paragolpes de plástico
  }
  for (let i = 0; i < N; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (sp.getZ(i) > 0.5) { const cy = sp.getX(i), cz = sp.getY(i), nz = f.z ? tramo(f.z, cz) : cz * kz; p.setXYZ(i, (Math.abs(x) - base.track) * Math.sign(x) * 0.86 + Math.sign(x) * (base.track * kx - 0.005), f.r + (y - cy) * kr, nz + (z - cz) * kr); sp.setX(i, f.r); sp.setY(i, nz); continue; }
    const u = z / (base.L / 2), alto = Math.max(0, y - base.belt) / 0.5; let Y = tramo(f.y, y), Z = f.z ? tramo(f.z, z) : z * kz; if (f.porton) { const q = Math.min(1, Math.max(0, (z - 1.0) / 1.2)); Z -= f.porton * q * alto ** 1.15; Y -= 0.045 * q * alto; } if (f.cola && u > 0.3) Y += f.cola * Math.min(1, (u - 0.3) * 2.2) * Math.min(1, Math.max(0, (y - 0.7) / 0.3)) * (1 - alto * 0.6); if (f.trompa && u < -0.45) Y -= f.trompa * Math.min(1, (-u - 0.45) * 2.4) * Math.min(1, Math.max(0, (y - 0.55) / 0.35));
    p.setXYZ(i, x * kx, Y, Z); v.set(n.getX(i) / kx, n.getY(i) / (y > base.belt ? (f.y[3][1] - f.y[2][1]) / (f.y[3][0] - f.y[2][0]) : (f.y[2][1] - f.y[1][1]) / (f.y[2][0] - f.y[1][0])), n.getZ(i) / kz).normalize(); n.setXYZ(i, v.x, v.y, v.z);
  }
  g.setIndex(keep.flatMap((t) => [t, t + 1, t + 2])); g.boundingBox = g.boundingSphere = null; g.computeBoundingSphere(); hechas.set(clave, g); return g;
}

export class Popular extends Vehicle {
  constructor(nombre, musica = 0) {
    const f = { ...FORMAS[nombre], nombre }; super(f.de, { gente: musica ? 1 : 0.5, forma: f, tipo: nombre }); const b = this.base, kz = f.L / b.L, pisa = this.deck;
    this.tipo = nombre; this.musica = musica; this.spec = { ...b, L: f.L, W: f.W, r: f.r, belt: tramo(f.y, b.belt), yb: tramo(f.y, b.yb), axle: b.axle.map((a) => (f.z ? tramo(f.z, a - b.L / 2) + f.L / 2 : a * kz)), roof: b.roof.map(([d, y]) => [d * kz, tramo(f.y, y)]) };
    this.length = f.L; this.width = f.W; this.height = f.y[3][1]; this.deck = (d) => tramo(f.y, pisa(d / kz)); this.body.visible = this.trim.visible = false; this.axles.forEach((x) => (x.visible = false)); this.repaint(Math.random);
  }
  attachModel(gltf) {
    super.attachModel(gltf); const f = this.esp.forma, b = this.base, c = [...CABINAS[f.de]], kz = f.L / b.L, U = this.modelMat.userData.u; this.model.geometry = this.lods[0] = remodela(this.lods[0], f, b);
    c[0] *= kz; c[1] *= kz; c[2] *= f.W / b.W; c[3] = tramo(f.y, c[3]); c[4] = tramo(f.y, c[4]); c[5] = tramo(f.y, c[5]); c[6] *= kz; c[7] *= kz; U.uCabA.value.set(...c.slice(0, 4)); U.uCabB.value.set(...c.slice(4, 8));
  }
  attachLods(g) { super.attachLods(g); for (let i = 1; i < this.lods.length; i++) this.lods[i] = remodela(this.lods[i], this.esp.forma, this.base); }
  repaint(rng) { const c = this.esp.forma.color; this.material.color.set(c[Math.floor(rng() * c.length)]); }
  /** Con la música al palo la chapa late con el bombo. pulso: 0..1, lo escribe Audio.js al ritmo del tema. */
  tick(dt, c) { if (!this.musica) return; this.golpe = Math.max(0, (this.golpe ?? 0) - dt * 5); this.chassis.position.y += this.golpe * 0.022; this.chassis.rotation.x -= this.golpe * 0.006; }
}
