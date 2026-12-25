const $ = (id) => document.getElementById(id);
const R = 58; // recorrido de la palanca en píxeles

/**
 * Dos pulgares y nada más. Izquierda: palanca flotante (aparece donde apoyas; hacia abajo frena, abajo y al costado derrapa).
 * Derecha: un botón grande que hace lo que toca en cada momento; GOLPE y TURBO sólo aparecen cuando sirven.
 * En el aire, deslizar la palanca elige la pirueta y el botón grande hace una distinta cada vez.
 * El impulso es automático (Input.autoPush).
 */
export class TouchControls {
  constructor(input) {
    this.input = input; this.el = $('touch'); this.stick = $('stick'); this.knob = $('knob'); this.main = $('tmain'); this.label = ''; this.mode = 'ride';
    const zone = $('steer');
    zone.onpointerdown = (e) => { if (this.id !== undefined) return; e.preventDefault(); this.id = e.pointerId; zone.setPointerCapture(e.pointerId); this.x = e.clientX; this.y = e.clientY; this.el.classList.add('used'); this.stick.style.transform = ''; const b = this.stick.getBoundingClientRect(); this.stick.style.transform = `translate(${e.clientX - b.left - b.width / 2}px, ${e.clientY - b.top - b.height / 2}px)`; this._move(0, 0); };
    zone.onpointermove = (e) => { if (e.pointerId === this.id) this._move(e.clientX - this.x, e.clientY - this.y); };
    zone.onpointerup = zone.onpointercancel = zone.onlostpointercapture = (e) => { if (e.pointerId === this.id) this._end(); };

    this._button(this.main, () => (this.mode === 'air' ? ['star'] : ['hitch', 'jump']));
    this._button($('tpunch'), () => ['punch']); this._button($('tturbo'), () => ['turbo']);
    $('tpause').onclick = () => { input.press('pause', 'touch'); input.release('pause', 'touch'); };
    this.el.oncontextmenu = (e) => e.preventDefault();
  }
  _button(el, keys) {
    let held = [];
    const off = () => { held.forEach((k) => this.input.release(k, 'touch')); held = []; };
    el.onpointerdown = (e) => { e.preventDefault(); off(); el.setPointerCapture(e.pointerId); held = keys(); held.forEach((k) => this.input.press(k, 'touch')); };
    el.onpointerup = el.onpointercancel = el.onlostpointercapture = off;
  }
  _hold(k, on) { if (on === this.input.holdBy(k, 'stick')) return; if (on) this.input.press(k, 'stick'); else this.input.release(k, 'stick'); }
  _move(dx, dy) {
    const x = Math.max(-1, Math.min(1, dx / R)), a = Math.abs(x), up = Math.max(-1, Math.min(1, dy / R)), y = Math.max(0, up);
    this.input.touchY = Math.abs(up) < 0.2 ? 0 : -up; // en el aire la palanca elige la pirueta
    this.input.touchAxis = a < 0.1 ? 0 : Math.sign(x) * Math.pow((a - 0.1) / 0.9, 1.25); // zona muerta y curva suave en el centro
    const down = y > (this.down ? 0.5 : 0.75), side = a > 0.45; this.down = down;
    this._hold('drift', down && side); this._hold('brake', down && !side);
    this.knob.style.transform = `translate(${x * R * 0.7}px, ${up * R * 0.7}px)`;
  }
  _end() { this.id = undefined; this._move(0, 0); this.stick.style.transform = ''; }

  show(on) { this.el.hidden = !on; if (!on) this._end(); else this.el.classList.remove('used'); }
  /** Lo llama Game en cada paso: adapta los botones a la situación. */
  update(p, foe) {
    this.mode = p.mode; const l = p.mode === 'skitch' ? 'SOLTAR' : p.mode === 'air' ? 'TRUCO' : p.target ? 'ENGANCHAR' : 'SALTAR';
    if (l !== this.label) { this.label = l; this.main.textContent = l; this.main.classList.toggle('hot', l === 'ENGANCHAR' || l === 'SOLTAR'); }
    const near = !!foe && Math.abs(foe.s - p.s) < 5 && Math.abs(foe.lat - p.lat) < 4 || p.mode === 'air', n = p.items.turbo;
    if (near !== this.near) { this.near = near; $('tpunch').classList.toggle('off', !near); }
    const pl = p.mode === 'air' ? 'AGARRE' : 'GOLPE'; if (pl !== this.pl) { this.pl = pl; $('tpunch').textContent = pl; }
    if (n !== this.n) { this.n = n; $('tturbo').classList.toggle('off', !n); $('tturbo').textContent = n > 1 ? `TURBO\n×${n}` : 'TURBO'; }
  }
}
