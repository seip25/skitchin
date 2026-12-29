import * as THREE from 'three';
import { LAYER_NO_REFLECT, LAYER_WORLD } from '../config.js';
import { shortStreet } from '../world/Crossings.js';
import { LIVIANO } from '../rendering/Liviano.js';

const $ = (id) => document.getElementById(id);
const ICON = {
  bate: '<svg viewBox="0 0 40 40"><path d="M29 4c4-1 8 3 6 7L20 27l-4-3zM15 25l4 3-8 8-4-3z" fill="#d89a52"/></svg>',
  cadena: '<svg viewBox="0 0 40 40" fill="none" stroke="#cfd8de" stroke-width="3.4"><ellipse cx="12" cy="11" rx="5" ry="7" transform="rotate(-40 12 11)"/><ellipse cx="20" cy="20" rx="5" ry="7" transform="rotate(-40 20 20)"/><ellipse cx="28" cy="29" rx="5" ry="7" transform="rotate(-40 28 29)"/></svg>',
  turbo: '<svg viewBox="0 0 40 40"><path d="M23 3 9 22h9l-3 15 16-21h-10z" fill="#37b6ff"/></svg>',
};

/** Telemetría en DOM + retrovisor en vivo dibujado en un recorte del canvas. */
export class HUD {
  constructor(renderer, scene, mirrorCam, roadUniforms) {
    this.renderer = renderer; this.scene = scene; this.cam = mirrorCam; this.u = roadUniforms; this.frame = 0; this.cada = 2; this.cache = {};
    this.cam.layers.set(LAYER_WORLD); this.cam.layers.enable(LAYER_NO_REFLECT); // sin la capa del jugador
    this.target = new THREE.WebGLRenderTarget(LIVIANO ? 384 : 512, LIVIANO ? 112 : 150, { type: THREE.HalfFloatType, samples: LIVIANO ? 0 : 2 });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true, uniforms: { t: { value: this.target.texture }, uAspect: { value: 3.4 } },
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; uniform float uAspect;
        void main(){ vec2 c = u * 2.0 - 1.0, q = vec2(1.0 - u.x, u.y);                 // espejado, como un retrovisor real
          vec2 p = abs(c * vec2(uAspect, 1.0)) - vec2(uAspect, 1.0) + 0.42; float d = length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - 0.42;
          if (d > 0.0) discard; q = (q - 0.5) * (1.0 - 0.06 * dot(c, c)) + 0.5;
          vec3 col = texture2D(t, q).rgb * vec3(0.9, 0.97, 1.03); col *= 1.0 - 0.5 * smoothstep(-0.35, 0.0, d);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.quad.frustumCulled = false; this.qScene = new THREE.Scene(); this.qScene.add(this.quad); this.qCam = new THREE.OrthographicCamera();
    this.mirrorEl = $('mirror'); this.toasts = $('toasts');
  }

  /** Render de la cámara trasera (uno de cada `cada` cuadros) y composición sobre la imagen final. */
  renderMirror() { this.pintaEspejo(); this.ponEspejo(); }
  pintaEspejo() {
    const r = this.renderer, on = this.u.uPlanarOn.value, su = r.shadowMap.needsUpdate;
    if (this.frame++ % this.cada === 0) { this.u.uPlanarOn.value = 0; r.shadowMap.needsUpdate = false; r.setRenderTarget(this.target); r.clear(); r.render(this.scene, this.cam); r.setRenderTarget(null); this.u.uPlanarOn.value = on; r.shadowMap.needsUpdate = su; }
  }
  ponEspejo() {
    const r = this.renderer, b = this.rect; if (!b) return; const H = this.H;
    r.setRenderTarget(null); const ac = r.autoClear; r.autoClear = false; r.setViewport(b.x, H - b.y - b.h, b.w, b.h); r.render(this.qScene, this.qCam); r.setViewport(0, 0, this.W, H); r.autoClear = ac;
  }
  layout(W, H) {
    this.W = W; this.H = H; const b = this.mirrorEl.getBoundingClientRect(); this.rect = b.width ? { x: b.left, y: b.top, w: b.width, h: b.height } : null;
    if (this.rect) { const a = b.width / b.height; this.cam.aspect = a; this.cam.updateProjectionMatrix(); this.quad.material.uniforms.uAspect.value = a; }
  }

  _set(id, v, prop = 'textContent') { const k = id + prop; if (this.cache[k] === v) return; this.cache[k] = v; const e = $(id); if (prop === 'textContent') e.textContent = v; else if (prop === 'html') e.innerHTML = v; else e.style.setProperty(prop, v); }
  update(p, rival, rank, time, stage, corner = '', ley = null) {
    const left = Math.max(0, stage.length - p.s), km = stage.unit === 'KM', dist = left / (km ? 1000 : 1609.34);
    this._set('pos', String(rank)); this._set('time', `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(Math.floor(time % 60)).padStart(2, '0')}`);
    this._set('dist', `${dist.toFixed(1)} ${stage.unit}`); this._set('city', corner ? `esq. ${shortStreet(corner)}` : stage.name); this._set('speed', String(Math.round(p.v * (km ? 3.6 : 2.23694)))); this._set('unit', km ? 'km/h' : 'mph');
    this._set('hp', `${Math.round(p.health)}%`, '--v'); this._set('st', `${Math.round(p.stamina)}%`, '--v'); this._set('score', String(p.score).padStart(6, '0')); this._set('hpwrap', p.health < 30 ? '1' : '0', '--low'); this._set('stwrap', p.stamina < 25 && p.mode === 'skitch' ? '1' : '0', '--low');
    this._set('rname', rival ? rival.name : '— — —'); this._set('rhp', rival ? `${Math.max(0, Math.round(rival.health))}%` : '0%', '--v'); this._set('rhp', rival ? 1 : 0.2, 'opacity');
    ['bate', 'cadena', 'turbo'].forEach((k, i) => { const n = p.items[k]; this._set(`slot${i}`, n ? `${ICON[k]}<b>${n}</b>` : '', 'html'); const a = p.weapon === k ? '1' : '0'; if (this.cache['a' + i] !== a) { this.cache['a' + i] = a; $(`slot${i}`).classList.toggle('on', a === '1'); } });
    const T = p.tricks, live = p.mode === 'air' || p.mode === 'grind' || p.mode === 'roof'; this._set('trick', live && T.chain.length ? T.text : ''); this._set('tmult', live && T.chain.length ? `${Math.round(T.pts * T.mult)}${T.chain.length > 1 ? ` ×${T.mult.toFixed(1)}` : ''}` : '');
    this._set('fl', `${Math.round(p.flow * 100)}%`, '--v'); this._set('flwrap', p.fury > 0 ? '1' : '0', '--hot');
    const hint = p.mode === 'air' && p.jumps <= 4 && !T.chain.length && p.airT < 0.5 ? (this.touch ? 'FLECHAS, MORTAL O TRUCO: PIRUETAS' : 'FLECHAS O ESPACIO: PIRUETAS') : '';
    const prompt = hint ? hint : p.mode === 'skitch' ? (p.car?.stopping ? '¡VA A FRENAR! SUELTA Y SIGUE' : this.touch ? 'TOCA SOLTAR: SALES IMPULSADO' : 'SUELTA PARA SALIR IMPULSADO') : p.target ? (this.touch ? 'TOCA AGARRAR' : 'MANTÉN ESPACIO: ENGANCHAR') : ''; this._set('prompt', prompt); this._set('prompt', prompt ? 1 : 0, 'opacity'); this._set('bank', p.mode === 'skitch' ? `${Math.round((p.boostBank ?? 0) * 100)}%` : '0%', '--v'); this._set('bank', p.mode === 'skitch' ? 1 : 0, 'opacity');
    const B = ley?.barra; this._set('ley', B ? 1 : 0, 'opacity'); if (B) { this._set('leyd', `${ley.c.esp.tipo === 'caminera' ? 'CAMINERA' : 'PATRULLERO'} · ${Math.round(B.d)} m`); this._set('ley', `${Math.round(B.k * 100)}%`, '--v'); }
    this._set('prog', `${Math.max(0, Math.min(100, (p.s / stage.length) * 100)).toFixed(1)}%`, '--v');
  }
  toast(text, pts, combo) { const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = `<span></span>${pts ? `<i>+${pts}${combo > 1 ? ` ×${combo}` : ''}</i>` : ''}`; d.firstChild.textContent = text; this.toasts.prepend(d); while (this.toasts.children.length > 3) this.toasts.lastChild.remove(); setTimeout(() => d.remove(), 1900); }
  big(text, ms = 900) { const e = $('big'); e.textContent = text; e.classList.remove('go'); void e.offsetWidth; e.classList.add('go'); clearTimeout(this._b); this._b = setTimeout(() => (e.textContent = ''), ms); }
}
