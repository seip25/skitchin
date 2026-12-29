import * as THREE from 'three';
import { loadLods, loadModel } from '../assets/AssetLoader.js';
import { BODY, casting, PERSONAS } from '../world/Crossings.js';
import { calzada } from '../world/Calzada.js';
import { vertexPBR } from '../utils/geometry.js';
import { damp, hash } from '../utils/math.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { CharacterRig, pose } from './CharacterRig.js';
import { bakedRide } from './Rider.js';

/*
 * Ciclistas de la ciclovía central (stage.ciclovia): van de a uno por mano, frenan en el semáforo con un pie en el piso y, si el
 * jugador los roza, se tambalean y lo hacen perder velocidad. Un grupo fijo se reparte alrededor del jugador.
 */
const N = 7, BEHIND = 24, AHEAD = 270, FIN = 3540, R_RUEDA = 0.291, COLOR = [0x1f7a4c, 0xc8202a, 0x1c49ad, 0xe0a21a, 0xe9e8e3, 0x23262b, 0x7a4a86];
const SENTADO = pose({ hipY: 1.03, hipZ: 0.22, hipP: 0.34, chP: 0.44, hdP: 0.06, lfX: -0.12, rfX: 0.12, elbow: 0.3, lhX: -0.31, lhY: 1.02, lhZ: -0.4, rhX: 0.31, rhY: 1.02, rhZ: -0.4 }), _t = pose({});

export class Ciclistas {
  constructor(scene, path, crossings) {
    this.path = path; this.crossings = crossings; this.zona = null;
    this.list = Array.from({ length: N }, (_, i) => {
      const persona = (i * 5 + 3) % PERSONAS.length, rig = new CharacterRig(crossings.bodies[persona][BODY.plain][0], casting(i + 40, persona)), root = new THREE.Group(), mat = vertexPBR({ coat: true, rim: true, spin: true, slots: 1, side: THREE.DoubleSide }); mat.userData.u.uSlot.value[0].set(COLOR[i % COLOR.length]);
      root.rotation.order = 'YXZ'; root.add(rig.root); root.visible = false; scene.add(root); rig.blend(SENTADO, 1);
      return { i, rig, root, mat, bici: null, persona, s: -1e6, lat: 0, v: 0, v0: 5, dir: i % 2 ? -1 : 1, L: 1.8, W: 0.7, cr: true, walk: false, ph: i, susto: 0, cool: 0, rude: false };
    });
    Promise.all([loadModel('bmx'), loadLods('bmx')]).then(([g, l]) => { if (!g) return; const geos = [g, ...(l ?? [])].map((x, k) => bakedRide('bmx', k, x)); for (const c of this.list) { c.bici = new THREE.Mesh(geos[0], c.mat); c.bici.castShadow = c.bici.receiveShadow = true; c.bici.userData.lods = geos; c.root.add(c.bici); } });
  }

  setStage(stage) { this.zona = stage.ciclovia ? [stage.ciclovia[1] + 6, FIN] : null; for (const c of this.list) this._libre(c); }
  _libre(c) { c.s = -1e6; c.walk = c.root.visible = false; c.cool = 0; }

  _entra(c, ps) {
    const [a, z] = this.zona, s = ps + (c.nuevo ? 130 : 25) + Math.random() * (AHEAD - 140); c.cool = 0.4 + Math.random();
    if (s < a || s > z || this.list.some((o) => o !== c && o.dir === c.dir && Math.abs(o.s - s) < 11)) return;
    c.nuevo = true; Object.assign(c, { s, v0: 4.2 + Math.random() * 2.4, susto: 0, walk: true }); c.v = c.v0; c.lat = c.dir * calzada.eje(s) * 0.5; this.crossings.wear(c, BODY.plain);
  }

  update(dt, player) {
    if (!this.zona) return;
    for (const c of this.list) {
      if ((c.cool -= dt) > 0) continue; if (!c.walk) { this._entra(c, player.s); continue; }
      const rel = c.s - player.s; if (rel < -BEHIND || rel > AHEAD + 40 || c.s < this.zona[0] || c.s > this.zona[1]) { this._libre(c); continue; }
      let hueco = this.crossings.stopFor(c); for (const o of this.list) if (o !== c && o.walk && o.dir === c.dir) { const d = (o.s - c.s) * c.dir - 2.6; if (d > -1 && d < hueco) hueco = d; }
      const quiere = Math.min(c.v0 * (c.susto > 0 ? 0.6 : 1), Math.sqrt(3.2 * Math.max(0, hueco - 0.4))); c.v = quiere < c.v ? Math.max(quiere, c.v - 5 * dt) : Math.min(quiere, c.v + 1.3 * dt); c.s += c.v * c.dir * dt; c.susto = Math.max(0, c.susto - dt);
      c.lat = damp(c.lat, c.dir * calzada.eje(c.s) * 0.5 + Math.sin(c.ph * 0.23 + c.i) * 0.06, 4, dt); this._roce(c, player); this._dibuja(c, rel, dt);
    }
  }

  _roce(c, p) {
    if (c.susto > 0.7 || p.y > 1 || p.mode === 'crash' || p.mode === 'skitch' || Math.abs(p.s - c.s) > 1.35 || Math.abs(p.lat - c.lat) > 0.66) return;
    const k = Math.sign(p.lat - c.lat) || 1; p.vl = k * 6; p.v *= 0.7; p.shake = Math.max(p.shake, 0.6); p.on.scrape?.(p); c.susto = 1.6; this.onRoce?.();
  }

  _dibuja(c, rel, dt) {
    const { rig, root } = c; root.visible = !!c.bici; if (!c.bici) return; const l = pickLod(camDist(rel), rig.lod, LOD_DIST.person); this.crossings.wear(c, BODY.plain); rig.setLod(l); c.bici.geometry = c.bici.userData.lods[Math.min(l, c.bici.userData.lods.length - 1)]; rig.mesh.castShadow = c.bici.castShadow = Math.abs(rel) < 50;
    this.path.toWorld(c.s, c.lat, 0, root.position); const quieto = 1 - Math.min(1, c.v / 0.9), mece = Math.sin(c.ph) * 0.025 * (1 - quieto) + Math.sin(c.susto * 15) * 0.2 * Math.min(1, c.susto); root.rotation.set(0, -this.path.heading(c.s) + (c.dir < 0 ? Math.PI : 0), mece + quieto * 0.07);
    const r = c.mat.userData.u.uRoll; r.value = (r.value - (c.v * dt) / R_RUEDA) % (Math.PI * 2); c.ph += c.v * dt * 1.15; if (rel > 90 && (c.tick = (c.tick ?? c.i) + 1) % 2) return;
    const a = c.ph; Object.assign(_t, SENTADO); _t.lfY = 0.27 + Math.sin(a) * 0.15; _t.lfZ = 0.02 + Math.cos(a) * 0.15; _t.rfY = 0.27 - Math.sin(a) * 0.15; _t.rfZ = 0.02 - Math.cos(a) * 0.15; _t.hdYaw = Math.sin(a * 0.11 + c.i * 2) * 0.35;
    if (quieto > 0.5) { _t.lfX = -0.34; _t.lfY = 0.03; _t.lfZ = -0.05; _t.hipX = -0.05; _t.rfY = 0.3; _t.rfZ = -0.1; _t.hdYaw = Math.sin(performance.now() * 0.0007 + c.i) * 0.6; }
    rig.blend(_t, 1 - Math.exp(-14 * dt)); rig.solve();
  }
}
