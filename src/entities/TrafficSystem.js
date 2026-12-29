import * as THREE from 'three';
import { HILL_GLSL } from '../world/Relieve.js';
import { calzada } from '../world/Calzada.js';
import { LAYER_NO_REFLECT, MAX_ROAD_CARS } from '../config.js';
import { clamp, damp, mulberry32, smoothstep, waterAt } from '../utils/math.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { LIVIANO } from '../rendering/Liviano.js';
import { crear, CRIOLLOS } from './Criollos.js';
import { nearCrossing } from '../world/Crossings.js';
import { Vehicle } from './VehicleFactory.js';

const laneLat = (c, k) => calzada.centro(c.s) + c.dir * (calzada.eje(c.s) + 1.75 + 3.5 * k); // carril 0 junto al eje; en mano única, los negativos invaden la otra mitad
// Surtidores de la segunda estación del Cerro: adonde doblan los autos que vienen de frente al empezar la mano única.
const PUMPS = [[1131, -19.4], [1131, -25.8], [1141, -19.4], [1141, -25.8]];

const FLEET = ['sedan', 'van', 'taxi', 'sport', 'suv', 'pickup', 'bus', 'sedan', 'truck', 'suv', 'taxi', 'sedan', 'sport', 'van', 'pickup', 'suv', 'sedan', 'taxi', 'bus', 'suv'];

const UY = ['bus', 'taxi', 'bus']; // sólo en los barrios de acá
const MAX_CARS = { 3: 20, 2: 15, 1: 9 }, MAX_HEAD_ON = { 3: 4, 2: 4, 1: 3 }; // autos a la vez según los carriles por mano

/** Tráfico con object pooling: cada vehículo se recicla delante o detrás del jugador. */
export class TrafficSystem {
  constructor(scene, path, roadUniforms) {
    this.path = path; this.u = roadUniforms;
    this.group = new THREE.Group(); scene.add(this.group);
    this.cars = [...FLEET, ...UY, ...CRIOLLOS].map((k, i) => {
      const esp = k.tipo ? k : null, veh = esp ? crear(k.tipo, i, k.musica) : new Vehicle(k); this.group.add(veh.group);
      return { veh, esp, i, sirena: false, caza: null, quieto: false, reserva: false, activo: false, soloUy: !k.tipo && i >= FLEET.length, L: veh.length, W: veh.width, s: 0, lat: 0, tLat: 0, v: 0, v0: 0, dir: 1, lane: 0, tLane: 3, brake: 0, yaw: 0, pitch: 0, roll: 0, blink: 0, hitched: false, honk: 0, passed: false };
    });
    this._halos();
    // Luces reales de freno: bañan de rojo al patinador cuando va detrás de un auto.
    this.brakeLights = [0, 1].map(() => { const l = new THREE.PointLight(0xff1408, 0, 9, 1.8); l.visible = !LIVIANO; scene.add(l); return l; });
    this.onHonk = null;
  }

  /** Aplica diseño de ómnibus STM, taxis negro/amarillo y chapas Mercosur en los barrios de Uruguay. */
  setStage(stage, paradas) {
    const region = stage.real ? 'uy' : 'intl';
    for (const c of this.cars) { c.veh.zona = stage.id; c.veh.setRegion(region); c.veh.sube?.(this.crossings); c.fuera = (c.soloUy || !!c.esp?.uy) && !stage.real; c.loco = c.veh.kind === 'taxi' && !!stage.real; c.reserva = !!c.esp?.ley && c.esp.tipo === (stage.real ? 'caminera' : 'patrulla'); } // el de reserva lo maneja Caminera.js
    this.paradas = (stage.real && paradas) || []; for (const q of this.paradas) { q.bus = null; q.vista = false; }
    this.way = stage.oneWay ?? null; this.pumps = PUMPS.map(([s, lat]) => ({ s, lat, car: null }));
  }

  /** De día los faros quedan en luz de posición y casi no tiñen el asfalto. */
  setLook(look) { this.headLevel = 0.22 + 0.78 * look.lamps; this.glow = 0.25 + 0.75 * look.lamps; this.headHalo.material.uniforms.uGain.value = 1.5 * look.lamps; this.tailHalo.material.uniforms.uGain.value = 1.1 * (0.3 + 0.7 * look.lamps); }

  _halos() {
    const mk = (color, gain, layer) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uColor: { value: new THREE.Color(...color) }, uGain: { value: gain } },
        vertexShader: `${HILL_GLSL} varying vec2 q; varying float a; void main(){ q = uv * 2.0 - 1.0; vec4 w = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); w.y += hillDy(w.xz);
          float k = length(instanceMatrix[0].xyz); vec3 d = normalize(mat3(modelMatrix) * instanceMatrix[2].xyz + 1e-6);
          float f = max(dot(d, normalize(cameraPosition - w.xyz)), 0.0); vec4 c = viewMatrix * w; float D = -c.z; a = f * f * f * exp(-D * 0.0032) * step(0.001, k);
          c.xy += position.xy * k * (0.55 + D * 0.011) * (0.4 + 0.6 * f); c.xyz *= 1.0 - 0.25 / max(D, 1.0); gl_Position = projectionMatrix * c; }`,
        fragmentShader: `varying vec2 q; varying float a; uniform vec3 uColor; uniform float uGain;
          void main(){ float r = length(q); float g = pow(max(1.0 - r, 0.0), 3.5) + 0.35 * exp(-abs(q.y) * 26.0) * pow(max(1.0 - abs(q.x), 0.0), 3.0); gl_FragColor = vec4(uColor * g * a * uGain, 1.0); }`,
      });
      const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, this.cars.length * 2); m.frustumCulled = false; m.layers.set(layer); this.group.add(m); return m;
    };
    this.headHalo = mk([1, 0.92, 0.78], 1.5, 0); this.tailHalo = mk([1, 0.05, 0.025], 1.1, LAYER_NO_REFLECT);
  }

  reset(playerS, difficulty = 1) {
    this.difficulty = difficulty; for (const q of this.paradas ?? []) { q.bus = null; q.vista = false; }
    this.cars.forEach((c) => { c.hitched = c.sirena = c.quieto = c.activo = c.off = false; c.caza = c.red = null; c.s = -1e6; c.cool = 0; });
    const orden = this.cars.map((c) => [c, Math.random() * (c.esp ? 26 : 30)]).sort((a, b) => a[1] - b[1]); // los uruguayos entran mezclados con el resto
    orden.forEach(([c], i) => this._spawn(c, playerS, 35 + i * 30));
  }

  /** Carril más a la izquierda que puede usar este auto: en mano única tiene toda la calzada, y vuelve a su mitad antes del final. */
  _lowLane(c, s = c.s) { const w = this.way; return w && c.dir > 0 && s > w[0] + 8 && s < w[1] - 55 - c.v * 3.2 ? -calzada.lanes(s) : 0; }
  /** Carril más a la derecha que puede usar: antes de un angostamiento ya cuenta el tramo que viene. */
  _highLane(c, s = c.s) { return Math.min(calzada.lanes(s), calzada.lanes(s + c.dir * (45 + c.v * 3))) - 1 - (this._cierre(c, s) ? 1 : 0); }
  /** Obra o volqueta que le cierra el carril de afuera más adelante (o al costado), o null. */
  _cierre(c, s = c.s) { for (const o of this.obras?.cierres ?? []) if (o.dir === c.dir) { const cola = (c.dir > 0 ? o.s1 - s : s - o.s0) + c.L / 2, boca = c.dir > 0 ? o.s0 - s : s - o.s1; if (cola > 0 && boca < 46 + c.v * 2.4) return o; } return null; }

  _spawn(c, ps, at = null) {
    if (c.pump) { c.pump.car = null; c.pump = null; } if (c.en) { c.en.bus = null; c.en = null; } c.sube = 0; c.hecha = null; c.caza = null; c.sirena = false;
    if (c.fuera || c.reserva) { c.off = true; c.s = -1e6; c.v = 0; c.cool = 1e9; if (c.reserva) c.cool = 0; return; }
    const E = c.esp, heavy = c.L > 7, lanes = calzada.lanes(ps), max = MAX_CARS[lanes], turno = at === null && !c.off && Math.random() < 0.6 && this.cars.some((o) => o.off && !o.fuera && !o.reserva); // se va y deja entrar a otro
    const on = this.cars.filter((o) => o !== c && !o.off && !o.reserva && (o.s > -1e5 || o.cool > 0)), same = on.filter((o) => o.dir > 0);
    c.off = on.length >= max || turno || (!!E?.derecha && lanes < 2); if (c.off) { c.s = -1e6; c.v = 0; c.cool = (turno ? 4 : 0.5) + Math.random(); return; } // calle angosta: menos autos
    c.dir = !heavy && on.length - same.length < MAX_HEAD_ON[lanes] && (same.length >= max - MAX_HEAD_ON[lanes] || Math.random() < 0.4) ? -1 : 1; c.stopping = false; const way = this.way, a0 = ps + (at ?? 260); if (c.dir < 0 && way && a0 > way[0] - 30 && a0 + (at === null ? 240 : 20) < way[1] + 60) c.dir = 1; c.rude = Math.random() < 0.3;
    // De cada 10 autos de tu mano, 6 rápidos (te pasan y hay que cazarlos al vuelo) y 4 lentos (los que estorban). Se cuenta
    // lo que hay en la calle: los lentos duran más a la vista y, con un sorteo, terminarían siendo mayoría.
    c.fast = c.dir > 0 && !heavy && same.filter((o) => o.fast).length < 0.6 * (same.length + 1);
    c.v0 = c.dir < 0 ? 16 + Math.random() * 8 : c.fast ? 22 + Math.random() * 6 : 8.5 + Math.random() * 3.5;
    if (c.veh.kind === 'sport' && c.fast) c.v0 += 4;
    if (c.loco) { c.v0 = (c.dir < 0 ? 18 : c.fast ? 23 : 16) + Math.random() * 6; c.rude = true; c.tPara = 14 + Math.random() * 20; }
    if (E) { c.fast = !!E.fast && c.dir > 0; if (E.v) c.v0 = E.v[0] + Math.random() * (E.v[1] - E.v[0]); c.sirena = E.tipo === 'ambulancia'; c.tPara = 6 + Math.random() * 10; }
    c.nerve = (c.veh.chico ? 29 : 23) + Math.random() * (c.veh.chico ? 3 : 6); // velocidad a la que huye con alguien colgado
    for (let n = 0; n < 12; n++) {
      // Los rápidos llegan por detrás (los ves venir en el retrovisor), los lentos aparecen adelante.
      const behind = c.fast && (at === null || Math.random() < 0.6);
      c.s = behind ? ps - 52 - Math.random() * 58 : at !== null ? ps + at + Math.random() * 20 : ps + 260 + Math.random() * 240;
      // Los lentos van por la derecha, casi siempre.
      const top = this._highLane(c); c.lane = c.dir < 0 ? Math.floor(Math.random() * 3) : c.fast ? (Math.random() < 0.75 ? Math.floor(Math.random() * 2) : 2) : Math.random() < 0.8 ? 1 + Math.floor(Math.random() * 2) : 0; if (c.veh.kind === 'bus') c.lane = top; if (c.lane > top || E?.derecha) c.lane = c.dir < 0 && !E?.derecha ? Math.floor(Math.random() * (top + 1)) : top;
      c.v = c.v0; const low = this._lowLane(c); if (low < 0 && Math.random() < 0.5) c.lane = -1 - Math.floor(Math.random() * -low); c.lat = laneLat(c, c.lane);
      if (c.dir < 0 && way && c.s > way[0] - 10 && c.s < way[1] + 50) { if (n === 11) { c.s = -1e6; c.cool = 0.4 + Math.random(); } continue; } // nadie de frente en la mano única
      if (this.cars.every((o) => o === c || Math.abs(o.lat - c.lat) > 2 || Math.abs(o.s - c.s) > 12 + (o.L + c.L) / 2)) break;
      if (n === 11) { c.s = -1e6; c.cool = 0.8 + Math.random(); break; } // sin lugar libre: espera a poder reaparecer sin superponerse
    }
    c.v = c.v0; c.tLat = c.lat;
    if (c.fast) { const l = this._leader(c, c.lat, { s: -1e6, lat: 0, y: 0, v: 0 }); if (l.gap < 90) c.v = Math.min(c.v, Math.sqrt(l.v * l.v + 5 * Math.max(0, l.gap - 8))); const st = this.crossings?.stopFor(c) ?? 1e9; if (st < 60) c.v = Math.min(c.v, Math.sqrt(6 * Math.max(0, st))); } // no aparecer lanzado contra una fila
 c.tLane = 3 + Math.random() * 9; c.brake = 0; c.passed = false; c.yaw = 0; c.blink = 0;
    this._pinta(c);
  }
  /** Color sorteado con una semilla, así en una sala el auto se ve igual en todas las pantallas. */
  _pinta(c, semilla = Math.floor(Math.random() * 1e9)) { c.semilla = semilla; c.veh.repaint(mulberry32(semilla)); }

  /**
   * Auto del que va colgada otra persona de la sala (r): cada pantalla tiene su tránsito, así que se usa uno de acá. Si ya hay uno en ese lugar, ese;
   * si no, se trae el mismo modelo de lejos. Lo mueve online/Red.js mientras c.red exista. Devuelve null si no hay ninguno libre.
   */
  presta(r, i, semilla, s, lat, v, p) {
    const m = this.cars[i], chico = !!m?.veh.chico, libre = (c) => !!c && !c.red && !c.hitched && !c.caza && !c.reserva && !c.fuera && c !== p.deck, lejos = (c) => libre(c) && (c.s < -1e5 || Math.abs(c.s - p.s) > 150);
    const suelta = (c) => { if (c.en) { c.en.bus = null; c.en = null; } if (c.pump) { c.pump.car = null; c.pump = null; } c.va = c.hecha = null; c.sube = c.parado = 0; };
    let c = this.cars.filter((o) => libre(o) && o.dir > 0 && !!o.veh.chico === chico && Math.abs(o.s - s) < 7 && Math.abs(o.lat - lat) < 1.5).sort((a, b) => Math.abs(a.s - s) - Math.abs(b.s - s))[0];
    if (c) suelta(c);
    else {
      c = lejos(m) ? m : this.cars.find((o) => lejos(o) && m && o.veh.kind === m.veh.kind && o.esp?.tipo === m.esp?.tipo) ?? this.cars.find((o) => lejos(o) && !o.esp && o.L < 7); if (!c) return null; suelta(c);
      for (const o of this.cars) if (o !== c && libre(o) && Math.abs(o.s - s) < (o.L + c.L) / 2 + 1 && Math.abs(o.lat - lat) < (o.W + c.W) / 2) { suelta(o); o.s = -1e6; o.cool = 2; }
      Object.assign(c, { s, lat, tLat: lat, v, v0: Math.max(10, v), nerve: 24, dir: 1, fast: false, yaw: 0, pitch: 0, roll: 0, brake: 0, blink: 0, passed: false, sirena: false, quieto: false }); this._pinta(c, semilla);
    }
    Object.assign(c, { off: false, cool: 0, hitched: true, stopping: false, red: r }); return c;
  }
  /** Se soltó: vuelve a manejarse solo, por el carril en el que quedó. */
  devuelve(c, colgado = false) { c.red = null; c.hitched = colgado; c.v0 = Math.max(9, c.v); c.tLane = 3; c.lane = clamp(Math.round((c.lat - calzada.centro(c.s) - calzada.eje(c.s) - 1.75) / 3.5), 0, calzada.lanes(c.s) - 1); c.tLat = laneLat(c, c.lane); }

  _leader(c, lat, player) {
    let gap = 1e9, v = 0, isPlayer = false;
    const test = (s, l, half, ov, pl = false) => { const d = (s - c.s) * c.dir; if (d > 0 && Math.abs(l - lat) < 1.75) { const g = d - half - c.L / 2; if (g < gap) { gap = g; v = ov; isPlayer = pl; } } };
    const own = lat === c.lat && !c.pump; // también cuenta el que se está metiendo en este carril, y el que ya está en el carril al que voy
    for (const o of this.cars) if (o !== c && o.dir === c.dir) test(o.s, Math.abs(o.lat - lat) < 1.75 || o.pump ? o.lat : Math.abs(o.tLat - lat) < 1.75 || (own && Math.abs(o.lat - c.tLat) < 1.75) ? lat : o.lat, o.L / 2, o.v);
    const caido = player.mode === 'crash'; if ((c.dir > 0 || caido) && !c.hitched && !c.caza && (player.y < 0.9 || caido)) test(player.s, player.lat, 0.4, c.dir > 0 ? player.v : 0, true);
    if (!c.hitched && !c.caza) for (const r of this.caidos ?? []) test(r.s, r.lat, 0.5, c.dir > 0 ? r.v : 0); // frenan por el que quedó tirado
    return { gap, v, player: isPlayer };
  }

  update(dt, player, weather, settings) {
    this.playerV = player.v; this.sirenas = this.cars.filter((c) => c.sirena && c.s > -1e5 && !c.quieto);
    this._trae(player.s);
    const puddles = settings.level('puddles'), rain = settings.level('rain');
    for (const c of this.cars) {
      if (c.red) { this.sala.lleva(c, dt); if (c.red) { this._dibuja(c, dt, c.s - player.s, weather, puddles, rain); continue; } }
      if ((c.cool -= dt) > 0 || (c.reserva && !c.activo)) { c.veh.group.visible = false; continue; }
      const rel = c.s - player.s;
      if (c.reserva) { if (!c.caza && (rel < -90 || rel > 420)) { c.activo = c.sirena = false; c.s = -1e6; c.hitched = false; } } else if (!c.hitched && !c.caza && (rel < (c.fast ? -115 : -80) || rel > (c.fast ? 370 : 540))) this._spawn(c, player.s); if (c.s < -1e5) { c.veh.group.visible = false; continue; }
      // --- IDM: distancia de seguridad + velocidad deseada
      let { gap, v: lv, player: stuck } = this._leader(c, c.lat, player); let stop = this.crossings?.stopFor(c) ?? Infinity; c.stopping = stop < 60 && stop <= gap + 14 && c.v > 0.5;
      const low = this._lowLane(c), high = this._highLane(c), way = this.way, half = calzada.half(c.s);
      if (way) stop = Math.min(stop, this._wayStop(c, way)); if (c.veh.kind === 'bus' && c.dir > 0 && !c.hitched) stop = Math.min(stop, this._parada(c, dt, high, rel));
      if (c.lane > high) stop = Math.min(stop, Math.max(0, this._boca(c) - c.L / 2 - 2)); // sin lugar para entrar en el carril que sigue: espera
      if (stop + 2.2 < gap) { gap = stop + 2.2; lv = 0; stuck = false; } const dv = c.v - lv, want = c.quieto ? 0.01 : c.caza ? Math.max(0.5, c.vCaza) : c.parado > 0 && !c.hitched ? 0.01 : c.hitched ? Math.max(c.nerve, c.v0 * 1.1 + 4) : c.pump && c.s < way[1] + 34 ? 7 : this._loma(c) ? Math.min(c.v0, 7.5) : c.v0;
      const caza = c.caza, line = lv === 0 && stop + 2.2 === gap, star = 2.6 + Math.max(0, c.v * (line ? 0.5 : caza ? 0.3 : 0.85) + (c.v * dv) / (line ? 8.5 : 5)), pull = caza ? 7.5 : c.veh.chico ? 4.2 : c.fast ? 3.4 : 2.2, a = clamp(pull * (1 - Math.pow(c.v / want, 4) - (gap < 1e8 ? Math.pow(star / Math.max(gap, 0.4), 2) : 0)), -9, caza ? 6.5 : 3.6);
      if ((c.esp?.para || c.loco) && (c.tPara = (c.tPara ?? 6 + Math.random() * 10) - dt) < 0) { c.parado = c.loco ? 2.6 : 3.5; c.tPara = (c.loco ? 24 : 14) + Math.random() * 12; if (c.loco) { c.blink = 4; if (c.dir < 0 || Math.abs(rel) > 160 || nearCrossing(c.s, 16)) c.parado = 0; } }
      c.parado = Math.max(0, (c.parado ?? 0) - dt); // el recolector junta la basura; el taxi clava los frenos por un pasajero
      c.v = c.quieto ? 0 : Math.max(0, c.v + a * dt); c.s += c.v * c.dir * dt; c.acc = a;
      if (c.loco && c.dir > 0 && gap < 14 && lv < c.v0 - 4 && Math.abs(rel) < 45) this._bocina(c);
      if (a < -5 && stop === Infinity && c.honk <= 0 && Math.abs(player.s - c.s) < 40 && c.dir > 0 && player.s > c.s) { this.onHonk?.(c); c.honk = 4; } c.honk -= dt;
      // --- cambio de carril
      c.tLane -= dt * ((stuck && gap < 20) || (gap < 38 && lv < c.v0 - (c.fast ? 4 : 3) && lv > (c.fast ? 2 : 0.4)) ? 7 : 1); // si le tapas el paso, te rebasa
      const paso = !caza && !c.hitched && !c.esp?.derecha && high > low && this.sirenas.some((o) => o !== c && o.dir === c.dir && Math.abs(o.lat - c.lat) < 1.75 && (c.s - o.s) * c.dir > 0 && (c.s - o.s) * c.dir < 42); if (paso || caza) c.tLane = Math.min(c.tLane, 0.3); // con la sirena atrás, se corren
      const back = c.lane < low || c.lane > high; if (back) c.tLane = Math.min(c.tLane, 0.25); // se termina la mano única: volver a la derecha
      if (c.tLane < 0 && !c.pump && !c.quieto) {
        c.tLane = back ? 0.3 : c.loco ? 1.2 + Math.random() * 2.4 : 4 + Math.random() * 9; // el taxi va zigzagueando
        // El rápido busca el carril con más lugar por delante; los demás cambian porque sí.
        const room = (k) => (k < low || k > high ? -1 : this._leader(c, laneLat(c, k), player).gap), n = back ? c.lane + (c.lane < low ? 1 : -1) : c.esp?.derecha ? c.lane : caza ? this._carrilCaza(c, low, high, room) : paso ? (c.lane < high ? c.lane + 1 : c.lane - 1) : c.veh.kind === 'bus' && !(gap < 30 && lv < c.v0 - 3) ? Math.min(high, c.lane + 1) : (c.fast || lv < c.v0 - 3) && gap < 60 ? (room(c.lane - 1) >= room(c.lane + 1) ? Math.max(low, c.lane - 1) : Math.min(high, c.lane + 1)) : clamp(c.lane + (Math.random() < 0.5 ? -1 : 1), low, high), lat = laneLat(c, n);
        const free = this.cars.every((o) => o === c || (Math.abs(o.lat - lat) > 2.4 && Math.abs(o.tLat - lat) > 2.4) || Math.abs(o.s - c.s) > (o.L + c.L) / 2 + (c.loco ? 1.6 : 4) + Math.max(0, (o.s < c.s === c.dir > 0 ? o.v - c.v : c.v - o.v)) * (c.loco ? 0.75 : 1.6)) && (Math.abs(player.lat - lat) > 2.2 || Math.abs(player.s - c.s) > 10 || c.hitched || caza);
        if (n !== c.lane && free && (back || caza || paso || gap < 40 || Math.random() < (c.loco ? 0.75 : 0.4)) && (back || c.v > 3)) { c.lane = n; c.tLat = lat; if (!c.loco) c.blink = 2.2; else if (Math.abs(rel) < 45 && c.dir > 0) this._bocina(c); }
      }
      c.blink -= dt; if ((calzada.e.value || calzada.c.value.x) && !c.pump && !c.caza && !c.quieto) c.tLat = this._darsena(c) ?? laneLat(c, c.lane); // el carril se corre donde empieza la ciclovía, y el ómnibus se arrima a la parada
      const old = c.lat; c.lat += clamp(c.tLat - c.lat, -1, 1) * Math.min(1, dt * (caza ? 3.4 : c.hitched ? 2.2 : c.loco ? 2.5 : 1.5)); if (c.pump) this._toPump(c, way);
      const vl = (c.lat - old) / Math.max(dt, 1e-4);
      c.yaw = damp(c.yaw, Math.atan2(vl, Math.max(c.v, 4)) * c.dir, 6, dt);
      c.brake = damp(c.brake, a < -0.9 ? 1 : 0, 10, dt); c.pitch = damp(c.pitch, clamp(a, -6, 3) * 0.0055, 5, dt); c.roll = damp(c.roll, -vl * 0.012 * c.dir + this.path.curvature(c.s) * c.v * 0.12, 4, dt);

      this._dibuja(c, dt, rel, weather, puddles, rain);
    }
    this._updateLights(player);
  }

  /** Pone el vehículo en su lugar: transformación, luces y agua de las ruedas. */
  _dibuja(c, dt, rel, weather, puddles, rain) {
    const half = calzada.half(c.s); {
      const g = c.veh.group; this.path.toWorld(c.s, c.lat, c.pump || c.reserva ? 0.13 * smoothstep(half - 0.5, half + 1.5, Math.abs(c.lat)) : 0, g.position);
      g.rotation.y = -this.path.heading(c.s) + (c.dir < 0 ? Math.PI : 0) - c.yaw;
      const bump = Math.sin(c.s * 0.9 + c.i) * 0.006 * Math.min(1, c.v / 15);
      c.veh.chassis.rotation.set(c.pitch, 0, c.roll); c.veh.chassis.position.y = bump + (c.salto ?? 0); if (c.salto) c.salto = Math.max(0, c.salto - dt * 0.5);
      const near = Math.abs(rel) < 420; g.visible = near;
      if (near) { c.veh.setLod(pickLod(camDist(rel, c.L / 2), c.veh.lod, LOD_DIST.car)); c.veh.roll(c.v * dt); c.veh.tick?.(dt, c); }
      const blinkOn = c.blink > 0 && Math.sin(c.blink * 14) > 0 ? 0.5 : 0;
      c.tail = 0.42 + c.brake * 1.25 + blinkOn; c.veh.tail = c.tail; c.veh.head = this.headLevel;

      // --- spray: abanicos de agua desde las ruedas, más densos sobre charcos
      if ((rain > 0.02 || puddles > 0.02) && Math.abs(rel) < 75 && c.v > 5) {
        const w = waterAt(c.lat + 0.8, c.s, puddles, half), k = 0.35 * smoothstep(7, 26, c.v) * rain + 1.25 * w * smoothstep(4, 18, c.v); // sobre un charco salpica aunque ya no llueva
        weather.wheelSpray(c, c.hitched ? k * 0.42 : k, dt); // enganchado va justo delante: menos bruma para ver la pista
      }
    }
  }

  _bocina(c) { if (c.honk > 0) return; c.honk = 3.5; this.onHonk?.(c); if (Math.random() < 0.6) this.onTaxi?.(c); }
  /** Donde se estaciona, la parada es el hueco sin autos: el ómnibus se arrima al cordón y deja pasar. */
  _darsena(c) { if (c.dir < 0 || c.veh.kind !== 'bus' || c.hitched || !calzada.estaciona(c.s)) return null; const q = c.en ?? c.va, d = q ? q.s - c.s - c.L / 2 : 1e9; return d > -3 && d < 27 ? calzada.half(c.s) - 1.5 : null; }
  /** Metros hasta la próxima parada donde este ómnibus tiene que levantar gente. Con el jugador lejos espera, así se ve subir a los pasajeros. */
  _parada(c, dt, high, rel) {
    if (c.sube > 0) { c.espera -= dt; if (rel < 75 || c.espera < 0) c.sube -= dt; if (c.sube <= 0 && c.lat - laneLat(c, c.lane) > 2 && this.cars.some((o) => o !== c && o.dir > 0 && Math.abs(o.lat - laneLat(c, c.lane)) < 1.7 && o.s - o.L / 2 < c.s + c.L / 2 + 2 && c.s - o.s < (c.L + o.L) / 2 + 1.5 + o.v * 1.3)) c.sube = 0.3; /* espera el hueco para salir */ if (c.sube <= 0) { c.va = null; c.hecha = c.en; c.en.bus = null; c.en = null; return Infinity; } return 0; }
    for (const q of this.paradas) {
      const d = q.s - c.s - c.L / 2; if (q === c.hecha || q.bus || d < -1.2 || d > 90) continue; if (c.lane !== high) { c.tLane = Math.min(c.tLane, 0.2); continue; }
      if (c.va !== q && (c.v * c.v) / (2 * Math.max(d, 0.3)) > 3) continue; c.va = q; if (d < 2.4 && c.v < 0.6 && Math.abs(c.lat - c.tLat) < 0.3) { c.en = q; q.bus = c; c.sube = 6; c.espera = 11; } return Math.max(0, d);
    }
    return Infinity;
  }
  /** Cada tanto ya hay uno cargando gente en la parada que viene. */
  _trae(ps) {
    for (const q of this.paradas) {
      const d = q.s - ps; if (q.vista || d < 215 || d > 300) continue; q.vista = true; if (Math.random() > 0.75 || q.bus) continue;
      const c = this.cars.find((o) => o.veh.kind === 'bus' && !o.fuera && !o.hitched && !o.caza && (o.s < -1e5 || o.s - ps < -30 || o.s - ps > 320)); if (!c) return; const s = q.s - c.L / 2 - 0.6, k = calzada.lanes(s) - 1; if (this._cierre({ dir: 1, L: c.L, v: 0 }, s)) continue;
      Object.assign(c, { s: -1e6, off: false, cool: 0, dir: 1, fast: false, lane: k }); const lat = calzada.estaciona(s) ? calzada.half(s) - 1.5 : c.dir * (calzada.eje(s) + 1.75 + 3.5 * k); if (this.cars.some((o) => o !== c && Math.abs(o.s - s) < (o.L + c.L) / 2 + 9 && Math.abs(o.lat - lat) < 2.6)) { c.cool = 1; continue; }
      if (c.en) c.en.bus = null; Object.assign(c, { s, lat, tLat: lat, v: 0, v0: 10 + Math.random() * 3, nerve: 24, tLane: 9, yaw: 0, pitch: 0, roll: 0, brake: 1, blink: 0, passed: false, parado: 0, stopping: false, en: q, sube: 6, espera: 16, hecha: null, sirena: false }); q.bus = c; this._pinta(c);
    }
  }

  /** Lomada cerca: se frena antes de pasarla. */
  _loma(c) { return this.obras?.lomas.some((l) => { const d = (l.s - c.s) * c.dir; return d > -c.L / 2 && d < 6 + c.v * 1.6; }); }
  /** Metros hasta donde se termina el carril de afuera. */
  _boca(c) { const o = this._cierre(c), d = c.dir > 0 ? calzada.from - c.s : c.s - calzada.to; return o ? Math.min(d < 0 ? 1e9 : d, c.dir > 0 ? o.s0 - c.s : c.s - o.s1) : d; }

  /** Mano única: el que sigue a contramano frena antes del final, y el que viene de frente dobla hacia la estación. */
  _wayStop(c, way) {
    if (c.dir > 0) return c.lat < 0.6 && c.s < way[1] + 4 ? Math.max(0, way[1] - c.s - c.L / 2) : Infinity;
    const d = c.s - way[1]; if (d > 80 || d < -40) return Infinity;
    if (!c.pump) { const P = this.pumps, k = P.findIndex((p, i) => !p.car && (i > 1 || !P[i + 2].car)); const last = calzada.lanes(c.s) - 1, out = laneLat(c, last), room = this.cars.every((o) => o === c || o.dir > 0 || Math.min(Math.abs(o.lat - out), Math.abs(o.tLat - out)) > 2.4 || Math.abs(o.s - c.s) > (o.L + c.L) / 2 + 5 + Math.abs(o.v - c.v) * 1.2); if (k >= 0 && (room || Math.abs(c.lat - out) < 0.5)) { c.pump = P[k]; c.pump.car = c; c.lane = last; c.tLat = out; c.blink = 4; } }
    return Math.max(0, c.pump ? c.s - c.pump.s : d - 4 - c.L / 2);
  }
  /** Entrada a la estación: una curva suave desde el carril de afuera hasta el surtidor. */
  _toPump(c, way) { const u = smoothstep(0, 1, (way[1] + 5 - c.s) / 14); if (u <= 0) c.latIn = c.lat; else c.lat = (c.latIn ??= laneLat(c, calzada.lanes(c.s) - 1)) + (c.pump.lat - c.latIn) * u; }

  _updateLights(player) {
    const near = this._sorted ??= [...this.cars];
    near.sort((a, b) => Math.abs(a.s - player.s - 12) - Math.abs(b.s - player.s - 12));
    for (let i = 0; i < MAX_ROAD_CARS; i++) {
      const c = near[i]; if (!c) { this.u.uCars.value[i].set(0, 0, 0, 0); continue; }
      this.u.uCars.value[i].set(c.lat, c.s, c.W / 2, c.L / 2); const luz = c.esp?.derecha ? 0 : this.glow; this.u.uCarFx.value[i].set(c.dir, c.tail * 2.6 * luz, 4.2 * this.headLevel * luz, c.v);
    }
    let n = 0;
    const S0 = this.sirenas.find((c) => Math.abs(c.s - player.s) < 60 && c.veh.group.visible), rojo = this.brakeLights[1].color;
    for (const c of near) {
      if (n > 1) break; if (c.dir < 0 || c.esp?.derecha) continue; if (n && S0) break;
      const l = this.brakeLights[n++]; this.path.toWorld(c.s - c.L / 2 + 0.35, c.lat, 0.75, l.position); l.intensity = c.tail * 5; // dentro de la carrocería: ilumina la calle y a los demás, no su propia chapa (ahí el brillo saltaba al cambiar de LOD)
    }
    rojo.set(0xff1408); if (S0) { const l = this.brakeLights[1], f = performance.now() * 0.0026 % 1; if (S0.esp.tipo === 'patrulla' && f > 0.5) rojo.set(0x1846ff); this.path.toWorld(S0.s + 0.4 * S0.dir, S0.lat, S0.veh.height + 0.9, l.position); l.intensity = (f * 2 % 1) < 0.45 ? 34 : 2; } // la baliza tiñe la calle
    const M = TrafficSystem._m, q = TrafficSystem._q, p = TrafficSystem._p, S = TrafficSystem._s, e = TrafficSystem._e;
    this.cars.forEach((c, i) => {
      const v = c.veh.spec, hy = v.H ? 0.78 : v.belt - 0.2, ty = v.H ? 1.1 : v.belt - 0.1, h = this.path.heading(c.s), vis = c.veh.group.visible && !c.esp?.derecha ? 1 : 0;
      [-1, 1].forEach((sd, k) => {
        this.path.toWorld(c.s + c.dir * (c.L / 2 + 0.06), c.lat + sd * (c.W / 2 - 0.3), hy, p); q.setFromEuler(e.set(0, -h + (c.dir > 0 ? Math.PI : 0), 0)); this.headHalo.setMatrixAt(i * 2 + k, M.compose(p, q, S.setScalar(1.8 * vis)));
        this.path.toWorld(c.s - c.dir * (c.L / 2 + 0.06), c.lat + sd * (c.W / 2 - 0.28), ty, p); q.setFromEuler(e.set(0, -h + (c.dir > 0 ? 0 : Math.PI), 0)); this.tailHalo.setMatrixAt(i * 2 + k, M.compose(p, q, S.setScalar((0.7 + c.tail * 0.6) * vis)));
      });
    });
    this.headHalo.instanceMatrix.needsUpdate = this.tailHalo.instanceMatrix.needsUpdate = true;
  }

  /** En persecución: el carril con lugar que más acerca al perseguido. */
  _carrilCaza(c, low, high, room) {
    let mejor = c.lane, menos = 1e9; for (let k = Math.max(low, c.lane - 1); k <= Math.min(high, c.lane + 1); k++) { const q = Math.abs(laneLat(c, k) - c.caza.lat) * 2.2 + Math.max(0, 26 - room(k)) + (k === c.lane ? 0 : 0.6); if (q < menos) { menos = q; mejor = k; } } return mejor;
  }

  /** Mejor paragolpes a mano para engancharse, o null. */
  hitchTarget(p) {
    let best = null, bd = 1e9;
    for (const c of this.cars) {
      if (c.dir < 0 || c.v < 5 || (c.stopping && c.v < c.v0 * 0.8)) continue; // uno parado o por parar no te lleva a ningún lado
      const gap = c.s - c.L / 2 - p.s, dl = Math.abs(c.lat - p.lat);
      if (gap < -1.2 || gap > 4.6 + Math.max(0, c.v - p.v) * 0.22 || dl > c.W / 2 + 1.35 || Math.abs(c.v - p.v) > 24) continue;
      const d = gap + dl; if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  /** Superficie pisable (techos) bajo el punto dado. */
  deckAt(s, lat) {
    for (const c of this.cars) {
      if (c.veh.chico) continue; const d = (s - c.s) * c.dir; if (Math.abs(d) > c.L / 2 || Math.abs(lat - c.lat) > c.W / 2) continue;
      return { car: c, y: c.veh.deck(c.L / 2 - d) };
    }
    return null;
  }
}
TrafficSystem._m = new THREE.Matrix4(); TrafficSystem._q = new THREE.Quaternion(); TrafficSystem._p = new THREE.Vector3(); TrafficSystem._s = new THREE.Vector3(); TrafficSystem._e = new THREE.Euler();
