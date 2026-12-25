import * as THREE from 'three';
import { lerp } from '../utils/math.js';

/*
 * Hora x clima -> una sola "receta" que leen todos los sistemas (cielo, luz, niebla, farolas, asfalto, lluvia, sonido).
 * Para agregar un clima o una hora basta con sumar una entrada aquí; ningún otro archivo conoce los nombres.
 */

// Cada hora tiene dos cielos: despejado (clear) y cubierto (cover). El clima mezcla entre ambos.
// lamps = alumbrado encendido 0..1, lit = ventanas con luz, wall = cuánto rinde la fachada con luz natural.
const HOURS = {
  amanecer: {
    clear: { zenith: 0x34507f, mid: 0x8d8fb4, horizon: 0xf0b493, cloud: 0x7b6b82, fog: 0xb59d9c, sun: 0xffb27a, power: 3.0, density: 0.0026 },
    cover: { zenith: 0x36404e, mid: 0x656776, horizon: 0xa9918a, cloud: 0x262a35, fog: 0x7a777e, sun: 0xe8cdbd, power: 1.3, density: 0.0044 },
    az: 0.42, el: 0.2, lamps: 0.55, lit: 0.36, wall: 1.5, glow: 0xffb27a, exposure: 1.15, env: 1.1,
  },
  dia: {
    clear: { zenith: 0x2360b4, mid: 0x5a9ade, horizon: 0xbfd9ec, cloud: 0x8796a6, fog: 0xa8c4d8, sun: 0xfff0d8, power: 5.4, density: 0.0013 },
    cover: { zenith: 0x5d6b77, mid: 0x82919c, horizon: 0xb2bdc4, cloud: 0x3f4a54, fog: 0x94a1a9, sun: 0xdde7f0, power: 1.7, density: 0.0034 },
    az: 0.95, el: 0.92, lamps: 0, lit: 0.12, wall: 2.3, glow: 0x000000, exposure: 1.12, env: 1.25,
  },
  atardecer: {
    clear: { zenith: 0x2b3b72, mid: 0x86708c, horizon: 0xf7a468, cloud: 0x584256, fog: 0xa98676, sun: 0xff9d5c, power: 2.9, density: 0.0026 },
    cover: { zenith: 0x1b2836, mid: 0x3d5163, horizon: 0x8396a3, cloud: 0x10171f, fog: 0x5f7280, sun: 0xbfd4ea, power: 1.5, density: 0.0042 },
    az: -0.36, el: 0.17, lamps: 0.85, lit: 0.46, wall: 1.25, glow: 0xffb27a, exposure: 1.2, env: 1.05,
  },
  noche: {
    clear: { zenith: 0x060b18, mid: 0x0f1c36, horizon: 0x2c3d5a, cloud: 0x101726, fog: 0x1c273a, sun: 0xa9bfe6, power: 0.9, density: 0.0026 },
    cover: { zenith: 0x0e1522, mid: 0x223044, horizon: 0x56627a, cloud: 0x06080d, fog: 0x2b3442, sun: 0x9db4dc, power: 0.8, density: 0.0046 },
    az: -0.5, el: 0.42, lamps: 1, lit: 0.58, wall: 1, glow: 0xff9a5a, exposure: 1.3, env: 1, stars: 1,
  },
};

// cover = nubosidad, wet = película de agua, puddles y rain multiplican lo elegido en Ajustes. odds = probabilidad en AUTO.
const SKIES = {
  despejado: { cover: 0.12, wet: 0, puddles: 0, rain: 0, wind: 0.8, haze: 0.55, odds: 0.4 },
  nublado: { cover: 0.72, wet: 0.3, puddles: 0.45, rain: 0, wind: 1.4, haze: 0.8, odds: 0.25 }, // paró de llover hace un rato
  lluvia: { cover: 0.92, wet: 1, puddles: 0.9, rain: 0.6, wind: 1.6, haze: 1, odds: 0.2 },
  tormenta: { cover: 1, wet: 1, puddles: 1, rain: 1, wind: 2.6, haze: 1, thunder: true, dim: 0.72, odds: 0.15 },
};
export const HOUR_NAMES = Object.keys(HOURS), SKY_NAMES = Object.keys(SKIES);

/** Hora del reloj del dispositivo. */
export function hourNow(date = new Date()) { const h = date.getHours() + date.getMinutes() / 60; return h >= 5.5 && h < 8 ? 'amanecer' : h >= 8 && h < 18 ? 'dia' : h >= 18 && h < 20.5 ? 'atardecer' : 'noche'; }
/** Clima al azar para el modo AUTO (con más días lindos que feos). */
export function rollSky(r = Math.random()) { for (const k of SKY_NAMES) { r -= SKIES[k].odds; if (r < 0) return k; } return 'despejado'; }

export function atmosphere(stage, hour, sky) {
  const H = { ...HOURS[hour], ...stage.hours?.[hour] }, S = SKIES[sky], t = S.cover, dim = 1 - (1 - (S.dim ?? 1)) * (1 - H.lamps);
  const mix = (k, d = dim) => new THREE.Color(H.clear[k]).lerp(new THREE.Color(H.cover[k]), t).multiplyScalar(d), night = H.stars ?? 0;
  return {
    hour, sky, cover: t, stars: night * Math.max(0, 1.1 - t * 1.4), wet: S.wet, puddles: S.puddles, rain: S.rain, wind: S.wind, haze: S.haze, thunder: !!S.thunder,
    zenith: mix('zenith'), mid: mix('mid'), horizon: mix('horizon'), cloud: mix('cloud'), glow: new THREE.Color(H.glow), fog: mix('fog'),
    fogDensity: lerp(H.clear.density, H.cover.density, t) * (stage.fogScale ?? 1),
    sun: mix('sun', 1), power: lerp(H.clear.power, H.cover.power, t) * dim, az: H.az, el: lerp(H.el, 0.9, t), // cubierto: luz cenital y difusa
    disc: Math.max(0, 1.15 - t * 1.4), moon: night,
    // Con tormenta de día también se prende el alumbrado: las fotocélulas no distinguen.
    lamps: Math.max(H.lamps, t > 0.9 ? 0.3 : 0), lit: lerp(H.lit, H.lit + (1 - H.lamps) * 0.16, t) * lerp(1, 1.15, stage.urban), wall: H.wall, exposure: H.exposure, env: H.env,
  };
}
