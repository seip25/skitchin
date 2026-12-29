/** Botón de pantalla completa. En los navegadores que no la permiten (Safari de iPhone) no aparece: ahí se consigue agregando el juego a la pantalla de inicio. */
export function botonPantalla() {
  const d = document, e = d.documentElement, b = d.getElementById('full'), entra = e.requestFullscreen ?? e.webkitRequestFullscreen, sale = d.exitFullscreen ?? d.webkitExitFullscreen, llena = () => !!(d.fullscreenElement ?? d.webkitFullscreenElement);
  if (!entra || !(d.fullscreenEnabled ?? d.webkitFullscreenEnabled)) return;
  b.hidden = false; d.body.classList.add('conpantalla');
  const pinta = () => { const on = llena(), t = on ? 'Salir de pantalla completa' : 'Pantalla completa'; b.classList.toggle('on', on); b.setAttribute('aria-label', t); b.title = t; };
  b.onclick = async () => { b.blur(); try { await (llena() ? sale.call(d) : entra.call(e, { navigationUI: 'hide' })); } catch { /* el navegador no quiso: sigue en ventana */ } };
  d.addEventListener('fullscreenchange', pinta); d.addEventListener('webkitfullscreenchange', pinta);
}
