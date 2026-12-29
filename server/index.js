/*
 * Servidor de salas de Skitch Storm. Se corre con Bun:  bun server/index.js
 *
 * No simula la carrera: arma las salas, da la largada a la misma hora para todos, reparte posiciones, golpes y voz entre los de una sala
 * y junta los resultados. No guarda nada en disco: ni nombres, ni voz, ni partidas. Todo se borra cuando la sala se vacía.
 *
 * Variables: PORT (3007), HOST (127.0.0.1: sólo entra lo que pasa por nginx), RUTA (/skitch), ORIGENES (páginas que pueden conectarse).
 */
const PORT = Number(process.env.PORT ?? 3007), HOST = process.env.HOST ?? '127.0.0.1', RUTA = process.env.RUTA ?? '/skitch';
const ORIGENES = (process.env.ORIGENES ?? 'https://seip25.github.io').split(',').map((o) => o.trim()).filter(Boolean);
const ESPERA = Number(process.env.ESPERA ?? 45000), ESPERA_SALA = Number(process.env.ESPERA_SALA ?? 300000); // cuánto se le guarda el lugar a quien se le corta la conexión: corriendo, y antes de largar (salió a mandar el WhatsApp)
const CARGA = Number(process.env.CARGA ?? 20000), CIERRE = Number(process.env.CIERRE ?? 60000), LARGADA = Number(process.env.LARGADA ?? 3800);

const MAX = 8, MAX_SALAS = 200, MAX_POR_IP = 24, CORREDORES = 9; // 9 personajes: los que no usa nadie pueden ser de la máquina
const ETAPAS = 8, HORAS = ['amanecer', 'dia', 'atardecer', 'noche'], CLIMAS = ['despejado', 'nublado', 'lluvia', 'tormenta'], VEHICULOS = ['inline', 'scooter', 'eskate', 'moto'];
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin las que se confunden: I, L, O, 0, 1
const VOZ = 2;

const salas = new Map(), ips = new Map(), fallos = new Map();

const azar = (n) => { const a = crypto.getRandomValues(new Uint32Array(n)); return [...a]; };
const codigo = () => { for (;;) { const c = azar(5).map((x) => LETRAS[x % LETRAS.length]).join(''); if (!salas.has(c)) return c; } };
const texto = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const de = (v, lista, x) => (lista.includes(v) ? v : x);
const entero = (v, a, b, x) => (Number.isInteger(v) && v >= a && v <= b ? v : x);
const numeros = (a, n) => Array.isArray(a) && a.length === n && a.every((v, i) => (i < n - 2 ? Number.isFinite(v) : v === null || (Array.isArray(v) && v.length === 5 && v.every(Number.isFinite))));
const LARGO = 25; // campos de un corredor (ver src/online/Red.js); los dos últimos son listas de 5 o null

const manda = (ws, o) => { if (ws?.readyState === 1) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); };
const aTodos = (sala, o, menos = null) => { const m = typeof o === 'string' ? o : JSON.stringify(o); for (const j of sala.gente.values()) if (j !== menos && j.ws) manda(j.ws, m); };
const error = (ws, que, msj) => manda(ws, { t: 'error', que, msj });

const ajustes = (a, x = {}) => ({ etapa: entero(a?.etapa, 0, ETAPAS - 1, x.etapa ?? 5), hora: de(a?.hora, HORAS, x.hora ?? 'dia'), clima: de(a?.clima, CLIMAS, x.clima ?? 'despejado'), rivales: entero(a?.rivales, 0, 7, x.rivales ?? 4) });
const publica = (s) => ({ id: s.id, clave: s.clave, manda: s.manda, estado: s.estado, ajustes: s.ajustes, gente: [...s.gente.values()].map((j) => ({ id: j.id, nombre: j.nombre, vehiculo: j.vehiculo, voz: j.voz, aca: !!j.ws, corre: j.corre, tiempo: j.tiempo, puntos: j.puntos })), tabla: s.tabla });
const avisa = (s) => aTodos(s, { t: 'sala', sala: publica(s) });

function nuevo(sala, ws, m) {
  let id = 0; while (sala.gente.has(id)) id++;
  const usados = new Set([...sala.gente.values()].map((j) => j.nombre)); let nombre = texto(m.nombre, 14) || `JUGADOR ${id + 1}`; if (usados.has(nombre)) nombre = `${nombre.slice(0, 12)} ${id + 1}`;
  const j = { id, nombre, vehiculo: de(m.vehiculo, VEHICULOS, 'inline'), voz: false, oculto: false, llave: crypto.randomUUID(), ws, corre: false, cargo: false, tiempo: null, puntos: 0, corte: null };
  sala.gente.set(id, j); ws.data.sala = sala; ws.data.j = j; return j;
}

function saca(sala, j) {
  clearTimeout(j.corte); sala.gente.delete(j.id); if (j.ws) { j.ws.data.sala = j.ws.data.j = null; }
  if (!sala.gente.size) { clearTimeout(sala.reloj); salas.delete(sala.id); return; }
  aTodos(sala, { t: 'sefue', id: j.id, nombre: j.nombre }); relevo(sala); revisa(sala); avisa(sala);
}
/** Quien manda en la sala también mueve a los rivales de la máquina: si no está, o corriendo se fue a otra aplicación, pasa a otra persona. */
function relevo(sala) {
  const corre = sala.estado !== 'sala', sirve = (j) => !!j?.ws && !(corre && (j.oculto || !j.corre)); if (sirve(sala.gente.get(sala.manda))) return;
  const o = [...sala.gente.values()].filter((j) => j.ws).sort((a, b) => sirve(b) - sirve(a) || a.id - b.id)[0]; if (o && (sirve(o) || !sala.gente.get(sala.manda)?.ws)) sala.manda = o.id;
}

function corta(ws) {
  const { sala, j } = ws.data; if (!sala || j.ws !== ws) return; j.ws = null; relevo(sala); revisa(sala); avisa(sala);
  clearTimeout(j.corte); j.corte = setTimeout(() => { if (sala.gente.get(j.id) === j && !j.ws) saca(sala, j); }, sala.estado === 'sala' ? ESPERA_SALA : ESPERA);
}

function carga(sala) {
  const corren = [...sala.gente.values()].filter((j) => j.ws); for (const j of sala.gente.values()) { j.corre = !!j.ws; j.cargo = false; j.tiempo = null; j.puntos = 0; }
  const libres = Array.from({ length: CORREDORES }, (_, i) => i).filter((i) => !corren.some((j) => j.id === i));
  sala.estado = 'carga'; sala.tabla = null; sala.bots = libres.slice(0, Math.min(sala.ajustes.rivales, MAX - corren.length)); sala.en = 0;
  aTodos(sala, { t: 'carga', ajustes: sala.ajustes, corren: corren.map((j) => ({ id: j.id, nombre: j.nombre, vehiculo: j.vehiculo })), bots: sala.bots }); avisa(sala);
  clearTimeout(sala.reloj); sala.reloj = setTimeout(() => largada(sala), CARGA);
}
function largada(sala) {
  if (sala.estado !== 'carga') return; clearTimeout(sala.reloj); sala.estado = 'carrera'; sala.en = Date.now() + LARGADA; aTodos(sala, { t: 'largada', en: sala.en }); avisa(sala);
  sala.reloj = setTimeout(() => fin(sala), 20 * 60000); // por si nadie llega nunca
}
function fin(sala) {
  if (sala.estado !== 'carrera') return; clearTimeout(sala.reloj); sala.estado = 'sala';
  sala.tabla = [...sala.gente.values()].filter((j) => j.corre).sort((a, b) => (a.tiempo ?? 1e9) - (b.tiempo ?? 1e9) || b.puntos - a.puntos).map((j) => ({ id: j.id, nombre: j.nombre, tiempo: j.tiempo, puntos: j.puntos }));
  for (const j of sala.gente.values()) j.corre = false; if (sala.gente.get(sala.creo)?.ws) sala.manda = sala.creo; aTodos(sala, { t: 'fin', tabla: sala.tabla }); avisa(sala);
}
/** ¿Ya cargaron todos? ¿Ya llegaron todos? */
function revisa(sala) {
  const c = [...sala.gente.values()].filter((j) => j.corre); if (sala.estado === 'carga') { const vivos = c.filter((j) => j.ws); if (vivos.length && vivos.every((j) => j.cargo)) largada(sala); }
  if (sala.estado === 'carrera' && c.filter((j) => j.ws).every((j) => j.tiempo !== null)) { clearTimeout(sala.reloj); sala.reloj = setTimeout(() => fin(sala), 1500); }
}

/** Claves equivocadas por dirección: a las 12 en diez minutos, a esperar. */
const bloqueada = (ip) => { const f = fallos.get(ip); if (f && Date.now() > f.hasta) { fallos.delete(ip); return false; } return (f?.n ?? 0) >= 12; };
const falla = (ip) => { const f = fallos.get(ip) ?? { n: 0, hasta: Date.now() + 600000 }; f.n++; fallos.set(ip, f); };

const ACCIONES = {
  ping(ws, m) { manda(ws, { t: 'pong', c: m.c, s: Date.now() }); },
  crear(ws, m) {
    if (ws.data.sala) saca(ws.data.sala, ws.data.j); if (salas.size >= MAX_SALAS) return error(ws, 'lleno', 'Hay demasiadas salas abiertas. Probá en un rato.');
    const sala = { id: codigo(), clave: texto(m.clave, 16), manda: 0, creo: 0, estado: 'sala', ajustes: ajustes(m.ajustes), gente: new Map(), bots: [], tabla: null, en: 0, reloj: null };
    salas.set(sala.id, sala); const j = nuevo(sala, ws, m); sala.manda = j.id; manda(ws, { t: 'unido', yo: j.id, llave: j.llave, sala: publica(sala) });
  },
  entrar(ws, m) {
    const ip = ws.data.ip; if (bloqueada(ip)) return error(ws, 'clave', 'Demasiados intentos. Esperá unos minutos.');
    const sala = salas.get(texto(m.sala, 8).toUpperCase()); if (!sala) { falla(ip); return error(ws, 'sala', 'No existe esa sala. Puede que ya se haya cerrado.'); }
    if (sala.clave && sala.clave !== texto(m.clave, 16)) { if (texto(m.clave, 16)) falla(ip); return error(ws, 'clave', texto(m.clave, 16) ? 'La contraseña no es esa.' : 'Esta sala tiene contraseña.'); }
    const ausente = sala.gente.size >= MAX && [...sala.gente.values()].find((x) => !x.ws); if (ausente) saca(sala, ausente); if (sala.gente.size >= MAX) return error(ws, 'llena', 'La sala está llena.'); if (ws.data.sala) saca(ws.data.sala, ws.data.j);
    const j = nuevo(sala, ws, m); if (sala.creo === j.id) sala.creo = -1; relevo(sala); manda(ws, { t: 'unido', yo: j.id, llave: j.llave, sala: publica(sala) }); avisa(sala);
  },
  volver(ws, m) {
    const sala = salas.get(texto(m.sala, 8).toUpperCase()), j = sala && [...sala.gente.values()].find((x) => x.llave === m.llave); if (!j) return manda(ws, { t: 'novolvio' });
    if (ws.data.sala) return; clearTimeout(j.corte); const vieja = j.ws; if (vieja && vieja !== ws) { vieja.data.sala = vieja.data.j = null; vieja.close(4001, 'otra conexion'); }
    j.ws = ws; ws.data.sala = sala; ws.data.j = j; if (!m.corriendo && j.corre && sala.estado !== 'sala') { j.corre = false; } j.oculto = false; if (j.id === sala.creo && sala.estado === 'sala') sala.manda = j.id; relevo(sala); manda(ws, { t: 'unido', yo: j.id, llave: j.llave, sala: publica(sala), vuelve: true }); revisa(sala); avisa(sala);
  },
};
const EN_SALA = {
  salir(ws, m, sala, j) { saca(sala, j); },
  yo(ws, m, sala, j) { if (m.vehiculo && sala.estado === 'sala') j.vehiculo = de(m.vehiculo, VEHICULOS, j.vehiculo); if (typeof m.voz === 'boolean') j.voz = m.voz; if (typeof m.oculto === 'boolean') { j.oculto = m.oculto; relevo(sala); } avisa(sala); },
  ajustes(ws, m, sala, j) { if (j.id !== sala.manda || sala.estado !== 'sala') return; sala.ajustes = ajustes(m.ajustes, sala.ajustes); avisa(sala); },
  echar(ws, m, sala, j) { const o = sala.gente.get(m.id); if (j.id !== sala.manda || !o || o === j) return; manda(o.ws, { t: 'echado' }); saca(sala, o); },
  largar(ws, m, sala, j) { if (j.id === sala.manda && sala.estado === 'sala') carga(sala); },
  cargado(ws, m, sala, j) { if (sala.estado === 'carga') { j.cargo = true; revisa(sala); } },
  /** Estado de un corredor (y, si manda, de los rivales de la máquina). Se reenvía sin tocar. */
  e(ws, m, sala, j) {
    if (sala.estado !== 'carrera' || !j.corre || !Number.isFinite(m.h) || !numeros(m.j, LARGO)) return; const o = { t: 'e', d: j.id, h: m.h, j: m.j };
    if (m.b && j.id === sala.manda && Array.isArray(m.b) && m.b.length <= CORREDORES && m.b.every((b) => Array.isArray(b) && Number.isInteger(b[0]) && numeros(b[1], LARGO))) o.b = m.b;
    const s = JSON.stringify(o); for (const x of sala.gente.values()) if (x !== j && x.corre && x.ws && x.ws.getBufferedAmount() < 65536) manda(x.ws, s);
  },
  /** Golpe o empujón: a = quién lo recibe, de = quién lo da. Los rivales de la máquina (id 8 o más) los atiende quien manda. */
  golpe(ws, m, sala, j) {
    if (sala.estado !== 'carrera' || !j.corre || !Number.isInteger(m.a) || !Number.isFinite(m.n)) return; const bot = Number.isInteger(m.de) && m.de >= MAX && j.id === sala.manda;
    manda(sala.gente.get(m.a >= MAX ? sala.manda : m.a)?.ws, { t: 'golpe', a: m.a, de: bot ? m.de : j.id, n: Math.max(0, Math.min(50, m.n)), l: m.l < 0 ? -1 : 1 });
  },
  llegue(ws, m, sala, j) {
    if (sala.estado !== 'carrera' || !j.corre || j.tiempo !== null) return; const real = (Date.now() - sala.en) / 1000, dice = Number(m.tiempo); if (real < 5) return;
    j.tiempo = Number.isFinite(dice) && Math.abs(dice - real) < 3 ? dice : real; j.puntos = Math.max(0, Math.min(9999999, Math.round(Number(m.puntos) || 0)));
    aTodos(sala, { t: 'llego', id: j.id, nombre: j.nombre, tiempo: j.tiempo, puntos: j.puntos }); if ([...sala.gente.values()].filter((x) => x.tiempo !== null).length === 1) { clearTimeout(sala.reloj); sala.reloj = setTimeout(() => fin(sala), CIERRE); } avisa(sala); revisa(sala);
  },
};

function mensaje(ws, crudo) {
  const d = ws.data, ahora = Date.now(); if (ahora - d.desde > 1000) { d.desde = ahora; d.n = 0; } if (++d.n > 90) { if (d.n > 400) ws.close(1008, 'demasiados mensajes'); return; }
  if (typeof crudo !== 'string') { // voz: [2, quién, resto]. Quién lo pone el servidor
    if (!d.sala || crudo.length < 6 || crudo.length > 700 || crudo[0] !== VOZ || !d.j.voz) return; const b = new Uint8Array(crudo); b[1] = d.j.id;
    for (const x of d.sala.gente.values()) if (x !== d.j && x.ws?.readyState === 1 && x.ws.getBufferedAmount() < 32768) x.ws.send(b); return;
  }
  let m; try { m = JSON.parse(crudo); } catch { return; } if (!m || typeof m !== 'object') return;
  if (Object.hasOwn(ACCIONES, m.t)) return ACCIONES[m.t](ws, m); if (d.sala && Object.hasOwn(EN_SALA, m.t)) EN_SALA[m.t](ws, m, d.sala, d.j);
}

const local = (o) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
const servidor = Bun.serve({
  port: PORT, hostname: HOST,
  fetch(req, srv) {
    const u = new URL(req.url), quien = srv.requestIP(req)?.address ?? '';
    if (u.pathname === `${RUTA}/salud`) return Response.json({ ok: true, salas: salas.size, gente: [...salas.values()].reduce((n, s) => n + s.gente.size, 0) }, { headers: { 'Cache-Control': 'no-store' } });
    if (u.pathname !== RUTA) return new Response('No hay nada acá', { status: 404 });
    const o = req.headers.get('origin') ?? ''; if (!ORIGENES.includes(o) && !local(o)) return new Response('Origen no permitido', { status: 403 });
    const directo = quien === '127.0.0.1' || quien === '::1' || quien === '::ffff:127.0.0.1', ip = (directo && req.headers.get('x-real-ip')) || quien; if ((ips.get(ip) ?? 0) >= MAX_POR_IP) return new Response('Demasiadas conexiones', { status: 429 });
    if (srv.upgrade(req, { data: { ip, sala: null, j: null, desde: 0, n: 0 } })) return; return new Response('Se esperaba un WebSocket', { status: 426 });
  },
  websocket: {
    maxPayloadLength: 8192, idleTimeout: 60, backpressureLimit: 1 << 20, closeOnBackpressureLimit: true,
    open(ws) { ips.set(ws.data.ip, (ips.get(ws.data.ip) ?? 0) + 1); },
    message: mensaje,
    close(ws) { const n = (ips.get(ws.data.ip) ?? 1) - 1; if (n > 0) ips.set(ws.data.ip, n); else ips.delete(ws.data.ip); corta(ws); },
  },
});
setInterval(() => { for (const ip of fallos.keys()) bloqueada(ip); }, 600000);
console.log(`Salas de Skitch Storm en ws://${HOST}:${servidor.port}${RUTA}`);
