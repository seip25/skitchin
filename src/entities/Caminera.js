import * as THREE from 'three';
import { CURB_H } from '../config.js';
import { calzada } from '../world/Calzada.js';
import { BODY, casting, IDLE, nearCrossing, PERSONAS } from '../world/Crossings.js';
import { clamp, damp } from '../utils/math.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { CharacterRig, pose } from './CharacterRig.js';

/*
 * Los chanchos. La caminera espera en un puesto sobre la vereda, con un agente al lado, y sale atrás del que pase en moto o monopatín:
 * el jugador o un rival. El patrullero anda suelto por la calle y persigue al que ve colgado de un auto. Se zafa sacándoles distancia o,
 * con el patrullero, soltándose a tiempo; si se te pegan, multa: te frenan y te descuentan puntos.
 */
const MOTORES = new Set(['moto', 'scooter']), PEGADO = 2.1, MULTA = 500, TOPE = 31, _t = pose({});
const ALTO = { rhX: 0.3, rhY: 1.78, rhZ: -0.28, lhX: -0.3, lhY: 1.12, lhZ: -0.42, chP: 0.04 }, ANOTA = { rhX: 0.05, rhY: 1.16, rhZ: -0.3, lhX: -0.1, lhY: 1.1, lhZ: -0.27, hdP: 0.4 };

export class Caminera {
  constructor(scene, path, traffic, crossings) {
    this.path = path; this.traffic = traffic; this.crossings = crossings;
    const persona = 2, ropa = { ...casting(3, persona), jacket: 0xd9e11c, pants: 0x20262c, pack: 0x0d0e10, accent: 0xc9ced2, boot: 0x0e0f11 }; // chaleco de alta visibilidad y gorra negra
    this.agente = { persona, rig: new CharacterRig(crossings.bodies[persona][BODY.plain][0], ropa) }; this.agente.rig.root.scale.setScalar(PERSONAS[persona].k * 1.03); this.agente.rig.root.visible = false; scene.add(this.agente.rig.root);
  }

  setStage(stage) {
    this.uy = !!stage.real; const de = (t) => this.traffic.cars.find((c) => c.esp?.tipo === t);
    this.auto = de(this.uy ? 'caminera' : 'patrulla'); this.ronda = this.uy ? de('patrulla') : null; this.reset();
  }
  reset() { this.modo = 'espera'; this.t = 9 + Math.random() * 7; this.paz = 0; this.pegado = 0; this.lejos = 0; this.dura = 0; this.quien = null; this.c = null; this.sAgente = -1e6; this.agente.rig.root.visible = false; this.barra = null; }

  /** Vereda libre para el puesto: sin árbol, rampa, baranda ni esquina. */
  _lugar(ps, world) {
    for (let s = ps + 190; s < ps + 330; s += 7) {
      if (calzada.borde(s) - calzada.half(s) < 5.8 || s > this.meta - 160 || world.obras?.fijos.some((q) => q.s > s - 6 && q.s < s + 24)) continue; const lat = Math.max(calzada.half(s) + 1.25, this.uy ? 0 : 12.4), R = world.roadside; let ok = true;
      for (let d = -4; d <= 13 && ok; d += 1) { if (nearCrossing(s + d, 9) || world.obras?.ocupa(s + d, 9)) ok = false; for (const l of [lat - 1, lat, lat + 1]) if (R.solidAt(s + d, l) || R.rampAt(s + d, l) || R.railAt(s + d, l, 0.8)) ok = false; }
      if (ok) return { s, lat };
    }
    return null;
  }
  _instala(p, world) {
    const q = this._lugar(p.s, world), c = this.auto; if (!q || !c) { this.t = 4; return; }
    Object.assign(c, { activo: true, off: false, cool: 0, quieto: true, sirena: false, caza: null, hitched: false, dir: 1, s: q.s, lat: q.lat, tLat: q.lat, v: 0, v0: 9, nerve: 26, vCaza: 0, lane: calzada.lanes(q.s) - 1, tLane: 9, yaw: 0, pitch: 0, roll: 0, brake: 0, blink: 0, passed: false, salto: 0, parado: 0 });
    this.c = c; this.modo = 'puesto'; this.sAgente = q.s - 4.1; this.lAgente = q.lat - 0.75; this.alza = 0;
  }

  _arranca(c, quien, motivo) {
    this.modo = 'caza'; this.c = c; this.quien = quien; this.motivo = motivo; this.pegado = this.lejos = this.dura = 0; c.quieto = false; c.caza = quien; c.sirena = true; c.vCaza = 20; c.lane = calzada.lanes(c.s) - 1; c.tLat = calzada.centro(c.s) + c.dir * (calzada.eje(c.s) + 1.75 + 3.5 * c.lane); c.hitched = false; this.suelto = 0;
    this.onSale?.(quien, motivo);
  }
  _termina(como) { const c = this.c, q = this.quien; this.barra = null; this.onFin?.(como, q, this.motivo); c.caza = null; c.sirena = false; c.v0 = 9.5; c.fast = false; c.hitched = false; this.quien = null; this.modo = 'espera'; this.t = 30 + Math.random() * 16; this.paz = 14; }

  update(dt, p, rivals, world, corriendo, meta) {
    this.meta = meta; if (corriendo) { this.paz = Math.max(0, this.paz - dt); this[`_${this.modo}`]?.(dt, p, rivals, world); this._ronda(p); }
    this._agente(dt, p);
  }
  _espera(dt, p, rivals, world) { const c = this.auto; if ((this.t -= dt) > 0 || !c || c.activo && c !== this.ronda) return; if (rivals.list.some((r) => MOTORES.has(r.rider.kind) && r.s < p.s + 120 && r.s > p.s - 80) || MOTORES.has(p.rider.kind)) this._instala(p, world); else this.t = 3; }

  _toca(p, rivals) { // a quién le toca: primero vos, si venís en algo con motor
    const c = this.c, cerca = (o) => o.s > c.s - 4 - o.v * 0.6 && o.s < c.s + 24 && o.v > 6 && Math.abs(o.lat) < 14; if (MOTORES.has(p.rider.kind) && p.mode !== 'crash' && cerca(p)) return p;
    const vos = MOTORES.has(p.rider.kind) && p.s < c.s && p.s > c.s - 45; return vos ? null : rivals.list.find((r) => MOTORES.has(r.rider.kind) && !r.red && r.mode === 'ride' && Math.abs(r.s - p.s) < 95 && cerca(r));
  }
  _puesto(dt, p, rivals) {
    const c = this.c; if (!c.activo || c.s < p.s - 85) { c.activo = false; this.modo = 'espera'; this.t = 6; return; }
    const viene = [p, ...rivals.list].some((o) => MOTORES.has(o.rider.kind) && c.s - o.s > 0 && c.s - o.s < 48); this.alza = damp(this.alza, viene ? 1 : 0, 6, dt); const q = this._toca(p, rivals); if (q) this._arranca(c, q, 'motor');
  }

  /** El patrullero de ronda: te ve colgado un rato y prende la sirena. */
  _ronda(p) {
    const c = this.ronda; if (!c || this.quien || this.modo === 'puesto' || this.paz > 0 || c.off || c.s < -1e5 || c.dir < 0 || c.hitched || c.cool > 0) return;
    if (p.mode === 'skitch' && p.car !== c && p.hitchT > 1.8 && c.s - p.s < 42 && c.s - p.s > -60) this._arranca(c, p, 'colgado');
  }

  _caza(dt, p) {
    const c = this.c, q = this.quien, gap = q.s - c.s - c.L / 2, vos = q === p; this.dura += dt; if (q.mode === 'crash') { if (this.dura > 1.5) this._termina('cayo'); return; }
    c.vCaza = clamp(q.v + clamp((gap - 2.6) * 0.5, -9, 6), 0, TOPE); const d = gap + c.L / 2;
    const encima = this.dura > 2.5 && gap > -2.5 && gap < 5.5 && Math.abs(q.lat - c.lat) < 2.7 && (q.y ?? 0) < 1.2 && q.mode !== 'roof'; this.pegado = clamp(this.pegado + (encima ? dt / PEGADO : -dt * 0.35), 0, 1);
    if (this.motivo === 'colgado') { this.suelto = p.mode === 'skitch' ? 0 : this.suelto + dt; if (this.suelto > 2.6) return this._termina('disimulo'); }
    this.lejos = (this.dura > 4.5 && gap > 78) || gap < -45 ? this.lejos + dt : 0; if (vos) this.barra = { d: Math.max(0, d), k: this.pegado, zafa: this.lejos / 1.6 };
    if (this.pegado >= 1) { this._multa(q, vos); this._termina('multa'); } else if (this.lejos > 1.6 || this.dura > (vos ? 30 : 17) || c.s < -1e5) this._termina('zafo');
  }
  _multa(q, vos) { if (vos) { if (q.car) q._release(false); q.multa = 1.7; q.score = Math.max(0, q.score - MULTA); q.combo = 1; q.comboT = q.boost = 0; q.shake = 0.7; } else { q.car = q.foe = null; q.multa = 2.8; } }

  _agente(dt, p) {
    const f = this.agente, R = f.rig, rel = this.sAgente - p.s, ve = rel > -25 && rel < 170; R.root.visible = ve; if (!ve) { if (rel < -60 && this.modo !== 'puesto') this.sAgente = -1e6; return; }
    this.crossings.wear(f, BODY.plain); R.setLod(pickLod(camDist(rel), R.lod, LOD_DIST.person)); this.path.toWorld(this.sAgente, this.lAgente, CURB_H, R.root.position); R.root.rotation.y = -this.path.heading(this.sAgente) + Math.PI - 0.35;
    const t = (f.t = (f.t ?? 0) + dt), a = this.modo === 'puesto' ? this.alza ?? 0 : 0, B = a > 0.4 ? ALTO : ANOTA; Object.assign(_t, IDLE, B); if (B === ALTO) _t.rhX += Math.sin(t * 9) * 0.05; _t.hipX = Math.sin(t * 0.6) * 0.02; _t.hdYaw = B === ANOTA ? 0 : 0.3; R.blend(_t, 1 - Math.exp(-9 * dt)); R.solve();
  }
}
