import { clamp, damp, waterAt } from '../utils/math.js';
import { calzada } from '../world/Calzada.js';
import { camDist, LOD_DIST, pickLod } from '../utils/lod.js';
import { Rider } from './Rider.js';

const CAST = [
  ['KUERVO', 'inline', 0x14181d, 0xb01020], ['VOLTIA', 'scooter', 0x0d6e74, 0x1fe0ff], ['MALDITA', 'inline', 0xa11646, 0xffd21f], ['TURBINA', 'moto', 0x20252b, 0xe01020], ['ROXX', 'eskate', 0xc65a10, 0x29f39a],
  ['BÚFALO', 'inline', 0x35502a, 0xff8a1f], ['REPARTO', 'bmx', 0xd8a20c, 0xffa31f], ['SKARLET', 'scooter', 0x8a1020, 0xff3fa4], ['TÓXICO', 'inline', 0x4c7a10, 0xb6ff2a],
];
const SKINS = [0x8a5a3c, 0xc08a68, 0x5d3a26, 0xa8714f, 0xd2a07c];

/** Nueve corredores con IA: esquivan tráfico, se enganchan a autos y reparten golpes. */
export class Rivals {
  constructor(scene, path) {
    this.path = path;
    this.list = CAST.map(([name, ride, jacket, accent], i) => {
      const rider = new Rider({ ride, tint: accent, palette: { jacket, accent, skin: SKINS[i % 5], hair: [0x120e0c, 0x4a2c18, 0x0e0c0b, 0x2a1a10, 0x8a6236][i % 5], pants: [0x23272e, 0x3a3326, 0x1b2430][i % 3], helmet: i % 2 ? accent : 0x17191c, light: accent, pack: 0x1c1f24 } });
      scene.add(rider.root); return { name, rider, i };
    });
  }
  reset(level = 0) {
    this.level = level;
    this.list.forEach((r, i) => Object.assign(r, { s: 14 + i * 19, lat: Math.min([-1.6, 1.8, 7, 3.4, 8.8, 5.2, 1.6, 8.2, 3.6][i], calzada.half(14 + i * 19) - 0.9), v: 8, vl: 0, health: 100, mode: 'ride', t: 0, y: 0, vy: 0, base: 16.8 + level * 1.4 + (i / 8) * 4.2, tAct: 3 + Math.random() * 4, tHit: 2, lean: 0, car: null, want: 5, flip: 0, cd: 0, hop: null, tHop: 3 + Math.random() * 9, roll: 0, spin: 0, wob: Math.random() * 9 }));
  }
  rankOf(s) { return 1 + this.list.filter((r) => r.s > s).length; }
  nearest(p) { let b = null, d = 34; for (const r of this.list) { const k = Math.abs(r.s - p.s); if (k < d) { d = k; b = r; } } return b; }

  hit(r, dmg, side) { // golpe recibido del jugador
    r.health -= dmg; r.vl += side * 5; r.rider.st.shake = 1;
    if (r.health <= 0) { r.mode = 'crash'; r.hop = null; r.roll = r.spin = 0; r.t = 0; r.vy = 3; if (r.car) r.car = null; return true; }
    return false;
  }

  update(dt, p, traffic, weather, settings, running, people = [], roadside = null) {
    const obs = traffic.cars.concat(people.filter((q) => q.cr && q.walk));
    for (const r of this.list) {
      const st = r.rider.st, rel = r.s - p.s, half = calzada.half(r.s); r.t += dt; r.cd -= dt;
      if (r.mode === 'crash') {
        r.v = Math.max(0, r.v - 9 * dt); r.vy -= 15 * dt; r.y = Math.max(0, r.y + r.vy * dt); r.flip += Math.min(r.v, 10) * dt; r.s += r.v * dt; r.lat += r.vl * dt * 0.3;
        if (r.t > 1.2) r.flip = damp(r.flip, Math.round(r.flip / 6.283) * 6.283, 9, dt);
        if (r.t > 2.6) { r.mode = 'ride'; r.flip = 0; r.y = 0; r.health = 60; r.cd = 3; }
      } else if (running) {
        // Banda elástica: ni inalcanzables ni regalados.
        const band = rel > 130 ? 0.7 : rel > 55 ? 0.86 : rel < -160 ? 1.35 : rel < -50 ? 1.14 : 1, top = r.base * band + Math.sin(r.t * 0.23 + r.i) * 1.6;
        if (r.car && (Math.abs(r.car.s - r.s) > 14 || r.car.cool > 0)) r.car = null; // el auto se recicló: no irse con él
        if (r.car) { // enganchado a un auto
          r.v = r.car.v; r.s = r.car.s - r.car.L / 2 - 0.5; r.lat = damp(r.lat, r.car.lat + (r.i % 2 ? 0.4 : -0.4), 9, dt); r.tAct -= dt;
          if (r.tAct < 0 || rel > 230 || r.car.hitched || r.car.v < 9) { r.car = null; r.v += 5; r.tAct = 5 + Math.random() * 8; r.vl = Math.random() < 0.5 ? -4 : 4; }
        } else {
          let speed = top;
          const look = 9 + r.v * 0.9, clear = (lat) => { let g = 1e9, gv = 0; for (const c of obs) { const d = c.s - r.s - c.L / 2, dd = c.dir < 0 ? d * 0.45 : d; if (d > -c.L - 1 && Math.abs(c.lat - lat) < c.W / 2 + 0.55 && dd < g) { g = dd; gv = c.v * c.dir; } } return [g, gv]; };
          const [g, gv] = clear(r.lat);
          if (g < look && (r.tAct -= dt * 3) < 9) { let best = r.want, bg = g; for (const k of [0.4, Math.min(3.5, half - 1.4), half - 3.5, half - 0.8, -1.6, 12]) { const q = clear(k)[0] - Math.abs(k - r.lat) * 2.2 - (k < 0 ? 14 : 0); if (q > bg) { bg = q; best = k; } } r.want = best; }
          else if (r.want < 0 || r.want > half - 0.6) r.want = half / 3 + Math.random() * (half - 1) * 0.55;
          if (g < 5 && gv >= 0) { speed = Math.min(speed, Math.max(gv, 3.5)); if (g < 2.2 && g > -0.6 && r.tAct < 0 && !traffic.cars.some((c) => c.hitched && Math.abs(c.s - r.s) < 9)) { const c = traffic.cars.find((k) => k.dir > 0 && k.v > 10 && Math.abs(k.lat - r.lat) < 1.3 && k.s > r.s && k.s - k.L / 2 - r.s < 3); if (c) { r.car = c; r.tAct = 3 + Math.random() * 5; } } }
          r.tAct -= dt; r.v += clamp(speed - r.v, -9, 5.5) * dt * 1.4;
          // No atravesar a otros corredores
          for (const o of this.list) if (o !== r && Math.abs(o.s - r.s) < 1.6 && Math.abs(o.lat - r.lat) < 0.9) r.vl += Math.sign(r.lat - o.lat || r.i - o.i) * dt * 14;
          if (Math.abs(rel) < 1.4 && Math.abs(p.lat - r.lat) < 0.85 && p.y < 1) r.vl += Math.sign(r.lat - p.lat || 1) * dt * 26;
          const k = this.path.curvature(r.s); r.vl = damp(r.vl, clamp((r.want + Math.sin(r.t * 0.8 + r.wob) * 0.35 - r.lat) * 1.5, -6.5, 6.5), 4.5, dt); r.lat = clamp(r.lat + r.vl * dt, 0.5 - half, Math.min(13.6, calzada.borde(r.s) - 0.9)); r.s += r.v * dt; r.lean = damp(r.lean, clamp(r.vl * 0.06 + r.v * r.v * k * 0.03, -0.55, 0.55), 7, dt);
        }
        // De vez en cuando se lucen con una pirueta.
        r.tHop -= dt; if (r.tHop < 0 && !r.car && !r.hop && Math.abs(rel) > 3 && Math.abs(rel) < 70) { r.hop = { t: 0, k: Math.floor(Math.random() * 4), d: Math.random() < 0.5 ? -1 : 1 }; r.tHop = 6 + Math.random() * 12; }
        if (r.hop) { const h = r.hop; h.t += dt / 0.95; const u = Math.min(1, h.t), e = clamp((u - 0.12) / 0.74), a = e * e * (3 - 2 * e) * 6.2832; r.y = 4.2 * u * (1 - u); r.flip = h.k === 0 ? a : h.k === 1 ? -a : 0; r.spin = h.k === 2 ? a * h.d : 0; r.roll = h.k === 3 ? a * h.d : 0; if (u >= 1) { r.hop = null; r.y = r.flip = r.spin = r.roll = 0; } }
        // Pelea: si te tiene al lado, te busca.
        if (Math.abs(rel) < 1.9 && Math.abs(p.lat - r.lat) < 1.7 && p.mode !== 'crash' && p.y < 0.9 && !r.hop && r.cd <= 0) { r.cd = 2.8 + Math.random() * 3 - this.level * 0.4; st.hit = 1; st.hitSide = Math.sign(p.lat - r.lat) || 1; r.strike = 0.22; }
        if (r.strike > 0) { r.strike -= dt; if (r.strike <= 0 && Math.abs(r.s - p.s) < 2.1 && Math.abs(p.lat - r.lat) < 1.9 && p.safe <= 0 && p.mode !== 'crash') { p._damage(6 + this.level * 2); p.vl += st.hitSide * 4; p.shake = 0.8; p.on.punched?.(); } }
      } else { r.v = 0; }

      const near = Math.abs(r.s - p.s) < 330; r.rider.root.visible = near; if (!near) continue;
      r.rider.setLod(pickLod(camDist(r.s - p.s), r.rider.lod, LOD_DIST.person));
      const ramp = !r.hop && roadside ? roadside.rampAt(r.s, r.lat) : null;
      const baseY = ramp ? Math.max(Math.abs(r.lat) > half ? 0.14 : 0, ramp.y) : Math.abs(r.lat) > half ? 0.14 : 0;
      this.path.toWorld(r.s, r.lat, r.y + baseY, r.rider.root.position);
      r.rider.root.rotation.y = -this.path.heading(r.s) - Math.atan2(r.vl, Math.max(r.v, 6)) * 0.8;
      Object.assign(st, { v: r.v, steer: clamp(r.vl / 6, -1, 1), lean: r.lean, mode: r.mode === 'crash' ? 'crash' : r.car ? 'skitch' : r.hop ? 'air' : 'ride', air: r.hop ? ['ball', 'layout', 'tight', 'layout'][r.hop.k] : 'tuck', spin: r.spin, roll: r.roll, push: running && r.v < r.base * 1.05, flip: r.flip, handY: r.car ? (r.car.veh.spec.H ? 0.68 : r.car.veh.spec.yb + 0.36) : 0.6, shake: r.car ? 0.7 : 0 });
      r.rider.update(dt);
      if (Math.abs(r.s - p.s) < 45 && r.v > 5 && r.y < 0.1) weather.footSpray(r.rider.root.position, this.path.heading(r.s), r.v, waterAt(r.lat, r.s, settings.level('puddles'), half) * 0.8 + 0.12, dt, r.rider.kind === 'moto' ? 0.7 : 0.2);
    }
  }
}
