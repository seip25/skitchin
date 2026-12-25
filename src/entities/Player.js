import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CURB_H, LAYER_PLAYER, PLAYER_LIMIT, ROAD_HALF, WALK_END } from '../config.js';
import { clamp, damp, lerp, waterAt } from '../utils/math.js';
import { ASSETS, loadModel } from '../assets/AssetLoader.js';
import { Rider } from './Rider.js';

const G = 15.5, TAU = Math.PI * 2;
export const PLAYER_PALETTE = { jacket: 0x43206b, pants: 0x272c35, helmet: 0x14161a, accent: 0xff6a1a, boot: 0x1b1d21, pack: 0x1d2025, skin: 0x9c6848, light: 0xff2412 };

/** Física y estado del jugador en coordenadas de pista. */
export class Player {
  constructor(scene, path, events) {
    this.path = path; this.on = events;
    this.rider = new Rider({ ride: 'inline', palette: PLAYER_PALETTE, tint: 0xff6a1a, hi: true });
    scene.add(this.rider.root); this.rider.setLayer(LAYER_PLAYER);
    this.pos = new THREE.Vector3();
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
    Object.assign(this, { s: 0, lat: 5.25, y: 0, v: 0, vl: 0, vy: 0, mode: 'ride', car: null, offset: 0, health: 100, stamina: 100, boost: 0, lean: 0, spin: 0, flip: 0, spinV: 0, flipV: 0, airT: 0, crashT: 0, safe: 0, driftT: 0, driftDir: 1, steer: 0, water: 0, hitchT: 0, tension: 0, shake: 0, punch: 0, air: 'tuck', score: 0, combo: 1, comboT: 0, lastCar: null, relT: 0, deck: null, trickSpin: 0, trickFlip: 0, trickStyle: 0 });
    this.items = { bate: 0, cadena: 0, turbo: 1 }; this.weapon = null;
  }

  addScore(n, label) { this.combo = this.comboT > 0 ? Math.min(this.combo + 0.5, 5) : 1; this.comboT = 3.2; const p = Math.round(n * this.combo); this.score += p; this.on.toast?.(label, p, this.combo); }

  update(dt, input, world) {
    const { traffic, roadside, settings } = world, R = this.ride;
    this.safe = Math.max(0, this.safe - dt); this.comboT -= dt; this.punch = Math.max(0, this.punch - dt * 2.6); this.relT -= dt; this.calm = (this.calm ?? 0) + dt;
    if (this.calm > 4 && this.mode !== 'crash') this.health = Math.min(100, this.health + dt * 2); // te repones si llevas un rato sin golpes
    this.shake = damp(this.shake, 0, 5, dt);
    this.steer = damp(this.steer, this.mode === 'crash' ? 0 : input.steer, 9, dt);
    this.target = this.mode === 'ride' || this.mode === 'drift' || this.mode === 'air' ? traffic.hitchTarget(this) : null;
    if (this.target && this.relT > 0 && this.target === this.lastCar) this.target = null;

    if (input.pressed('turbo') && this.items.turbo > 0 && this.mode !== 'crash') { this.items.turbo--; this.boost = Math.max(this.boost, 2.6); this.on.boost?.(); }
    if (this.target && input.hold('hitch') && this.y < 1.4) this._hitch(this.target);
    this[`_${this.mode}`](dt, input, world, R);

    if (this.mode !== 'crash') this._collide(dt, traffic);
    if (this.mode !== 'skitch') this.stamina = Math.min(100, this.stamina + dt * (this.mode === 'air' ? 4 : 9));
    this.lat = clamp(this.lat, -PLAYER_LIMIT, PLAYER_LIMIT);
    if (Math.abs(this.lat) === PLAYER_LIMIT && this.mode !== 'skitch') { if (Math.abs(this.vl) > 3) { this.v *= 0.86; this.shake = Math.max(this.shake, 0.5); this.on.scrape?.(this); } this.vl *= -0.35; }
    this.water = this.y < 0.05 && Math.abs(this.lat) < ROAD_HALF ? waterAt(this.lat, this.s, settings.level('puddles')) : 0;

    this._visual(dt, input);
  }

  _ground(world) { // altura del suelo + rampa
    const r = world.roadside.rampAt(this.s, this.lat), base = Math.abs(this.lat) > ROAD_HALF ? CURB_H : 0;
    return r ? { y: Math.max(base, r.y), slope: r.slope, ramp: true } : { y: base, slope: 0, ramp: false };
  }

  _longitudinal(dt, input, R) {
    const off = Math.abs(this.lat) > WALK_END ? 0.72 : 1, boosting = this.boost > 0; this.boost = Math.max(0, this.boost - dt);
    const max = (R.max + (boosting ? 13 : 0)) * off;
    let a = 0;
    if (input.hold('push') || boosting) a = this.v < max ? (R.accel + (boosting ? 15 : 0)) * (1 - Math.pow(this.v / max, 3)) : 0;
    // Por encima de la velocidad propia se decae despacio: la inercia ganada al soltarse vale oro.
    if (this.v > max) a -= 0.55 + (this.v - max) * 0.16; else if (!input.hold('push')) a -= 0.35 + this.v * 0.035;
    if (input.hold('brake')) a -= 9.5;
    a -= this.water * this.v * 0.022;
    this.v = Math.max(0, this.v + a * dt); this.acc = a;
  }

  _ride(dt, input, world, R) {
    this._longitudinal(dt, input, R);
    const k = this.path.curvature(this.s), grip = R.grip * (1 - this.water * 0.3);
    const want = this.steer * Math.min(1, this.v / 5) * (4.6 + this.v * 0.17);
    this.vl = damp(this.vl, want, 7.5 * grip, dt); this.lat += (this.vl - this.v * this.v * k * 0.16) * dt;
    this.s += this.v * dt;
    this.lean = damp(this.lean, clamp(this.vl * 0.052 + this.v * this.v * k * 0.03, -0.6, 0.6), 9, dt);
    const g = this._ground(world);
    if (g.y - this.y > 0.45) return this.crash(10, 'RAMPA'); // contra el lateral de una rampa
    if (this.onRamp && !g.ramp) { this.y = this.lastY; this._jump(this.v * this.lastSlope * 0.82 + 1.6, true); this.onRamp = false; return; }
    this.y = g.ramp ? g.y : damp(this.y, g.y, 25, dt); this.onRamp = g.ramp; this.lastSlope = g.slope; this.lastY = g.y;
    if (input.hold('drift') && Math.abs(this.steer) > 0.35 && this.v > 7 && !g.ramp) { this.mode = 'drift'; this.driftDir = Math.sign(this.steer); this.driftT = 0; this.on.drift?.(true); return; }
    if (input.pressed('jump') && !(this.target && input.hold('hitch'))) this._jump((5.6 + this.v * 0.03) * R.jump);
  }

  _drift(dt, input, world, R) {
    this.driftT += dt; this.v = Math.max(5, this.v - (1.3 + this.water) * dt); this.acc = -2;
    const k = this.path.curvature(this.s), want = (this.driftDir * 0.62 + this.steer * 0.62) * (6 + this.v * 0.24);
    this.vl = damp(this.vl, want, 3.6, dt); this.lat += (this.vl - this.v * this.v * k * 0.08) * dt; this.s += this.v * dt;
    this.lean = damp(this.lean, this.driftDir * 0.5, 8, dt); this.y = damp(this.y, this._ground(world).y, 25, dt);
    if (!input.hold('drift') || this.v < 6) {
      this.mode = 'ride'; this.on.drift?.(false);
      if (this.driftT > 0.55) { this.boost = Math.max(this.boost, Math.min(1.7, this.driftT * 0.65) * (this.rider.kind === 'eskate' ? 1.35 : 1)); this.on.boost?.(); this.addScore(60 * this.driftT, 'DERRAPE'); }
    }
  }

  _jump(vy, ramp = false) {
    this.mode = 'air'; this.vy = vy; this.airT = 0; this.trickSpin = this.trickFlip = this.trickStyle = 0; this.spin = this.flip = this.spinV = this.flipV = 0; this.deck = null; this.flipArm = false; this.air = 'tuck'; this.on.jump?.(ramp);
  }

  _air(dt, input, world) {
    this.airT += dt; this.vy -= G * dt; this.y += this.vy * dt; this.s += this.v * dt; this.v = Math.max(0, this.v - 0.4 * dt); this.acc = 0;
    this.vl = damp(this.vl, this.steer * 4.5, 2.2, dt); this.lat += this.vl * dt; this.lean = damp(this.lean, 0, 5, dt);
    // Trucos: dirección = giro, arriba/abajo = mortal, F = agarre, E = estrella
    const free = this.airT > 0.12 && this.y > 0.35;
    if (input.pressed('push')) this.flipArm = true; // el mortal exige volver a pulsar: venir empujando no cuenta
    this.spinV = damp(this.spinV, free ? -input.steer * 8.2 : 0, 7, dt); this.flipV = damp(this.flipV, free ? (this.flipArm && input.hold('push') ? 6.6 : 0) - (input.hold('brake') ? 6.6 : 0) : 0, 7, dt);
    this.spin += this.spinV * dt; this.flip += this.flipV * dt; this.trickSpin += Math.abs(this.spinV) * dt; this.trickFlip += Math.abs(this.flipV) * dt;
    this.air = free && input.hold('punch') ? 'grab' : free && input.hold('star') ? 'star' : 'tuck'; if (this.air !== 'tuck') this.trickStyle += dt;
    // Autocorrección suave hacia la vuelta completa más cercana al bajar.
    if (this.vy < 0) { if (!input.steer) this.spin = damp(this.spin, Math.round(this.spin / TAU) * TAU, 6, dt); if (!(this.flipArm && input.hold('push')) && !input.hold('brake')) this.flip = damp(this.flip, Math.round(this.flip / TAU) * TAU, 7, dt); }
    const g = this._ground(world), deck = world.traffic.deckAt(this.s, this.lat);
    if (deck && this.vy <= 0 && this.y <= deck.y && this.y > deck.y - 0.55) { this.y = deck.y; return this._land(deck.car); }
    if (this.y <= g.y && this.vy <= 0) { this.y = g.y; this._land(null); }
  }

  _land(car) {
    const off = (a) => Math.abs(a - Math.round(a / TAU) * TAU);
    if (off(this.spin) > 1.25 || off(this.flip) > 0.95) return this.crash(16, 'MAL ATERRIZAJE');
    const turns = Math.round(this.trickSpin / Math.PI) * 180, flips = Math.round(this.trickFlip / TAU), parts = [];
    let pts = 0;
    if (flips > 0 && off(this.flip) < 0.95 && Math.abs(this.flip) > 4) { parts.push(flips > 1 ? `MORTAL x${flips}` : 'MORTAL'); pts += 400 * flips; }
    if (turns >= 180) { parts.push(String(turns)); pts += turns * 0.9; }
    if (this.trickStyle > 0.25) { parts.push('ESTILO'); pts += 160 * this.trickStyle; }
    if (!parts.length && this.airT > 1.1) { parts.push('VUELO'); pts += 90 * this.airT; }
    if (parts.length) { this.addScore(pts, parts.join(' + ')); this.boost = Math.max(this.boost, 0.5 + pts / 900); }
    this.spin = this.flip = 0; this.shake = Math.max(this.shake, Math.min(0.9, -this.vy * 0.07)); this.on.land?.(-this.vy, this.water); this.vy = 0;
    if (car) { this.mode = 'roof'; this.deck = car; this.roofT = 0; this.addScore(250, '¡SOBRE EL TECHO!'); } else this.mode = 'ride';
  }

  _roof(dt, input, world, R) { // surf sobre el techo de un vehículo
    const c = this.deck; this.roofT += dt; this.v = damp(this.v, c.v * c.dir, 9, dt); this.lat += (c.lat - (this.roofLat ?? c.lat)) + this.steer * 2.2 * dt; this.roofLat = c.lat; this.s += this.v * dt;
    if (input.hold('push')) this.s += 2 * dt; if (input.hold('brake')) this.s -= 2 * dt;
    this.lean = damp(this.lean, this.steer * 0.16, 6, dt); const d = world.traffic.deckAt(this.s, this.lat); this.acc = 0;
    if (Math.floor(this.roofT) > Math.floor(this.roofT - dt)) this.score += 50;
    if (input.pressed('jump') || !d || d.car !== c) { this.roofLat = undefined; this.v = Math.max(this.v, 0) + 2; this._jump(input.pressed('jump') ? 5.2 * R.jump : 0.5); return; }
    this.y = damp(this.y, d.y, 20, dt);
  }

  // ------------------------------------------------------------------ SKITCHING
  _hitch(car) {
    this.mode = 'skitch'; this.car = car; car.hitched = true; this.hitchT = 0; this.offset = clamp(this.lat - car.lat, -car.W / 2 + 0.42, car.W / 2 - 0.42); this.vy = 0; this.spin = this.flip = 0;
    this.gap0 = car.s - car.L / 2 - this.s; this.lat0 = this.lat - car.lat - this.offset; this.y0 = this.y; this.shake = 0.8; this.on.hitch?.(car); this.on.drift?.(false);
  }
  _skitch(dt, input, world, R) {
    const c = this.car; this.hitchT += dt;
    const reach = this.rider.kind === 'inline' || this.rider.kind === 'eskate' ? 0.46 : 0.92, t = Math.min(1, this.hitchT / 0.22), e = t * t * (3 - 2 * t);
    this.offset = clamp(this.offset + this.steer * 1.7 * dt, -c.W / 2 + 0.34, c.W / 2 - 0.34);
    this.s = c.s - c.L / 2 - lerp(this.gap0, reach, e); this.lat = c.lat + this.offset + this.lat0 * (1 - e); this.y = lerp(this.y0, 0, e);
    this.v = c.v; this.acc = c.acc; this.vl = 0;
    this.tension = damp(this.tension, 0.35 + clamp((c.v - 14) / 18) * 0.65, 3, dt); this.shake = Math.max(this.shake, 0.16 + this.tension * 0.22);
    this.lean = damp(this.lean, this.steer * 0.14 + (c.tLat - c.lat) * 0.06, 7, dt);
    this.stamina -= dt * (5.2 + this.tension * 4 + this.water * 5) / R.hitch; this.boostBank = Math.min(1, this.hitchT / 3.5);
    if (Math.floor(this.hitchT * 2) > Math.floor((this.hitchT - dt) * 2)) this.score += 10;
    const out = !input.hold('hitch') && this.hitchT > 0.25;
    if (this.stamina <= 0) { this._release(false); this.on.toast?.('SIN AGARRE', 0, 1); } else if (out) this._release(true, input);
    else if (c.v < 3) this._release(false);
  }
  _release(sling, input) {
    const c = this.car; if (!c) return; c.hitched = false; this.car = null; this.lastCar = c; this.relT = 1.1; this.mode = 'ride'; this.tension = 0;
    if (sling) { // honda: cuanto más aguantaste, mayor el impulso; la dirección elige por qué lado pasar
      const b = this.boostBank ?? 0, side = Math.abs(input.steer) > 0.2 ? Math.sign(input.steer) : Math.sign(this.offset || 1);
      this.v = c.v + 3 + b * 9; this.boost = Math.max(this.boost, 0.35 + b * 1.1); this.vl = side * 9.5; this.safe = Math.max(this.safe, 0.45); if (this.hitchT > 1) this.addScore(80 + this.hitchT * 45, 'SKITCH'); this.on.boost?.();
    }
    this.on.release?.(sling);
  }

  // ------------------------------------------------------------------ colisiones
  _collide(dt, traffic) {
    for (const c of traffic.cars) {
      if (c === this.car || (this.mode === 'roof' && c === this.deck)) continue;
      const dl = this.lat - c.lat, ds = this.s - c.s, ox = c.W / 2 + 0.28 - Math.abs(dl), os = c.L / 2 + 0.32 - Math.abs(ds);
      if (ox > -0.75 && ox < 0 && os > 0 && !c.passed && this.y < 1 && Math.abs(this.v - c.v * c.dir) > 9 && this.mode !== 'skitch') { c.passed = true; this.addScore(70, 'POR UN PELO'); }
      if (ox <= 0 || os <= 0) continue;
      const d = (this.s - c.s) * c.dir; if (this.y > c.veh.deck(clamp(c.L / 2 - d, 0, c.L)) - 0.5) continue;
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
    this.mode = 'crash'; this.crashT = 0; this.shake = 1.6; this.combo = 1; this.comboT = 0; this.boost = 0; this.vy = Math.max(2.8, this.vy); this.y = Math.max(this.y, 0.05); this._damage(dmg); this.on.crash?.(why); this.on.drift?.(false);
  }
  _crash(dt, input, world) {
    this.crashT += dt; this.vy -= G * dt; this.y += this.vy * dt; const g = this._ground(world).y; if (this.y < g) { this.y = g; this.vy *= -0.3; }
    this.v = Math.max(0, this.v - (this.y <= g + 0.05 ? 9 : 2) * dt); this.s += this.v * dt; this.lat += this.vl * dt * 0.4; this.lean = damp(this.lean, 0, 4, dt); this.flip += (Math.min(this.v, 12) * 0.9 + 1) * dt * (this.crashT < 1.1 ? 1 : 0); this.acc = 0;
    if (this.crashT > 1.1) this.flip = damp(this.flip, Math.round(this.flip / TAU) * TAU, 9, dt);
    if (this.crashT > 1.75 && this.health > 0) { this.mode = 'ride'; this.flip = this.spin = 0; this.safe = 2.4; this.v = Math.max(this.v, 5); this.vl = 0; }
  }

  _visual(dt, input) {
    const r = this.rider, s = r.st;
    this.path.toWorld(this.s, this.lat, this.y, this.pos); r.root.position.copy(this.pos);
    const yaw = Math.atan2(this.vl, Math.max(this.v, 6)) * (this.mode === 'air' ? 0.3 : 0.85) + (this.mode === 'drift' ? this.driftDir * 0.42 : 0);
    this.yaw = damp(this.yaw ?? 0, this.mode === 'skitch' ? 0 : yaw, 10, dt); r.root.rotation.y = -this.path.heading(this.s) - this.yaw; r.root.rotation.x = damp(r.root.rotation.x, this.onRamp && this.mode === 'ride' ? Math.atan(this.lastSlope) : 0, 14, dt); r.root.rotation.order = 'YXZ';
    s.v = this.v; s.steer = this.steer; s.lean = this.lean; s.mode = this.mode === 'roof' ? 'ride' : this.mode; s.push = input.hold('push') && this.mode === 'ride' && this.v < this.ride.max + 3; s.brake = input.hold('brake') && this.mode === 'ride';
    s.spin = this.spin; s.flip = this.flip; s.air = this.air; s.driftDir = this.driftDir; s.shake = this.tension; s.hit = Math.max(s.hit, this.punch); s.weapon = this.weapon; if (this.car) s.handY = this.car.veh.spec.H ? 0.68 : this.car.veh.spec.yb + 0.36;
    if (this.mode !== 'crash' || this.crashT < 1.1) r.st.tumble = 0;
    r.update(dt); this._model(dt);
    r.root.visible = !(this.safe > 0.5 && Math.floor(this.safe * 14) % 2 === 0 && this.mode === 'ride' && this.relT < 0);
  }
}
