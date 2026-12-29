// Constantes compartidas por la física, el tráfico y los shaders.
// Sistema de coordenadas de la pista: (s, lat) = metros a lo largo del eje, metros a la derecha del eje.

export const LANE_W = 3.5;
export const ROAD_HALF = 10.5; // 6 carriles: 3 a favor (lat > 0) y 3 en contra (lat < 0)
export const LANES_SAME = [1.75, 5.25, 8.75];
export const LANES_ONCOMING = [-1.75, -5.25, -8.75];
export const CURB_H = 0.14;
export const WALK_END = 14.0; // fin de la acera
export const VIADUCTO = [478, 506, 878, 906, 9.4]; // Paso Molino: tramo donde la vereda desaparece y el borde queda a 9,4 m del eje
export const PLAYER_LIMIT = 14.6; // el guardarraíl está justo detrás

export const LAMP_SPACING = 19; // una farola cada 19 m, alternando lado
export const LAMP_LAT = 8.3; // proyección de la luminaria sobre la calzada
export const LAMP_H = 9.4;

export const VIEW_AHEAD = 560;
export const VIEW_BEHIND = 90;

// Capas de render: el pase de reflejo ve 0+2, el retrovisor 0+1, la cámara principal 0+1+2.
export const LAYER_WORLD = 0;
export const LAYER_NO_REFLECT = 1; // asfalto, lluvia, spray: no deben entrar en el reflejo planar
export const LAYER_RAIN = 3; // gotas y salpicaduras: sólo en la cámara principal
export const LAYER_PLAYER = 2; // el jugador no aparece en su propio retrovisor

export const MAX_ROAD_CARS = 12; // autos que el shader del asfalto ilumina/ocluye analíticamente

// El color del cielo y la luz salen de world/Atmosphere.js; `hours` permite que una ciudad retoque una hora concreta.
export const STAGES = [
  {
    id: 'vancouver', name: 'VANCOUVER', length: 4200, unit: 'KM', fogScale: 1.0,
    mountains: { h: 520, snow: 1, rock: 0x27323a }, tree: 'conifer', urban: 0.0,
    towers: 1.0, density: 0.62, exits: ['Downtown', 'Granville St', 'Stanley Park', 'Lions Gate'],
  },
  {
    id: 'sandiego', name: 'SAN DIEGO', length: 4800, unit: 'MILES', fogScale: 0.9,
    hours: { atardecer: { cover: { zenith: 0x242538, mid: 0x574a5a, horizon: 0xb98468, cloud: 0x18151f, fog: 0x6e5d5e, sun: 0xffc090, power: 1.9, density: 0.0042 }, glow: 0xff9a50 } },
    mountains: { h: 320, snow: 0, rock: 0x4a3530 }, tree: 'palm', urban: 0.15,
    towers: 0.75, density: 0.55, exits: ['Harbor Dr', 'Gaslamp', 'Balboa Park', 'Coronado'],
  },
  {
    id: 'newyork', name: 'NEW YORK', length: 5600, unit: 'MILES', fogScale: 1.05,
    mountains: null, tree: 'leafy', urban: 1.0,
    towers: 1.7, density: 0.95, exits: ['Midtown', 'Brooklyn Br', 'Holland Tunnel', 'Canal St'],
  },
  // Barrios reales de Uruguay, de oeste a este (datos en src/data, dibujados por world/Uruguay.js). `shops`: proporción de plantas bajas con comercio.
  // `lanes`: carriles por mano, o [antes, desde, hasta, después]. `sinLineas`: sin rayas pintadas, sólo cebras. `tierra`: tramo de calle de tierra. `verge`: tramo con cantero de tierra y pasto junto al cordón.
  // Guardados para más adelante (falta volver a importarlos en Uruguay.js): ciudadvieja, pocitos, trescruces y ciudadplata.
  ...[
    { id: 'playapascual', name: 'PLAYA PASCUAL', length: 2360, fogScale: 0.65, urban: 0.6, grass: 0.45, wild: true, shops: 0.06, ground: 0x565a38, lanes: 1, medio: 5.2, vereda: 12.6, estaciona: [176, 1478], dobleVereda: true, verge: [150, 1512], cordon: [560, 1060], sinLineas: true, tierra: [1512, 1e7] }, // calle angosta sin rayas: uno que va, uno que viene y la fila de estacionados a la derecha; la costanera es de tierra
    { id: 'cerro', name: 'CERRO', length: 4600, fogScale: 0.62, urban: 0.9, grass: 0.35, shops: 0.18, ground: 0x4a4c43, lanes: [2, 3400, 3450, 1], verge: [352, 1158],
      oneWay: [700, 1154], slab: [-60, 140, 226, 1030], cordon: [575, 3330], singleLine: true }, // mano única entre la rotonda y la segunda estación; tramos de hormigón
    { id: 'lateja', name: 'LA TEJA', length: 2750, fogScale: 0.62, urban: 0.9, grass: 0.2, shops: 0.22, ground: 0x4a4c43, verge: [92, 1936], cordon: [180, 2750], slab: [-200, 1060, 1e6, 1e6], singleLine: true }, // sale del puente de los Accesos y llega a donde empieza Paso Molino
    { id: 'pasomolino', name: 'PASO MOLINO', length: 2440, separador: [40, 456], fogScale: 0.75, urban: 1, shops: 0.5, ground: 0x4b4c48, singleLine: true, angosto: VIADUCTO },
    { id: 'centro', name: '18 DE JULIO', length: 3400, fogScale: 0.85, urban: 1, shops: 0.85, ground: 0x4d4d4b, cordon: [690, 1062], ciclovia: [1062, 1092, 1.35] }, // la ciclovía va por el medio desde Carlos Quijano hasta el Obelisco
  ].map((s) => ({ lanes: 2, ...s, real: true, unit: 'KM', mountains: null, tree: s.tree ?? 'leafy', towers: 0, density: 0, hills: 0, rail: false, exits: ['Centro'] })),
];
