/*
 * Charla de la sala. El micrófono se baja a 16 kHz, se comprime a 4 bits por muestra (ADPCM, 8 KB por segundo) y viaja por el mismo WebSocket en
 * paquetes de 40 ms; el servidor lo reparte y no lo guarda. Se habla apretando un botón o solo, cuando detecta la voz.
 */
const TONO = 16000, TROZO = 640, TIPO = 2; // muestras por segundo, muestras por paquete, primer byte del paquete
const PASOS = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const SALTO = [-1, -1, -1, -1, 2, 4, 6, 8];
const paso = (e, c) => { const q = PASOS[e.i]; let d = q >> 3; if (c & 4) d += q; if (c & 2) d += q >> 1; if (c & 1) d += q >> 2; e.p = Math.max(-32768, Math.min(32767, e.p + (c & 8 ? -d : d))); e.i = Math.max(0, Math.min(88, e.i + SALTO[c & 7])); };

/** x: TROZO muestras de -1 a 1; e: { p, i }, memoria del que habla. Cada paquete lleva con qué arrancar: si se pierde uno, el siguiente suena igual. */
export function comprime(x, e) {
  const b = new Uint8Array(7 + x.length / 2); b[0] = TIPO; b[4] = e.p & 255; b[5] = (e.p >> 8) & 255; b[6] = e.i;
  for (let k = 0; k < x.length; k++) { let d = Math.round(Math.max(-1, Math.min(1, x[k])) * 32767) - e.p, c = 0, q = PASOS[e.i]; if (d < 0) { c = 8; d = -d; } if (d >= q) { c |= 4; d -= q; } q >>= 1; if (d >= q) { c |= 2; d -= q; } q >>= 1; if (d >= q) c |= 1; paso(e, c); b[7 + (k >> 1)] |= k & 1 ? c << 4 : c; }
  return b;
}
export function descomprime(b) {
  const n = (b.length - 7) * 2, x = new Float32Array(n), e = { p: ((b[4] | (b[5] << 8)) << 16) >> 16, i: Math.min(88, b[6]) }; for (let k = 0; k < n; k++) { const v = b[7 + (k >> 1)]; paso(e, k & 1 ? v >> 4 : v & 15); x[k] = e.p / 32768; } return x;
}

const HILO = `
class Capta extends AudioWorkletProcessor {
  constructor() { super(); this.k = sampleRate / ${TONO}; this.w = this.a = this.n = this.i = 0; this.b = new Float32Array(${TROZO}); }
  process(e) { const x = e[0][0]; if (!x) return true; for (let j = 0; j < x.length; j++) { this.a += x[j]; this.n++; this.w++; if (this.w >= this.k) { this.w -= this.k; this.b[this.i++] = this.a / this.n; this.a = this.n = 0; if (this.i === ${TROZO}) { this.port.postMessage(this.b); this.i = 0; } } } return true; }
}
class Suena extends AudioWorkletProcessor { // una cola por persona: espera 120 ms antes de sonar para tapar los baches de la red
  constructor() { super(); this.v = new Map(); this.paso = ${TONO} / sampleRate; this.port.onmessage = ({ data: { id, x, g } }) => { let v = this.v.get(id); if (!v) this.v.set(id, (v = { b: new Float32Array(16384), w: 0, r: 0, on: false, t: 0, g: 1 })); v.g = g; v.t = currentTime; for (const m of x) v.b[v.w++ & 16383] = m; if (v.w - v.r > 8000) v.r = v.w - 2400; }; }
  process(_, o) {
    const y = o[0][0]; for (const v of this.v.values()) { const hay = v.w - v.r; if (!v.on) { if (hay < 2 || (hay < 1920 && currentTime - v.t < 0.15)) continue; v.on = true; }
      for (let j = 0; j < y.length; j++) { const i = Math.floor(v.r); if (i + 1 >= v.w) { v.on = false; break; } const f = v.r - i; y[j] += (v.b[i & 16383] * (1 - f) + v.b[(i + 1) & 16383] * f) * v.g; v.r += this.paso; } }
    return true;
  }
}
registerProcessor('capta', Capta); registerProcessor('suena', Suena);`;

export class Voz {
  /** manda(bytes): lo saca por la conexión. */
  constructor(manda) { this.manda = manda; this.modo = 'no'; this.vol = 1; this.mudos = new Set(); this.hasta = new Map(); this.e = { p: 0, i: 0 }; this.piso = 0.006; this.cola = 0; this.previos = []; this.nivel = 0; this.hablo = false; this.aprieta = false; }

  /** Prepara el sonido. Hay que llamarlo desde un toque o un clic: sin eso el navegador no deja sonar nada. */
  abre() {
    if (this.listo) { this.ctx.resume(); return this.listo; } const AC = window.AudioContext ?? window.webkitAudioContext; if (!AC) return (this.listo = Promise.resolve(false)); const c = this.ctx = new AC(); c.resume();
    return (this.listo = (async () => { const u = URL.createObjectURL(new Blob([HILO], { type: 'text/javascript' })); try { await c.audioWorklet.addModule(u); } catch { return false; } finally { URL.revokeObjectURL(u); }
      this.sal = new AudioWorkletNode(c, 'suena', { numberOfInputs: 0, outputChannelCount: [1] }); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 7200; this.gan = c.createGain(); this.gan.gain.value = this.vol; const k = c.createDynamicsCompressor(); this.sal.connect(f).connect(k).connect(this.gan).connect(c.destination); return true; })());
  }
  volumen(v) { this.vol = v; this.gan?.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  /** 'no' | 'pulsar' | 'auto'. Devuelve '' o por qué no se pudo. En 'no' se suelta el micrófono del todo. */
  async pone(modo) {
    if (modo === 'no') { this.modo = 'no'; this._suelta(); return ''; }
    if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador no deja usar el micrófono acá.'; const turno = (this.turno = (this.turno ?? 0) + 1); if (!(await this.abre())) return 'Este navegador no puede mandar voz.';
    if (!this.mic) {
      let m; try { m = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); } catch (e) { return e.name === 'NotFoundError' ? 'No encontré ningún micrófono.' : 'Falta el permiso del micrófono. Se da en el candado de la barra de direcciones.'; }
      if (turno !== this.turno || this.mic) { m.getTracks().forEach((t) => t.stop()); if (turno !== this.turno) return ''; } else {
        this.mic = m; const c = this.ctx, f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 7000; this.ent = c.createMediaStreamSource(m); this.cap = new AudioWorkletNode(c, 'capta', { numberOfOutputs: 0 }); this.cap.port.onmessage = (x) => this._oye(x.data); this.ent.connect(f).connect(this.cap);
      }
    }
    this.modo = modo; return '';
  }
  _suelta() { this.turno = (this.turno ?? 0) + 1; this.mic?.getTracks().forEach((t) => t.stop()); this.ent?.disconnect(); if (this.cap) this.cap.port.onmessage = null; this.mic = this.ent = this.cap = null; this.hablo = false; this.nivel = 0; this.previos = []; }
  cierra() { this.modo = 'no'; this._suelta(); this.hasta.clear(); this.mudos.clear(); this.ctx?.suspend(); }

  /** Un trozo del micrófono: decide si es voz y lo manda. */
  _oye(x) {
    let q = 0; for (const v of x) q += v * v; const r = Math.sqrt(q / x.length); this.nivel = r; let va;
    if (document.hidden) va = false; // con el juego en segundo plano no se transmite nunca
    else if (this.modo === 'pulsar') { if (this.aprieta) this.cola = 5; va = this.aprieta || this.cola-- > 0; }
    else { const voz = r > Math.max(0.012, this.piso * 2.8); if (!voz || r < this.piso) this.piso += (r - this.piso) * (r < this.piso ? 0.2 : 0.02); if (voz) this.cola = 12; va = voz || this.cola-- > 0; }
    this.hablo = va; if (!va) { this.cola = 0; this.previos.push(x.slice()); if (this.previos.length > 3) this.previos.shift(); return; }
    if (this.modo === 'auto') for (const y of this.previos) this.manda(comprime(y, this.e)); this.previos = []; this.manda(comprime(x, this.e)); // lo de antes de detectarla, para no comerse la primera sílaba
  }
  /** Llegó voz de otra persona. */
  recibe(b) { if (b[0] !== TIPO || b.length < 8 || this.mudos.has(b[1])) return; this.hasta.set(b[1], performance.now() + 350); if (this.ctx?.state === 'suspended' && !document.hidden) this.ctx.resume(); const x = descomprime(b); this.sal?.port.postMessage({ id: b[1], x, g: 1.25 }, [x.buffer]); }
  habla(id) { return (this.hasta.get(id) ?? 0) > performance.now(); }
  get alguien() { const t = performance.now(); for (const h of this.hasta.values()) if (h > t) return true; return false; }
}
