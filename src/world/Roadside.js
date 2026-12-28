import * as THREE from 'three';
import { HILL_GLSL, relieve } from './Relieve.js';
import { calzada } from './Calzada.js';
import { CURB_H, LAMP_H, LAMP_LAT, LAMP_SPACING, LAYER_NO_REFLECT, VIEW_AHEAD, VIEW_BEHIND } from '../config.js';
import { clamp, hash, lerp, smoothstep } from '../utils/math.js';
import { box, cyl, merge, part, rbox, rod, tube, vertexPBR } from '../utils/geometry.js';
import { loadLods, loadModel } from '../assets/AssetLoader.js';
import { bakeModel } from '../assets/bakeModel.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { billboardTextures, canvasTexture, coniferTexture, highwaySign, leafyTexture, makeCanvas, palmTexture, tuftTexture } from './ProceduralTextures.js';
import { nearCrossing } from './Crossings.js';
import { realStage } from './Uruguay.js';
import { facadeMaterial } from './shaders/facade.glsl.js';
import { buildingDepthMaterial, buildingMaterial, foliageMaterial, LOOK, WIND } from './shaders/surface.glsl.js';

const LINE_GAP = 98, LINE_VIEW = 440, RAIL_L = 17, RAIL_H = 0.68; // rampas y barandas
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();

/** Pool deslizante: el objeto i vive en s = i*spacing; al quedar atrás su slot se reutiliza más adelante. */
class SlotField {
  constructor(spacing, place, { ahead = VIEW_AHEAD, behind = VIEW_BEHIND, offset = 0, meshes = [] } = {}) {
    this.spacing = spacing; this.place = place; this.behind = behind; this.offset = offset; this.meshes = meshes;
    this.count = Math.ceil((ahead + behind) / spacing) + 1;
    this.slots = new Int32Array(this.count);
    this.reset();
  }
  reset() { this.slots.fill(-1e6); }
  update(s) {
    const first = Math.floor((s - this.behind - this.offset) / this.spacing);
    let dirty = false;
    for (let i = first; i < first + this.count; i++) {
      const slot = ((i % this.count) + this.count) % this.count;
      if (this.slots[slot] !== i) { this.slots[slot] = i; this.place(i, slot, i * this.spacing + this.offset); dirty = true; }
    }
    if (dirty) for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }
}

/** Todo lo que bordea la ruta: farolas, árboles, edificios, carteles, rampas y objetos recogibles. */
export class Roadside {
  constructor(scene, path, env, roadUniforms) {
    this.scene = scene; this.path = path; this.env = env; this.roadUniforms = roadUniforms;
    this.group = new THREE.Group(); scene.add(this.group);
    this.fields = []; this.ramps = []; this.pickups = [];
    this.time = { value: 0 }; this.lampLevel = 1; this.signs = []; // [materiales, brillo de noche, brillo de día]
    this.lampColor = new THREE.Color(1.0, 0.74, 0.44);
    this.shadowSpots = true;
    this._lamps(); this._posts(); this._vegetation(); this._buildings(); this._signs(); this._billboards(); this._overpass(); this._ramps(); this._pickups(); this._finish();
    this._loadGLBProps();
  }

  _instanced(geo, mat, count, { cast = false, receive = false, layer = 0 } = {}) {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = receive; m.layers.set(layer);
    this.group.add(m); return m;
  }
  _matrix(s, lat, y, yaw = 0, sx = 1, sy = sx, sz = sx, tilt = 0) {
    this.path.toWorld(s, lat, y, _p);
    _q.setFromEuler(_e.set(0, -this.path.heading(s) + yaw, tilt, 'YXZ'));
    return _m.compose(_p, _q, _s.set(sx, sy, sz));
  }
  _sign(mat, on, off) { this.signs.push([[mat], on, off]); return mat; }
  _field(...a) { const f = new SlotField(...a); this.fields.push(f); return f; }

  // ------------------------------------------------------------------ farolas
  _lamps() {
    const metal = { color: 0x59636b, rough: 0.34, metal: 0.9 }, X = 3.35;
    const pole = merge([
      cyl(0.075, 0.13, LAMP_H - 0.9, 12, { ...metal, pos: [X, (LAMP_H - 0.9) / 2, 0] }),
      cyl(0.2, 0.24, 0.5, 12, { ...metal, pos: [X, 0.25, 0] }),
      tube([[X, LAMP_H - 1, 0], [X - 0.12, LAMP_H - 0.35, 0], [X - 0.8, LAMP_H + 0.08, 0], [0.4, LAMP_H + 0.2, 0]], 0.055, metal, 20, 8),
      rbox(1.05, 0.13, 0.36, 0.06, { ...metal, rough: 0.45, pos: [0.05, LAMP_H + 0.2, 0] }),
      box(0.36, 0.5, 0.05, { color: 0xd8dde0, rough: 0.5, pos: [X - 0.05, 3.1, 0.12] }),
    ]);
    const lens = new THREE.BoxGeometry(0.86, 0.05, 0.28).translate(0.02, LAMP_H + 0.115, 0);
    const n = Math.ceil((VIEW_AHEAD + VIEW_BEHIND) / LAMP_SPACING) + 1;
    this.poles = this._instanced(pole, vertexPBR(), n, { cast: true });
    this.lensMat = new THREE.MeshBasicMaterial({ color: this.lampColor.clone().multiplyScalar(20) });
    this.lens = this._instanced(lens, this.lensMat, n);

    // Cono de luz "volumétrico": bruma iluminada bajo cada farola.
    const cone = new THREE.CylinderGeometry(0.35, 5.2, LAMP_H, 28, 1, true).translate(0, LAMP_H / 2 + 0.1, 0);
    this.coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: this.lampColor }, uGain: (this.coneGain = { value: 0.16 }), uTime: this.time },
      vertexShader: `${HILL_GLSL} varying vec3 vN, vV; varying float vY, vD; varying vec2 vP; void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); w.y += hillDy(w.xz); vec4 mv = viewMatrix * w; vN = normalize(mat3(viewMatrix) * mat3(instanceMatrix) * normal); vV = -mv.xyz; vD = -mv.z; vY = position.y / ${LAMP_H.toFixed(1)}; vP = w.xz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vN, vV; varying float vY, vD; varying vec2 vP; uniform vec3 uColor; uniform float uGain, uTime;
        void main(){ float e = abs(dot(normalize(vN), normalize(vV))); float a = pow(e, 2.6) * pow(clamp(vY, 0.0, 1.0), 1.5) * uGain;
          a *= 0.8 + 0.2 * sin(vP.x * 0.9 + uTime * 1.7 + vY * 9.0); a *= smoothstep(1.5, 9.0, vD) * exp(-vD * 0.008);
          gl_FragColor = vec4(uColor * a, 1.0); }`,
    });
    this.cones = this._instanced(cone, this.coneMat, n, { layer: LAYER_NO_REFLECT });
    this.halos = this._instanced(new THREE.PlaneGeometry(1, 1), haloMaterial(this.lampColor, 0.95), n);

    this._field(LAMP_SPACING, (i, slot, s) => {
      const right = ((i % 2) + 2) % 2 === 0, side = right ? 1 : -1;
      const m = this._matrix(s, side * LAMP_LAT, 0, right ? 0 : Math.PI);
      this.poles.setMatrixAt(slot, m); this.lens.setMatrixAt(slot, m); this.cones.setMatrixAt(slot, m);
      this.halos.setMatrixAt(slot, this._matrix(s, side * LAMP_LAT, LAMP_H + 0.05, 0, 3.4));
    }, { meshes: [this.poles, this.lens, this.cones, this.halos] });

    // Luces reales para autos y personajes: siguen a las 4 farolas más cercanas al jugador.
    this.spots = Array.from({ length: 4 }, () => {
      const l = new THREE.SpotLight(this.lampColor, 0, 34, 1.12, 0.7, 1.6);
      this.group.add(l, l.target); return l;
    });
  }

  _updateSpots(ps) {
    const k0 = Math.floor(ps / LAMP_SPACING) - 1;
    let best = null, bd = 1e9;
    for (let k = k0; k < k0 + 4; k++) {
      const l = this.spots[((k % 4) + 4) % 4], s = k * LAMP_SPACING, side = ((k % 2) + 2) % 2 === 0 ? 1 : -1;
      this.path.toWorld(s, side * LAMP_LAT, LAMP_H, l.position); this.path.toWorld(s, side * (LAMP_LAT - 2), 0, l.target.position);
      l.position.y += relieve.dy(l.position.x, l.position.z); l.target.position.y += relieve.dy(l.target.position.x, l.target.position.z);
      l.target.updateMatrixWorld();
      l.intensity = 270 * this.lampLevel * (1 - smoothstep(LAMP_SPACING * 1.25, LAMP_SPACING * 2, Math.abs(s - ps)));
      l.castShadow = false;
      const dist = Math.abs(s - ps);
      if (l.intensity > 30 && dist < bd) { bd = dist; best = l; }
    }
    if (best && this.shadowSpots && this.lampLevel > 0.3) {
      best.castShadow = true;
      if (best.shadow.mapSize.x !== 512) {
        best.shadow.mapSize.set(512, 512);
        best.shadow.bias = -0.0005;
        best.shadow.normalBias = 0.03;
        best.shadow.map?.dispose(); best.shadow.map = null;
      }
    }
  }

  _posts() {
    const g = box(0.12, 0.95, 0.16, { color: 0x6d757b, rough: 0.5, metal: 0.8, pos: [0, 0.42, 0] });
    const step = 4, off = () => _m.makeScale(0, 0, 0), n = (Math.ceil((VIEW_AHEAD * 0.6 + VIEW_BEHIND) / step) + 1) * 2, m = this._instanced(g, vertexPBR(), n);
    this._field(step, (i, slot, s) => { const u = this.stage.real || this.stage.urban > 0.5; m.setMatrixAt(slot * 2, u ? off() : this._matrix(s, 15.27, 0)); m.setMatrixAt(slot * 2 + 1, u ? off() : this._matrix(s, -15.27, 0)); }, { meshes: [m], ahead: VIEW_AHEAD * 0.6 });
  }

  // ------------------------------------------------------------------ vegetación
  _vegetation() {
    const leafMat = (tex) => foliageMaterial(tex, this.time);
    const N = 110;
    const types = { conifer: coniferTree(), leafy: leafyTree(), palm: palmTree() };
    const tex = { conifer: coniferTexture(), leafy: leafyTexture(), palm: palmTexture() };
    const bark = vertexPBR(), barkCompile = bark.onBeforeCompile;
    bark.onBeforeCompile = (sh) => { barkCompile(sh); sh.uniforms.uTime = this.time; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND}`); };
    bark.customProgramCacheKey = () => 'bark';
    this.trees = {};
    for (const k of Object.keys(types)) this.trees[k] = [this._instanced(types[k].leaves, leafMat(tex[k]), N, { cast: true }), this._instanced(types[k].trunk, bark, N, { cast: true })];
    this.treeField = this._field(650 / (N - 1), (i, slot, s) => {
      const set = this.trees[this.stage.tree], h = hash(i, 1), side = hash(i, 2) < 0.5 ? 1 : -1, u = this.stage.urban;
      if (this.real) { // árboles del barrio: uno por casilla, ya ubicados sin pisar casas ni calles
        const k = this.real.trees[i - this.real.treeFirst] / 20, q = (0.5 + h * 0.3) * (this.real.treeSize ?? 1); const m = k ? this._matrix(s, k, 0, hash(i, 4) * 6.28, q * (Math.abs(k) < 16 ? 0.95 : 1.3), q * (Math.abs(k) < 16 ? 1.1 : 1.35)) : _m.makeScale(0, 0, 0);
        set[0].setMatrixAt(slot, m); set[1].setMatrixAt(slot, m); set[0].instanceMatrix.needsUpdate = set[1].instanceMatrix.needsUpdate = true; return;
      }
      const lat = side * (u > 0.5 ? 17 + h * 1.5 : 18.5 + Math.pow(hash(i, 3), 1.6) * 30), sc = u > 0.5 ? 0.62 + h * 0.2 : 0.75 + h * 0.65;
      const m = this._matrix(s + hash(i, 5) * 4, lat, -0.1, hash(i, 4) * 6.28, sc * (0.9 + hash(i, 6) * 0.25), sc);
      if (u > 0.5 && i % 3) m.makeScale(0, 0, 0);
      set[0].setMatrixAt(slot, m); set[1].setMatrixAt(slot, m); set[0].instanceMatrix.needsUpdate = set[1].instanceMatrix.needsUpdate = true;
    });

    const bushes = this._instanced(leafyTree(true).leaves, leafMat(tex.leafy), 74);
    this._field(9, (i, slot, s) => {
      const side = hash(i, 11) < 0.5 ? 1 : -1, w = 0.3 + hash(i, 12) * 0.34, m = this._matrix(s, side * (16.6 + hash(i, 13) * 5), -0.25, hash(i, 14) * 6, w * 1.25, w * 0.95);
      if (this.stage.real || this.stage.urban > 0.5 || hash(i, 15) < 0.25) m.makeScale(0, 0, 0);
      bushes.setMatrixAt(slot, m);
    }, { meshes: [bushes] });

    const blade = crossCards(1.1, 0.62), tufts = this._instanced(blade, leafMat(tuftTexture()), 760);
    this._field(0.22, (i, slot, s) => {
      const side = hash(i, 21) < 0.5 ? 1 : -1, h = 0.55 + hash(i, 22) * 0.8, m = this._matrix(s, side * (15.4 + Math.pow(hash(i, 23), 2) * 9), 0, hash(i, 24) * 6, h);
      if (this.stage.urban > 0.5 && !this.stage.wild) m.makeScale(0, 0, 0);
      tufts.setMatrixAt(slot, m);
    }, { meshes: [tufts], ahead: 152, behind: 14 });
  }

  // ------------------------------------------------------------------ edificios
  _buildings() {
    const g = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), step = 30, n = (Math.ceil((VIEW_AHEAD + VIEW_BEHIND) / step) + 1) * 4;
    const mesh = this.bldgCube = this._instanced(g, facadeMaterial({ uniforms: { ...this.env.facadeUniforms, uLitGain: { value: 1.25 } } }), n);
    this.bldgSets = null; this.bldgN = n; this.bldgAt = []; // por hueco: { s, half, arch, lod, m } o null
    const Z = new THREE.Matrix4().makeScale(0, 0, 0);
    this.bldgField = this._field(step, (i, slot, s) => {
      const u = this.stage.urban;
      [-1, 1].forEach((side, k) => {
        const a = hash(i, 31 + k), b = hash(i, 33 + k), c = hash(i, 35 + k), at = slot * 4 + k * 2;
        const w = 15 + a * 14, d = lerp(17 + b * 9, 27.5, u), h = lerp(7 + c * c * 34, 16 + c * c * 72, u);
        const lat = side * (lerp(36 + a * 26, 18.6, u) + w / 2), on = hash(i, 37 + k) < this.stage.density;
        const yaw = side > 0 ? Math.PI : 0;
        const m0 = on ? this._matrix(s, lat, -4, yaw, w, h + 4, d).clone() : Z;
        const m1 = on && h > 24 ? this._matrix(s, lat, h - 0.5, yaw, w * 0.62, h * 0.22, d * 0.62).clone() : Z;
        mesh.setMatrixAt(at, m0);
        mesh.setMatrixAt(at + 1, m1);
        if (this.bldgSets) { this.bldgAt[slot * 2 + k] = on ? { s, half: w / 2, arch: Math.floor(hash(i, 39 + k) * this.bldgSets.length), lod: 0, m: m0 } : null; this.bldgDirty = true; }
      });
    }, { meshes: [mesh] });
  }
  /** Elige el nivel de cada edificio y reparte las instancias: cada malla dibuja sólo las que usa. */
  _updateBuildings(s) {
    if (!this.bldgSets) return;
    for (const b of this.bldgAt) if (b) { const l = pickLod(camDist(b.s - s, b.half), b.lod, LOD_DIST.building); if (l !== b.lod) { b.lod = l; this.bldgDirty = true; } }
    if (!this.bldgDirty) return; this.bldgDirty = false;
    for (const levels of this.bldgSets) for (const list of levels) for (const im of list) im.count = 0;
    for (const b of this.bldgAt) if (b) { const levels = this.bldgSets[b.arch]; for (const im of levels[Math.min(b.lod, levels.length - 1)]) im.setMatrixAt(im.count++, b.m); }
    for (const levels of this.bldgSets) for (const list of levels) for (const im of list) { im.visible = im.count > 0; im.instanceMatrix.needsUpdate = true; }
  }

  // ------------------------------------------------------------------ carteles
  _signs() {
    const metal = { color: 0x77828a, rough: 0.38, metal: 0.9 }, P = 12.9, parts = [];
    for (const x of [-P, P]) parts.push(cyl(0.2, 0.24, 9.6, 14, { ...metal, pos: [x, 4.8, 0] }), cyl(0.36, 0.4, 0.6, 14, { ...metal, pos: [x, 0.3, 0] }));
    for (const y of [7.1, 9.1]) for (const z of [-0.35, 0.35]) parts.push(rod([-P, y, z], [P, y, z], 0.065, metal));
    for (let i = 0; i < 16; i++) { const x0 = -P + (i / 16) * 2 * P, x1 = x0 + P / 8; for (const z of [-0.35, 0.35]) parts.push(rod(i % 2 ? [x0, 9.1, z] : [x0, 7.1, z], i % 2 ? [x1, 7.1, z] : [x1, 9.1, z], 0.035, metal, 6)); }
    for (let i = 0; i < 4; i++) parts.push(box(1.1, 0.1, 0.3, { color: 0xffe8c0, glow: 5, pos: [2.4 + i * 2.3, 6.1, 1.25] }), rod([2.4 + i * 2.3, 6.15, 1.2], [2.4 + i * 2.3, 6.5, 0.4], 0.03, metal, 6));
    const frame = merge(parts), mat = vertexPBR();
    this.gantries = Array.from({ length: 2 }, () => {
      const g = new THREE.Group(), f = new THREE.Mesh(frame, mat);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 3.6), this._sign(new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.42 }), 0.42, 0));
      const back = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.6, 0.08), new THREE.MeshStandardMaterial({ color: 0x5a6267, metalness: 0.8, roughness: 0.5 }));
      sign.position.set(5.8, 8.3, 0.52); back.position.set(5.8, 8.3, 0.47);
      f.castShadow = back.castShadow = true;
      g.add(f, sign, back); g.sign = sign; this.group.add(g); return g;
    });
    this.signField = this._field(440, (i, slot, s) => {
      const g = this.gantries[slot % 2]; g.visible = s > 40 && !this.real;
      this._place(g, s, 0, 0);
      const t = this.signTex[((i % this.signTex.length) + this.signTex.length) % this.signTex.length];
      g.sign.material.map = g.sign.material.emissiveMap = t; g.sign.material.needsUpdate = true;
    }, { ahead: 560, behind: 60 });
  }
  _place(obj, s, lat, y, yaw = 0) { this.path.toWorld(s, lat, y, obj.position); obj.rotation.set(0, -this.path.heading(s) + yaw, 0); }

  _billboards() {
    const tex = billboardTextures(), metal = { color: 0x4d5559, rough: 0.5, metal: 0.7 };
    const frame = merge([cyl(0.2, 0.24, 6, 12, { ...metal, pos: [-2.4, 3, -0.3] }), cyl(0.2, 0.24, 6, 12, { ...metal, pos: [2.4, 3, -0.3] }), box(9.3, 4.8, 0.3, { ...metal, pos: [0, 6.8, -0.2] }), box(9.6, 0.08, 1, { ...metal, pos: [0, 4.3, 0.2] }),
      ...[-3, 0, 3].map((x) => box(0.7, 0.08, 0.16, { color: 0xfff0d8, glow: 6, pos: [x, 4.32, 0.75] }))]), mat = vertexPBR();
    const boards = Array.from({ length: 5 }, () => { const g = new THREE.Group(), f = new THREE.Mesh(frame, mat), p = new THREE.Mesh(new THREE.PlaneGeometry(9, 4.5), this._sign(new THREE.MeshStandardMaterial({ roughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.95 }), 0.95, 0.1)); p.position.set(0, 6.8, 0); g.add(f, p); g.panel = p; this.group.add(g); return g; });
    this._field(165, (i, slot, s) => {
      const g = boards[slot % 5]; g.visible = !this.real; const side = hash(i, 41) < 0.65 ? 1 : -1;
      this._place(g, s, side * (21.5 + hash(i, 42) * 3), 0, -side * 0.22);
      const t = tex[Math.floor(hash(i, 43) * tex.length)]; g.panel.material.map = g.panel.material.emissiveMap = t; g.panel.material.needsUpdate = true;
    }, { offset: 70 });
  }

  _overpass() {
    const con = { color: 0x55585a, rough: 0.6 }, parts = [box(150, 1.5, 13, { ...con, pos: [0, 8, 0] })];
    for (const z of [-6.4, 6.4]) parts.push(box(150, 1, 0.3, { ...con, color: 0x66696b, pos: [0, 9.2, z] }));
    for (const x of [-14.2, 14.2]) for (const z of [-4, 0, 4]) parts.push(cyl(0.6, 0.65, 7.4, 20, { ...con, pos: [x, 3.7, z] }));
    for (const x of [-14.2, 14.2]) parts.push(box(2, 1, 11.5, { ...con, pos: [x, 7, 0] }));
    for (const x of [-7, 0, 7]) parts.push(box(2.4, 0.08, 0.3, { color: 0xffd9a0, glow: 7, pos: [x, 7.2, 0] }));
    this.overpass = new THREE.Mesh(merge(parts), vertexPBR()); this.overpass.castShadow = this.overpass.receiveShadow = true; this.group.add(this.overpass);
    // Un solo puente: el campo abarca 2 índices y el último en colocarse es siempre el próximo por delante.
    this._field(1320, (i, slot, s) => { this._place(this.overpass, s, 0, 0); this.overpass.visible = s > 100 && !this.real; }, { offset: 660, ahead: 620, behind: 100 });
  }

  // ------------------------------------------------------------------ rampas
  _ramps() {
    const make = (w) => {
      const L = 6.4, H = 1.55, n = 14, parts = [], v = [], hAt = (u) => H * Math.pow(u, 1.45);
      for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, za = L / 2 - a * L, zb = L / 2 - b * L, ya = hAt(a), yb = hAt(b), x = w / 2;
        v.push(-x, ya, za, x, ya, za, x, yb, zb, -x, ya, za, x, yb, zb, -x, yb, zb); // cubierta
        for (const s of [-1, 1]) { const q = [[s * x, 0, za], [s * x, 0, zb], [s * x, yb, zb], [s * x, ya, za]]; const o = s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; for (const k of o) v.push(...q[k]); } }
      const x = w / 2, z = -L / 2; v.push(-x, 0, z, -x, H, z, x, H, z, -x, 0, z, x, H, z, x, 0, z);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
      parts.push(part(g, { color: 0x7b858c, rough: 0.42, metal: 0.6 }));
      for (let i = 1; i < 6; i++) { const u = i / 6, y = hAt(u) + 0.018, pitch = Math.atan2(hAt(u + 0.02) - hAt(u - 0.02), 0.04 * L); for (const s of [-1, 1]) parts.push(box(w * 0.42, 0.02, 0.16, { color: 0xffb000, glow: 1.5, rough: 0.4, pos: [s * w * 0.2, y, L / 2 - u * L + 0.12], rot: [pitch, -s * 0.5, 0] })); }
      for (const s of [-1, 1]) parts.push(box(0.05, 0.05, 0.05, { color: 0xffffff, pos: [s * x, 0.05, L / 2] }), cyl(0.07, 0.07, 0.12, 10, { color: 0xff7a10, glow: 9, pos: [s * (x - 0.1), H + 0.08, z + 0.1] }));
      return { geo: merge(parts), w, L, H, hAt };
    };
    const kinds = [make(1.5), make(2.7)], mat = vertexPBR();
    const N = Math.ceil(LINE_VIEW / LINE_GAP) + 1, mesh = (geo) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; m.visible = false; this.group.add(m); return m; };
    const pool = this.ramps = Array.from({ length: N * 2 }, () => ({ mesh: mesh(kinds[0].geo), s: -1e6, lat: 0, w: 0, L: 1 }));
    // Baranda de tubo para grindear.
    const steel = { color: 0xc9a227, rough: 0.38, metal: 0.55 }, dark = { color: 0x3a4046, rough: 0.45, metal: 0.8 };
    const railGeo = merge([tube([[0, 0.3, RAIL_L / 2 + 0.35], [0, 0.6, RAIL_L / 2], [0, RAIL_H, RAIL_L / 2 - 0.5], [0, RAIL_H, 0], [0, RAIL_H, 0.5 - RAIL_L / 2], [0, 0.6, -RAIL_L / 2], [0, 0.3, -RAIL_L / 2 - 0.35]], 0.045, steel, 40, 12),
      ...Array.from({ length: 7 }, (_, i) => (i / 6 - 0.5) * (RAIL_L - 0.8)).flatMap((z) => [cyl(0.03, 0.03, RAIL_H, 10, { ...dark, pos: [0, RAIL_H / 2, z] }), cyl(0.09, 0.09, 0.02, 14, { ...dark, pos: [0, 0.01, z] })]),
      ...[-1, 1].map((e) => box(0.05, 0.05, 0.05, { color: 0xff7a10, glow: 7, pos: [0, 0.34, e * (RAIL_L / 2 + 0.36)] }))]);
    this.rails = Array.from({ length: N }, () => ({ mesh: mesh(railGeo), s0: -1e6, s1: -1e6, lat: 0, y: 0 }));
    // Sólo donde no circulan autos: la doble línea amarilla o la acera derecha. Tres figuras: rampa suelta, baranda suelta
    // y línea completa (rampa -> baranda -> rampa) para encadenar trucos sin tocar el piso.
    this._field(LINE_GAP, (i, slot, s) => {
      const h = hash(i, 51), walk = hash(i, 53) < 0.55, lat = walk ? 12.35 : 0, base = walk ? CURB_H : 0, k = kinds[walk ? 1 : 0], on = s > 60, line = h > 0.55, len = line ? 50 : 0, ok = (x) => { for (let q = -10; q <= len + 24; q += 8) if (nearCrossing(x + q, 9)) return false; return true; };
      const S = [hash(i, 52) * 28, 0, 14, 28, 40].map((d) => s + d).find(ok), free = S !== undefined; // nunca encima de una cebra
      const ramp = (r, at, show) => {
        r.mesh.visible = show; r.s = -1e6; if (!show) return;
        Object.assign(r, k, { s: at, lat, base });
        if (r.glb) { r.glb.scale.set(k.w / 2.7, 1, 1); r.mesh.geometry = r.emptyGeo; }
        else r.mesh.geometry = k.geo;
        this._place(r.mesh, at, lat, base);
      };
      ramp(pool[slot * 2], S, free && on && (line || h < 0.33)); ramp(pool[slot * 2 + 1], S + 50, free && on && line);
      const r = this.rails[slot], c = S + (line ? 22 : 0), show = free && on && h >= 0.33; r.mesh.visible = show; r.s0 = r.s1 = -1e6;
      if (show) { Object.assign(r, { s0: c - RAIL_L / 2, s1: c + RAIL_L / 2, lat, y: base + RAIL_H }); this._place(r.mesh, c, lat, base); }
    }, { offset: 40, ahead: LINE_VIEW - VIEW_BEHIND });
  }
  /** Tronco o auto estacionado sobre el cantero, o null: { lat }. */
  solidAt(s, lat) {
    const R = this.real, a = Math.abs(lat); if (!R || a < calzada.half(s) - 0.4 || a > 11.2) return null; const step = 650 / 109, i = Math.round(s / step), k = (R.trees[i - R.treeFirst] ?? 0) / 20;
    if (k && Math.abs(k) < 11 && Math.abs(i * step - s) < 0.9 && Math.abs(k - lat) < 0.6) return { lat: k };
    for (const p of R.solids ?? []) if (Math.abs(p[0] - s) < p[2] && Math.abs(p[1] - lat) < p[3]) return { lat: p[1] }; return null;
  }
  /** Baranda a menos de `reach` metros de costado, o null. */
  railAt(s, lat, reach) { for (const r of this.rails) if (s >= r.s0 && s <= r.s1 && Math.abs(lat - r.lat) < reach) return r; return null; }
  /** Altura de rampa bajo un punto, o null. */
  rampAt(s, lat) {
    for (const r of this.ramps) {
      const u = (s - r.s) / r.L + 0.5;
      if (u >= 0 && u <= 1 && Math.abs(lat - r.lat) < r.w / 2 + 0.15) return { y: r.base + r.hAt(u), slope: (r.H * 1.45 * Math.pow(Math.max(u, 0.01), 0.45)) / r.L, u, r };
    }
    return null;
  }

  // ------------------------------------------------------------------ recogibles
  _pickups() {
    const dark = { color: 0x22262a, rough: 0.4, metal: 0.6 };
    const defs = {
      vida: merge([cyl(0.13, 0.13, 0.42, 18, { color: 0x18c964, glow: 0.7, rough: 0.25, metal: 0.4 }), cyl(0.12, 0.13, 0.05, 18, { color: 0xdddddd, metal: 1, rough: 0.2, pos: [0, 0.23, 0] }), box(0.05, 0.16, 0.28, { color: 0xffffff, glow: 1 }), box(0.28, 0.05, 0.05, { color: 0xffffff, glow: 1 })]),
      bate: merge([cyl(0.075, 0.035, 0.6, 14, { color: 0xb07a3c, rough: 0.35, pos: [0, 0.18, 0] }), cyl(0.028, 0.026, 0.3, 12, { ...dark, pos: [0, -0.26, 0] }), cyl(0.045, 0.045, 0.03, 12, { ...dark, pos: [0, -0.42, 0] })]),
      cadena: merge(Array.from({ length: 11 }, (_, i) => part(new THREE.TorusGeometry(0.055, 0.017, 8, 14), { color: 0xc4ccd2, metal: 1, rough: 0.2, scale: [0.72, 1.15, 1], rot: [0, i % 2 ? 1.57 : 0, 0], pos: [Math.sin(i * 0.5) * 0.1, i * 0.09 - 0.45, 0] }))),
      turbo: merge([rbox(0.3, 0.42, 0.18, 0.05, dark), box(0.12, 0.05, 0.08, { color: 0xc9a33b, metal: 1, rough: 0.25, pos: [0, 0.235, 0] }), ...[0, 1, 2].map((i) => box(0.2, 0.07, 0.2, { color: 0x29b8ff, glow: 4, pos: [0, -0.12 + i * 0.12, 0] }))]),
    };
    const mat = vertexPBR(), names = Object.keys(defs), tint = { vida: 0x22ff88, bate: 0xffb040, cadena: 0xcfe3ff, turbo: 0x30b0ff };
    const ring = new THREE.RingGeometry(0.5, 0.58, 40).rotateX(-Math.PI / 2);
    const glbPickups = {};
    this.pickups = Array.from({ length: 8 }, () => {
      const g = new THREE.Group(), it = new THREE.Mesh(defs.vida, mat), r = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      it.position.y = 0.85; it.scale.setScalar(1.35); it.castShadow = true; r.position.y = 0.03; g.add(it, r); this.group.add(g);
      return { group: g, item: it, ring: r, s: -1e6, lat: 0, type: 'vida', taken: false, glbNode: null };
    });
    const swapPickup = (p) => {
      if (p.glbNode) { p.group.remove(p.glbNode); p.glbNode = null; }
      const proto = glbPickups[p.type];
      if (proto) {
        const node = propMesh(proto);
        node.position.y = 0.85; node.scale.setScalar(1.35);
        p.group.add(node); p.glbNode = node; p.item.visible = false;
      } else p.item.visible = true;
    };
    names.forEach((t) => loadModel(`pickup_${t}`).then((g) => {
      if (!g) return;
      glbPickups[t] = g;
      for (const p of this.pickups) if (p.type === t) swapPickup(p);
    }));
    const lanes = [1.75, 3.5, 5.25, 7, 8.75, 12.3, -1.75, 0];
    this._field(88, (i, slot, s) => {
      const p = this.pickups[slot % 8], t = names[[0, 3, 1, 3, 0, 2, 3][Math.floor(hash(i, 61) * 7)]];
      p.s = s > 50 ? s + hash(i, 62) * 40 : -1e6; p.lat = lanes[Math.floor(hash(i, 63) * lanes.length)]; if (p.lat < 12 && p.lat > calzada.half(p.s) - 0.7) p.lat = p.lat > 8 ? 12.3 : calzada.half(p.s) - 0.9; p.type = t; p.taken = false;
      p.item.geometry = defs[t]; swapPickup(p); p.ring.material.color.set(tint[t]).multiplyScalar(2.5); p.group.visible = s > 50;
      if (s > 50) this._place(p.group, p.s, p.lat, Math.abs(p.lat) > calzada.half(p.s) ? CURB_H : 0);
    }, { offset: 60 });
  }

  _finish() {
    const [c, x] = makeCanvas(1024, 128);
    for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#eee'; x.fillRect(i * 32, j * 32, 32, 32); }
    x.fillStyle = '#d8121f'; x.fillRect(330, 0, 364, 128); x.fillStyle = '#fff'; x.font = '900 104px Arial Black, Arial'; x.textAlign = 'center'; x.fillText('META', 512, 102);
    const t = canvasTexture(c, { srgb: true, repeat: false }), P = 11.6, m = { color: 0x20242a, rough: 0.4, metal: 0.8 };
    const frame = new THREE.Mesh(merge([rbox(0.8, 9, 0.8, 0.1, { ...m, pos: [-P, 4.5, 0] }), rbox(0.8, 9, 0.8, 0.1, { ...m, pos: [P, 4.5, 0] }), ...[-1, 1].map((s) => box(0.1, 8, 0.1, { color: 0xff2030, glow: 9, pos: [s * (P - 0.42), 4.4, 0.42] }))]), vertexPBR());
    const ban = new THREE.Mesh(new THREE.BoxGeometry(P * 2, 2.6, 0.5), this._sign(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.4 }), 1.1, 0.25)); ban.position.y = 8;
    this.finish = new THREE.Group(); this.finish.add(frame, ban); this.group.add(this.finish);
  }

  _loadGLBProps() {
    const emptyGeo = new THREE.BufferGeometry();
    loadModel('ramp').then((g) => {
      if (!g) return;
      for (const r of this.ramps) {
        const node = propMesh(g);
        r.glb = node; r.emptyGeo = emptyGeo;
        node.scale.set(r.w ? r.w / 2.7 : 1, 1, 1);
        r.mesh.add(node);
        if (r.mesh.visible) r.mesh.geometry = emptyGeo;
      }
    });
    loadModel('rail').then((g) => {
      if (!g) return;
      for (const r of this.rails) {
        const node = propMesh(g);
        r.mesh.geometry = emptyGeo;
        r.mesh.add(node);
      }
    });
    loadModel('lamp').then((g) => {
      if (!g) return;
      let poleGeo = null, lensGeo = null;
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        if (/pole/i.test(o.name)) poleGeo = bakeModel(o).geometry;
        else if (/lens/i.test(o.name)) { lensGeo = o.geometry; }
      });
      if (poleGeo) this.poles.geometry = poleGeo;
      if (lensGeo) this.lens.geometry = lensGeo;
    });
    Promise.all(['bldg_tower', 'bldg_classic', 'bldg_modern'].map((k) => loadModel(k))).then((gltfs) => {
      if (gltfs.some((x) => !x)) return;
      const sets = [], mat = buildingMaterial(), depth = buildingDepthMaterial();
      const level = (g) => { const im = this._instanced(bakeModel(g.scene, { panes: true }).geometry, mat, this.bldgN, { cast: true, receive: true }); im.customDepthMaterial = depth; im.count = 0; return [im]; };
      gltfs.forEach((gltf, arch) => {
        const levels = [level(gltf)]; sets.push(levels);
        loadLods(['bldg_tower', 'bldg_classic', 'bldg_modern'][arch]).then((l) => { if (l) { for (const g of l) levels.push(level(g)); this.bldgDirty = true; } });
      });
      this.bldgSets = sets;
      this.bldgCube.visible = false;
      this.bldgField.reset();
    });
  }

  // ------------------------------------------------------------------
  setStage(stage) {
    this.stage = stage; this.real = stage.real ? realStage(stage.id) : null;
    for (const [k, set] of Object.entries(this.trees)) for (const m of set) m.visible = k === stage.tree;
    this.signTex?.forEach((t) => t.dispose());
    this.signTex = stage.exits.map((e) => highwaySign(stage.name, e));
    for (const f of this.fields) f.reset();
    this._place(this.finish, stage.length, 0, 0);
  }

  /** Alumbrado y carteles según la hora. Apagadas, las luminarias quedan como vidrio gris. */
  setLook(look) {
    const L = this.lampLevel = look.lamps; this.roadUniforms.uLampColor.value.copy(this.lampColor).multiplyScalar(6.2 * L);
    this.lensMat.color.copy(this.lampColor).multiplyScalar(20 * L).addScalar(0.35 * (1 - L)); this.halos.material.uniforms.uGain.value = 0.95 * L; this.coneGain.value = 0.16 * L * (0.3 + 0.7 * look.cover);
    LOOK.uNightLit.value = 0.05 + 1.15 * L; LOOK.uWinLit.value = look.lit;
    for (const [mats, on, off] of this.signs) for (const m of mats) m.emissiveIntensity = off + (on - off) * L;
  }

  update(s, time) {
    this.time.value = time;
    for (const f of this.fields) f.update(s);
    this._updateBuildings(s); this._updateSpots(s);
    this.finish.visible = Math.abs(this.stage.length - s) < 620;
    for (const p of this.pickups) if (p.group.visible) {
      const target = p.glbNode ?? p.item;
      target.rotation.set(0.25, time * 2.2, 0.2);
      target.position.y = 0.85 + Math.sin(time * 3 + p.s) * 0.08;
    }
  }
}

const propGeo = new WeakMap(); let propMat;
/** Accesorio .glb (rampa, baranda, recogible) fundido en una malla: una llamada de dibujo. */
function propMesh(gltf) {
  if (!propGeo.has(gltf)) propGeo.set(gltf, bakeModel(gltf.scene).geometry);
  const m = new THREE.Mesh(propGeo.get(gltf), (propMat ??= vertexPBR({ side: THREE.DoubleSide }))); m.castShadow = m.receiveShadow = true; return m;
}

/** Halo aditivo siempre de cara a la cámara (instanciado). La escala de la instancia es su diámetro. */
export function haloMaterial(color, gain) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uColor: { value: color }, uGain: { value: gain } },
    vertexShader: `${HILL_GLSL} varying vec2 vUvH; varying float vD; void main(){ vUvH = uv * 2.0 - 1.0; vec4 w = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); w.y += hillDy(w.xz); vec4 c = viewMatrix * w;
      vD = -c.z; float k = length(instanceMatrix[0].xyz) * (1.0 + vD * 0.006); c.xy += position.xy * k; c.z += 0.3; gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying vec2 vUvH; varying float vD; uniform vec3 uColor; uniform float uGain;
      void main(){ float r = length(vUvH); float a = pow(max(1.0 - r, 0.0), 3.0) + 0.6 * exp(-r * r * 90.0); gl_FragColor = vec4(uColor * a * uGain * exp(-vD * 0.0035), 1.0); }`,
  });
}

// ====================================================================== árboles procedurales
/** Lista de tarjetas -> geometría con normales "infladas" (sombreado de volumen, no de plano). */
function cards(list) {
  const pos = [], nor = [], uv = [], col = [], idx = [], v = new THREE.Vector3();
  for (const { m, w, h, bend = 0, n, ao = 1, seg = 1 } of list) {
    const base = pos.length / 3;
    for (let j = 0; j <= seg; j++) for (const x of [-0.5, 0.5]) {
      const t = j / seg; v.set(x * w, t * h, -bend * t * t * h).applyMatrix4(m);
      pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); uv.push(x + 0.5, t); const a = ao * (0.65 + 0.35 * t); col.push(a, a, a);
    }
    for (let j = 0; j < seg; j++) { const a = base + j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}
const cardMatrix = (x, y, z, yaw, pitch, roll = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')), new THREE.Vector3(1, 1, 1));

function coniferTree() {
  const H = 13, list = [];
  for (let l = 0; l < 27; l++) {
    const t = l / 26, y = 1.5 + t * (H - 2.2), r = (1 - t) * 3.3 + 0.55, n = Math.round(lerp(8, 4, t));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + l * 1.9 + hash(l * 20 + i, 71) * 0.5, len = r * (0.85 + hash(l * 20 + i, 72) * 0.3);
      const nrm = new THREE.Vector3(-Math.sin(a) * 0.8, 0.65, -Math.cos(a) * 0.8).normalize();
      list.push({ m: cardMatrix(0, y, 0, a, -1.42 - 0.25 * (1 - t) + t * 0.55, (hash(l * 20 + i, 73) - 0.5) * 2.2), w: len * 0.95, h: len, n: nrm, ao: 0.55 + 0.5 * t, seg: 1 });
    }
  }
  for (const a of [0, 1.05, 2.1]) list.push({ m: cardMatrix(0, H - 1.5, 0, a, 0), w: 0.9, h: 1.7, n: new THREE.Vector3(0, 1, 0) });
  return { leaves: cards(list), trunk: cyl(0.05, 0.24, H, 8, { color: 0x2b2019, rough: 0.75, pos: [0, H / 2, 0] }) };
}
export function leafyTree(bush = false) {
  const list = [];
  if (bush) {
    for (let i = 0; i < 42; i++) {
      const u = hash(i, 81) * 2 - 1, a = i * 2.39996, r = 0.5 + 0.5 * Math.cbrt(hash(i, 82)), q = Math.sqrt(1 - u * u), d = new THREE.Vector3(q * Math.cos(a), u, q * Math.sin(a)), s = 1.9 + hash(i, 83) * 1.0;
      list.push({ m: cardMatrix(d.x * 2.1 * r, 1.5 + d.y * 1.5 * r, d.z * 2.1 * r, Math.atan2(d.x, d.z) + (hash(i, 84) - 0.5) * 1.6, -u * 0.6).multiply(new THREE.Matrix4().makeTranslation(0, -s / 2, 0)), w: s, h: s, n: d.clone().add(new THREE.Vector3(0, 0.55, 0)).normalize(), ao: 0.55 + 0.45 * (u * 0.5 + 0.5) });
    }
    return { leaves: cards(list), trunk: cyl(0.08, 0.14, 1.2, 7, { color: 0x4b4034, rough: 0.85, pos: [0, 0.6, 0] }) };
  }
  // Copa orgánica en varios lóbulos (estilo plátano montevideano), en lugar de una esfera rígida.
  const lobes = [
    [0.0, 7.6, 0.0, 2.5, 2.0, 2.5, 22],
    [1.7, 6.6, 0.7, 2.1, 1.7, 2.1, 15],
    [-1.6, 6.4, 1.1, 2.0, 1.6, 2.0, 14],
    [0.3, 6.5, -1.7, 2.1, 1.7, 2.1, 14],
    [-1.1, 7.1, -1.1, 1.8, 1.5, 1.8, 11],
  ];
  let idx = 0;
  for (const [cx, cy, cz, rx, ry, rz, cnt] of lobes) {
    for (let i = 0; i < cnt; i++, idx++) {
      const u = hash(idx, 81) * 2 - 1, a = idx * 2.39996, r = 0.45 + 0.55 * Math.cbrt(hash(idx, 82)), q = Math.sqrt(1 - u * u);
      const d = new THREE.Vector3(q * Math.cos(a), u, q * Math.sin(a)), s = 2.0 + hash(idx, 83) * 1.15;
      const px = cx + d.x * rx * r, py = cy + d.y * ry * r, pz = cz + d.z * rz * r;
      const nrm = new THREE.Vector3(px * 0.25 + d.x * 0.5, 0.75 + d.y * 0.45, pz * 0.25 + d.z * 0.5).normalize();
      list.push({ m: cardMatrix(px, py, pz, Math.atan2(d.x, d.z) + (hash(idx, 84) - 0.5) * 1.8, -u * 0.65).multiply(new THREE.Matrix4().makeTranslation(0, -s / 2, 0)), w: s, h: s, n: nrm, ao: (0.5 + 0.5 * clamp((py - 4.4) / 4.6)) * (0.62 + 0.38 * clamp(Math.hypot(px, (py - 6.8) * 1.15, pz) / 3.1)) });
    }
  }
  const bark = { color: 0x625a4c, rough: 0.86 }, limb = { color: 0x524b3f, rough: 0.88 };
  return {
    leaves: cards(list),
    trunk: merge([
      cyl(0.18, 0.29, 4.4, 9, { ...bark, pos: [0, 2.2, 0] }),
      cyl(0.27, 0.36, 0.65, 9, { ...limb, pos: [0, 0.32, 0] }),
      rod([0, 3.9, 0], [1.6, 6.4, 0.6], 0.095, bark),
      rod([0, 3.8, 0], [-1.5, 6.2, 1.0], 0.09, bark),
      rod([0, 4.1, 0], [0.2, 6.4, -1.6], 0.09, bark),
      rod([0, 4.3, 0], [-0.9, 6.8, -0.9], 0.075, limb),
    ]),
  };
}
export function palmTree() {
  const H = 10.5, list = [], top = new THREE.Vector3(0.9, H, 0.2);
  for (let i = 0; i < 24; i++) { const a = i * 2.39996, lift = hash(i, 91); list.push({ m: cardMatrix(top.x, top.y, top.z, a, -0.45 - lift * 1.15, (hash(i, 92) - 0.5) * 0.5), w: 1.5, h: 3.4 + hash(i, 93) * 0.7, bend: 0.42, seg: 5, n: new THREE.Vector3(-Math.sin(a) * 0.5, 0.85, -Math.cos(a) * 0.5).normalize(), ao: 1 - lift * 0.45 }); }
  return { leaves: cards(list), trunk: tube([[0, -0.2, 0], [0.12, H * 0.35, 0], [0.45, H * 0.7, 0.1], [0.9, H, 0.2]], 0.17, { color: 0x5a4c3b, rough: 0.85 }, 14, 9) };
}
function crossCards(w, h) {
  return cards([0, 1.05, 2.1].map((a) => ({ m: cardMatrix(0, -0.03, 0, a, 0), w, h, n: new THREE.Vector3(0, 1, 0.2).normalize() })));
}
