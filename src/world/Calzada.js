import * as THREE from 'three';
import { ROAD_HALF } from '../config.js';

/*
 * Ancho de la calle. Las ciudades de afuera tienen tres carriles por mano; los barrios de Uruguay, dos, y la rambla del Cerro uno.
 * Lo que la calzada cede hasta ROAD_HALF pasa a ser cantero o vereda, así que edificios y mobiliario no se mueven.
 * stage.lanes: carriles por mano, o [antes, desde, hasta, después] si cambia en el recorrido.
 */
const WIDTH = { 1: 4.9, 2: 7.7, 3: ROAD_HALF };
export const POST = ROAD_HALF + 0.75; // línea de postes y de espera del peatón con la calzada ancha

export const ANCHO_GLSL = /* glsl */ `
uniform vec4 uAncho; // semiancho antes, después · desde, hasta
float anchoAt(float s){ return mix(uAncho.x, uAncho.y, smoothstep(uAncho.z, uAncho.w, s)); }
`;

class Calzada {
  constructor() { this.u = { value: new THREE.Vector4(ROAD_HALF, ROAD_HALF, 1e6, 2e6) }; this.a = this.b = 3; this.from = 1e6; this.to = 2e6; }
  setStage(stage) {
    const l = stage.lanes ?? 3; [this.a, this.from, this.to, this.b] = Array.isArray(l) ? l : [l, 1e6, 2e6, l];
    this.u.value.set(WIDTH[this.a], WIDTH[this.b], this.from, this.to);
  }
  /** Carriles por mano; en el angostamiento ya vale el menor. */
  lanes(s) { return this.a > this.b ? (s < this.from ? this.a : this.b) : s < this.to ? this.a : this.b; }
  /** Metros del eje al cordón. */
  half(s) { const t = Math.min(1, Math.max(0, (s - this.from) / (this.to - this.from))), k = t * t * (3 - 2 * t); return this.u.value.x + (this.u.value.y - this.u.value.x) * k; }
  /** Cuánto se corren hacia el eje los objetos pensados para la calzada ancha. */
  shift(s) { return ROAD_HALF - this.half(s); }
}
export const calzada = new Calzada();
