import * as THREE from 'three';
import { LAYER_NO_REFLECT, LAYER_WORLD } from '../config.js';
import { relieve } from '../world/Relieve.js';

/*
 * Lo que reflejan la chapa y los vidrios: un cubo HDR chico con la calle de alrededor (fachadas, árboles, farolas, asfalto y cielo).
 * Se dibuja de a una cara cada `every` cuadros en un cubo de atrás y, cuando están las seis, se intercambian: el reflejo nunca mezcla dos
 * momentos. El shader corrige la paralaje suponiendo la calle como un pasillo, así las fachadas corren por la chapa sin saltos.
 */
const AHEAD = 7, EYE = 1.25; // metros por delante del jugador y altura de la toma

export const STREET = { uStreet: { value: null }, uStreetP: { value: new THREE.Vector4(0, EYE, 0, 0) }, uStreetA: { value: new THREE.Vector4(0, -1, 13, 6) } }; // posición, activo · eje de la calle, semiancho, último mip

export const STREET_GLSL = /* glsl */ `
uniform samplerCube uStreet; uniform vec4 uStreetP, uStreetA; varying vec3 vFlat;
vec3 streetTap(vec3 R, float lod){
  vec3 P = vFlat - uStreetP.xyz; vec2 ax = uStreetA.xy, sd = vec2(-ax.y, ax.x); float W = uStreetA.z;
  vec3 r = vec3(dot(R.xz, sd), R.y, dot(R.xz, ax)), o = vec3(clamp(dot(P.xz, sd), -W + 1.5, W - 1.5), clamp(P.y, -1.1, 3.0), clamp(dot(P.xz, ax), -16.0, 16.0));
  float tw = (sign(r.x) * W - o.x) / (abs(r.x) < 1e-3 ? 1e-3 : r.x), tg = r.y < -1e-3 ? (-uStreetP.y - o.y) / r.y : 1e3;
  float t = clamp(min(tw, tg), 0.3, 90.0); vec3 q = mix(o + r * t, r * t, smoothstep(0.35, 0.75, r.y)); // el cielo está en el infinito
  return min(textureLod(uStreet, vec3(q.x * sd + q.z * ax, q.y).xzy, lod).rgb, vec3(14.0));
}
float streetLod(float rough){ return sqrt(rough) * uStreetA.w; }`;

export class StreetProbe {
  constructor(renderer, scene, roadUniforms) {
    this.renderer = renderer; this.scene = scene; this.road = roadUniforms; this.face = 0; this.tick = 0; this.every = 3; this.size = 0; this.hidden = []; this.next = new THREE.Vector4(); this.axis = new THREE.Vector4();
    this.cube = new THREE.CubeCamera(0.3, 420, null); this.cube.layers.set(LAYER_WORLD); this.cube.layers.enable(LAYER_NO_REFLECT);
    this.cube.coordinateSystem = renderer.coordinateSystem; this.cube.updateCoordinateSystem();
  }
  setSize(n) {
    if (n === this.size) return; this.size = n; this.pair?.forEach((t) => t.dispose()); this.full = true;
    this.pair = [0, 1].map(() => new THREE.WebGLCubeRenderTarget(n, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }));
    STREET.uStreet.value = this.pair[0].texture; STREET.uStreetA.value.w = Math.log2(n) - 1;
  }
  /** Tras un cambio de mapa, hora o clima: las seis caras de una vez. */
  reset() { this.full = true; }

  update(path, s) {
    if (this.full) { this.full = false; this.face = 0; for (let i = 0; i < 6; i++) this._face(path, s); }
    else if (++this.tick % this.every === 0) this._face(path, s);
  }
  _face(path, s) {
    const r = this.renderer, back = this.pair[1], P = this.cube.position, k = this.face;
    if (k === 0) { path.toWorld(s + AHEAD, 0, EYE, P); const h = path.heading(s + AHEAD); this.next.set(P.x, P.y, P.z, 1); this.axis.set(Math.sin(h), -Math.cos(h), 13, Math.log2(this.size) - 1); this.cube.updateMatrixWorld(true); }
    const on = this.road.uPlanarOn.value, su = r.shadowMap.needsUpdate, old = r.getRenderTarget(), vis = this.hidden.map((o) => o.visible);
    this.road.uPlanarOn.value = 0; r.shadowMap.needsUpdate = false; this.hidden.forEach((o) => { o.visible = false; });
    back.texture.generateMipmaps = k === 5; r.setRenderTarget(back, k);
    relieve.flat(() => { r.clear(); r.render(this.scene, this.cube.children[k]); });
    r.setRenderTarget(old); this.road.uPlanarOn.value = on; r.shadowMap.needsUpdate = su; this.hidden.forEach((o, i) => { o.visible = vis[i]; });
    this.face = (k + 1) % 6;
    if (k === 5) { this.pair.reverse(); STREET.uStreet.value = back.texture; STREET.uStreetP.value.copy(this.next); STREET.uStreetA.value.copy(this.axis); }
  }
}
