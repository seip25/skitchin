import { clamp } from '../utils/math.js';
import { Music } from './Music.js';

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
    this.music = new Music(c, this.master); this.settings.watch('music', (v) => { this._mvol(); if (v > 0 && !this.music.ev && this.next !== undefined) this.song(this.next); else if (!v) this.music.stop(); });
    this.settings.watch('song', (v) => { if (v !== 'auto' && this.next !== undefined) this.song(+v); });
    setInterval(() => { if (c.state === 'running' && this.music.tick()) this.song(this._after()); }, 60);
    document.addEventListener('visibilitychange', () => (document.hidden ? c.suspend() : c.resume())); // nada de música con el teléfono en el bolsillo
  }
  _vol() { this.master?.gain.setTargetAtTime(this.muted ? 0 : this.settings.get('volume') * 0.8, this.ctx.currentTime, 0.05); }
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
    let best = null, d = 60; for (const c of traffic.cars) { const q = Math.hypot(c.s - p.s, (c.lat - p.lat) * 2); if (q < d) { d = q; best = c; } }
    const near = best ? clamp(1 - d / 32) : 0, rev = best ? 0.7 + (best.v % 11) / 11 * 0.7 + best.v * 0.018 : 1; set(this.engG.gain, near * near * 0.13 * on); this.eng.forEach((e) => set(e.o.frequency, e.f * rev)); set(this.engF.frequency, 260 + near * 460);
  }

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
