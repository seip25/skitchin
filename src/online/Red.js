import * as THREE from 'three';
import { calzada } from '../world/Calzada.js';
import { relieve } from '../world/Relieve.js';
import { canvasTexture, makeCanvas } from '../world/ProceduralTextures.js';
import { clamp, damp } from '../utils/math.js';

/*
 * La carrera de una sala. Cada persona simula lo suyo y manda su estado 15 veces por segundo; acá se dibuja a las demás adelantándolas lo que
 * tardó en llegar el dato, así dos que van a la par se ven a la par en las dos pantallas. Los rivales de la máquina los mueve quien manda la sala.
 * El tránsito es de cada uno: del auto del que va colgado otro sólo viaja cuál es, y se representa con uno de acá (TrafficSystem.presta).
 */
const MODOS = ['ride', 'drift', 'air', 'skitch', 'crash', 'grind', 'roof'], AIRES = ['tuck', 'star', 'ball', 'layout', 'tight', 'split', 'superman', 'method', 'grabL', 'grab', 'lift'], ARMAS = [null, 'bate', 'cadena'], FASES = ['rueda', 'piso', 'alza'];
export const BOTS = 8; // ids: 0 a 7, personas; de acá en más, los personajes de la máquina
const CADA = 1 / 15, AUSENTE = 4000;
const r3 = (x) => Math.round((x || 0) * 1000) / 1000, idx = (l, v) => Math.max(0, l.indexOf(v ?? null)), suave = (a, b, dt, k = 18) => (Math.abs(b - a) > 2.2 ? b : damp(a, b, k, dt)); // una vuelta que termina pasa de 6,28 a 0: es el mismo ángulo

export class Red {
  constructor(game, con) { this.g = game; this.con = con; this.on = false; this.yo = -1; this.cola = 0; this.carteles = new Map(); game.traffic.sala = this; }

  // ------------------------------------------------------------------ armado
  /** Antes de cargar el barrio: quiénes corren y con qué personaje. */
  arma({ corren, bots }, yo, manda) {
    this.on = true; this.yo = yo; this.corren = corren; this.bots = bots; this.en = 0; this.llego = false; this.llegaron = new Set(); this.cola = 0;
    this.g.rivals.arma(this, corren.filter((q) => q.id !== yo), bots); this.mando(manda);
  }
  desarma() { if (!this.on) return; this.on = false; for (const c of this.g.traffic.cars) if (c.red) this.g.traffic.devuelve(c); this.g.rivals.arma(null); for (const m of this.carteles.values()) m.visible = false; }
  /** Quien manda mueve a los rivales de la máquina. Si cambia en plena carrera, siguen desde donde estaban. */
  mando(si) {
    this.manda = si; const R = this.g.rivals; for (const r of R.list) if (!r.persona && r.red !== !si) { r.red = !si; if (si) { if (r.car?.red === r) this.g.traffic.devuelve(r.car); r.car = null; if (r.mode === 'crash' && !r.fall) r.mode = 'ride'; r.want = r.lat; r.foe = null; r.pose = null; } r.net = null; }
  }
  /** Lugares de largada: de a dos por fila, y los de la máquina un poco adelante. */
  parrilla() {
    const p = this.g.player, eje = calzada.centro(0) + calzada.eje(0), ancho = calzada.libre(0) - eje, n = this.corren.length;
    this.corren.forEach((q, i) => { const s = Math.floor((n - 1 - i) / 2) * 2.4, lat = eje + ancho * (i % 2 ? 0.7 : 0.32), o = q.id === this.yo ? p : this.ent(q.id); if (o) { o.s = s; o.lat = lat; o.want = lat; } });
    this.bots.forEach((b, i) => { const r = this.ent(BOTS + b); if (r) { r.s = 16 + i * 12; r.lat = r.want = eje + ancho * (i % 2 ? 0.68 : 0.34); } });
  }
  /** Segundos hasta la largada, o null si falta gente por cargar. */
  falta() { return this.en ? (this.en - this.con.ahora()) / 1000 : null; }
  tiempo() { return Math.max(0, (this.con.ahora() - this.en) / 1000); }

  ent(id) { return this.g.rivals.list.find((r) => r.id === id) ?? null; }
  nombre(id) { return this.corren.find((q) => q.id === id)?.nombre ?? this.ent(id)?.name ?? ''; }
  /** Por dónde va el promedio de las personas: los rivales de la máquina se acomodan a eso, no sólo a quien manda. */
  ref(p) { let s = 0, n = 0; if (!this.llego) { s += p.s; n++; } for (const r of this.g.rivals.list) if (r.persona && !r.ausente && !this.llegaron.has(r.id)) { s += r.s; n++; } return n ? s / n : p.s; }

  // ------------------------------------------------------------------ lo que mando
  _dueño(c) { return c.red ? c.red.id : this.g.player.car === c ? this.yo : this.g.rivals.list.find((r) => !r.red && r.car === c)?.id ?? this.yo; }
  _empaca(o, st, modo) {
    if (st.hit > (o.hitAntes ?? 0) + 0.3) o.pinas = ((o.pinas ?? 0) + 1) % 1000; o.hitAntes = st.hit; const c = o.car, f = modo === 'crash' ? o.fall : null, off = c ? o.lat - c.lat : 0;
    return [o.s, o.lat, o.y, o.vy, o.v, o.vl, o.lean, st.steer, MODOS.indexOf(modo), (st.push ? 1 : 0) + (st.brake ? 2 : 0), o.spin, o.flip, o.roll, o.health, o.stamina ?? o.agarre, idx(AIRES, st.air), (modo === 'grind' ? st.grindDir : st.driftDir) || 1, st.whip, st.board, o.pinas ?? 0, st.hitSide, idx(ARMAS, st.weapon), st.fiesta].map(r3)
      .concat([f ? [FASES.indexOf(f.fase), r3(f.acostado), r3(f.arriba), r3(f.giro), f.lado] : null, c ? [this._dueño(c), c.i, c.semilla ?? 0, r3(c.s - c.L / 2 - o.s), r3(off)] : null]);
  }
  _emite() {
    const g = this.g, p = g.player, m = { t: 'e', h: Math.round(this.con.ahora()), j: this._empaca(p, p.rider.st, p.mode) };
    if (this.manda && (this.par = !this.par)) m.b = g.rivals.list.filter((r) => !r.red).map((r) => [r.id, this._empaca(r, r.rider.st, r.mode === 'crash' ? 'crash' : r.car ? 'skitch' : r.hop ? 'air' : 'ride')]);
    if (this.con.libre) this.con.manda(m);
  }
  golpe(r, n, l, de = null) { this.con.manda({ t: 'golpe', a: r.id, n: Math.round(n), l: l < 0 ? -1 : 1, de: de ? de.id : this.yo }); return n > 0 && r.health - n <= 0; }
  termina(puntos) { this.llego = true; this.final = { t: 'llegue', tiempo: r3(this.tiempo()), puntos }; this.con.manda(this.final); }
  /** Se cortó y volvió: si había llegado en el medio, avisa de nuevo. */
  vuelve() { if (this.on && this.llego) this.con.manda(this.final); }

  // ------------------------------------------------------------------ lo que llega
  recibe(m) { if (!this.on) return; const r = this.ent(m.d); if (r?.red) this._lee(r, m.j, m.h); for (const [id, j] of m.b ?? []) { const b = this.ent(id); if (b?.red && !b.persona) this._lee(b, j, m.h); } }
  _lee(r, j, h) {
    const primero = !r.net, [s, lat, y, vy, v, vl, lean, steer, modo, flags, spin, flip, roll, vida, agarre, aire, dir, whip, board, pinas, lado, arma, fiesta, f, a] = j, st = r.rider.st;
    const N = r.net = { h: Math.min(h, this.con.ahora()), s: clamp(s, -50, 1e5), lat: clamp(lat, -20, 20), y: clamp(y, 0, 30), vy: clamp(vy, -30, 30), v: clamp(v, 0, 70), vl: clamp(vl, -20, 20), lean: clamp(lean, -2, 2), steer: clamp(steer, -1, 1), modo: MODOS[modo] ?? 'ride', flags, spin, flip, roll, whip, board, aire: AIRES[aire] ?? 'tuck', dir: dir < 0 ? -1 : 1, arma: ARMAS[arma] ?? null, fiesta: Math.sign(fiesta), f: f && { fase: FASES[f[0]] ?? 'rueda', acostado: clamp(f[1]), arriba: clamp(f[2]), giro: f[3], lado: f[4] }, a: a && { de: a[0], i: a[1], semilla: a[2], gap: clamp(a[3], -2, 6), off: clamp(a[4], -3, 3) } };
    r.health = clamp(vida, 0, 100); r.agarre = clamp(agarre, 0, 100); if (!primero && pinas !== r.pinas) { st.hit = 1; st.hitSide = lado < 0 ? -1 : 1; } r.pinas = pinas; if (primero && Math.abs(N.s - r.s) > 3) { r.s = N.s; r.lat = N.lat; }
    if (N.modo === 'crash' && r.mode !== 'crash') { r.pisado = false; r.foe = null; } r.mode = N.modo === 'crash' ? 'crash' : 'ride'; this._agarra(r, N);
  }
  /** De qué auto de acá va colgada esta persona. */
  _agarra(r, N) {
    const T = this.g.traffic, p = this.g.player, A = N.a; let c = r.car;
    if (!A) { if (c) { if (c.red === r) T.devuelve(c, p.car === c); r.car = null; } return; }
    if (A.de === this.yo) { c = p.car ?? p.lastCar; if (r.car?.red === r && r.car !== c) T.devuelve(r.car); }
    else if (A.de !== r.id) { c = this.ent(A.de)?.car ?? null; if (r.car?.red === r && r.car !== c) T.devuelve(r.car); }
    else if (!c || (c.red !== r && (c.red || p.car === c || c.s < -1e5))) c = T.presta(r, A.i, A.semilla, N.s + A.gap + (T.cars[A.i]?.L ?? 4.5) / 2, N.lat - A.off, N.v, p);
    else if (c.red !== r) { c.red = r; c.hitched = true; } // iba colgada del mismo que yo, y me solté
    r.car = c;
  }

  // ------------------------------------------------------------------ cada cuadro
  _edad(N) { return clamp((this.con.ahora() - N.h) / 1000, 0, 0.5); }
  /** El auto del que va colgada otra persona sigue a esa persona. Lo llama TrafficSystem. */
  lleva(c, dt) {
    const r = c.red, N = r.net; if (!this.on || !N?.a || N.a.de !== r.id || r.car !== c || r.ausente) { this.g.traffic.devuelve(c, this.g.player.car === c); if (r.car === c) r.car = null; return; }
    const antes = c.v, s = N.s + N.v * this._edad(N) + N.a.gap + c.L / 2, lat = N.lat - N.a.off, d = s - c.s; c.v = damp(c.v, N.v, 9, dt); c.s += c.v * dt; c.s = Math.abs(d) > 14 ? s : c.s + (d - (c.v - N.v) * dt) * (1 - Math.exp(-6 * dt));
    const old = c.lat; c.lat = damp(c.lat, lat, 7, dt); c.tLat = lat; c.acc = clamp((c.v - antes) / Math.max(dt, 1e-3), -7, 4); c.hitched = true; c.stopping = false; c.dir = 1; c.cool = 0; const vl = (c.lat - old) / Math.max(dt, 1e-3);
    c.yaw = damp(c.yaw, Math.atan2(vl, Math.max(c.v, 4)), 6, dt); c.brake = damp(c.brake, c.acc < -0.9 ? 1 : 0, 10, dt); c.pitch = damp(c.pitch, c.acc * 0.0055, 5, dt); c.roll = damp(c.roll, -vl * 0.012, 4, dt); c.blink -= dt;
  }
  /** Mueve a un corredor que manda otra máquina. Lo llama Rivals en lugar de su IA. */
  mueve(r, dt, p) {
    const N = r.net; r.ausente = !!N && this.con.ahora() - N.h > AUSENTE; if (!N) { r.v = 0; r.y = 0; r.pose = null; return; }
    const e = this._edad(N), quieto = this.con.ahora() - N.h > 1200;
    if (r.car) { r.gap = damp(r.gap || 0.5, N.a?.gap ?? 0.5, 12, dt); r.off = damp(r.off ?? 0, N.a?.off ?? 0, 12, dt); r.side = r.off < 0 ? -1 : 1; const c = r.car; r.s = c.s - c.L / 2 - r.gap; r.lat = c.lat + r.off; r.v = c.v; r.vl = 0; }
    else { r.v = damp(r.v, quieto ? 0 : N.v, 12, dt); r.s += r.v * dt; const s = N.s + N.v * e, d = s - r.s; r.s = Math.abs(d) > 14 ? s : r.s + d * (1 - Math.exp(-7 * dt)); r.lat = damp(r.lat, N.lat + N.vl * Math.min(e, 0.2), 10, dt); r.vl = damp(r.vl, N.vl, 12, dt); r.gap = 0; r.off = 0; }
    const vuela = N.modo === 'air' || N.modo === 'crash'; r.y = Math.max(0, damp(r.y, vuela ? N.y + N.vy * e - 7.75 * e * e : N.y, 22, dt)); r.hop = null; r.lean = damp(r.lean, N.lean, 10, dt); r.flip = suave(r.flip, N.flip, dt); r.spin = suave(r.spin, N.spin, dt); r.roll = suave(r.roll, N.roll, dt);
    if (N.f) { const f = (r.fall ??= { ...N.f }); f.fase = N.f.fase; f.lado = N.f.lado; f.acostado = damp(f.acostado, N.f.acostado, 14, dt); f.arriba = damp(f.arriba, N.f.arriba, 14, dt); f.giro = Math.abs(N.f.giro - f.giro) > 6 ? N.f.giro : damp(f.giro, N.f.giro, 14, dt); } else r.fall = null;
    r.pose = { mode: N.modo === 'roof' ? 'ride' : N.modo === 'skitch' && !r.car ? 'ride' : N.modo, air: N.aire, steer: N.steer, push: !!(N.flags & 1), brake: !!(N.flags & 2), grindDir: N.dir, driftDir: N.dir, whip: N.whip, board: N.board, weapon: N.arma, fiesta: N.fiesta }; r.cruza = N.modo === 'drift' ? N.dir * 0.42 : 0;
    this._hombro(r, dt, p, N);
  }
  /** Hombro con hombro: cada uno se corre en su pantalla, y el que dobla hacia el otro lo empuja. */
  _hombro(r, dt, p, N) {
    r.tEmpuje = Math.max(0, (r.tEmpuje ?? 0) - dt); if (r.ausente || Math.abs(r.s - p.s) > 1.4 || Math.abs(r.lat - p.lat) > 0.95 || p.y > 1 || r.y > 1 || p.mode === 'crash' || p.mode === 'skitch' || p.mode === 'roof' || r.mode === 'crash' || r.car || this.g.state !== 'race') return;
    const k = Math.sign(r.lat - p.lat) || (r.id > this.yo ? 1 : -1), carga = p.steer * k > 0.25 || p.vl * k > 1.4; if (!carga) { p.vl -= k * dt * 26; return; }
    p.vl -= k * dt * 10; if (r.tEmpuje > 0) return; r.tEmpuje = 0.6; this.golpe(r, 0, k); this.g.audio.punch(false);
  }
  /** Me pegaron, o (si mando) le pegaron a uno de la máquina. n = 0: fue un empujón. */
  golpeado(m) {
    if (!this.on) return; const g = this.g, p = g.player, de = this.ent(m.de);
    if (m.a === this.yo) {
      if (g.state !== 'race' || p.safe > 0 || p.mode === 'crash' || p.y > 1.6) return; if (!m.n) { p.vl = m.l * 4.5; p.shake = Math.max(p.shake, 0.6); g.audio.punch(false); return; }
      p._damage(m.n * 0.7); p.shake = 0.8; p.on.punched?.(); if (p.mode !== 'skitch') p.vl += m.l * 4; else { p.offset += m.l * 0.14; p.stamina -= m.n * 0.45; if (p.stamina < 6) p.crash(6, `¡${this.nombre(m.de)} TE TIRÓ!`); }
      if (p.health <= 0) this.knockout(this.nombre(m.de)); return;
    }
    const b = this.ent(m.a); if (!b || b.red || b.mode !== 'ride') return; if (!m.n) { b.vl = m.l * 3.6; b.empuje = 0.75; b.empujo = de; return; } g.rivals.hit(b, m.n, m.l, de);
  }
  /** En una sala nadie queda afuera: sin vida, te caés y volvés con la mitad. */
  knockout(quien = '') { const p = this.g.player; p.health = 55; if (p.mode === 'crash') return; p.safe = 0; p.crash(0, quien ? `¡${quien} TE TIRÓ!` : 'K.O.'); }

  /** Al final de cada paso. */
  update(dt) {
    if (!this.on) return; const g = this.g; if (g.state === 'menu') return; if ((this.cola -= dt) <= 0) { this.cola = Math.max(0, this.cola + CADA); this._emite(); }
    for (const r of g.rivals.list) if (r.persona) this._cartel(r);
  }
  _cartel(r) {
    let m = this.carteles.get(r.id); if (!m) { m = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false })); m.center.set(0.5, 0); m.renderOrder = 4; this.g.scene.add(m); this.carteles.set(r.id, m); }
    const habla = this.habla?.(r.id) ?? false, clave = r.name + (habla ? '*' : ''); if (m.clave !== clave) { m.clave = clave; m.material.map = cartel(r.name, habla, r.rider.tint); m.material.needsUpdate = true; }
    const d = this.g.camera.position.distanceTo(r.rider.root.position), ve = r.rider.root.visible && !r.ausente && d < 160; m.visible = ve; if (!ve) return;
    m.position.copy(r.rider.root.position); m.position.y += 2.02 + relieve.dy(m.position.x, m.position.z); const z = 2.2 * Math.pow(Math.max(1, d / 7), 0.62); m.scale.set(z, z / 4, 1);
  }
}

const hechos = new Map();
function cartel(t, habla, color) {
  const k = `${t}|${habla}|${color}`; if (hechos.has(k)) return hechos.get(k); if (hechos.size > 60) { for (const x of hechos.values()) x.dispose(); hechos.clear(); }
  const [c, x] = makeCanvas(512, 128); let px = 58; x.font = `900 ${px}px "Arial Black", Arial`; while (x.measureText(t).width > 390 && px > 22) x.font = `900 ${(px -= 2)}px "Arial Black", Arial`; const w = x.measureText(t).width + (habla ? 112 : 56), a = 256 - w / 2;
  x.fillStyle = habla ? '#1c7a35' : 'rgba(10,14,17,.78)'; x.beginPath(); x.roundRect(a, 18, w, 86, 20); x.fill(); x.fillStyle = `#${new THREE.Color(color).getHexString()}`; x.fillRect(a + 18, 94, w - 36, 7); x.fillStyle = '#dfe6e9'; x.textBaseline = 'middle'; x.fillText(t, a + (habla ? 84 : 28), 58);
  if (habla) { x.strokeStyle = '#8fea62'; x.lineWidth = 7; x.lineCap = 'round'; [14, 30, 20].forEach((h, i) => { x.beginPath(); x.moveTo(a + 28 + i * 17, 58 - h); x.lineTo(a + 28 + i * 17, 58 + h); x.stroke(); }); } const m = canvasTexture(c, { srgb: true, repeat: false }); hechos.set(k, m); return m;
}
