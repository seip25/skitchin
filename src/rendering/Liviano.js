import * as THREE from 'three';
import { esMovil } from '../core/Equipo.js';

/*
 * Modo liviano: el camino de dibujo de los celulares. La placa de un teléfono de gama media rinde muchas veces menos que la de una PC, y lo que
 * más le cuesta es pintar la escena en varios pases. Acá se pinta una sola vez, directo a la pantalla, con el suavizado de bordes de la propia placa,
 * y los materiales usan versiones cortas de sus cuentas (en GLSL, lo que está bajo `#ifdef LIVIANO`). En PC nada de esto se activa.
 * Para comparar: ?liviano=1 lo fuerza y ?liviano=0 lo apaga.
 */
const pide = new URLSearchParams(globalThis.location?.search ?? '').get('liviano');
export const LIVIANO = pide !== null ? pide !== '0' : typeof navigator !== 'undefined' && (esMovil() || !!globalThis.matchMedia?.('(pointer: coarse)').matches);

if (LIVIANO) {
  // Las posiciones de lo que está escondido (peatones y autos en espera, con todos sus huesos) no se calculan hasta que aparece.
  const mueve = THREE.Object3D.prototype.updateMatrixWorld; THREE.Object3D.prototype.updateMatrixWorld = function (f) { if (this.visible || this.isLight) mueve.call(this, f); };
  const C = THREE.ShaderChunk;
  C.common = `#define LIVIANO\n${C.common}`;
  // Sombra: una sola lectura (la placa ya promedia cuatro puntos) y se apaga suave en el borde de la zona cubierta.
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(/vec2 texelSize = vec2\( 1\.0 \)[\s\S]*?\) \* 0\.2;/, `vec2 borde = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
				shadow = mix( 1.0, texture( shadowMap, shadowCoord.xyz ), clamp( min( borde.x, borde.y ) * 14.0, 0.0, 1.0 ) );`);
  // Luz: el mismo modelo con las aproximaciones que usan los motores en el celular.
  C.lights_physical_pars_fragment += /* glsl */ `
void RE_Direct_Liviano( const in IncidentLight L, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 Ncc, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irr = saturate( dot( N, L.direction ) ) * L.color * RECIPROCAL_PI;
	reflectedLight.directDiffuse += irr * material.diffuseContribution;
	vec3 H = normalize( L.direction + V ); float nh = saturate( dot( N, H ) ), lh = saturate( dot( L.direction, H ) ), r = max( material.roughness, 0.09 ), a = r * r, a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.00001;
	reflectedLight.directSpecular += irr * material.specularColorBlended * min( a2 / ( max( 0.1, lh * lh ) * ( r * 4.0 + 2.0 ) * d * d ), 60.0 );
}
void RE_IndirectDiffuse_Liviano( const in vec3 irradiance, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 Ncc, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * material.diffuseContribution;
}
void RE_IndirectSpecular_Liviano( const in vec3 radiance, const in vec3 irradiance, const in vec3 ccRadiance, const in vec3 P, const in vec3 N, const in vec3 V, const in vec3 Ncc, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectSpecular += radiance * ( material.specularColorBlended * material.dfg.x + material.dfg.y );
	reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * material.diffuseContribution; // la luz del cielo llega por acá
}
#undef RE_Direct
#undef RE_IndirectDiffuse
#undef RE_IndirectSpecular
#define RE_Direct RE_Direct_Liviano
#define RE_IndirectDiffuse RE_IndirectDiffuse_Liviano
#define RE_IndirectSpecular RE_IndirectSpecular_Liviano
`;
  // Rugosidad extra por curvatura: dos derivadas por punto que en una pantalla chica no se notan.
  C.lights_physical_fragment = C.lights_physical_fragment.replace(/vec3 dxy = [\s\S]*?float geometryRoughness = [^;]*;/, 'float geometryRoughness = 0.0;');
}
/** Color de la niebla en luz lineal: directo a pantalla, Three la mezcla después del ajuste de tono y a lo lejos no pega con el cielo. */
export const NIEBLA = LIVIANO ? { uNiebla: { value: new THREE.Color() } } : {};
/** Environment.js le suma a la niebla el color del sol; después de eso se la adelanta al ajuste de tono y se le ahorran las potencias. */
export function nieblaLiviana() {
  if (!LIVIANO) return; const C = THREE.ShaderChunk, f = C.fog_fragment.replace(/fogTint = fogTint \* [^;]*;/, 'fogSun *= fogSun; fogSun *= fogSun; fogTint = fogTint * 0.95 + directionalLights[ 0 ].color * fogSun * 0.05;');
  C.fog_fragment = `#ifndef TONE_MAPPING\n${f}\n#endif`; C.fog_pars_fragment = `${C.fog_pars_fragment}\nuniform vec3 uNiebla;`; C.tonemapping_fragment = `#ifdef TONE_MAPPING\n${f.replace(/fogColor/g, 'uNiebla')}\n#endif\n${C.tonemapping_fragment}`;
}

/** Sin pase final, cada material tiene que terminar en los colores de la pantalla. Los propios que no lo hacían lo suman acá. */
export function terminaEnPantalla(m, sh) {
  if (!LIVIANO || !m?.isShaderMaterial || m.isRawShaderMaterial || sh.fragmentShader.includes('tonemapping_fragment')) return;
  const i = sh.fragmentShader.lastIndexOf('}'); sh.fragmentShader = `${sh.fragmentShader.slice(0, i)}\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`;
}

/** Reemplazo de PostProcessing: dibuja la escena directo a la pantalla. El golpe tiñe los bordes con una capa de la página. */
export class Directo {
  constructor(renderer, scene, camera) {
    Object.assign(this, { renderer, scene, camera }); const e = (this.velo = document.createElement('div')); e.id = 'golpe'; e.hidden = true; document.getElementById('view').after(e); this.v = 0;
  }
  setSize() {}
  update(dt, time, { hurt }) { const v = Math.round(Math.min(1, hurt) * 20) / 20; if (v === this.v) return; this.v = v; this.velo.hidden = v <= 0; this.velo.style.opacity = v; }
  render() { const r = this.renderer; r.setRenderTarget(null); r.render(this.scene, this.camera); }
}

/*
 * Poda: lo que está quieto y repetido (autos estacionados, balcones, rejas, macetas) se dibuja sólo si entra en la vista y si se llega a ver
 * de ese tamaño. Cada lista se rearma cuando la cámara avanzó unos metros o giró; en el medio no cuesta nada.
 */
const _p = new THREE.Vector3(), PASO = 4, CERCA = 26, ATRAS = 60;
export class Poda {
  constructor() { this.fichas = new Map(); this.x = 1e9; this.z = 1e9; this.hx = this.hz = 0; this.vista = 1; this.t = 0; }
  vaciar() { this.fichas.clear(); this.x = 1e9; }
  /** Instancias quietas: guarda la lista completa; `lejos` es la versión de muy pocos triángulos para la distancia. */
  _toma(m) {
    const n = m.count, g = m.geometry; if (n < 2 || m.userData.vivo) return null;
    if (!g.boundingSphere) g.computeBoundingSphere(); if (!m.userData.lejos && triangulos(g) > 700 && !Object.values(g.attributes).some((a) => a.isInstancedBufferAttribute)) { m.userData.lejos = simplifica(g, g.boundingSphere.radius * 0.11); m.userData.corte = 18 + 8 * g.boundingSphere.radius; } const M = m.instanceMatrix.array.slice(0, n * 16), c = m.instanceColor?.array.slice(0, n * 3), P = new Float32Array(n * 3), b = g.boundingSphere, k = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { k.fromArray(M, i * 16); _p.copy(b.center).applyMatrix4(k); P[i * 3] = _p.x; P[i * 3 + 1] = _p.z; P[i * 3 + 2] = b.radius * k.getMaxScaleOnAxis(); }
    const f = { m, n, M, c, P, X: Object.values(g.attributes).filter((a) => a.isInstancedBufferAttribute).map((a) => [a, a.array.slice(0, n * a.itemSize), a.itemSize]) }; if (m.userData.lejos) { const L = (f.L = new THREE.InstancedMesh(m.userData.lejos, m.material, n)); L.frustumCulled = false; L.receiveShadow = false; L.castShadow = false; L.layers.mask = m.layers.mask; L.userData.vivo = true; if (c) L.setColorAt(0, new THREE.Color()); m.parent.add(L); }
    return f;
  }
  update(raiz, cam, dir) {
    const l = Math.hypot(dir.x, dir.z) || 1, hx = dir.x / l, hz = dir.z / l; this.t++;
    if (Math.abs(cam.x - this.x) + Math.abs(cam.z - this.z) < PASO && hx * this.hx + hz * this.hz > 0.995) return;
    this.x = cam.x; this.z = cam.z; this.hx = hx; this.hz = hz;
    for (const m of raiz.children) if (m.isInstancedMesh && !this.fichas.has(m)) this.fichas.set(m, this._toma(m));
    for (const [m, f] of this.fichas) { if (m.parent !== raiz) { f?.L?.removeFromParent(); f?.L?.dispose(); this.fichas.delete(m); } else if (f) this._arma(f, cam, hx, hz); }
  }
  _arma({ m, n, M, c, P, L, X }, cam, hx, hz) {
    const A = m.instanceMatrix.array, B = m.instanceColor?.array, corte = m.userData.corte ?? 40, tope = m.userData.tope ?? 1e9; let k = 0, q = 0;
    for (let i = 0; i < n; i++) {
      const dx = P[i * 3] - cam.x, dz = P[i * 3 + 1] - cam.z, r = P[i * 3 + 2], d = Math.hypot(dx, dz) - r, al = dx * hx + dz * hz, la = Math.abs(dx * hz - dz * hx);
      if (d > CERCA && (al < -ATRAS || d > Math.min(r * 95 * this.vista + 20, tope) || (al > 0 ? la > al * 1.35 + r + 12 : la > -al * 1.1 + r + 14))) continue; // lejos para su tamaño, o fuera del abanico de adelante y del que muestra el espejo
      if (L && d > corte) { L.instanceMatrix.array.set(M.subarray(i * 16, i * 16 + 16), q * 16); if (c) L.instanceColor.array.set(c.subarray(i * 3, i * 3 + 3), q * 3); q++; continue; }
      A.set(M.subarray(i * 16, i * 16 + 16), k * 16); if (c && B) B.set(c.subarray(i * 3, i * 3 + 3), k * 3); for (const [a, V, w] of X) a.array.set(V.subarray(i * w, i * w + w), k * w); k++;
    }
    sube(m, k); for (const [a, , w] of X) { a.clearUpdateRanges(); a.addUpdateRange(0, k * w); a.needsUpdate = true; } if (L) sube(L, q);
  }
}
function sube(m, n) { m.count = n; m.layers.mask = n ? (m.userData.capas ??= m.layers.mask) : ((m.userData.capas ??= m.layers.mask), 0); if (!n) return; for (const [a, w] of [[m.instanceMatrix, 16], [m.instanceColor, 3]]) if (a) { a.clearUpdateRanges(); a.addUpdateRange(0, n * w); a.needsUpdate = true; } }

/** Mallas fundidas y largas: ordena los triángulos por su lugar en el recorrido, así alcanza con dibujar un tramo seguido. */
export function porTramos(mesh, path, largo) {
  const g = mesh.geometry, p = g.attributes.position; if (!p || p.count < 900 || g.userData.tramos) return; const idx = g.index?.array ?? Uint32Array.from({ length: p.count }, (_, i) => i), n = idx.length / 3, S = new Float32Array(n), ord = new Uint32Array(n), eje = [];
  for (let s = -120; s <= largo + 240; s += 8) { path.toWorld(s, 0, 0, _p); eje.push(_p.x, _p.z); }
  let j = 0; const m = eje.length / 2, d2 = (i, x, z) => (eje[i * 2] - x) ** 2 + (eje[i * 2 + 1] - z) ** 2;
  for (let t = 0; t < n; t++) { // el vecino del triángulo anterior casi siempre sirve; si quedó lejos, se busca de nuevo
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2], x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3 + mesh.position.x, z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3 + mesh.position.z;
    for (;;) { const y = d2(j, x, z); if (j + 1 < m && d2(j + 1, x, z) < y) j++; else if (j > 0 && d2(j - 1, x, z) < y) j--; else break; }
    if (d2(j, x, z) > 3600) { let w = d2(j, x, z); for (let i = 0; i < m; i += 3) { const y = d2(i, x, z); if (y < w) { w = y; j = i; } } }
    S[t] = j * 8 - 120; ord[t] = t;
  }
  ord.sort((a, b) => S[a] - S[b]); const out = new (p.count > 65535 ? Uint32Array : Uint16Array)(idx.length), s = new Float32Array(n); for (let t = 0; t < n; t++) { const o = ord[t] * 3; out[t * 3] = idx[o]; out[t * 3 + 1] = idx[o + 1]; out[t * 3 + 2] = idx[o + 2]; s[t] = S[ord[t]]; }
  g.setIndex(new THREE.BufferAttribute(out, 1)); g.userData.tramos = s;
}
const desde = (s, v) => { let a = 0, b = s.length; while (a < b) { const c = (a + b) >> 1; if (s[c] < v) a = c + 1; else b = c; } return a; };
export function recorta(mesh, s, atras, adelante) { const S = mesh.geometry.userData.tramos; if (!S) return; const a = desde(S, s - atras), b = desde(S, s + adelante); mesh.geometry.setDrawRange(a * 3, (b - a) * 3); mesh.layers.mask = b > a ? (mesh.userData.capas ??= mesh.layers.mask) : ((mesh.userData.capas ??= mesh.layers.mask), 0); }

/*
 * Sombra de contacto y luces de cada auto sobre el asfalto, y la mancha bajo cada corredor. En PC las calcula el piso entero, punto por punto;
 * acá son unas pocas hojas transparentes que sólo cuestan donde se ven. Leen los mismos datos que le llegan al asfalto.
 */
export class Manchas {
  constructor(scene, path, u, relieveGLSL) {
    this.path = path; this.u = u; this.max = u.uCars.value.length + u.uRiders.value.length; const g = new THREE.PlaneGeometry(1, 1, 1, 12).rotateX(-Math.PI / 2);
    g.setAttribute('aCaja', (this.caja = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4))); g.setAttribute('aLuz', (this.luz = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 4), 4)));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `${relieveGLSL}
        attribute vec4 aCaja, aLuz; varying vec2 vD; varying vec4 vC, vF; // caja: semiancho, semilargo (o −opacidad si es un corredor) · luz: atrás, adelante, metros extra de cada lado
        void main(){ vec2 h = aCaja.xy + 1.0; float a = aLuz.z, b = aLuz.w, z = position.z; if (aCaja.y < 0.0) h = vec2(1.0, 1.3); vC = aCaja; vF = aLuz;
          vD = vec2(position.x * 2.0 * (h.x + (a + b > 0.0 ? 3.0 : 0.0)), mix(-h.y - a, h.y + b, 0.5 - z)); vec4 w = instanceMatrix * vec4(vD.x, 0.0, -vD.y, 1.0); w = modelMatrix * w; w.y += hillDy(w.xz) + 0.025; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `varying vec2 vD; varying vec4 vC, vF;
        void main(){ if (vC.y < 0.0) { vec2 d = vD * vec2(2.6, 1.9); gl_FragColor = vec4(0.0, 0.0, 0.0, -vC.y * 0.78 * exp(-dot(d, d))); return; }
          vec2 q = abs(vD) - vC.xy + 0.3; float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0), back = -vD.y - vC.y, front = vD.y - vC.y; vec3 E = vec3(0.0);
          if (back > -0.3) { float s = vD.x / (0.95 + back * 0.42); E += vec3(1.0, 0.035, 0.015) * vF.x * exp(-s * s - max(back, 0.0) * 0.3) * smoothstep(-0.3, 0.6, back); }
          if (front > -0.2) { float s = vD.x / (1.05 + front * 0.15); E += vec3(1.0, 0.93, 0.8) * vF.y * exp(-s * s - front * 0.08) * smoothstep(0.0, 5.0, front); }
          gl_FragColor = vec4(E * 0.02, 0.93 * (1.0 - smoothstep(-0.4, 0.65, sd))); }`,
    });
    this.mesh = new THREE.InstancedMesh(g, m, this.max); this.mesh.frustumCulled = false; this.mesh.renderOrder = -5; this.mesh.layers.set(1); scene.add(this.mesh); this._e = new THREE.Euler(); this._q = new THREE.Quaternion(); this._m = new THREE.Matrix4(); this._s = new THREE.Vector3(1, 1, 1);
  }
  update() {
    const { uCars, uCarFx, uRiders } = this.u; let k = 0;
    const pon = (lat, s, giro, a, b, c, d, e, f) => { this.path.toWorld(s, lat, 0, _p); this.mesh.setMatrixAt(k, this._m.compose(_p, this._q.setFromEuler(this._e.set(0, -this.path.heading(s) + giro, 0)), this._s)); this.caja.setXYZW(k, a, b, 0, 0); this.luz.setXYZW(k++, c, d, e, f); };
    uCars.value.forEach((c, i) => { if (c.w <= 0 || c.y < -1e4) return; const x = uCarFx.value[i]; pon(c.x, c.y, x.x < 0 ? Math.PI : 0, c.z, c.w, x.y, x.z, x.y > 0.05 ? 9 : 0, x.z > 0.05 ? 26 : 0); });
    for (const r of uRiders.value) if (r.z > 0.02 && r.y > -1e4) pon(r.x, r.y, 0, 0.3, -r.z, 0, 0, 0, 0);
    this.mesh.count = k; this.mesh.instanceMatrix.needsUpdate = this.caja.needsUpdate = this.luz.needsUpdate = true;
  }
}

/*
 * Versión de muy pocos triángulos para ver de lejos: junta en un punto los vértices que caen en la misma celda y descarta los triángulos que quedan
 * sin superficie. Sólo se juntan vértices de la misma pieza y que miran para el mismo lado, así los vidrios, las ruedas y los cantos no se mezclan.
 */
const simples = new WeakMap();
export function simplifica(g, celda) {
  if (simples.has(g)) return simples.get(g); const A = Object.entries(g.attributes), p = g.attributes.position, n = g.attributes.normal, f = g.attributes.aSurf, c = g.attributes.color, w = g.attributes.aSpin, idx = g.index?.array, N = p.count, de = new Uint32Array(N), casa = new Map(), out = A.map(() => []), cta = [];
  for (let i = 0; i < N; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i)), l = nx > ny && nx > nz ? Math.sign(n.getX(i)) : ny > nz ? 2 * Math.sign(n.getY(i)) : 3 * Math.sign(n.getZ(i));
    const k = `${Math.round(p.getX(i) / celda)},${Math.round(p.getY(i) / celda)},${Math.round(p.getZ(i) / celda)},${l},${f ? f.getX(i) * 100 + f.getY(i) : 0},${c ? Math.round((c.getX(i) + c.getY(i) + c.getZ(i)) * 3) : 0},${w ? w.getZ(i) : 0}`;
    let q = casa.get(k); if (q === undefined) { q = cta.length; casa.set(k, q); cta.push(0); A.forEach(([, a], j) => { for (let z = 0; z < a.itemSize; z++) out[j].push(0); }); }
    de[i] = q; cta[q]++; A.forEach(([m, a], j) => { const s = a.itemSize, media = m === 'position' || m === 'normal' || m === 'color'; for (let z = 0; z < s; z++) { const v = a.array[i * s + z]; if (media) out[j][q * s + z] += v; else out[j][q * s + z] = v; } });
  }
  A.forEach(([m, a], j) => { const s = a.itemSize; if (m === 'position' || m === 'color') for (let q = 0; q < cta.length; q++) for (let z = 0; z < s; z++) out[j][q * s + z] /= cta[q]; if (m === 'normal') for (let q = 0; q < cta.length; q++) { const x = out[j][q * 3], y = out[j][q * 3 + 1], z = out[j][q * 3 + 2], l = Math.hypot(x, y, z) || 1; out[j][q * 3] = x / l; out[j][q * 3 + 1] = y / l; out[j][q * 3 + 2] = z / l; } });
  const tri = [], ya = new Set(), T = (idx?.length ?? N) / 3; for (let t = 0; t < T; t++) { const [a, b, e] = [0, 1, 2].map((k) => de[idx ? idx[t * 3 + k] : t * 3 + k]); if (a === b || b === e || a === e) continue; const k = [a, b, e].sort((x, y) => x - y).join(); if (ya.has(k)) continue; ya.add(k); tri.push(a, b, e); }
  const r = new THREE.BufferGeometry(); A.forEach(([m, a], j) => r.setAttribute(m, new THREE.BufferAttribute(new Float32Array(out[j]), a.itemSize, a.normalized))); r.setIndex(tri); r.computeBoundingSphere(); simples.set(g, r); return r;
}
let sinHilos;
/** Sombra de las piezas fundidas sin los cables: tan finos, con una sola lectura quedan como una línea de puntos en la calle. Se reconocen por su color. */
export function sombraSinHilos() {
  if (sinHilos) return sinHilos; const c = new THREE.Color(0x16181a); sinHilos = new THREE.MeshDepthMaterial();
  sinHilos.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 color, aMat;').replace(/}\s*$/, `if (abs(color.r - ${c.r.toFixed(5)}) + abs(color.b - ${c.b.toFixed(5)}) < 0.0004 && abs(aMat.x - 0.7) < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);\n}`); };
  sinHilos.customProgramCacheKey = () => 'sin-hilos'; return sinHilos;
}
/** Triángulos de una geometría. */
export const triangulos = (g) => (g.index?.count ?? g.attributes.position?.count ?? 0) / 3;
