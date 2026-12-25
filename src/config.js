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

export const STAGES = [
  {
    id: 'vancouver', name: 'VANCOUVER', length: 4200, unit: 'KM',
    sky: { zenith: 0x1b2836, mid: 0x3d5163, horizon: 0x8396a3, glow: 0xffb27a, cloud: 0x10171f },
    fog: 0x5f7280, fogDensity: 0.0042,
    sun: { color: 0xbfd4ea, intensity: 1.5, az: 0.9, el: 0.95 },
    env: 1.0, mountains: { h: 520, snow: 1, rock: 0x27323a }, tree: 'conifer', urban: 0.0,
    towers: 1.0, density: 0.62, exits: ['Downtown', 'Granville St', 'Stanley Park', 'Lions Gate'],
  },
  {
    id: 'sandiego', name: 'SAN DIEGO', length: 4800, unit: 'MILES',
    sky: { zenith: 0x242538, mid: 0x574a5a, horizon: 0xb98468, glow: 0xff9a50, cloud: 0x18151f },
    fog: 0x6e5d5e, fogDensity: 0.0038,
    sun: { color: 0xffc090, intensity: 1.9, az: 0.7, el: 0.55 },
    env: 1.0, mountains: { h: 300, snow: 0, rock: 0x4a3530 }, tree: 'palm', urban: 0.15,
    towers: 0.75, density: 0.55, exits: ['Harbor Dr', 'Gaslamp', 'Balboa Park', 'Coronado'],
  },
  {
    id: 'newyork', name: 'NEW YORK', length: 5600, unit: 'MILES',
    sky: { zenith: 0x0e1522, mid: 0x223044, horizon: 0x56627a, glow: 0xff9a5a, cloud: 0x06080d },
    fog: 0x2b3442, fogDensity: 0.0048,
    sun: { color: 0x9db4dc, intensity: 0.8, az: -0.8, el: 0.9 },
    env: 1.0, mountains: null, tree: 'leafy', urban: 1.0,
    towers: 1.7, density: 0.95, exits: ['Midtown', 'Brooklyn Br', 'Holland Tunnel', 'Canal St'],
  },
];
