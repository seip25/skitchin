import * as THREE from 'three';
import { LAYER_NO_REFLECT } from '../config.js';
import { fbm, hash, lerp, mulberry32, smoothstep, snoise } from '../utils/math.js';
import { loadHDR } from '../assets/AssetLoader.js';
import { NOISE_GLSL } from './shaders/noise.glsl.js';
import { facadeMaterial } from './shaders/facade.glsl.js';

const dirFrom = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

/** Cielo de tormenta, IBL (PMREM), montañas, skyline, niebla y luz principal con sombras. */
export class Environment {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.flash = 0; this.nextBolt = 6; this.onThunder = null;

    // --- Cielo: la tormenta se hornea una vez por ciudad en un cubemap HDR y luego deriva girando.
    this.skyTarget = new THREE.WebGLCubeRenderTarget(768, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.bakeUniforms = { uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() } };
    this.bakeScene = new THREE.Scene();
    this.bakeScene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.bakeUniforms,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform vec3 uZenith, uMid, uHorizon, uGlow, uCloud, uSun;
        ${NOISE_GLSL}
        float clouds(vec2 p){
          vec2 w = vec2(fbm(p * 0.6 + 3.1, 4), fbm(p * 0.6 - 8.4, 4));   // domain warping
          return fbm(p + w * 0.9, 7) + 0.5 * fbm(p * 0.45 + 11.0, 3);
        }
        void main(){
          vec3 d = normalize(vD);
          float h = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
          col = mix(col, uZenith, smoothstep(0.15, 0.8, h));
          vec2 p = d.xz / (h + 0.13) * 0.62;
          float c = clouds(p), l = clouds(p + uSun.xz * 0.16);
          float dens = smoothstep(-0.35, 0.55, c);
          float rim = clamp(0.5 + (c - l) * 1.5, 0.0, 1.2);                 // luz por gradiente de densidad
          vec3 dark = mix(uCloud, uMid * 0.55, 0.35), lightc = mix(uMid, uHorizon, 0.55) * 1.12;
          vec3 cl = mix(lightc, dark, dens * 0.85) * (0.62 + 0.6 * rim);
          float cover = smoothstep(0.0, 0.16, h) * 0.95;
          col = mix(col, cl, cover);
          // Resplandor de la ciudad bajo las nubes, concentrado hacia el frente (-Z).
          float ahead = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), vec3(0.0, 0.0, -1.0)), 0.0), 3.0);
          col += uGlow * (0.05 + 0.26 * ahead) * exp(-h * 9.0) * (0.7 + 0.5 * dens);
          float sun = max(dot(d, uSun), 0.0);
          col += uHorizon * (pow(sun, 6.0) * 0.3 + pow(sun, 60.0) * 0.5) * (1.0 - dens * 0.7);
          col = mix(col, uHorizon * 0.35, (1.0 - smoothstep(-0.12, 0.0, d.y)));
          gl_FragColor = vec4(col, 1.0);
        }` })));
    this.cubeCam = new THREE.CubeCamera(0.1, 100, this.skyTarget);

    this.skyUniforms = { uSky: { value: this.skyTarget.texture }, uRot: { value: 0 }, uFlash: { value: 0 }, uBolt: { value: new THREE.Vector3(0, 0.4, -1) } };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyUniforms,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform samplerCube uSky; uniform float uRot, uFlash; uniform vec3 uBolt;
        void main(){
          vec3 d = normalize(vD); float c = cos(uRot), s = sin(uRot);
          vec3 r = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
          vec3 col = textureCube(uSky, vec3(-r.x, r.yz)).rgb;
          float near = pow(max(dot(d, normalize(uBolt)), 0.0), 5.0);
          col += (vec3(0.62, 0.72, 1.0) * near * 2.4 + 0.14) * uFlash * (0.35 + col * 2.2);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.sky.renderOrder = -10; this.sky.frustumCulled = false;

    this.backdrop = new THREE.Group(); // sigue a la cámara: montañas y skyline sin paralaje
    this.backdrop.add(this.sky);
    scene.add(this.backdrop);
    this._mountains(); this._skyline(); this._bolt();

    // --- Luz principal difusa de tormenta. El frustum de sombra viaja con el jugador.
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera; c.left = c.bottom = -30; c.right = c.top = 30; c.near = 1; c.far = 130;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.035; this.sun.shadow.radius = 3.5;
    scene.add(this.sun, this.sun.target);
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this._right = new THREE.Vector3(); this._up = new THREE.Vector3();

    scene.fog = new THREE.FogExp2(0x5f7280, 0.004);
  }

  _mountains() {
    const A = 420, R = 26, pos = new Float32Array(A * R * 3), idx = [];
    for (let r = 0; r < R; r++) for (let a = 0; a < A; a++) {
      const th = (a / A) * Math.PI * 2, t = r / (R - 1), rad = 1150 + t * 1000, x = Math.sin(th), z = -Math.cos(th);
      const px = x * rad * 0.00115, pz = z * rad * 0.00115;
      let ridge = 0, amp = 0.5, fq = 1;
      for (let o = 0; o < 6; o++) { const n = 1 - Math.abs(snoise(px * fq + 5.2 * o, pz * fq - 3.1 * o)); ridge += n * n * amp; amp *= 0.5; fq *= 2.05; }
      const env = smoothstep(0, 0.55, t) * (0.45 + 0.55 * smoothstep(-0.4, 0.5, fbm(x * 1.4 + 9, z * 1.4, 3)));
      const i = (r * A + a) * 3;
      pos[i] = x * rad; pos[i + 1] = (Math.pow(ridge, 1.9) * 1.25 - 0.1) * env; pos[i + 2] = z * rad;
      if (r < R - 1) { const b = (a + 1) % A; idx.push(r * A + a, (r + 1) * A + a, r * A + b, r * A + b, (r + 1) * A + a, (r + 1) * A + b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    this.mtnUniforms = { uH: { value: 500 }, uSnow: { value: 1 }, uRock: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uFlash: this.skyUniforms.uFlash };
    this.mountains = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: this.mtnUniforms,
      vertexShader: 'uniform float uH; varying vec3 vP; void main(){ vP = vec3(position.x, position.y * uH, position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vP; uniform vec3 uRock, uHaze, uSun, uSunCol; uniform float uSnow, uH, uFlash;
        ${NOISE_GLSL}
        void main(){
          vec3 n = normalize(cross(dFdx(vP), dFdy(vP))); if (n.y < 0.0) n = -n;
          vec2 q = vec2(atan(vP.x, -vP.z) * 26.0, vP.y * 0.02);
          float d = fbm(q * vec2(1.0, 1.6), 6);
          n = normalize(n + vec3(d * 0.7, 0.15, fbm(q * 1.7 + 4.0, 5) * 0.7));
          float hh = vP.y / uH;
          float snow = smoothstep(0.34, 0.6, hh + d * 0.3 + (n.y - 0.5) * 0.25) * uSnow;
          vec3 alb = mix(uRock * (0.7 + d * 0.7), vec3(0.62, 0.68, 0.76), snow);
          vec3 col = alb * (uSunCol * max(dot(n, uSun), 0.0) * 0.5 + uHaze * (0.55 + 0.45 * n.y));
          // Bancos de niebla enganchados en los valles.
          float mist = 0.38 + 0.62 * exp(-max(vP.y, 0.0) / (uH * 0.2)) + 0.22 * fbm(q * 0.35 + 2.0, 4);
          col = mix(col, uHaze * (1.0 + uFlash), clamp(mist, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.mountains.position.y = -6; this.mountains.frustumCulled = false;
    this.backdrop.add(this.mountains);
  }

  _skyline() {
    this.facadeUniforms = { uLit: { value: 0.5 }, uLitGain: { value: 1 }, uHaze: { value: new THREE.Color() }, uFlash: this.skyUniforms.uFlash };
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.skyline = new THREE.InstancedMesh(box, facadeMaterial({ far: true, uniforms: this.facadeUniforms }), 420);
    this.skyline.frustumCulled = false;
    this.beacons = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: new THREE.Color(6, 0.5, 0.3), size: 3.2, sizeAttenuation: false, fog: false, transparent: true }));
    this.beacons.frustumCulled = false; this.beacons.layers.set(LAYER_NO_REFLECT);
    this.city = new THREE.Group(); this.city.add(this.skyline, this.beacons);
    this.backdrop.add(this.city);
  }

  _placeSkyline(stage) {
    const rng = mulberry32(stage.name.length * 977 + 13), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tips = [];
    let n = 0;
    const put = (x, z, y, w, h, d, r) => { if (n < 420) this.skyline.setMatrixAt(n++, M.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, r), new THREE.Vector3(w, h, d))); };
    while (n < 400) {
      const core = rng() < 0.72; // núcleo del downtown al frente, periferia baja alrededor
      const a = core ? (rng() + rng() + rng() - 1.5) * 0.85 : (rng() * 2 - 1) * Math.PI;
      const rad = 620 + rng() * 420, bell = Math.exp(-(a * a) / 0.16);
      const h = core ? (28 + 165 * bell * Math.pow(rng(), 1.4) + rng() * 38) * stage.towers : 14 + rng() * 30;
      const w = 18 + rng() * 24, d = 18 + rng() * 22, r = rng() * 0.5, x = Math.sin(a) * rad, z = -Math.cos(a) * rad;
      put(x, z, -4, w, h, d, r);
      if (h > 70 && rng() < 0.7) { const k = 0.55 + rng() * 0.25, h2 = h * (0.1 + rng() * 0.22); put(x, z, h - 5, w * k, h2, d * k, r); if (rng() < 0.7) { put(x, z, h + h2 - 5, 1.2, 12 + rng() * 22, 1.2, r); tips.push(x, h + h2 + 16, z); } }
    }
    this.skyline.count = n; this.skyline.instanceMatrix.needsUpdate = true;
    this.beacons.geometry.setAttribute('position', new THREE.Float32BufferAttribute(tips, 3));
  }

  /** Rayo: cinta ramificada regenerada en cada descarga. */
  _bolt() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(400 * 18), 3).setUsage(THREE.DynamicDrawUsage));
    this.bolt = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 11, 16), side: THREE.DoubleSide, fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.bolt.frustumCulled = false; this.bolt.visible = false;
    this.backdrop.add(this.bolt);
  }
  _strike() {
    const a = (Math.random() - 0.5) * 1.5, R = 1080, p = this.bolt.geometry.attributes.position;
    let n = 0;
    const tx = Math.cos(a), tz = Math.sin(a); // tangente: el rayo se dibuja en el plano del horizonte
    const seg = (u0, v0, u1, v1, w) => {
      if (n + 6 > p.count) return;
      const q = [[u0 - w, v0], [u0 + w, v0], [u1 + w * 0.8, v1], [u0 - w, v0], [u1 + w * 0.8, v1], [u1 - w * 0.8, v1]];
      for (const [u, v] of q) p.setXYZ(n++, Math.sin(a) * R + tx * u, v, -Math.cos(a) * R + tz * u);
    };
    const run = (u, v, w, dir) => { while (v > 4 && w > 0.12) { const u1 = u + (Math.random() - 0.5) * 26 + dir * 9, v1 = v - 8 - Math.random() * 16; seg(u, v, u1, v1, w); if (Math.random() < 0.12 && w > 0.5) run(u1, v1, w * 0.45, Math.random() < 0.5 ? -1.6 : 1.6); u = u1; v = v1; w *= dir ? 0.9 : 0.995; } };
    run(0, 430, 1.5, 0);
    this.bolt.geometry.setDrawRange(0, n); p.needsUpdate = true;
    this.skyUniforms.uBolt.value.set(Math.sin(a), 0.3, -Math.cos(a));
    this.boltT = 0; this.flash = 1;
    this.onThunder?.(0.6 + Math.random() * 1.8);
  }

  setStage(stage) {
    const s = stage.sky, b = this.bakeUniforms;
    b.uZenith.value.set(s.zenith); b.uMid.value.set(s.mid); b.uHorizon.value.set(s.horizon); b.uGlow.value.set(s.glow); b.uCloud.value.set(s.cloud);
    this.sunDir.copy(dirFrom(stage.sun.az, stage.sun.el)); b.uSun.value.copy(this.sunDir);
    this.scene.fog.color.set(stage.fog); this.baseFog = stage.fogDensity; this.scene.fog.density = stage.fogDensity;
    this.sun.color.set(stage.sun.color); this.sunBase = stage.sun.intensity;
    this.fogBase = new THREE.Color(stage.fog);
    const haze = new THREE.Color(stage.fog).lerp(new THREE.Color(s.horizon), 0.35);
    this.facadeUniforms.uHaze.value.copy(haze); this.mtnUniforms.uHaze.value.copy(haze);
    this.facadeUniforms.uLit.value = lerp(0.42, 0.62, stage.urban);
    this.mountains.visible = !!stage.mountains;
    if (stage.mountains) {
      this.mtnUniforms.uH.value = stage.mountains.h; this.mtnUniforms.uSnow.value = stage.mountains.snow; this.mtnUniforms.uRock.value.set(stage.mountains.rock);
      this.mtnUniforms.uSun.value.copy(this.sunDir); this.mtnUniforms.uSunCol.value.copy(this.sun.color).multiplyScalar(stage.sun.intensity * 0.5);
    }
    this._placeSkyline(stage);
    this._bakeIBL(stage);
  }

  _bakeIBL(stage) {
    const r = this.renderer, tm = r.toneMapping; r.toneMapping = THREE.NoToneMapping;
    this.cubeCam.update(r, this.bakeScene);
    const old = this.envRT;
    this.envRT = this.pmrem.fromCubemap(this.skyTarget.texture);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = stage.env;
    old?.dispose();
    r.toneMapping = tm;
    // Si hay un .hdr propio en assets/AssetLoader.js, reemplaza al cielo procedural como fuente de IBL.
    loadHDR(this.pmrem).then((env) => { if (env) { this.scene.environment = env; } });
  }

  update(dt, time, focus, camPos, progress) {
    this.backdrop.position.set(camPos.x, 0, camPos.z);
    this.skyUniforms.uRot.value = time * 0.0035;
    this.city.scale.setScalar(lerp(0.85, 1.5, progress)); // la ciudad crece a medida que te acercas a la meta

    this.nextBolt -= dt;
    if (this.nextBolt <= 0) { this._strike(); this.nextBolt = 7 + Math.random() * 16; }
    this.boltT = (this.boltT ?? 9) + dt;
    const t = this.boltT; // doble destello
    this.flash = t < 0.7 ? Math.max(Math.exp(-t * 14), 0.85 * Math.exp(-Math.abs(t - 0.16) * 16), 0.35 * Math.exp(-t * 5)) : 0;
    this.bolt.visible = t < 0.26 && !(t > 0.07 && t < 0.12);
    this.skyUniforms.uFlash.value = this.flash;
    this.sun.intensity = this.sunBase * (1 + this.flash * 2.6);
    this.scene.fog.color.copy(this.fogBase).multiplyScalar(1 + this.flash * 0.7);
    this.beacons.material.opacity = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(time * 2.4), 3);

    // Ajustar el centro del frustum a la grilla de texels evita que las sombras "naden".
    const texel = 60 / this.sun.shadow.mapSize.x, d = this.sunDir;
    this._right.set(d.z, 0, -d.x).normalize(); this._up.crossVectors(d, this._right);
    const a = Math.round(focus.dot(this._right) / texel) * texel, b = Math.round(focus.dot(this._up) / texel) * texel, c = focus.dot(d);
    this.sun.target.position.set(0, 0, 0).addScaledVector(this._right, a).addScaledVector(this._up, b).addScaledVector(d, c);
    this.sun.position.copy(this.sun.target.position).addScaledVector(d, 65);
    this.sun.target.updateMatrixWorld();
  }
}
export { dirFrom, hash };
