import * as THREE from 'three';
import { LAYER_NO_REFLECT } from '../config.js';
import { fbm, hash, lerp, mulberry32, smoothstep, snoise } from '../utils/math.js';
import { loadHDR } from '../assets/AssetLoader.js';
import { relieve } from './Relieve.js';
import { LIVIANO, NIEBLA, nieblaLiviana } from '../rendering/Liviano.js';
import { NOISE_GLSL } from './shaders/noise.glsl.js';
import { facadeMaterial } from './shaders/facade.glsl.js';
import { LOOK } from './shaders/surface.glsl.js';

// Niebla con dispersión: mirando hacia el sol se enciende con su color, y lejos de él queda fría. Vale para todos los materiales iluminados.
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace('gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );', `
	vec3 fogTint = fogColor;
	#if defined( STANDARD ) && NUM_DIR_LIGHTS > 0
		float fogSun = max( dot( normalize( - vViewPosition ), directionalLights[ 0 ].direction ), 0.0 );
		fogTint = fogTint * ( 0.9 + 0.1 * fogSun ) + directionalLights[ 0 ].color * ( pow( fogSun, 5.0 ) * 0.05 + pow( fogSun, 28.0 ) * 0.07 );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogTint, fogFactor );`);
nieblaLiviana();

const SHADOW_R = LIVIANO ? 27 : 38; // media ventana de sombras, en metros
const dirFrom = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

/** Cielo (de despejado a tormenta), IBL (PMREM), montañas, skyline, niebla y luz principal con sombras. */
export class Environment {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.flash = 0; this.nextBolt = 6; this.onThunder = null;

    // --- Cielo: las nubes se hornean al cambiar de hora o clima en un cubemap HDR (alfa = cielo abierto) y luego derivan girando.
    this.skyTarget = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.bakeUniforms = { uZenith: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uCloud: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uCover: { value: 1 } };
    this.bakeScene = new THREE.Scene();
    this.bakeScene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.bakeUniforms,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform vec3 uZenith, uMid, uHorizon, uGlow, uCloud, uSun, uSunCol; uniform float uCover;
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
          float open = 1.0 - uCover, dens = smoothstep(-0.35 + open * 0.62, 0.55 + open * 0.55, c);
          float rim = clamp(0.5 + (c - l) * 1.5, 0.0, 1.2);                 // luz por gradiente de densidad
          vec3 dark = mix(uCloud, uMid * 0.55, 0.35), lightc = mix(uMid, uHorizon, 0.55) * 1.12;
          vec3 cl = mix(lightc, dark, dens * 0.85) * (0.62 + 0.6 * rim);
          // Con cielo abierto son cúmulos sueltos, blancos del lado del sol; cubierto, un techo continuo.
          vec3 cumulus = mix(uCloud, uHorizon * 0.55 + uSunCol * 0.62, clamp(rim * 1.05 - dens * 0.3, 0.0, 1.0));
          cl = mix(cl, cumulus, open);
          float cover = smoothstep(0.0, 0.16, h) * 0.95 * mix(dens, 1.0, smoothstep(0.35, 0.9, uCover));
          col = mix(col, cl, cover);
          // Resplandor de la ciudad bajo las nubes, concentrado hacia el frente (-Z).
          float ahead = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), vec3(0.0, 0.0, -1.0)), 0.0), 3.0);
          col += uGlow * (0.05 + 0.26 * ahead) * exp(-h * 9.0) * (0.7 + 0.5 * dens);
          float sun = max(dot(d, uSun), 0.0);
          col += mix(uHorizon, uSunCol, open) * (pow(sun, 6.0) * 0.3 + pow(sun, 60.0) * 0.5) * (1.0 - dens * 0.7);
          col = mix(col, uHorizon * 0.35, (1.0 - smoothstep(-0.12, 0.0, d.y)));
          gl_FragColor = vec4(col, 1.0 - cover * mix(smoothstep(0.0, 0.5, dens), 1.0, uCover));
        }` })));
    this.cubeCam = new THREE.CubeCamera(0.1, 100, this.skyTarget);

    this.skyUniforms = { uSky: { value: this.skyTarget.texture }, uRot: { value: 0 }, uFlash: { value: 0 }, uBolt: { value: new THREE.Vector3(0, 0.4, -1) }, uSunDir: this.bakeUniforms.uSun, uDisc: { value: new THREE.Color() }, uMoon: { value: 0 }, uStars: { value: 0 }, uTime: { value: 0 } };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(6200, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyUniforms,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform samplerCube uSky; uniform float uRot, uFlash, uMoon, uStars, uTime; uniform vec3 uBolt, uSunDir, uDisc;
        float h13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        // Una estrella por celda de una grilla 3D sobre la esfera; titila y se apaga cerca del horizonte.
        float stars(vec3 d){ vec3 q = d * 150.0, id = floor(q), g = fract(q) - 0.5; float r = h13(id); if (r < 0.985) return 0.0;
          vec3 o = vec3(h13(id + 7.0), h13(id + 13.0), h13(id + 19.0)) - 0.5; float w = 0.55 + 0.45 * sin(uTime * (1.5 + r * 900.0 - 885.0) + r * 5000.0);
          return (1.0 - smoothstep(0.04, 0.2, length(g - o * 0.5))) * (0.35 + 1.4 * h13(id + 3.0)) * w * smoothstep(0.03, 0.3, d.y); }
        void main(){
          vec3 d = normalize(vD); float c = cos(uRot), s = sin(uRot);
          vec3 r = vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z);
          vec4 sky = textureCube(uSky, vec3(-r.x, r.yz)); vec3 col = sky.rgb;
          float open = clamp(sky.a, 0.0, 1.0), sd = dot(d, uSunDir);
          if (uStars > 0.0) col += vec3(0.85, 0.92, 1.0) * stars(r) * uStars * open;
          // Sol: disco chico y muy intenso (lo termina el bloom). Luna: disco mayor, con mares.
          float sunDisc = smoothstep(0.99972, 0.99984, sd) * 14.0 + pow(max(sd, 0.0), 900.0) * 1.4 + pow(max(sd, 0.0), 40.0) * 0.16;
          vec3 mp = (d - uSunDir) * 90.0; float mare = 0.72 + 0.28 * sin(mp.x * 2.1 + sin(mp.y * 2.7) * 1.4) * sin(mp.y * 1.9 + mp.z * 1.3);
          float moonDisc = smoothstep(0.99972, 0.99977, sd) * mare * 2.2 + pow(max(sd, 0.0), 700.0) * 0.22 + pow(max(sd, 0.0), 40.0) * 0.05;
          col += uDisc * mix(sunDisc, moonDisc, uMoon) * (0.12 + 0.88 * open);
          float near = pow(max(dot(d, normalize(uBolt)), 0.0), 5.0);
          col += (vec3(0.62, 0.72, 1.0) * near * 2.4 + 0.14) * uFlash * (0.35 + col * 2.2);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.sky.renderOrder = LIVIANO ? 10 : -10; // en el celular va al final: sólo se pinta el cielo que queda a la vista
     this.sky.frustumCulled = false;

    this.backdrop = new THREE.Group(); // sigue a la cámara: montañas y skyline sin paralaje
    this.backdrop.add(this.sky);
    scene.add(this.backdrop);
    this.hazeAmt = { value: 1 };
    this._mountains(); this._skyline(); this._bolt();

    // --- Luz principal: sol, luna o cielo cubierto. El frustum de sombra viaja con el jugador.
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera; c.left = c.bottom = -SHADOW_R; c.right = c.top = SHADOW_R; c.near = 1; c.far = 150;
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.025; this.sun.shadow.radius = 2.8;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x8aa8c8, 0x2a2e33, 0.55);
    scene.add(this.hemi);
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
    this.mtnUniforms = { uH: { value: 500 }, uSnow: { value: 1 }, uRock: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uFlash: this.skyUniforms.uFlash, uHazeAmt: this.hazeAmt };
    this.mountains = new THREE.Mesh(g, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: this.mtnUniforms,
      vertexShader: 'uniform float uH; varying vec3 vP; void main(){ vP = vec3(position.x, position.y * uH, position.z); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vP; uniform vec3 uRock, uHaze, uSun, uSunCol; uniform float uSnow, uH, uFlash, uHazeAmt;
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
          col = mix(col, uHaze * (1.0 + uFlash), clamp(mist * uHazeAmt, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.mountains.position.y = -6; this.mountains.frustumCulled = false;
    this.backdrop.add(this.mountains);
  }

  _skyline() {
    this.facadeUniforms = { uLit: { value: 0.5 }, uLitGain: { value: 1 }, uHaze: { value: new THREE.Color() }, uWall: { value: 1 }, uShop: { value: 1 }, uHazeAmt: this.hazeAmt, uFlash: this.skyUniforms.uFlash };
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
    this.mountains.visible = !!stage.mountains;
    if (stage.mountains) { this.mtnUniforms.uH.value = stage.mountains.h; this.mtnUniforms.uSnow.value = stage.mountains.snow; this.mtnUniforms.uRock.value.set(stage.mountains.rock); }
    this.city.visible = stage.towers > 0; if (stage.towers) this._placeSkyline(stage);
  }

  /** Aplica la receta de Atmosphere.js: se puede llamar en plena carrera. */
  setLook(look, bakeSky = true) {
    this.look = look; const b = this.bakeUniforms, k = this.skyUniforms, f = this.facadeUniforms, m = this.mtnUniforms;
    b.uZenith.value.copy(look.zenith); b.uMid.value.copy(look.mid); b.uHorizon.value.copy(look.horizon); b.uGlow.value.copy(look.glow).multiplyScalar(0.3 + 0.7 * look.lamps); b.uCloud.value.copy(look.cloud); b.uCover.value = look.cover;
    this.sunDir.copy(dirFrom(look.az, look.el)); b.uSun.value.copy(this.sunDir); b.uSunCol.value.copy(look.sun).multiplyScalar(Math.min(1.5, look.power * 0.34));
    k.uDisc.value.copy(look.sun).multiplyScalar(look.disc); k.uMoon.value = look.moon; k.uStars.value = look.stars;
    this.fogBase = look.fog.clone(); this.scene.fog.color.copy(look.fog); this.scene.fog.density = look.fogDensity;
    this.sun.color.copy(look.sun); this.sunBase = look.power; this.hazeAmt.value = look.haze;
    this.hemi.color.copy(look.mid).lerp(look.horizon, 0.45); this.hemi.groundColor.copy(look.sun).multiplyScalar(0.2); this.hemi.intensity = look.hemi; // rebote cálido del piso, cielo menos azul
    const haze = look.fog.clone().lerp(look.horizon, 0.35); f.uHaze.value.copy(haze); m.uHaze.value.copy(haze);
    f.uLit.value = look.lit; f.uLitGain.value = lerp(0.3, 1, look.lamps); f.uShop.value = lerp(0.12, 1, look.lamps); f.uWall.value = look.wall;
    m.uSun.value.copy(this.sunDir); m.uSunCol.value.copy(look.sun).multiplyScalar(look.power * 0.5);
    LOOK.uSkin.value = look.wet; LOOK.uBusLamp.value = 0.9 * look.lamps; LOOK.uRim.value.copy(look.horizon).lerp(look.sun, 0.35).multiplyScalar(look.rim);
    this.renderer.toneMappingExposure = look.exposure; this.nextBolt = 3 + Math.random() * 6; this.boltT = 9;
    if (bakeSky || !this.envRT) this._bakeIBL(look);
    else this.scene.environmentIntensity = look.env;
  }

  _bakeIBL(look) {
    const r = this.renderer, tm = r.toneMapping; r.toneMapping = THREE.NoToneMapping;
    relieve.flat(() => this.cubeCam.update(r, this.bakeScene));
    const old = this.envRT;
    this.envRT = relieve.flat(() => this.pmrem.fromCubemap(this.skyTarget.texture)); // también dibuja una caja
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = look.env;
    old?.dispose();
    r.toneMapping = tm;
    // Si hay un .hdr propio en assets/AssetLoader.js, reemplaza al cielo procedural como fuente de IBL.
    loadHDR(this.pmrem).then((env) => { if (env) { this.scene.environment = env; } });
  }

  update(dt, time, focus, camPos, progress) {
    this.backdrop.position.set(camPos.x, 0, camPos.z);
    this.skyUniforms.uRot.value = this.look.cover > 0.8 ? time * 0.0035 : 0; // con sol a la vista las nubes quedan fijas: su luz está horneada
    this.skyUniforms.uTime.value = time % 900;
    this.city.scale.setScalar(lerp(0.85, 1.5, progress)); // la ciudad crece a medida que te acercas a la meta

    if (this.look.thunder) this.nextBolt -= dt;
    if (this.nextBolt <= 0) { this._strike(); this.nextBolt = 7 + Math.random() * 16; }
    this.boltT = (this.boltT ?? 9) + dt;
    const t = this.boltT; // doble destello
    this.flash = t < 0.7 ? Math.max(Math.exp(-t * 14), 0.85 * Math.exp(-Math.abs(t - 0.16) * 16), 0.35 * Math.exp(-t * 5)) : 0;
    this.bolt.visible = t < 0.26 && !(t > 0.07 && t < 0.12);
    this.skyUniforms.uFlash.value = this.flash;
    this.sun.intensity = this.sunBase * (1 + this.flash * 2.6);
    this.scene.fog.color.copy(this.fogBase).multiplyScalar(1 + this.flash * 0.7); if (LIVIANO) NIEBLA.uNiebla.value.copy(this.scene.fog.color);
    this.beacons.material.opacity = (0.25 + 0.75 * this.look.lamps) * (0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(time * 2.4), 3));

    // Ajustar el centro del frustum a la grilla de texels evita que las sombras "naden".
    const texel = (SHADOW_R * 2) / this.sun.shadow.mapSize.x, d = this.sunDir;
    this._right.set(d.z, 0, -d.x).normalize(); this._up.crossVectors(d, this._right);
    const a = Math.round(focus.dot(this._right) / texel) * texel, b = Math.round(focus.dot(this._up) / texel) * texel, c = focus.dot(d);
    this.sun.target.position.set(0, 0, 0).addScaledVector(this._right, a).addScaledVector(this._up, b).addScaledVector(d, c);
    this.sun.position.copy(this.sun.target.position).addScaledVector(d, 65);
    this.sun.target.updateMatrixWorld();
  }
}
export { dirFrom, hash };
