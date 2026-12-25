import { DRUMS, FILLS, SONGS } from './Songs.js';

const SR = 24000; // la guitarra pasa por un parlante que corta en 5 kHz: no hace falta más
const NOTE = { c: 0, 'c#': 1, d: 2, 'd#': 3, e: 4, f: 5, 'f#': 6, g: 7, 'g#': 8, a: 9, 'a#': 10, b: 11 };
const rnd = (a = 1) => (Math.random() * 2 - 1) * a;

/** 'E' -> { midi, mute }. Sin octava: de Mi a Si en la segunda, Do y Re en la tercera. */
function parseNote(s) { const m = /^([A-Ga-g]#?)(\d)?$/.exec(s); if (!m) throw new Error(`Nota inválida: ${s}`); const k = NOTE[m[1].toLowerCase()]; return { midi: k + 12 * ((m[2] ? +m[2] : k < 4 ? 3 : 2) + 1), mute: m[1][0] === m[1][0].toLowerCase() }; }

/** Compases de texto -> eventos { t, len } medidos en compases. '-' alarga la nota anterior aunque cruce de compás. */
function parseLine(bars, count, out, base, extra) {
  let last = null;
  for (let b = 0; b < count; b++) {
    const src = bars[b % bars.length], rep = /^(\S+)\*(\d+)$/.exec(src), tok = rep ? Array(+rep[2]).fill(rep[1]) : src.split(/\s+/), d = 1 / tok.length;
    tok.forEach((k, i) => { if (k === '-') { if (last) last.len += d; } else if (k === '.') last = null; else { last = { t: base + b + i * d, len: d, ...parseNote(k), ...extra }; out.push(last); } });
  }
}

/** Canción -> lista plana de eventos en segundos. */
export function compile(song) {
  const bar = 240 / song.bpm, ev = []; let at = 0;
  song.order.split(' ').forEach((id, si) => {
    const p = song.parts[id], n = p.g.length * (p.n ?? 1), g = []; parseLine(p.g, n, g, at, { k: 'gtr' }); ev.push(...g);
    for (const e of g) { // el bajo sigue a la guitarra; en corcheas constantes cuando el acorde queda sonando
      const steps = p.b === 'f' ? 1 : Math.max(1, Math.round(e.len * 8)), q = e.len / steps; for (let i = 0; i < steps; i++) ev.push({ k: 'bass', t: e.t + i * q, len: q, midi: e.midi - 12 });
    }
    if (p.l) { const l = []; parseLine(p.l, n, l, at, { k: 'lead' }); for (const e of l) { if (!p.trem) ev.push(e); else for (let i = 0, m = Math.round(e.len * 16); i < m; i++) ev.push({ ...e, t: e.t + i / 16, len: 1 / 16, trem: true }); } }
    const pat = DRUMS[p.d], hit = (id, i, b, ch) => ev.push({ k: 'drum', id, t: at + b + i / 16, vel: ch === 'X' ? 1 : ch === 'o' ? 0.4 : 0.8 });
    if (si > 0 || p.d === 'end') { ev.push({ k: 'drum', id: 'C', t: at, vel: 1 }); if (p.d === 'end') hit('K', 0, 0, 'X'); }
    if (p.d !== 'end') for (let b = 0; b < n; b++) {
      const fill = b === n - 1 ? FILLS[(si * 3 + n) % FILLS.length] : null; if (b && b % 8 === 0) hit('C', 0, b, 'x');
      for (const [id, row] of Object.entries(pat)) for (let i = 0; i < (fill ? 8 : 16); i++) if (row[i] !== '.') hit(id, i, b, row[i]);
      if (fill) for (const [id, row] of Object.entries(fill)) for (let i = 0; i < 8; i++) if (row[i] !== '.') hit(id, i + 8, b, 'X');
    }
    at += n;
  });
  for (const e of ev) { e.t *= bar; e.len = (e.len ?? 0) * bar; }
  return { ev: ev.sort((a, b) => a.t - b.t), dur: at * bar + 0.9 };
}

/** Cuerda pulsada de Karplus-Strong: ruido que circula por un retardo afinado y se va apagando. */
function pluck(out, midi, { t60, soft, gain, at = 0, cents = 0 }) {
  const f = 440 * 2 ** ((midi - 69 + cents / 100) / 12), period = SR / f - soft, N = Math.floor(period - 0.3), fr = period - N, ap = (1 - fr) / (1 + fr), g = 10 ** (-3 / (f * t60)), d = new Float32Array(N);
  let lp = 0; for (let i = 0; i < N; i++) { lp += (rnd() - lp) * 0.55; d[i] = lp; } const pick = Math.max(1, Math.round(N * 0.17)), c = d.slice(); let mean = 0; for (let i = 0; i < N; i++) { d[i] = c[i] - 0.8 * c[(i + pick) % N]; mean += d[i] / N; }
  let rms = 0; for (let i = 0; i < N; i++) { d[i] -= mean; rms += (d[i] * d[i]) / N; } gain /= Math.sqrt(rms) * 3; // misma fuerza en cada púa
  let j = 0, prev = d[N - 1], x1 = 0, y1 = 0;
  for (let i = Math.round(at * SR); i < out.length; i++) { const x = d[j]; out[i] += x * gain; const s = g * ((1 - soft) * x + soft * prev); prev = x; const y = ap * s + x1 - ap * y1; x1 = s; y1 = y; d[j] = y; if (++j === N) j = 0; }
}
function chord(midi, mute, side) { const o = new Float32Array(Math.round(SR * (mute ? 0.3 : 2.6))), c = side ? 4 : -4; [[0, 1], [7, 0.8], [12, 0.6]].forEach(([d, g], i) => pluck(o, midi + d, { t60: mute ? 0.2 : 5, soft: mute ? 0.5 : 0.28, gain: g * (mute ? 1.1 : 0.8), at: i * 0.003, cents: c + rnd(2) })); return o; }
const single = (midi, len, o) => { const b = new Float32Array(Math.round(SR * len)); pluck(b, midi, o); return b; };

/** Batería: golpes sintetizados una sola vez. */
function drum(id, sr) {
  const mk = (secs, f) => { const o = new Float32Array(Math.round(sr * secs)); let lo = 0, ph = 0, ph2 = 0; for (let i = 0; i < o.length; i++) { const t = i / sr, n = rnd(); lo += (n - lo) * 0.35; o[i] = f(t, n, n - lo, (hz) => Math.sin((ph += (6.2832 * hz) / sr)), (hz) => Math.sin((ph2 += (6.2832 * hz) / sr))); } return o; }, E = (t, d) => Math.exp(-t / d);
  const metal = (t) => { let s = 0; for (const f of [3170, 4230, 5410, 6370, 7940, 9110]) s += Math.sign(Math.sin(6.2832 * f * t + s)); return s / 6; };
  switch (id) {
    case 'K': return mk(0.32, (t, n, h, o) => Math.tanh(o(46 + 150 * E(t, 0.018)) * 2.2 * E(t, 0.1)) + h * 0.7 * E(t, 0.004));
    case 'S': return mk(0.34, (t, n, h, o, o2) => Math.tanh((o(186 + 70 * E(t, 0.02)) * 0.8 + o2(332) * 0.35) * E(t, 0.055) * 1.5 + (h * 0.95 + n * 0.25) * (E(t, 0.075) * 1.1 + E(t, 0.012))));
    case 'H': return mk(0.09, (t, n, h) => (h * 0.7 + metal(t) * 0.5) * E(t, 0.018));
    case 'O': return mk(0.5, (t, n, h) => (h * 0.7 + metal(t) * 0.5) * E(t, 0.13));
    case 'R': return mk(0.7, (t, n, h) => (h * 0.25 + metal(t * 0.86) * 0.5) * E(t, 0.2) + h * 0.5 * E(t, 0.006));
    case 'C': return mk(2.2, (t, n, h) => (h * 0.9 + metal(t * 0.73) * 0.35) * (E(t, 0.5) * 0.75 + E(t, 0.05) * 0.5));
    default: { const f = id === 'T' ? 148 : 96; return mk(0.45, (t, n, h, o) => Math.tanh(o(f + f * 0.7 * E(t, 0.03)) * 1.8 * E(t, 0.14)) + h * 0.35 * E(t, 0.01)); }
  }
}
const DRUM_MIX = { K: [1.0, 0], S: [0.92, 0.02], H: [0.38, 0.32], O: [0.42, 0.32], R: [0.36, -0.4], C: [0.66, -0.35], T: [0.7, -0.3], L: [0.8, 0.35] };

/**
 * Banda en vivo: guitarra doble (izquierda y derecha), bajo, melodía y batería, tocadas por WebAudio con reloj propio.
 * No descarga ni un archivo. Funciona igual en un OfflineAudioContext, que es como se prueba la mezcla.
 */
export class Music {
  constructor(ctx, out) {
    const c = this.ctx = ctx; this.bufs = new Map(); this.live = new Set(); this.index = -1; this.token = 0; this.choke = {};
    const gain = (v) => { const g = c.createGain(); g.gain.value = v; return g; }, filt = (type, f, q = 0.7, db = 0) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = db; return b; };
    const chain = (...n) => { n.reduce((a, b) => (a.connect(b), b)); return n[0]; }, pan = (v) => { if (!c.createStereoPanner) return gain(1); const p = c.createStereoPanner(); p.pan.value = v; return p; };
    const drive = (k, bias) => { const w = c.createWaveShaper(), n = 2049, a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * k + bias) - Math.tanh(bias); w.curve = a; w.oversample = '2x'; return w; };
    this.vol = gain(0); this.tone = filt('lowpass', 18000); const glue = c.createDynamicsCompressor(); glue.threshold.value = -16; glue.ratio.value = 3; glue.attack.value = 0.012; glue.release.value = 0.16; this.mix = chain(gain(0.42), glue, this.tone, this.vol, out);
    // Sala corta para batería y melodía.
    const ir = c.createBuffer(2, Math.round(c.sampleRate * 0.55), c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = rnd() * Math.exp(-i / (c.sampleRate * 0.11)); } const room = c.createConvolver(); room.buffer = ir; this.room = chain(gain(0.2), filt('highpass', 260), room, this.mix);
    // Amplificador: recorte de graves, distorsión y parlante de 12 pulgadas.
    const amp = (k, p, v, bright) => chain(gain(1), filt('highpass', 130), filt('peaking', 750, 0.8, 5), drive(k, 0.18), filt('highpass', 85), filt('peaking', 420, 0.9, -4), filt('peaking', bright, 1, 5), filt('lowpass', 4700, 0.8), filt('lowpass', 5600, 0.6), pan(p), gain(v), this.mix);
    const lead = gain(0.34); lead.connect(this.mix); lead.connect(this.room); const echo = c.createDelay(1), fb = gain(0.26), ew = gain(0.3); echo.delayTime.value = 0.29; lead.connect(ew).connect(echo); echo.connect(fb).connect(echo); echo.connect(this.mix);
    this.bus = { gL: amp(13, -0.78, 0.44, 2300), gR: amp(11, 0.78, 0.44, 2750), lead: chain(gain(1), filt('highpass', 260), filt('peaking', 1100, 0.8, 5), drive(9, 0.1), filt('peaking', 2600, 1, 3), filt('lowpass', 5200, 0.7), lead), bass: chain(gain(1), drive(2.6, 0.25), filt('lowpass', 1500), filt('peaking', 90, 0.9, 3), gain(0.55), this.mix) };
    this.drums = chain(gain(0.95), drive(1.25, 0), gain(1.35), this.mix); this.drums.connect(this.room); this.pans = Object.fromEntries(Object.entries(DRUM_MIX).map(([k, [, p]]) => [k, chain(pan(p), this.drums)]));
  }

  _buf(key, make, sr = SR) { let b = this.bufs.get(key); if (!b) { const d = make(); b = this.ctx.createBuffer(1, d.length, sr); b.getChannelData(0).set(d); this.bufs.set(key, b); } return b; }
  _need(e) { // [bus, clave, fabricante] de cada voz que hace sonar el evento
    const m = e.midi; if (e.k === 'drum') return [[null, e.id, () => drum(e.id, this.ctx.sampleRate), this.ctx.sampleRate]];
    if (e.k === 'gtr') return [0, 1].map((s) => [s ? 'gR' : 'gL', `g${m}${e.mute ? 'm' : ''}${s}`, () => chord(m, e.mute, s)]);
    if (e.k === 'bass') return [['bass', `b${m}`, () => single(m, 1.6, { t60: 3, soft: 0.42, gain: 1.1 })]];
    return [['lead', `l${m}`, () => single(m, 2.4, { t60: 7, soft: 0.2, gain: 1 })]];
  }

  /** Prepara los sonidos de a poco, sin trabar el juego, y arranca. Devuelve la canción. */
  async play(i) {
    const n = SONGS.length; this.stop(); this.index = ((i % n) + n) % n; const token = this.token, song = this.song = SONGS[this.index], { ev, dur } = compile(song); let t0 = performance.now();
    for (const e of ev) for (const [, key, make, sr] of this._need(e)) if (!this.bufs.has(key)) { this._buf(key, make, sr); if (performance.now() - t0 > 6) { await new Promise((r) => setTimeout(r, 0)); if (token !== this.token) return song; t0 = performance.now(); } }
    this.ev = ev; this.dur = dur; this.pos = 0; this.t0 = this.ctx.currentTime + 0.08; return song;
  }
  stop() { this.token++; this.ev = null; const t = this.ctx.currentTime; for (const v of this.live) { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.02); try { v.s.stop(t + 0.12); } catch { /* ya terminó */ } } this.live.clear(); this.choke = {}; }

  /** Agenda lo que suena en los próximos `ahead` segundos. Devuelve true cuando la canción terminó. */
  tick(ahead = 0.4) {
    if (!this.ev) return false; const now = this.ctx.currentTime;
    if (this.pos < this.ev.length && this.t0 + this.ev[this.pos].t < now - 0.05) this.t0 = now + 0.05 - this.ev[this.pos].t; // el dispositivo se trabó: seguir desde donde iba, sin amontonar
    while (this.pos < this.ev.length && this.t0 + this.ev[this.pos].t < now + ahead) this._fire(this.ev[this.pos++]);
    return this.pos >= this.ev.length && now > this.t0 + this.dur;
  }
  _fire(e) {
    const c = this.ctx, t = Math.max(c.currentTime, this.t0 + e.t + (e.k === 'drum' ? 0 : Math.random() * 0.004));
    for (const [bus, key, make, sr] of this._need(e)) {
      const s = c.createBufferSource(), g = c.createGain(), v = { s, g }; s.buffer = this._buf(key, make, sr); s.connect(g);
      if (!bus) { g.gain.value = DRUM_MIX[e.id][0] * e.vel * (0.92 + Math.random() * 0.12); s.playbackRate.value = 1 + rnd(0.012); g.connect(this.pans[e.id]); s.start(t); }
      else { // cada pulsación corta la anterior de su instrumento, como en una cuerda de verdad
        const p = this.choke[bus], k = e.trem ? 0.85 : 1, end = t + e.len * (e.k === 'bass' ? 0.94 : 1); if (p && p.end > t - 0.02) { p.g.gain.cancelScheduledValues(t); p.g.gain.setTargetAtTime(0, t, 0.004); }
        g.gain.setValueAtTime(k * (0.93 + Math.random() * 0.1), t); g.gain.setTargetAtTime(0, end, 0.012); v.end = end; this.choke[bus] = v; g.connect(this.bus[bus]);
        if (e.k === 'lead' && e.len > 0.3) { const o = c.createOscillator(), a = c.createGain(); o.frequency.value = 5.6; a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(0.007, t + 0.3); o.connect(a).connect(s.playbackRate); o.start(t); o.stop(end + 0.1); }
        s.start(t); s.stop(end + 0.1);
      }
      this.live.add(v); s.onended = () => { this.live.delete(v); g.disconnect(); };
    }
  }
}
export { SONGS };
