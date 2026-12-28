// Constantes compartidas por la física, el tráfico y los shaders.
// Sistema de coordenadas de la pista: (s, lat) = metros a lo largo del eje, metros a la derecha del eje.

export const LANE_W = 3.5;
export const ROAD_HALF = 10.5; // 6 carriles: 3 a favor (lat > 0) y 3 en contra (lat < 0)
export const LANES_SAME = [1.75, 5.25, 8.75];
export const LANES_ONCOMING = [-1.75, -5.25, -8.75];
export const CURB_H = 0.14;
export const WALK_END = 14.0; // fin de la acera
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
  // Barrios reales de Uruguay (datos en src/data, dibujados por world/Uruguay.js). `shops`: proporción de plantas bajas con comercio.
  ...[
    { id: 'ciudadvieja', name: 'CIUDAD VIEJA', length: 3800, fogScale: 0.85, urban: 1, shops: 0.72, ground: 0x4d4d4b },
    { id: 'centro', name: 'CENTRO', length: 3400, fogScale: 0.85, urban: 1, shops: 0.85, ground: 0x4d4d4b },
    { id: 'pocitos', name: 'POCITOS', length: 4300, fogScale: 0.72, urban: 1, shops: 0.35, ground: 0x4f4e4a },
    { id: 'trescruces', name: 'TRES CRUCES', length: 3650, fogScale: 0.8, urban: 1, shops: 0.35, ground: 0x4d4d4b },
    { id: 'pasomolino', name: 'PASO MOLINO', length: 4800, fogScale: 0.75, urban: 1, shops: 0.5, ground: 0x4b4c48 },
    { id: 'lateja', name: 'LA TEJA', length: 2900, fogScale: 0.65, urban: 0.9, grass: 0.2, shops: 0.22, ground: 0x4a4c43 },
    { id: 'cerro', name: 'CERRO', length: 7400, fogScale: 0.62, urban: 0.9, grass: 0.35, shops: 0.18, ground: 0x4a4c43,
      oneWay: [700, 1154], slab: [-60, 140, 226, 1030], cordon: [575, 1215], singleLine: true }, // mano única entre la rotonda y la segunda estación; tramos de hormigón
    { id: 'ciudadplata', name: 'CIUDAD DEL PLATA', length: 3900, fogScale: 0.7, urban: 0.6, grass: 1, wild: true, shops: 0.08, ground: 0x3f4d2c },
    { id: 'playapascual', name: 'PLAYA PASCUAL', length: 3700, fogScale: 0.65, urban: 0.6, grass: 1, wild: true, shops: 0.06, ground: 0x44502f, tree: 'conifer' },
  ].map((s) => ({ ...s, real: true, unit: 'KM', mountains: null, tree: s.tree ?? 'leafy', towers: 0, density: 0, hills: 0, rail: false, exits: ['Centro'] })),
];
