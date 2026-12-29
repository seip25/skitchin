// Elige los gráficos según el equipo: mira la placa de video y si es celular, y después corrige con lo que rinde de verdad.
// Todo se resuelve en el navegador: no se manda ningún dato a ningún lado.
import { PRESET_NAMES } from './Settings.js';

const CLAVE = 'skitch.graficos', SEMANA = 7 * 864e5;
const num = (s, re) => +(re.exec(s)?.[1] ?? 0);

/** Nombre de la placa sin el envoltorio de ANGLE ni los códigos del controlador. */
export function limpia(crudo) {
  const s = /^ANGLE \([^,]*, (.*)\)/.exec(crudo)?.[1] ?? crudo;
  return s.replace(/^ANGLE Metal Renderer: /, '').replace(/^Vulkan [\d.]+ \(/, '').replace(/\(0x[0-9a-f]+\)/gi, '').replace(/\((R|TM)\)/gi, '').replace(/,? ?(Direct3D|D3D|OpenGL|Vulkan|vs_\d|Unspecified).*$/i, '').replace(/ ?\),.*$/, '').replace(/\s+/g, ' ').trim() || 'desconocida';
}

/** Nivel de arranque para una placa. Ante la duda, uno intermedio: si no alcanza, el juego baja solo. */
export function nivel(gpu, { movil = false, nucleos = 8, memoria = 8 } = {}) {
  const g = gpu.toLowerCase(); let n;
  if (/swiftshader|llvmpipe|softpipe|basic render|software/.test(g)) return 'baja'; // sin placa: dibuja el procesador
  if (movil) { // la serie 8 de Adreno arranca de nuevo por abajo: un 810 rinde menos que un 740
    const a = num(g, /adreno (\d{3})/), m = num(g, /mali-g(\d{2,3})/); if (/powervr/.test(g)) return 'baja'; if (/immortalis|xclipse 9|apple/.test(g) || a >= 825 || (a >= 740 && a < 800) || m >= 710) return 'alta';
    return a >= 800 || a >= 710 || (a >= 640 && a < 700) || m >= 610 || (m >= 76 && m < 100) || !(a || m) ? 'media' : 'baja';
  }
  if ((n = num(g, /rtx (?:a|pro )?(\d{4})/))) n = n >= 3000 && n % 100 >= 70 ? 'ultra' : 'alta';
  else if ((n = num(g, /gtx (\d{3,4})/))) n = n >= 1060 || n === 970 || n === 980 ? 'alta' : n >= 950 ? 'media' : 'baja';
  else if (/geforce (gt|mx|\d)|quadro|nvs/.test(g)) n = 'baja';
  else if ((n = num(g, /rx (\d{4})/))) n = n >= 6000 && n % 1000 >= 700 ? 'ultra' : n % 1000 >= 600 ? 'alta' : 'media';
  else if ((n = num(g, /rx (\d{3})\b/))) n = n % 100 >= 70 ? 'alta' : 'media';
  else if (/vega (56|64)|radeon vii|r9/.test(g)) n = 'alta';
  else if (/radeon.* [6-8][4-9]0m/.test(g)) n = 'media';
  else if (/radeon|amd/.test(g)) n = 'baja'; // integradas
  else if (/arc.* [ab][57]\d0/.test(g)) n = 'alta';
  else if (/arc/.test(g)) n = 'media';
  else if (/intel|iris|uhd/.test(g)) n = 'baja';
  else if (/apple m\d+ (pro|max|ultra)|apple m([3-9]|\d\d)/.test(g)) n = 'alta';
  else n = 'media'; // Mac sin más datos, o el navegador no dice cuál es
  const tope = nucleos <= 2 ? 0 : nucleos <= 4 || memoria <= 4 ? 1 : 3;
  return PRESET_NAMES[Math.min(tope, PRESET_NAMES.indexOf(n))];
}

/** Celular o tablet. El iPad se presenta como Mac, pero tiene pantalla táctil. */
export const esMovil = (nav = navigator) => nav.userAgentData?.mobile ?? (/android|iphone|ipad|ipod|mobile/i.test(nav.userAgent) || (/macintosh/i.test(nav.userAgent) && nav.maxTouchPoints > 1));

export class Graficos {
  constructor(settings, gl, forzado) {
    this.settings = settings; const ext = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = limpia(String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER)));
    this.movil = esMovil() || matchMedia('(pointer: coarse)').matches; this.detectado = nivel(this.gpu, { movil: this.movil, nucleos: navigator.hardwareConcurrency, memoria: navigator.deviceMemory });
    this.oyentes = []; this._reinicia(); let g = {}; try { g = JSON.parse(localStorage.getItem(CLAVE)) ?? {}; } catch { /* sin almacenamiento: arranca de cero */ }
    if (PRESET_NAMES.includes(forzado)) this._pone(forzado, forzado);
    else if (PRESET_NAMES.includes(g.modo)) this._pone(g.modo, g.modo);
    else this._pone('auto', g.gpu === this.gpu && (!this.movil || g.v === 2) && Date.now() - g.t < SEMANA && PRESET_NAMES.includes(g.nivel) ? g.nivel : this.detectado); // lo que aprendió en esta misma placa
    settings.watch('*', (k) => { if (!this.aplicando && this.claves.has(k)) { this.modo = 'mano'; this._avisa(); } }); // tocó un ajuste suelto: manda el jugador
  }
  _reinicia() { this.mal = 0; this.antes = 0; this.probado = false; }
  _pone(modo, cual) { this.modo = modo; this.nivel = cual; this.aplicando = true; this.claves = new Set(this.settings.preset(cual, this.movil)); this.aplicando = false; this._avisa(); }
  _avisa() { for (const f of this.oyentes) f(this); }
  _guarda(o) { try { localStorage.setItem(CLAVE, JSON.stringify(o)); } catch { /* modo privado */ } }
  observa(f) { this.oyentes.push(f); f(this); }

  /** El jugador elige: 'auto' o un nivel fijo. Queda guardado. */
  elegir(modo) { this._reinicia(); this._guarda({ modo }); this._pone(modo, modo === 'auto' ? this.detectado : modo); }

  /** Una vez por segundo en carrera. Si la resolución dinámica ya no alcanza, baja un nivel; si eso no ayudó, el límite no es la placa y vuelve. */
  medir(ms, dyn, piso = false) {
    if (this.modo !== 'auto' || this.probado) return null;
    this.mal = (this.movil ? ms > 27 && piso : ms > 21 && dyn < 0.6) ? this.mal + 1 : 0; if (this.mal < 4) return null; this.mal = 0; const i = PRESET_NAMES.indexOf(this.nivel);
    if (this.antes && ms > this.antes * 0.92) { this.probado = true; this._pone('auto', PRESET_NAMES[i + 1]); this._guarda({ modo: 'auto', gpu: this.gpu, nivel: this.nivel, v: 2, t: Date.now() }); return null; }
    if (i <= 0) { this.probado = true; return null; }
    this.antes = ms; this._pone('auto', PRESET_NAMES[i - 1]); this._guarda({ modo: 'auto', gpu: this.gpu, nivel: this.nivel, v: 2, t: Date.now() }); return this.nivel;
  }
}
