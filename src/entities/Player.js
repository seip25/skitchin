import { empujar, rodar, tirar } from './Caida.js';
import * as THREE from 'three';
import { relieve } from '../world/Relieve.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CURB_H, LAYER_PLAYER, PLAYER_LIMIT, WALK_END } from '../config.js';
import { calzada } from '../world/Calzada.js';
import { clamp, damp, lerp, waterAt } from '../utils/math.js';
import { ASSETS, loadModel } from '../assets/AssetLoader.js';
import { Rider } from './Rider.js';
import { Tricks } from './Tricks.js';

const G = 15.5, HOMBRO = 0.86; // HOMBRO: lugar que ocupa cada uno en el paragolpes
export const PLAYER_PALETTE = { jacket: 0x43206b, pants: 0x272c35, helmet: 0x14161a, accent: 0xff6a1a, boot: 0x1b1d21, pack: 0x1d2025, skin: 0x9c6848, hair: 0x1a120c, light: 0xff2412 };

/** Física y estado del jugador en coordenadas de pista. */
export class Player {
  constructor(scene, path, events) {
    this.path = path; this.on = events;
    this.rider = new Rider({ ride: 'inline', palette: PLAYER_PALETTE, tint: 0xff6a1a, hi: true });
    scene.add(this.rider.root); this.rider.setLayer(LAYER_PLAYER);
    this.pos = new THREE.Vector3(); this.tricks = new Tricks(events);
    this.reset();
    // Reemplazo opcional por modelo propio (ASSETS.skater en assets/AssetLoader.js).
    if (ASSETS.skater) loadModel('skater').then((g) => g && this.useModel(g));
  }

  /** Cambia el cuerpo procedural por un .glb; los clips se eligen por nombre según el estado. */
  useModel(gltf) {
    const m = SkeletonUtils.clone(gltf.scene); this.rider.model = m; this.rider.rig.root.visible = false; this.rider.inner.add(m); this.rider.setLayer(LAYER_PLAYER);
    this.mixer = new THREE.AnimationMixer(m); this.clips = Object.fromEntries(gltf.animations.map((a) => [a.name.toLowerCase(), this.mixer.clipAction(a)]));
    this.defaultClip = Object.values(this.clips)[0];
  }
  _model(dt) {
    if (!this.mixer) return;
    const a = this.clips[{ ride: 'skate', drift: 'skate', skitch: 'skitch', air: 'air', crash: 'crash' }[this.mode]] ?? this.defaultClip;
    if (a && a !== this.current) { a.reset().fadeIn(0.18).play(); this.current?.fadeOut(0.18); this.current = a; }
    this.mixer.update(dt);
  }

  setRide(k) { this.rider.setRide(k); }
  get ride() { return this.rider.spec; }

  reset() {
    Object.assign(this, {
      s: 0, lat: calzada.c.value.x ? 1.4 : Math.min(5.25, calzada.half(0) - 1.9), y: 0, v: 0, vl: 0, vy: 0, mode: 'ride', car: null, offset: 0, health: 100, stamina: 100,
      boost: 0, boostBank: 0, lean: 0, spin: 0, flip: 0, roll: 0, airT: 0, crashT: 0, safe: 0, fall: null, driftT: 0, driftDir: 1,
      steer: 0, water: 0, hitchT: 0, tension: 0, shake: 0, punch: 0, air: 'tuck', score: 0, combo: 1, comboT: 0,
      lastCar: null, relT: 0, deck: null, rail: null, flow: 0, fury: 0, jumps: 0, holdT: 0,
      multa: 0, onRamp: false, lastSlope: 0, lastY: 0, lastRamp: null, lastLaunchRamp: null, lastU: 0, rampCool: 0,
      railCool: 0, lastRail: null, passT: 0, calm: 0, yaw: 0, roofLat: undefined, big: false, low: false, landCool: 0,
    });
    this.tricks.reset();
    this.items = { bate: 0, cadena: 0, turbo: 1 }; this.weapon = null; this.rider.st.fiesta = 0;
  }

  addScore(n, label, flow = 1) { this.combo = this.comboT > 0 ? Math.min(this.combo + 0.5 * flow, 6) : 1; this.comboT = 4; this._flow((n / 1900) * flow); const p = Math.round(n * this.combo * (this.fury > 0 ? 2 : 1)); this.score += p; this.on.toast?.(label, p, this.combo); }

  /** Flujo: lo cargan los trucos, los enganches y las pasadas al ras. Da velocidad, y lleno desata la furia. */
  _flow(n) { if (this.fury > 0) return; this.flow = clamp(this.flow + n); if (this.flow >= 1) { this.fury = 7; this.boost = Math.max(this.boost, 1.5); this.on.fury?.(); } }

  update(dt, input, world) {
    const { traffic, roadside, settings } = world, R = this.ride;
    this.safe = Math.max(0, this.safe - dt); this.comboT -= dt; this.punch = Math.max(0, this.punch - dt * 2.6); this.relT -= dt; this.calm = (this.calm ?? 0) + dt;
    this.rampCool = Math.max(0, (this.rampCool ?? 0) - dt); if (this.rampCool <= 0) this.lastLaunchRamp = null;
    this.railCool = Math.max(0, (this.railCool ?? 0) - dt); if (this.railCool <= 0) this.lastRail = null;
    this.landCool = Math.max(0, (this.landCool ?? 0) - dt);
    if (this.calm > 4 && this.mode !== 'crash') this.health = Math.min(100, this.health + dt * 2); // te repones si llevas un rato sin golpes
    this.shake = damp(this.shake, 0, 5, dt); this.holdT = input.hold('hitch') ? this.holdT + dt : 0;
    if (this.fury > 0) { this.fury -= dt; this.flow = this.fury > 0 ? this.fury / 7 : 0.2; } else this.flow = Math.max(0, this.flow - dt * (this.mode === 'skitch' ? -0.05 : 0.022));
    this.steer = damp(this.steer, this.mode === 'crash' ? 0 : input.steer, 9, dt);
    this.target = this.mode === 'ride' || this.mode === 'drift' || this.mode === 'air' ? traffic.hitchTarget(this) : null;
    if (this.target && this.relT > 0 && this.target === this.lastCar) this.target = null;

    if (input.pressed('turbo') && this.items.turbo > 0 && this.mode !== 'crash') { this.items.turbo--; this.boost = Math.max(this.boost, 2.6); this.on.boost?.(); }
    // En el aire hay que mantenerlo a propósito: un toque es un truco.
    if (this.target && input.hold('hitch') && this.y < 1.4 && (this.mode !== 'air' || (this.vy < 0 && this.holdT > 0.22 && !this.tricks.cur))) this._hitch(this.target);
    this[`_${this.mode}`](dt, input, world, R);

    if (this.mode !== 'crash') this._collide(dt, traffic);
    if (this.mode !== 'skitch') this.stamina = Math.min(100, this.stamina + dt * (this.mode === 'air' ? 4 : 9));
    const lim = Math.min(PLAYER_LIMIT, calzada.borde(this.s) - 0.5); this.lat = clamp(this.lat, -lim, lim);
    if (Math.abs(this.lat) === lim && this.mode !== 'skitch') { if (Math.abs(this.vl) > 3) { this.v *= 0.86; this.shake = Math.max(this.shake, 0.5); this.on.scrape?.(this); } this.vl *= -0.35; }
    this.water = this.y < 0.05 && Math.abs(this.lat) < calzada.half(this.s) ? waterAt(this.lat, this.s, settings.level('puddles'), calzada.half(this.s)) : 0;
    this._solid(dt, world);

    this._visual(dt, input);
  }

  /** Troncos y autos estacionados del cantero: te corren hacia el costado, sin tirarte. */
  _solid(dt, world) {
    if (this.y > 1.3 || this.mode === 'skitch' || this.mode === 'crash') return; const o = world.roadside.solidAt(this.s, this.lat); if (!o) return;
    const k = Math.sign(this.lat - o.lat) || -Math.sign(o.lat); if (this.vl * k < 3) { this.shake = Math.max(this.shake, 0.4); this.on.scrape?.(this); } this.vl = k * Math.max(6, Math.abs(this.vl)); this.v *= 1 - Math.min(0.5, 2.4 * dt);
  }

  _ground(world) { // altura del suelo + rampa
    const r = world.roadside.rampAt(this.s, this.lat), base = Math.abs(this.lat) > calzada.half(this.s) ? CURB_H : 0;
    return r ? { y: Math.max(base, r.y), slope: r.slope, ramp: true, u: r.u, r: r.r, base } : { y: base, slope: 0, ramp: false, u: 0, r: null, base };
  }

  _longitudinal(dt, input, R) {
    const off = Math.abs(this.lat) > WALK_END ? 0.72 : 1, boosting = this.boost > 0; this.boost = Math.max(0, this.boost - dt);
    const max = (R.max + this.flow * 1.8 + (this.fury > 0 ? 4 : 0) + (boosting ? 13 : 0)) * off;
    let a = 0;
    if (input.hold('push') || boosting) a = this.v < max ? (R.accel + this.flow * 1.5 + (boosting ? 15 : 0)) * (1 - Math.pow(this.v / max, 3)) : 0;
    // Por encima de la velocidad propia se decae despacio: la inercia ganada al soltarse vale oro.
    if (this.v > max) a -= 0.55 + (this.v - max) * 0.16; else if (!input.hold('push')) a -= 0.35 + this.v * 0.035;
    if (input.hold('brake')) a -= 9.5;
    if (this.multa > 0) { this.multa -= dt; a = this.v > 1.5 ? -15 : 0; } // te pararon los chanchos
    a -= this.water * this.v * 0.022;
    const hill = relieve.slope(this.s); if (hill && this.v > 1) a -= hill * (hill > 0 ? 16 : 26); // cuesta arriba cuesta un poco; cuesta abajo regala bastante
    this.v = Math.max(0, this.v + a * dt); this.acc = a;
  }

  _ride(dt, input, world, R) {
    this._longitudinal(dt, input, R);
    const k = this.path.curvature(this.s), grip = R.grip * (1 - this.water * 0.3);
    const want = this.steer * Math.min(1, this.v / 5) * (4.6 + this.v * 0.17);
    this.vl = damp(this.vl, want, 7.5 * grip, dt); this.lat += (this.vl - this.v * this.v * k * 0.16) * dt;
    this.s += this.v * dt;
    this.lean = damp(this.lean, clamp(this.vl * 0.052 + this.v * this.v * k * 0.03, -0.6, 0.6), 9, dt);
    let g = this._ground(world);
    if (g.ramp && g.r === this.lastLaunchRamp) g = { y: g.base, slope: 0, ramp: false, u: 0, r: null, base: g.base };
    if (g.ramp && !this.onRamp && g.y - this.y > 0.45 && g.u > 0.25) return this.crash(10, 'RAMPA'); // contra el lateral de una rampa
    if (this.onRamp && !g.ramp) {
      const exitedTop = this.lastU >= 0.55 || this.s >= (this.lastRamp?.s ?? 0) + (this.lastRamp?.L ?? 0) * 0.3;
      const rampRef = this.lastRamp, slope = this.lastSlope, topY = this.lastY;
      this.onRamp = false; this.lastRamp = null; this.lastU = 0;
      if (exitedTop && this.v > 3) {
        this.lastLaunchRamp = rampRef; this.rampCool = 0.35;
        this.y = Math.max(this.y, topY);
        this._jump(this._aim(world, Math.min(7.6, this.v * slope * 0.5 + 3.8)), true, false);
        return;
      }
      if (this.y > g.y + 0.28) { this._jump(0.4, false, true); return; }
    }
    this.y = g.ramp ? g.y : damp(this.y, g.y, 25, dt); this.onRamp = g.ramp; this.lastSlope = g.slope; this.lastY = g.y; this.lastRamp = g.r ?? null; this.lastU = g.u ?? 0;
    if (this.rider.kind !== 'moto') { // de frente a una baranda sube solo; de costado, no se la atraviesa
      const b = world.roadside.railAt(this.s + this.v * 0.17 + 0.3, this.lat, 0.6); if (b && (b !== this.lastRail || this.railCool <= 0) && this.v > 6 && this.s < b.s0) { this._jump(5.4, false, true); return; }
      const w = world.roadside.railAt(this.s, this.lat, 0.32); if (w) this.lat = w.lat + Math.sign(this.lat - w.lat || 1) * 0.33;
    }
    if (input.hold('drift') && Math.abs(this.steer) > 0.35 && this.v > 7 && !g.ramp) { this.mode = 'drift'; this.driftDir = Math.sign(this.steer); this.driftT = 0; this.on.drift?.(true); return; }
    if (input.pressed('jump') && !(this.target && input.hold('hitch'))) {
      if (this.onRamp) {
        this.lastLaunchRamp = this.lastRamp; this.rampCool = 0.35;
        const vy = this._aim(world, clamp(this.v * this.lastSlope * 0.65 + 4.8, 5.2, 8.2));
        this._jump(vy, true, false);
        return;
      }
      if (this.landCool > 0) return;
      const sling = this.relT > 0.35 && this.boostBank > 0.25; this._jump((sling ? 7.4 : 4.6) * (1 + (R.jump - 1) * 0.5), false, !sling); if (sling) { this.relT = 0; this.tricks.add('CATAPULTA', 260); }
    }
  }

  _drift(dt, input, world, R) {
    this.driftT += dt; this.v = Math.max(5, this.v - (1.3 + this.water) * dt); this.acc = -2;
    const k = this.path.curvature(this.s), want = (this.driftDir * 0.62 + this.steer * 0.62) * (6 + this.v * 0.24);
    this.vl = damp(this.vl, want, 3.6, dt); this.lat += (this.vl - this.v * this.v * k * 0.08) * dt; this.s += this.v * dt;
    const g = this._ground(world);
    if (g.ramp) { this.mode = 'ride'; this.on.drift?.(false); return; }
    this.lean = damp(this.lean, this.driftDir * 0.5, 8, dt); this.y = damp(this.y, g.y, 25, dt);
    if (!input.hold('drift') || this.v < 6) {
      this.mode = 'ride'; this.on.drift?.(false);
      if (this.driftT > 0.55) { this.boost = Math.max(this.boost, Math.min(1.7, this.driftT * 0.65) * (this.rider.kind === 'eskate' ? 1.35 : 1)); this.on.boost?.(); this.addScore(60 * this.driftT, 'DERRAPE'); }
    }
  }

  /**
   * low = salto común o desde una baranda: no pasa por encima de los autos ni alcanza sus techos, y no regala velocidad.
   * Sólo una rampa, la catapulta (al soltarse de un auto) o saltar desde un techo vuelan sobre el tráfico.
   */
  _jump(vy, ramp = false, low = false) {
    this.onRamp = false; this.lastRamp = null; this.lastU = 0;
    this.low = low; this.mode = 'air'; this.vy = vy; this.airT = 0; this.big = ramp; this.deck = null; this.rail = null; this.jumps++; this.tricks.jump(); this.on.jump?.(ramp, this.v);
  }

  /** Si la rampa apunta a una baranda, ajusta el impulso para caer sobre ella a cualquier velocidad. */
  _aim(world, vy) {
    const r = this.rider.kind !== 'moto' && this.v > 9 && world.roadside.rails.find((q) => q.s0 > this.s && q.s0 - this.s < 30 && Math.abs(q.lat - this.lat) < 1.1); if (!r) return vy;
    const need = (d) => { const t = d / this.v; return (r.y - this.y + (G * t * t) / 2) / t; };
    return clamp(clamp(vy, need(r.s0 + 1.5 - this.s), need(r.s1 - 7 - this.s)), 3.6, 8);
  }

  _air(dt, input, world) {
    this.airT += dt; const prevY = this.y, lift = input.hold('jump') && this.vy > 0 && this.airT < 0.14 ? 0.5 : 1; // mantener el salto = un poco más alto
    this.vy -= G * lift * dt; this.y += this.vy * dt; this.s += this.v * dt; this.v = Math.max(0, this.v - (this.low ? this.v * 0.045 : 0.4) * dt); this.acc = 0;
    this.vl = damp(this.vl, this.steer * 4.5, 2.2, dt); this.lat += this.vl * dt; this.lean = damp(this.lean, 0, 5, dt);
    let g = this._ground(world);
    if (g.ramp && g.r === this.lastLaunchRamp && this.airT < 0.25) g = { y: g.base, slope: 0, ramp: false, u: 0, r: null, base: g.base };
    if (g.ramp && this.vy > 0 && this.y < g.y) this.y = g.y;
    const h = Math.max(0, this.y - g.y), left = (this.vy + Math.sqrt(Math.max(0, this.vy * this.vy + 2 * G * h))) / G, T = this.tricks;
    T.update(dt, input, this.rider.kind, left); this.flip = T.flip; this.spin = T.spin; this.roll = T.roll; this.air = T.pose;

    const deck = world.traffic.deckAt(this.s, this.lat);
    if (deck && !this.low && this.vy <= 0 && prevY >= deck.y - 0.28 && this.y <= deck.y + 0.10) {
      this.y = deck.y;
      if (deck.car.dir < 0) { // auto en contra: rebote limpio hacia adelante sin arrastrar velocidad negativa
        this.v = Math.max(this.v, 10);
        this.tricks.add('REBOTE FRONTAL', 340);
        this._jump(5.8, false, false);
        this.on.land?.(-this.vy, 0);
        return;
      }
      return this._land(deck.car);
    }
    if (this.vy <= 0 && this.rider.kind !== 'moto') { // imán suave hacia la baranda con chequeo barrido antitúnel
      const r = world.roadside.railAt(this.s + 2, this.lat, 1) ?? world.roadside.railAt(this.s, this.lat, 1);
      if (r) { this.lat = damp(this.lat, r.lat, 9, dt); if (this.s > r.s0 && this.s < r.s1 && prevY >= r.y - 0.25 && this.y <= r.y + 0.14 && Math.abs(this.lat - r.lat) < 0.6) return this._grindOn(r); }
    }
    if (this.y <= g.y && this.vy <= 0) { this.y = g.y; this._land(null); }
  }

  /** Juzga la pose de llegada. Devuelve null si terminó en el piso. */
  _touch() {
    const q = this.tricks.land(); this.flip = this.spin = this.roll = 0;
    if (q === 'mal') { this.tricks.bank(); this.safe = 0; this.crash(12, 'MAL ATERRIZAJE'); return null; }
    this.shake = Math.max(this.shake, Math.min(0.9, -this.vy * 0.07)); this.on.land?.(-this.vy, this.water); return q;
  }
  _cash(q) {
    const T = this.tricks; if (!T.chain.length) { if (this.airT > 1.15) this.addScore(90 * this.airT, 'VUELO'); return; }
    const r = T.bank(q === 'perfecto' ? 1.5 : q === 'justo' ? 0.5 : 1); const flat = this.low && r.n < 2; this.addScore(r.pts * (flat ? clamp(this.v / 13, 0.1) : 1), r.text, flat ? 0.3 : 1);
    if (q === 'justo') { this.v *= 0.86; this.shake = 0.9; this.on.toast?.('JUSTO…', 0, 1); return; }
    if (flat) { if (q === 'perfecto') this.on.perfect?.(); return; } // un truco suelto en el piso da puntos, no turbo
    this.boost = Math.max(this.boost, Math.min(1.9, 0.35 + r.pts / 1500 + (q === 'perfecto' ? 0.4 : 0))); this.on.boost?.();
    if (q === 'perfecto') this.on.perfect?.();
  }
  _land(car) {
    this.onRamp = false; this.lastRamp = null; this.lastU = 0;
    const q = this._touch(); if (!q) return; this.vy = 0;
    if (car) { this.mode = 'roof'; this.deck = car; this.roofT = 0; this.tricks.add('TECHO', 250); return; } // la cadena sigue
    this.landCool = 0.09;
    this.mode = 'ride'; this._cash(q);
  }

  // ------------------------------------------------------------------ barandas
  _grindOn(r) {
    this.onRamp = false; this.lastRamp = null; this.lastU = 0;
    if (!this._touch()) return; this.mode = 'grind'; this.rail = r; this.grindT = 0; this.vy = 0; this.v = Math.max(this.v, 12); this.grindDir = Math.random() < 0.5 ? -1 : 1; this.tricks.add(['SOUL GRIND', 'ROYALE', 'BACKSLIDE'][this.jumps % 3], 220); this.on.grind?.(true);
  }
  _grind(dt, input, world, R) {
    const r = this.rail; this.grindT += dt; this.v = Math.max(9, this.v - 0.5 * dt); this.acc = 0; this.s += this.v * dt; this.lat = damp(this.lat, r.lat, 22, dt); this.y = r.y; this.vl = 0;
    this.lean = Math.sin(this.grindT * 5) * 0.07 + this.steer * 0.12; this.shake = Math.max(this.shake, 0.14); this.tricks.pts += 520 * dt; this._flow(dt * 0.06);
    const jump = input.pressed('jump') || input.pressed('star');
    if (jump || this.s > r.s1) { this.lastRail = r; this.railCool = 0.3; this.on.grind?.(false); this.vl = this.steer * 5; this._jump(jump ? 5.6 : 4.2, false, true); }
  }

  _roof(dt, input, world, R) { // surf sobre el techo de un vehículo
    const c = this.deck; this.roofT += dt;
    if (!c || c.dir < 0) { this.roofLat = undefined; this.v = Math.max(this.v, 10); this.tricks.add('REBOTE FRONTAL', 340); this._jump(5.8, false, false); return; }
    this.v = damp(this.v, c.v * c.dir, 9, dt); this.lat += (c.lat - (this.roofLat ?? c.lat)) + this.steer * 2.2 * dt; this.roofLat = c.lat; this.s += this.v * dt;
    if (input.hold('push')) this.s += 2 * dt; if (input.hold('brake')) this.s -= 2 * dt;
    this.lean = damp(this.lean, this.steer * 0.16, 6, dt); const d = world.traffic.deckAt(this.s, this.lat); this.acc = 0;
    this.tricks.pts += 110 * dt;
    const hop = input.pressed('jump') || input.pressed('star'); if (hop || !d || d.car !== c) { this.roofLat = undefined; this.v = Math.max(this.v, 0) + 1; this._jump(hop ? 5.2 : 2.2); return; }
    this.y = damp(this.y, d.y, 20, dt);
  }

  // ------------------------------------------------------------------ SKITCHING
  _hitch(car) {
    this.onRamp = false; this.lastRamp = null; this.lastU = 0;
    this.peak = car.v;
    if (this.mode === 'air' && this.airT > 0.3) { this.tricks.land(); this.tricks.add('ENGANCHE AÉREO', 300); this._cash('bien'); } this.roll = 0;
    this.mode = 'skitch'; this.car = car; car.hitched = true; this.hitchT = 0; this.offset = clamp(this.lat - car.lat, -car.W / 2 + 0.42, car.W / 2 - 0.42); this.vy = 0; this.spin = this.flip = 0;
    this.gap0 = car.s - car.L / 2 - this.s; this.lat0 = this.lat - car.lat - this.offset; this.y0 = this.y; this.shake = 0.8; if (car.esp?.ley) this.addScore(500, `COLGADO DE ${car.esp.tipo === 'caminera' ? 'LA CAMINERA' : 'LOS CHANCHOS'}`); this.on.hitch?.(car); this.on.drift?.(false);
  }
  _skitch(dt, input, world, R) {
    const c = this.car; this.hitchT += dt;
    const reach = this.rider.kind === 'inline' || this.rider.kind === 'eskate' ? 0.46 : 0.92, t = Math.min(1, this.hitchT / 0.22), e = t * t * (3 - 2 * t);
    this.offset = clamp(this.offset + this.steer * 1.7 * dt, -c.W / 2 + 0.34, c.W / 2 - 0.34);
    for (const o of world.rivals?.enAuto(c) ?? []) { const m = c.W / 2 - 0.3 - HOMBRO, k = o.side > 0 ? Math.min(this.offset, m) : Math.max(this.offset, -m); this.offset = damp(this.offset, k, 9, dt); } // el paragolpes se comparte
    this.s = c.s - c.L / 2 - lerp(this.gap0, reach, e); this.lat = c.lat + this.offset + this.lat0 * (1 - e); this.y = lerp(this.y0, 0, e);
    this.v = c.v; this.acc = c.acc; this.vl = 0;
    this.tension = damp(this.tension, 0.35 + clamp((c.v - 14) / 18) * 0.65, 3, dt); this.shake = Math.max(this.shake, 0.16 + this.tension * 0.22);
    this.lean = damp(this.lean, this.steer * 0.14 + (c.tLat - c.lat) * 0.06, 7, dt);
    const chico = !!c.veh.chico; if (chico) { this.offset = damp(this.offset, Math.sin(this.hitchT * 3.1) * 0.16, 6, dt); this.lean += Math.sin(this.hitchT * 6.3) * 0.9 * dt; this.shake = Math.max(this.shake, 0.4); } // de una motito: más rápido, pero va a los tumbos
    this.stamina -= dt * (5.2 + this.tension * 4 + this.water * 5) * (chico ? 1.45 : 1) / R.hitch; this.boostBank = Math.min(1, this.hitchT / 3.5);
    if (Math.floor(this.hitchT * 2) > Math.floor((this.hitchT - dt) * 2)) this.score += 10;
    this.peak = Math.max(this.peak, c.v); const out = !input.hold('hitch') && this.hitchT > 0.25;
    if (this.stamina <= 0) { this._release(false); this.on.toast?.('SIN AGARRE', 0, 1); } else if (out) this._release(true, input, world);
    else if (c.stopping && this.hitchT > 0.5 && c.v < this.peak * 0.74) this._release('pasa', input, world); // el auto frena, tú sigues con la inercia
    else if (c.v < 3) this._release(false);
  }
  _release(sling, input, world) {
    this.onRamp = false; this.lastRamp = null; this.lastU = 0;
    const c = this.car; if (!c) return; c.hitched = false; this.car = null; this.lastCar = c; this.relT = 1.1; this.mode = 'ride'; this.tension = 0;
    if (sling) { // honda: cuanto más aguantaste, mayor el impulso; la dirección elige por qué lado pasar
      const b = this.boostBank ?? 0, side = Math.abs(input.steer) > 0.2 ? Math.sign(input.steer) : this._freeSide(c, world), v = c.stopping ? Math.max(c.v, this.peak * 0.88) : c.v;
      if (sling === 'pasa') { this.v = Math.max(this.peak * 0.9, c.v + 3); this.passT = 0.6; this.passSide = side; this.vl = side * 9.5; this.safe = Math.max(this.safe, 0.6); this.addScore(80 + this.hitchT * 45, 'DE LARGO'); this.on.release?.(true); return; }
      this.v = v + 3 + b * 9; if (c.stopping) { this.passT = 0.6; this.passSide = side; } this.boost = Math.max(this.boost, 0.35 + b * 1.1); this.vl = side * 9.5; this.safe = Math.max(this.safe, 0.45); if (this.hitchT > 1) this.addScore(80 + this.hitchT * 45, 'SKITCH'); this.on.boost?.();
    }
    this.on.release?.(sling);
  }

  /** Lado con más lugar para pasar al auto que se deja atrás. */
  _freeSide(c, world) {
    const room = (k) => { const lat = c.lat + k * 1.75; if (Math.abs(lat) > calzada.half(this.s) - 0.5) return -5; let g = 60; for (const o of world?.traffic.cars ?? []) { if (o === c) continue; const d = o.s - this.s; if (d > -4 && Math.abs(o.lat - lat) < o.W / 2 + 0.4) g = Math.min(g, d); } return g - (lat < calzada.centro(this.s) ? 25 : 0); };
    const l = room(-1), r = room(1); return Math.abs(l - r) < 6 ? Math.sign(this.offset || 1) : l > r ? -1 : 1;
  }

  // ------------------------------------------------------------------ colisiones
  _collide(dt, traffic) {
    this.passT = Math.max(0, (this.passT ?? 0) - dt);
    for (const c of traffic.cars) {
      if (c === this.car || this.mode === 'grind' || (this.mode === 'roof' && c === this.deck)) continue;
      const dl = this.lat - c.lat, ds = this.s - c.s, ox = c.W / 2 + 0.28 - Math.abs(dl), os = c.L / 2 + 0.32 - Math.abs(ds);
      if (ox > -0.75 && ox < 0 && os > 0 && !c.passed && this.y < 1 && Math.abs(this.v - c.v * c.dir) > 9 && this.mode !== 'skitch') { c.passed = true; this.addScore(70, 'POR UN PELO'); this._flow(0.07); }
      if (ox <= 0 || os <= -0.6) continue;
      if (c === this.lastCar && this.passT > 0) { this.lat += this.passSide * Math.min(ox + 0.05, 12 * dt); continue; } // se abre por el costado del auto que frena, sin perder velocidad
      if (os <= 0) continue;
      if (this.mode === 'air' && this.y > c.veh.height + 0.15) continue;
      const d = (this.s - c.s) * c.dir; if (this.y > c.veh.deck(clamp(c.L / 2 - d, 0, c.L)) - 0.5 && !(this.low && this.mode === 'air')) continue;
      if (this.mode === 'skitch') { this._release(false); this.crash(22, 'CHOQUE'); return; }
      const rel = this.v - c.v * c.dir;
      if (this.safe > 0) { if (ox < os) this.lat += Math.sign(dl) * ox; else if (ds < 0) { this.s -= os; this.v = Math.min(this.v, Math.max(0, c.v * c.dir)); } continue; }
      if (ox < os * 0.7 && Math.abs(rel) < 20) { this.lat += Math.sign(dl || 1) * ox; this.vl = Math.sign(dl || 1) * 4.5; this.v *= 0.95; this._damage(4); this.shake = 0.7; this.safe = 0.35; this.on.scrape?.(this); }
      else if (Math.abs(rel) < 5.5) { if (ds < 0) { this.s -= os; this.v = Math.max(0, c.v * c.dir - 0.5); } else this.v = Math.max(this.v, c.v + 1); this.shake = 0.5; }
      else { this.crash(clamp(Math.abs(rel) * 1.5, 14, 48), c.dir < 0 ? 'DE FRENTE' : 'CHOQUE'); this.v = clamp(this.v - rel * 0.75, 0, 14); this.lat += Math.sign(dl || 1) * Math.min(ox, 0.7); return; }
    }
  }
  _damage(n) { this.calm = 0; this.health = Math.max(0, this.health - n); this.on.damage?.(n); }
  crash(dmg, why) {
    if (this.safe > 0.5 || this.mode === 'crash') return;
    if (this.car) { this.car.hitched = false; this.car = null; }
    this.onRamp = false; this.lastRamp = null; this.lastU = 0;
    this.mode = 'crash'; tirar(this, this.vl || this.steer || 1); this.crashT = 0; this.shake = 1.6; this.combo = 1; this.comboT = 0; this.boost = 0; this.tricks.reset(); this.roll = 0; this.fury = 0; this.flow *= 0.35; this.rail = null; this.on.grind?.(false); this.vy = Math.max(2.8, this.vy); this.y = Math.max(this.y, 0.05); this._damage(dmg); this.on.crash?.(why); this.on.drift?.(false);
  }
  _crash(dt, input, world) {
    const { traffic, roadside } = world; this.crashT += dt; this.vy -= G * dt; this.y += this.vy * dt; const g = this._ground(world).y; if (this.y < g) { this.y = g; this.vy *= -0.3; }
    const dePie = rodar(this, dt, this.y <= g + 0.05, this.health > 0); this.s += this.v * dt; this.lat += this.vl * dt * 0.6; this.lean = damp(this.lean, 0, 4, dt); this.acc = 0;
    empujar(this, traffic.cars, dt); const o = roadside.solidAt(this.s, this.lat); if (o) { this.v *= 1 - Math.min(0.9, 9 * dt); this.vl = (Math.sign(this.lat - o.lat) || 1) * 3; }
    if (dePie) { this.mode = 'ride'; this.onRamp = false; this.lastRamp = null; this.lastU = 0; this.vy = 0; this.flip = this.spin = 0; this.safe = 1; this.v = this.vl = 0; } // de pie y parado: hay que volver a tomar impulso
  }

  _visual(dt, input) {
    const r = this.rider, s = r.st;
    this.path.toWorld(this.s, this.lat, this.y, this.pos); r.root.position.copy(this.pos);
    const yaw = Math.atan2(this.vl, Math.max(this.v, 6)) * (this.mode === 'air' ? 0.3 : 0.85) * (this.mode === 'grind' ? 0 : 1) + (this.mode === 'drift' ? this.driftDir * 0.42 : 0);
    this.yaw = damp(this.yaw ?? 0, this.mode === 'skitch' ? 0 : yaw, 10, dt); r.root.rotation.y = -this.path.heading(this.s) - this.yaw; r.root.rotation.x = damp(r.root.rotation.x, this.onRamp && this.mode === 'ride' ? Math.atan(this.lastSlope) : 0, 14, dt); r.root.rotation.order = 'YXZ';
    s.v = this.v; s.steer = this.steer; s.lean = this.lean; s.mode = this.mode === 'roof' ? 'ride' : this.mode; s.push = input.hold('push') && this.mode === 'ride' && this.v < this.ride.max + 3; s.brake = input.hold('brake') && this.mode === 'ride';
    s.spin = this.spin; s.flip = this.flip; s.roll = this.roll; s.whip = this.tricks.whip; s.board = this.tricks.board; s.air = this.air; s.grindDir = this.grindDir; s.driftDir = this.driftDir; s.shake = this.tension; s.hit = Math.max(s.hit, this.punch); s.weapon = this.weapon; if (this.car) s.handY = this.car.veh.spec.H ? 0.68 : this.car.veh.spec.yb + 0.36;
    s.fall = this.mode === 'crash' ? this.fall : null;
    r.update(dt); this._model(dt);
    r.root.visible = true;
  }
}
