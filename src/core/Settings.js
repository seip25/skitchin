// Ajustes en vivo. Cada sistema se suscribe a las claves que le interesan.
const PRESETS = {
  baja: { shadows: 1024, rain: 0.5, ao: 0, reflections: 0.35, bloom: 0.9, scale: 0.7, smaa: false },
  media: { shadows: 2048, rain: 0.75, ao: 1, reflections: 0.5, bloom: 1, scale: 0.85, smaa: true },
  alta: { shadows: 2048, rain: 1, ao: 2, reflections: 0.65, bloom: 1, scale: 1, smaa: true },
  ultra: { shadows: 4096, rain: 1, ao: 3, reflections: 1, bloom: 1, scale: 1.5, smaa: true },
};
/*
 * En el celular la escena se pinta una sola vez (rendering/Liviano.js), así que cada nivel es sobre todo cuántos puntos se dibujan y qué detalle tiene la sombra.
 * Ahí `scale` 1 son LINEAS puntos en el lado corto de la pantalla, sea cual sea su densidad; con la resolución automática sube si sobra fuerza y baja si falta.
 * ao, bloom y smaa no se usan en ese camino: quedan por si se fuerza el modo completo con ?liviano=0.
 */
export const LINEAS = 720, LINEAS_MIN = 560;
const PRESETS_MOVIL = {
  baja: { shadows: 1024, rain: 0.5, ao: 0, reflections: 0, bloom: 0.9, scale: 0.85, smaa: true },
  media: { shadows: 1024, rain: 0.75, ao: 0, reflections: 0.35, bloom: 1, scale: 1.05, smaa: true },
  alta: { shadows: 2048, rain: 1, ao: 1, reflections: 0.45, bloom: 1, scale: 1.35, smaa: true },
  ultra: { shadows: 2048, rain: 1, ao: 2, reflections: 0.6, bloom: 1, scale: 1.75, smaa: true },
};

export class Settings {
  constructor() {
    this.factor = {}; // el clima multiplica lluvia y charcos sin tocar lo que eligió el jugador
    this.values = {
      hour: 'auto', // auto (reloj del dispositivo) | amanecer | dia | atardecer | noche
      sky: 'auto', // auto (al azar en cada carrera) | despejado | nublado | lluvia | tormenta
      shadows: 2048, // 0 | 1024 | 2048 | 4096
      rain: 0.85, // 0..1, intensidad cuando llueve
      puddles: 0.66, // 0..1
      ao: 2, // 0 = off, 1..3
      reflections: 0.6, // escala del render target planar, 0 = sólo IBL
      bloom: 1.0,
      lens: 0.7, // gotas en el lente
      scale: 1, // píxel ratio máximo
      adaptive: true, // resolución dinámica para sostener 60 FPS
      smaa: true,
      slowmo: true, // cámara lenta breve al despegar de una rampa
      volume: 0.7,
      music: 0.6, // 0 la apaga
      song: 'auto', // auto (van pasando) o el número de canción
    };
    this.listeners = new Map();
  }
  get(k) { return this.values[k]; }
  /** Valor del jugador ya multiplicado por el clima actual. */
  level(k) { return this.values[k] * (this.factor[k] ?? 1); }
  set(k, v) {
    if (this.values[k] === v) return;
    this.values[k] = v;
    this.listeners.get(k)?.forEach((f) => f(v));
    this.listeners.get('*')?.forEach((f) => f(k, v));
  }
  /** Llama a f con el valor actual y en cada cambio. */
  watch(k, f) {
    if (!this.listeners.has(k)) this.listeners.set(k, []);
    this.listeners.get(k).push(f);
    if (k !== '*') f(this.values[k]);
  }
  /** Aplica un nivel y devuelve las claves que toca. */
  preset(name, movil = false) { const P = (movil ? PRESETS_MOVIL : PRESETS)[name]; for (const [k, v] of Object.entries(P)) this.set(k, v); return Object.keys(P); }
}
export const PRESET_NAMES = Object.keys(PRESETS);
