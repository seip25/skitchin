import { clamp } from '../utils/math.js';
import { Music } from './Music.js';

/** Temas del auto con parlantes: una cumbia, un dembow y una electrónica, escritos para el juego. 16 pasos por compás; notas MIDI, 0 = silencio. */
const TEMAS = [
  { bpm: 128, voz: 'sawtooth', bombo: 'x...x...x...x...', caja: '....x.......x...', guira: '..X...X...X...X.', bajo: [[0, 0, 33, 0, 0, 0, 33, 0, 0, 0, 33, 0, 0, 0, 36, 0], [0, 0, 29, 0, 0, 0, 29, 0, 0, 0, 29, 0, 0, 0, 31, 0]], mel: [[69, 0, 0, 72, 0, 0, 76, 0, 74, 0, 0, 72, 0, 0, 67, 0], [69, 0, 0, 72, 0, 0, 77, 0, 76, 0, 0, 72, 0, 74, 0, 0]] },
  { bpm: 94, voz: 'square', bombo: 'x.......x.......', caja: '....x.......x..x', guira: 'X.xxX.xxX.xxX.xx', bajo: [[45, 0, 0, 0, 52, 0, 0, 0, 45, 0, 0, 0, 52, 0, 49, 0], [50, 0, 0, 0, 57, 0, 0, 0, 52, 0, 0, 0, 47, 0, 0, 0]], mel: [[0, 0, 69, 0, 73, 0, 76, 0, 0, 76, 0, 78, 76, 0, 73, 0], [0, 0, 74, 0, 78, 0, 76, 0, 0, 74, 0, 71, 68, 0, 71, 0]] },
  { bpm: 92, voz: 'triangle', bombo: 'x...x...x...x...', caja: '...x..x....x..x.', guira: 'x.x.x.x.x.x.x.x.', bajo: [[38, 0, 0, 38, 0, 0, 38, 0, 38, 0, 0, 38, 0, 0, 41, 0], [34, 0, 0, 34, 0, 0, 34, 0, 36, 0, 0, 36, 0, 0, 36, 0]], mel: [[74, 0, 74, 77, 0, 0, 74, 0, 0, 72, 0, 74, 0, 0, 0, 0], [70, 0, 70, 74, 0, 0, 72, 0, 0, 72, 0, 69, 0, 0, 0, 0]] },
];

/** Sonido 100 % sintetizado con WebAudio: música (Music.js), lluvia, viento, ruedas, motor del auto enganchado y efectos. */
export class GameAudio {
  constructor(settings) { this.settings = settings; this.muted = false; }

  start() {
    if (this.ctx) return this.ctx.resume();
    const AC = window.AudioContext ?? window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC(); this.master = c.createGain(); const comp = c.createDynamicsCompressor(); this.master.connect(comp).connect(c.destination);
    this.settings.watch('volume', () => this._vol());
    const len = c.sampleRate * 2, buf = this.noise = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type, f, q, g = 0) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random(); const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const a = c.createGain(); a.gain.value = g; s.connect(b).connect(a).connect(this.master); s.start(0, Math.random()); return { b, a }; };
    this.rain = loop('highpass', 2600, 0.3); this.rainLow = loop('bandpass', 520, 0.5); this.wind = loop('bandpass', 320, 1.1); this.wheels = loop('bandpass', 900, 0.8); this.hiss = loop('highpass', 4200, 0.4); this.slide = loop('bandpass', 1700, 2.4);
    this.eng = [52, 104.6, 157].map((f, i) => { const o = c.createOscillator(); o.type = i ? 'sawtooth' : 'square'; o.frequency.value = f; const g = c.createGain(); g.gain.value = [0.5, 0.3, 0.14][i]; o.connect(g); return { o, g, f }; });
    this.engF = c.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 420; this.engG = c.createGain(); this.engG.gain.value = 0; this.eng.forEach((e) => { e.g.connect(this.engF); e.o.start(); }); this.engF.connect(this.engG).connect(this.master);
    this.sir = c.createOscillator(); this.sir.type = 'sawtooth'; const sf = c.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1150; sf.Q.value = 0.9; this.sirG = c.createGain(); this.sirG.gain.value = 0; this.sir.connect(sf).connect(this.sirG).connect(this.master); this.sir.start();
    this.music = new Music(c, this.master); this.settings.watch('music', (v) => { this._mvol(); if (v > 0 && !this.music.ev && this.next !== undefined) this.song(this.next); else if (!v) this.music.stop(); });
    this.settings.watch('song', (v) => { if (v !== 'auto' && this.next !== undefined) this.song(+v); });
    setInterval(() => { if (c.state === 'running' && this.music.tick()) this.song(this._after()); }, 60);
    document.addEventListener('visibilitychange', () => (document.hidden ? c.suspend() : c.resume())); // nada de música con el teléfono en el bolsillo
  }
  _vol() { this.master?.gain.setTargetAtTime(this.muted ? 0 : this.settings.get('volume') * 0.8 * (this.agacha ? 0.4 : 1), this.ctx.currentTime, 0.05); }
  /** Mientras alguien habla por la sala, el juego baja para que se entienda. */
  baja(on) { if (on === !!this.agacha) return; this.agacha = on; if (this.ctx) this._vol(); }
  // ---------------------------------------------------------------- música
  _after() { const s = this.settings.get('song'); return s === 'auto' ? (this.next ?? Math.floor(Math.random() * 5)) + 1 : +s; }
  /** Pone una canción. onSong(canción) avisa para mostrar el nombre. */
  song(i) { this.next = i; if (!this.music || !this.settings.get('music')) return; this.music.play(i).then((s) => { if (this.music.ev && this.music.song === s) this.onSong?.(s); }); }
  /** Al largar: arranca la lista, o cambia de tema si ya venía sonando. */
  raceSong() { if (this.music) this.song(this._after()); }
  skipSong() { if (this.music) { if (this.settings.get('song') !== 'auto') this.settings.set('song', 'auto'); this.song((this.next ?? 0) + 1); } }
  _mvol() { this.music?.vol.gain.setTargetAtTime(this.settings.get('music') * (this.mood === 'race' ? 1 : 0.6), this.ctx.currentTime, 0.12); }
  /** Menú y pausa suenan lejos; una caída o la cámara lenta apagan los agudos un instante. */
  mix(mood, dull) {
    if (!this.music) return; if (mood !== this.mood) { this.mood = mood; this._mvol(); }
    this.music.tone.frequency.setTargetAtTime(mood !== 'race' ? 750 : dull ? 900 : 18000, this.ctx.currentTime, dull ? 0.05 : 0.14);
  }
  toggleMute() { this.muted = !this.muted; this._vol(); return this.muted; }

  update(p, traffic, rain, active) {
    if (!this.ctx) return; const t = this.ctx.currentTime, set = (n, v) => n.setTargetAtTime(v, t, 0.09), k = clamp(p.v / 34), ground = p.mode === 'air' ? 0 : 1, on = active ? 1 : 0.25;
    set(this.rain.a.gain, 0.05 * rain); set(this.rainLow.a.gain, 0.05 * rain); set(this.wind.a.gain, (0.02 + k * k * 0.34) * on); set(this.wind.b.frequency, 260 + k * 620);
    set(this.wheels.a.gain, ground * k * 0.2 * on); set(this.wheels.b.frequency, 480 + k * 1500); set(this.hiss.a.gain, ground * k * (0.03 + p.water * 0.16) * on); set(this.slide.a.gain, p.mode === 'drift' ? 0.2 : p.mode === 'grind' ? 0.34 : 0); set(this.slide.b.frequency, p.mode === 'grind' ? 3300 : 1700);
    let best = null, d = 60; for (const c of traffic.cars) { if (c.esp?.derecha) continue; const q = Math.hypot(c.s - p.s, (c.lat - p.lat) * 2); if (q < d) { d = q; best = c; } }
    const near = best ? clamp(1 - d / 32) : 0, rev = best ? 0.7 + (best.v % 11) / 11 * 0.7 + best.v * 0.018 : 1; set(this.engG.gain, near * near * 0.13 * on); this.eng.forEach((e) => set(e.o.frequency, e.f * rev)); set(this.engF.frequency, 260 + near * 460); this._sirena(p, traffic, t, on); this._parlante(p, traffic, t, on);
  }

  /** Sirena continua: ulula según el tiempo y se apaga con la distancia. */
  _sirena(p, traffic, t, on) {
    let q = null, d = 170; for (const c of traffic.sirenas ?? []) { const k = Math.abs(c.s - p.s); if (k < d) { d = k; q = c; } }
    const g = q ? Math.pow(1 - d / 170, 2) * 0.075 * on : 0, amb = q?.esp.tipo === 'ambulancia', u = amb ? (t * 1.1) % 1 < 0.5 ? 0 : 1 : 0.5 - 0.5 * Math.cos(t * 2.1); this.sirG.gain.setTargetAtTime(g, t, 0.12); this.sir.frequency.setTargetAtTime((amb ? 700 + u * 260 : 620 + u * 760) * (q ? 1 - Math.max(-0.05, Math.min(0.05, (q.v - p.v) * 0.004 * Math.sign(q.s - p.s))) : 1), t, amb ? 0.02 : 0.05);
  }
  // ------------------------------------------------------------------ el auto con la música al palo
  /** Suena el tema del auto con parlantes más cercano: grave a lo lejos, claro al pasarlo. Los temas son propios (ver TEMAS). */
  _parlante(p, traffic, t, on) {
    if (!this.par) { const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(), s = c.createStereoPanner(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 300; f.connect(g).connect(s).connect(this.master); this.par = { g, f, s, n: 0, next: 0, c: null, globo: 0 }; }
    const P = this.par; let q = null, d = 85; for (const c of traffic.cars) { if (!c.veh.musica || !c.veh.group.visible || c.s < -1e5) continue; const k = Math.hypot(c.s - p.s, (c.lat - p.lat) * 1.5); if (k < d) { d = k; q = c; } }
    if (q !== P.c) { P.c = q; P.next = t + 0.05; P.n = 0; } const k = q ? 1 - d / 85 : 0; P.g.gain.setTargetAtTime(k * k * 0.85 * on, t, 0.15); P.f.frequency.setTargetAtTime(220 + k ** 3 * 5200, t, 0.15); if (!q) return; P.s.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, (q.lat - p.lat) * 0.14)), t, 0.1);
    if (P.next < t - 0.3) P.next = t; const T = TEMAS[q.veh.musica - 1], paso = 15 / T.bpm; while (P.next < t + 0.12) { this._paso(T, P.n, P.next, paso); if (T.bombo[P.n % 16] === 'x') q.veh.golpe = 1; P.next += paso; P.n++; }
    if ((P.globo -= 1 / 60) < 0 && d < 28 && q.s > p.s - 4) { P.globo = 9; this.onTema?.(q); }
  }
  _paso(T, n, t, paso) {
    const i = n % 16, c = Math.floor(n / 16) % T.bajo.length, nota = (m) => 440 * 2 ** ((m - 69) / 12), toca = (tipo, f0, f1, dur, vol) => { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = tipo; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g).connect(this.par.f); o.start(t); o.stop(t + dur + 0.02); };
    const ruido = (f, dur, vol) => { const s = this.ctx.createBufferSource(), b = this.ctx.createBiquadFilter(), g = this.ctx.createGain(); s.buffer = this.noise; b.type = 'highpass'; b.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(b).connect(g).connect(this.par.f); s.start(t, Math.random()); s.stop(t + dur + 0.02); };
    if (T.bombo[i] === 'x') toca('sine', 130, 42, 0.2, 0.75); if (T.caja[i] === 'x') { ruido(1400, 0.13, 0.32); toca('triangle', 240, 150, 0.08, 0.22); } if (T.guira[i] !== '.') ruido(6200, T.guira[i] === 'X' ? 0.08 : 0.03, T.guira[i] === 'X' ? 0.13 : 0.07);
    const b = T.bajo[c][i]; if (b) toca('triangle', nota(b), nota(b), paso * 2.6, 0.5); const m = T.mel[c % T.mel.length][i]; if (m) { toca(T.voz, nota(m), nota(m), paso * 1.9, 0.085); toca(T.voz, nota(m) * 1.006, nota(m) * 1.006, paso * 1.9, 0.06); }
  }
  tacho(k = 1) { if (k <= 0) return; this.tone('sine', 120, 48, 0.4, 0.6 * k); this.tone('triangle', 310, 190, 0.28, 0.22 * k, 0.01); this.burst('bandpass', 520, 240, 0.35, 0.8 * k, 0, 4); this.burst('bandpass', 1900, 900, 0.2, 0.3 * k, 0.09, 6); }
  sirena() { [0, 0.16].forEach((d) => this.tone('sawtooth', 700, 1350, 0.15, 0.1, d)); }
  pozo() { this.tone('sine', 95, 38, 0.2, 0.55); this.burst('lowpass', 1100, 180, 0.18, 0.5); this.burst('bandpass', 2900, 1500, 0.1, 0.22, 0.05, 5); }
  silbato() { [0, 0.2].forEach((d) => { this.tone('square', 2350, 2500, 0.17, 0.06, d); this.tone('square', 2440, 2590, 0.17, 0.05, d); }); }

  _env(g, a, peak, dur) { const t = this.ctx.currentTime; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur); }
  burst(type, f0, f1, dur, peak, delay = 0, q = 0.8) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime + delay, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
  tone(type, f0, f1, dur, peak, delay = 0) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05); }
  hitch() { this.tone('square', 190, 60, 0.12, 0.2); this.burst('bandpass', 2600, 700, 0.16, 0.5, 0, 3); }
  whoosh() { this.burst('bandpass', 380, 2600, 0.5, 0.5, 0, 1.3); }
  trick(n) { this.burst('bandpass', 500 + n * 90, 1900 + n * 160, 0.24, 0.3, 0, 1.6); this.tone('triangle', 330 * Math.pow(1.122, Math.min(n, 12)), 440 * Math.pow(1.122, Math.min(n, 12)), 0.1, 0.09); }
  perfect() { [523, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.13, i * 0.05)); }
  fury() { this.tone('sawtooth', 110, 440, 0.55, 0.16); [440, 554, 659, 880].forEach((f, i) => this.tone('square', f, f, 0.16, 0.06, 0.25 + i * 0.07)); }
  jump() { this.burst('bandpass', 1500, 500, 0.12, 0.4); }
  land(v, w) { this.tone('sine', 120, 45, 0.16, 0.3 + v * 0.03); this.burst(w > 0.3 ? 'highpass' : 'bandpass', w > 0.3 ? 1400 : 800, 500, 0.24, 0.35 + w * 0.3); }
  crash() { this.tone('sine', 150, 32, 0.45, 0.7); this.burst('lowpass', 3400, 200, 0.6, 0.9); this.burst('bandpass', 3800, 1300, 0.35, 0.4, 0.06, 5); }
  punch(hit) { this.burst('bandpass', 900, 2200, 0.1, 0.25); if (hit) { this.tone('sine', 170, 55, 0.14, 0.6, 0.08); this.burst('lowpass', 1600, 300, 0.12, 0.6, 0.08); } }
  pickup() { [660, 880, 1320].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.16, i * 0.06)); }
  beep(hi) { this.tone('square', hi ? 1040 : 520, hi ? 1040 : 520, hi ? 0.4 : 0.14, 0.12); }
  scare() { const f = 230 + Math.random() * 190; this.tone('sawtooth', f, f * 1.7, 0.16, 0.1); this.tone('sawtooth', f * 1.7, f * 1.2, 0.2, 0.09, 0.14); }
  honk() { [392, 494].forEach((f) => this.tone('sawtooth', f, f * 0.995, 0.42, 0.09)); }
  scrape() { this.burst('bandpass', 3600, 2100, 0.28, 0.45, 0, 4); }
  thunder(delay) { this.burst('lowpass', 420, 60, 2.8, 0.9, delay); this.burst('lowpass', 1500, 130, 0.5, 0.35, delay); this.burst('lowpass', 160, 45, 4, 0.6, delay + 0.5); }
}
