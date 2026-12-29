import * as THREE from 'three';
import { clamp, damp, lerp } from '../utils/math.js';
import { relieve } from '../world/Relieve.js';
import { calzada } from '../world/Calzada.js';

const VIEWS = [{ d: 4.7, h: 2.05, look: 1.35 }, { d: 3.3, h: 1.45, look: 1.2 }, { d: 6.8, h: 3.3, look: 0.9 }];

/** Cámara de persecución en coordenadas de pista: FOV dinámico, alabeo, retardo y sacudida. */
export class CameraRig {
  constructor(path) {
    this.path = path; this.camera = new THREE.PerspectiveCamera(62, 1, 0.18, 7000); this.view = 0; this.t = 0;
    this.mirror = new THREE.PerspectiveCamera(46, 3.4, 0.2, 7000); this.flat = new THREE.PerspectiveCamera(); // flat: la misma toma sin relieve, para el reflejo
    this.p = { d: 5, h: 2, lat: 5.25, roll: 0, fov: 62, lag: 0, y: 0, air: 0, dip: 0, dipV: 0 }; this.tgt = new THREE.Vector3(); this.orbit = 0.5;
  }
  /** Golpe de resorte al aterrizar. */
  kick(v) { this.p.dipV -= v; }
  next() { this.view = (this.view + 1) % VIEWS.length; }

  /** Apunta la cámara y, con relieve, la sube o baja con el terreno para que mire a lo largo de la pendiente. */
  _aim(c, roll = 0) {
    const go = () => { c.up.set(0, 1, 0); c.lookAt(this.tgt); if (roll) c.rotateZ(roll); c.updateProjectionMatrix(); c.updateMatrixWorld(); }; go(); if (!relieve.on) return;
    const F = this.flat; if (c === this.camera) { F.position.copy(c.position); F.quaternion.copy(c.quaternion); F.near = c.near; F.far = c.far; F.projectionMatrix.copy(c.projectionMatrix); F.projectionMatrixInverse.copy(c.projectionMatrixInverse); F.updateMatrixWorld(); }
    c.position.y += relieve.dy(c.position.x, c.position.z); this.tgt.y += relieve.dy(this.tgt.x, this.tgt.z); go();
  }

  update(dt, pl, mode, aspect) {
    const c = this.camera, P = this.p; this.t += dt; const t = this.t;
    if (mode === 'menu') { // vitrina: órbita lenta alrededor del corredor
      const a = 2.75 + Math.sin(t * 0.13) * 0.85, wide = aspect > 1.1, r = wide ? 3.5 : 4.3; this.path.toWorld(pl.s, pl.lat, 0, this.tgt); const h = this.path.heading(pl.s);
      c.position.set(this.tgt.x + Math.sin(a - h) * r, 1.05 + Math.sin(t * 0.21) * 0.25, this.tgt.z + Math.cos(a - h) * r);
      this.tgt.y = wide ? 0.95 : 0.45; if (wide) { const rx = Math.cos(a - h), rz = -Math.sin(a - h); this.tgt.x += rx * -0.95; this.tgt.z += rz * -0.95; } c.fov = 46; this._aim(c); P.lat = pl.lat; return;
    }
    if (mode === 'final') { // al cruzar la meta gira hasta mostrarle la cara
      const u = Math.min(1, (this.fin = (this.fin ?? 0) + dt) / 1.3), a = u * u * (3 - 2 * u) * 2.55, h = this.path.heading(pl.s), r = 4.2 - u * 0.9; this.path.toWorld(pl.s, pl.lat, 0, this.tgt); c.position.set(this.tgt.x + Math.sin(a - h) * r, 1.9 - u * 0.65 + pl.y, this.tgt.z + Math.cos(a - h) * r); this.tgt.y = 1.05 + pl.y; c.fov = 62 - u * 12; this._aim(c); P.lat = pl.lat; return;
    }
    this.fin = 0; const V = VIEWS[this.view], sp = clamp(pl.v / 38), sk = pl.mode === 'skitch', roof = pl.mode === 'roof';
    P.lag = damp(P.lag, clamp(pl.acc ?? 0, -8, 14) * 0.075 + (pl.boost > 0 ? 0.55 : 0), 3.2, dt); // la cámara se queda atrás al acelerar
    P.d = damp(P.d, V.d * (sk ? 0.97 : 1) + sp * 0.5 + (roof ? 1.4 : 0) + (aspect < 0.8 ? 1.3 : 0), 4, dt); P.h = damp(P.h, V.h + (sk ? 0.22 : 0), 4, dt); P.y = damp(P.y, pl.y, pl.y > P.y ? 5 : 8, dt);
    P.air = damp(P.air, pl.mode === 'air' || pl.mode === 'grind' ? clamp(0.35 + pl.y * 0.28) : 0, 4.5, dt); P.dipV += (-P.dip * 170 - P.dipV * 15) * dt; P.dip += P.dipV * dt;
    P.lat = damp(P.lat, pl.lat, sk ? 6 : 8.5, dt);
    P.roll = damp(P.roll, clamp(-pl.lean * 0.2 - (pl.mode === 'drift' ? pl.driftDir * 0.05 : 0), -0.17, 0.17), 6, dt);
    P.fov = damp(P.fov, lerp(60, 86, Math.pow(sp, 1.15)) + (pl.boost > 0 ? 10 : 0) + (pl.fury > 0 ? 4 : 0) + (sk ? 3 : 0), 3.6, dt);
    // En el aire se abre, baja y se corre a un costado; sobre la acera, hacia afuera para no cruzar los postes.
    const camLat = P.lat * 0.97 + (sk ? Math.sign(pl.offset || 1) * -0.25 : 0), s = pl.s - P.d - P.lag - P.air * 1.5; this.path.toWorld(s, camLat + (Math.abs(pl.lat) > calzada.half(pl.s) ? 1 : -1) * Math.sign(pl.lat || 1) * P.air * 1.1, P.h + P.y * 0.72 - P.air * 0.55 + P.dip, c.position); this.path.toWorld(pl.s + 7, lerp(P.lat, pl.lat, 0.3), V.look + P.y * 0.78, this.tgt);
    // Sacudida: suma de senos a frecuencias inconmensurables + traqueteo del asfalto
    const k = pl.shake + sp * sp * 0.05, n = (a, b) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.7) * 0.4; c.position.x += n(47, 71) * k * 0.05; c.position.y = Math.max(0.35, c.position.y + n(53, 83) * k * 0.055); this.tgt.x += n(39, 61) * k * 0.07; this.tgt.y += n(43, 67) * k * 0.07;
    c.fov = P.fov + (aspect < 0.8 ? 14 : 0); this._aim(c, P.roll + n(29, 41) * k * 0.008);

    const m = this.mirror; this.path.toWorld(pl.s + 0.4, pl.lat, 1.75 + pl.y, m.position); this.path.toWorld(pl.s - 14, lerp(pl.lat, 2.5, 0.25), 1.05 + pl.y * 0.6, this.tgt); this._aim(m);
  }
}
