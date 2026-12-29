import * as THREE from 'three';
import { CURB_H, LAMP_SPACING } from '../config.js';
import { calzada, POST } from './Calzada.js';
import { clamp, damp, hash, lerp } from '../utils/math.js';
import { box, cyl, merge, rbox, rod, vertexPBR } from '../utils/geometry.js';
import { canvasTexture, makeCanvas } from './ProceduralTextures.js';
import { buildCharacterGeometry, buildGeometryFromGLB, CharacterRig, dress, pose } from '../entities/CharacterRig.js';
import { loadLods, loadModel } from '../assets/AssetLoader.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { LIVIANO } from '../rendering/Liviano.js';

const GAP = 190; // unas dos cuadras entre cruces
export const CROSS_SLOTS = 5; // cruces activos a la vez; el shader del asfalto pinta sus cebras
const PEDS = 12, GREEN = 10, AMBER = 1.8, RED = 10, STOP_LINE = 4.2;

let route = null;
/** Esquinas reales [s, semáforo, nombre] de un barrio, o null para los cruces procedurales. */
export function setRoute(list) { route = list; }
/** Acorta prefijos formales de OpenStreetMap para que el nomenclátor y el HUD se lean de un vistazo. */
export function shortStreet(name) {
  if (!name) return '';
  return name
    .replace(/^Ruta Nacional\s+/i, 'Ruta ')
    .replace(/^Brigadier General\s+/i, 'Brig. Gral. ')
    .replace(/^Avenida\s+/i, 'Av. ')
    .replace(/^Bulevar\s+/i, 'Bvar. ')
    .replace(/^Rambla\s+/i, 'Rbla. ')
    .replace(/^Camino\s+/i, 'Cno. ')
    .replace(/^Libertador\s+/i, 'Lib. ')
    .replace(/\bPresidente\s+/gi, 'Pte. ')
    .replace(/\bIngeniero\s+/gi, 'Ing. ')
    .replace(/\bDoctora\s+/gi, 'Dra. ')
    .replace(/\bDoctor\s+/gi, 'Dr. ')
    .replace(/\bGeneral\s+/gi, 'Gral. ')
    .replace(/\bCoronel\s+/gi, 'Cnel. ')
    .replace(/^Calle\s+/i, '');
}

/** Cruce i de la ciudad: posición y tipo salen sólo del índice. Esquiva pórticos, el puente y los postes de luz. */
export function crossingAt(i) {
  if (route) return route[i] ? { s: route[i][0], light: !!route[i][1], name: route[i][2] } : { s: -1e6, light: false, name: '', none: true }; // se acabaron las esquinas del barrio
  let s = (Math.floor((150 + i * GAP + hash(i, 71) * 46) / LAMP_SPACING) + 0.5) * LAMP_SPACING;
  const near = (step, off, r) => Math.abs(((((s - off) % step) + step * 1.5) % step) - step / 2) < r;
  for (let n = 0; n < 4 && (near(440, 0, 20) || near(1320, 660, 26)); n++) s += LAMP_SPACING;
  return { s, light: hash(i, 72) < 0.6, name: '' };
}
/** ¿Hay un cruce a menos de r metros? Lo usan rampas y barandas para no taparlo. */
export function nearCrossing(s, r) { if (route) return route.some((c) => Math.abs(c[0] - s) < r); const i = Math.round((s - 170) / GAP); for (let k = i - 1; k <= i + 1; k++) if (k >= 0 && Math.abs(crossingAt(k).s - s) < r) return true; return false; }

// ------------------------------------------------------------------ peatones
export const LOOKS = [
  { jacket: 0x2f5d8a, pants: 0x23262b, helmet: 0x2a1a10 }, { jacket: 0xb23a2e, pants: 0x3a3f4a, helmet: 0x14100c }, { jacket: 0xd9d2c0, pants: 0x4a3a2a, helmet: 0x6b4a26 }, { jacket: 0x2e6b46, pants: 0x1d2430, helmet: 0x8a8a88 },
  { jacket: 0xe0a21c, pants: 0x2b2b30, helmet: 0x1a1210 }, { jacket: 0x55606a, pants: 0x20242c, helmet: 0x3a2214 }, { jacket: 0x7a3f78, pants: 0x2a2e38, helmet: 0x0e0c0b }, { jacket: 0x9fc2d8, pants: 0x33302c, helmet: 0xb98a4a },
];
/** Quién es cada cuerpo: tonos de piel y pelo que le van, talla y color de la gorra. */
export const PERSONAS = [
  { model: 'pedestrian_body', k: 1, skin: [0xc08a68, 0xa8714f, 0xd2a07c], hair: [0x2a1a10, 0x14100c, 0x6b4a26] },
  { model: 'pedestrian_body2', k: 0.95, skin: [0xb98262, 0xa8714f, 0x95633f], hair: [0x4a2c18, 0x1a1210, 0x9a7038] }, // mujer joven
  { model: 'pedestrian_body3', k: 0.97, skin: [0xb98262, 0xa8714f], hair: [0xa4a29c, 0x7d7b77], cap: [0x23364f, 0x5a2a22, 0x4b4a3a] }, // señor de gorra
  { model: 'pedestrian_body4', k: 0.92, skin: [0xb98262, 0xa8714f], hair: [0x9c9890, 0x6f6b66] }, // señora
  { model: 'pedestrian_body5', k: 1.01, skin: [0x5d3a26, 0x70462d], hair: [0x0e0c0b] },
  { model: 'pedestrian_body6', k: 0.98, skin: [0xb98262, 0xa8714f], hair: [0x1a1210, 0x2a1a10], jacket: [0x3b4046, 0x1f2a3a, 0x5a5f58, 0x4a2430] }, // de capucha
];
const GORRO = 5, PANTS = [0x23262b, 0x2f4562, 0x4a3a2a, 0x3d5674, 0x6b5f4a, 0x1d2430, 0x55585c];
/** Paleta del cuerpo n para una persona: ropa, piel, pelo, gorra y calzado. */
export function casting(n, persona) {
  const P = PERSONAS[persona], L = LOOKS[(n * 3) % LOOKS.length], of = (a, s) => a[Math.floor(hash(n, s) * a.length) % a.length], skin = of(P.skin, 31), jacket = P.jacket ? of(P.jacket, 32) : L.jacket;
  return { ...L, jacket, pants: of(PANTS, 36), skin, glove: skin, hair: of(P.hair, 33), helmet: of(P.hair, 33), pack: P.cap ? of(P.cap, 34) : 0x23262b, visor: n % 2 ? skin : 0x17120f, boot: [0x2a211b, 0x15161a, 0x5c4630, 0x8d9096][Math.floor(hash(n, 35) * 4) % 4], accent: jacket, light: jacket };
}
export const encapuchado = (f) => f.persona === GORRO;
export const IDLE = pose({ hipY: 0.93, lfX: -0.1, rfX: 0.11, lhX: -0.25, lhY: 0.85, lhZ: -0.02, rhX: 0.25, rhY: 0.85, rhZ: -0.02 });
export const SCARE = pose({ hipY: 0.84, hipP: -0.12, chP: -0.3, hdP: 0.1, lfX: -0.2, lfZ: -0.16, rfX: 0.2, rfZ: 0.22, lhX: -0.42, lhY: 1.62, lhZ: -0.3, rhX: 0.42, rhY: 1.62, rhZ: -0.3, elbow: 0.5, knee: 0.1 });
const MATE = { lhX: -0.16, lhY: 1.12, lhZ: -0.2, rhX: 0.14, rhY: 1.2, rhZ: -0.32 };
export const PHONE = { rhX: 0.07, rhY: 1.24, rhZ: -0.3, lhX: -0.1, lhY: 1.16, lhZ: -0.24, hdP: 0.5 }; // mirando el celular
export const BODY = { plain: 0, mate: 1, phone: 2 };
/** Celular en la mano derecha, con la pantalla hacia la cara. */
function phoneProps(body) {
  const rig = new CharacterRig(body); rig.blend(Object.assign(pose({}), IDLE, PHONE), 1); rig.solve(); const b = rig.b.haR; b.updateMatrix(); const w = b.position, c = new THREE.Vector3(-0.03, 0.05, -0.075).add(w);
  const g = merge([rbox(0.078, 0.012, 0.155, 0.005, { color: 0x101215, rough: 0.35 }), box(0.068, 0.004, 0.14, { color: 0xbfe0ff, glow: 1.1, pos: [0, 0.008, 0] })]).applyMatrix4(new THREE.Matrix4().makeRotationX(0.62).setPosition(c));
  return [{ bone: 'haR', geometry: g.applyMatrix4(b.matrix.clone().invert()) }];
}
/** Termo bajo el brazo y mate en la palma: se ubican con el cuerpo ya en pose de cebar y quedan fijos a su hueso. */
function mateProps(termo, mate, body) {
  const rig = new CharacterRig(body), P = Object.assign(pose({}), IDLE, MATE), at = (geometry, bone, x, y, z, e) => {
    const b = rig.b[bone]; b.updateMatrix(); return { bone, geometry: geometry.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(e).setPosition(x, y, z)).applyMatrix4(b.matrix.clone().invert()) };
  };
  rig.blend(P, 1); rig.solve();
  const el = rig.b.faL.position, wr = rig.b.haR.position, palm = new THREE.Vector3(0.5, -0.7, 0).normalize().applyQuaternion(rig.b.haR.quaternion).multiplyScalar(0.085).add(wr);
  return [at(termo, 'uaL', lerp(el.x, -0.15, 0.42), el.y + 0.045, el.z - 0.05, new THREE.Euler(-1.32, 0, 0)), at(mate, 'haR', palm.x, palm.y + 0.025, palm.z, new THREE.Euler(0.12, 0, 0))];
}
const _t = pose({}), _p = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _one = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();

/** Cruces cada dos cuadras: semáforos, cebras y gente cruzando. El tráfico pregunta aquí dónde tiene que frenar. */
export class Crossings {
  constructor(scene, path, roadUniforms) {
    this.path = path; this.group = new THREE.Group(); scene.add(this.group); this.uCross = roadUniforms.uCross;
    this.slots = Array.from({ length: CROSS_SLOTS }, () => ({ i: -1, s: -1e6, light: false, phase: 'g', t: 0 }));
    this._signals(); this._posts(); this._people();
    this.plates = this.slots.map(() => { const [cv, x] = makeCanvas(512, 112), t = canvasTexture(cv, { srgb: true, repeat: false }), m = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.92), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.4 })); m.visible = false; m.ctx = x; this.group.add(m); return m; });
  }
  _inst(geo, mat, n, cast) { const m = new THREE.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.castShadow = !!cast; this.group.add(m); return m; }

  _signals() {
    const metal = { color: 0x3a4247, rough: 0.4, metal: 0.85 }, dark = { color: 0x0d0f10, rough: 0.55 }, X = POST, Z = -5.4, heads = [[6.9, 6.05], [3.3, 6.05], [X - 0.02, 3.35]];
    const n = LIVIANO ? 6 : 14, caja = LIVIANO ? (a, b, c, r, o) => box(a, b, c, o) : rbox, mast = (metal, dark, fondo) => [cyl(0.09, 0.14, 6.6, n, { ...metal, pos: [X, 3.3, Z] }), cyl(0.24, 0.27, 0.4, n, { ...metal, pos: [X, 0.3, Z] }), rod([X, 6.45, Z], [2.7, 6.75, Z], 0.065, metal, LIVIANO ? 5 : 10),
      ...heads.flatMap(([x, y]) => [caja(0.46, 1.4, 0.26, 0.06, { ...dark, pos: [x, y - 0.42, Z + 0.1] }), caja(0.7, 1.68, 0.03, 0.01, { color: fondo, rough: 0.7, pos: [x, y - 0.42, Z - 0.04] }), ...[0, 1, 2].map((k) => box(0.36, 0.03, 0.2, { ...dark, pos: [x, y + 0.2 - k * 0.42, Z + 0.32] }))])];
        this.mastiles = [merge(mast(metal, dark, 0x14181a)), merge(mast({ color: 0x1d3a2c, rough: 0.5, metal: 0.4 }, { color: 0xd9a514, rough: 0.5 }, 0x1b1d1e))]; this.masts = this._inst(this.mastiles[0], vertexPBR(), CROSS_SLOTS * 2, true); // acá las cabezas son amarillas y la columna, verde inglés. // uno por sentido de circulación
    this.lens = this._inst(merge(heads.map(([x, y]) => cyl(0.165, 0.165, 0.03, LIVIANO ? 10 : 20, { rot: [Math.PI / 2, 0, 0], pos: [x, y, Z + 0.245] }))), new THREE.MeshBasicMaterial(), CROSS_SLOTS * 6);
    for (let i = 0; i < CROSS_SLOTS * 6; i++) this.lens.setColorAt(i, _c.set(0));
  }
  _posts() { // cebra sin semáforo: rombo amarillo y baliza intermitente
    const [c, x] = makeCanvas(256, 256); x.fillStyle = '#f2b705'; x.fillRect(0, 0, 256, 256); x.save(); x.translate(128, 128); x.rotate(Math.PI / 4); x.strokeStyle = x.fillStyle = '#111';
    x.lineWidth = 13; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.arc(4, -60, 14, 0, 7); x.fill(); const L = (...p) => { x.beginPath(); p.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); };
    x.lineWidth = 20; L([2, -34], [-2, 10]); x.lineWidth = 13; L([-2, 10], [22, 34], [26, 62]); L([-2, 10], [-14, 38], [-34, 58]); L([2, -30], [28, -10], [40, 2]); L([2, -30], [-20, -14], [-28, 6]); x.restore(); x.lineWidth = 9; x.strokeRect(14, 14, 228, 228);
    const metal = { color: 0x8b949a, rough: 0.4, metal: 0.85 }, X = POST, Z = 3.4;
    this.posts = this._inst(merge([cyl(0.05, 0.055, 3.3, 10, { ...metal, pos: [X, 1.75, Z] }), box(0.04, 0.3, 0.04, { ...metal, pos: [X, 3.45, Z] })]), vertexPBR(), CROSS_SLOTS * 2, true);
    const sign = new THREE.PlaneGeometry(0.86, 0.86).rotateZ(Math.PI / 4).translate(X, 2.75, Z + 0.07), tex = canvasTexture(c, { srgb: true, repeat: false });
    this.signs = this._inst(sign, new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.4, side: THREE.DoubleSide }), CROSS_SLOTS * 2);
    this.beacon = this._inst(new THREE.SphereGeometry(0.15, LIVIANO ? 8 : 16, LIVIANO ? 5 : 12).translate(X, 3.7, Z), new THREE.MeshBasicMaterial(), CROSS_SLOTS * 2); for (let i = 0; i < CROSS_SLOTS * 2; i++) this.beacon.setColorAt(i, _c.set(0));
  }
  _people() {
    const geo = buildCharacterGeometry({ cell: 0.037, footwear: 'shoe', pack: false });
    const termo = merge([cyl(0.045, 0.045, 0.27, 16, { color: 0x8f1d1d, rough: 0.3, metal: 0.6 }), cyl(0.036, 0.042, 0.06, 16, { color: 0x15171a, pos: [0, 0.165, 0] })]), mate = merge([cyl(0.042, 0.03, 0.085, 16, { color: 0x3a2416, rough: 0.5 }), cyl(0.043, 0.043, 0.012, 16, { color: 0xc4ccd2, metal: 1, rough: 0.25, pos: [0, 0.045, 0] }), rod([0.01, 0.03, 0], [0.03, 0.15, 0.02], 0.004, { color: 0xc4ccd2, metal: 1, rough: 0.25 })]);
    const props = mateProps(termo, mate, geo), cel = phoneProps(geo), base = [[dress(geo)], [dress(geo, props)], [dress(geo, cel)]];
    this.bodies = PERSONAS.map(() => base); this.cuerpos = 0; // [persona][BODY][LOD]; StreetLife usa los mismos. cuerpos: sube cuando llega uno nuevo
    this.peds = Array.from({ length: PEDS }, (_, i) => {
      const persona = (i + Math.floor(i / 6)) % PERSONAS.length, rig = new CharacterRig(base[[1, 2, 0][i % 3]][0], casting(i, persona));
      const k = PERSONAS[persona].k * (0.96 + hash(i, 5) * 0.08); rig.root.scale.setScalar(k); rig.root.visible = false; this.group.add(rig.root);
      const ped = { rig, i, persona, cr: null, s: -1e6, lat: 0, L: 0.6, W: 0.6, v: 0, dir: 1, go: 1, walk: false, wait: 0, ph: Math.random() * 6, scare: 0, off: 0, pace: 1.7, body: [1, 2, 0][i % 3], mate: i % 3 === 0, phone: i % 3 === 1 };
      return ped;
    });
    const espera = () => new Promise((r) => setTimeout(r, 0)), arma = async (gltfs) => { // sin nada, con mate y con celular; de a un cuerpo por vez para no trabar la carga
      const out = [[], [], []]; for (const x of gltfs) { const g = buildGeometryFromGLB(x, { includeShoes: true }); [dress(g), dress(g, props), dress(g, cel)].forEach((y, k) => out[k].push(y)); await espera(); } return out;
    };
    let turno = Promise.resolve();
    PERSONAS.forEach(({ model }, n) => { const pide = Promise.all([loadModel(model), loadLods(model)]); turno = turno.then(() => pide).then(async ([gltf, lods]) => {
      if (!gltf) return; const b = await arma([gltf, ...(lods ?? [])]);
      this.bodies = this.bodies.map((x, k) => (k === n || (n === 0 && x === base) ? b : x)); this.cuerpos++; // el primero cubre a los que falten
      for (const ped of this.peds) this.wear(ped, ped.body);
    }); });
  }
  /** Le pone a alguien el cuerpo de su persona (sin nada, con mate o con celular) si no lo tiene ya. */
  wear(f, b) {
    if (f.puesto === b && f.version === this.cuerpos) return; const l = f.rig.lod; f.puesto = b; f.version = this.cuerpos;
    f.rig.lods = this.bodies[f.persona][b]; f.rig.lod = -1; f.rig.setLod(f.rig.lods[l] ? l : 0);
  }

  reset() { this.masts.geometry = this.mastiles[route ? 1 : 0]; for (const c of this.slots) { c.i = -1; c.s = -1e6; } for (const p of this.peds) this._free(p); this.active = []; }
  _free(p) { p.cr = null; p.walk = false; p.s = -1e6; p.rig.root.visible = false; }
  setLook(look) { this.night = look.lamps; this.signs.material.emissiveIntensity = 0.08 + 0.4 * look.lamps; for (const p of this.plates) p.material.emissiveIntensity = 0.1 + 0.5 * look.lamps; }

  _slot(k, i) {
    const c = this.slots[k]; Object.assign(c, crossingAt(i), { i, seen: false, none: !!(route && !route[i]), busy: hash(i, 73) < 0.85, phase: 'g', t: Math.random() * GREEN }); if (Math.random() < 0.5) { c.phase = 'r'; c.t = Math.random() * RED; }
    c.half = calzada.half(c.s);
    for (const [d, side] of [[0, 1], [1, -1]]) { // cada mano, corrida hasta su cordón
      this.path.toWorld(c.s, -side * calzada.shift(c.s), 0, _p); _q.setFromEuler(_e.set(0, -this.path.heading(c.s) + d * Math.PI, 0)); const M = _m.compose(_p, _q, _one), Z = Crossings._zero, i2 = k * 2 + d; if (c.none) M.copy(Z);
      this.masts.setMatrixAt(i2, c.light ? M : Z); this.posts.setMatrixAt(i2, c.light ? Z : M); this.signs.setMatrixAt(i2, c.light ? Z : M); this.beacon.setMatrixAt(i2, c.light ? Z : M);
      for (let j = 0; j < 3; j++) { this.lens.setMatrixAt(k * 6 + d * 3 + j, c.light ? M : Z); _m.elements[13] -= 0.42; }
    }
    for (const m of [this.masts, this.posts, this.signs, this.beacon, this.lens]) m.instanceMatrix.needsUpdate = true;
    this.uCross.value[k].set(c.s, 1); c.shown = ''; this._name(c, k);
  }

  /** Nomenclátor con el nombre de la calle que cruza. */
  _name(c, k) {
    const m = this.plates[k], x = m.ctx; const label = shortStreet(c.name); m.visible = !!label; if (!label) return;
    x.fillStyle = '#0f3c85'; x.fillRect(0, 0, 512, 112); x.strokeStyle = '#eef4ff'; x.lineWidth = 6; x.strokeRect(8, 8, 496, 96); x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    let px = 64; do { x.font = `700 ${px}px "Helvetica Neue", Arial, sans-serif`; px -= 3; } while (x.measureText(label).width > 466 && px > 22); x.fillText(label, 256, 60); m.material.map.needsUpdate = true;
    const z = c.light ? 1.08 : 0.68; m.scale.setScalar(z); this.path.toWorld(c.s + (c.light ? 5.4 : -3.6), (c.light ? 6.2 : POST) - calzada.shift(c.s), c.light ? 7.45 : 1.78, m.position); m.rotation.y = -this.path.heading(c.s);
  }

  /** Metros libres hasta la línea donde este auto debe detenerse, o Infinity. */
  stopFor(c) {
    let best = Infinity;
    for (const x of this.slots) {
      if (x.i < 0 || x.none) continue; const d = (x.s - c.s) * c.dir - STOP_LINE - c.L / 2; if (d < -1.2 || d > 95 || d >= best) continue;
      const need = (c.v * c.v) / (2 * Math.max(d, 0.3)), red = x.light && !c.sirena && !(c.loco && hash(x.i, c.i) < 0.7) && // el taxi pasa en roja si le pinta
         ((x.phase === 'r' && need < 8.5) || (x.phase === 'a' && need < 5));
      if (red || (need < 8.5 && this._blocked(x, c))) best = d;
    }
    return best;
  }
  /** Gente en la calzada. El apurado sólo frena si la persona le queda justo delante. */
  _blocked(x, c) {
    for (const p of this.peds) {
      if (p.cr !== x || !p.walk || Math.abs(p.lat) > x.half + 0.2) continue; const gone = (p.lat - c.lat) * p.go; if (gone > 1.9) continue; // ya pasó mi carril
      if (gone > (c.loco ? -2.3 : c.rude ? -3.6 : -9.5)) return true;
    }
    return false;
  }

  update(dt, player, traffic, time) {
    let first = Math.max(0, Math.floor((player.s - 260) / GAP)); if (route) { first = route.findIndex((c) => c[0] > player.s - 70); if (first < 0) first = route.length; } // el slot se renueva cuando el cruce queda bien atrás
    for (let i = first; i < first + CROSS_SLOTS; i++) { const k = i % CROSS_SLOTS; if (this.slots[k].i !== i) { for (const p of this.peds) if (p.cr === this.slots[k]) this._free(p); this._slot(k, i); } }
    let lit = false;
    for (let k = 0; k < CROSS_SLOTS; k++) {
      const c = this.slots[k], ahead = c.s - player.s; c.t -= dt;
      if (c.light) {
        // Cuando te acercas, casi siempre está por cortar: el auto rápido frena y tú sigues.
        if (!c.seen && ahead < 150) { c.seen = true; c.phase = 'g'; c.t = Math.random() < 0.72 ? 0.3 + Math.random() * 1.4 : GREEN; }
        if (c.t <= 0) { c.phase = { g: 'a', a: 'r', r: 'g' }[c.phase]; c.t = { g: GREEN, a: AMBER, r: RED }[c.phase]; }
        if (c.shown !== c.phase) { c.shown = c.phase; lit = true;['r', 'a', 'g'].forEach((f, j) => { const on = f === c.phase; _c.set([0xff1a08, 0xff9a00, 0x10ff70][j]).multiplyScalar(on ? (LIVIANO ? 0.9 : 7) : 0.05); for (const d of [0, 3]) this.lens.setColorAt(k * 6 + d + j, _c); }); }
      } else { _c.set(0xff9a00).multiplyScalar(Math.sin(time * 6 + k) > 0 ? (LIVIANO ? 0.9 : 6) : 0.25); this.beacon.setColorAt(k * 2, _c); this.beacon.setColorAt(k * 2 + 1, _c); }
      if (ahead > -25 && ahead < 200) this._crew(c);
    }
    if (lit) this.lens.instanceColor.needsUpdate = true; this.beacon.instanceColor.needsUpdate = true;
    for (const p of this.peds) if (p.cr) this._ped(p, dt, player, traffic);
  }

  /** Reparte peatones: hasta cinco por cruce, primero el más cercano. */
  _crew(c) {
    let n = 0; for (const p of this.peds) if (p.cr === c) n++; if (n >= 5) return; const p = this.peds.find((q) => !q.cr); if (!p) return;
    const side = Math.random() < 0.5 ? -1 : 1; Object.assign(p, { cr: c, go: -side, lat: side * (c.half + 0.75 + Math.random() * 1.2), off: (n - 2) * 0.62 + (Math.random() - 0.5) * 0.3, walk: false, wait: Math.random() * (c.light ? 1.6 : 3.6), pace: 1.55 + Math.random() * 0.7, scare: 0, near: false });
    if (p.phone) p.pace *= 0.82; // distraído
    p.s = c.s + p.off; p.rig.blend(IDLE, 1);
  }

  _ped(p, dt, player, traffic) {
    const c = p.cr, ahead = p.s - player.s; if (ahead < -28) return this._free(p);
    p.scare = Math.max(0, p.scare - dt); let v = 0;
    if (!p.walk) {
      const may = c.light ? c.phase === 'r' && c.t > 2 : c.busy && ahead < (player.car ? 150 : 95);
      if (may && (p.wait -= dt) < 0 && !this._car(p, traffic, 2.4)) p.walk = true;
    } else if (p.scare <= 0) {
      if (!this._car(p, traffic, 1.5)) v = p.pace * (c.light && c.phase === 'g' ? 1.5 : 1); // cambió la luz: apura el paso
      if (p.lat * p.go > c.half + 1.1) { p.walk = false; p.go *= -1; p.wait = 2 + Math.random() * 5; }
    }
    p.lat += p.go * v * dt; p.v = 0; p.pv = damp(p.pv ?? 0, v, 8, dt);

    // --- contra el jugador
    const dl = Math.abs(player.lat - p.lat), ds = Math.abs(ahead), hitR = Math.abs(p.lat) > c.half ? 0.38 : 0.52;
    if (ds < 0.75 && player.y < 1.5 && player.v > 2.5 && player.mode !== 'crash' && player.mode !== 'grind' && player.mode !== 'roof' && p.scare <= 0) {
      if (dl < hitR && player.safe <= 0) { p.scare = 1.6; player.crash(12, '¡PEATÓN!'); this.onScare?.(p); }
      else if (dl < 1.35 && !p.near && Math.abs(p.lat) < c.half) { p.near = true; p.scare = 0.9; player.addScore(90, 'POR UN PELO'); player._flow(0.07); this.onScare?.(p); }
    }

    // --- animación
    const R = p.rig, far = Math.abs(ahead) > 90; R.root.visible = ahead > -22 && ahead < 150; R.mesh.castShadow = Math.abs(ahead) < 55; if (!R.root.visible) return;
    R.setLod(pickLod(camDist(ahead), R.lod, LOD_DIST.person));
    this.path.toWorld(p.s, p.lat, Math.abs(p.lat) > c.half ? CURB_H : 0, R.root.position); R.root.rotation.y = -this.path.heading(p.s) - p.go * Math.PI / 2;
    p.ph += (p.pv * 4.1 + 0.001) * dt; if (far && (this.tick = (this.tick ?? 0) + 1) % 3) return;
    const A = clamp(p.pv / 1.7, 0, 1.3), a = Math.cos(p.ph), b = Math.sin(p.ph); Object.assign(_t, p.scare > 0 ? SCARE : IDLE);
    if (p.scare <= 0) {
      _t.lfZ = -a * 0.31 * A; _t.rfZ = a * 0.31 * A; _t.lfY = Math.max(0, b) * 0.13 * A; _t.rfY = Math.max(0, -b) * 0.13 * A; _t.lfP = a * 0.3 * A * (b > 0 ? 1 : 0.4) * -1; _t.rfP = a * 0.3 * A * (b < 0 ? 1 : 0.4);
      _t.hipY = 0.925 - 0.018 * A + Math.abs(b) * 0.025 * A; _t.hipP = _t.chP = 0.05 * A; _t.chYaw = a * 0.1 * A; _t.lhZ += a * 0.24 * A; _t.rhZ -= a * 0.24 * A; _t.hdYaw = p.walk ? 0 : Math.sin(p.ph + p.i) * 0.2;
      if (p.mate) Object.assign(_t, MATE); if (p.phone) Object.assign(_t, PHONE);
    }
    R.blend(_t, p.scare > 0 ? 0.35 : 0.5); R.solve();
  }
  /** ¿Viene un auto que pisaría el próximo paso antes de `secs` segundos? */
  _car(p, traffic, secs) {
    const lat = p.lat + p.go * 1.1;
    for (const c of traffic.cars) { if (c.v < 2.5 || Math.abs(c.lat - lat) > c.W / 2 + (secs > 2 ? 2.6 : 0.95)) continue; const d = (p.s - c.s) * c.dir - c.L / 2; if (d > -c.L - 0.6 && d < c.v * secs) return true; }
    return false;
  }
}
Crossings._zero = new THREE.Matrix4().makeScale(0, 0, 0);
function merge2(gs) { // une geometrías con UV, que merge() descarta
  const g = new THREE.BufferGeometry(), n = gs.map((x) => (x.index ? x.toNonIndexed() : x));
  for (const k of ['position', 'normal', 'uv']) { const a = n.map((x) => x.attributes[k]), out = new Float32Array(a.reduce((s, x) => s + x.array.length, 0)); let o = 0; for (const x of a) { out.set(x.array, o); o += x.array.length; } g.setAttribute(k, new THREE.BufferAttribute(out, a[0].itemSize)); }
  return g;
}
