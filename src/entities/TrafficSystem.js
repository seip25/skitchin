import * as THREE from 'three';
import { LANES_ONCOMING, LANES_SAME, LAYER_NO_REFLECT, MAX_ROAD_CARS } from '../config.js';
import { clamp, damp, smoothstep, waterAt } from '../utils/math.js';
import { Vehicle } from './VehicleFactory.js';

const FLEET = ['sedan', 'van', 'taxi', 'sport', 'suv', 'pickup', 'bus', 'sedan', 'truck', 'suv', 'taxi', 'sedan', 'sport', 'van', 'pickup', 'suv', 'sedan', 'taxi', 'van', 'suv'];

/** Tráfico con object pooling: cada vehículo se recicla delante o detrás del jugador. */
export class TrafficSystem {
  constructor(scene, path, roadUniforms) {
    this.path = path; this.u = roadUniforms;
    this.group = new THREE.Group(); scene.add(this.group);
    this.cars = FLEET.map((kind, i) => {
      const veh = new Vehicle(kind); this.group.add(veh.group);
      return { veh, i, L: veh.length, W: veh.width, s: 0, lat: 0, v: 0, v0: 0, dir: 1, lane: 0, tLane: 3, brake: 0, yaw: 0, pitch: 0, roll: 0, blink: 0, hitched: false, honk: 0, passed: false };
    });
    this._halos();
    // Luces reales de freno: bañan de rojo al patinador cuando va detrás de un auto.
    this.brakeLights = [0, 1].map(() => { const l = new THREE.PointLight(0xff1408, 0, 9, 1.8); scene.add(l); return l; });
    this.onHonk = null;
  }

  /** De día los faros quedan en luz de posición y casi no tiñen el asfalto. */
  setLook(look) { this.headLevel = 0.22 + 0.78 * look.lamps; this.glow = 0.25 + 0.75 * look.lamps; this.headHalo.material.uniforms.uGain.value = 1.5 * look.lamps; this.tailHalo.material.uniforms.uGain.value = 1.1 * (0.3 + 0.7 * look.lamps); }

  _halos() {
    const mk = (color, gain, layer) => {
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uColor: { value: new THREE.Color(...color) }, uGain: { value: gain } },
        vertexShader: `varying vec2 q; varying float a; void main(){ q = uv * 2.0 - 1.0; vec4 w = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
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
    this.cars.forEach((c) => { c.hitched = false; c.s = -1e6; });
    this.cars.forEach((c, i) => this._spawn(c, playerS, 35 + i * 30));
  }

  _spawn(c, ps, at = null) {
    const heavy = c.L > 7;
    c.dir = Math.random() < 0.3 && !heavy ? -1 : 1;
    const lanes = c.dir > 0 ? LANES_SAME : LANES_ONCOMING;
    // Mitad lentos (los alcanzas empujando), mitad rápidos (te pasan y hay que cazarlos al vuelo).
    c.v0 = heavy ? 11 + Math.random() * 3 : c.dir < 0 ? 17 + Math.random() * 9 : Math.random() < 0.5 ? 10.5 + Math.random() * 3.5 : 18 + Math.random() * 7;
    if (c.veh.kind === 'sport' && c.v0 > 16) c.v0 += 5;
    c.nerve = 22 + Math.random() * 7; // velocidad a la que huye con alguien colgado
    for (let n = 0; n < 12; n++) {
      c.lane = heavy ? 1 + Math.floor(Math.random() * 2) : Math.floor(Math.random() * 3); c.lat = lanes[c.lane];
      // Los rápidos llegan por detrás (los ves venir en el retrovisor), los lentos aparecen adelante.
      const behind = at === null && c.dir > 0 && c.v0 > this.playerV + 2 && Math.random() < 0.7;
      c.s = at !== null ? ps + at + Math.random() * 20 : behind ? ps - 78 - Math.random() * 30 : ps + 260 + Math.random() * 240;
      if (this.cars.every((o) => o === c || Math.abs(o.lat - c.lat) > 2 || Math.abs(o.s - c.s) > 12 + (o.L + c.L) / 2)) break;
      if (n === 11) c.s += 160;
    }
    c.v = c.v0; c.tLat = c.lat; c.tLane = 3 + Math.random() * 9; c.brake = 0; c.passed = false; c.yaw = 0; c.blink = 0;
    c.veh.repaint(Math.random);
  }

  _leader(c, lat, player) {
    let gap = 1e9, v = 0, isPlayer = false;
    const test = (s, l, half, ov, pl = false) => { const d = (s - c.s) * c.dir; if (d > 0 && Math.abs(l - lat) < 1.75) { const g = d - half - c.L / 2; if (g < gap) { gap = g; v = ov; isPlayer = pl; } } };
    for (const o of this.cars) if (o !== c && o.dir === c.dir) test(o.s, o.lat, o.L / 2, o.v);
    if (c.dir > 0 && !c.hitched && player.y < 0.9) test(player.s, player.lat, 0.4, player.v, true);
    return { gap, v, player: isPlayer };
  }

  update(dt, player, weather, settings) {
    this.playerV = player.v;
    const puddles = settings.level('puddles'), rain = settings.level('rain');
    for (const c of this.cars) {
      const rel = c.s - player.s;
      if (!c.hitched && (rel < -115 || rel > 540)) this._spawn(c, player.s);
      // --- IDM: distancia de seguridad + velocidad deseada
      const { gap, v: lv, player: stuck } = this._leader(c, c.lat, player), dv = c.v - lv, want = c.hitched ? Math.max(c.nerve, c.v0 * 1.1 + 4) : c.v0;
      const star = 2.6 + Math.max(0, c.v * 0.85 + (c.v * dv) / 5), a = clamp(2.2 * (1 - Math.pow(c.v / want, 4) - (gap < 1e8 ? Math.pow(star / Math.max(gap, 0.4), 2) : 0)), -9, 2.6);
      c.v = Math.max(0, c.v + a * dt); c.s += c.v * c.dir * dt; c.acc = a;
      if (a < -5 && c.honk <= 0 && Math.abs(player.s - c.s) < 40 && c.dir > 0 && player.s > c.s) { this.onHonk?.(c); c.honk = 4; } c.honk -= dt;
      // --- cambio de carril
      c.tLane -= dt * (stuck && gap < 20 ? 7 : 1); // si le tapas el paso, te rebasa
      const lanes = c.dir > 0 ? LANES_SAME : LANES_ONCOMING;
      if (c.tLane < 0) {
        c.tLane = 4 + Math.random() * 9;
        const n = clamp(c.lane + (Math.random() < 0.5 ? -1 : 1), 0, 2), lat = lanes[n];
        const free = this.cars.every((o) => o === c || Math.abs(o.lat - lat) > 2.4 || Math.abs(o.s - c.s) > 9 + (o.L + c.L) / 2) && (Math.abs(player.lat - lat) > 2.2 || Math.abs(player.s - c.s) > 10 || c.hitched);
        if (n !== c.lane && free && (gap < 40 || Math.random() < 0.4)) { c.lane = n; c.tLat = lat; c.blink = 2.2; }
      }
      c.blink -= dt;
      const old = c.lat; c.lat += clamp(c.tLat - c.lat, -1, 1) * Math.min(1, dt * (c.hitched ? 2.2 : 1.5));
      const vl = (c.lat - old) / Math.max(dt, 1e-4);
      c.yaw = damp(c.yaw, Math.atan2(vl, Math.max(c.v, 4)) * c.dir, 6, dt);
      c.brake = damp(c.brake, a < -0.9 ? 1 : 0, 10, dt); c.pitch = damp(c.pitch, clamp(a, -6, 3) * 0.0055, 5, dt); c.roll = damp(c.roll, -vl * 0.012 * c.dir + this.path.curvature(c.s) * c.v * 0.12, 4, dt);

      // --- transformación
      const g = c.veh.group; this.path.toWorld(c.s, c.lat, 0, g.position);
      g.rotation.y = -this.path.heading(c.s) + (c.dir < 0 ? Math.PI : 0) - c.yaw;
      const bump = Math.sin(c.s * 0.9 + c.i) * 0.006 * Math.min(1, c.v / 15);
      c.veh.chassis.rotation.set(c.pitch, 0, c.roll); c.veh.chassis.position.y = bump;
      const near = Math.abs(rel) < 420; g.visible = near;
      if (near) c.veh.roll(c.v * dt);
      const blinkOn = c.blink > 0 && Math.sin(c.blink * 14) > 0 ? 0.5 : 0;
      c.tail = 0.42 + c.brake * 1.25 + blinkOn; c.veh.tail = c.tail; c.veh.head = this.headLevel;

      // --- spray: abanicos de agua desde las ruedas, más densos sobre charcos
      if (rain > 0.02 && Math.abs(rel) < 75 && c.v > 7) {
        const w = waterAt(c.lat + 0.8, c.s, puddles), k = (0.35 + 1.5 * w) * smoothstep(7, 26, c.v) * rain;
        weather.wheelSpray(c, c.hitched ? k * 0.42 : k, dt); // enganchado va justo delante: menos bruma para ver la pista
      }
    }
    this._updateLights(player);
  }

  _updateLights(player) {
    const near = this._sorted ??= [...this.cars];
    near.sort((a, b) => Math.abs(a.s - player.s - 12) - Math.abs(b.s - player.s - 12));
    for (let i = 0; i < MAX_ROAD_CARS; i++) {
      const c = near[i]; if (!c) { this.u.uCars.value[i].set(0, 0, 0, 0); continue; }
      this.u.uCars.value[i].set(c.lat, c.s, c.W / 2, c.L / 2); this.u.uCarFx.value[i].set(c.dir, c.tail * 2.6 * this.glow, 4.2 * this.headLevel * this.glow, 0);
    }
    let n = 0;
    for (const c of near) {
      if (n > 1) break; if (c.dir < 0) continue;
      const l = this.brakeLights[n++]; this.path.toWorld(c.s - c.L / 2 - 0.06, c.lat, 0.9, l.position); l.intensity = c.tail * 5; // pegada a la chapa: no se quema a sí misma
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
      if (c.dir < 0) continue;
      const gap = c.s - c.L / 2 - p.s, dl = Math.abs(c.lat - p.lat);
      if (gap < -1.2 || gap > 4.6 || dl > c.W / 2 + 1.35 || Math.abs(c.v - p.v) > 24) continue;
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
