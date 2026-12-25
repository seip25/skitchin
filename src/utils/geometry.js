import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _c = new THREE.Color();

/**
 * Prepara una pieza para fusionarla: color por vértice y atributo aMat = (rugosidad, metal, emisivo).
 * Así un vehículo o accesorio completo se dibuja con una sola llamada.
 */
export function part(geometry, { color = 0x808080, rough = 0.5, metal = 0, glow = 0, pos, rot, scale } = {}) {
  let g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
  if (scale) g.scale(...(Array.isArray(scale) ? scale : [scale, scale, scale]));
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  if (pos) g.translate(...pos);
  const n = g.attributes.position.count, col = new Float32Array(n * 3), mat = new Float32Array(n * 3);
  _c.set(color);
  for (let i = 0; i < n; i++) { _c.toArray(col, i * 3); mat[i * 3] = rough; mat[i * 3 + 1] = metal; mat[i * 3 + 2] = glow; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 3));
  return g;
}
export const merge = (parts) => mergeGeometries(parts, false);

export const box = (w, h, d, o) => part(new THREE.BoxGeometry(w, h, d), o);
export const cyl = (r0, r1, h, seg, o) => part(new THREE.CylinderGeometry(r0, r1, h, seg), o);

/** Caja con aristas redondeadas (r = radio). */
export function rbox(w, h, d, r, o) {
  r = Math.min(r, w / 2, h / 2, d / 2);
  const g = new THREE.BoxGeometry(w, h, d, 6, 6, 6), p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), q = new THREE.Vector3();
  const lim = [w / 2 - r, h / 2 - r, d / 2 - r], half = [w / 2, h / 2, d / 2];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Reubica las subdivisiones: 3 en cada esquina, para que el radio quede bien muestreado.
    ['x', 'y', 'z'].forEach((a, k) => { const t = v[a] / half[k], s = Math.sign(t), u = Math.abs(t); v[a] = s * (u < 0.34 ? (u / 0.3334) * lim[k] : lim[k] + (u - 0.3334) / 0.6667 * r); });
    q.set(THREE.MathUtils.clamp(v.x, -lim[0], lim[0]), THREE.MathUtils.clamp(v.y, -lim[1], lim[1]), THREE.MathUtils.clamp(v.z, -lim[2], lim[2]));
    v.sub(q); if (v.lengthSq() < 1e-10) v.fromBufferAttribute(n, i); v.normalize();
    n.setXYZ(i, v.x, v.y, v.z); q.addScaledVector(v, r); p.setXYZ(i, q.x, q.y, q.z);
  }
  return part(g, o);
}

/** Tubo entre dos puntos. */
export function rod(a, b, r, o = {}, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(...A.add(B).multiplyScalar(0.5).toArray());
  return part(g, o);
}
export function tube(points, r, o, seg = 24, rad = 8) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return part(new THREE.TubeGeometry(c, seg, r, rad), o);
}

/** Material estándar que lee aMat: rugosidad, metalicidad y emisión por vértice. */
export function vertexPBR({ physical = false, glow = 1, ...params } = {}) {
  const m = new (physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({ vertexColors: true, roughness: 1, metalness: 1, ...params });
  m.userData.glow = { value: glow };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlowGain = m.userData.glow;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aMat; varying vec3 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat = aMat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMat; uniform float uGlowGain;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vMat.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vMat.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * vMat.z * uGlowGain;');
  };
  m.customProgramCacheKey = () => 'vertexPBR';
  return m;
}
