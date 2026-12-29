/** Ventana de créditos: se abre desde el enlace del menú y se cierra con la cruz, con Escape o tocando afuera. */
export function creditos() {
  const d = document.getElementById('creditos'); document.getElementById('vercreditos').onclick = () => { d.showModal(); d.querySelector('.texto').scrollTop = 0; };
  if (!('closedBy' in HTMLDialogElement.prototype)) d.addEventListener('click', (e) => { const r = d.getBoundingClientRect(); if (e.detail && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) d.close(); }); // Safari todavía no cierra solo al tocar afuera
}
