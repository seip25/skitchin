import { clamp, mulberry32 } from '../utils/math.js';

const DS = 2; // metros entre muestras

/**
 * Eje de la autopista. Integra una curvatura suave y se extiende bajo demanda, de modo que la pista
 * es realmente infinita. Todo el juego trabaja en (s, lat) y se convierte a mundo aquí.
 */
export class RoadPath {
  constructor(seed = 1) { this.reset(seed); }

  /** heads: rumbos cada 8 m de una calle real, desde s = -200. Sin ellos el trazado es procedural. */
  reset(seed, heads = null) {
    this.heads = heads;
    this.rng = mulberry32(seed);
    this.s0 = -200;
    this.x = [0]; this.z = [200]; this.h = [heads ? heads[0] : 0]; this.k = [0];
    this.left = 260; // el primer tramo es recto
    this.target = 0;
    this.ensure(1200);
  }

  ensure(s) {
    const n = Math.ceil((s - this.s0) / DS) + 2;
    while (this.x.length < n) {
      const i = this.x.length - 1;
      if (this.heads) {
        const f = (i + 1) / 4, j = Math.min(Math.floor(f), this.heads.length - 1), a = this.heads[j], b = this.heads[Math.min(j + 1, this.heads.length - 1)], h = a + (b - a) * (f - j);
        this.k.push((h - this.h[i]) / DS); this.h.push(h); this.x.push(this.x[i] + Math.sin(h) * DS); this.z.push(this.z[i] - Math.cos(h) * DS); continue;
      }
      this.left -= DS;
      if (this.left <= 0) {
        this.left = 70 + this.rng() * 190;
        // Curvatura al azar con tendencia a volver al rumbo original: la ciudad siempre queda al frente.
        const c = (this.rng() * 2 - 1) * 0.0062 - this.h[i] * 0.0065;
        this.target = this.rng() < 0.22 ? 0 : clamp(c, -0.0068, 0.0068);
      }
      const k = this.k[i] + (this.target - this.k[i]) * 0.05;
      const h = this.h[i] + k * DS;
      this.k.push(k); this.h.push(h);
      this.x.push(this.x[i] + Math.sin(h) * DS);
      this.z.push(this.z[i] - Math.cos(h) * DS);
    }
  }

  _at(s) {
    this.ensure(s + 4);
    const f = Math.max(0, (s - this.s0) / DS);
    const i = Math.min(Math.floor(f), this.x.length - 2);
    this._i = i; this._t = f - i;
  }

  /** Rumbo en radianes; un objeto que mira a -Z usa rotation.y = -heading. */
  heading(s) { this._at(s); return this.h[this._i] + (this.h[this._i + 1] - this.h[this._i]) * this._t; }
  curvature(s) { this._at(s); return this.k[this._i]; }

  toWorld(s, lat, y, out) {
    this._at(s);
    const i = this._i, t = this._t;
    const h = this.h[i] + (this.h[i + 1] - this.h[i]) * t;
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t + Math.cos(h) * lat;
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t + Math.sin(h) * lat;
    out.y = y;
    return out;
  }
}
