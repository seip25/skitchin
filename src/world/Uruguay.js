import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT, WALK_END } from '../config.js';
import { box, cyl, merge, part, rbox, rod, tube, vertexPBR } from '../utils/geometry.js';
import { clamp, hash } from '../utils/math.js';
import { NOISE_GLSL } from './shaders/noise.glsl.js';
import { facadeMaterial } from './shaders/facade.glsl.js';
import { HILL_GLSL, relieve } from './Relieve.js';
import { calzada } from './Calzada.js';
import { CerroRambla, ramblaCerro } from './CerroRambla.js';
import { avenidaTeja, LaTeja } from './LaTeja.js';
import { foliageMaterial } from './shaders/surface.glsl.js';
import { palmTexture, canvasTexture, makeCanvas } from './ProceduralTextures.js';
import { loadModel } from '../assets/AssetLoader.js';
import { avenidaCerro, CerroAvenida, GENTE } from './CerroAvenida.js';
import { bridgeCerro, CerroPuente, dipStreets, holeFor } from './CerroPuente.js';
import cerro from '../data/cerro.json';
import lateja from '../data/lateja.json';
import pasomolino from '../data/pasomolino.json';
import centro from '../data/centro.json';
import playapascual from '../data/playapascual.json';

/**
 * Barrios reales. Cada .json lo genera tools/uruguay.py a partir de datos abiertos:
 *   calles, esquinas, semáforos, agua y árboles: © colaboradores de OpenStreetMap, vía Overture Maps (ODbL)
 *   contornos de edificios: OpenStreetMap, Microsoft y Google Open Buildings, vía Overture Maps (ODbL)
 *   alturas: Google Open Buildings 2.5D Temporal (CC BY 4.0)
 * La mención en el menú es obligatoria: no la quites si publicas el juego.
 */
export const DATA = { playapascual, cerro, lateja, pasomolino, centro };

const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), i16 = (b) => new Int16Array(bytes(b).buffer);
const cache = {};
/** Decodifica un barrio una sola vez. */
export function realStage(id) {
  if (cache[id]) return cache[id]; const d = DATA[id], v = new DataView(bytes(d.b).buffer), buildings = [], sdiv = d.sdiv || 10;
  for (let o = 0; o < v.byteLength; o += 10) buildings.push({ s: v.getUint16(o, true) / sdiv - 300, lat: v.getInt16(o + 2, true) / 20, h: v.getUint16(o + 4, true) / 10, w: v.getUint8(o + 6) / 2, d: v.getUint8(o + 7) / 2, yaw: (v.getInt8(o + 8) / 127) * (Math.PI / 2) });
  const raw = i16(d.st), streets = []; for (let o = 0; o < raw.length;) { const n = raw[o], half = raw[o + 1] / 10, p = []; for (let i = 0; i < n; i++) p.push([raw[o + 2 + i * 2] / 5, raw[o + 3 + i * 2] / 5]); streets.push({ half, p }); o += 2 + n * 2; }
  const R = { heads: Float32Array.from(i16(d.h), (x) => x / 5000), buildings, streets, floors: d.f.map(([k, b]) => { const a = i16(b), p = []; for (let i = 0; i < a.length; i += 2) p.push(new THREE.Vector2(a[i] / 2.5, a[i + 1] / 2.5)); return { kind: k, p }; }), crossings: d.c, names: d.n, treeFirst: d.t[0], trees: i16(d.t[1]), tanks: d.k, marks: d.m };
  if (id === 'cerro') { bridgeCerro(R); avenidaCerro(R); ramblaCerro(R); } // puente sobre los Accesos, avenida, Grecia y la rambla
  if (id === 'lateja') avenidaTeja(R);
  return (cache[id] = R);
}

const MAXB = 6400, MAXT = 1800, MAXP = 260, MAXR = 1600, _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const FLOOR = { a: [0xc4a774, 0.96], v: [0x46662c, 0.94] };
const ROOF_COLORS = [0x8e422e, 0x7c3827, 0x6f7479, 0x565b61, 0x9b5a3c, 0x45494e];
const ROOF_STAGES = new Set(['playapascual', 'cerro', 'lateja', 'ciudadplata', 'pasomolino']);

/** Edificios, bocacalles, agua, playas e hitos del barrio elegido. Todo es estático: se arma una vez al cargar. */
export class RealCity {
  constructor(scene, path, env) {
    this.path = path; this.env = env; this.group = new THREE.Group(); this.group.visible = false; scene.add(this.group); this.temp = []; this.shop = { value: 0.3 };
    this.blocks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), facadeMaterial({ real: true, uniforms: { ...env.facadeUniforms, uLitGain: { value: 1.1 }, uShopP: this.shop } }), MAXB);
    this.blocks.receiveShadow = true; (this.blocks.material.defines ??= {}).HILL_LEVEL = '';
    loadModel('bldg_uy').then((g) => {
      if (!g) return;
      let geo = null; g.scene.traverse((o) => { if (o.isMesh && !geo) geo = o.geometry; });
      if (geo) this.blocks.geometry = geo;
    });
    this.tanksOnRoof = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.68, 1.35, 12).translate(0, 0.95, 0), new THREE.MeshStandardMaterial({ roughness: 0.6 }), MAXT);
    this.roofs = new THREE.InstancedMesh(new THREE.ConeGeometry(0.75, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.08 }), MAXR);
    this.roofs.castShadow = this.roofs.receiveShadow = true; (this.roofs.material.defines ??= {}).HILL_RIGID = ''; this.roofs.customDepthMaterial = new THREE.MeshDepthMaterial(); this.roofs.customDepthMaterial.defines = { HILL_RIGID: '' };
    this.coastGLB = { lifeguard: null, boat: null, parador: null };
    this.coastProps = [];
    loadModel('roof_gable').then((g) => {
      if (!g) return;
      let geo = null; g.scene.traverse((o) => { if (o.isMesh && !geo) geo = o.geometry; });
      if (geo) { this.roofs.geometry = geo; this.roofs.material.vertexColors = !!geo.attributes.color; this.roofs.material.needsUpdate = true; }
    });
    for (const k of ['lifeguard', 'boat', 'parador']) loadModel(k).then((g) => {
      if (!g) return;
      this.coastGLB[k] = g;
      if (this.currentStage && (this.currentStage.id === 'playapascual' || this.currentStage.id === 'cerro')) this._placeCoast(this.currentStage);
    });
    const pm = phoenixPalm();
    this.palmLeaves = new THREE.InstancedMesh(pm.leaves, foliageMaterial(palmTexture()), MAXP);
    this.palmTrunks = new THREE.InstancedMesh(pm.trunk, vertexPBR(), MAXP);
    for (const m of [this.blocks, this.tanksOnRoof, this.roofs, this.palmLeaves, this.palmTrunks]) { m.frustumCulled = false; this.group.add(m); }
    this.palmLeaves.count = this.palmTrunks.count = 0;
    this.time = { value: 0 }; this.wet = { value: 0 }; this.night = { value: 0 }; this.hole = { value: new THREE.Vector4() }; this.holeHalf = { value: new THREE.Vector2() };
    this.asphalt = this._asphalt();
    this.floor = this._floorMat();
    this.plain = new THREE.Mesh(new THREE.CircleGeometry(4200, 48).rotateX(-Math.PI / 2), this._plainMat()); this.plain.position.y = -0.05; this.plain.layers.set(LAYER_NO_REFLECT); this.group.add(this.plain);
    this.time = { value: 0 }; this.wet = { value: 0 }; this.night = { value: 0 };
    this.horizonCol = { value: new THREE.Color(0x9ab0c4) };
    this.water = this._water(); this.pbr = vertexPBR(); this.puente = new CerroPuente(this); this.avenida = new CerroAvenida(this); this.rambla = new CerroRambla(this); this.teja = new LaTeja(this);
    this.farU = { uSun: env.mtnUniforms.uSun, uSunCol: env.mtnUniforms.uSunCol, uHaze: env.mtnUniforms.uHaze, uHazeAmt: env.hazeAmt, uFlash: env.mtnUniforms.uFlash, uNight: this.night };
    this.far = new THREE.ShaderMaterial({ // hitos lejanos: calima propia para que El Cerro y el Palacio Legislativo se vean desde la largada
      side: THREE.DoubleSide, uniforms: this.farU,
      vertexShader: HILL_GLSL + 'attribute vec3 color; attribute vec3 aMat; varying vec3 vC, vN; varying float vD, vG, vY; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); w.y += hillDy(w.xz); vC = color; vG = aMat.z; vN = normalize(mat3(modelMatrix) * normal); vY = w.y; vec4 v = viewMatrix * w; vD = -v.z; gl_Position = projectionMatrix * v; }',
      fragmentShader: 'varying vec3 vC, vN; varying float vD, vG, vY; uniform vec3 uSun, uSunCol, uHaze; uniform float uHazeAmt, uFlash, uNight; void main(){ float ndl = max(dot(vN, uSun), 0.0); vec3 c = vC * (uSunCol * ndl * 0.62 + uHaze * (0.52 + 0.48 * max(vN.y, 0.0))) + vC * vG * (0.35 + 1.15 * uNight); float hz = (1.0 - exp(-vD * 0.00022)) * (0.72 + 0.28 * exp(-max(vY, 0.0) / 75.0)) + 0.05; c = mix(c, uHaze * (1.0 + uFlash), clamp(hz * uHazeAmt, 0.0, 0.88)); gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' });
  }
  _asphalt() {
    const m = new THREE.MeshStandardMaterial({ color: 0x333537, roughness: 0.86, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWet = this.wet;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW; uniform float uWet;\n${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float g = snoise(vW * 2.2) * 0.08 + snoise(vW * 0.16) * 0.07;
          diffuseColor.rgb *= (0.94 + g) * mix(1.15, 0.56, uWet);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.88, 0.22 + 0.25 * max(0.0, snoise(vW * 0.22)), uWet);');
    };
    m.customProgramCacheKey = () => 'uy-asphalt';
    return m;
  }
  _floorMat() { // parques/plazas con césped variado y playas con ondas de arena
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWet = this.wet;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW; uniform float uWet;\n${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float isSand = step(diffuseColor.g, diffuseColor.r);
          float macro = snoise(vW * 0.035), med = snoise(vW * 0.24), fine = snoise(vW * 1.8);
          float sandRip = sin(vW.x * 0.7 + vW.y * 0.4 + snoise(vW * 0.12) * 3.0) * 0.04;
          vec3 grassCol = diffuseColor.rgb * (0.86 + macro * 0.16 + med * 0.10 + fine * 0.05) + vec3(0.03, 0.04, -0.01) * max(0.0, macro);
          vec3 sandCol = diffuseColor.rgb * (0.92 + macro * 0.09 + sandRip + fine * 0.04);
          diffuseColor.rgb = mix(grassCol, sandCol, isSand) * mix(1.06, 0.74, uWet);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.95, 0.72, uWet);');
    };
    m.customProgramCacheKey = () => 'uy-floor';
    return m;
  }
  _plainMat() { // base del terreno bajo los barrios: evita un plano liso uniforme. uHole recorta donde hay un terreno propio
    const m = new THREE.MeshStandardMaterial({ color: 0x4b4f45, roughness: 0.96, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWet = this.wet; sh.uniforms.uHole = this.hole; sh.uniforms.uHoleHalf = this.holeHalf;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW; uniform float uWet; uniform vec4 uHole; uniform vec2 uHoleHalf;\n${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 hd = vW - uHole.xy; if (abs(dot(hd, uHole.zw)) < uHoleHalf.x && abs(dot(hd, vec2(uHole.w, -uHole.z))) < uHoleHalf.y) discard;
          float n = snoise(vW * 0.025) * 0.12 + snoise(vW * 0.22) * 0.08 + snoise(vW * 1.4) * 0.04;
          diffuseColor.rgb *= (0.92 + n) * mix(1.06, 0.72, uWet);`);
    };
    m.customProgramCacheKey = () => 'uy-plain';
    return m;
  }
  _water() { // el Río de la Plata: ámbar-marrón rioplatense con oleaje multicapa, Fresnel de cielo y destello solar/lunar
    const m = new THREE.MeshStandardMaterial({ color: 0x625039, roughness: 0.09, metalness: 0.14, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.time;
      sh.uniforms.uHorizon = this.horizonCol;
      sh.uniforms.uSunDirW = this.env.mtnUniforms.uSun;
      sh.uniforms.uSunColW = this.env.mtnUniforms.uSunCol;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; varying vec3 vWPos;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vW = vWPos.xz; vWPos.y += hillDy(vW);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW; varying vec3 vWPos; uniform float uTime; uniform vec3 uHorizon, uSunDirW, uSunColW;\n${NOISE_GLSL}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float wf = exp(-length(vViewPosition) * 0.0028);
          vec2 wq = vec2(
            snoise(vW * 0.14 + vec2(uTime * 0.22, uTime * 0.14)) * 0.9 + snoise(vW * 0.42 - vec2(uTime * 0.38, -uTime * 0.24)) * 0.65 + snoise(vW * 1.15 + uTime * 0.6) * 0.35,
            snoise(vW * 0.13 + vec2(40.0, -uTime * 0.26)) * 0.9 + snoise(vW * 0.39 + vec2(-uTime * 0.31, uTime * 0.34)) * 0.65 + snoise(vW * 1.08 - uTime * 0.55) * 0.35
          );
          float swell = snoise(vW * 0.045 + vec2(uTime * 0.08, -uTime * 0.05));
          float chop = snoise(vW * 0.24 - vec2(uTime * 0.22, uTime * 0.16));
          vec3 baseWater = mix(vec3(0.22, 0.18, 0.12), vec3(0.39, 0.32, 0.21), 0.5 + 0.35 * swell + 0.15 * chop);
          float crest = smoothstep(0.74, 0.92, chop * 0.65 + snoise(vW * 0.75 + uTime * 0.4) * 0.45);
          baseWater = mix(baseWater, vec3(0.78, 0.75, 0.69), crest * 0.30);
          vec3 vd = normalize(cameraPosition - vWPos);
          float fres = pow(1.0 - max(vd.y, 0.0), 3.2);
          diffuseColor.rgb = mix(baseWater, uHorizon * 0.85, fres * 0.62);`)
        .replace('#include <normal_fragment_maps>', `
          normal = normalize(normal + (viewMatrix * vec4(wq.x, 0.0, wq.y, 0.0)).xyz * 0.12 * (0.25 + 0.75 * wf));`)
        .replace('#include <emissivemap_fragment>', `
          vec3 rDir = reflect(-normalize(cameraPosition - vWPos), normalize(vec3(wq.x * 0.14, 1.0, wq.y * 0.14)));
          float glint = pow(max(dot(rDir, normalize(uSunDirW)), 0.0), 90.0);
          totalEmissiveRadiance += uSunColW * glint * 0.85;`);
    };
    m.customProgramCacheKey = () => 'uy-water-v2';
    return m;
  }

  _add(geo, mat, { cast = false, layer } = {}) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.frustumCulled = false; if (layer !== undefined) m.layers.set(layer); this.group.add(m); this.temp.push(m); return m; }
  _block(i, x, y, z, yaw, w, h, d) { this.blocks.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0)), _s.set(w, h, d))); }

  setStage(stage) {
    for (const m of this.temp) { this.group.remove(m); m.geometry.dispose(); if (m.isInstancedMesh) m.dispose(); } this.temp = [];
    for (const p of this.coastProps) { this.group.remove(p); if (!p.userData.isCoast) p.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== this.pbr) { o.material.map?.dispose(); o.material.dispose(); } } }); } this.coastProps = [];
    this.lighthouseBeam = null; this.currentStage = stage;
    this.group.visible = !!stage.real; if (!stage.real) return;
    const R = realStage(stage.id), P = this.path, dip = R.dip ?? (() => 0); this.puente.on = !!R.dip; this.holeHalf.value.set(0, 0);
    this.plain.visible = !relieve.on;
    if (relieve.on) for (const g of relieve.terrain()) { const m = this._add(g, this.plain.material, { layer: LAYER_NO_REFLECT }); m.frustumCulled = m.receiveShadow = true; }
    if (R.dip) { const h = holeFor(P, R.turn); this.hole.value.copy(h.center); this.holeHalf.value.copy(h.half); }
    this.shop.value = stage.shops; this.plain.material.color.set(stage.ground ?? 0x4b4f45);
    let n = 0, t = 0, rc = 0; const wantRoofs = ROOF_STAGES.has(stage.id);
    for (const [i, b] of R.buildings.entries()) {
      if (n > MAXB - 60) break; P.toWorld(b.s, b.lat, 0, _p); const yaw = -P.heading(b.s) - b.yaw, x = _p.x, z = _p.z, y0 = -dip(b.s, b.lat), hb = relieve.at(x, z); this._block(n++, x, y0, z, yaw, b.w, b.h, b.d);
      if (wantRoofs && rc < MAXR && b.h < 6.8 && b.w >= 4 && b.w <= 18 && b.d >= 4 && b.d <= 18 && hash(i, 44) < 0.68) {
        const rh = 1.45 + hash(i, 45) * 1.35;
        this.roofs.setMatrixAt(rc, _m.compose(_p.set(x, y0 + b.h - 0.05, z), _q.setFromEuler(_e.set(0, yaw + (b.w > b.d ? Math.PI / 2 : 0), 0)), _s.set(b.w > b.d ? b.d : b.w, rh, b.w > b.d ? b.w : b.d)));
        this.roofs.setColorAt(rc++, _c.set(ROOF_COLORS[Math.floor(hash(i, 46) * ROOF_COLORS.length)]));
      } else if (Math.abs(b.lat) < 48 && b.h < 16 && b.w > 5 && b.d > 5 && t < MAXT && hash(i, 91) < 0.34) { // tanque de agua en la azotea
        const k = 0.8 + hash(i, 92) * 0.35, u = (hash(i, 93) - 0.5) * (b.w - 3), v = (hash(i, 94) - 0.5) * (b.d - 3), c = Math.cos(yaw), q = Math.sin(yaw); this.tanksOnRoof.setMatrixAt(t, _m.compose(_p.set(x + u * c + v * q, y0 + b.h + hb - relieve.at(x + u * c + v * q, z - u * q + v * c), z - u * q + v * c), _q.identity(), _s.setScalar(k))); this.tanksOnRoof.setColorAt(t++, _c.set(hash(i, 95) < 0.55 ? 0x9a968c : hash(i, 95) < 0.8 ? 0x3d6ea3 : 0x2a2c2e));
      }
    }
    n = this._landmarks(R, n, stage); this.blocks.count = n; this.blocks.instanceMatrix.needsUpdate = true;
    this.tanksOnRoof.count = t; this.tanksOnRoof.instanceMatrix.needsUpdate = true; if (this.tanksOnRoof.instanceColor) this.tanksOnRoof.instanceColor.needsUpdate = true;
    this.roofs.count = rc; this.roofs.instanceMatrix.needsUpdate = true; if (this.roofs.instanceColor) this.roofs.instanceColor.needsUpdate = true;
    this._streets(R, stage); this._floors(R); this._industry(R); this._palms(R, stage); this._furniture(R, stage); this._rambla(stage);
    this._extraLandmarks(stage); this._placeCoast(stage);
    this.people = R.avenida ? GENTE : null; this.avenida.on = !!R.avenida; this.avenida.shown = undefined;
    if (R.dip) this.puente.build(R);
    if (R.avenida) { this.avenida.build(R); if (this.look) this.avenida.setLook(this.look); }
    this.rambla.on = stage.id === 'cerro'; this.teja.on = stage.id === 'lateja';
    for (const z of [this.rambla, this.teja]) if (z.on) { z.build(R); this.people = [...(this.people ?? []), ...z.people]; if (this.look) z.setLook(this.look); }
  }

  /** Bocacalles: cintas de asfalto que siguen la calle real, y su paso a través de la acera. */
  _streets(R) {
    const pos = [], nor = [], idx = [], strip = (L, y, ys) => { const o = pos.length / 3; for (const [i, [ax, az, bx, bz]] of L.entries()) { const h = y + (ys ? ys[i] : 0); pos.push(ax, h, az, bx, h, bz); nor.push(0, 1, 0, 0, 1, 0); } for (let i = 0; i < L.length - 1; i++) { const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
    const fine = (p, ys) => { // más vértices donde la calle tiene que seguir una pendiente
      const q = [], y = []; for (let i = 0; i < p.length; i++) { const a = p[Math.max(0, i - 1)], b = p[i], n = i ? Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 7)) : 1; for (let k = 1; k <= n; k++) { const t = k / n; q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); if (ys) y.push(ys[Math.max(0, i - 1)] * (1 - t) + ys[i] * t); } } return [q, ys && y]; };
    this._reach(R); const low = R.dip && dipStreets(this.path, R.streets, R.turn); this.lowland = low?.inside;
    for (const { half, p: p0, y: y0 } of low ? low.streets : R.streets) { const [p, ys] = relieve.on ? fine(p0, y0) : [p0, y0]; strip(p.map(([x, z], i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * half, nz = (dx / l) * half; return [x - nx, z - nz, x + nx, z + nz]; }), CURB_H + 0.008, ys); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); this._add(g, this.asphalt, { layer: LAYER_NO_REFLECT }).receiveShadow = true;
  }
  /** Las bocacalles se trazaron hasta la calzada ancha: se alargan hasta el cordón de este barrio. */
  _reach(R) {
    if (R.reached) return; R.reached = true; const P = this.path, axis = []; for (let s = -196; s < 5200; s += 6) { P.toWorld(s, 0, 0, _p); const h = P.heading(s); axis.push([s, _p.x, _p.z, Math.cos(h), Math.sin(h)]); }
    for (const t of R.streets) for (const end of [0, 1]) {
      const p = t.p, q = end ? p[p.length - 1] : p[0]; let b = 1e9, r = null; for (const a of axis) { const d = (a[1] - q[0]) ** 2 + (a[2] - q[1]) ** 2; if (d < b) { b = d; r = a; } }
      const dx = q[0] - r[1], dz = q[1] - r[2], lat = dx * r[3] + dz * r[4], a = Math.abs(lat), go = a - calzada.half(r[0]) + 0.2; if (a > 13 || a < 6 || Math.sqrt(b) > a + 4 || go < 0.3) continue;
      const o = end ? p[p.length - 2] : p[1], ux = q[0] - o[0], uz = q[1] - o[1], l = Math.hypot(ux, uz) || 1, k = Math.sign(lat), nx = -r[3] * k, nz = -r[4] * k, c = (ux * nx + uz * nz) / l; if (c < 0.2) continue; // corre a lo largo de la avenida
      const m = go / Math.max(c, 0.5), e = [q[0] + (ux / l) * m, q[1] + (uz / l) * m]; end ? p.push(e) : p.unshift(e);
    }
  }
  _floors(R) {
    const land = { p: [], c: [], i: [] }, wat = { p: [], i: [] };
    for (const { kind, p } of R.floors) { if (kind !== 'w' && this.lowland?.(p[0].x, p[0].y)) continue; const T = kind === 'w' ? wat : land, o = T.p.length / 3, y = kind === 'w' ? 0.015 : 0.055, tri = THREE.ShapeUtils.triangulateShape(p, []); for (const v of p) { T.p.push(v.x, y, v.y); if (T.c) { _c.set(FLOOR[kind][0]).toArray(T.c, T.c.length); } } T.i.push(...relieve.refine(T.p, tri.flatMap((f) => [o + f[0], o + f[1], o + f[2]]), 11, T.c)); }
    for (const [T, mat] of [[land, this.floor], [wat, this.water]]) { if (!T.i.length) continue; const g = new THREE.BufferGeometry(), n = T.p.length / 3; g.setAttribute('position', new THREE.Float32BufferAttribute(T.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3)); if (T.c) g.setAttribute('color', new THREE.Float32BufferAttribute(T.c, 3)); g.setIndex(T.i); this._add(g, mat, { layer: LAYER_NO_REFLECT }); }
  }
  /** Tanques de combustible de ANCAP en su sitio real y la antorcha de la refinería de La Teja. */
  _industry(R) {
    const T = R.tanks.filter((k) => k[0] === 's'), parts = [];
    for (const [, x, z, r] of T) {
      parts.push(cyl(r, r, 13, 20, { color: 0xc9cdc8, pos: [x, 6.5, z] }), cyl(r * 1.02, r * 1.02, 0.7, 20, { color: 0x5c646b, pos: [x, 13.1, z] }));
    }
    for (const [k, x, z] of R.tanks) if (k !== 's') {
      parts.push(cyl(0.55, 1.5, 26, 8, { color: 0xc9cfd4, pos: [x, 13, z] }), cyl(0.45, 0.55, 22, 8, { color: 0xc4372d, pos: [x, 37, z] }));
    }
    if (T.length > 20) {
      const x = T.reduce((a, k) => a + k[1], 0) / T.length, z = T.reduce((a, k) => a + k[2], 0) / T.length;
      for (const [dx, h, col] of [[0, 78, 0x868c90], [34, 54, 0xcac6be], [58, 64, 0xbfa99a]]) {
        parts.push(cyl(1.2, 2.5, h, 10, { color: col, pos: [x + dx, h / 2, z + dx * 0.4] }));
        if (dx > 0) parts.push(cyl(1.4, 1.6, 12, 10, { color: 0xc4372d, pos: [x + dx, h - 8, z + dx * 0.4] }));
      }
      // Antorcha encendida de la refinería de La Teja
      parts.push(
        part(new THREE.ConeGeometry(3.4, 14, 8), { color: 0xff7a18, glow: 5.5, pos: [x, 84, z] }),
        part(new THREE.SphereGeometry(2.6, 10, 8), { color: 0xffcc44, glow: 6.5, pos: [x, 80, z] }),
      );
    }
    if (parts.length) this._add(merge(parts), this.far, {});
  }

  _landmarks(R, n, stage) {
    const M = R.marks, stone = { color: 0xcab593, rough: 0.72 }, trim = { color: 0xdfd0b4, rough: 0.65 }, dome = { color: 0x5c6e60, rough: 0.52, metal: 0.22 };
    const put = (m, parts, mat, cast) => { const o = this._add(merge(parts), mat, { cast }); o.position.set(m[0], 0, m[1]); o.rotation.y = -(m[6] ?? 0); return o; };
    const near = (m) => m && m[2] > -260 && m[2] < stage.length + 700 && Math.abs(m[3]) < 260;

    // --- Plaza Independencia: Monumento y Mausoleo a Artigas (centro exacto entre los 4 canteros reales)
    if (stage.id === 'centro' || stage.id === 'ciudadvieja') {
      const gran = { color: 0x3b3d40, rough: 0.52 }, pink = { color: 0x9c7b6c, rough: 0.58 }, bronze = { color: 0x2f3b34, rough: 0.36, metal: 0.72 };
      const art = [
        box(22, 0.35, 22, { color: 0x706e6a, rough: 0.78, pos: [0, 0.17, 0] }),
        box(16, 0.55, 16, { ...gran, pos: [0, 0.55, 0] }),
        box(7.4, 1.3, 9.2, { ...gran, pos: [0, 1.45, 0] }),
        box(4.8, 7.2, 6.2, { ...pink, pos: [0, 5.7, 0] }),
        box(5.3, 0.55, 6.7, { ...bronze, pos: [0, 9.4, 0] }),
        box(3.8, 1.1, 5.0, { ...pink, pos: [0, 10.2, 0] }),
        rbox(1.15, 1.35, 3.2, 0.3, { ...bronze, pos: [0, 12.6, 0] }),
        rod([0, 12.9, -1.25], [0, 14.1, -1.95], 0.32, bronze),
        rbox(0.55, 0.55, 0.95, 0.16, { ...bronze, pos: [0, 14.2, -2.25], rot: [0.35, 0, 0] }),
        ...[[-0.38, -1.1], [0.38, -1.1], [-0.38, 1.1], [0.38, 1.1]].map(([lx, lz]) => cyl(0.14, 0.12, 1.75, 8, { ...bronze, pos: [lx, 11.45, lz] })),
        cyl(0.38, 0.44, 1.85, 10, { ...bronze, pos: [0, 14.15, 0.1] }),
        part(new THREE.SphereGeometry(0.32, 10, 8), { ...bronze, pos: [0, 15.35, 0.05] }),
        cyl(0.52, 0.52, 0.09, 10, { ...bronze, pos: [0, 15.52, 0.05] }),
        ...[[-6.5, -6.5], [6.5, -6.5], [-6.5, 6.5], [6.5, 6.5]].map(([ux, uz]) => box(0.65, 0.16, 0.65, { color: 0xffd28a, glow: 2.2, pos: [ux, 0.9, uz] })),
      ];
      put(stage.id === 'centro' ? [45.5, -49.75, 0, 0, 0, 0, -0.32] : [-263.56, 298.71, 0, 0, 0, 0, 1.25], art, this.pbr, true);
    }

    // --- Palacio Salvo: cuerpo ecléctico, pilastras, torre de esquina, cúpulas de cobre patinado y faro iluminado
    const salvo = M['Palacio Salvo'];
    if (near(salvo)) {
      const [x, z, , , w, d, a] = salvo, c = Math.cos(a), q = Math.sin(a), at = (u, v) => [x + u * c - v * q, z + u * q + v * c], B = (u, v, y, bw, h, bd) => { const [X, Z] = at(u, v); this._block(n++, X, y, Z, -a, bw, h, bd); }, P = [];
      B(0, 0, 0, w, 42, d); B(0, 0, 41, w * 0.86, 9, d * 0.82);
      const tw = 17.5, side = [-1, 1].map((k) => [k, Math.hypot(...at(k * (w / 2 - tw / 2), 0).map((e, i) => e - this.path.toWorld(20, 0, 0, new THREE.Vector3()).toArray()[i * 2]))]).sort((e, f) => e[1] - f[1])[0][0], tu = side * (w / 2 - tw / 2);
      B(tu, 0, 41, tw, 34, tw);
      const turret = (u, v, y, r, h, lit = false) => P.push(
        cyl(r, r * 1.04, h, 14, { ...stone, pos: [u, y + h / 2, v] }),
        cyl(r * 1.22, r * 1.22, 0.85, 14, { ...trim, pos: [u, y + h, v] }),
        ...(lit ? [cyl(r * 0.82, r * 0.82, 2.6, 12, { color: 0xffd58a, glow: 2.4, pos: [u, y + h - 1.5, v] })] : []),
        part(new THREE.SphereGeometry(r * 1.08, 14, 8, 0, 6.3, 0, 1.6), { ...dome, scale: [1, 1.55, 1], pos: [u, y + h, v] }),
        cyl(0.08, 0.26, r * 1.9, 6, { ...dome, pos: [u, y + h + r * 2.35, v] }),
      );
      for (const i of [-1, 1]) for (const j of [-1, 1]) {
        turret(tu + (i * tw) / 2, (j * tw) / 2, 58, 2.35, 17);
        turret((i * w) / 2 - i * 1.8, (j * d) / 2 - j * 1.8, 38, 2.7, 13.5);
      }
      turret(tu, 0, 74, 6.4, 9.5, true);
      turret(tu, 0, 87, 3.3, 6.5, true);
      for (const y of [8, 18, 30, 41.5, 49.5]) P.push(box(w + 1.4, 0.85, d + 1.4, { ...trim, pos: [0, y, 0] }));
      for (const y of [55, 66, 74.5]) P.push(box(tw + 1.1, 0.7, tw + 1.1, { ...trim, pos: [tu, y, 0] }));
      put(salvo, P, this.pbr);
    }

    // --- Obelisco a los Constituyentes: granito rosado, fuente circular con agua, 3 estatuas de bronce e iluminación rasante
    const ob = M.Obelisco;
    if (near(ob)) {
      const g = { color: 0xc29e8a, rough: 0.52 }, bz = { color: 0x3a5248, rough: 0.36, metal: 0.68 };
      const P = [
        cyl(1.45, 2.8, 39, 3, { ...g, pos: [0, 21.5, 0] }),
        part(new THREE.ConeGeometry(1.45, 3.4, 3), { ...g, pos: [0, 42.7, 0] }),
        cyl(5.2, 5.9, 2.5, 6, { ...g, pos: [0, 1.25, 0] }),
        cyl(12.2, 12.6, 0.9, 28, { color: 0x99958e, rough: 0.72, pos: [0, 0.45, 0] }),
        cyl(11.3, 11.3, 0.14, 28, { color: 0x35586c, rough: 0.14, metal: 0.2, pos: [0, 0.88, 0] }),
      ];
      for (const k of [0, 1, 2]) {
        const a = (k * Math.PI * 2) / 3;
        P.push(
          cyl(0.48, 0.85, 4.9, 10, { ...bz, pos: [Math.sin(a) * 4.8, 4.8, Math.cos(a) * 4.8] }),
          part(new THREE.SphereGeometry(0.5, 12, 10), { ...bz, pos: [Math.sin(a) * 4.8, 7.6, Math.cos(a) * 4.8] }),
          box(0.8, 0.25, 0.8, { color: 0xffd796, glow: 2.6, pos: [Math.sin(a + 1.05) * 6.4, 1.05, Math.cos(a + 1.05) * 6.4] }),
        );
      }
      put(ob, P, this.pbr);
    }

    // --- Palacio Legislativo: mármol clásico, escalinatas, columnatas, frontones y linterna iluminada (siempre con calima propia para verse desde Paso Molino)
    const pl = M['Palacio Legislativo'];
    if (pl && Math.abs(pl[3]) < 2400) {
      const c = { color: 0xded3be, rough: 0.56 }, cr = { color: 0xf0e8d6, rough: 0.5 }, dk = { color: 0x4b443b, rough: 0.82 }, w = pl[4], d = pl[5];
      const P = [
        box(w + 12, 2.2, d + 12, { color: 0x9d9486, rough: 0.75, pos: [0, 1.1, 0] }),
        box(w + 6, 3.2, d + 6, { ...c, pos: [0, 3.2, 0] }),
        box(w - 8, 22, d - 8, { ...dk, pos: [0, 15, 0] }),
        box(w, 4.5, d, { ...c, pos: [0, 6.2, 0] }),
        box(w + 2, 4.2, d + 2, { ...cr, pos: [0, 25.5, 0] }),
        box(w * 0.54, 4.5, d * 0.62, { ...c, pos: [0, 29.8, 0] }),
      ];
      for (const [len, off, r] of [[w, d / 2 - 1.8, 0], [w, 1.8 - d / 2, 0], [d, w / 2 - 1.8, 1], [d, 1.8 - w / 2, 1]]) {
        for (let i = 0; i <= 14; i++) { const u = (i / 14 - 0.5) * (len - 6); P.push(cyl(0.98, 1.12, 16, 10, { ...cr, pos: r ? [off, 16, u] : [u, 16, off] })); }
        // Frontón triangular sobre cada pórtico
        P.push(part(new THREE.ConeGeometry(len * 0.24, 6.2, 3), { ...cr, scale: [1, 1, 0.28], rot: [0, r ? Math.PI / 2 : 0, 0], pos: r ? [off * 1.02, 30.2, 0] : [0, 30.2, off * 1.02] }));
      }
      P.push(
        box(22, 14, 22, { ...cr, pos: [0, 37, 0] }),
        box(16, 8.5, 16, { ...dk, pos: [0, 47.5, 0] }),
        box(14.6, 6.4, 14.6, { color: 0xffd78e, glow: 2.0, pos: [0, 47.2, 0] }), // linterna cálida de noche
        box(19, 1.8, 19, { ...cr, pos: [0, 52.5, 0] }),
        part(new THREE.ConeGeometry(11.5, 6.5, 4), { color: 0x627366, rot: [0, Math.PI / 4, 0], pos: [0, 56.5, 0] }),
      );
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if (i || j) P.push(cyl(0.75, 0.85, 9, 8, { ...cr, pos: [i * 8.2, 47.5, j * 8.2] }));
      put(pl, P, this.far);
    }

    // --- Torre de las Telecomunicaciones (Antel): vela de vidrio celeste-acero de 158 m + baliza aérea
    const an = M['Edificio Joaquín Torres García'];
    if (an && Math.abs(an[3]) < 3200) {
      const s = new THREE.Shape([[-19, 0], [19, 0], [19, 60], [15, 110], [4, 150], [-2, 158], [-14, 128], [-19, 80]].map(([x, y]) => new THREE.Vector2(x, y)));
      const P = [
        part(new THREE.ExtrudeGeometry(s, { depth: 24, bevelEnabled: false }), { color: 0x527a96, rough: 0.16, pos: [0, 0, -12] }),
        box(5.5, 130, 27.5, { color: 0xdedcd4, pos: [-19, 65, 0] }),
        box(2.8, 12, 25.4, { color: 0x9edbff, glow: 1.8, pos: [-1, 144, 0] }),
      ];
      for (let y = 8; y < 146; y += 8) P.push(box(37 - Math.max(0, y - 60) * 0.26, 0.9, 24.8, { color: 0xb7ccd8, pos: [Math.max(0, y - 90) * -0.05, y, 0] }));
      P.push(
        cyl(0.32, 0.68, 22, 6, { color: 0xd0d4d8, pos: [-3, 168, 0] }),
        part(new THREE.SphereGeometry(1.4, 8, 8), { color: 0xff2818, glow: 6, pos: [-3, 179.5, 0] }),
      );
      put(an, P, this.far);
    }

    // --- El Cerro de Montevideo con la Fortaleza General Artigas (baluartes en estrella) y su Faro
    // Ajusta el radio de la falda en cada dirección para rodear todo el Cerro por Grecia, Rambla Gurvich, Harretche y Cibils sin cruzar la calzada.
    const f = M['Fortaleza General Artigas'];
    if (f && Math.abs(f[3]) < 3600) {
      const N = 72, K = 28, pos = [], col = [], mat = [], roadPts = [];
      for (let s = -200; s <= stage.length + 620; s += 18) { this.path.toWorld(s, 0, 0, _p); roadPts.push([_p.x, _p.z]); }
      let Rmax = Array.from({ length: N }, (_, i) => {
        const a = (i / N) * 6.2832, ux = Math.cos(a), uz = Math.sin(a);
        let lim = 860 * (1 + 0.15 * Math.sin(a * 3 + 1) + 0.08 * Math.sin(a * 7));
        for (let q = 0; q < roadPts.length; q++) {
          const dx = roadPts[q][0] - f[0], dz = roadPts[q][1] - f[1], proj = dx * ux + dz * uz;
          if (proj > 60 && proj - 44 < lim && Math.abs(-dx * uz + dz * ux) < 130) lim = Math.max(200, proj - 44);
        }
        return lim;
      });
      for (let pass = 0; pass < 4; pass++) Rmax = Rmax.map((v, i) => Rmax[(i + N - 1) % N] * 0.25 + v * 0.5 + Rmax[(i + 1) % N] * 0.25);
      const H = (r) => 205 * Math.pow(Math.max(0, 1 - r), 1.32);
      const v = (i, j) => {
        const r = j / K, ii = i % N, a = (ii / N) * 6.2832, R0 = Rmax[ii] * r;
        return [Math.cos(a) * R0, H(r) + Math.sin(a * 9 + j) * 1.8 * r * (1 - r) * 4 - 1, Math.sin(a) * R0];
      };
      for (let i = 0; i < N; i++) for (let j = 0; j < K; j++) {
        const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1);
        for (const t of [[a, b, c], [b, d, c]]) for (const q of t) {
          pos.push(...q);
          const g = hash(i * 31 + j, 7) * 0.06, rh = hash(i * 7 + j * 13, 9);
          // Base con caserío del Cerro (terracota/crema), laderas verdes y cumbre rocosa-dorada
          const hex = j > K * 0.60 && rh < 0.58 ? (rh < 0.2 ? 0xa86f54 : rh < 0.4 ? 0xb5ab9a : 0x867d6f) : j < K * 0.18 ? 0x6b7245 : 0x4b6131;
          _c.set(hex); col.push(_c.r + g, _c.g + g, _c.b + g); mat.push(1, 0, 0);
        }
      }
      const g = new THREE.BufferGeometry(); for (const [k, a] of [['position', pos], ['color', col], ['aMat', mat]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
      g.computeVertexNormals(); const nn = g.attributes.normal; for (let i = 0; i < nn.count; i++) if (nn.getY(i) < 0) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i));
      const h = this._add(g, this.far); h.position.set(f[0], 0, f[1]);
      const wall = { color: 0xd8ccb5 }, white = { color: 0xf0ece0 }, roof = { color: 0x99422e };
      const fort = [
        box(60, 10, 60, { ...wall, pos: [0, 205, 0] }),
        ...[[-30, -30], [30, -30], [-30, 30], [30, 30]].map(([bx, bz]) => box(18, 11, 18, { ...wall, rot: [0, Math.PI / 4, 0], pos: [bx, 205.5, bz] })),
        box(34, 6, 34, { ...white, pos: [0, 212, 0] }),
        box(36, 1.5, 36, { ...roof, pos: [0, 215.6, 0] }),
        // Mástil con Bandera de Uruguay sobre la Fortaleza
        cyl(0.32, 0.48, 22, 8, { color: 0xd8dce0, pos: [18, 220, 14] }),
        box(10.5, 6.2, 0.35, { color: 0xf4f6f8, pos: [23.4, 227.5, 14] }),
        box(10.5, 1.2, 0.42, { color: 0x0b4ea2, pos: [23.4, 229.4, 14] }),
        box(10.5, 1.2, 0.42, { color: 0x0b4ea2, pos: [23.4, 226.4, 14] }),
        box(3.4, 3.0, 0.46, { color: 0xf8c21c, glow: 0.4, pos: [19.9, 229.0, 14] }),
        cyl(3.4, 4.3, 15, 14, { ...white, pos: [0, 222, 0] }),
        cyl(4.4, 4.4, 1.2, 14, { color: 0x3c4348, pos: [0, 229.5, 0] }),
        cyl(2.8, 2.8, 3.8, 12, { color: 0xffebb0, glow: 4.5, pos: [0, 232, 0] }),
        part(new THREE.ConeGeometry(3.5, 3.2, 12), { color: 0x9a2f22, pos: [0, 235.4, 0] }),
      ];
      put(f, fort, this.far);
      // Haz volumétrico rotatorio del Faro del Cerro
      const beamGeo = new THREE.ConeGeometry(34, 420, 18, 1, true).rotateZ(-Math.PI / 2).translate(210, 0, 0);
      const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe4a0, transparent: true, opacity: 0.24, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(f[0], 232, f[1]);
      beam.frustumCulled = false;
      this.group.add(beam); this.temp.push(beam);
      this.lighthouseBeam = beam;
    }

    // --- Pocitos: Faro de Punta Brava (faro blanco sobre rocas con baliza nocturna)
    const fb = M['Faro de Punta Brava'];
    if (fb && Math.abs(fb[3]) < 700 && fb[2] > -240 && fb[2] < stage.length + 500) {
      const wh = { color: 0xf1eee6, rough: 0.62 }, rk = { color: 0x5c5852, rough: 0.92 };
      const P = [
        cyl(5.4, 6.6, 2.4, 14, { ...rk, pos: [0, 1.2, 0] }),
        box(10.5, 5.2, 7.6, { ...wh, pos: [-5.8, 4.4, 0] }),
        box(11.1, 0.8, 8.2, { color: 0x9e432e, rough: 0.78, pos: [-5.8, 7.2, 0] }),
        cyl(1.9, 3.0, 19.5, 16, { ...wh, pos: [0, 11.8, 0] }),
        cyl(2.85, 2.55, 0.9, 16, { color: 0x2c3238, rough: 0.45, metal: 0.6, pos: [0, 21.6, 0] }),
        cyl(1.65, 1.65, 3.1, 14, { color: 0xffe89e, glow: 5.5, pos: [0, 23.4, 0] }),
        part(new THREE.ConeGeometry(2.2, 2.4, 14), { color: 0xb63326, rough: 0.55, pos: [0, 26.0, 0] }),
      ];
      put(fb, P, this.pbr, true);
    }

    // --- Pocitos: Cartel gigante "MONTEVIDEO" en Kibón mirando a la Rambla y Playa Pocitos
    const lm = M['Letras de Montevideo'];
    if (near(lm)) {
      this.path.toWorld(clamp(lm[2], 0, stage.length), 0, 0, _p);
      const faceYaw = Math.atan2(_p.x - lm[0], _p.z - lm[1]);
      const P = [
        box(25.6, 0.85, 4.4, { color: 0x8e8b84, rough: 0.84, pos: [0, 0.42, 0] }),
        box(23.6, 0.14, 0.38, { color: 0xffd796, glow: 2.3, pos: [0, 0.9, 1.35] }),
        ...letters3d('MONTEVIDEO', 2.75, 0.58, { color: 0xf7f5ef, rough: 0.34, glow: 0.22 }, 0.85),
      ];
      const o = this._add(merge(P), this.pbr, { cast: true });
      o.position.set(lm[0], 0, lm[1]); o.rotation.y = faceYaw;
    }

    // --- Pocitos: Kibón (pabellón modernista blanco frente al mar)
    const kb = M.Kibon;
    if (near(kb)) {
      const kw = clamp(kb[4], 26, 46), kd = clamp(kb[5], 16, 28), wh = { color: 0xeae6de, rough: 0.54 };
      const P = [
        box(kw + 6, 1.1, kd + 6, { color: 0x99958c, rough: 0.82, pos: [0, 0.55, 0] }),
        box(kw * 0.78, 5.4, kd * 0.72, { color: 0x2d4352, rough: 0.18, metal: 0.35, pos: [0, 3.8, 0] }),
        box(kw * 0.74, 4.2, kd * 0.68, { color: 0xffe0a3, glow: 1.4, pos: [0, 3.7, 0] }),
        box(kw + 2, 1.25, kd + 2, { ...wh, pos: [0, 7.0, 0] }),
        box(kw * 0.55, 2.8, kd * 0.52, { ...wh, pos: [0, 9.0, 0] }),
      ];
      for (let i = -3; i <= 3; i++) for (const sz of [-1, 1]) P.push(cyl(0.32, 0.36, 5.8, 8, { ...wh, pos: [(i / 3) * (kw * 0.45), 3.8, sz * (kd * 0.44)] }));
      put(kb, P, this.pbr, true);
    }

    // --- Pocitos / Buceo: Edificio Panamericano (placa modernista blanca sobre pilotes)
    const pan = M['Edificio Panamericano'];
    if (near(pan)) {
      const pw = clamp(pan[4], 42, 98), pd = clamp(pan[5], 11, 17), wh = { color: 0xeeece6, rough: 0.52 }, gl = { color: 0x354d5e, rough: 0.2, metal: 0.35 };
      const P = [
        box(pw - 1.5, 44, pd - 1.4, { ...gl, pos: [0, 26, 0] }),
        box(pw * 0.38, 4.2, pd * 0.75, { ...wh, pos: [0, 50.1, 0] }),
      ];
      for (let y = 4.2; y <= 48; y += 3.35) P.push(box(pw + 0.6, 0.58, pd + 0.8, { ...wh, pos: [0, y, 0] }));
      for (let i = -5; i <= 5; i++) P.push(box(0.85, 48, pd + 0.5, { ...wh, pos: [(i / 5) * (pw * 0.46), 24, 0] }));
      put(pan, P, this.pbr, true);
    }

    // --- Pocitos: Torres del World Trade Center Montevideo (vidrio azul-acero de 122-130 m)
    for (const [wtName, wtH] of [['World Trade Center Torre 1', 122], ['World Trade Center Torre 2', 122], ['World Trade Center Torre 3', 130]]) {
      const wt = M[wtName];
      if (!wt || Math.abs(wt[3]) > 1400 || wt[2] < -400 || wt[2] > stage.length + 900) continue;
      const ww = clamp(wt[4], 20, 32), wd = clamp(wt[5], 20, 32);
      const P = [
        box(ww, wtH, wd, { color: 0x456f8e, rough: 0.18, metal: 0.45, pos: [0, wtH / 2, 0] }),
        box(ww * 0.72, 6, wd * 0.72, { color: 0xc8d2da, rough: 0.38, pos: [0, wtH + 3, 0] }),
        box(ww + 0.5, 3.6, wd + 0.5, { color: 0xbce6ff, glow: 1.8, pos: [0, wtH - 4, 0] }),
        cyl(0.24, 0.45, 14, 6, { color: 0xd5dade, pos: [0, wtH + 12, 0] }),
        part(new THREE.SphereGeometry(1.1, 8, 8), { color: 0xff2818, glow: 5.5, pos: [0, wtH + 19.5, 0] }),
      ];
      for (let y = 10; y < wtH - 6; y += 8) P.push(box(ww + 0.45, 0.65, wd + 0.45, { color: 0xaec2d0, pos: [0, y, 0] }));
      put(wt, P, this.far);
    }

    // --- Ciudad Vieja: Puerta de la Ciudadela (arco colonial de granito en Plaza Independencia)
    const pc = M['Puerta de la Ciudadela'];
    if (near(pc)) {
      const gr = { color: 0x8d887e, rough: 0.84 }, tr = { color: 0xb0a99d, rough: 0.76 };
      const P = [
        box(4.6, 8.6, 3.4, { ...gr, pos: [-5.4, 4.3, 0] }),
        box(4.6, 8.6, 3.4, { ...gr, pos: [5.4, 4.3, 0] }),
        box(15.6, 2.4, 3.7, { ...gr, pos: [0, 8.6, 0] }),
        box(16.2, 0.7, 4.1, { ...tr, pos: [0, 10.0, 0] }),
        part(new THREE.ConeGeometry(4.6, 2.6, 3), { ...tr, scale: [1.5, 1, 0.45], pos: [0, 11.6, 0] }),
        box(0.9, 0.2, 0.9, { color: 0xffd28a, glow: 2.0, pos: [-3.4, 0.15, 2.1] }),
        box(0.9, 0.2, 0.9, { color: 0xffd28a, glow: 2.0, pos: [3.4, 0.15, 2.1] }),
      ];
      put(pc, P, this.pbr, true);
    }

    // --- Ciudad Vieja: Teatro Solís (pórtico neoclásico con columnata y frontón)
    const ts = M['Teatro Solís'];
    if (near(ts)) {
      const tw = clamp(ts[4], 42, 76), td = clamp(ts[5], 34, 60), cr = { color: 0xe6dcc8, rough: 0.62 }, dk = { color: 0x45413b, rough: 0.82 };
      const P = [
        box(tw, 13.5, td * 0.74, { ...cr, pos: [0, 6.75, -td * 0.08] }),
        box(tw * 0.56, 20.5, td * 0.62, { ...cr, pos: [0, 10.25, -td * 0.06] }),
        cyl(tw * 0.22, tw * 0.24, 5.5, 18, { color: 0xc2b59e, rough: 0.68, pos: [0, 22.8, -td * 0.06] }),
        box(tw * 0.42, 11.5, td * 0.2, { ...dk, pos: [0, 5.75, td * 0.34] }),
        box(tw * 0.36, 7.5, 0.8, { color: 0xffd68e, glow: 1.5, pos: [0, 4.4, td * 0.43] }),
        box(tw * 0.48, 2.2, td * 0.26, { ...cr, pos: [0, 12.6, td * 0.36] }),
        part(new THREE.ConeGeometry(tw * 0.23, 5.0, 3), { ...cr, scale: [1.1, 1, 0.28], pos: [0, 16.0, td * 0.44] }),
      ];
      for (let i = 0; i < 8; i++) P.push(cyl(0.52, 0.6, 11.2, 10, { ...cr, pos: [(i / 7 - 0.5) * (tw * 0.42), 5.8, td * 0.45] }));
      put(ts, P, this.pbr, true);
    }

    // --- Ciudad Vieja: Catedral Metropolitana (torres gemelas con cúpulas celeste/ocre en Plaza Matriz)
    const cat = M['Catedral Metropolitana'];
    if (near(cat)) {
      const cw = clamp(cat[4], 32, 44), cd = clamp(cat[5], 48, 76), st = { color: 0xddd0ba, rough: 0.66 }, cup = { color: 0x4b7488, rough: 0.42 };
      const P = [
        box(cw, 17.5, cd * 0.84, { ...st, pos: [0, 8.75, 0] }),
        part(new THREE.ConeGeometry(cw * 0.34, 5.5, 3), { ...st, scale: [1, 1, 0.25], pos: [0, 20.0, cd * 0.42] }),
        cyl(cw * 0.24, cw * 0.26, 7.5, 16, { ...st, pos: [0, 21.0, -cd * 0.08] }),
        part(new THREE.SphereGeometry(cw * 0.24, 16, 10, 0, 6.3, 0, 1.6), { ...cup, pos: [0, 24.6, -cd * 0.08] }),
      ];
      for (const sx of [-1, 1]) {
        const tx = sx * (cw * 0.38), tz = cd * 0.36;
        P.push(
          box(6.8, 30, 6.8, { ...st, pos: [tx, 15, tz] }),
          box(5.4, 5.2, 5.4, { color: 0xffd794, glow: 1.4, pos: [tx, 26.5, tz] }),
          part(new THREE.SphereGeometry(3.4, 12, 8, 0, 6.3, 0, 1.6), { ...cup, scale: [1, 1.4, 1], pos: [tx, 30, tz] }),
          cyl(0.12, 0.22, 4.2, 6, { color: 0x3b3d40, pos: [tx, 36.2, tz] }),
        );
      }
      put(cat, P, this.pbr, true);
    }

    // --- Ciudad Vieja: Mercado del Puerto (naves de hierro verde, claraboyas y torre del reloj)
    const mp = M['Mercado del Puerto'];
    if (near(mp)) {
      const mw = clamp(mp[4], 42, 84), md = clamp(mp[5], 30, 46), iron = { color: 0x2c473e, rough: 0.48, metal: 0.55 }, brick = { color: 0xb67b5c, rough: 0.78 };
      const P = [
        box(mw, 8.8, md, { ...brick, pos: [0, 4.4, 0] }),
        box(mw + 0.8, 1.1, md + 0.8, { ...iron, pos: [0, 9.1, 0] }),
      ];
      for (const rz of [-md * 0.28, 0, md * 0.28]) {
        P.push(
          cyl(md * 0.16, md * 0.16, mw * 0.96, 12, { ...iron, rot: [0, 0, Math.PI / 2], pos: [0, 9.8, rz] }),
          box(mw * 0.86, 1.6, 1.4, { color: 0xffdfa0, glow: 1.6, pos: [0, 13.4, rz] }),
        );
      }
      // Torre del reloj en el frente del Mercado del Puerto
      P.push(
        box(6.4, 17.5, 6.4, { ...iron, pos: [0, 8.75, md * 0.44] }),
        cyl(1.45, 1.45, 0.35, 16, { color: 0xfff0c8, glow: 2.6, rot: [Math.PI / 2, 0, 0], pos: [0, 14.5, md * 0.44 + 3.25] }),
        part(new THREE.ConeGeometry(4.4, 4.8, 4), { ...iron, rot: [0, Math.PI / 4, 0], pos: [0, 19.9, md * 0.44] }),
      );
      put(mp, P, this.pbr, true);
    }

    // --- Ciudad Vieja: Edificio de Aduanas (torre Art Déco blanca en el Puerto)
    const ad = M['Edificio de Aduanas'];
    if (near(ad)) {
      const aw = clamp(ad[4], 40, 82), adp = clamp(ad[5], 36, 78), wh = { color: 0xe8e4da, rough: 0.58 };
      const P = [
        box(aw, 17, adp, { ...wh, pos: [0, 8.5, 0] }),
        box(aw * 0.36, 36, adp * 0.36, { ...wh, pos: [0, 18, 0] }),
        box(aw * 0.24, 9, adp * 0.24, { ...wh, pos: [0, 40.5, 0] }),
        box(aw * 0.18, 3.8, adp * 0.18, { color: 0xffdf9a, glow: 2.0, pos: [0, 45.5, 0] }),
      ];
      put(ad, P, this.pbr, true);
    }

    // --- Ciudad Vieja: Grúas pórtico del Puerto de Montevideo sobre la Rambla Portuaria
    if (stage.id === 'ciudadvieja') {
      const cranes = [], blue = { color: 0x245588, rough: 0.46, metal: 0.55 }, red = { color: 0xc23a2c, rough: 0.48, metal: 0.5 };
      for (const [idx, s] of [2360, 2660, 2980, 3320].entries()) {
        this.path.toWorld(s, -92 - (idx % 2) * 32, 0, _p);
        const h = -this.path.heading(s), col = idx % 2 ? red : blue;
        const g = merge([
          box(1.8, 36, 1.8, { ...col, pos: [-7, 18, -5] }),
          box(1.8, 36, 1.8, { ...col, pos: [7, 18, -5] }),
          box(1.8, 36, 1.8, { ...col, pos: [-7, 18, 5] }),
          box(1.8, 36, 1.8, { ...col, pos: [7, 18, 5] }),
          box(18, 2.2, 13, { ...col, pos: [0, 26, 0] }),
          box(44, 2.4, 3.2, { ...col, pos: [-8, 34, 0] }), // pluma sobre el muelle
          rod([-26, 35, 0], [0, 44, 0], 0.35, col),
          rod([12, 35, 0], [0, 44, 0], 0.35, col),
          box(4.5, 3.2, 4.5, { color: 0xffe4a0, glow: 2.2, pos: [-14, 31.5, 0] }),
          part(new THREE.SphereGeometry(0.9, 8, 8), { color: 0xff2c1c, glow: 5.0, pos: [0, 45.2, 0] }),
        ]);
        g.rotateY(h); g.translate(_p.x, 0, _p.z);
        cranes.push(g);
      }
      if (cranes.length) this._add(merge(cranes), this.far);
    }

    // --- Cerro Norte: Estadio Luis Tróccoli (cancha y tribunas celestes y blancas de Cerro)
    const tr = M['Estadio Luis Tróccoli'];
    if (tr && Math.abs(tr[3]) < 1200 && tr[2] > -200 && tr[2] < stage.length + 700) {
      const con = { color: 0xb6b2aa, rough: 0.8 }, cel = { color: 0x4ca6e0, rough: 0.65 }, wh = { color: 0xf0eee8, rough: 0.65 };
      const P = [
        box(102, 0.4, 68, { color: 0x3b7630, rough: 0.92, pos: [0, 0.2, 0] }),
        box(92, 0.48, 0.7, { ...wh, pos: [0, 0.26, -29] }),
        box(92, 0.48, 0.7, { ...wh, pos: [0, 0.26, 29] }),
        box(0.7, 0.48, 58, { ...wh, pos: [0, 0.26, 0] }),
        // Cuatro tribunas escalonadas con franjas celestes y blancas
        box(106, 12, 14, { ...con, pos: [0, 6, -42] }),
        box(106, 3.2, 11, { ...cel, pos: [0, 12.6, -42] }),
        box(106, 11, 14, { ...con, pos: [0, 5.5, 42] }),
        box(106, 3.0, 11, { ...cel, pos: [0, 11.8, 42] }),
        box(14, 9.5, 74, { ...con, pos: [-59, 4.75, 0] }),
        box(11, 2.8, 72, { ...wh, pos: [-59, 10.2, 0] }),
        box(14, 9.5, 74, { ...con, pos: [59, 4.75, 0] }),
        box(11, 2.8, 72, { ...wh, pos: [59, 10.2, 0] }),
        box(48, 1.4, 15, { ...wh, pos: [0, 17.5, -43] }), // palco oficial techado
      ];
      // Cuatro torres de iluminación en las esquinas del estadio
      for (const [tx, tz] of [[-56, -40], [56, -40], [-56, 40], [56, 40]]) {
        P.push(
          cyl(0.45, 0.85, 32, 8, { color: 0xc8ccd0, pos: [tx, 16, tz] }),
          box(6.5, 3.4, 1.2, { color: 0xfff0cc, glow: 5.2, pos: [tx, 33, tz] }),
        );
      }
      put(tr, P, this.pbr, true);
    }

    return n;
  }

  /** Palmeras Phoenix icónicas en Plaza Independencia, Obelisco, Pocitos, Playa del Cerro y Playa Pascual. */
  _palms(R, stage) {
    const pts = [];
    if (stage.id === 'centro') {
      const cx = 45.5, cz = -49.75;
      for (const [dx, dz] of [
        [-28, -42], [-14, -46], [14, -44], [28, -38],
        [-30, -16], [30, -14], [-32, 16], [28, 18],
        [-28, 42], [-12, 46], [14, 45], [26, 40],
        [-34, -64], [18, -68], [38, -60], [-12, -74],
      ]) pts.push([cx + dx, cz + dz, 0.95 + hash(dx * 7 + dz, 41) * 0.3]);
    }
    const ob = R.marks.Obelisco;
    if (ob && Math.abs(ob[3]) < 260 && ob[2] > -100 && ob[2] < stage.length + 500) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.3, r = 17.5 + (k % 2) * 3;
        pts.push([ob[0] + Math.cos(a) * r, ob[1] + Math.sin(a) * r, 0.9 + (k % 3) * 0.14]);
      }
    }
    if (stage.id === 'pocitos') {
      // Palmeras bordeando la Rambla Mahatma Gandhi, Playa Pocitos, Kibón y Puerto del Buceo (lado mar: +lat)
      for (let s = 120; s <= 4320; s += 54) {
        if (Math.abs(s - 2574) < 50 || Math.abs(s - 3013) < 42) continue;
        this.path.toWorld(s, 18.8 + hash(s, 7) * 5.5, 0, _p);
        pts.push([_p.x, _p.z, 0.88 + hash(s, 9) * 0.32]);
      }
    }
    if (stage.id === 'cerro') {
      // Palmeras costeras en Playa del Cerro / Rambla José Gurvich y Parque Vaz Ferreira (lado mar: -lat)
      for (let s = 4190; s <= 5160; s += 46) {
        this.path.toWorld(s, -19.0 - hash(s, 11) * 6.5, 0, _p);
        pts.push([_p.x, _p.z, 0.62 + hash(s, 13) * 0.3]);
      }
      for (const [s, lat, sc, tall] of R.palms ?? []) { this.path.toWorld(s, lat, 0, _p); pts.push([_p.x, _p.z, sc, tall]); }
    }
    if (stage.id === 'playapascual') {
      for (let s = 2920; s <= 3720; s += 44) {
        this.path.toWorld(s, -19.5 - hash(s, 3) * 8, 0, _p);
        pts.push([_p.x, _p.z, 0.85 + hash(s, 5) * 0.35]);
      }
    }
    let k = 0;
    for (const [x, z, sc, tall = 1] of pts) {
      if (k >= MAXP) break;
      const m = _m.compose(_p.set(x, 0, z), _q.setFromEuler(_e.set(0, hash(k, 17) * 6.283, 0)), _s.set(sc, sc * tall * (0.95 + hash(k, 19) * 0.18), sc));
      this.palmLeaves.setMatrixAt(k, m); this.palmTrunks.setMatrixAt(k, m); k++;
    }
    this.palmLeaves.count = this.palmTrunks.count = k;
    this.palmLeaves.instanceMatrix.needsUpdate = this.palmTrunks.instanceMatrix.needsUpdate = true;
  }

  /** Paradas de ómnibus (refugios STM) en la vereda de los barrios montevideanos. */
  _furniture(R, stage) {
    if (stage.wild) return; // Ciudad del Plata y Playa Pascual son más abiertas
    const steel = { color: 0x262c32, rough: 0.42, metal: 0.78 }, glass = { color: 0x3b4d58, rough: 0.18, metal: 0.25 }, wood = { color: 0x735234, rough: 0.75 };
    const blue = { color: 0x124999, rough: 0.38 }, ad = { color: 0xffe8ba, glow: 1.5, rough: 0.35 };
    const shelter = merge([
      box(0.12, 2.45, 0.12, { ...steel, pos: [0.65, 1.22, -1.6] }),
      box(0.12, 2.45, 0.12, { ...steel, pos: [0.65, 1.22, 1.6] }),
      box(1.55, 0.12, 3.8, { ...steel, pos: [0.05, 2.48, 0] }),
      box(0.06, 2.05, 3.1, { ...glass, pos: [0.64, 1.28, 0] }),
      box(0.42, 0.08, 2.2, { ...wood, pos: [0.35, 0.48, 0] }),
      box(0.08, 0.45, 0.08, { ...steel, pos: [0.35, 0.24, -0.8] }),
      box(0.08, 0.45, 0.08, { ...steel, pos: [0.35, 0.24, 0.8] }),
      box(1.1, 1.75, 0.16, { ...steel, pos: [0.1, 1.22, -1.68] }),
      box(0.92, 1.48, 0.19, { ...ad, pos: [0.1, 1.24, -1.68] }),
      cyl(0.045, 0.05, 2.9, 8, { ...steel, pos: [-0.45, 1.45, 2.1] }),
      box(0.5, 0.65, 0.06, { ...blue, pos: [-0.45, 2.55, 2.1] }),
    ]);
    const parts = [], P = this.path;
    const clear = (s, side) => {
      if (R.crossings.some((c) => Math.abs(c[0] - s) < 26)) return false;
      for (const b of R.buildings) {
        if (Math.abs(b.s - s) > 12) continue;
        if (Math.sign(b.lat) === side && Math.abs(b.lat) - Math.max(b.w, b.d) * 0.55 < 16.4) return false;
      }
      return true;
    };
    for (let s = 140; s < stage.length - 120; s += 280) {
      // En Pocitos el lado derecho es la Rambla/playa: refugios del lado ciudad (-1)
      const side = stage.id === 'pocitos' ? -1 : hash(s, 61) < 0.65 ? 1 : -1;
      if (!clear(s, side)) continue;
      P.toWorld(s, side * 15.05, CURB_H, _p);
      const g = shelter.clone();
      g.rotateY(-P.heading(s) + (side < 0 ? Math.PI : 0));
      g.translate(_p.x, _p.y, _p.z);
      parts.push(g);
    }
    shelter.dispose();
    if (parts.length) this._add(merge(parts), this.pbr, { cast: true });
  }

  /** Muro bajo costero de la Rambla (Pocitos, Ciudad Vieja, Playa del Cerro y Playa Pascual). */
  _rambla(stage) {
    const runs = {
      playapascual: [[2900, 3720, -1]],
      pocitos: [[80, 2510, 1], [2630, 4420, 1]],
      ciudadvieja: [[1380, 2210, -1]],
    }[stage.id];
    if (!runs) return;
    const parts = [], wall = { color: 0xb7b1a5, rough: 0.86 }, cap = { color: 0xd0cac0, rough: 0.78 };
    const segLen = 14, P = this.path;
    for (const [s0, s1, side] of runs) {
      for (let s = s0; s < s1; s += segLen) {
        P.toWorld(s + segLen / 2, side * 15.05, CURB_H, _p);
        const h = -P.heading(s + segLen / 2);
        const g = merge([
          box(0.46, 0.56, segLen + 0.35, { ...wall, pos: [0, 0.28, 0] }),
          box(0.58, 0.1, segLen + 0.38, { ...cap, pos: [0, 0.61, 0] }),
        ]);
        g.rotateY(h); g.translate(_p.x, _p.y, _p.z);
        parts.push(g);
      }
    }
    if (parts.length) this._add(merge(parts), this.pbr, { cast: true });
  }

  /** Elementos icónicos extra para Playa Pascual y Villa del Cerro. */
  _extraLandmarks(stage) {
    const P = this.path;
    const gantry = (s, title, sub, bg = '#0f5c35') => {
      const [c, x] = makeCanvas(1024, 256);
      x.fillStyle = bg; x.fillRect(0, 0, 1024, 256);
      x.strokeStyle = '#f2f5f2'; x.lineWidth = 10; x.strokeRect(14, 14, 996, 228);
      x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = '900 84px Arial Black, Arial'; x.fillText(title, 512, 98);
      x.font = '700 44px Arial, sans-serif'; x.fillStyle = '#ffe29c'; x.fillText(sub, 512, 178);
      const tex = canvasTexture(c, { srgb: true, repeat: false });
      const metal = { color: 0x67727a, rough: 0.4, metal: 0.85 }, pX = 12.6;
      const frame = merge([
        cyl(0.22, 0.26, 9.2, 10, { ...metal, pos: [-pX, 4.6, 0] }),
        cyl(0.22, 0.26, 9.2, 10, { ...metal, pos: [pX, 4.6, 0] }),
        box(pX * 2 + 0.5, 0.45, 0.45, { ...metal, pos: [0, 8.6, 0] }),
        box(pX * 2 + 0.5, 0.45, 0.45, { ...metal, pos: [0, 6.2, 0] }),
      ]);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 2.9), new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.38 }));
      sign.position.set(0, 7.4, 0.28);
      const back = new THREE.Mesh(new THREE.BoxGeometry(11.6, 2.9, 0.1), new THREE.MeshStandardMaterial({ color: 0x454d54, metalness: 0.7, roughness: 0.5 }));
      back.position.set(0, 7.4, 0.22);
      const g = new THREE.Group(); g.add(new THREE.Mesh(frame, this.pbr), sign, back);
      P.toWorld(s, 0, 0, g.position); g.rotation.y = -P.heading(s);
      this.group.add(g); this.coastProps.push(g);
    };

    if (stage.id === 'playapascual') {
      gantry(180, 'PLAYA PASCUAL', 'RUTA 1 · KM 32 · SAN JOSÉ', '#0e5b34');
      // Franja de arena dorada y dunas bajas costeras a lo largo de la Rambla (lado -lat)
      const sandMat = new THREE.MeshStandardMaterial({ color: 0xcab07d, roughness: 0.96, metalness: 0 });
      const sandParts = [];
      for (let s = 2820; s <= 3720; s += 38) {
        P.toWorld(s, -34, -0.02, _p);
        const g = new THREE.BoxGeometry(36, 0.22, 44).rotateY(-P.heading(s)).translate(_p.x, 0.04, _p.z);
        sandParts.push(g);
      }
      this._add(merge(sandParts.map((x) => part(x, { color: 0xcab07d, rough: 0.96 }))), sandMat);

      // Cartel monumental 3D "PLAYA PASCUAL" en la Rambla mirando a la pista
      P.toWorld(2940, -21, 0, _p);
      const h = -P.heading(2940);
      const signParts = [
        box(28.5, 1.0, 4.0, { color: 0x7b6346, rough: 0.85, pos: [0, 0.5, 0] }),
        box(26.0, 0.16, 0.4, { color: 0xffd796, glow: 2.2, pos: [0, 1.05, 1.4] }),
        ...letters3d('PLAYA PASCUAL', 2.05, 0.48, { color: 0xf7f5ef, rough: 0.34, glow: 0.25 }, 1.0),
      ];
      const lm = this._add(merge(signParts), this.pbr, { cast: true });
      lm.position.set(_p.x, 0, _p.z); lm.rotation.y = h + Math.PI * 0.42;

      // Muelle artesanal de madera adentrándose en el Río de la Plata
      P.toWorld(3260, -28, 0, _p);
      const deck = { color: 0x6f5336, rough: 0.84 }, post = { color: 0x4c3723, rough: 0.88 };
      const pier = [
        box(5.2, 0.35, 76, { ...deck, pos: [0, 1.45, -36] }),
        box(10.5, 0.38, 12, { ...deck, pos: [0, 1.45, -76] }), // cabeza del muelle
        ...Array.from({ length: 12 }, (_, i) => i * -6.5 - 2).flatMap((z, i) => [
          cyl(0.22, 0.24, 3.2, 8, { ...post, pos: [-2.2, 0.4, z] }),
          cyl(0.22, 0.24, 3.2, 8, { ...post, pos: [2.2, 0.4, z] }),
          ...(i % 3 === 0 ? [
            cyl(0.08, 0.10, 2.8, 8, { color: 0x353b42, pos: [2.2, 2.9, z] }),
            part(new THREE.SphereGeometry(0.24, 8, 8), { color: 0xffd58a, glow: 4.5, pos: [2.2, 4.35, z] }),
          ] : []),
        ]),
      ];
      const pierMesh = this._add(merge(pier), this.pbr, { cast: true });
      pierMesh.position.set(_p.x, 0, _p.z); pierMesh.rotation.y = -P.heading(3260) - Math.PI / 2;
    }

    if (stage.id === 'cerro') {
      gantry(720, 'VILLA DEL CERRO', 'AV. CARLOS MARÍA RAMÍREZ · GRECIA', '#13427a');
      // Teatro Florencio Sánchez (fachada neoclásica crema/ocre con arcadas y marquesina cálida sobre Grecia)
      P.toWorld(3212, -24.5, 0, _p);
      const cream = { color: 0xe3d4b8, rough: 0.68 }, ochre = { color: 0xc29e68, rough: 0.7 }, dk = { color: 0x3a322b, rough: 0.85 };
      const tParts = [
        box(18, 12.5, 28, { ...cream, pos: [0, 6.25, 0] }),
        box(19.2, 1.4, 29.2, { ...ochre, pos: [0, 12.6, 0] }),
        part(new THREE.ConeGeometry(10.5, 4.2, 3), { ...ochre, scale: [0.35, 1, 1.2], rot: [0, Math.PI / 2, 0], pos: [-8.8, 15.2, 0] }),
        box(2.2, 0.7, 16, { color: 0x26292e, pos: [-9.8, 4.2, 0] }),
        box(0.6, 0.55, 14.5, { color: 0xffd588, glow: 2.8, pos: [-10.7, 4.2, 0] }),
        ...[-8, -4, 0, 4, 8].map((z) => box(1.2, 3.6, 2.2, { ...dk, pos: [-8.8, 1.8, z] })),
      ];
      const th = this._add(merge(tParts), this.pbr, { cast: true });
      th.position.set(_p.x, 0, _p.z); th.rotation.y = -P.heading(3212) + Math.PI;
    }
  }

  /** Ubica los .glb costeros (guardavidas, parador, botes) en Playa Pascual y Playa del Cerro. */
  _placeCoast(stage) {
    for (const p of this.coastProps) if (p.userData.isCoast) this.group.remove(p);
    this.coastProps = this.coastProps.filter((p) => !p.userData.isCoast);
    const P = this.path;
    const putGLB = (key, s, lat, y, yawOff = 0, scale = 1) => {
      const g = this.coastGLB[key]; if (!g) return;
      const o = g.scene.clone(true);
      P.toWorld(s, lat, y, o.position);
      o.rotation.y = -P.heading(s) + yawOff;
      o.scale.setScalar(scale);
      o.userData.isCoast = true;
      this.group.add(o); this.coastProps.push(o);
    };
    if (stage.id === 'playapascual') {
      putGLB('lifeguard', 3060, -24.5, 0, Math.PI * 0.5, 1.05);
      putGLB('lifeguard', 3520, -25.0, 0, Math.PI * 0.5, 1.05);
      putGLB('parador',   3165, -24.0, 0, Math.PI * 0.5, 1.05);
      putGLB('parador',   3445, -23.5, 0, Math.PI * 0.5, 1.0);
      putGLB('boat',      3315, -42.0, 0.04, 0.4, 1.1);
      putGLB('boat',      3365, -52.0, 0.02, -0.35, 1.05);
      putGLB('boat',      3580, -34.0, 0.04, 0.9, 1.0);
    } else if (stage.id === 'cerro') {
      putGLB('lifeguard', 4078, -40.0, 0, Math.PI * 0.5, 1.0);
      putGLB('parador',   4290, -27.0, 0, Math.PI * 0.5, 1.0);
      putGLB('boat',      4120, -47.0, 0.04, 0.5, 1.1);
      putGLB('boat',      4018, -49.0, 0.02, -0.4, 1.1);
    }
  }

  /** Nombre de la próxima esquina. */
  corner(id, s) { const n = realStage(id).names; let r = ''; for (const [at, name] of n) if (at > s - 8) { if (at - s < 260) r = name; break; } return r; }
  setLook(look) {
    this.look = look; this.avenida.setLook(look); this.rambla.setLook(look); this.teja.setLook(look);
    this.wet.value = look.wet;
    this.night.value = look.lamps;
    this.horizonCol.value.copy(look.horizon);
    this.pbr.userData.glow.value = 0.22 + 1.15 * look.lamps;
    if (this.lighthouseBeam) this.lighthouseBeam.material.opacity = 0.06 + 0.28 * look.lamps;
  }
  update(cam, time) {
    if (!this.group.visible) return;
    if (this.puente.on) this.puente.update(Math.min(0.05, Math.max(0, time - (this.last ?? time))), cam); this.last = time;
    if (this.avenida.on) this.avenida.update(cam); if (this.rambla.on) this.rambla.update(cam, time); if (this.teja.on) this.teja.update(cam, time);
    this.time.value = time % 900;
    this.plain.position.x = cam.x; this.plain.position.z = cam.z;
    if (this.lighthouseBeam) this.lighthouseBeam.rotation.y = time * 0.65;
  }
}

/** Letras 3D monumentales (para el cartel "MONTEVIDEO" de Kibón en Pocitos). */
function letters3d(text, h, d, mat, y0 = 0) {
  const parts = [], w = h * 0.66, t = h * 0.17, step = h * 0.85, x0 = -((text.length - 1) * step) / 2;
  const bar = (x, y, bw, bh) => parts.push(box(bw, bh, d, { ...mat, pos: [x, y0 + y, 0] }));
  const diag = (x1, y1, x2, y2) => parts.push(rod([x1, y0 + y1, 0], [x2, y0 + y2, 0], t * 0.54, mat, 6));
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], cx = x0 + i * step, lx = cx - w / 2 + t / 2, rx = cx + w / 2 - t / 2;
    if (ch === 'M') { bar(lx, h / 2, t, h); bar(rx, h / 2, t, h); diag(lx, h - t / 2, cx, h * 0.34); diag(rx, h - t / 2, cx, h * 0.34); }
    else if (ch === 'O') { bar(lx, h / 2, t, h); bar(rx, h / 2, t, h); bar(cx, h - t / 2, w, t); bar(cx, t / 2, w, t); }
    else if (ch === 'N') { bar(lx, h / 2, t, h); bar(rx, h / 2, t, h); diag(lx, h - t / 2, rx, t / 2); }
    else if (ch === 'T') { bar(cx, h - t / 2, w * 1.05, t); bar(cx, h / 2, t, h); }
    else if (ch === 'E') { bar(lx, h / 2, t, h); bar(cx, h - t / 2, w, t); bar(cx - t * 0.25, h * 0.5, w * 0.84, t); bar(cx, t / 2, w, t); }
    else if (ch === 'V') { diag(lx, h - t * 0.2, cx, t * 0.45); diag(rx, h - t * 0.2, cx, t * 0.45); }
    else if (ch === 'I') { bar(cx, h / 2, t * 1.1, h); }
    else if (ch === 'D') { bar(lx, h / 2, t, h); bar(cx - t * 0.15, h - t / 2, w * 0.86, t); bar(cx - t * 0.15, t / 2, w * 0.86, t); bar(rx, h / 2, t, h - t); }
    else if (ch === 'P') { bar(lx, h / 2, t, h); bar(cx, h - t / 2, w, t); bar(cx, h * 0.52, w, t); bar(rx, h * 0.76, t, h * 0.48); }
    else if (ch === 'L') { bar(lx, h / 2, t, h); bar(cx, t / 2, w, t); }
    else if (ch === 'A') { diag(lx, t / 2, cx, h - t / 2); diag(rx, t / 2, cx, h - t / 2); bar(cx, h * 0.36, w * 0.62, t); }
    else if (ch === 'Y') { diag(lx, h - t / 2, cx, h * 0.46); diag(rx, h - t / 2, cx, h * 0.46); bar(cx, h * 0.24, t, h * 0.50); }
    else if (ch === 'S') { bar(cx, h - t / 2, w, t); bar(lx, h * 0.74, t, h * 0.48); bar(cx, h * 0.5, w, t); bar(rx, h * 0.26, t, h * 0.48); bar(cx, t / 2, w, t); }
    else if (ch === 'C') { bar(lx, h / 2, t, h); bar(cx, h - t / 2, w, t); bar(cx, t / 2, w, t); }
    else if (ch === 'U') { bar(lx, h / 2, t, h); bar(rx, h / 2, t, h); bar(cx, t / 2, w, t); }
  }
  return parts;
}

/** Palmera Phoenix canariensis (tronco robusto y copa densa) para plazas y rambla. */
function phoenixPalm() {
  const H = 9.4, pos = [], nor = [], uv = [], col = [], idx = [], v = new THREE.Vector3();
  for (let i = 0; i < 28; i++) {
    const a = i * 2.39996, lift = hash(i, 91), w = 1.65, h = 3.5 + hash(i, 93) * 0.85, bend = 0.44, seg = 5;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(0.35, H, 0.1), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35 - lift * 1.25, a, (hash(i, 92) - 0.5) * 0.4, 'YXZ')), new THREE.Vector3(1, 1, 1));
    const n = new THREE.Vector3(-Math.sin(a) * 0.45, 0.88, -Math.cos(a) * 0.45).normalize(), ao = 1 - lift * 0.42, base = pos.length / 3;
    for (let j = 0; j <= seg; j++) for (const x of [-0.5, 0.5]) {
      const t = j / seg; v.set(x * w, t * h, -bend * t * t * h).applyMatrix4(m);
      pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); uv.push(x + 0.5, t); const k = ao * (0.65 + 0.35 * t); col.push(k, k, k);
    }
    for (let j = 0; j < seg; j++) { const o = base + j * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); leaves.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); leaves.setIndex(idx);
  const trunk = merge([
    tube([[0, -0.2, 0], [0.08, H * 0.35, 0], [0.22, H * 0.7, 0.05], [0.35, H - 0.2, 0.1]], 0.3, { color: 0x625241, rough: 0.88 }, 12, 9),
    cyl(0.46, 0.32, 0.9, 10, { color: 0x4f4132, rough: 0.9, pos: [0.35, H - 0.35, 0.1] }),
  ]);
  return { leaves, trunk };
}
