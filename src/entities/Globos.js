import * as THREE from 'three';
import { relieve } from '../world/Relieve.js';
import { canvasTexture, makeCanvas } from '../world/ProceduralTextures.js';

/** Globitos de historieta: lo que te gritan en la calle. Unos pocos a la vez, siempre de cara a la cámara. */
export const FRASES = {
  susto: ['¡BO, FIJATE!', '¡ANIMAL!', '¡TA LOCO!', '¡PARÁ, NENE!', '¡MIRÁ POR DÓNDE VAS!', '¡QUÉ HACÉS, BO!', '¡AY, LA MIERCOLES!', '¡BAJÁ UN CAMBIO!'],
  aliento: ['¡DALE, DALE!', '¡VAMO ARRIBA!', '¡METELE!', '¡DE MÁS, BO!'], limpia: ['¿LE PASO, JEFE?', 'UNA MONEDA…', '¡ES A VOLUNTAD!'], malabar: ['¡GRACIAS, GENTE!', '¡ARRIBA!'], cuida: ['¡DALE, QUE ENTRA!', '¡TE LO CUIDO!', '¡QUEBRÁ, QUEBRÁ!'], obra: ['¡CUIDADO LA ZANJA!', '¡BO, LOS CONOS!'], robo: ['¡ME ROBÓ! ¡AGARRALO!'], taxi: ['¡CORRETE!', '¡DALE, DALE!', '¡LA CALLE ES MÍA!', '¡MOVETE, CHE!'], musica: ['♪ ♫ ♪', '¡TEMAZO!', '♫ TUM TUM TUM ♫', '¡SUBILO, DJ!'], estampa: ['¡UUUH!', '¡AL TACHO!', '¡MI ESPALDA!'], poli: ['¡EH, BAJATE DE AHÍ!', '¡CIRCULANDO!', '¡DESPACIO, GURÍ!'], rival: ['¡TOMÁ!', '¡CORRETE!', '¡CHAU, PAPÁ!'],
};
const textos = new Map();
function textura(t) {
  if (textos.has(t)) return textos.get(t); const [c, x] = makeCanvas(512, 160), f = (px) => `900 ${px}px "Arial Black", Impact, Arial`; let px = 54; x.font = f(px); while (x.measureText(t).width > 440 && px > 20) x.font = f((px -= 2)); const w = x.measureText(t).width + 56, a = 256 - w / 2;
  x.fillStyle = '#fff'; x.strokeStyle = '#14171a'; x.lineWidth = 7; x.lineJoin = 'round'; x.beginPath(); x.roundRect(a, 10, w, 100, 34); x.fill(); x.stroke(); x.beginPath(); x.moveTo(236, 107); x.lineTo(256, 150); x.lineTo(284, 107); x.fill(); x.stroke(); x.fillRect(236, 98, 50, 11);
  x.fillStyle = '#14171a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 256, 62); const m = canvasTexture(c, { srgb: true, repeat: false }); textos.set(t, m); return m;
}

export class Globos {
  constructor(scene) { this.list = Array.from({ length: 4 }, () => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false, toneMapped: false })); m.center.set(0.5, 0.05); m.visible = false; m.renderOrder = 5; scene.add(m); return { m, t: 0, de: null }; }); }
  /** de: objeto con position (el que habla). Cada uno dice una cosa por vez. */
  dice(tipo, de, alto = 1.95) {
    if (this.list.some((g) => g.t > 0 && g.de === de)) return; const L = FRASES[tipo] ?? [tipo], t = L[Math.floor(Math.random() * L.length)], g = this.list.reduce((a, b) => (a.t <= b.t ? a : b)); g.t = 1.7; g.de = de; g.alto = alto; g.m.material.map = textura(t); g.m.material.needsUpdate = true;
  }
  limpia() { for (const g of this.list) { g.t = 0; g.de = null; g.m.visible = false; } }
  update(dt, camera) {
    for (const g of this.list) { if (g.t <= 0) continue; g.t -= dt; if (g.t <= 0 || !g.de.visible) { g.t = 0; g.de = null; g.m.visible = false; continue; } const u = 1.7 - g.t, e = Math.min(1, u * 9), k = (e < 1 ? e * 1.12 : 1 + 0.12 * Math.max(0, 1 - (u - 0.11) * 9)) * Math.min(1, g.t * 6); g.m.visible = true; g.m.position.copy(g.de.position); g.m.position.y += g.alto + relieve.dy(g.m.position.x, g.m.position.z); const d = Math.max(1, camera.position.distanceTo(g.m.position) / 9), z = 1.55 * k * Math.pow(d, 0.55); g.m.scale.set(z, z * 0.3125, 1); }
  }
}
