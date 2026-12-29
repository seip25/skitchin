/*
 * Nivel de detalle por distancia. 0 = modelo completo, 1 y 2 = versiones livianas (public/models/lod).
 * Metros desde los que se usa cada nivel: medidos en partida para que el cambio no se note (1600×900).
 */
export const LOD_DIST = { car: [35, 75], person: [14, 36], building: [110, 240], tree: [38, 105] };

const CAM_BACK = 5; // la cámara va unos metros detrás del jugador
const HYST = 0.88; // para volver a un nivel más fino hay que acercarse un 12 % más: evita parpadeo en el borde
/** Para comparar o depurar: ?lod=0, 1 o 2 fija un nivel en todos los objetos (-1 = automático). */
export const LOD = { force: +(new URLSearchParams(globalThis.location?.search ?? '').get('lod') ?? -1), cerca: 1 }; // cerca < 1 pasa antes a los modelos livianos: en una pantalla de celular no se nota

const level = (d, [near, far], k) => (d > far * k * LOD.cerca ? 2 : d > near * k * LOD.cerca ? 1 : 0);
/** Distancia a la cámara de algo que está `rel` metros por delante del jugador y ocupa `half` metros a cada lado. */
export const camDist = (rel, half = 0) => Math.max(0, Math.abs(rel + CAM_BACK) - half);
/** Nivel que corresponde a la distancia `d`, partiendo del nivel actual. */
export function pickLod(d, current, dist) {
  if (LOD.force >= 0) return LOD.force;
  return Math.min(level(d, dist, HYST), Math.max(level(d, dist, 1), current));
}
