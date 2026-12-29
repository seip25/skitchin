import * as THREE from 'three';
import { HILL_GLSL } from '../world/Relieve.js';
import { calzada } from '../world/Calzada.js';
import { LAYER_NO_REFLECT, MAX_ROAD_CARS } from '../config.js';
import { clamp, damp, smoothstep, waterAt } from '../utils/math.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { Vehicle } from './VehicleFactory.js';

const laneLat = (c, k) => c.dir * (calzada.eje(c.s) + 1.75 + 3.5 * k); // carril 0 junto al eje; en mano única, los negativos invaden la otra mitad
// Surtidores de la segunda estación del Cerro: adonde doblan los autos que vienen de frente al empezar la mano única.
const PUMPS = [[1131, -19.4], [1131, -25.8], [1141, -19.4], [1141, -25.8]];

const FLEET = ['sedan', 'van', 'taxi', 'sport', 'suv', 'pickup', 'bus', 'sedan', 'truck', 'suv', 'taxi', 'sedan', 'sport', 'van', 'pickup', 'suv', 'sedan', 'taxi', 'bus', 'suv'];

const MAX_CARS = { 3: 20, 2: 15, 1: 9 }, MAX_HEAD_ON = { 3: 4, 2: 4, 1: 3 }; // autos a la vez según los carriles por mano

/** Tráfico con object pooling: cada vehículo se recicla delante o detrás del jugador. */
export class TrafficSystem {
  constructor(scene, path, roadUniforms) {
    this.path = path; this.u = roadUniforms;
    this.group = new THREE.Group(); scene.add(this.group);
    this.cars = FLEET.map((kind, i) => {
      const veh = new Vehicle(kind); this.group.add(veh.group);
      return { veh, i, L: veh.length, W: veh.width, s: 0, lat: 0, tLat: 0, v: 0, v0: 0, dir: 1, lane: 0, tLane: 3, brake: 0, yaw: 0, pitch: 0, roll: 0, blink: 0, hitched: false, honk: 0, passed: false };
    });
    this._halos();
    // Luces reales de freno: bañan de rojo al patinador cuando va detrás de un auto.
    this.brakeLights = [0, 1].map(() => { const l = new THREE.PointLight(0xff1408, 0, 9, 1.8); scene.add(l); return l; });
    this.onHonk = null;
  }

  /** Aplica diseño de ómnibus STM, taxis negro/amarillo y chapas Mercosur en los barrios de Uruguay. */
  setStage(stage) {
    const region = stage.real ? 'uy' : 'intl';
    for (const c of this.cars) c.veh.setRegion(region);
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
      const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, FLEET.length * 2); m.frustumCulled = false; m.layers.set(layer); this.group.add(m); return m;
    };
    this.headHalo = mk([1, 0.92, 0.78], 1.5, 0); this.tailHalo = mk([1, 0.05, 0.025], 1.1, LAYER_NO_REFLECT);
  }

  reset(playerS, difficulty = 1) {
    this.difficulty = difficulty;
    this.cars.forEach((c) => { c.hitched = false; c.s = -1e6; c.cool = 0; c.off = false; });
    this.cars.forEach((c, i) => this._spawn(c, playerS, 35 + i * 30));
  }

  /** Carril más a la izquierda que puede usar este auto: en mano única tiene toda la calzada, y vuelve a su mitad antes del final. */
  _lowLane(c, s = c.s) { const w = this.way; return w && c.dir > 0 && s > w[0] + 8 && s < w[1] - 55 - c.v * 3.2 ? -calzada.lanes(s) : 0; }
  /** Carril más a la derecha que puede usar: antes de un angostamiento ya cuenta el tramo que viene. */
  _highLane(c, s = c.s) { return Math.min(calzada.lanes(s), calzada.lanes(s + c.dir * (45 + c.v * 3))) - 1; }

  _spawn(c, ps, at = null) {
    if (c.pump) { c.pump.car = null; c.pump = null; }
    const heavy = c.L > 7, lanes = calzada.lanes(ps), max = MAX_CARS[lanes];
    const on = this.cars.filter((o) => o !== c && !o.off && (o.s > -1e5 || o.cool > 0)), same = on.filter((o) => o.dir > 0);
    c.off = on.length >= max; if (c.off) { c.s = -1e6; c.v = 0; c.cool = 0.5 + Math.random(); return; } // calle angosta: menos autos
    c.dir = !heavy && on.length - same.length < MAX_HEAD_ON[lanes] && (same.length >= max - MAX_HEAD_ON[lanes] || Math.random() < 0.4) ? -1 : 1; c.stopping = false; const way = this.way, a0 = ps + (at ?? 260); if (c.dir < 0 && way && a0 > way[0] - 30 && a0 + (at === null ? 240 : 20) < way[1] + 60) c.dir = 1; c.rude = Math.random() < 0.3;
    // De cada 10 autos de tu mano, 6 rápidos (te pasan y hay que cazarlos al vuelo) y 4 lentos (los que estorban). Se cuenta
    // lo que hay en la calle: los lentos duran más a la vista y, con un sorteo, terminarían siendo mayoría.
    c.fast = c.dir > 0 && !heavy && same.filter((o) => o.fast).length < 0.6 * (same.length + 1);
    c.v0 = c.dir < 0 ? 16 + Math.random() * 8 : c.fast ? 22 + Math.random() * 6 : 8.5 + Math.random() * 3.5;
    if (c.veh.kind === 'sport' && c.fast) c.v0 += 4;
    c.nerve = 23 + Math.random() * 6; // velocidad a la que huye con alguien colgado
    for (let n = 0; n < 12; n++) {
      // Los rápidos llegan por detrás (los ves venir en el retrovisor), los lentos aparecen adelante.
      const behind = c.fast && (at === null || Math.random() < 0.6);
      c.s = behind ? ps - 52 - Math.random() * 58 : at !== null ? ps + at + Math.random() * 20 : ps + 260 + Math.random() * 240;
      // Los lentos van por la derecha, casi siempre.
      const top = this._highLane(c); c.lane = c.dir < 0 ? Math.floor(Math.random() * 3) : c.fast ? (Math.random() < 0.75 ? Math.floor(Math.random() * 2) : 2) : Math.random() < 0.8 ? 1 + Math.floor(Math.random() * 2) : 0; if (c.lane > top) c.lane = c.dir < 0 ? Math.floor(Math.random() * (top + 1)) : top;
      c.v = c.v0; const low = this._lowLane(c); if (low < 0 && Math.random() < 0.5) c.lane = -1 - Math.floor(Math.random() * -low); c.lat = laneLat(c, c.lane);
      if (c.dir < 0 && way && c.s > way[0] - 10 && c.s < way[1] + 50) { if (n === 11) { c.s = -1e6; c.cool = 0.4 + Math.random(); } continue; } // nadie de frente en la mano única
      if (this.cars.every((o) => o === c || Math.abs(o.lat - c.lat) > 2 || Math.abs(o.s - c.s) > 12 + (o.L + c.L) / 2)) break;
      if (n === 11) { c.s = -1e6; c.cool = 0.8 + Math.random(); break; } // sin lugar libre: espera a poder reaparecer sin superponerse
    }
    c.v = c.v0; c.tLat = c.lat;
    if (c.fast) { const l = this._leader(c, c.lat, { s: -1e6, lat: 0, y: 0, v: 0 }); if (l.gap < 90) c.v = Math.min(c.v, Math.sqrt(l.v * l.v + 5 * Math.max(0, l.gap - 8))); const st = this.crossings?.stopFor(c) ?? 1e9; if (st < 60) c.v = Math.min(c.v, Math.sqrt(6 * Math.max(0, st))); } // no aparecer lanzado contra una fila
 c.tLane = 3 + Math.random() * 9; c.brake = 0; c.passed = false; c.yaw = 0; c.blink = 0;
    c.veh.repaint(Math.random);
  }

  _leader(c, lat, player) {
    let gap = 1e9, v = 0, isPlayer = false;
    const test = (s, l, half, ov, pl = false) => { const d = (s - c.s) * c.dir; if (d > 0 && Math.abs(l - lat) < 1.75) { const g = d - half - c.L / 2; if (g < gap) { gap = g; v = ov; isPlayer = pl; } } };
    const own = lat === c.lat && !c.pump; // también cuenta el que se está metiendo en este carril, y el que ya está en el carril al que voy
    for (const o of this.cars) if (o !== c && o.dir === c.dir) test(o.s, Math.abs(o.lat - lat) < 1.75 || o.pump ? o.lat : Math.abs(o.tLat - lat) < 1.75 || (own && Math.abs(o.lat - c.tLat) < 1.75) ? lat : o.lat, o.L / 2, o.v);
    const caido = player.mode === 'crash'; if ((c.dir > 0 || caido) && !c.hitched && (player.y < 0.9 || caido)) test(player.s, player.lat, 0.4, c.dir > 0 ? player.v : 0, true);
    if (!c.hitched) for (const r of this.caidos ?? []) test(r.s, r.lat, 0.5, c.dir > 0 ? r.v : 0); // frenan por el que quedó tirado
    return { gap, v, player: isPlayer };
  }

  update(dt, player, weather, settings) {
    this.playerV = player.v;
    const puddles = settings.level('puddles'), rain = settings.level('rain');
    for (const c of this.cars) {
      if ((c.cool -= dt) > 0) { c.veh.group.visible = false; continue; }
      const rel = c.s - player.s;
      if (!c.hitched && (rel < (c.fast ? -115 : -80) || rel > (c.fast ? 370 : 540))) this._spawn(c, player.s); if (c.s < -1e5) { c.veh.group.visible = false; continue; }
      // --- IDM: distancia de seguridad + velocidad deseada
      let { gap, v: lv, player: stuck } = this._leader(c, c.lat, player); let stop = this.crossings?.stopFor(c) ?? Infinity; c.stopping = stop < 60 && stop <= gap + 14 && c.v > 0.5;
      const low = this._lowLane(c), high = this._highLane(c), way = this.way, half = calzada.half(c.s);
      if (way) stop = Math.min(stop, this._wayStop(c, way));
      if (c.lane > high) stop = Math.min(stop, Math.max(0, (c.dir > 0 ? calzada.from - c.s : c.s - calzada.to) - c.L / 2 - 2)); // sin lugar para entrar en el carril que sigue: espera
      if (stop + 2.2 < gap) { gap = stop + 2.2; lv = 0; stuck = false; } const dv = c.v - lv, want = c.hitched ? Math.max(c.nerve, c.v0 * 1.1 + 4) : c.pump && c.s < way[1] + 34 ? 7 : c.v0;
      const line = lv === 0 && stop + 2.2 === gap, star = 2.6 + Math.max(0, c.v * (line ? 0.5 : 0.85) + (c.v * dv) / (line ? 8.5 : 5)), pull = c.fast ? 3.4 : 2.2, a = clamp(pull * (1 - Math.pow(c.v / want, 4) - (gap < 1e8 ? Math.pow(star / Math.max(gap, 0.4), 2) : 0)), -9, 3.6);
      c.v = Math.max(0, c.v + a * dt); c.s += c.v * c.dir * dt; c.acc = a;
      if (a < -5 && stop === Infinity && c.honk <= 0 && Math.abs(player.s - c.s) < 40 && c.dir > 0 && player.s > c.s) { this.onHonk?.(c); c.honk = 4; } c.honk -= dt;
      // --- cambio de carril
      c.tLane -= dt * ((stuck && gap < 20) || (c.fast && gap < 38 && lv < c.v0 - 4 && lv > 2) ? 7 : 1); // si le tapas el paso, te rebasa
      const back = c.lane < low || c.lane > high; if (back) c.tLane = Math.min(c.tLane, 0.25); // se termina la mano única: volver a la derecha
      if (c.tLane < 0 && !c.pump) {
        c.tLane = back ? 0.3 : 4 + Math.random() * 9;
        // El rápido busca el carril con más lugar por delante; los demás cambian porque sí.
        const room = (k) => (k < low || k > high ? -1 : this._leader(c, laneLat(c, k), player).gap), n = back ? c.lane + (c.lane < low ? 1 : -1) : c.fast && gap < 60 ? (room(c.lane - 1) >= room(c.lane + 1) ? Math.max(low, c.lane - 1) : Math.min(high, c.lane + 1)) : clamp(c.lane + (Math.random() < 0.5 ? -1 : 1), low, high), lat = laneLat(c, n);
        const free = this.cars.every((o) => o === c || (Math.abs(o.lat - lat) > 2.4 && Math.abs(o.tLat - lat) > 2.4) || Math.abs(o.s - c.s) > (o.L + c.L) / 2 + 4 + Math.max(0, (o.s < c.s === c.dir > 0 ? o.v - c.v : c.v - o.v)) * 1.6) && (Math.abs(player.lat - lat) > 2.2 || Math.abs(player.s - c.s) > 10 || c.hitched);
        if (n !== c.lane && free && (back || gap < 40 || Math.random() < 0.4) && (back || c.v > 3)) { c.lane = n; c.tLat = lat; c.blink = 2.2; }
      }
      c.blink -= dt; if (calzada.e.value && !c.pump) c.tLat = laneLat(c, c.lane); // el carril se corre donde empieza la ciclovía
      const old = c.lat; c.lat += clamp(c.tLat - c.lat, -1, 1) * Math.min(1, dt * (c.hitched ? 2.2 : 1.5)); if (c.pump) this._toPump(c, way);
      const vl = (c.lat - old) / Math.max(dt, 1e-4);
      c.yaw = damp(c.yaw, Math.atan2(vl, Math.max(c.v, 4)) * c.dir, 6, dt);
      c.brake = damp(c.brake, a < -0.9 ? 1 : 0, 10, dt); c.pitch = damp(c.pitch, clamp(a, -6, 3) * 0.0055, 5, dt); c.roll = damp(c.roll, -vl * 0.012 * c.dir + this.path.curvature(c.s) * c.v * 0.12, 4, dt);

      // --- transformación
      const g = c.veh.group; this.path.toWorld(c.s, c.lat, c.pump ? 0.13 * smoothstep(half - 0.5, half + 1.5, Math.abs(c.lat)) : 0, g.position);
      g.rotation.y = -this.path.heading(c.s) + (c.dir < 0 ? Math.PI : 0) - c.yaw;
      const bump = Math.sin(c.s * 0.9 + c.i) * 0.006 * Math.min(1, c.v / 15);
      c.veh.chassis.rotation.set(c.pitch, 0, c.roll); c.veh.chassis.position.y = bump;
      const near = Math.abs(rel) < 420; g.visible = near;
      if (near) { c.veh.setLod(pickLod(camDist(rel, c.L / 2), c.veh.lod, LOD_DIST.car)); c.veh.roll(c.v * dt); }
      const blinkOn = c.blink > 0 && Math.sin(c.blink * 14) > 0 ? 0.5 : 0;
      c.tail = 0.42 + c.brake * 1.25 + blinkOn; c.veh.tail = c.tail; c.veh.head = this.headLevel;

      // --- spray: abanicos de agua desde las ruedas, más densos sobre charcos
      if ((rain > 0.02 || puddles > 0.02) && Math.abs(rel) < 75 && c.v > 5) {
        const w = waterAt(c.lat + 0.8, c.s, puddles, half), k = 0.35 * smoothstep(7, 26, c.v) * rain + 1.25 * w * smoothstep(4, 18, c.v); // sobre un charco salpica aunque ya no llueva
        weather.wheelSpray(c, c.hitched ? k * 0.42 : k, dt); // enganchado va justo delante: menos bruma para ver la pista
      }
    }
    this._updateLights(player);
  }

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
      this.u.uCars.value[i].set(c.lat, c.s, c.W / 2, c.L / 2); this.u.uCarFx.value[i].set(c.dir, c.tail * 2.6 * this.glow, 4.2 * this.headLevel * this.glow, c.v);
    }
    let n = 0;
    for (const c of near) {
      if (n > 1) break; if (c.dir < 0) continue;
      const l = this.brakeLights[n++]; this.path.toWorld(c.s - c.L / 2 + 0.35, c.lat, 0.75, l.position); l.intensity = c.tail * 5; // dentro de la carrocería: ilumina la calle y a los demás, no su propia chapa (ahí el brillo saltaba al cambiar de LOD)
    }
    const M = TrafficSystem._m, q = TrafficSystem._q, p = TrafficSystem._p, S = TrafficSystem._s, e = TrafficSystem._e;
    this.cars.forEach((c, i) => {
      const v = c.veh.spec, hy = v.H ? 0.78 : v.belt - 0.2, ty = v.H ? 1.1 : v.belt - 0.1, h = this.path.heading(c.s), vis = c.veh.group.visible ? 1 : 0;
      [-1, 1].forEach((sd, k) => {
        this.path.toWorld(c.s + c.dir * (c.L / 2 + 0.06), c.lat + sd * (c.W / 2 - 0.3), hy, p); q.setFromEuler(e.set(0, -h + (c.dir > 0 ? Math.PI : 0), 0)); this.headHalo.setMatrixAt(i * 2 + k, M.compose(p, q, S.setScalar(1.8 * vis)));
        this.path.toWorld(c.s - c.dir * (c.L / 2 + 0.06), c.lat + sd * (c.W / 2 - 0.28), ty, p); q.setFromEuler(e.set(0, -h + (c.dir > 0 ? 0 : Math.PI), 0)); this.tailHalo.setMatrixAt(i * 2 + k, M.compose(p, q, S.setScalar((0.7 + c.tail * 0.6) * vis)));
      });
    });
    this.headHalo.instanceMatrix.needsUpdate = this.tailHalo.instanceMatrix.needsUpdate = true;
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
      const d = (s - c.s) * c.dir; if (Math.abs(d) > c.L / 2 || Math.abs(lat - c.lat) > c.W / 2) continue;
      return { car: c, y: c.veh.deck(c.L / 2 - d) };
    }
    return null;
  }
}
TrafficSystem._m = new THREE.Matrix4(); TrafficSystem._q = new THREE.Quaternion(); TrafficSystem._p = new THREE.Vector3(); TrafficSystem._s = new THREE.Vector3(); TrafficSystem._e = new THREE.Euler();
