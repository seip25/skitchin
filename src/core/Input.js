const KEYS = {
  ArrowUp: ['push'], KeyW: ['push'], ArrowDown: ['brake'], KeyS: ['brake'], ArrowLeft: ['left'], KeyA: ['left'], ArrowRight: ['right'], KeyD: ['right'],
  Space: ['hitch', 'jump'], KeyE: ['hitch', 'star'], KeyJ: ['jump'], ShiftLeft: ['drift'], ShiftRight: ['drift'], KeyF: ['punch'], KeyQ: ['turbo'],
  KeyH: ['settings'], KeyV: ['camera'], KeyM: ['mute'], KeyN: ['song'], KeyP: ['pause'], Escape: ['pause'], Enter: ['confirm'], Digit1: ['w1'], Digit2: ['w2'], Digit3: ['turbo'], KeyR: ['restart'], KeyT: ['voz'],
};
const PAD = { 0: ['jump', 'confirm'], 1: ['punch'], 2: ['hitch', 'star'], 3: ['turbo'], 5: ['drift'], 6: ['brake'], 7: ['push'], 9: ['pause'], 14: ['left'], 15: ['right'] };

/** Teclado + gamepad + botones táctiles unificados en acciones. */
export class Input {
  constructor() {
    this.down = new Map(); this.edge = new Set(); this.axis = 0; this.touchAxis = 0; this.touchY = 0; this.padY = 0; this.padDown = new Set(); this.autoPush = false;
    addEventListener('keydown', (e) => { const a = KEYS[e.code]; if (!a || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || /INPUT|SELECT/.test(e.target.tagName) && e.code !== 'KeyH') return; e.preventDefault(); if (!e.repeat) a.forEach((k) => this.press(k, e.code)); });
    addEventListener('keyup', (e) => KEYS[e.code]?.forEach((k) => this.release(k, e.code)));
    addEventListener('blur', () => this.down.clear());
  }
  press(k, src = 'x') { if (!this.down.has(k)) this.down.set(k, new Set()); this.down.get(k).add(src); this.edge.add(k); }
  release(k, src = 'x') { this.down.get(k)?.delete(src); }
  hold(k) { return (this.down.get(k)?.size ?? 0) > 0 || (k === 'push' && this.autoPush && !this.hold('brake')); }
  pressed(k) { return this.edge.has(k); }
  get steer() { const d = (this.hold('right') ? 1 : 0) - (this.hold('left') ? 1 : 0); return d || this.axis || this.touchAxis; }
  /** Dirección para los trucos: x derecha, y arriba. Ignora el impulso automático del táctil. */
  trickDir() { const h = (k) => ((this.down.get(k)?.size ?? 0) > 0 ? 1 : 0), y = h('push') - h('brake'); return { x: this.steer, y: this.touchY || this.padY || y }; }
  holdBy(k, src) { return !!this.down.get(k)?.has(src); }
  poll() {
    const p = navigator.getGamepads?.().find((g) => g?.connected); this.axis = this.padY = 0; if (!p) return; if (Math.abs(p.axes[1]) > 0.3) this.padY = -p.axes[1];
    if (Math.abs(p.axes[0]) > 0.14) this.axis = p.axes[0];
    for (const [i, acts] of Object.entries(PAD)) { const on = p.buttons[i]?.value > 0.3, was = this.padDown.has(i); if (on && !was) { this.padDown.add(i); acts.forEach((k) => this.press(k, 'pad')); } else if (!on && was) { this.padDown.delete(i); acts.forEach((k) => this.release(k, 'pad')); } }
  }
  endFrame() { this.edge.clear(); }
}
