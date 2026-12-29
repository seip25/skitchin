import * as THREE from 'three';
import { LAYER_PLAYER, LAYER_WORLD } from '../config.js';

/**
 * Reflejo planar del plano y = 0 a un render target HDR con mipmaps.
 * El shader del asfalto lo muestrea con la normal perturbada del agua y un LOD según rugosidad.
 */
export class PlanarReflection {
  constructor(renderer, scene, uniforms) {
    this.renderer = renderer; this.scene = scene; this.u = uniforms;
    this.camera = new THREE.PerspectiveCamera(); this.camera.layers.set(LAYER_WORLD); this.camera.layers.enable(LAYER_PLAYER);
    this.target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: false });
    uniforms.uPlanarTex.value = this.target.texture; this.scale = 0.5; this.seco = false; this.cada = 1; this.n = 0;
    this._p = new THREE.Vector3(); this._t = new THREE.Vector3(); this._r = new THREE.Matrix4(); this._pl = new THREE.Plane(); this._c = new THREE.Vector4(); this._q = new THREE.Vector4(); this._n = new THREE.Vector3(0, 1, 0);
  }
  setSize(w, h) { this.w = w; this.h = h; const s = Math.max(this.scale, 0.1); this.target.setSize(Math.max(8, Math.round(w * s)), Math.max(8, Math.round(h * s))); }
  /** Con el piso seco el asfalto no refleja nada: no se dibuja. */
  setSeco(v) { this.seco = v; this.setScale(this.scale); }
  setScale(s) { this.scale = s; this.n = 0; this.u.uPlanarOn.value = s > 0 && !this.seco ? 1 : 0; if (this.w) this.setSize(this.w, this.h); }

  render(cam) {
    if (this.scale <= 0 || this.seco || this.n++ % this.cada) return; // cada > 1: se reusa el reflejo anterior con su propia matriz, así no patina
    const v = this.camera, p = this._p.setFromMatrixPosition(cam.matrixWorld); if (p.y < 0.05) return;
    this._r.extractRotation(cam.matrixWorld);
    // Cámara virtual: posición, objetivo y "arriba" espejados respecto del suelo.
    this._t.set(0, 0, -1).applyMatrix4(this._r).add(p); v.position.set(p.x, -p.y, p.z);
    v.updateMatrixWorld(); // lookAt() lee la posición desde matrixWorld: sin esto usaría la del frame anterior
    v.up.set(0, 1, 0).applyMatrix4(this._r).reflect(this._n); v.lookAt(this._t.x, -this._t.y, this._t.z);
    v.far = cam.far; v.near = cam.near; v.updateMatrixWorld();
    v.projectionMatrix.copy(cam.projectionMatrix); v.projectionMatrix.elements[8] *= -1;
    this.u.uPlanarMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    this.u.uFocal.value.set(cam.projectionMatrix.elements[0], cam.projectionMatrix.elements[5]);
    // Plano cercano oblicuo (Lengyel): nada por debajo del asfalto entra en el reflejo.
    const e = v.projectionMatrix.elements, c = this._c, q = this._q; this._pl.set(this._n, 0.02).applyMatrix4(v.matrixWorldInverse); c.set(this._pl.normal.x, this._pl.normal.y, this._pl.normal.z, this._pl.constant);
    q.set((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w;
    v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    const r = this.renderer, old = r.getRenderTarget(); r.setRenderTarget(this.target); r.clear(); r.render(this.scene, v); r.setRenderTarget(old);
  }
}
