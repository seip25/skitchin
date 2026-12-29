/** Conexión con el servidor de salas (server/index.js): reloj compartido, reconexión sola y vuelta al lugar que tenías. */
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const SERVIDOR = LOCAL ? new URLSearchParams(location.search).get('ws') ?? `ws://${location.hostname}:3007/skitch` : 'wss://vps-5161722-x.dattaweb.com/skitch';
const ESPERAS = [300, 800, 1500, 2500, 4000];

export class Conexion {
  /** alMensaje(objeto), alVoz(bytes), alEstado('abierta' | 'cortada' | 'perdida') */
  constructor({ alMensaje, alVoz, alEstado }) {
    Object.assign(this, { alMensaje, alVoz, alEstado, ws: null, lugar: null, dif: 0, ida: 0, muestras: [], n: 0 });
    const vuelve = () => { if (!document.hidden && this.lugar && !this.abierta) { this.n = 0; this._abre().catch(() => {}); } };
    document.addEventListener('visibilitychange', vuelve); addEventListener('online', vuelve);
  }
  get abierta() { return this.ws?.readyState === 1; }
  /** Hora del servidor en milisegundos. */
  ahora() { return Date.now() + this.dif; }

  /** Abre si hace falta. Se rechaza si el servidor no contesta. */
  conecta() { return this.abierta ? Promise.resolve() : (this.abriendo ??= this._abre().finally(() => (this.abriendo = null))); }
  _abre() {
    clearTimeout(this.reintento); if (this.ws && this.ws.readyState < 2) return this.promesa;
    return (this.promesa = new Promise((ok, mal) => {
      let ws; try { ws = new WebSocket(SERVIDOR); } catch (e) { return mal(e); } this.ws = ws; ws.binaryType = 'arraybuffer'; const tope = setTimeout(() => ws.close(), 8000);
      ws.onopen = () => { clearTimeout(tope); this.n = 0; this.muestras = []; this._pulso(); if (this.lugar) this.manda({ t: 'volver', ...this.lugar, corriendo: !!this.corriendo }); this.alEstado('abierta'); ok(); };
      ws.onmessage = (e) => { if (typeof e.data !== 'string') return this.alVoz(new Uint8Array(e.data)); const m = JSON.parse(e.data); if (m.t === 'pong') this._pong(m); else this.alMensaje(m); };
      ws.onclose = (e) => { clearTimeout(tope); clearTimeout(this.reloj); if (this.ws !== ws) return; this.ws = null; mal(new Error('sin conexión')); this._corte(e.code); };
    }));
  }
  _corte(codigo) {
    if (!this.lugar) return; if (codigo === 4001) { this.lugar = null; return this.alEstado('perdida'); } this.alEstado('cortada');
    if (document.hidden && this.n > 3) return; // al volver a la pantalla se intenta de nuevo
    if (this.n > 14) { this.lugar = null; return this.alEstado('perdida'); } this.reintento = setTimeout(() => this._abre().catch(() => {}), ESPERAS[Math.min(this.n++, ESPERAS.length - 1)]);
  }
  cierra() { this.lugar = null; clearTimeout(this.reintento); this.ws?.close(); }

  manda(o) { if (this.abierta) this.ws.send(o instanceof Uint8Array ? o : JSON.stringify(o)); }
  /** Con la línea trabada no se encolan posiciones ni voz: llegarían viejas. */
  get libre() { return this.abierta && this.ws.bufferedAmount < 24000; }

  _pulso() { this.manda({ t: 'ping', c: performance.now() }); this.reloj = setTimeout(() => this._pulso(), this.muestras.length < 5 ? 250 : 5000); }
  /** De las últimas idas y vueltas vale la más rápida: es la que menos error mete en la hora. */
  _pong(m) { const ida = performance.now() - m.c; this.muestras.push({ ida, dif: m.s + ida / 2 - Date.now() }); if (this.muestras.length > 10) this.muestras.shift(); const b = this.muestras.reduce((a, x) => (x.ida < a.ida ? x : a)); this.dif = b.dif; this.ida = Math.round(ida); }
}
