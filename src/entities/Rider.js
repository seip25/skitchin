import * as THREE from 'three';
import { clamp, damp, lerp } from '../utils/math.js';
import { merge, box, cyl, part, vertexPBR } from '../utils/geometry.js';
import { CharacterRig, buildCharacterGeometry, buildGeometryFromGLB, dress, GEAR_SLOTS, pose } from './CharacterRig.js';
import { conCara } from './Caras.js';
import { buildRide } from './VehicleFactory.js';
import { ASSETS, loadLods, loadModel } from '../assets/AssetLoader.js';
import { bakeModel } from '../assets/bakeModel.js';

const geos = {}; // geometrías compartidas entre corredores
const bodyGeo = (foot, hi, opts = {}) => {
  if (gearCache.skater_body) {
    const k = `glb:${foot}`;
    return (geos[k] ??= buildGeometryFromGLB(gearCache.skater_body, { includeShoes: foot !== 'inline' }));
  }
  const key = `${foot}:${hi}:${opts.helmet ?? 1}:${opts.pack ?? 1}:${opts.skateParts ?? 1}`;
  return (geos[key] ??= buildCharacterGeometry({ footwear: foot, cell: hi ? 0.0155 : 0.026, ...opts }));
};
let rideMat, weaponGeo;
const rideGeo = {}; // vehículos personales fundidos, por tipo y nivel
export const bakedRide = (kind, level, gltf) => (rideGeo[kind + level] ??= bakeModel(gltf.scene, { slots: { accent: 1, accent_led: 1 }, spin: true }).geometry);
const gearCache = { helmet: null, backpack: null, skate: null, skater_body: null };
let gearReady = false, bodyLods = null, helmLods = null; // gltf de los LOD del cuerpo y del casco
const lodPromise = Promise.all([loadLods('skater_body'), loadLods('helmet')]).then(([b, h]) => { bodyLods = b; helmLods = h; });
const gearPromise = Promise.all(['helmet', 'backpack', 'skate', 'skater_body'].map((k) => ASSETS[k] ? loadModel(k).then((g) => (gearCache[k] = g)) : null)).then(() => (gearReady = true));

const gearGeo = {}, dressedGeo = new WeakMap();
/** Cuerpo + casco, mochila y patines cargados, en una sola malla con esqueleto. Se comparte entre corredores. */
function withGear(geo, kind, level = 0) {
  const set = [['helmet', ['head']], ['backpack', ['chest']], ['skate', kind === 'inline' ? ['ftL', 'ftR'] : []]].filter(([k, b]) => gearCache[k] && b.length), key = set.map((x) => x[0]).join();
  if (!dressedGeo.has(geo)) dressedGeo.set(geo, {});
  return (dressedGeo.get(geo)[key] ??= dress(geo, set.flatMap(([k, bones]) => { const far = k === 'helmet' && level ? helmLods?.[level - 1] : null, geometry = (gearGeo[far ? k + level : k] ??= bakeModel((far ?? gearCache[k]).scene, { slots: GEAR_SLOTS }).geometry); return bones.map((bone) => ({ geometry, bone })); })));
}

export const RIDES = {
  inline: { name: 'PATINES', short: 'PATINES', desc: 'El clásico. Mejor enganche, trucos y derrape.', max: 15.5, accel: 5.2, grip: 1, hitch: 1, jump: 1, foot: 'inline' },
  scooter: { name: 'MONOPATÍN ELÉCTRICO', short: 'MONOPATÍN', desc: 'Eléctrico. Aceleración constante, gira fino, salta menos.', max: 17.5, accel: 6.2, grip: 1.08, hitch: 0.85, jump: 0.82, foot: 'shoe' },
  eskate: { name: 'SKATE ELÉCTRICO', short: 'SKATE', desc: 'Eléctrico. Gran salto y el mini-turbo de derrape más fuerte.', max: 16.5, accel: 5.6, grip: 0.9, hitch: 0.95, jump: 1.14, foot: 'shoe' },
  moto: { name: 'MOTO ELÉCTRICA', short: 'MOTO', desc: 'Eléctrica. La más veloz por sí sola, pero pesada y torpe al engancharse.', max: 23, accel: 7.2, grip: 0.85, hitch: 0.55, jump: 0.66, foot: 'shoe' },
  bmx: { name: 'E-BIKE', desc: 'Reparto exprés.', max: 17, accel: 5.5, grip: 1, hitch: 0.8, jump: 1, foot: 'shoe' },
};

// ------------------------------------------------------------------ poses base
const HANDS = { lhX: -0.3, lhY: 0.92, lhZ: -0.3, rhX: 0.3, rhY: 0.92, rhZ: -0.3 };
const POSES = {
  inline: pose({ hipY: 0.82, hipZ: 0.13, hipP: 0.5, chP: 0.66, hdP: 0.12, lfX: -0.14, lfZ: -0.1, rfX: 0.14, rfZ: 0.12, ...HANDS }),
  scooter: pose({ hipY: 1.08, hipZ: 0.1, hipP: 0.2, chP: 0.3, hdP: 0.05, lfX: -0.03, lfY: 0.12, lfZ: 0.2, lfYaw: 0.35, rfX: 0.03, rfY: 0.12, rfZ: -0.14, rfYaw: -0.1 }),
  eskate: pose({ hipY: 0.86, hipYaw: 1.15, hipP: 0.3, chP: 0.35, chYaw: 0.85, hdYaw: 0.15, hdP: 0.05, lfX: 0.0, lfY: 0.07, lfZ: 0.24, lfYaw: 1.4, rfX: 0.0, rfY: 0.07, rfZ: -0.25, rfYaw: 1.05, lhX: -0.42, lhY: 0.98, lhZ: 0.3, rhX: 0.15, rhY: 1.02, rhZ: -0.56, knee: 0.1 }),
  moto: pose({ hipY: 0.99, hipZ: 0.32, hipP: 0.5, chP: 0.72, hdP: 0.1, lfX: -0.22, lfY: 0.34, lfZ: 0.14, rfX: 0.22, rfY: 0.34, rfZ: 0.14, elbow: 0.4, knee: 0.15 }),
  bmx: pose({ hipY: 1.03, hipZ: 0.22, hipP: 0.45, chP: 0.6, hdP: 0.1, lfX: -0.12, rfX: 0.12, elbow: 0.3 }),
};
const SKITCH = pose({ hipY: 0.66, hipZ: 0.42, hipP: 0.92, chP: 1.0, hdP: 0.18, lfX: -0.2, lfZ: 0.02, rfX: 0.2, rfZ: 0.26, lhX: -0.27, lhY: 0.6, lhZ: -0.4, rhX: 0.27, rhY: 0.6, rhZ: -0.4, elbow: 0.2, knee: 0.05 });
const AIR = {
  tuck: pose({ hipY: 1.05, hipZ: 0.1, hipP: 0.6, chP: 0.6, hdP: 0.1, lfX: -0.16, lfY: 0.42, lfZ: 0.0, rfX: 0.16, rfY: 0.42, rfZ: 0.1, lhX: -0.45, lhY: 1.35, lhZ: -0.2, rhX: 0.45, rhY: 1.35, rhZ: -0.2, knee: 0.3 }),
  star: pose({ hipY: 1.1, chP: -0.12, hipP: -0.1, lfX: -0.62, lfY: 0.38, lfR: -0.4, rfX: 0.62, rfY: 0.38, rfR: 0.4, lhX: -0.62, lhY: 1.85, rhX: 0.62, rhY: 1.85, elbow: 0.6 }),
  ball: pose({ hipY: 0.98, hipZ: 0.18, hipP: 1.0, chP: 1.25, hdP: 0.7, lfX: -0.12, lfY: 0.58, lfZ: -0.12, rfX: 0.12, rfY: 0.58, rfZ: -0.1, lhX: -0.2, lhY: 0.78, lhZ: -0.32, rhX: 0.2, rhY: 0.78, rhZ: -0.32, knee: 0.1 }),
  layout: pose({ hipY: 1.0, hipZ: -0.06, hipP: -0.28, chP: -0.38, hdP: -0.3, lfX: -0.1, lfY: 0.16, lfZ: 0.14, rfX: 0.1, rfY: 0.16, rfZ: 0.14, lhX: -0.72, lhY: 1.52, lhZ: 0.1, rhX: 0.72, rhY: 1.52, rhZ: 0.1, elbow: 0.5 }),
  tight: pose({ hipY: 1.02, hipP: 0.12, chP: 0.18, hdYaw: 0.4, lfX: -0.05, lfY: 0.24, lfZ: 0.05, rfX: 0.06, rfY: 0.3, rfZ: -0.03, lhX: 0.1, lhY: 1.32, lhZ: -0.24, rhX: -0.1, rhY: 1.26, rhZ: -0.26, knee: -0.1 }),
  split: pose({ hipY: 1.05, hipP: 0.15, chP: 0.1, hdP: -0.05, lfX: -0.1, lfY: 0.62, lfZ: -0.72, lfP: -0.5, rfX: 0.1, rfY: 0.66, rfZ: 0.72, rfP: 0.9, lhX: -0.7, lhY: 1.6, lhZ: 0.15, rhX: 0.7, rhY: 1.6, rhZ: -0.15, elbow: 0.5 }),
  superman: pose({ hipY: 1.12, hipZ: 0.12, hipP: 1.42, chP: 1.38, hdP: 0.55, lfX: -0.16, lfY: 1.08, lfZ: 0.92, lfP: 1.2, rfX: 0.16, rfY: 1.2, rfZ: 0.92, rfP: 1.2, lhX: -0.22, lhY: 1.2, lhZ: -1.05, rhX: 0.22, rhY: 1.2, rhZ: -1.05 }),
  method: pose({ hipY: 1.05, hipZ: -0.08, hipP: -0.3, chP: -0.45, chYaw: -0.3, hdP: -0.25, lfX: -0.12, lfY: 0.72, lfZ: 0.5, lfP: 1.1, rfX: 0.12, rfY: 0.72, rfZ: 0.52, rfP: 1.1, rhX: 0.2, rhY: 0.86, rhZ: 0.42, lhX: -0.55, lhY: 1.85, lhZ: -0.15, elbow: 0.3 }),
  grabL: pose({ hipY: 1.05, hipZ: 0.12, hipP: 0.9, chP: 0.95, chR: -0.25, hdP: 0.2, rfX: 0.1, rfY: 0.5, rfZ: -0.1, lfX: -0.14, lfY: 0.52, lfZ: 0.05, lhX: -0.26, lhY: 0.62, lhZ: 0.0, rhX: 0.6, rhY: 1.5, rhZ: 0.15, knee: 0.3 }),
  grab: pose({ hipY: 1.05, hipZ: 0.12, hipP: 0.9, chP: 0.95, chR: 0.25, hdP: 0.2, lfX: -0.1, lfY: 0.5, lfZ: -0.1, rfX: 0.14, rfY: 0.52, rfZ: 0.05, rhX: 0.26, rhY: 0.62, rhZ: 0.0, lhX: -0.6, lhY: 1.5, lhZ: 0.15, knee: 0.3 }),
};
// Deslizando de costado sobre una baranda: un pie cruzado, el otro a lo largo, brazos de equilibrista.
const GRIND = pose({ hipY: 0.66, hipP: 0.3, chP: 0.42, hdP: 0.05, lhX: -0.68, lhY: 1.18, rhX: 0.68, rhY: 1.06, elbow: 0.4, knee: 0.2 });
const CRASH = pose({ hipY: 0.5, hipP: 1.2, chP: 1.0, hdP: 0.7, lfX: -0.4, lfY: 0.35, lfZ: 0.6, rfX: 0.35, rfY: 0.15, rfZ: 0.75, lhX: -0.6, lhY: 0.75, lhZ: -0.45, rhX: 0.6, rhY: 0.95, rhZ: -0.25, elbow: 0.5, knee: 0.4 });
// Tirado boca abajo (el cuerpo entero gira 90°) y agachado para levantarse.
const TIRADO = pose({ hipY: 0.95, hipP: 0.02, chP: 0.05, hdP: -0.3, hdYaw: 0.7, lfX: -0.2, lfY: 0.1, lfZ: 0.12, rfX: 0.3, rfY: 0.3, rfZ: 0.08, lhX: -0.5, lhY: 1.62, lhZ: -0.12, rhX: 0.56, rhY: 1.12, rhZ: -0.1, elbow: 0.6, knee: 0.3 });
// Rodando como un tronco: estirado, con los brazos y las piernas a la rastra.
const RODANDO = pose({ hipY: 0.95, hipP: 0.05, chP: 0.12, hdP: 0.05, lfX: -0.13, lfY: 0.12, lfZ: 0.16, rfX: 0.17, rfY: 0.2, rfZ: -0.02, lhX: -0.3, lhY: 1.55, lhZ: -0.24, rhX: 0.24, rhY: 1.06, rhZ: -0.24, elbow: 0.3, knee: 0.15 });
const ALZARSE = pose({ hipY: 0.58, hipZ: 0.2, hipP: 0.95, chP: 1.05, hdP: 0.1, lfX: -0.17, lfZ: -0.18, rfX: 0.17, rfZ: 0.22, lhX: -0.24, lhY: 0.42, lhZ: -0.34, rhX: 0.3, rhY: 0.3, rhZ: -0.42, elbow: 0.3, knee: 0.2 });
const GOLPES = ['directo', 'gancho', 'patada'];
/** Golpe a los 0..1 de su recorrido: pose del cuerpo según el arma o, a mano limpia, el que toque. d: lado del rival. */
function pega(T, tipo, a, d, sube) {
  const h = d > 0 ? 'rh' : 'lh', o = d > 0 ? 'lh' : 'rh', w = a < 0.3 ? a / 0.3 : 1 - (a - 0.3) / 0.7, e = a < 0.3 ? 0 : Math.min(1, (a - 0.3) / 0.28), z = 1 - Math.max(0, (a - 0.6) / 0.4), m = (x0, x1, x2) => (a < 0.3 ? lerp(x0, x1, a / 0.3) : lerp(x1, x2, e)), P = (x, y, q) => { T[h + 'X'] = d * x; T[h + 'Y'] = y; T[h + 'Z'] = q; };
  if (tipo === 'bate') { P(m(0.2, -0.12, 0.92), m(1.3, 1.62, 1.02), m(-0.2, 0.12, -0.34)); T.chYaw = d * m(0, 0.85, -0.95); T.hipYaw = d * m(0, 0.3, -0.35); T.chR = -d * 0.14 * e * z; if (!sube) { T[o + 'X'] = d * m(0, -0.2, 0.62); T[o + 'Y'] = m(1.1, 1.5, 1.0); T[o + 'Z'] = m(-0.3, 0.02, -0.42); } } // revoleo de lado a lado
  else if (tipo === 'cadena') { const g = a * 16; if (a < 0.42) P(0.34 + Math.cos(g) * 0.2, 1.86, -0.05 + Math.sin(g) * 0.2); else { const l = Math.min(1, (a - 0.42) / 0.2); P(lerp(0.4, 1.0, l), lerp(1.86, 0.95, l), lerp(-0.1, -0.35, l)); T.chR = -d * 0.24 * l * z; T.chYaw = -d * 0.5 * l * z; } } // la hace girar arriba y la descarga
  else if (tipo === 'gancho') { P(m(0.2, 0.34, 0.6), m(1.0, 0.82, 1.62), m(-0.1, 0.2, -0.3)); T.chYaw = d * m(0, 0.35, -0.6); T.chR = d * m(0, 0.16, -0.2); T.hipY -= 0.07 * w; }
  else if (tipo === 'patada') { const f = d > 0 ? 'rf' : 'lf', k = Math.sin(Math.min(1, a * 1.25) * Math.PI); T[f + 'X'] = d * lerp(0.14, 0.95, k); T[f + 'Y'] = 0.86 * k; T[f + 'Z'] = -0.1; T[f + 'R'] = d * 0.9 * k; T.hipR = d * 0.32 * k; T.chR = d * 0.42 * k; T.hipX = -d * 0.12 * k; T[o + 'X'] = -d * 0.62; T[o + 'Y'] = 1.45; T.rhZ = T.lhZ = -0.1; }
  else { P(m(0.2, 0.2, 0.9), m(1.25, 1.3, 1.22), m(-0.1, 0.24, -0.32)); T.chYaw = d * m(0, 0.4, -0.65); T.chR = -d * 0.16 * e * z; if (!sube) { T[o + 'X'] = -d * 0.14; T[o + 'Y'] = 1.38; T[o + 'Z'] = -0.34; } } // directo, con la otra en guardia
}
const HIT = { hipR: 0, chP: 0.45 };
const _d = new THREE.Matrix4(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _u = new THREE.Vector3(1, 1, 1);

const _t = pose({});

/** Cuerpo + vehículo personal + animación. Lo comparten el jugador y los rivales. */
export class Rider {
  constructor({ ride = 'inline', palette, tint, hi = false, cara = null }) {
    this.cara = cara; // rasgos propios (Caras.js)
    this.root = new THREE.Group(); // posición y rumbo
    this.pivot = new THREE.Group(); this.root.add(this.pivot); // inclinación / trucos alrededor del centro
    this.inner = new THREE.Group(); this.pivot.add(this.inner);
    this.hi = hi; this.palette = palette; this.tint = tint; // hi: el jugador, siempre a la vista y sin LOD
    this.phase = Math.random() * 6; this.seed = Math.random() * 100;
    this.st = { v: 0, steer: 0, lean: 0, mode: 'ride', push: false, brake: false, air: 'tuck', t: 0, spin: 0, flip: 0, tumble: 0, hit: 0, hitSide: 1, shake: 0, weapon: null, handY: 0.6 };
    rideMat ??= vertexPBR({ envMapIntensity: 1.1 });
    this._weapons();
    this.setRide(ride);
  }

  setRide(kind) {
    this.kind = kind; this.spec = RIDES[kind];
    if (this.rideGroup) { this.inner.remove(this.rideGroup); this._freeDraft(); this.rideMesh?.material.dispose(); }
    if (this.rig) { this.inner.remove(this.rig.root); this.rig.mesh.skeleton.dispose(); this.rig.mesh.material.dispose(); }
    const hasBody = !!gearCache.skater_body, hasHelm = !!gearCache.helmet, hasPack = !!gearCache.backpack, hasSkate = kind === 'inline' && !!gearCache.skate;
    this.hasAllGear = hasBody && hasHelm && hasPack && (kind !== 'inline' || hasSkate);
    this.rig = new CharacterRig(withGear(conCara(bodyGeo(this.spec.foot, this.hi, { helmet: !hasHelm, pack: !hasPack, skateParts: !hasSkate }), this.cara), kind), this.palette, this.tint);
    this.inner.add(this.rig.root); this.lod = 0; this.rideMesh = null;
    this._attachBodyLods(this.rig);
    if (!this.hasAllGear && !gearReady) { // un solo reintento: si falta algún archivo se queda con la versión procedural
      gearPromise.then(() => { if (this.kind === kind && !this.hasAllGear) this.setRide(kind); });
    }
    this.ride = buildRide(kind, this.tint); this.wheels = [];
    if (this.ride) {
      const g = this.rideGroup = new THREE.Group(), add = (geo) => { const m = new THREE.Mesh(geo, rideMat); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
      add(this.ride.geo); for (const w of this.ride.wheels) { const m = add(w.geo); m.position.fromArray(w.pos); this.wheels.push(m); }
      this.inner.add(g);
      if (ASSETS[kind]) {
        loadModel(kind).then((gltf) => {
          if (!gltf || this.kind !== kind || this.rideGroup !== g) return;
          const mat = vertexPBR({ coat: true, rim: true, spin: true, slots: 1, side: THREE.DoubleSide }); mat.userData.u.uSlot.value[0].set(this.tint);
          const m = this.rideMesh = new THREE.Mesh(bakedRide(kind, 0, gltf), mat); m.castShadow = m.receiveShadow = true;
          while (g.children.length) g.remove(g.children[0]);
          this._freeDraft();
          g.add(m); this.wheels = [];
          if (this.layer !== undefined) this.setLayer(this.layer);
          m.userData.lods = [m.geometry];
          if (!this.hi) loadLods(kind).then((l) => l?.forEach((x, i) => m.userData.lods.push(bakedRide(kind, i + 1, x))));
        });
      }
    } else this.rideGroup = null;
    this.rig.root.visible = !this.model; // con un .glb propio se oculta el cuerpo, pero se conserva el monopatín / la moto
    this.rig.b.haR.add(this.bat, this.chain);
    this.rig.blend(POSES[kind], 1); this.rig.solve();
    if (this.layer !== undefined) this.setLayer(this.layer);
  }
  /** Libera la malla provisoria de buildRide: es propia de cada corredor (la del .glb es compartida y no se toca). */
  _freeDraft() {
    if (!this.ride) return;
    this.ride.geo.dispose(); for (const w of this.ride.wheels) w.geo.dispose();
  }
  _attachBodyLods(rig) {
    if (this.hi) return;
    lodPromise.then(() => {
      if (!bodyLods || !gearCache.skater_body || this.rig !== rig) return;
      const shoes = this.spec.foot !== 'inline';
      rig.setLods(bodyLods.map((g, i) => withGear(conCara((geos[`glb:${this.spec.foot}:${i + 1}`] ??= buildGeometryFromGLB(g, { includeShoes: shoes })), this.cara, Math.min(2, i + 1)), this.kind, i + 1)));
    });
  }
  /** Nivel de detalle del cuerpo y del vehículo. Cada parte cambia cuando sus archivos ya cargaron. */
  setLod(l) {
    this.lod = l; this.rig.setLod(l);
    const m = this.rideMesh, to = m?.userData.lods[l]; if (to) m.geometry = to;
  }
  setLayer(l) { this.layer = l; this.root.traverse((o) => o.layers.set(l)); }

  _weapons() {
    weaponGeo ??= {
      bate: merge([cyl(0.034, 0.016, 0.5, 14, { color: 0xb07a3c, rough: 0.35, pos: [0, 0.32, 0] }), cyl(0.014, 0.013, 0.26, 12, { color: 0x15171a, pos: [0, -0.02, 0] })]),
      cadena: merge(Array.from({ length: 13 }, (_, i) => part(new THREE.TorusGeometry(0.026, 0.0075, 6, 12), { color: 0xc4ccd2, metal: 1, rough: 0.2, scale: [0.7, 1.2, 1], rot: [0, i % 2 ? 1.57 : 0, 0], pos: [Math.sin(i * 0.4) * 0.03, i * 0.045 - 0.04, 0] }))),
    };
    const mk = (g) => { const m = new THREE.Mesh(g, rideMat); m.position.set(0.045, -0.115, -0.01); m.rotation.x = -1.35; m.castShadow = true; m.visible = false; return m; };
    this.bat = mk(weaponGeo.bate); this.chain = mk(weaponGeo.cadena);
  }

  update(dt) {
    const s = this.st, T = Object.assign(_t, POSES[this.kind]), inline = this.kind === 'inline', sp = clamp(s.v / 24);
    s.t += dt; s.hit = Math.max(0, s.hit - dt * 2.6);
    this.bat.visible = s.weapon === 'bate'; this.chain.visible = s.weapon === 'cadena';
    let k = 11;
    const bars = this.ride?.hands;
    if (bars) { T.lhX = bars[0][0]; T.lhY = bars[0][1]; T.lhZ = bars[0][2]; T.rhX = bars[1][0]; T.rhY = bars[1][1]; T.rhZ = bars[1][2]; }

    if (s.mode === 'ride' || s.mode === 'drift') {
      if (inline) {
        if (s.push && s.mode === 'ride') {
          this.phase += dt * lerp(5.2, 7.4, sp);
          const a = Math.sin(this.phase), c = Math.cos(this.phase), l = Math.max(0, a), r = Math.max(0, -a);
          T.hipX = -a * 0.1 * -1; T.hipY -= 0.05; T.hipR = a * 0.06; T.chR = -a * 0.12; T.chYaw = -a * 0.24; T.hipYaw = a * 0.12;
          T.lfX = -0.11 - l * 0.38; T.lfZ = -0.12 + l * 0.42; T.lfYaw = l * 0.55; T.lfY = Math.max(0, c) * l * 0.3; T.lfR = l * 0.32;
          T.rfX = 0.11 + r * 0.38; T.rfZ = -0.12 + r * 0.42; T.rfYaw = -r * 0.55; T.rfY = Math.max(0, -c) * r * 0.3; T.rfR = -r * 0.32;
          T.lhX = -0.36 + a * 0.12; T.lhZ = 0.02 - a * 0.42; T.lhY = 0.95 + Math.abs(a) * 0.06; T.rhX = 0.36 + a * 0.12; T.rhZ = 0.02 + a * 0.42; T.rhY = 0.95 + Math.abs(a) * 0.06; k = 16;
        } else {
          const b = Math.sin(s.t * 1.7 + this.seed) * 0.012; T.hipY += b - sp * 0.07; T.chP += sp * 0.16; T.lfZ -= s.steer * 0.08; T.rfZ += s.steer * 0.08; T.lhY += b * 2; T.lhX -= Math.abs(s.steer) * 0.16; T.rhX += Math.abs(s.steer) * 0.16; T.lhY += s.steer * 0.12; T.rhY -= s.steer * 0.12;
        }
        T.chYaw -= s.steer * 0.25; T.hdYaw -= s.steer * 0.35; T.hdR -= s.lean * 0.6;
        if (s.brake) { T.hipY -= 0.12; T.hipZ += 0.12; T.lfYaw = -0.75; T.rfYaw = 0.75; T.lfX = -0.3; T.rfX = 0.3; T.chP -= 0.35; T.lhZ -= 0.2; T.rhZ -= 0.2; }
        if (s.mode === 'drift') { const d = s.driftDir; T.hipY = 0.68; T.lfYaw = T.rfYaw = -d * 1.05; T.lfX = -0.2 + d * 0.1; T.rfX = 0.2 + d * 0.1; T.lfZ = -0.18 * d; T.rfZ = 0.2 * d; T.hipYaw = -d * 0.75; T.chYaw = -d * 0.2; T.chR = -d * 0.18; T.lhX = -0.62; T.rhX = 0.62; T.lhY = 0.85 + d * 0.28; T.rhY = 0.85 - d * 0.28; T.lhZ = T.rhZ = -0.12; }
      } else {
        T.hipX -= s.lean * 0.14; T.chR += s.lean * 0.2; T.hdYaw -= s.steer * 0.3; T.chP += sp * 0.18; T.hipY += Math.sin(s.t * 9) * 0.006 * sp;
        if (this.kind === 'eskate') { T.hipY -= Math.abs(s.lean) * 0.2; T.lhY += s.steer * 0.2; T.rhY -= s.steer * 0.2; }
        if (this.kind === 'bmx') { if (s.push) this.phase += dt * 8; const a = this.phase; T.lfY = 0.27 + Math.sin(a) * 0.15; T.lfZ = 0.02 + Math.cos(a) * 0.15; T.rfY = 0.27 - Math.sin(a) * 0.15; T.rfZ = 0.02 - Math.cos(a) * 0.15; }
      }
      if (this.rideGroup) { const f = s.steer * 0.12; this.rideGroup.rotation.y = -f * 0.4; }
    } else if (s.mode === 'skitch') {
      if (inline || this.kind === 'eskate') { Object.assign(T, SKITCH); if (!inline) { T.lfX = 0.02; T.lfY = 0.07; T.lfZ = 0.62; T.rfX = 0; T.rfY = 0.07; T.rfZ = 0.12; T.lfYaw = T.rfYaw = 0.6; T.hipZ = 0.5; } T.lhY = T.rhY = s.handY; } else { T.rhX = 0.1; T.rhY = s.handY + 0.12; T.rhZ = -0.78; T.chP += 0.25; T.hipZ -= 0.05; }
      const n = (f, a) => Math.sin(s.t * f + this.seed) * a * s.shake; T.hipY += n(31, 0.022) + n(47, 0.012); T.hipX += n(23, 0.02); T.chP += n(37, 0.03); T.hdR += n(19, 0.05) + s.steer * 0.12; T.hipX += s.steer * 0.16; T.hipR = -s.steer * 0.16; T.lfX += s.steer * 0.1; T.rfX += s.steer * 0.1; k = 14;
    } else if (s.mode === 'air') {
      if (inline) Object.assign(T, AIR[s.air] ?? AIR.tuck); else this._airRide(T, s.air, bars);
      k = s.air === 'tuck' ? 9 : 15;
    } else if (s.mode === 'grind') {
      const d = s.grindDir ?? 1, w = Math.sin(s.t * 7) * 0.08;
      if (inline || !bars) { Object.assign(T, GRIND); T.hipYaw = T.chYaw = d * 1.0; T.hdYaw = -d * 0.15; T.lfYaw = T.rfYaw = d * 1.35; T.lfZ = d * 0.24; T.rfZ = -d * 0.24; T.lfX = T.rfX = 0; T.lhZ = d * 0.35; T.rhZ = -d * 0.35; T.lhX *= 0.8; T.rhX *= 0.8; T.lhY += w; T.rhY -= w; if (!inline) T.lfY = T.rfY = 0.07; } else { T.hipY -= 0.14; T.hipX = w * 0.5; T.chR = w; }
      k = 13;
    } else if (s.mode === 'crash') {
      const f = s.fall?.fase ?? 'rueda'; if (f === 'rueda') { const q = (s.fall?.acostado ?? 0) > 0.3; Object.assign(T, q ? RODANDO : CRASH); const m = Math.min(1, s.v / 8); T.lhY += Math.sin(s.t * 13) * 0.16 * m; T.rhX += Math.sin(s.t * 9) * 0.14 * m; T.rfY += Math.sin(s.t * 11) * 0.12 * m; T.lfX -= Math.max(0, Math.sin(s.t * 8)) * 0.14 * m; k = q ? 12 : 9; } else if (f === 'piso') { Object.assign(T, TIRADO); k = 10; } else { if (s.fall.arriba < 0.72) Object.assign(T, ALZARSE); k = 8; }
    }

    if (s.hit > (this.pHit ?? 0) + 0.3) { this.golpe = ((this.golpe ?? Math.floor(this.seed)) + 1) % 3; if (this.golpe === 2 && (!inline || s.mode === 'skitch')) this.golpe = 0; } this.pHit = s.hit; // cada piña es distinta de la anterior
    if (s.hit > 0 && s.mode !== 'crash' && s.mode !== 'air') { // golpe: anticipación y latigazo hacia el lado del rival
      const d = s.hitSide, col = s.mode === 'skitch', hY = s.handY + (bars ? 0.12 : 0); if (!col) T.chP = HIT.chP; else T.chP *= 0.72; pega(T, s.weapon ?? GOLPES[this.golpe ?? 0], 1 - s.hit, d, col || !!bars); k = 26;
      if (col) { const h = d > 0 ? 'rh' : 'lh', o = d > 0 ? 'lh' : 'rh'; T[h + 'Y'] -= 0.3; T[o + 'X'] = -d * 0.16; T[o + 'Y'] = hY; T[o + 'Z'] = bars ? -0.78 : -0.42; } // colgado: una mano pega y la otra no suelta el paragolpes
    } else if (s.fiesta && s.mode === 'ride') this._fiesta(T, s, bars);
    this.rig.blend(T, 1 - Math.exp(-k * dt)); this.rig.solve();

    const f = s.mode === 'crash' ? s.fall : null, air = s.mode === 'air' || s.mode === 'crash', cy = f ? lerp(0.62, 0.95, f.acostado) : air ? 0.95 : 0; // cy: altura del cuerpo que queda en el eje de giro
    this.cy = damp(this.cy ?? 0, cy, 18, dt); this.inner.position.y = -this.cy; this.pivot.position.y = damp(this.pivot.position.y, f ? lerp(lerp(0.48, 0.17, f.acostado), cy, f.arriba) : cy, 18, dt);
    this.pivot.rotation.set(-s.flip - s.tumble, s.spin, s.roll ?? 0, 'YXZ');
    const g = this.rideGroup; if (g) { // el vehículo gira por su cuenta: tailwhip alrededor de la dirección, kickflip sobre su eje
      const a = s.mode === 'air' ? s.whip ?? 0 : s.mode === 'grind' && !bars ? (s.grindDir ?? 1) * 1.4 : 0, b = s.mode === 'air' ? s.board ?? 0 : 0, z = bars ? -0.45 : 0, y = b ? 0.12 : 0;
      if (a || b || this._spun) { g.rotation.set(0, a, b); g.position.set(-z * Math.sin(a) + y * Math.sin(b), y - y * Math.cos(b), z - z * Math.cos(a)); this._spun = !!(a || b); }
    }
    this.inner.rotation.y = f ? f.giro : 0; if (f && g) this._suelto(g, f);
    this.inner.rotation.z = -s.lean * (air ? 0.2 : 1);
    if (this.ride) { const da = (s.v * dt) / this.ride.r; for (const w of this.wheels) w.rotation.x -= da; if (this.rideMesh) { const r = this.rideMesh.material.userData.u.uRoll; r.value = (r.value - da) % (Math.PI * 2); } }
  }

  /** Al llegar: festeja con los brazos arriba, o se agarra la cabeza. */
  _fiesta(T, s, bars) {
    const t = s.t; if (s.fiesta > 0) { const b = Math.abs(Math.sin(t * 5.2)); if (bars) { T.rhX = 0.34; T.rhY = 1.75 + b * 0.22; T.rhZ = -0.1; T.chP -= 0.3; T.hdP -= 0.15; return; } T.hipY = 0.88 + b * 0.06; T.hipP = 0.02; T.chP = -0.12; T.hdP = -0.2; T.hipZ = 0; T.lhX = -0.44; T.rhX = 0.44; T.lhY = 1.82 + b * 0.2; T.rhY = 1.82 + (1 - b) * 0.2; T.lhZ = T.rhZ = -0.05; T.elbow = 0.5; T.chYaw = Math.sin(t * 2.6) * 0.3; }
    else { const n = Math.sin(t * 3.4) * 0.3; T.hdP = 0.5; T.hdYaw = n; if (bars) { T.chP += 0.2; return; } T.hipY = 0.84; T.chP = 0.5; T.lhX = -0.15; T.rhX = 0.15; T.lhY = T.rhY = 1.62; T.lhZ = T.rhZ = -0.3; T.elbow = 0.7; }
  }

  /** En la caída el vehículo se suelta: queda volcado al costado en vez de girar con el cuerpo, y vuelve al levantarse. */
  _suelto(g, f) {
    const w = Math.min(1, f.total / 0.35) * (1 - f.arriba), k = f.lado; this.inner.rotation.z = 0; this.pivot.updateMatrix(); this.inner.updateMatrix();
    _d.compose(_p.set(k * 0.85 * w, 0.16 * w, 0.35 * w), _q.setFromEuler(_e.set(0, k * 0.6 * w, -k * 1.45 * w)), _u); g.matrix.copy(_m.copy(this.pivot.matrix).multiply(this.inner.matrix).invert().multiply(_d)); g.matrix.decompose(g.position, g.quaternion, g.scale); this._spun = true;
  }

  /** Poses de aire sobre un vehículo: las manos siguen en el manillar salvo que el truco las suelte. */
  _airRide(T, a, bars) {
    T.hipY += 0.12; T.chP += 0.1;
    const wide = () => { T.lhX = -0.74; T.rhX = 0.74; T.lhY = 1.72; T.rhY = 1.72; T.lhZ = T.rhZ = 0.05; T.chP -= 0.35; T.elbow = 0.5; };
    if (a === 'star' || a === 'split') wide();
    else if (a === 'superman') { if (bars) { T.hipP = 1.35; T.chP = 1.2; T.hipY = 1.3; T.hipZ = 0.42; T.hdP = 0.3; T.lfX = -0.14; T.rfX = 0.14; T.lfY = 1.32; T.rfY = 1.42; T.lfZ = T.rfZ = 1.3; T.lfP = T.rfP = 1.2; T.lfYaw = T.rfYaw = 0; } else wide(); }
    else if (a === 'method' || a === 'layout') { T.chP -= 0.45; T.hipP -= 0.3; T.hipZ += 0.1; if (!bars) { T.lhY = 1.75; T.lhX = -0.5; T.rhX = 0.1; T.rhY = 0.5; T.rhZ = 0.35; } }
    else if (a === 'ball' || a === 'tight') { T.hipY -= 0.16; T.chP += 0.3; }
    else if (a === 'grab' || a === 'grabL') { const r = a === 'grab'; T.hipY -= 0.2; T.chP += 0.35; T[r ? 'rhX' : 'lhX'] = r ? 0.16 : -0.16; T[r ? 'rhY' : 'lhY'] = 0.3; T[r ? 'rhZ' : 'lhZ'] = 0.1; if (!bars) { T[r ? 'lhY' : 'rhY'] = 1.6; T[r ? 'lhX' : 'rhX'] = r ? -0.6 : 0.6; } }
    else if (a === 'lift') { T.lfY += 0.34; T.rfY += 0.34; T.hipY += 0.08; if (!bars) { T.lhY += 0.35; T.rhY += 0.3; } }
  }
}
