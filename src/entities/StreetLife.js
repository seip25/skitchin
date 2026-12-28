import { CURB_H } from '../config.js';
import { calzada } from '../world/Calzada.js';
import { clamp, damp, hash } from '../utils/math.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { CharacterRig, pose } from './CharacterRig.js';
import { BODY, IDLE, LOOKS, PHONE, SCARE, SKINS } from '../world/Crossings.js';

/*
 * Gente de la vereda: la que espera el ómnibus, camina mirando el celular o atiende un puesto, y los arrebatadores que
 * esperan en la esquina. Un grupo fijo de cuerpos se reparte entre los puestos más cercanos al jugador.
 * Puesto: { k: 'espera' | 'vende' | 'camina' | 'robo', s, lat, yaw, cel, to } — en 'robo', to es dónde espera el ladrón.
 */
const POOL = 12, BEHIND = 20, AHEAD = 140, RUN = 7.4;
const LEAN = pose({ hipY: 0.9, chP: -0.06, hdP: 0.08, lfX: -0.1, lfZ: -0.12, rfX: 0.13, rfZ: 0.1, lhX: -0.12, lhY: 1.16, lhZ: -0.2, rhX: 0.12, rhY: 1.1, rhZ: -0.21 }); // de brazos cruzados
const HANDS_UP = SCARE, _t = pose({});

export class StreetLife {
  constructor(scene, path, crossings) {
    this.path = path; this.bodies = crossings.bodies; this.spots = [];
    this.folk = Array.from({ length: POOL }, (_, i) => {
      const look = LOOKS[(i * 3 + 1) % LOOKS.length], skin = SKINS[(i * 2 + 1) % SKINS.length], rig = new CharacterRig(this.bodies[BODY.plain][0], { ...look, skin, glove: skin, visor: i % 2 ? skin : 0x17120f, boot: 0x2a211b, accent: look.jacket, light: look.jacket });
      rig.root.scale.setScalar(0.92 + hash(i, 8) * 0.13); rig.root.visible = false; scene.add(rig.root); return { rig, i, spot: null };
    });
  }
  setStage(spots) { this.spots = (spots ?? []).flatMap((q) => (q.k === 'robo' ? this._pair(q) : [{ ...q }])); for (const f of this.folk) this._free(f); }
  /** El robo son dos puestos enlazados: quien mira el celular y quien lo espera. */
  _pair(q) { const v = { ...q, k: 'victima', cel: true }, l = { ...q, k: 'ladron', s: q.to[0], lat: q.to[1], cel: false, prey: v, yaw: Math.PI }; v.thief = l; return [v, l]; }
  _free(f) { if (f.spot) f.spot.who = null; f.spot = null; f.rig.root.visible = false; }
  _wear(f, b) { if (f.body === b && f.src === this.bodies[b][0]) return; f.body = b; f.src = this.bodies[b][0]; f.rig.lods = this.bodies[b]; f.rig.lod = -1; f.rig.setLod(0); }

  update(dt, player) {
    for (const q of this.spots) { // cada puesto se ocupa una sola vez por pasada
      const d = (q.who?.s ?? q.s) - player.s; if (q.who) { if (d < -BEHIND || q.gone) { this._free(q.who); q.done = true; } continue; }
      if (q.done || d < 0 || d > AHEAD) continue; const f = this.folk.find((x) => !x.spot); if (!f) break;
      Object.assign(f, { spot: q, s: q.s, lat: q.lat, yaw: q.yaw ?? 0, v: 0, ph: Math.random() * 6, scare: 0, state: '', t: 0, dir: q.yaw ? -1 : 1 }); q.who = f; this._wear(f, q.cel ? BODY.phone : BODY.plain); f.rig.blend(IDLE, 1);
    }
    for (const f of this.folk) if (f.spot) this._act(f, dt, player);
  }

  _act(f, dt, player) {
    const q = f.spot, ahead = f.s - player.s, side = Math.sign(f.lat); let v = 0, yaw = q.yaw ?? 0, base = q.cel || f.state === 'huye' ? { ...IDLE, ...PHONE } : IDLE;
    f.t += dt; f.scare = Math.max(0, f.scare - dt);
    if (q.k === 'camina') { v = q.cel ? 0.95 : 1.35; if ((f.s - q.s) * f.dir > q.to) f.dir *= -1; f.s += f.dir * v * dt; yaw = f.dir > 0 ? 0 : Math.PI; }
    else if (q.k === 'vende') base = { ...IDLE, rhX: 0.3 + Math.sin(f.t * 2.3 + f.i) * 0.06, rhY: 1.18 + Math.max(0, Math.sin(f.t * 1.1 + f.i)) * 0.32, rhZ: -0.34, lhX: -0.24, lhY: 1.02, lhZ: -0.24, chYaw: Math.sin(f.t * 0.6 + f.i) * 0.25 };
    else if (q.k === 'victima') { if (f.state === 'robada') { base = f.t < 2.2 ? SCARE : { ...IDLE, rhX: 0.2, rhY: 1.5, rhZ: -0.45, chP: 0.1 }; yaw = 0; } }
    else if (q.k === 'ladron') [v, yaw, base] = this._thief(f, q, dt, player, side, base);
    if (f.spot !== q) return;
    // el que tiene al jugador encima da un paso atrás
    if (q.k !== 'ladron' && Math.abs(ahead) < 5 && Math.abs(player.lat - f.lat) < 1.5 && player.v > 4 && player.y < 1.5) f.scare = 0.8;
    f.back = damp(f.back ?? 0, f.scare > 0 ? 0.9 : 0, 6, dt); if (f.scare > 0) base = SCARE;

    const R = f.rig, show = ahead > -BEHIND && ahead < AHEAD; R.root.visible = show; if (!show) return;
    R.mesh.castShadow = Math.abs(ahead) < 45; R.setLod(pickLod(camDist(ahead), R.lod, LOD_DIST.person));
    const lat = f.lat + side * f.back; this.path.toWorld(f.s, lat, Math.abs(lat) > calzada.half(f.s) ? CURB_H : 0, R.root.position);
    f.yaw += Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) * Math.min(1, dt * 9); R.root.rotation.y = -this.path.heading(f.s) + f.yaw;
    if (ahead > 80 && (f.tick = (f.tick ?? f.i) + 1) % 3) return;
    f.pv = damp(f.pv ?? 0, v, 8, dt); f.ph += f.pv * (f.pv > 3 ? 1.75 : 4.1) * dt * (ahead > 80 ? 3 : 1);
    Object.assign(_t, base); const run = clamp((f.pv - 2) / 3, 0, 1), A = clamp(f.pv / 1.7, 0, 1) * (1 + run * 0.75), a = Math.cos(f.ph), b = Math.sin(f.ph);
    if (A > 0.03 && f.scare <= 0) {
      _t.lfX = -0.1; _t.rfX = 0.1; _t.lfZ = -a * 0.31 * A; _t.rfZ = a * 0.31 * A; _t.lfY = Math.max(0, b) * (0.13 + run * 0.2) * A; _t.rfY = Math.max(0, -b) * (0.13 + run * 0.2) * A;
      _t.lfP = -a * 0.3 * A * (b > 0 ? 1 : 0.4); _t.rfP = a * 0.3 * A * (b < 0 ? 1 : 0.4); _t.hipY = 0.925 - 0.03 * A + Math.abs(b) * 0.03 * A; _t.hipP = _t.chP = 0.05 * A + run * 0.2; _t.chYaw = a * 0.12 * A;
      if (run > 0.3) { _t.lhY = 1.12 + a * 0.14; _t.lhZ = -0.12 + a * 0.3; _t.rhY = 1.12 - a * 0.14; _t.rhZ = -0.12 - a * 0.3; _t.hdP = 0; _t.hdYaw = Math.sin(f.t * 2) > 0.7 ? 0.9 : 0; } else if (!q.cel) { _t.lhZ += a * 0.24 * A; _t.rhZ -= a * 0.24 * A; }
    } else if (f.scare <= 0) { _t.hipX = Math.sin(f.t * 0.5 + f.i) * 0.025; if (base === IDLE || base === LEAN) _t.hdYaw = Math.sin(f.t * 0.7 + f.i * 2) * 0.6; }
    R.blend(_t, 0.4); R.solve();
  }

  /** Espera de brazos cruzados; cuando el jugador se acerca, manotea el celular y escapa por la vereda. */
  _thief(f, q, dt, player, side, base) {
    const prey = q.prey.who, ahead = f.s - player.s;
    if (!f.state) {
      if (!prey) return [0, Math.PI, LEAN]; const near = (prey.s - player.s) < Math.max(30, player.v * 2.6);
      if (near && ahead > 0) { f.state = 'va'; f.t = 0; } return [0, Math.PI, LEAN];
    }
    if (f.state === 'va') {
      if (!prey) { q.gone = true; return [0, Math.PI, LEAN]; }
      const ds = prey.s + 0.75 - f.s, dl = prey.lat - f.lat, d = Math.hypot(ds, dl), step = Math.min(d, 5.2 * dt);
      if (d > 0.12) { f.s += (ds / d) * step; f.lat += (dl / d) * step; }
      if (d < 0.35) { f.state = 'huye'; f.t = 0; f.pace = clamp(player.v * 0.55, 5.5, RUN); this._wear(f, BODY.phone); prey.spot.cel = false; prey.state = 'robada'; prey.t = 0; this._wear(prey, BODY.plain); this.onSteal?.(); }
      return [5.2, Math.PI, { ...IDLE, rhX: 0.1, rhY: 1.3, rhZ: -0.55 }];
    }
    if (f.state === 'huye') {
      f.s += f.pace * dt; f.lat = damp(f.lat, side * 12.5, 3, dt);
      const dl = Math.abs(player.lat - f.lat), ds = Math.abs(ahead), hit = player.punch > 0.35 && ds < 2.6 && dl < 2.7;
      if (f.t > 0.4 && player.mode !== 'crash' && player.y < 1.5 && (hit || (ds < 1.3 && dl < 1.15 && player.v > 3))) { f.state = 'preso'; f.t = 0; this._wear(f, BODY.plain); if (prey) { prey.spot.cel = true; prey.state = ''; this._wear(prey, BODY.phone); } player.addScore(400, '¡CELULAR RECUPERADO!'); this.onRescue?.(); }
      else if (f.t > 9) f.state = 'dobla';
      return [f.pace, 0, IDLE];
    }
    if (f.state === 'dobla') { f.lat += side * RUN * dt; if (Math.abs(f.lat) > 24) q.gone = true; return [RUN, -side * (Math.PI / 2), IDLE]; }
    return [0, Math.PI, HANDS_UP];
  }
}
