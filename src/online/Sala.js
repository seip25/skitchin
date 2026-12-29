import { STAGES } from '../config.js';
import { RIDES } from '../entities/Rider.js';
import { hourNow, rollSky } from '../world/Atmosphere.js';
import { HOUR_LABEL, SKY_LABEL } from '../ui/SettingsPanel.js';
import { Conexion } from './Conexion.js';
import { Red } from './Red.js';
import { Voz } from './Voz.js';

const $ = (id) => document.getElementById(id), GUARDA = 'skitch.sala', NOMBRE = 'skitch.nombre';
const lee = (almacen, k) => { try { return JSON.parse(almacen.getItem(k)); } catch { return null; } }, guarda = (almacen, k, v) => { try { if (v === null) almacen.removeItem(k); else almacen.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento: no se recuerda */ } };
const reloj = (t) => (t === null ? 'no llegó' : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`);
const el = (tag, clase, texto) => { const e = document.createElement(tag); if (clase) e.className = clase; if (texto !== undefined) e.textContent = texto; return e; };

/** Jugar en línea: crear o entrar a una sala, invitar, charlar, largar y ver los resultados. La carrera en sí está en Red.js. */
export class Sala {
  constructor(game) {
    this.g = game; this.sala = null; this.yo = -1; this.vista = 'entrada'; this.t = 0; this.caja = $('online');
    this.con = new Conexion({ alMensaje: (m) => this[`_${m.t}`]?.(m), alVoz: (b) => this.voz.recibe(b), alEstado: (e) => this._estado(e) });
    this.red = new Red(game, this.con); this.voz = new Voz((b) => { if (this.con.libre) this.con.manda(b); }); this.red.habla = (id) => this.voz.habla(id); this._ui();
    addEventListener('hashchange', () => this._invitacion()); document.addEventListener('visibilitychange', () => { if (this.red.on) this.con.manda({ t: 'yo', oculto: document.hidden }); });
  }
  get id() { return this.sala?.id ?? null; }
  get abierta() { return !this.caja.hidden; }
  get mando() { return this.sala?.manda === this.yo; }

  // ------------------------------------------------------------------ pantalla
  _ui() {
    const opciones = (id, l) => { for (const [v, t] of l) $(id).add(new Option(t, v)); };
    opciones('onetapa', STAGES.map((s, i) => [i, s.name])); opciones('onhora', Object.entries(HOUR_LABEL)); opciones('onclima', Object.entries(SKY_LABEL)); opciones('onrivales', [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n, n ? `${n} de la máquina` : 'Sólo nosotros'])); opciones('onride', ['inline', 'scooter', 'eskate', 'moto'].map((k) => [k, RIDES[k].short]));
    $('onnombre').value = lee(localStorage, NOMBRE) ?? ''; $('onclave').value = String(1000 + Math.floor(Math.random() * 9000));
    $('jugaronline').onclick = () => this.abre(); $('onvolver').onclick = () => this.cierra(); $('onseguir').onclick = () => this.muestra(null); $('onsalir').onclick = () => this.sale(); $('onlargar').onclick = () => this.con.manda({ t: 'largar' });
    $('oncrear').onsubmit = (e) => { e.preventDefault(); this._pide({ t: 'crear', clave: $('onclave').value, ajustes: this._deAca() }); };
    $('onentrar').onsubmit = (e) => { e.preventDefault(); const c = $('oncodigo').value.trim(); if (!c) return this.dice('Escribí el código de la sala.'); this._pide({ t: 'entrar', sala: c, clave: $('onclave2').value }); };
    $('oncopiar').onclick = async () => { try { await navigator.clipboard.writeText(this.enlace); this.dice('Link copiado.'); } catch { this.dice(this.enlace); } };
    for (const id of ['onetapa', 'onhora', 'onclima', 'onrivales']) $(id).onchange = () => { this.con.manda({ t: 'ajustes', ajustes: { etapa: +$('onetapa').value, hora: $('onhora').value, clima: $('onclima').value, rivales: +$('onrivales').value } }); $(id).blur(); };
    $('onride').onchange = () => { this.g.player.setRide($('onride').value); this.con.manda({ t: 'yo', vehiculo: $('onride').value }); $('onride').blur(); };
    for (const b of $('onvozmodo').children) b.onclick = () => this._voz(b.dataset.k); $('onvozvol').oninput = () => this.voz.volumen(+$('onvozvol').value);
    const h = $('hablar'), suelta = () => this.g.input.release('voz', 'touch'); h.onpointerdown = (e) => { e.preventDefault(); h.setPointerCapture(e.pointerId); this.g.input.press('voz', 'touch'); }; h.onpointerup = h.onpointercancel = h.onlostpointercapture = suelta; h.oncontextmenu = (e) => e.preventDefault();
  }
  dice(t) { $('onmsj').textContent = t; }
  aviso(t) { $('onaviso').textContent = t; $('onaviso').hidden = !t; }
  /** vista: 'entrada' | 'sala' | 'pausa' | 'llegada', o null para cerrar el panel y seguir corriendo. */
  muestra(vista) {
    this.caja.hidden = !vista; if (!vista) return document.activeElement?.blur(); this.vista = vista; this.caja.dataset.vista = vista; for (const e of this.caja.querySelectorAll('[data-ve]')) e.hidden = !e.dataset.ve.split(' ').includes(vista);
    $('ontitulo').textContent = { entrada: 'JUGAR EN LÍNEA', sala: 'SALA', pausa: 'LA CARRERA SIGUE', llegada: 'LLEGADAS' }[vista]; $('menu').hidden = true; this._pinta();
  }
  abre() { this.dice(''); this.muestra(this.sala ? 'sala' : 'entrada'); $(this.sala ? 'onlargar' : $('onnombre').value ? 'oncodigo' : 'onnombre').focus({ preventScroll: true }); }
  cierra() { this.caja.hidden = true; $('menu').hidden = false; $('play').focus(); }
  /** Botón de pausa durante una carrera en línea: no frena nada, sólo abre o cierra el panel. */
  pausa() { this.muestra(this.abierta ? null : 'pausa'); }
  get enlace() { return `${location.origin}${location.pathname}#${new URLSearchParams({ sala: this.sala.id, ...(this.sala.clave && { clave: this.sala.clave }) })}`; } // detrás del #: el navegador no se lo manda a ningún servidor

  _pinta() {
    const S = this.sala; $('hablar').hidden = !(S && this.g.coarse && this.voz.modo === 'pulsar'); if (!S) return; const m = this.mando, corre = S.estado !== 'sala';
    $('oncod').textContent = S.id; $('onpass').textContent = S.clave || 'sin contraseña'; $('onwhats').href = `https://wa.me/?text=${encodeURIComponent(`¡Corré conmigo en Skitch Storm!\nSala: ${S.id}${S.clave ? `\nContraseña: ${S.clave}` : ''}\nEntrá directo: ${this.enlace}`)}`;
    for (const [id, k] of [['onetapa', 'etapa'], ['onhora', 'hora'], ['onclima', 'clima'], ['onrivales', 'rivales']]) { $(id).value = S.ajustes[k]; $(id).disabled = !m || corre; } $('onride').disabled = corre;
    const L = $('onlargar'), jefe = S.gente.find((q) => q.id === S.manda)?.nombre ?? ''; if (this.vista === 'sala') L.hidden = false; L.disabled = !m || corre; L.textContent = corre ? 'ESTÁN CORRIENDO…' : m ? 'LARGAR' : `ESPERANDO A ${jefe}`;
    $('ongente').replaceChildren(...S.gente.map((q) => {
      const li = el('li', q.aca ? '' : 'fuera'), punto = el('i'); punto.style.background = `#${this.g.rivals.todos[q.id].rider.tint.toString(16).padStart(6, '0')}`; li.dataset.id = q.id; li.append(punto, el('b', '', q.nombre), el('span', '', [q.id === this.yo && 'vos', q.id === S.manda && 'da la largada', q.aca ? RIDES[q.vehiculo].short.toLowerCase() : 'volviendo…', q.voz && 'con micrófono'].filter(Boolean).join(' · ')));
      if (q.id !== this.yo) { const b = el('button', '', this.voz.mudos.has(q.id) ? 'ESCUCHAR' : 'SILENCIAR'); b.type = 'button'; b.onclick = () => { if (!this.voz.mudos.delete(q.id)) this.voz.mudos.add(q.id); this._pinta(); }; li.append(b); if (m && !corre) { const x = el('button', '', 'SACAR'); x.type = 'button'; x.onclick = () => this.con.manda({ t: 'echar', id: q.id }); li.append(x); } } return li;
    }));
    const T = corre ? S.gente.filter((q) => q.corre).sort((a, b) => (a.tiempo ?? 1e9) - (b.tiempo ?? 1e9)) : S.tabla, tabla = $('ontabla'); tabla.replaceChildren(); if ((this.vista === 'llegada' || (this.vista === 'sala' && !corre)) && T) T.forEach((q, i) => { const tr = el('tr', q.id === this.yo ? 'yo' : ''); tr.append(el('td', '', q.tiempo === null ? '–' : `${i + 1}º`), el('td', '', q.nombre), el('td', '', corre && q.tiempo === null ? 'corriendo…' : reloj(q.tiempo)), el('td', '', q.tiempo === null ? '' : `${q.puntos} pts`)); tabla.append(tr); });
    for (const b of $('onvozmodo').children) b.setAttribute('aria-pressed', b.dataset.k === this.voz.modo);
  }

  // ------------------------------------------------------------------ entrar y salir
  _deAca() { const s = this.g.settings, h = s.get('hour'), k = s.get('sky'); return { etapa: this.g.stageIndex, hora: h === 'auto' ? hourNow() : h, clima: k === 'auto' ? rollSky() : k, rivales: 4 }; }
  async _pide(m) {
    if (this.pidiendo) return; const nombre = $('onnombre').value.trim(); if (!nombre) { this.dice('Escribí tu nombre.'); return $('onnombre').focus(); } guarda(localStorage, NOMBRE, nombre); this.g.audio.start(); this.voz.abre(); // aprovecha el toque para habilitar el sonido
    this.pidiendo = true; this.dice('Conectando…'); try { await this.con.conecta(); this.con.manda({ ...m, nombre, vehiculo: this.g.player.rider.kind }); } catch { this.dice('No pude conectarme al servidor de salas. Probá de nuevo en un rato.'); } finally { this.pidiendo = false; }
  }
  /** Llegó por un link de invitación: deja el código y la contraseña puestos. */
  _invitacion() {
    const q = new URLSearchParams(location.hash.slice(1)), c = q.get('sala'); if (!c) return false; history.replaceState(null, '', location.pathname + location.search); if (this.sala) return false;
    $('oncodigo').value = c.slice(0, 8).toUpperCase(); $('onclave2').value = (q.get('clave') ?? '').slice(0, 16); this.caja.classList.add('invitado'); this.muestra('entrada'); this.dice(`Te invitaron a la sala ${$('oncodigo').value}. Poné tu nombre y entrá.`); $('onnombre').focus({ preventScroll: true }); return true;
  }
  /** Al terminar de cargar la página. */
  arranca() {
    if (this._invitacion()) return; const v = lee(sessionStorage, GUARDA); if (!v?.sala) return; this.con.lugar = v; this.aviso('Volviendo a la sala…'); this.con.conecta().catch(() => {}); // se recargó la página
    addEventListener('pointerdown', () => { this.g.audio.start(); this.voz.abre(); }, { once: true });
  }
  sale(msj = '') {
    this.con.manda({ t: 'salir' }); this.con.cierra(); guarda(sessionStorage, GUARDA, null); this.voz.cierra(); this.g.audio.baja(false); this.sala = null; this.yo = -1; this.aviso(''); $('hablan').textContent = ''; $('hablar').hidden = true; clearTimeout(this.reloj); this.caja.classList.remove('invitado');
    this.red.desarma(); this.con.corriendo = false; this.g.fija = null; this._alMenu(); if (msj) { this.muestra('entrada'); this.dice(msj); } else this.cierra();
  }
  _alMenu() { const g = this.g; g.state = 'menu'; $('hud').hidden = true; g.touch.show(false); g.load(g.stageIndex); }

  // ------------------------------------------------------------------ mensajes del servidor
  _estado(e) { if (e === 'cortada') this.aviso('Se cortó la conexión. Volviendo…'); else if (e === 'abierta') this.aviso(''); else if (this.sala) this.sale('Se perdió la conexión con la sala.'); else { guarda(sessionStorage, GUARDA, null); this.aviso(''); } }
  _error(m) { this.dice(m.msj); if (m.que === 'clave' && !this.sala) { this.caja.classList.remove('invitado'); $('onclave2').focus(); } if (m.que === 'sala') this.caja.classList.remove('invitado'); }
  _novolvio() { if (this.sala) this.sale('La sala ya se cerró.'); else { this.con.cierra(); guarda(sessionStorage, GUARDA, null); this.aviso(''); } }
  _echado() { this.sale('Te sacaron de la sala.'); }
  _unido(m) {
    this.yo = m.yo; this.con.lugar = { sala: m.sala.id, llave: m.llave }; guarda(sessionStorage, GUARDA, this.con.lugar); this.aviso(''); this.dice(''); const yo = m.sala.gente.find((q) => q.id === m.yo); if (yo && yo.vehiculo !== this.g.player.rider.kind) this.g.player.setRide(yo.vehiculo); $('onride').value = this.g.player.rider.kind;
    const corria = this.red.on; this._sala(m); if (this.voz.modo !== 'no') this.con.manda({ t: 'yo', voz: true }); if (corria && (m.sala.estado === 'sala' || !yo?.corre)) this._fin({ tabla: m.sala.tabla }); else if (corria) this.red.vuelve(); else this.muestra('sala');
  }
  _sala({ sala }) {
    const antes = this.sala; this.sala = sala; if (this.red.on) { if (this.red.manda !== this.mando) this.red.mando(this.mando); } else {
      const a = sala.ajustes, f = this.g.fija; if (!f || f.hour !== a.hora || f.sky !== a.clima || this.g.stageIndex !== a.etapa) { clearTimeout(this.reloj); this.reloj = setTimeout(() => { if (!this.sala || this.red.on) return; this._mundo(this.sala.ajustes); this.g.load(this.g.stageIndex); }, antes ? 350 : 0); }
    } if (antes) for (const q of sala.gente) if (!antes.gente.some((x) => x.id === q.id)) this._cuenta(`Entró ${q.nombre}`); this._pinta();
  }
  _cuenta(t) { if (this.red.on) this.g.hud.toast(t.toUpperCase(), 0, 1); else this.dice(t); }
  _sefue(m) { this.voz.mudos.delete(m.id); this._cuenta(`Se fue ${m.nombre}`); }
  _mundo(a) { this.g.fija = { hour: a.hora, sky: a.clima }; this.g.stageIndex = a.etapa; }
  _carga(m) {
    clearTimeout(this.reloj); if (!m.corren.some((q) => q.id === this.yo)) return; this._mundo(m.ajustes); this.red.desarma(); this.red.arma(m, this.yo, this.mando); this.con.corriendo = true; this.dice(''); this.muestra(null); this.g.audio.raceSong(); this.g.larga(); this.aviso('Esperando a los demás…'); this.con.manda({ t: 'cargado' });
  }
  _largada(m) { if (!this.red.on) return; this.red.en = m.en; this.aviso(''); }
  _e(m) { this.red.recibe(m); }
  _golpe(m) { this.red.golpeado(m); }
  _llego(m) { this.red.llegaron?.add(m.id); if (this.red.on && m.id !== this.yo) this.g.hud.toast(`LLEGÓ ${m.nombre}`, 0, 1); }
  /** Crucé la meta: a esperar al resto, viendo la carrera de fondo. */
  llegue() { this.reloj = setTimeout(() => { if (this.red.on) this.muestra('llegada'); }, 2600); }
  _fin(m) { if (this.sala) this.sala.tabla = m.tabla; this.con.corriendo = false; this.aviso(''); if (!this.red.on) return this._pinta(); clearTimeout(this.reloj); this.red.desarma(); this._alMenu(); this.muestra('sala'); }

  // ------------------------------------------------------------------ voz
  async _voz(k) {
    this.dice(k === 'no' ? '' : 'Pidiendo el micrófono…'); const mal = await this.voz.pone(k); this.dice(mal || (k === 'pulsar' ? (this.g.coarse ? 'Mantené apretado HABLAR para que te escuchen.' : 'Mantené apretada la T para que te escuchen.') : k === 'auto' ? 'Te escuchan cuando hablás. Con auriculares anda mejor.' : ''));
    this.con.manda({ t: 'yo', voz: this.voz.modo !== 'no' }); this._pinta();
  }
  update(dt) {
    if (!this.sala) return; this.voz.aprieta = this.g.input.hold('voz'); if ((this.t -= dt) > 0) return; this.t = 0.12;
    const V = this.voz, quien = this.sala.gente.filter((q) => (q.id === this.yo ? V.hablo : V.habla(q.id))); this.g.audio.baja(quien.some((q) => q.id !== this.yo));
    const t = quien.map((q) => (q.id === this.yo ? 'VOS' : q.nombre)).join(' · '), h = $('hablan'); if (h.textContent !== t) h.textContent = t; $('hablar').classList.toggle('hot', V.hablo); if (this.abierta) for (const li of $('ongente').children) li.classList.toggle('habla', quien.some((q) => String(q.id) === li.dataset.id));
  }
}
