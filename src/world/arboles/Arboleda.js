import * as THREE from 'three';
import { hash } from '../../utils/math.js';
import { LOD_DIST, pickLod } from '../../utils/lod.js';
import { CORTE, CORTEZAS, HOJAS } from './texturas.js';
import { ESPECIES } from './modelos.js';
import { LIVIANO } from '../../rendering/Liviano.js';

/*
 * Todos los árboles de la ciudad. Cada barrio anota los suyos con `plantar`; al avanzar se reparten por especie, ejemplar y distancia,
 * y cada grupo es una sola malla instanciada (tronco y hojas juntos), así plantar más árboles no agrega llamadas de dibujo.
 */
const AIRE = { uTime: { value: 0 }, uViento: { value: 1 }, uMoja: { value: 0 } }, VISTA = 640, ATRAS = 130, PASO = 3, ALCANCE = LIVIANO ? 330 : VISTA;

/** Viento: el tronco se inclina a favor, cada rama se mece con su fase y las hojas tiemblan. */
const VAIVEN = /* glsl */ `
  { vec3 o = instanceMatrix[3].xyz; float ph = o.x * 0.21 + o.z * 0.17, y = max(position.y, 0.0), raf = 0.62 + 0.38 * sin(uTime * 0.41 + ph * 0.35) * sin(uTime * 0.23 + ph), k = uViento * raf, a = aExt.w * 6.283 + ph, f = aExt.z * k;
    vec3 d = vec3(0.91, 0.0, 0.42) * (0.0010 * y * y * k * (0.7 + 0.5 * sin(uTime * 1.45 + ph)));
    d += f * 0.045 * vec3(sin(uTime * 2.1 + a), 0.7 * sin(uTime * 2.6 + a * 2.0), cos(uTime * 1.7 + a * 1.3)); d += f * aExt.z * 0.016 * sin(uTime * vec3(7.3, 8.1, 6.7) + position.zxy * 5.0 + a);
    transformed += (d * mat3(instanceMatrix)) / dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz); }`;
const vertice = (sh, extra = '', mas = '') => { Object.assign(sh.uniforms, AIRE); sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aExt; uniform float uTime, uViento; ${extra}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${mas}${VAIVEN}`); };

function material(map, bark) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.74, metalness: 0, alphaToCoverage: LIVIANO }), uBark = { value: bark }; m.defines.HILL_RIGID = '';
  m.onBeforeCompile = (sh) => {
    vertice(sh, 'attribute float aAo; varying float vAo; varying vec2 vBk;', 'vAo = aAo; vBk = aExt.xy;'); sh.uniforms.uBark = uBark;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying float vAo; varying vec2 vBk; uniform sampler2D uBark; uniform float uMoja;
        vec3 relieveCorteza(vec3 N, vec3 P, float h){ // la altura se compara a un texel y medio: de cerca no se ven escalones
          vec2 e = vec2(1.5 / 256.0, 0.0), du = dFdx(vBk), dv = dFdy(vBk); vec2 dh = vec2(texture2D(uBark, vBk + e.xy).a - h, texture2D(uBark, vBk + e.yx).a - h) / e.x * 0.011;
          vec3 sx = dFdx(P), sy = dFdy(P), r1 = cross(sy, N), r2 = cross(N, sx); float det = dot(sx, r1); vec3 g = sign(det) * (dot(dh, du) * r1 + dot(dh, dv) * r2); return normalize(max(abs(det), 1e-9) * N - g); }`)
      .replace('#include <alphatest_fragment>', LIVIANO ? `bool palo = vMapUv.x < ${CORTE}; if (palo) diffuseColor = vec4(texture2D(uBark, vBk).rgb * mix(1.0, 0.58, uMoja), 1.0); else diffuseColor.a *= 1.0 + 0.012 * min(length(vViewPosition), 60.0);
        diffuseColor.rgb *= vAo;\n#include <alphatest_fragment>` : `bool palo = vMapUv.x < ${CORTE}; vec4 bk = texture2D(uBark, vBk);
        vec2 tx = vMapUv * vec2(textureSize(map, 0)); vec2 tdx = dFdx(tx), tdy = dFdy(tx);
        if (palo) diffuseColor = vec4(bk.rgb * mix(1.0, 0.58, uMoja), 1.0); else { vec3 gN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); diffuseColor.a *= smoothstep(0.08, 0.36, abs(dot(gN, normalize(vViewPosition)))); // de canto la tarjeta se borra en vez de estirarse
          diffuseColor.a *= 1.0 + 0.1 * max(0.0, 0.5 * log2(max(max(dot(tdx, tdx), dot(tdy, tdy)), 1e-6))); }
        diffuseColor.rgb *= vAo;\n#include <alphatest_fragment>`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = palo ? mix(0.92, 0.55, uMoja) : mix(roughness, 0.5, uMoja);')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <normal_fragment_maps>', LIVIANO ? '' : '#include <normal_fragment_maps>\nvec3 nBk = relieveCorteza(normal, -vViewPosition, bk.a); if (palo) normal = nBk;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (!palo) { reflectedLight.directSpecular *= 0.3; reflectedLight.indirectSpecular *= 0.35 * vAo; reflectedLight.directDiffuse *= vec3(0.7, 0.72, 0.56);
        #if NUM_DIR_LIGHTS > 0 // hoja a contraluz: la luz la atraviesa, más en el borde de la copa que adentro
          { vec3 L = directionalLights[0].direction; float thru = pow(saturate(dot(-geometryViewDir, L)), 3.0) * 0.42 + 0.13 * saturate(0.45 - dot(normal, L));
            reflectedLight.directDiffuse += directionalLights[0].color * thru * diffuseColor.rgb * vec3(0.44, 0.54, 0.1) * vAo; }
        #endif
        }`);
  };
  if (LIVIANO) { const f = m.onBeforeCompile; m.onBeforeCompile = (sh, r) => { f(sh, r); // la copa es lo que más se pisa a sí misma: luz pareja, sin brillos ni reflejos
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', 'vec3 geometryViewDir = normalize(vViewPosition), luz = getAmbientLightIrradiance(ambientLightColor);')
      .replace('#include <lights_fragment_begin>', `
        #if NUM_HEMI_LIGHTS > 0
          luz += getHemisphereLightIrradiance(hemisphereLights[0], normal);
        #endif
        luz += getIBLIrradiance(normal);
        #if NUM_DIR_LIGHTS > 0
          { vec3 L = directionalLights[0].direction; float nl = dot(normal, L), s = 1.0;
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            if (receiveShadow) s = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
          #endif
            vec3 sol = saturate(nl) * (palo ? vec3(1.0) : vec3(0.72, 0.74, 0.58)); if (!palo) { float c = saturate(dot(-geometryViewDir, L)); sol += (c * c * c * 0.42 + 0.13 * saturate(0.45 - nl)) * PI * vec3(0.44, 0.54, 0.1) * vAo; }
            luz += directionalLights[0].color * sol * s; }
        #endif
        #if NUM_SPOT_LIGHTS > 0
          { SpotLight sp; IncidentLight il;
          #pragma unroll_loop_start
          for (int i = 0; i < NUM_SPOT_LIGHTS; i ++) { sp = spotLights[i]; getSpotLightInfo(sp, -vViewPosition, il); luz += il.color * (0.25 + 0.75 * saturate(dot(normal, il.direction))); }
          #pragma unroll_loop_end
          }
        #endif
        reflectedLight.directDiffuse = luz * RECIPROCAL_PI * diffuseColor.rgb;`)
      .replace('#include <lights_fragment_maps>', '').replace(/#include <lights_fragment_end>[\s\S]*?#endif\s*}/, '').replace('#include <aomap_fragment>', ''); }; }
  m.customProgramCacheKey = () => 'arbol'; return m;
}
function sombra(map) { const m = new THREE.MeshDepthMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide }); m.defines = { HILL_RIGID: '' }; m.onBeforeCompile = (sh) => vertice(sh); m.customProgramCacheKey = () => 'arbol-sombra'; return m; }

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _c = new THREE.Color(), _v = new THREE.Vector3(), corteza = {};

class Arboleda {
  constructor() { this.group = new THREE.Group(); this.group.name = 'arboles'; this.tipos = {}; this.lista = []; this.pos = new THREE.Vector3(1e9, 0, 0); this.sucia = true; }
  /** Texturas, materiales y geometrías de una especie: se arman la primera vez que un barrio la usa. */
  _tipo(k) {
    if (this.tipos[k]) return this.tipos[k]; const E = ESPECIES[k], map = HOJAS[E.hojas](), geo = Array.from({ length: E.n }, (_, i) => E.hacer(101 + i * 37 + k.length));
    return (this.tipos[k] = { geo, mat: material(map, (corteza[E.corteza] ??= CORTEZAS[E.corteza]())), dep: sombra(map), mallas: {}, n: 0 });
  }
  vaciar() { this.lista.length = 0; for (const t of Object.values(this.tipos)) { t.n = 0; for (const m of Object.values(t.mallas)) m.visible = false; } this.sucia = true; }
  /** Anota un árbol. ancho y alto: escala; tono 0..1: de verde a tocado por el sol. */
  plantar(especie, x, y, z, { giro = 0, ancho = 1, alto = ancho, tono = 0 } = {}) {
    const T = this._tipo(especie), i = this.lista.length, k = Math.round(x * 7) * 31 + Math.round(z * 7), a = hash(k, 1), b = hash(k, 2), E = ESPECIES[especie], v = 0.97 + 0.28 * b, w = (a - 0.45) * 0.24 + tono * 0.3; T.n++;
    this.lista.push({ T, k: especie, v: Math.floor(hash(k, 3) * E.n), x, z, lod: 2, d: 0, i, m: _m.compose(_p.set(x, y, z), _q.setFromAxisAngle(_y, giro), _s.set(ancho, alto, ancho)).clone(), c: new THREE.Color(E.tono[0] * v * (1 + w), E.tono[1] * v * (1 + w * 0.35), E.tono[2] * v * (1 - w * 0.5)) }); this.sucia = true;
  }
  /** Igual, con posición de calle: s a lo largo, lat al costado, y sobre el piso. */
  enCalle(path, especie, s, lat, y, o) { path.toWorld(s, lat, y, _v); this.plantar(especie, _v.x, _v.y, _v.z, o); }
  _malla(T, v, lod) {
    const key = v * 3 + lod; let m = T.mallas[key]; if (m && m.cupo >= T.n) return m; if (m) { this.group.remove(m); m.dispose(); }
    m = T.mallas[key] = new THREE.InstancedMesh(T.geo[v][lod], T.mat, Math.max(16, T.n)); m.cupo = Math.max(16, T.n); m.count = 0; m.setColorAt(0, _c.set(0xffffff)); m.customDepthMaterial = T.dep; m.frustumCulled = false; m.castShadow = m.receiveShadow = lod < 2; this.group.add(m); return m;
  }
  setLook(look) { AIRE.uViento.value = look.wind; AIRE.uMoja.value = look.wet; }
  /** p: jugador; ax, az: rumbo de la calle. Reparte de nuevo sólo cada unos metros. */
  update(p, ax, az, time) {
    AIRE.uTime.value = time; if (!this.sucia && this.pos.distanceToSquared(p) < PASO * PASO) return; this.sucia = false; this.pos.copy(p);
    const ver = []; for (const t of this.lista) { const dx = t.x - p.x, dz = t.z - p.z, d = (t.d = Math.hypot(dx, dz)); if (d > ALCANCE || dx * ax + dz * az < -(LIVIANO ? 55 : ATRAS)) continue; t.lod = pickLod(d, t.lod, LOD_DIST.tree); ver.push(t); }
    ver.sort((a, b) => a.d - b.d); // de cerca a lejos: lo tapado no se pinta
    for (const T of Object.values(this.tipos)) for (const m of Object.values(T.mallas)) m.count = 0;
    for (const t of ver) { const m = this._malla(t.T, t.v, t.lod); m.setMatrixAt(m.count, t.m); m.setColorAt(m.count++, t.c); }
    for (const T of Object.values(this.tipos)) for (const m of Object.values(T.mallas)) { m.visible = m.count > 0; if (m.visible) { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; } }
  }
}
export const arboleda = new Arboleda();

/** Qué se planta en cada ciudad: [especie, hasta qué azar 0..1]… */
const MEZCLA = {
  vancouver: [['abeto', 1]], sandiego: [['washi', 0.72], ['phoenix', 1]], newyork: [['platano', 1]], playapascual: [['pino', 0.72], ['eucalipto', 1]],
  cerro: [['paraiso', 0.45], ['platano', 0.78], ['tipa', 1]], lateja: [['platano', 0.5], ['paraiso', 0.86], ['tipa', 1]], pasomolino: [['platano', 0.45], ['paraiso', 0.76], ['tipa', 1]], centro: [['platano', 0.86], ['tipa', 1]],
  pasto: [['eucalipto', 0.3], ['tipa', 0.55], ['pino', 0.78], ['paraiso', 1]],
};
export const especieDe = (lugar, azar) => (MEZCLA[lugar] ?? MEZCLA.newyork).find((e) => azar < e[1])[0];
/** Escala para que cada especie tenga el porte que le corresponde donde antes iba un árbol genérico de 9,6 m. */
export const PORTE = { platano: 1, palo: 1, otonal: 1.1, pelado: 1.05, tipa: 0.92, paraiso: 1.12, eucalipto: 0.8, pino: 0.86, cipres: 1, abeto: 1, phoenix: 1, washi: 0.9 };
