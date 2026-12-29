import * as THREE from 'three';
import { HILL_GLSL } from './Relieve.js';
import { LAYER_NO_REFLECT, LAYER_RAIN } from '../config.js';
import { LIVIANO } from '../rendering/Liviano.js';

const DROPS = LIVIANO ? 4200 : 16000, SPLASHES = LIVIANO ? 700 : 2600, SPRAY = LIVIANO ? 2200 : 9000;

/** Lluvia, salpicaduras y spray. Todo se simula en el vertex shader; la CPU sólo emite partículas de spray. */
export class WeatherSystem {
  constructor(scene, fog) {
    this.fog = fog; this.scene = scene;
    this.wind = new THREE.Vector3(2.6, 0, 1.2); this.wet = 1;
    this.shared = {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uCamVel: { value: new THREE.Vector3() }, uWind: { value: this.wind }, uAmbient: { value: new THREE.Color() },
      uLampPos: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -99, 0)) }, uLampColor: { value: new THREE.Color(1, 0.74, 0.44) }, uFlash: { value: 0 }, uRain: { value: 1 },
    };
    this._rain(); this._splashes(); this._spray();
    this._d = new THREE.Vector3(); this._cam = new THREE.Vector3(); this._vel = new THREE.Vector3();
  }

  _quadInstances(n, attrs) {
    const g = new THREE.InstancedBufferGeometry(); g.instanceCount = n;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [k, [size, fill]] of Object.entries(attrs)) { const a = new Float32Array(n * size); if (fill) for (let i = 0; i < a.length; i++) a[i] = fill(i); g.setAttribute(k, new THREE.InstancedBufferAttribute(a, size)); }
    return g;
  }
  _mesh(g, m, order, layer = LAYER_NO_REFLECT) { const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.layers.set(layer); mesh.renderOrder = order; this.scene.add(mesh); return mesh; }

  _rain() {
    // Caja que envuelve a la cámara: cada gota se repite módulo la caja, así nunca se "acaba" la lluvia.
    const g = this._quadInstances(DROPS, { aSeed: [4, Math.random] });
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.shared,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; varying float vA, vX, vY; varying vec3 vL;
        uniform float uTime, uRain; uniform vec3 uCam, uCamVel, uWind, uLampPos[4], uLampColor, uAmbient;
        void main(){
          float far = step(0.45, aSeed.w);                        // 55 % de las gotas llena el fondo
          vec3 box = mix(vec3(17.0, 12.0, 17.0), vec3(64.0, 26.0, 64.0), far)${LIVIANO ? ' * vec3(0.66, 0.8, 0.66)' : ''};
          float speed = 11.0 + aSeed.w * 5.0;
          vec3 vel = vec3(uWind.x, -speed, uWind.z) * (0.85 + 0.3 * aSeed.x);
          vec3 p = aSeed.xyz * box + vel * uTime;
          vec3 c = uCam + normalize(vec3(uCamVel.x, 0.0, uCamVel.z) + 1e-5) * box.x * 0.3;
          p = mod(p - c + box * 0.5, box) + c - box * 0.5;
          // Estela = velocidad relativa a la cámara x tiempo de obturación.
          vec3 rel = vel - uCamVel, dir = normalize(rel);
          float len = clamp(length(rel) * 0.018, 0.2, 0.85) * mix(1.0, 1.7, far);
          vec3 toCam = cameraPosition - p; float D = length(toCam);
          vec3 side = normalize(cross(dir, toCam));
          float w = (mix(0.0042, 0.011, far) + D * 0.0004)${LIVIANO ? ' * 1.25' : ''};
          vec3 wp = p + side * position.x * w - dir * position.y * len;
          vec3 L = uAmbient * 3.4 + 0.05;                          // la gota refracta el cielo: más clara que el fondo
          for (int i = 0; i < 4; i++) { vec3 d = p - uLampPos[i]; float cone = smoothstep(0.35, 0.85, -normalize(d).y); L += uLampColor * cone * 26.0 / (dot(d, d) + 7.0); }
          vL = L; vX = position.x; vY = position.y;
          vA = step(aSeed.y * 0.98 + 0.02 * aSeed.x, uRain) * smoothstep(0.4, 1.6, D) * mix(0.24, 0.22, far) * step(0.0, p.y)${LIVIANO ? ' * 1.3' : ''};
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
          if (vA <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vA, vX, vY; varying vec3 vL; uniform float uFlash;
        void main(){ float a = (1.0 - vX * vX) * smoothstep(0.0, 0.25, vY) * (1.0 - smoothstep(0.45, 1.0, vY)); gl_FragColor = vec4(vL * (1.0 + uFlash * 0.8), a * vA); }`,
    });
    this.caidas = [this._mesh(g, this.rainMat, 20, LAYER_RAIN)];
  }

  _splashes() {
    // Coronas de impacto sobre el suelo: posición nueva en cada ciclo, calculada con hash en GPU.
    const g = this._quadInstances(SPLASHES, { aSeed: [4, Math.random] });
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.shared,
      vertexShader: /* glsl */ `
        ${HILL_GLSL}
        attribute vec4 aSeed; varying vec2 vUvS; varying float vT, vA; varying vec3 vL;
        uniform float uTime, uRain; uniform vec3 uCam, uCamVel, uLampPos[4], uLampColor, uAmbient;
        vec2 h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
        void main(){
          float rate = 2.6 + aSeed.w * 1.6, k = uTime * rate + aSeed.z * 9.0, cyc = floor(k); vT = fract(k);
          float R = 15.0; vec2 c = uCam.xz + normalize(uCamVel.xz + 1e-5) * 12.0;
          vec2 r = h2(aSeed.xy * 97.0 + mod(cyc, 211.0) * 1.7) * 2.0 * R;
          vec2 xz = mod(r - c + R, 2.0 * R) + c - R;
          vec3 p = vec3(xz.x, 0.012 + hillDy(xz), xz.y); vec3 toCam = cameraPosition - p; float D = length(toCam);
          float s = (0.02 + 0.03 * aSeed.x * aSeed.x) * (0.5 + vT * 1.1);
          vec3 side = normalize(vec3(toCam.z, 0.0, -toCam.x));
          vec3 wp = p + side * position.x * s + vec3(0.0, position.y * s * 1.5, 0.0);
          vec3 L = uAmbient * 1.2; for (int i = 0; i < 4; i++) { vec3 d = p - uLampPos[i]; L += uLampColor * 34.0 / (dot(d, d) + 9.0); }
          vL = L; vUvS = vec2(position.x, position.y); vA = step(aSeed.y, uRain) * (1.0 - smoothstep(10.0, 26.0, D)) * smoothstep(0.8, 2.0, D) * 0.34;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUvS; varying float vT, vA; varying vec3 vL;
        void main(){ // corona: dos chorros parabólicos + gotitas
          float x = abs(vUvS.x), y = vUvS.y, h = vT * (1.0 - vT) * 4.0;
          float crown = exp(-pow((x - 0.25 - y * 0.55 * (0.4 + vT)) * 9.0, 2.0)) * (1.0 - smoothstep(h * 0.4, h, y)) + exp(-pow(length(vec2(x - 0.55, y - h * 0.85)) * 9.0, 2.0)) * 0.8;
          crown += exp(-pow(y * 12.0, 2.0)) * (1.0 - smoothstep(0.5, 1.0, x)) * 0.5;
          gl_FragColor = vec4(vL, crown * vA * (1.0 - vT)); }`,
    });
    this.caidas.push(this._mesh(g, m, 18, LAYER_RAIN));
  }

  _spray() {
    const g = this._quadInstances(SPRAY, { aPos: [4], aVel: [4], aLife: [3] }); this.sprayGeo = g; this.head = 0; this.dirtyFrom = 0; this.dirtyN = 0;
    for (const k of ['aPos', 'aVel', 'aLife']) { g.attributes[k].setUsage(THREE.DynamicDrawUsage); g.attributes[k].array.fill(-1000); }
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.shared,
      vertexShader: /* glsl */ `
        ${HILL_GLSL}
        attribute vec4 aPos, aVel; attribute vec3 aLife; // pos+nacimiento, vel+duración, tamaño+opacidad+rojo
        varying vec2 q; varying float vA, vS, vG; varying vec3 vL; uniform float uTime; uniform vec3 uWind, uLampPos[4], uLampColor, uAmbient;
        void main(){
          float t = uTime - aPos.w, k = t / aVel.w;
          if (k < 0.0 || k > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float drag = (1.0 - exp(-t * 2.4)) / 2.4;                // frenado aerodinámico
          vec3 p = aPos.xyz + aVel.xyz * drag + uWind * t * 0.28 + vec3(0.0, -1.9 * t * t, 0.0); p.y = max(p.y, 0.03);
          float hot = step(10.0, aLife.z), s = aLife.x * mix(0.35 + 2.3 * sqrt(k), 1.0, hot); /* z >= 10: chispa incandescente */ vec4 mv = viewMatrix * vec4(p.x, p.y + hillDy(p.xz), p.z, 1.0);
          float a = fract(aPos.w * 37.7) * 6.283, c = cos(a), n = sin(a); vec2 o = vec2(position.x, position.y * 2.0 - 1.0); q = o;
          vec2 r = mat2(c, n, -n, c) * o * s; vec3 vv = (viewMatrix * vec4(aVel.xyz, 0.0)).xyz; // se estira en el sentido de la salpicadura
          vec2 dir = normalize(vv.xy + vec2(1e-4)); r += dir * dot(r, dir) * mix(0.9 * (1.0 - k), 5.0, hot); mv.xy += r; vG = p.y + r.y;
          vec3 L = uAmbient * 1.25; for (int i = 0; i < 4; i++) { vec3 d = p - uLampPos[i]; L += uLampColor * 15.0 / (dot(d, d) + 14.0); }
          vL = mix(L + vec3(1.0, 0.04, 0.02) * aLife.z, vec3(1.0, 0.5 - 0.3 * k, 0.12) * (aLife.z - 10.0), hot); vS = fract(aPos.w * 91.3);
          vA = aLife.y * (1.0 - k) * (1.0 - k) * smoothstep(0.0, 0.06, k) * smoothstep(0.5, 2.4, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 q; varying float vA, vS, vG; varying vec3 vL; uniform float uFlash;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
        void main(){ float r = length(q); if (r > 1.0) discard;
          float puff = n(q * 2.3 + vS * 50.0) * 0.65 + n(q * 5.7 + vS * 90.0) * 0.35, sp = smoothstep(0.83, 0.95, n(q * 15.0 + vS * 130.0));
          float a = (1.0 - smoothstep(0.15, 1.0, r)) * (puff * puff * 1.1 + sp * 0.9) * smoothstep(0.0, 0.3, vG); // se funde con el suelo, sin corte
          gl_FragColor = vec4(vL * (1.0 + uFlash * 2.0), a * vA); }`,
    });
    this._mesh(g, m, 19);
  }

  emit(x, y, z, vx, vy, vz, life, size, alpha, red = 0) {
    const i = this.head, a = this.sprayGeo.attributes; this.head = (i + 1) % SPRAY; this.dirtyN++;
    a.aPos.setXYZW(i, x, y, z, this.time); a.aVel.setXYZW(i, vx, vy, vz, life); a.aLife.setXYZ(i, size, alpha, red);
  }

  /** Neumáticos traseros: niebla hacia atrás + abanico lateral. k = intensidad. */
  wheelSpray(car, k, dt) {
    car.acc2 = (car.acc2 ?? 0) + k * dt * 260; const h = car.veh.group.rotation.y, sx = Math.cos(h), sz = -Math.sin(h), fx = -Math.sin(h), fz = -Math.cos(h), p = car.veh.group.position, sp = car.veh.spec;
    while (car.acc2 > 1) {
      car.acc2--; const side = Math.random() < 0.5 ? -1 : 1, rear = Math.random() < 0.7 ? 1 : 0, d = car.L / 2 - sp.axle[rear] - 0.35, lx = side * (car.W / 2 - 0.12);
      const fan = Math.min(1.2, Math.max(0, k - 0.5)), out = side * (0.5 + Math.random() * 1.9) * (1 + fan * 1.3), carry = car.v * (0.5 + Math.random() * 0.35), up = (0.7 + Math.random() * 2.1) * (1 + fan * 0.5); // fan: al pisar un charco el agua se abre en abanico
      this.emit(p.x + sx * lx + fx * d, 0.12, p.z + sz * lx + fz * d, fx * carry + sx * out, up, fz * carry + sz * out, 0.55 + Math.random() * 0.75, 0.16 + Math.random() * 0.24, 0.27 + 0.27 * Math.min(k, 1.4), rear && car.dir > 0 ? car.tail * 0.18 : 0);
    }
  }
  /** Patines / ruedas chicas. */
  footSpray(pos, heading, v, k, dt, spread = 0.2, side = 0) {
    this.footAcc = (this.footAcc ?? 0) + k * v * dt * 3.4 * this.wet; const fx = Math.sin(heading), fz = -Math.cos(heading), rx = Math.cos(heading), rz = Math.sin(heading);
    while (this.footAcc > 1) { this.footAcc--; const o = (Math.random() - 0.5) * 2 * spread, l = (Math.random() - 0.5) * 2.2 + side * (2 + Math.random() * 4), c = v * (0.45 + Math.random() * 0.4); this.emit(pos.x + rx * o - fx * 0.15, pos.y + 0.05, pos.z + rz * o - fz * 0.15, fx * c + rx * l, 0.6 + Math.random() * 1.7, fz * c + rz * l, 0.3 + Math.random() * 0.45, 0.07 + Math.random() * 0.1, 0.32); }
  }
  /** Chispas de metal contra metal; n puede ser fraccionario. */
  sparks(pos, heading, v, n) {
    const fx = Math.sin(heading), fz = -Math.cos(heading); this.sparkAcc = (this.sparkAcc ?? 0) + n;
    while (this.sparkAcc > 1) { this.sparkAcc--; const a = (Math.random() - 0.5) * 5, c = v * (0.2 + Math.random() * 0.45); this.emit(pos.x - fx * 0.1, pos.y + 0.05, pos.z - fz * 0.1, fx * c - fz * a, 0.6 + Math.random() * 3.2, fz * c + fx * a, 0.22 + Math.random() * 0.4, 0.012 + Math.random() * 0.012, 1, 14 + Math.random() * 9); }
  }
  burst(pos, n, power = 1) { n *= 0.25 + 0.75 * this.wet; for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, r = (1 + Math.random() * 3) * power; this.emit(pos.x, pos.y + 0.06, pos.z, Math.cos(a) * r, (1 + Math.random() * 2.6) * power, Math.sin(a) * r, 0.4 + Math.random() * 0.5, 0.1 + Math.random() * 0.14, 0.42); } }

  setLook(look) { this.wet = look.wet; this.wind.set(look.wind, 0, look.wind * 0.46); this.shared.uLampColor.value.setRGB(1, 0.74, 0.44).multiplyScalar(look.lamps); }
  setRain(level) { this.shared.uRain.value = level; for (const m of this.caidas) m.visible = level > 0; }

  update(dt, time, camera, lamps, flash, stage) {
    this.time = time; const u = this.shared; u.uTime.value = time; u.uFlash.value = flash;
    camera.getWorldPosition(this._d);
    if (dt > 0) { this._vel.subVectors(this._d, this._cam).divideScalar(dt); if (this._vel.lengthSq() > 6400) this._vel.set(0, 0, 0); u.uCamVel.value.lerp(this._vel, 0.15); }
    this._cam.copy(this._d); u.uCam.value.copy(this._d);
    lamps.forEach((l, i) => u.uLampPos.value[i].copy(l.position));
    u.uAmbient.value.copy(this.fog.color).multiplyScalar(1.15);
    if (this.dirtyN) { // subir sólo el tramo del ring buffer que cambió (three vacía los rangos al subirlos)
      for (const k of ['aPos', 'aVel', 'aLife']) { const a = this.sprayGeo.attributes[k], n = Math.min(this.dirtyN, SPRAY), s = this.dirtyFrom; if (s + n <= SPRAY) a.addUpdateRange(s * a.itemSize, n * a.itemSize); else { a.addUpdateRange(s * a.itemSize, (SPRAY - s) * a.itemSize); a.addUpdateRange(0, (s + n - SPRAY) * a.itemSize); } a.needsUpdate = true; }
      this.dirtyFrom = this.head; this.dirtyN = 0;
    }
  }
}
