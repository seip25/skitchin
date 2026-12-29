import { PRESET_NAMES } from '../core/Settings.js';
import { SONGS } from '../core/Songs.js';

export const HOUR_LABEL = { amanecer: 'Amanecer', dia: 'Día', atardecer: 'Atardecer', noche: 'Noche' };
export const SKY_LABEL = { despejado: 'Despejado', nublado: 'Nublado', lluvia: 'Lluvia', tormenta: 'Tormenta' };

const ROWS = [
  ['hour', 'Hora', { auto: 'Según tu reloj', ...HOUR_LABEL }], ['sky', 'Clima', { auto: 'Sorpresa', ...SKY_LABEL }],
  ['shadows', 'Sombras', [[0, 'No'], [1024, '1K'], [2048, '2K'], [4096, '4K']]],
  ['ao', 'Oclusión (N8AO)', [[0, 'No'], [1, 'Baja'], [2, 'Media'], [3, 'Alta']]],
  ['reflections', 'Reflejos', [[0, 'IBL'], [0.35, 'Bajos'], [0.6, 'Medios'], [1, 'Altos']]],
  ['rain', 'Fuerza de la lluvia', [0, 1, 0.01]], ['puddles', 'Charcos', [0, 1, 0.01]], ['bloom', 'Bloom', [0, 2, 0.05]], ['lens', 'Gotas en el lente', [0, 1, 0.05]], ['scale', 'Resolución máx.', [0.5, 2, 0.05]], ['volume', 'Volumen', [0, 1, 0.05]],
  ['music', 'Música', [0, 1, 0.05]], ['song', 'Canción', { auto: 'Van pasando', ...Object.fromEntries(SONGS.map((s, i) => [i, s.name])) }],
  ['adaptive', 'Resolución dinámica (60 FPS)', 'bool'], ['smaa', 'Antialiasing SMAA', 'bool'], ['slowmo', 'Cámara lenta en rampas', 'bool'],
];

/** Barra de configuración en vivo (tecla H). */
export class SettingsPanel {
  constructor(settings, graficos) {
    const el = this.el = document.getElementById('settings'); el.innerHTML = '<header><h2>Ajustes</h2><output id="fps"></output></header>'; const sync = [];
    const pre = document.createElement('div'); pre.className = 'seg'; pre.role = 'group'; pre.ariaLabel = 'Gráficos'; for (const n of ['auto', ...PRESET_NAMES]) { const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.onclick = () => graficos.elegir(n); pre.append(b); }
    const pie = document.createElement('p'); pie.className = 'equipo'; el.append(pre, pie);
    graficos.observa((g) => { [...pre.children].forEach((b) => b.setAttribute('aria-pressed', b.textContent === g.modo)); pie.textContent = `${g.movil ? 'Celular' : 'PC'} · ${g.gpu} · ${g.modo === 'auto' ? `automático: ${g.nivel}` : g.modo === 'mano' ? 'a tu gusto' : `fijo: ${g.nivel}`}`; });
    for (const [key, label, def] of ROWS) {
      const row = document.createElement(Array.isArray(def[0]) ? 'div' : 'label'); row.className = 'row'; const name = document.createElement('span'); name.textContent = label; row.append(name);
      if (def === 'bool') { const i = document.createElement('input'); i.type = 'checkbox'; i.onchange = () => settings.set(key, i.checked); sync.push([key, (v) => (i.checked = v)]); row.append(i); }
      else if (!Array.isArray(def)) { const i = document.createElement('select'); for (const [v, t] of Object.entries(def)) i.add(new Option(t, v)); i.onchange = () => { settings.set(key, i.value); i.blur(); }; sync.push([key, (v) => (i.value = v)]); row.append(i); }
      else if (typeof def[0] === 'number') { const i = document.createElement('input'); i.type = 'range';[i.min, i.max, i.step] = def; i.oninput = () => settings.set(key, +i.value); sync.push([key, (v) => (i.value = v)]); row.append(i); }
      else { const g = document.createElement('div'); g.className = 'seg'; g.role = 'group'; g.ariaLabel = label; const bs = def.map(([v, t]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = () => settings.set(key, v); g.append(b); return [v, b]; }); sync.push([key, (v) => { const near = bs.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a)); bs.forEach((b) => b[1].setAttribute('aria-pressed', b === near)); }]); row.append(g); }
      el.append(row);
    }
    for (const [k, f] of sync) settings.watch(k, f);
    this.fps = el.querySelector('#fps');
  }
  toggle() { this.el.hidden = !this.el.hidden; }
  stats(fps, lienzo, info) { if (!this.el.hidden) this.fps.textContent = `${fps} FPS · ${lienzo.width}×${lienzo.height} · ${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris`; }
}
