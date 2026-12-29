/*
 * Caídas del jugador y de los rivales: rodar, quedar tirado y levantarse. Mientras dura no hay control ni impulso, el cuerpo frena
 * contra el asfalto, choca con los autos y al final se arranca de cero.
 */
const TAU = Math.PI * 2, BOCA_ABAJO = TAU / 4, PISO = 0.55, ALZA = 0.95;
const llega = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

/**
 * r.fall: fase ('rueda' | 'piso' | 'alza'), acostado (0..1), arriba (0..1), giro (vueltas sobre el largo del cuerpo) y lado hacia el
 * que queda el vehículo. Primero se va de cabeza (y a mucha velocidad da una vuelta carnero) y, ya acostado, gira como un tronco.
 */
export const tirar = (r, lado = 1) => { r.fall = { fase: 'rueda', t: 0, total: 0, acostado: 0, arriba: 0, giro: 0, lado: Math.sign(lado) || 1, meta: BOCA_ABAJO + TAU * Math.max(0, Math.ceil((r.flip - BOCA_ABAJO) / TAU - 0.15) + (r.v > 15 ? 1 : 0)) }; };

/** Un paso de la caída. enPiso: apoya en el suelo; sigue: puede levantarse. Devuelve true cuando ya está de pie. */
export function rodar(r, dt, enPiso, sigue = true) {
  const f = r.fall; f.t += dt; f.total += dt; r.v = Math.max(0, r.v - (enPiso ? 13 : 2) * dt); r.vl = llega(r.vl, 0, 1.8, dt);
  if (f.fase === 'rueda') {
    r.flip = Math.min(f.meta, r.flip + Math.min(11, 5 + r.v * 0.5) * dt); const plano = f.meta - r.flip < 0.7;
    if (plano) { f.acostado = llega(f.acostado, 1, 9, dt); r.spin = llega(r.spin ?? 0, f.lado * 1.2, 5, dt); f.giro += f.lado * Math.min(10, 1.5 + r.v * 0.95) * f.acostado * dt; }
    if ((plano && enPiso && f.t > 0.5 && r.v < 2.4) || f.t > 2.6) { f.fase = 'piso'; f.t = 0; f.quieto = TAU * Math.round(f.giro / TAU); }
  } else if (f.fase === 'piso') {
    r.flip = llega(r.flip, f.meta, 9, dt); f.acostado = llega(f.acostado, 1, 9, dt); f.giro = llega(f.giro, f.quieto, 7, dt);
    if (sigue && enPiso && f.t > PISO && r.v < 0.3) { f.fase = 'alza'; f.t = 0; r.v = 0; f.desde = r.flip - f.meta; f.resto = f.giro - f.quieto; f.cruzado = r.spin ?? 0; }
  } else {
    r.v = 0; const u = Math.min(1, f.t / ALZA), e = u * u * (3 - 2 * u); f.arriba = u; f.acostado = 1 - e; r.flip = BOCA_ABAJO * (1 - e) + f.desde * (1 - u); f.giro = f.resto * (1 - u); r.spin = f.cruzado * (1 - e);
    if (u >= 1) { r.flip = r.spin = 0; r.fall = null; return true; }
  }
  return false;
}

/** El cuerpo tirado no atraviesa autos: queda contra el de adelante o lo corren hacia un costado. */
export function empujar(r, cars, dt) {
  if (r.y > 1) return;
  for (const c of cars) {
    const dl = r.lat - c.lat, ds = r.s - c.s, ox = c.W / 2 + 0.35 - Math.abs(dl), os = c.L / 2 + 0.6 - Math.abs(ds); if (ox <= 0 || os <= 0) continue;
    if (ds < 0 && os < 1.2 && c.dir > 0) { r.s -= os; r.v = Math.min(r.v, Math.max(0, c.v)); } else { const k = Math.sign(dl) || 1; r.lat += k * Math.min(ox, 9 * dt); r.vl = k * 2; }
  }
}
