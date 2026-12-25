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
];
