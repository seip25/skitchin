import { clamp, damp, waterAt } from '../utils/math.js';
import { calzada } from '../world/Calzada.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { empujar, rodar, tirar } from './Caida.js';
import { Rider } from './Rider.js';

const CAST = [
  ['KUERVO', 'inline', 0x14181d, 0xb01020], ['VOLTIA', 'scooter', 0x0d6e74, 0x1fe0ff], ['MALDITA', 'inline', 0xa11646, 0xffd21f], ['TURBINA', 'moto', 0x20252b, 0xe01020], ['ROXX', 'eskate', 0xc65a10, 0x29f39a],
  ['BÚFALO', 'inline', 0x35502a, 0xff8a1f], ['REPARTO', 'bmx', 0xd8a20c, 0xffa31f], ['SKARLET', 'scooter', 0x8a1020, 0xff3fa4], ['TÓXICO', 'inline', 0x4c7a10, 0xb6ff2a],
];
const SKINS = [0xb98562, 0xc99674, 0x7a4e33, 0xa8714f, 0xcb9a78, 0x8a5a3c, 0xb67f5a, 0x5d3a26, 0xbf8f6b];
const PELO = [0x0d0b0c, 0x153a44, 0x14100e, 0x2a1a10, 0x8a3a12, 0x23150d, 0x2e2118, 0x6a0f16, 0x7c6a2a];

/** Nueve corredores con IA: esquivan tráfico, se enganchan a autos (también al tuyo) y se pelean con vos y entre ellos. */
export class Rivals {
  constructor(scene, path) {
    this.path = path;
    this.sala = null; this.todos = CAST.map(([name, ride, jacket, accent], i) => {
      const rider = new Rider({ ride, tint: accent, cara: name, palette: { jacket, accent, skin: SKINS[i], hair: PELO[i], pants: [0x23272e, 0x3a3326, 0x1b2430][i % 3], helmet: i % 2 ? accent : 0x17191c, light: accent, pack: 0x1c1f24 } });
      scene.add(rider.root); return { name, rider, i, id: 8 + i, red: false, persona: false };
    }); this.list = this.todos;
  }
  /** Carrera de una sala (online/Red.js): personas [{ id, nombre, vehiculo }] ocupan el personaje de su número, y bots son los que corre la máquina. Sin sala, vuelven los nueve. */
  arma(sala, personas = [], bots = []) {
    this.sala = sala; for (const r of this.todos) { r.name = CAST[r.i][0]; r.id = 8 + r.i; r.red = r.persona = r.ausente = false; r.net = r.pose = r.car = null; r.cruza = 0; r.rider.root.visible = false; }
    const monta = (r, k) => { if (r.rider.kind !== k) r.rider.setRide(k); return r; }; if (!sala) { this.list = this.todos; for (const r of this.todos) monta(r, CAST[r.i][1]); return; }
    this.list = [...personas.map((q) => Object.assign(monta(this.todos[q.id], q.vehiculo), { name: q.nombre, id: q.id, red: true, persona: true })), ...bots.map((i) => monta(this.todos[i], CAST[i][1]))];
  }
  reset(level = 0) {
    this.level = level; this.caza = null; this.tCaza = 2.5; this.tDuelo = 5;
    this.list.forEach((r, i) => Object.assign(r, { s: 14 + i * 19, lat: Math.min([-1.6, 1.8, 7, 3.4, 8.8, 5.2, 1.6, 8.2, 3.6][i], calzada.half(14 + i * 19) - 0.9), v: 8, vl: 0, health: 100, mode: 'ride', t: 0, y: 0, vy: 0, base: 16.8 + level * 1.4 + (i / 8) * 4.2, tAct: 3 + Math.random() * 4, tHit: 2, lean: 0, car: null, want: 5, flip: 0, cd: 0, hop: null, tHop: 3 + Math.random() * 9, roll: 0, spin: 0, wob: Math.random() * 9, fall: null, side: 1, off: 0, gap: 0.5, conP: false, agarre: 100, foe: null, foeT: 0, paz: Math.random() * 5, strike: 0, contra: null, multa: 0, festeja: 0, empuje: 0, net: null, pose: null, pinas: 0, hitAntes: 0, ausente: false, cruza: 0 }));
  }
  rankOf(s) { return 1 + this.list.filter((r) => r.s > s).length; }
  nearest(p) { let b = null, d = 34; for (const r of this.list) { const k = Math.abs(r.s - p.s); if (k < d) { d = k; b = r; } } return b; }

  /** Golpe recibido, del jugador o de otro rival (de). Colgado de un auto, además gasta el agarre. Devuelve true si cae. */
  hit(r, dmg, side, de = null) {
    if (r.red) { r.lean += side * 0.3; return this.sala.golpe(r, dmg, side, de); } // lo resuelve su máquina
    r.health -= dmg * (r.car ? 0.6 : 1); r.vl += side * 5; r.lean += side * 0.4; r.cd = Math.min(r.cd, 0.5 + Math.random() * 0.5); if (r.car) r.agarre -= dmg * 0.8; if (de) { r.foe = de; r.foeT = Math.max(r.foeT, 5); }
    if (!r.car) { r.empuje = 0.9; r.empujo = de ?? 'vos'; } // trastabilla: si hay algo duro al lado, se lo lleva puesto
    if (r.health > 0 && (!r.car || r.agarre > 0)) return false;
    r.mode = 'crash'; r.pisado = false; r.hop = r.car = r.foe = null; r.strike = r.roll = r.spin = 0; r.t = 0; r.vy = 3; r.vl = side * 5; tirar(r, side); return true;
  }

  /** Lo empujaron contra algo macizo (contenedor, volqueta, valla). */
  estampa(r, side) { r.mode = 'crash'; r.pisado = false; r.hop = r.car = r.foe = null; r.strike = r.roll = r.spin = r.empuje = 0; r.t = 0; r.vy = 2.2; r.v = 0.4; r.vl = 0; tirar(r, side); }

  /** Los que van colgados de este auto. */
  enAuto(c) { return this.list.filter((r) => r.car === c); }
  /** Lado libre del paragolpes (-1 | 1), o 0 si ya van dos. */
  _lugar(c, p) { if (c.veh.chico || c.caza) return 0; const o = this.enAuto(c).map((r) => r.off); if (p.car === c) o.push(p.offset); return o.length > 1 ? 0 : !o.length ? (Math.random() < 0.5 ? -1 : 1) : o[0] > 0 ? -1 : 1; }
  _colgar(r, c, side) {
    r.car = c; r.side = side; r.off = r.lat - c.lat; r.gap = c.s - c.L / 2 - r.s; r.agarre = 100; r.health = Math.max(r.health, 75); r.conP = false; r.tAct = 5 + Math.random() * 5; r.cd = 0.7 + Math.random() * 0.6; r.foe = null; r.vl = 0;
    const o = this.enAuto(c).find((k) => k !== r); if (o) { r.foe = o; o.foe = r; r.foeT = o.foeT = 9; }
  }

  /** Quién va a buscar al jugador cuando se engancha, y qué rivales se agarran a trompadas entre ellos. */
  _broncas(dt, p) {
    const c = p.mode === 'skitch' && !p.car.veh.chico ? p.car : null, z = this.caza;
    if (!c) { this.caza = null; this.tCaza = clamp(this.tCaza, 0.7, 3); } else if (this.enAuto(c).length) { this.caza = null; this.tCaza = 2.5 + Math.random() * 3; } else if (z) { if ((z.t += dt) > 9 || z.r.mode !== 'ride' || Math.abs(z.r.s - p.s) > 90) { this.caza = null; this.tCaza = 2; } } else if ((this.tCaza -= dt) < 0) {
      const r = this.list.filter((q) => q.mode === 'ride' && !q.red && !q.car && !q.hop && q.s - p.s > -45 && q.s - p.s < 75).sort((a, b) => Math.abs(a.s - p.s) - Math.abs(b.s - p.s))[0]; this.tCaza = 0.5; if (r) { this.caza = { r, t: 0 }; r.foe = null; }
    }
    for (const r of this.list) { // la bronca se termina si uno cae, se aleja o se cansan
      r.paz -= dt; const o = r.foe; if (!o) continue; r.foeT -= dt;
      if (r.foeT < 0 || r.mode !== 'ride' || o.mode !== 'ride' || r.car !== o.car || Math.abs(o.s - r.s) > 26 || this.caza?.r === r) { r.foe = null; r.paz = 9 + Math.random() * 10; }
    }
    if ((this.tDuelo -= dt) > 0) return; this.tDuelo = 2 + Math.random() * 4; if (this.list.filter((r) => r.foe).length > 3) return;
    const libre = this.list.filter((r) => r.mode === 'ride' && !r.red && !r.car && !r.hop && !r.foe && r.paz <= 0 && r !== this.caza?.r); let mejor = null, d = 1e9;
    for (const a of libre) for (const b of libre) if (a.i < b.i && Math.abs(a.s - b.s) < 20) { const k = Math.abs((a.s + b.s) / 2 - p.s) + Math.abs(a.s - b.s); if (k < d) { d = k; mejor = [a, b]; } }
    if (mejor) { const [a, b] = mejor; a.foe = b; b.foe = a; a.foeT = b.foeT = 8 + Math.random() * 5; }
  }

  /** Tira un golpe si el blanco está al alcance; el impacto llega un instante después. */
  _pelea(r, p, dt) {
    const st = r.rider.st, cerca = (o, a, b) => Math.abs(o.s - r.s) < a && Math.abs(o.lat - r.lat) < b, jug = p.mode !== 'crash' && p.y < 0.9 && cerca(p, 1.9, 1.7), foe = r.foe && r.foe.mode === 'ride' && !r.foe.hop && cerca(r.foe, 1.9, 1.7) ? r.foe : null, otra = this.sala && !jug && !foe ? this.list.find((o) => o.persona && !o.ausente && o.mode !== 'crash' && o.y < 0.9 && cerca(o, 1.9, 1.7)) : null; // otra: alguien más de la sala
    if (!r.hop && r.cd <= 0 && (jug || foe || otra)) {
      const o = otra ? otra : foe && !(jug && r.car && r.car === p.car) ? foe : p; r.contra = o; r.strike = 0.22; st.hit = 1; st.hitSide = Math.sign(o.lat - r.lat) || 1;
      r.cd = o === p || o === otra ? (r.car && r.car === p.car ? 1.5 + Math.random() * 1.3 - this.level * 0.2 : 2.8 + Math.random() * 3 - this.level * 0.4) : 1.1 + Math.random() * 1.2;
    }
    if (!(r.strike > 0) || (r.strike -= dt) > 0) return; const o = r.contra, k = st.hitSide; if (!o || !cerca(o, 2.1, 1.9)) return;
    if (o.red) { this.sala.golpe(o, 6 + Math.random() * 7, k, r); return; }
    if (o !== p) { if (o.mode !== 'ride') return; const ko = this.hit(o, 6 + Math.random() * 7, k, r); this.onPelea?.(r, o, ko, Math.abs(r.s - p.s)); return; }
    if (p.safe > 0 || p.mode === 'crash') return; p._damage(6 + this.level * 2); p.shake = 0.8; p.on.punched?.();
    if (p.mode !== 'skitch') { p.vl += k * 4; return; }
    p.offset += k * 0.14; p.stamina -= 9; if (p.stamina < 6) { p.crash(6, `¡${r.name} TE TIRÓ!`); r.festeja = 1.8; this.onBurla?.(r); } // sin fuerza para agarrarse: al piso
  }

  /** Pasarle por encima a uno que está en el piso te frena. */
  _pisa(r, p) { if (!r.pisado && Math.abs(r.s - p.s) < 0.8 && Math.abs(r.lat - p.lat) < 0.6 && p.y < 0.5 && p.v > 4 && (p.mode === 'ride' || p.mode === 'drift')) { r.pisado = true; p.v *= 0.7; p.vl += (Math.sign(p.lat - r.lat) || 1) * 4; p.shake = 0.9; p.on.scrape?.(p); } }

  update(dt, p, traffic, weather, settings, running, people = [], roadside = null) {
    const caidos = this.list.filter((r) => r.mode === 'crash'), tirado = (q) => ({ s: q.s, lat: q.lat, v: 0, dir: 1, L: 1.6, W: 0.9 }); traffic.caidos = caidos; // esquivan a los que están en el piso
    const obs = traffic.cars.concat(people.filter((q) => q.cr && q.walk), caidos.map(tirado), traffic.obras?.obs ?? [], p.mode === 'crash' ? [tirado(p)] : []); if (running) this._broncas(dt, p); const guia = this.sala ? this.sala.ref(p) : p.s;
    for (const r of this.list) {
      const st = r.rider.st, rel = r.s - p.s, half = calzada.half(r.s), eje = calzada.centro(r.s), hasta = calzada.libre(r.s); r.t += dt; r.cd -= dt; r.festeja = Math.max(0, (r.festeja ?? 0) - dt); st.fiesta = r.festeja > 0 && r.festeja < 1.3 && !r.car ? 1 : 0;
      if (r.red) { this.sala.mueve(r, dt, p); if (r.mode === 'crash') this._pisa(r, p); }
      else if (r.mode === 'crash') {
        r.vy -= 15 * dt; r.y = Math.max(0, r.y + r.vy * dt); const dePie = rodar(r, dt, r.y < 0.05), lim = calzada.borde(r.s) - 0.6; r.s += r.v * dt; r.lat = clamp(r.lat + r.vl * dt * 0.6, -lim, lim); r.lean = damp(r.lean, 0, 4, dt); empujar(r, traffic.cars, dt);
        this._pisa(r, p);
        if (dePie) { r.mode = 'ride'; r.y = r.vy = 0; r.health = Math.max(60, r.health); r.cd = 3; r.want = r.lat; r.paz = 9 + Math.random() * 8; }
      } else if (running) {
        // Banda elástica: ni inalcanzables ni regalados.
        const dg = r.s - guia, band = dg > 130 ? 0.7 : dg > 55 ? 0.86 : dg < -160 ? 1.35 : dg < -50 ? 1.14 : 1, top = r.base * band + Math.sin(r.t * 0.23 + r.i) * 1.6;
        if (r.car && (Math.abs(r.car.s - r.s) > 14 || r.car.cool > 0)) r.car = null; // el auto se recicló: no irse con él
        r.health = Math.min(100, r.health + dt * 1.5); const cazando = this.caza?.r === r && p.car ? p.car : null;
        if (r.car) { // enganchado a un auto, solo o hombro con hombro con otro
          const c = r.car, lim = c.W / 2 - 0.3, conP = p.car === c; if (conP && !r.conP) r.side = r.off <= p.offset ? -1 : 1; r.conP = conP;
          let x = r.side * Math.min(0.5, lim); if (conP) x = r.side > 0 ? Math.max(x, p.offset + 0.86) : Math.min(x, p.offset - 0.86);
          r.off = damp(r.off, clamp(x, -lim, lim), 9, dt); r.gap = damp(r.gap, 0.5, 10, dt); r.v = c.v; r.s = c.s - c.L / 2 - r.gap; r.lat = c.lat + r.off; r.lean = damp(r.lean, 0, 5, dt); r.tAct -= dt;
          const otro = conP && this.enAuto(c).find((o) => o !== r), sobra = otro && Math.abs(r.off - p.offset) + r.i * 1e-3 < Math.abs(otro.off - p.offset) + otro.i * 1e-3; // con el jugador entran dos, no tres: se suelta el que quedó pegado a él
          if (r.tAct < 0 || rel > 230 || sobra || r.car.v < (conP ? 4 : 9)) { r.car = null; r.v += 5; r.tAct = 5 + Math.random() * 8; r.vl = Math.random() < 0.5 ? -4 : 4; }
        } else {
          let speed = top;
          const look = 9 + r.v * 0.9, clear = (lat) => { let g = 1e9, gv = 0; for (const c of obs) { const d = c.s - r.s - c.L / 2, dd = c.dir < 0 ? d * 0.45 : d; if (d > -c.L - 1 && Math.abs(c.lat - lat) < c.W / 2 + 0.55 && dd < g) { g = dd; gv = c.v * c.dir; } } return [g, gv]; };
          const [g, gv] = clear(r.lat);
          if (cazando) { // te vio enganchado: viene a colgarse del mismo paragolpes
            const c = cazando, meta = c.s - c.L / 2 - 0.5, k = this._lugar(c, p) || 1, adelante = r.s > meta + 1.2; r.want = adelante ? c.lat + k * (c.W / 2 + 0.9) : c.lat + k * 0.5; if (!adelante && g < 6 && r.s < meta - 12) r.want += k * 1.6;
            speed = clamp(c.v + (meta - r.s) * 0.9, 3, c.v + 11); if (Math.abs(meta - r.s) < 1.1 && Math.abs(r.lat - c.lat - k * 0.5) < 0.75) { this._colgar(r, c, k); r.tAct = 7 + Math.random() * 6; this.onColgado?.(r); }
          } else if (g < look && (r.tAct -= dt * 3) < 9) { let best = r.want, bg = g; for (const k of [eje + 0.4, Math.min(3.5, hasta - 1.4), hasta - 3.5, hasta - 0.8, eje - 1.6, 12 - calzada.corre]) { const q = clear(k)[0] - Math.abs(k - r.lat) * 2.2 - (k < eje ? 14 : 0); if (q > bg) { bg = q; best = k; } } r.want = best; }
          else if (r.foe && !r.car) { const o = r.foe, k = Math.sign(r.lat - o.lat) || (r.i > o.i ? 1 : -1); r.want = clamp(o.lat + k * 1.05, 0.5 - half, half - 0.6); speed = clamp(o.v + (o.s - r.s) * 1.1, 4, top + 4); } // va a buscar pelea
          else if (r.want < eje || r.want > hasta - 0.6) r.want = eje + (hasta - eje) / 3 + Math.random() * (hasta - eje - 1) * 0.55;
          if (g < 5 && gv >= 0 && !cazando && !r.car) { speed = Math.min(speed, Math.max(gv, 3.5)); if (g < 2.2 && g > -0.6 && r.tAct < 0 && !traffic.cars.some((c) => c.hitched && Math.abs(c.s - r.s) < 9)) { const c = traffic.cars.find((k) => k.dir > 0 && k.v > 10 && Math.abs(k.lat - r.lat) < 1.3 && k.s > r.s && k.s - k.L / 2 - r.s < 3); const k = c && this._lugar(c, p); if (k) this._colgar(r, c, k); } }
          if (r.multa > 0) { r.multa -= dt; speed = 0; r.want = half - 1; } // haciéndole la boleta
          r.tAct -= dt; r.v += clamp(speed - r.v, -9, 5.5) * dt * (r.multa > 0 ? 2.4 : 1.4);
          // No atravesar a otros corredores
          for (const o of this.list) if (o !== r && Math.abs(o.s - r.s) < 1.6 && Math.abs(o.lat - r.lat) < 0.9) r.vl += Math.sign(r.lat - o.lat || r.i - o.i) * dt * 14;
          r.empuje = Math.max(0, (r.empuje ?? 0) - dt); if (Math.abs(rel) < 1.4 && Math.abs(p.lat - r.lat) < 0.95 && p.y < 1 && p.mode !== 'crash') { // hombro con hombro: si doblás hacia el otro, lo empujás
            const k = Math.sign(r.lat - p.lat || 1), carga = (p.steer ?? 0) * k > 0.25 || p.vl * k > 1.4; if (!carga) r.vl += k * dt * 26; else { r.vl += (k * 3.6 - r.vl) * Math.min(1, dt * 9); if (!(r.empuje > 0)) this.onEmpujon?.(r); r.empuje = 0.75; r.empujo = 'vos'; p.vl -= k * dt * 10; } }
          const k = this.path.curvature(r.s); r.vl = damp(r.vl, clamp((r.want + Math.sin(r.t * 0.8 + r.wob) * 0.35 - r.lat) * 1.5, -6.5, 6.5), r.empuje > 0 ? 1.1 : 4.5, dt); r.lat = clamp(r.lat + r.vl * dt, 0.5 - half, Math.min(13.6, calzada.borde(r.s) - 0.9)); r.s += r.v * dt; r.lean = damp(r.lean, clamp(r.vl * 0.06 + r.v * r.v * k * 0.03, -0.55, 0.55), 7, dt);
        }
        // De vez en cuando se lucen con una pirueta.
        r.tHop -= dt; if (r.tHop < 0 && !r.car && !r.hop && !r.foe && !cazando && Math.abs(rel) > 3 && Math.abs(rel) < 70) { r.hop = { t: 0, k: Math.floor(Math.random() * 4), d: Math.random() < 0.5 ? -1 : 1 }; r.tHop = 6 + Math.random() * 12; }
        if (r.hop) { const h = r.hop; h.t += dt / 0.95; const u = Math.min(1, h.t), e = clamp((u - 0.12) / 0.74), a = e * e * (3 - 2 * e) * 6.2832; r.y = 4.2 * u * (1 - u); r.flip = h.k === 0 ? a : h.k === 1 ? -a : 0; r.spin = h.k === 2 ? a * h.d : 0; r.roll = h.k === 3 ? a * h.d : 0; if (u >= 1) { r.hop = null; r.y = r.flip = r.spin = r.roll = 0; } }
        this._pelea(r, p, dt); // si te tiene al lado, te busca; y si está peleado con otro, también
      } else { r.v = 0; }

      const near = Math.abs(r.s - p.s) < 330 && !r.ausente; r.rider.root.visible = near; if (!near) continue;
      r.rider.setLod(pickLod(camDist(r.s - p.s), r.rider.lod, LOD_DIST.person));
      const ramp = !r.hop && roadside ? roadside.rampAt(r.s, r.lat) : null;
      const baseY = r.persona ? 0 : (r.y < 0.05 ? traffic.obras?.alto(r.s) ?? 0 : 0) + (ramp ? Math.max(Math.abs(r.lat) > half ? 0.14 : 0, ramp.y) : Math.abs(r.lat) > half ? 0.14 : 0);
      this.path.toWorld(r.s, r.lat, r.y + baseY, r.rider.root.position);
      r.rider.root.rotation.y = -this.path.heading(r.s) - Math.atan2(r.vl, Math.max(r.v, 6)) * 0.8 - (r.cruza ?? 0);
      Object.assign(st, { v: r.v, steer: clamp(r.vl / 6, -1, 1), lean: r.lean, mode: r.mode === 'crash' ? 'crash' : r.car ? 'skitch' : r.hop ? 'air' : 'ride', air: r.hop ? ['ball', 'layout', 'tight', 'layout'][r.hop.k] : 'tuck', spin: r.spin, roll: r.roll, push: running && r.v < r.base * 1.05, flip: r.flip, handY: r.car ? (r.car.veh.spec.H ? 0.68 : r.car.veh.spec.yb + 0.36) : 0.6, fall: r.fall, shake: r.car ? 0.7 : 0 }); if (r.pose) Object.assign(st, r.pose);
      r.rider.update(dt);
      if (Math.abs(r.s - p.s) < 45 && r.v > 5 && r.y < 0.1) weather.footSpray(r.rider.root.position, this.path.heading(r.s), r.v, waterAt(r.lat, r.s, settings.level('puddles'), half) * 0.8 + 0.12, dt, r.rider.kind === 'moto' ? 0.7 : 0.2);
    }
  }
}
