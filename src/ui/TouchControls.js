import * as THREE from 'three';
import { relieve } from '../world/Relieve.js';

const $ = (id) => document.getElementById(id), _v = new THREE.Vector3();
const VISTA = 14, ESPERA = 2.4; // desde qué distancia se ofrece agarrar un auto (m) y cuánto dura el pedido si todavía no se llega (s)

/**
 * Los pulgares a los costados y el patinador libre en el medio. Izquierda y derecha son dos flechas a media altura; el impulso es automático (Input.autoPush).
 * Abajo: FRENAR (doblando a buena velocidad, derrapa) y TURBO de un lado, SALTAR y GOLPE del otro. AGARRAR aparece encima del auto que se puede agarrar:
 * con un toque alcanza, no hay que mantenerlo; enganchado, SALTAR pasa a ser SOLTAR.
 * En el aire las flechas giran, FRENAR es mortal, GOLPE es agarre y SALTAR hace una pirueta distinta cada vez.
 */
export class TouchControls {
  constructor(input) {
    this.input = input; this.el = $('touch'); this.main = $('tmain'); this.agarra = $('tgrab'); this.textos = new Map(); this.mode = 'ride'; this.dir = 0; this.t = 0; this.freno = false; this.pide = 0;
    for (const [id, d] of [['tizq', -1], ['tder', 1]]) this._toque($(id), () => { this.dir = d; this.t = 0; this._gira(0); }, () => { if (this.dir === d) { this.dir = $(d < 0 ? 'tder' : 'tizq').classList.contains('on') ? -d : 0; this.t = 0; this._gira(0); } });
    this._toque($('tbrake'), () => { if (this.mode === 'air') this.input.touchY = -1; else this.freno = true; this._frena(); }, () => { this.input.touchY = 0; this.freno = false; this._frena(); });
    this._boton(this.main, () => { if (this.mode === 'skitch') { this._suelta(); return []; } return [this.mode === 'air' ? 'star' : 'jump']; });
    this._boton($('tpunch'), () => ['punch']); this._boton($('tturbo'), () => ['turbo']);
    this._toque(this.agarra, () => { this.pide = ESPERA; this.input.press('hitch', 'agarre'); }, () => {});
    $('tpause').onclick = () => { input.press('pause', 'touch'); input.release('pause', 'touch'); };
    this.el.oncontextmenu = (e) => e.preventDefault();
  }
  _toque(el, baja, sube) {
    let id; const fin = (e) => { if (e && e.pointerId !== id) return; if (id === undefined) return; id = undefined; el.classList.remove('on'); sube(); }; (this.fines ??= []).push(() => fin());
    el.onpointerdown = (e) => { e.preventDefault(); if (id !== undefined) fin(); id = e.pointerId; el.setPointerCapture(e.pointerId); el.classList.add('on'); baja(); };
    el.onpointerup = el.onpointercancel = el.onlostpointercapture = fin;
  }
  _boton(el, teclas) { let van = []; this._toque(el, () => { van = teclas(); van.forEach((k) => this.input.press(k, 'touch')); }, () => { van.forEach((k) => this.input.release(k, 'touch')); van = []; }); }
  _tiene(k, on) { if (on === this.input.holdBy(k, 'freno')) return; if (on) this.input.press(k, 'freno'); else this.input.release(k, 'freno'); }
  /** Un toque corto corrige apenas; mantener la flecha dobla a fondo. */
  _gira(dt) { this.t += dt; this.input.touchAxis = this.dir * Math.min(1, 0.5 + this.t * 2.2); }
  _frena() { const cruza = this.freno && this.dir !== 0 && this.mode !== 'air' && this.v > 8; this._tiene('drift', cruza); this._tiene('brake', this.freno && !cruza); }
  _suelta() { this.pide = 0; this.input.release('hitch', 'agarre'); }

  show(on) { this.el.hidden = !on; this.fines.forEach((f) => f()); this._suelta(); this.dir = 0; this._gira(0); }
  _texto(el, t) { if (this.textos.get(el) !== t) { this.textos.set(el, t); el.textContent = t; } }

  /** Lo llama Game en cada paso: adapta los botones a la situación. */
  update(p, g, dt = 1 / 60) {
    const antes = this.mode; this.mode = p.mode; this.v = p.v; if (this.dir) this._gira(dt); if (this.freno) this._frena();
    if (this.pide && p.mode !== 'skitch') { this.pide -= dt; if (antes === 'skitch' || p.mode === 'crash' || this.pide <= 0) this._suelta(); }
    const aire = p.mode === 'air', col = p.mode === 'skitch', n = p.items.turbo; this._texto(this.main, col ? 'SOLTAR' : aire ? 'TRUCO' : 'SALTAR'); this.main.classList.toggle('hot', col);
    this._texto($('tpunch'), aire ? 'AGARRE' : 'GOLPE'); this._texto($('tbrake'), aire ? 'MORTAL' : 'FRENAR'); $('tturbo').classList.toggle('off', !n); this._texto($('tturbo'), n > 1 ? `TURBO\n×${n}` : 'TURBO');
    this._ofrece(p, g);
  }
  /** AGARRAR va sobre el auto más cercano de los que se pueden agarrar, sin meterse abajo de los otros botones. */
  _ofrece(p, g) {
    let c = p.mode === 'ride' || p.mode === 'drift' || p.mode === 'air' ? p.target : null;
    if (!c && (p.mode === 'ride' || p.mode === 'drift')) { let m = VISTA; for (const o of g.traffic.cars) { if (o.dir < 0 || o.v < 5 || o.stopping) continue; const d = o.s - o.L / 2 - p.s; if (d > -1 && d < m && Math.abs(o.lat - p.lat) < o.W / 2 + 2.4) { m = d; c = o; } } }
    this.agarra.classList.toggle('off', !c); if (!c) return; this.agarra.classList.toggle('hot', c === p.target || this.pide > 0);
    g.path.toWorld(c.s - c.L * 0.3, c.lat, Math.min(c.veh?.height ?? 1.5, 2.2), _v); _v.y += relieve.dy(_v.x, _v.z); _v.project(g.camera); if (_v.z > 1) return;
    const w = innerWidth, h = innerHeight, x = Math.max(w * 0.24, Math.min(w * 0.76, (_v.x * 0.5 + 0.5) * w)), y = Math.max(h * 0.3, Math.min(h * 0.62, (0.5 - _v.y * 0.5) * h - 26)); this.agarra.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
  }
}
