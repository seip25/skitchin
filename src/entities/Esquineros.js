import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT } from '../config.js';
import { calzada } from '../world/Calzada.js';
import { BODY, casting, IDLE, PERSONAS, SCARE } from '../world/Crossings.js';
import { canvasTexture, makeCanvas } from '../world/ProceduralTextures.js';
import { SURF } from '../world/shaders/surface.glsl.js';
import { box, cyl, merge, part, rbox, rod, tube, vertexPBR } from '../utils/geometry.js';
import { clamp, damp, hash } from '../utils/math.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { CharacterRig, pose } from './CharacterRig.js';

/*
 * Los que trabajan en la calle: el limpiavidrios que se arrima al primer auto del semáforo, el malabarista que actúa mientras dura
 * la roja, el cuidacoches que revolea la franela al lado de los estacionados y el obrero de la zanja.
 * Se reparten solos: cada esquina con semáforo tiene uno (o ninguno) según su número.
 */
const _t = pose({}), _m = new THREE.Matrix4(), VE = 150;
const LIMPIA = { chP: 0.42, hipP: 0.2, chYaw: -0.25, lhX: -0.26, lhY: 1.0, lhZ: -0.26 }, PALA = { hipP: 0.35, chP: 0.6, hdP: 0.25, lhX: -0.02, lhY: 0.98, lhZ: -0.4, rhX: 0.24, rhY: 0.78, rhZ: -0.16, lfX: -0.18, rfX: 0.18, lfZ: -0.14, rfZ: 0.14 };
const PANO = { color: 0x0d0e11, rough: 0.92, surf: SURF.cloth };
let props, letra;
/** La palabra bordada del chaleco. */
const cartelito = () => (letra ??= (() => { const [c, x] = makeCanvas(256, 64); x.fillStyle = '#e9ecef'; x.font = '900 50px "Arial Black", Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('POLICÍA', 128, 36, 246); return new THREE.MeshStandardMaterial({ map: canvasTexture(c, { srgb: true, repeat: false }), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1 }); })());
const cosas = () => (props ??= {
  mat: vertexPBR(),
  secador: merge([rod([0, -0.12, 0], [0, 0.62, 0], 0.012, { color: 0xc7ccd0, metal: 0.8, rough: 0.35 }), box(0.34, 0.03, 0.025, { color: 0x101214, pos: [0, 0.63, 0] }), box(0.3, 0.02, 0.05, { color: 0x1c8bd0, pos: [0, 0.6, 0] })]),
  botella: merge([cyl(0.04, 0.045, 0.2, 14, { color: 0x3aa0dd, rough: 0.15, pos: [0, -0.1, 0] }), cyl(0.014, 0.02, 0.05, 10, { color: 0xf4f4f4, pos: [0, 0.03, 0] })]),
  franela: merge([part(new THREE.PlaneGeometry(0.36, 0.44, 5, 6), { color: 0xe07a1c, rough: 0.95, pos: [0, 0.24, 0] }), part(new THREE.PlaneGeometry(0.36, 0.44).rotateY(Math.PI), { color: 0xe07a1c, rough: 0.95, pos: [0, 0.24, 0] })]),
  // Chaleco antibalas negro del policía, con la palabra adelante y atrás.
  chaleco: merge([part(new THREE.SphereGeometry(1, 28, 18), { ...PANO, scale: [0.185, 0.27, 0.132], pos: [0, 0.0, -0.012] }), rbox(0.29, 0.34, 0.05, 0.024, { ...PANO, pos: [0, 0.02, -0.122] }), rbox(0.3, 0.36, 0.05, 0.024, { ...PANO, pos: [0, 0.02, 0.098] }), ...[-1, 1].flatMap((s) => [tube([[s * 0.1, 0.17, -0.125], [s * 0.115, 0.215, -0.05], [s * 0.115, 0.21, 0.03], [s * 0.1, 0.17, 0.1]], 0.026, PANO, 10, 8), rbox(0.1, 0.11, 0.045, 0.014, { color: 0x16181d, rough: 0.95, pos: [s * 0.08, -0.08, -0.155] })]), rbox(0.045, 0.1, 0.03, 0.01, { color: 0x2b2f35, rough: 0.45, pos: [0.115, 0.13, -0.148] }), rod([0.125, 0.17, -0.148], [0.128, 0.26, -0.14], 0.0035, { color: 0x101114 })]),
  pala: merge([rod([0, -0.35, 0], [0, 0.85, 0], 0.017, { color: 0x9a7042, rough: 0.8 }), box(0.22, 0.3, 0.02, { color: 0x4d5358, metal: 0.8, rough: 0.5, pos: [0, 0.98, 0], rot: [0.15, 0, 0] })]),
});
const chaleco = (n, persona, x) => ({ ...casting(n, persona), ...x });

export class Esquineros {
  constructor(scene, path, crossings, traffic) {
    Object.assign(this, { path, crossings, traffic, on: false }); const C = cosas();
    const crea = (oficio, i, persona, ropa, der, izq) => { const rig = new CharacterRig(crossings.bodies[persona][BODY.plain][0], ropa); rig.root.scale.setScalar(PERSONAS[persona].k); rig.root.visible = false; scene.add(rig.root); for (const [geo, hueso, rot] of [[der, 'haR', -1.35], [izq, 'haL', -0.2]]) if (geo) { const m = new THREE.Mesh(geo, C.mat); m.position.set(hueso === 'haR' ? 0.045 : -0.045, -0.1, -0.01); m.rotation.x = rot; m.layers.set(LAYER_NO_REFLECT); rig.b[hueso].add(m); } return { oficio, i, persona, rig, donde: null, s: -1e6, lat: 0, yaw: 0, ph: i, v: 0, susto: 0, cr: true, walk: false, L: 0.6, W: 0.6, dir: 1, t: 0 }; };
    this.list = [
      ...[0, 1].map((i) => crea('limpia', i, i ? 4 : 0, chaleco(60 + i, i ? 4 : 0, { jacket: [0x8f9aa3, 0xa33a2c][i] }), C.secador, C.botella)), ...[0, 1].map((i) => crea('malabar', i, i ? 1 : 4, chaleco(64 + i, i ? 1 : 4, { jacket: [0xe0a21c, 0x1f9d8a][i], pants: [0x7a2f78, 0xc8402a][i] }))),
      ...[0, 1].map((i) => crea('cuida', i, 2, chaleco(68 + i, 2, { jacket: 0xf0600f, accent: 0xe8ecee, pack: [0x1a2a44, 0x4b2a22][i] }), C.franela)), crea('obra', 0, 2, chaleco(71, 2, { jacket: 0xf07a12, pants: 0x2a3f66, pack: 0xf2c01a }), C.pala),
    ];
    for (const i of [0, 1]) { // policías de a pie: azul marino, chaleco negro y gorra
      const f = crea('poli', i, 2, chaleco(74 + i, 2, { jacket: 0x141c38, pants: 0x151c33, pack: 0x141c38, boot: 0x0b0c0e })), m = new THREE.Mesh(C.chaleco, C.mat), P = new THREE.PlaneGeometry(0.25, 0.063); m.castShadow = true; f.rig.b.chest.add(m); for (const s of [-1, 1]) { const t = new THREE.Mesh(P, cartelito()); t.position.set(0, s < 0 ? 0.04 : 0.11, s < 0 ? -0.1495 : 0.1255); if (s < 0) t.rotation.y = Math.PI; t.layers.set(LAYER_NO_REFLECT); m.add(t); } this.list.push(f);
    }
    this.bolas = new THREE.InstancedMesh(new THREE.SphereGeometry(0.052, 14, 10), new THREE.MeshStandardMaterial({ roughness: 0.4, emissive: 0xffffff, emissiveIntensity: 0.1 }), 6); this.bolas.frustumCulled = false; this.bolas.castShadow = true; [0xff3b2f, 0xffd21f, 0x2fa8ff, 0xff3b2f, 0x3ddc6a, 0xffffff].forEach((c, i) => this.bolas.setColorAt(i, new THREE.Color(c))); scene.add(this.bolas);
  }
  setStage(stage, real) { this.on = !!stage.real; this.autos = (real?.solids ?? []).filter((q) => q[2] > 1.7 && q[2] < 3.4 && q[3] > 1.1 && q[3] < 1.4); for (const f of this.list) this._libre(f); this.bolas.visible = false; this.sal = stage.id.length; }
  setLook(look) { this.bolas.material.emissiveIntensity = 0.1 + 0.9 * look.lamps; }
  _libre(f) { f.donde = null; f.walk = f.rig.root.visible = false; f.s = -1e6; }

  _reparte(p, obras) {
    const toma = (oficio, donde, s, lat, yaw = 0) => { if (this.list.some((f) => f.donde === donde)) return; const f = this.list.find((x) => x.oficio === oficio && !x.donde); if (f) Object.assign(f, { donde, s, lat, yaw, casa: lat, susto: 0, dijo: false, t: 0, v: 0 }); };
    for (const c of this.crossings.slots) if (c.light && !c.none && c.i >= 0 && c.s - p.s > 25 && c.s - p.s < VE) { const h = hash(c.i, 970 + this.sal), id = `x${c.i}`; if (h < 0.42) toma('limpia', id, c.s - 7, calzada.eje(c.s) + 0.12, Math.PI); else if (h < 0.8) toma('malabar', id, c.s - 1.4, c.half + 0.8, Math.PI / 2); else toma('poli', id, c.s - 9, c.half + 0.75, Math.PI * 0.75); }
    this.autos.forEach((a, i) => { if (a[0] - p.s > 40 && a[0] - p.s < VE && hash(i, 975) < (calzada.estaciona(a[0]) ? 0.07 : 0.3)) toma('cuida', `a${i}`, a[0] - a[2] - 0.8, a[1] - Math.sign(a[1]) * 0.5, Math.PI); });
    for (const o of obras?.obreros ?? []) if (o.s - p.s > 30 && o.s - p.s < VE + 60) toma('obra', o, o.a + o.dir * 16.4, o.lat - o.dir * 0.2, o.dir * -1.2);
  }

  update(dt, p, obras) {
    if (!this.on) return; this.dt = dt; this._reparte(p, obras); let bolas = 0;
    for (const f of this.list) {
      if (!f.donde) continue; const rel = f.s - p.s; if (rel < -26 || rel > VE + 90) { this._libre(f); continue; }
      f.t += dt; f.susto = Math.max(0, f.susto - dt); const [ds, dl, yaw, base] = this[`_${f.oficio}`](f, p, dt), d = Math.hypot(ds, dl), paso = f.susto > 0 ? 0 : Math.min(d, (f.oficio === 'malabar' ? 2.5 : 1.7) * dt); // va caminando hasta donde trabaja
      if (d > 0.04) { f.s += (ds / d) * paso; f.lat += (dl / d) * paso; } f.v = damp(f.v, d > 0.12 && paso ? paso / dt : 0, 9, dt); f.walk = Math.abs(f.lat) < calzada.half(f.s); this._roce(f, p, rel);
      const R = f.rig, ve = rel > -24 && rel < VE; R.root.visible = ve; if (!ve) continue; this.crossings.wear(f, BODY.plain); R.setLod(pickLod(camDist(rel), R.lod, LOD_DIST.person)); R.mesh.castShadow = Math.abs(rel) < 50;
      const rumbo = d > 0.25 && !f.susto ? Math.atan2(-dl, ds) : yaw; f.yaw += Math.atan2(Math.sin(rumbo - f.yaw), Math.cos(rumbo - f.yaw)) * Math.min(1, dt * 8); this.path.toWorld(f.s, f.lat, f.walk ? 0 : CURB_H, R.root.position); R.root.rotation.y = -this.path.heading(f.s) + f.yaw;
      Object.assign(_t, IDLE, f.susto > 0 ? SCARE : base); f.ph += f.v * 4.1 * dt; const A = clamp(f.v / 1.7, 0, 1.3), a = Math.cos(f.ph), b = Math.sin(f.ph); if (A > 0.05 && !f.susto) { _t.lfZ = -a * 0.31 * A; _t.rfZ = a * 0.31 * A; _t.lfY = Math.max(0, b) * 0.13 * A; _t.rfY = Math.max(0, -b) * 0.13 * A; _t.hipY = 0.925; }
      R.blend(_t, f.oficio === 'malabar' ? 0.6 : 1 - Math.exp(-13 * dt)); R.solve();
      if (f.oficio === 'malabar' && f.actua && bolas < 6) { R.root.updateMatrixWorld(); for (let k = 0; k < 3; k++) { const u = (f.t * 0.92 + k / 3) % 1, w = u * 2 % 1, s = u < 0.5 ? 1 : -1; _m.makeTranslation(s * (0.24 - 0.42 * w), 1.12 + 3.7 * w * (1 - w), -0.36).premultiply(R.root.matrixWorld); this.bolas.setMatrixAt(bolas++, _m); } }
    }
    this.bolas.count = bolas; this.bolas.visible = bolas > 0; this.bolas.instanceMatrix.needsUpdate = true;
  }

  _roce(f, p, rel) {
    const dl = Math.abs(p.lat - f.lat); if (f.susto > 0 || Math.abs(rel) > 0.75 || p.y > 1.5 || p.v < 2.5 || p.mode === 'crash' || p.mode === 'roof') return;
    if (dl < 0.5 && p.mode !== 'skitch') { f.susto = 1.7; if (p.safe <= 0) p.crash(12, { limpia: '¡EL LIMPIAVIDRIOS!', malabar: '¡EL MALABARISTA!', cuida: '¡EL CUIDACOCHES!', obra: '¡EL OBRERO!', poli: '¡AL MILICO NO!' }[f.oficio]); this.onSusto?.(f); } else if (dl < 1.3) { f.susto = 1; p.addScore(90, 'POR UN PELO'); this.onSusto?.(f); }
  }
  _cruce(f) { return this.crossings.slots.find((c) => `x${c.i}` === f.donde); }

  /** Con la roja se arrima al primer auto parado de su lado y le pasa el secador por el parabrisas. */
  _limpia(f, p) {
    const c = this._cruce(f), libre = c && (c.phase === 'r' && c.t > 1.2), k = libre && this.traffic.cars.filter((x) => x.dir > 0 && !x.esp?.derecha && !x.sirena && x.v < 0.6 && x.lat - calzada.eje(x.s) < 3 && x.s < c.s && c.s - x.s < 24).sort((a, b) => b.s - a.s)[0]; if (!c) return [0, 0, f.yaw, IDLE];
    if (!k) return [c.s - 7 - f.s, f.casa - f.lat, Math.PI, { rhX: 0.24, rhY: 1.05, rhZ: -0.22 }];
    const s = k.s + k.L * 0.17, ds = s - f.s; if (Math.abs(ds) < 0.3 && !f.dijo && Math.abs(s - p.s) < 26) { f.dijo = true; this.onDice?.('limpia', f.rig.root); }
    const w = Math.sin(f.t * 5.2); return [ds, k.lat - k.W / 2 - 0.36 - f.lat, -1.25, Math.abs(ds) < 0.5 ? { ...LIMPIA, rhX: 0.12 + w * 0.26, rhY: 1.3 + Math.cos(f.t * 5.2) * 0.07, rhZ: -0.55 } : IDLE];
  }
  /** Sale a la cebra con la roja, tira tres pelotas y vuelve a la vereda antes de la verde. */
  _malabar(f, p) {
    const c = this._cruce(f); f.actua = false; if (!c) return [0, 0, f.yaw, IDLE]; const va = c.phase === 'r' && c.t > 2.9, lat = va ? calzada.eje(c.s) + 2.6 : f.casa, dl = lat - f.lat; f.actua = va && Math.abs(dl) < 0.6;
    if (f.actua && !f.dijo && f.t > 2 && c.t < 4) { f.dijo = true; if (Math.abs(f.s - p.s) < 30) this.onDice?.('malabar', f.rig.root); }
    const a = f.t * 0.92 * Math.PI * 2; return [c.s - 1.4 - f.s, dl, Math.PI, f.actua ? { rhX: 0.24, rhY: 1.1 + Math.sin(a * 1.5) * 0.07, rhZ: -0.34, lhX: -0.24, lhY: 1.1 - Math.sin(a * 1.5) * 0.07, lhZ: -0.34, hdP: -0.28 } : IDLE];
  }
  _cuida(f, p) { const cerca = Math.abs(f.s - p.s) < 34, w = f.t * (cerca ? 8 : 3); if (cerca && !f.dijo && f.s > p.s && f.s - p.s < 20) { f.dijo = true; if (hash(f.i, Math.floor(f.t * 9)) < 0.7) this.onDice?.('cuida', f.rig.root); } return [0, 0, Math.PI, { rhX: 0.6 + Math.sin(w) * 0.16, rhY: (cerca ? 1.55 : 1.15) + Math.cos(w) * 0.16, rhZ: -0.3, chYaw: Math.sin(w * 0.5) * 0.1 }]; }
  /** Mira la calle con las manos en el chaleco; si pasás colgado de un auto, te pega el grito. */
  _poli(f, p) {
    const rel = f.s - p.s, ve = p.mode === 'skitch' && rel > 2 && rel < 26; if (ve && !f.dijo) { f.dijo = true; f.grita = 2; this.onDice?.('poli', f.rig.root); } f.grita = Math.max(0, (f.grita ?? 0) - this.dt);
    return [0, 0, Math.PI * (Math.abs(rel) < 30 ? 0.9 : 0.72), f.grita > 0 ? { rhX: 0.42, rhY: 1.72 + Math.sin(f.t * 11) * 0.08, rhZ: -0.32, lhX: -0.15, lhY: 1.16, lhZ: -0.27 } : { rhX: 0.11, rhY: 1.2, rhZ: -0.27, lhX: -0.11, lhY: 1.2, lhZ: -0.27, elbow: 0.6, hdYaw: Math.sin(f.t * 0.7) * 0.5, hipX: Math.sin(f.t * 0.45) * 0.025 }];
  }
  _obra(f, p) { const u = Math.max(0, Math.sin(f.t * 2.2)); if (!f.dijo && f.s - p.s > 0 && f.s - p.s < 18 && p.lat * f.lat > 0) { f.dijo = true; this.onDice?.('obra', f.rig.root); } return [0, 0, f.donde.dir * -1.2, { ...PALA, rhY: PALA.rhY + u * 0.3, lhY: PALA.lhY + u * 0.16, chP: 0.6 - u * 0.35, chYaw: u * 0.3 }]; }
}
