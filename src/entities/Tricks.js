const TAU = Math.PI * 2;

/*
 * Catálogo de piruetas. Cada truco se completa solo en `dur` segundos: flip/spin/roll son vueltas del cuerpo, whip/board
 * vueltas del vehículo bajo los pies, y pose es la clave de AIR en Rider.js. Para agregar uno basta con sumarlo aquí.
 */
const T = {
  mortal: { name: 'MORTAL', dur: 0.62, pts: 400, flip: 1, pose: 'ball' },
  atras: { name: 'MORTAL ATRÁS', dur: 0.64, pts: 450, flip: -1, pose: 'layout' },
  giro: { name: '360', dur: 0.5, pts: 260, spin: 1, pose: 'tight' },
  tonel: { name: 'TONEL', dur: 0.6, pts: 480, roll: 1, pose: 'layout' },
  corcho: { name: 'SACACORCHOS', dur: 0.78, pts: 720, flip: -1, spin: 1, pose: 'tight' },
  siete: { name: '720', dur: 0.82, pts: 700, spin: 2, pose: 'tight' },
  doble: { name: 'DOBLE MORTAL', dur: 1.0, pts: 1100, flip: 2, pose: 'ball' },
  aguila: { name: 'ÁGUILA', dur: 0.4, pts: 180, pose: 'star' },
  zancada: { name: 'ZANCADA', dur: 0.4, pts: 200, pose: 'split' },
  bala: { name: 'BALA', dur: 0.38, pts: 170, pose: 'ball' },
  sinmanos: { name: 'SIN MANOS', dur: 0.4, pts: 240, pose: 'star' },
  superman: { name: 'SUPERMAN', dur: 0.5, pts: 380, pose: 'superman' },
  whip: { name: 'TAILWHIP', dur: 0.5, pts: 420, whip: 1, pose: 'lift' },
  whip2: { name: 'DOBLE TAILWHIP', dur: 0.84, pts: 900, whip: 2, pose: 'lift' },
  kick: { name: 'KICKFLIP', dur: 0.42, pts: 340, board: 1, pose: 'lift' },
  heel: { name: 'HEELFLIP', dur: 0.42, pts: 360, board: -1, pose: 'lift' },
  tre: { name: '360 FLIP', dur: 0.62, pts: 640, board: 1, whip: 1, pose: 'lift' },
};
// Palanca o flechas en el aire: ocho direcciones.
const DIRS = { u: 'mortal', d: 'atras', l: 'giro', r: 'giro', ul: 'tonel', ur: 'tonel', dl: 'corcho', dr: 'corcho' };
// El botón TRUCO elige solo, sin repetir, entre lo que da tiempo a completar.
const COMMON = ['mortal', 'atras', 'giro', 'tonel', 'corcho', 'siete', 'doble'];
const AUTO = {
  inline: [...COMMON, 'aguila', 'zancada', 'bala', 'superman'], scooter: ['whip', 'whip2', 'sinmanos', 'superman', ...COMMON],
  eskate: ['kick', 'heel', 'tre', 'aguila', ...COMMON], moto: ['sinmanos', 'superman', 'mortal', 'atras', 'tonel'],
};
const GRABS = { '': ['SAFETY', 'grab'], u: ['SUPERMAN', 'superman'], d: ['MÉTODO', 'method'], l: ['MUTE', 'grabL'], r: ['INDY', 'grab'] };

/** Trucos en curso y cadena de combo. La cadena sigue viva al pasar por barandas y techos; se cobra al pisar el suelo. */
export class Tricks {
  constructor(on) { this.on = on; this.reset(); }
  reset() { this.chain = []; this.pts = 0; this.cur = null; this.jump(); this.flip = this.spin = this.roll = this.whip = this.board = 0; }
  /** Nuevo despegue: lo que venías apretando para doblar o frenar no cuenta hasta que lo sueltes. */
  jump() { this.t = 0; this.last = 9; this.armX = this.armY = false; this.sector = ''; this.wait = 0; this.queue = 0; this.grab = null; this.used = new Set(); this.pose = 'tuck'; }

  add(name, pts) { this.chain.push(name); this.pts += pts * (this.chain.indexOf(name) < this.chain.length - 1 ? 0.65 : 1); this.on.trick?.(name, this.chain.length); }
  get text() { const n = new Map(); for (const k of this.chain) n.set(k, (n.get(k) ?? 0) + 1); const a = [...n].map(([k, c]) => (c > 1 ? `${k} ×${c}` : k)); return a.length > 3 ? `… ${a.slice(-3).join(' + ')}` : a.join(' + '); }
  get mult() { return 1 + 0.3 * Math.max(0, this.chain.length - 1); }
  bank(k = 1) { const r = { pts: this.pts * this.mult * k, text: this.text, n: this.chain.length }; this.chain = []; this.pts = 0; return r; }

  _start(id, side, left, max = 2.4) {
    const d = T[id], rush = d.dur / Math.max(0.05, left - 0.05);
    if (rush > max) return false; // ya casi en el piso: es dirección, no un truco. Apurado se puede, con riesgo
    this.cur = { d, p: 0, side, rate: Math.min(1.4, Math.max(1, rush)) / d.dur }; this.used.add(id); this.add(d.name, d.pts); return true;
  }
  _auto(kind, side, left) {
    const fit = (AUTO[kind] ?? AUTO.inline).filter((k) => T[k].dur / (left - 0.05) <= 1.3 && left > 0.1), fresh = fit.filter((k) => !this.used.has(k));
    const pool = (fresh.length ? fresh : fit).sort((a, b) => T[b].pts - T[a].pts).slice(0, 5);
    return pool.length ? this._start(pool[Math.floor(Math.random() * pool.length)], side, left) : false;
  }

  /** left = segundos hasta tocar el suelo. */
  update(dt, input, kind, left) {
    this.t += dt; this.last += dt; this.queue -= dt; this.wait -= dt;
    const q = input.trickDir(); if (Math.abs(q.x) < 0.35) this.armX = true; if (Math.abs(q.y) < 0.35) this.armY = true;
    const x = this.armX ? q.x : 0, y = this.armY ? q.y : 0, ax = Math.abs(x), ay = Math.abs(y); let sec = '';
    if (Math.max(ax, ay) > 0.55) sec = (ay > ax * 0.5 ? (y > 0 ? 'u' : 'd') : '') + (ax > ay * 0.5 ? (x > 0 ? 'r' : 'l') : '');
    if (sec !== this.sector) { this.sector = sec; this.wait = 0.055; } // margen para juntar dos teclas en una diagonal
    if (input.pressed('star') || input.pressed('jump')) this.queue = 0.4;
    const side = x < -0.3 ? 1 : x > 0.3 ? -1 : this.side = -(this.side ?? 1);

    if (!this.cur && this.t > 0.08) {
      if (this.queue > 0 && this._auto(kind, side, left)) this.queue = 0;
      else if (sec && this.wait <= 0) this._start(kind === 'moto' && sec.length === 1 && 'lr'.includes(sec) ? 'tonel' : DIRS[sec], side, left);
    }
    // Agarre: se mantiene, se combina con cualquier rotación y suma por tiempo.
    const hold = input.hold('punch') && this.t > 0.08;
    if (hold && !this.grab) { const g = GRABS[sec.length === 2 ? sec[1] : sec]; this.grab = { name: g[0], pose: g[1], t: 0 }; }
    if (this.grab) { if (hold) { this.grab.t += dt; if (this.grab.t > 0.15) { if (!this.grab.on) { this.grab.on = true; this.add(this.grab.name, 120); } this.pts += 420 * dt; } } else { if (this.grab.on) this.last = 0; this.grab = null; } }

    const c = this.cur; this.pose = this.grab?.pose ?? c?.d.pose ?? 'tuck';
    if (!c) return;
    c.p = Math.min(1, c.p + c.rate * dt); const e = (0.5 * c.p + 0.5 * c.p * c.p * (3 - 2 * c.p)) * TAU, d = c.d;
    this.flip = (d.flip ?? 0) * e; this.spin = (d.spin ?? 0) * e * c.side; this.roll = (d.roll ?? 0) * e * c.side; this.whip = (d.whip ?? 0) * e * c.side; this.board = (d.board ?? 0) * e;
    if (c.p >= 1) { this.cur = null; this.last = 0; this.flip = this.spin = this.roll = this.whip = this.board = 0; }
  }

  /** Cómo quedó parado al aterrizar: 'perfecto' | 'bien' | 'justo' | 'mal'. */
  land() {
    const c = this.cur, d = c?.d, turns = !!c && !!(d.flip || d.spin || d.roll || d.whip || d.board), p = c?.p ?? 1; this.cur = null; this.grab = null; this.flip = this.spin = this.roll = this.whip = this.board = 0;
    if (turns && p < 0.62) return 'mal'; if (turns && p < 0.88) return 'justo';
    return this.chain.length && (this.last < 0.26 || c) ? 'perfecto' : 'bien';
  }
}
