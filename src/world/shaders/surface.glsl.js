import * as THREE from 'three';
import { mulberry32 } from '../../utils/math.js';
import { STREET, STREET_GLSL } from '../../rendering/StreetProbe.js';
import { LIVIANO } from '../../rendering/Liviano.js';
import { CABIN_GLSL } from './cabin.glsl.js';
import { LIBREA_GLSL } from '../../entities/Libreas.js';

/*
 * Aspecto de los materiales por color de vértice: sin UV ni texturas propias, cada superficie recibe
 * micro-variación (trama, grano, vetas, manchas) proyectada en triplanar desde una única textura procedural
 * con mipmaps, así no titila a lo lejos. Un solo material dibuja tela, pintura, metal, hormigón o vidrio.
 */

/** Tipo de superficie por vértice (aSurf.x). `auto` se deduce del metal y la rugosidad. */
export const SURF = { auto: 0, cloth: 1, concrete: 2, paint: 3, metal: 4, matte: 5, glass: 6, lit: 7, skin: 8, awning: 9, hair: 10, balcony: 11, lamp: 12, led: 13 };

let grain;
/** 256² repetible. R = trama de tela, G = grano fino, B = manchas suaves, A = vetas en una dirección. */
function grainTexture() {
  if (grain) return grain;
  const S = 256, rng = mulberry32(77), out = new Uint8Array(S * S * 4);
  const layer = (nx, ny) => { // ruido de valor repetible con nx × ny celdas
    const v = Float32Array.from({ length: nx * ny }, rng), f = (t) => t * t * (3 - 2 * t);
    return (x, y) => {
      const u = (x / S) * nx, w = (y / S) * ny, i = Math.floor(u), j = Math.floor(w), a = f(u - i), b = f(w - j), i1 = (i + 1) % nx, j1 = (j + 1) % ny;
      return (v[j * nx + i] * (1 - a) + v[j * nx + i1] * a) * (1 - b) + (v[j1 * nx + i] * (1 - a) + v[j1 * nx + i1] * a) * b;
    };
  };
  const sum = (list) => { const l = list.map(([n, m, w]) => [layer(n, m), w]), t = l.reduce((s, x) => s + x[1], 0); return (x, y) => l.reduce((s, [g, w]) => s + g(x, y) * w, 0) / t; };
  const fine = sum([[128, 128, 1], [64, 64, 0.8], [32, 32, 0.4]]), macro = sum([[4, 4, 1], [9, 9, 0.55], [19, 19, 0.3], [41, 41, 0.16]]), veins = sum([[128, 3, 1], [57, 5, 0.8], [23, 2, 0.6]]), yarn = sum([[64, 8, 1], [8, 64, 1]]);
  const wide = (x) => Math.max(0, Math.min(255, (0.5 + (x - 0.5) * 1.9) * 255)); // el promedio de octavas se apiña en 0,5
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = (y * S + x) * 4, a = Math.sin((x / S) * Math.PI * 64), b = Math.sin((y / S) * Math.PI * 64), over = ((x >> 3) + (y >> 3)) & 1; // hilos que pasan uno por encima del otro
    out[k] = Math.max(0, Math.min(255, (0.25 + 0.5 * (over ? a * a : b * b) + 0.5 * (yarn(x, y) - 0.5)) * 255));
    out[k + 1] = wide(fine(x, y)); out[k + 2] = wide(macro(x, y)); out[k + 3] = wide(veins(x, y));
  }
  grain = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping; grain.magFilter = THREE.LinearFilter; grain.minFilter = THREE.LinearMipmapLinearFilter; grain.generateMipmaps = true; grain.anisotropy = 4; grain.needsUpdate = true;
  return grain;
}

/** Uniforms compartidos por todos los materiales: los fija Environment.setLook una sola vez. */
export const LOOK = {
  get uGrain() { return (this._g ??= { value: grainTexture() }); },
  uRim: { value: new THREE.Color(0, 0, 0) }, uSkin: { value: 0 }, // luz de contorno y película de agua
  uBusLamp: { value: 0 }, // luz interior de los ómnibus
  uNightLit: { value: 0 }, uWinLit: { value: 0.1 }, // brillo de las ventanas y cuántas hay encendidas
};

export const GRAIN_GLSL = /* glsl */ `
uniform sampler2D uGrain;
vec4 skTri(vec3 p, vec3 w){ return texture2D(uGrain, p.zy) * w.x + texture2D(uGrain, p.xz) * w.y + texture2D(uGrain, p.xy) * w.z; }
/* Relieve a partir de una altura en metros (Mikkelsen, derivadas de pantalla). */
vec3 skBump(vec3 N, vec3 P, float h, float face){
  vec3 sx = dFdx(P), sy = dFdy(P), r1 = cross(sy, N), r2 = cross(N, sx); float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); return normalize(max(abs(det), 1e-9) * N - g);
}`;

const RIM_GLSL = /* glsl */ `
  { float skF = 1.0 - saturate(dot(nonPerturbedNormal, geometryViewDir)); float skUp = dot(nonPerturbedNormal, viewMatrix[1].xyz);
    skF *= skF; outgoingLight += uRim * skF * skF * (0.35 + 0.65 * smoothstep(-0.35, 0.75, skUp)) * (0.35 + 1.3 * diffuseColor.rgb) * (skT == 3.0 || skT == 6.0 ? 0.6 : 1.0); }
  #include <opaque_fragment>`;

/**
 * Inyecta en un material estándar los atributos aMat (rugosidad, metal, emisión) y aSurf (superficie, ranura de color, barniz).
 *   slots: nº de colores intercambiables (pintura, acento, ropa…); spin: ruedas que giran en el vértice; rim: luz de contorno.
 *   livery: pintura proyectada de un vehículo de servicio (Libreas.js).
 *   coat: barniz que refleja la calle de verdad (StreetProbe); cabin: vidrios con el interior del vehículo a la vista.
 */
export function patchSurface(m, { slots = 0, spin = false, rim = false, coat = false, cabin = null, livery = null } = {}) {
  const barniz = coat && LIVIANO; if (LIVIANO) coat = false; // liviano: el barniz es un reflejo del cielo sumado al final
  const u = m.userData.u = { uGlowGain: m.userData.glow ?? { value: 1 } };
  if (slots) { u.uSlot = { value: Array.from({ length: slots }, () => new THREE.Color(1, 1, 1)) }; u.uBeam = { value: new THREE.Vector2(1, 1) }; }
  if (spin) u.uRoll = { value: 0 };
  if (coat) Object.assign(u, STREET); if (cabin) Object.assign(u, cabin); if (livery) Object.assign(u, livery);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uGrain: LOOK.uGrain, uRim: LOOK.uRim, uSkin: LOOK.uSkin });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aMat, aSurf; varying vec3 vMat, vLoc, vLocN; varying vec2 vSurf;
        ${slots ? `uniform vec3 uSlot[${slots}]; uniform vec2 uBeam;` : ''}
        ${spin ? 'attribute vec3 aSpin; uniform float uRoll; varying vec2 vLens;' : ''} ${coat ? 'varying vec3 vFlat;' : ''} ${cabin && !LIVIANO ? 'varying vec3 vRay;' : ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        ${spin ? 'float skC = cos(uRoll * aSpin.z), skS = sin(uRoll * aSpin.z); mat2 skR = mat2(skC, skS, -skS, skC); objectNormal.yz = skR * objectNormal.yz;' : ''}`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        ${slots ? `int skSlot = int(aSurf.y + 0.5); if (skSlot > 0 && skSlot <= ${slots}) vColor.rgb *= uSlot[skSlot - 1];` : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vMat = aMat; vSurf = aSurf.xz; vLoc = position; vLocN = normal;
        ${slots ? 'if (aSurf.y > 90.0) vMat.z *= aSurf.y < 91.5 ? uBeam.x : uBeam.y;' : ''}
        ${spin ? 'transformed.yz = aSpin.xy + skR * (transformed.yz - aSpin.xy); vLens = aSpin.xy;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        ${coat ? `vec4 skP = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          skP = instanceMatrix * skP;
        #endif
        vFlat = (modelMatrix * skP).xyz;` : ''}
        ${cabin && !LIVIANO ? `vRay = mvPosition.xyz * mat3(modelViewMatrix);
        #ifdef USE_INSTANCING
          vRay = vRay * mat3(instanceMatrix);
        #endif` : ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vMat, vLoc, vLocN; varying vec2 vSurf; uniform float uGlowGain, uSkin; uniform vec3 uRim;\n${spin ? 'varying vec2 vLens;' : ''}\n${GRAIN_GLSL}\n${coat ? STREET_GLSL : ''}\n${cabin ? (LIVIANO ? 'uniform float uLed[64], uLedN, uLedDark;' : CABIN_GLSL) : ''}\n${livery ? 'uniform sampler2D uLib; uniform vec3 uLibR;' : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float skT = floor(vSurf.x + 0.5), skRough = vMat.x, skMetal = vMat.y, skH = 0.0, skCoat = vSurf.y, skGlow = 1.0; vec3 skIn = vec3(0.0), skTilt = vec3(0.0);
        if (skT < 0.5) skT = skMetal > 0.5 ? 4.0 : skRough > 0.62 ? 5.0 : 0.0;${livery ? LIBREA_GLSL : ''}
        #ifdef LIVIANO
        bool skCloth = skT == 1.0; vec3 skN = abs(vLocN); vec2 skU = skN.x > max(skN.y, skN.z) ? vLoc.zy : skN.y > skN.z ? vLoc.xz : vLoc.xy; float skD = log2(max(length(vViewPosition), 0.5));
        vec4 skA = textureLod(uGrain, skU * (skCloth ? 6.5 : 3.6), skD + (skCloth ? 1.4 : 0.6)), skB = textureLod(uGrain, skU * (skCloth ? 1.7 : 0.62) + 0.37, max(skD - (skCloth ? 0.5 : 1.9), 0.0));
        #else
        vec3 skW = pow(abs(normalize(vLocN)), vec3(5.0)); skW /= skW.x + skW.y + skW.z;
        bool skCloth = skT == 1.0; vec4 skA = skTri(vLoc * (skCloth ? 6.5 : 3.6), skW), skB = skTri(vLoc * (skCloth ? 1.7 : 0.62) + 0.37, skW);
        #endif
        if (skCloth) { // trama de hilo + pliegues anchos; la tela nunca brilla parejo
          float fold = abs(skB.b * 2.0 - 1.0); skH = skA.r * 0.0012 + fold * 0.0046 + skA.b * 0.0008;
          skRough = clamp(max(skRough, 0.74) + (skB.g - 0.5) * 0.25 + (skA.r - 0.5) * 0.2, 0.5, 1.0);
          diffuseColor.rgb *= (0.72 + 0.4 * skA.r) * (0.82 + 0.34 * skB.b) * (0.9 + 0.2 * smoothstep(0.0, 0.35, fold));
        } else if (skT == 2.0) { skH = skA.g * 0.0022; skRough = clamp(0.84 + (skB.b - 0.5) * 0.3, 0.0, 1.0); diffuseColor.rgb *= (0.8 + 0.4 * skB.b) * (0.9 + 0.2 * skA.g);
        } else if (skT == 3.0) { // laca: piel de naranja, roña que sube desde los zócalos y barniz más opaco donde está sucia
          float dirt = smoothstep(0.78, 0.12, vLoc.y + (skB.b - 0.5) * 0.55) * (0.45 + 0.55 * skA.b); dirt = max(dirt * ${coat ? '0.6' : '0.8'}, smoothstep(0.62, 0.95, skB.b) * ${coat ? '0.07' : '0.16'});
          skH = skB.b * 0.0016 + skA.g * 0.00007; skRough = clamp(skRough + (skA.b - 0.5) * ${coat ? '0.05' : '0.16 + (skA.a - 0.5) * 0.08'} + dirt * 0.5, 0.05, 1.0);
          skCoat *= 1.0 - dirt * 0.8; skMetal *= 1.0 - dirt * 0.7; diffuseColor.rgb = mix(diffuseColor.rgb * (0.93 + 0.14 * skB.b), vec3(0.085, 0.074, 0.062), dirt * 0.62);
        } else if (skT == 4.0) { skH = skA.g * 0.00012; skRough = clamp(skRough + (skA.a - 0.5) * 0.3 + (skB.b - 0.42) * 0.22, 0.06, 1.0); diffuseColor.rgb *= 0.78 + 0.32 * skB.b;
        } else if (skT == 5.0) { skH = skA.g * 0.0009; skRough = clamp(skRough + (skA.g - 0.5) * 0.24, 0.2, 1.0); diffuseColor.rgb *= 0.8 + 0.4 * skB.b;
        } else if (skT == 8.0) { skH = skA.g * 0.00025; skRough = clamp(skRough + 0.1 + (skA.b - 0.5) * 0.22, 0.3, 1.0); diffuseColor.rgb *= mix(vec3(0.93, 0.86, 0.84), vec3(1.05, 1.03, 1.02), skB.b);
        } else if (skT == 10.0) { float hv = texture2D(uGrain, vec2(atan(vLoc.x, vLoc.z) * 0.8, vLoc.y * 0.6)).a; skH = hv * 0.0035; skRough = 0.62 + hv * 0.25; diffuseColor.rgb *= 0.55 + 0.8 * hv;
        ${spin ? `} else if (skT == 12.0) { // óptica: carcasa cromada, lupa o celdas de LED y borde encendido
          float asp = max(vSurf.y, 0.2); vec2 lp = vec2(vLens.x * asp, vLens.y), lc = vec2(asp * 0.5, 0.5); bool front = vColor.b > vColor.r * 0.5; vec2 e = min(lp, vec2(asp, 1.0) - lp); float edge = 1.0 - smoothstep(0.10, 0.17, min(e.x, e.y));
          if (front) { vec2 c = vec2(abs(lp.x - lc.x) - asp * 0.2, lp.y - 0.5); float r = length(c), core = 1.0 - smoothstep(0.2, 0.27, r), ring = smoothstep(0.27, 0.3, r) * (1.0 - smoothstep(0.34, 0.38, r)), drl = 1.0 - smoothstep(0.05, 0.1, abs(lp.y - 0.13));
            diffuseColor.rgb = mix(vec3(0.42), vec3(0.03), max(ring, core * 0.6)); skRough = mix(0.16, 0.05, core); skMetal = 1.0 - core; skTilt = vec3(sin(lp.x * 40.0), sin(lp.y * 25.0), 0.0) * 0.3 * (1.0 - max(core, ring)); skGlow = core * 1.25 + drl * 0.55 + 0.05; }
          else { vec2 g = abs(fract(lp * vec2(5.0, 4.0)) - 0.5); float cell = 1.0 - smoothstep(0.24, 0.46, max(g.x, g.y)); diffuseColor.rgb = vec3(0.24, 0.006, 0.005); skRough = 0.1; skMetal = 0.2; skGlow = 0.26 + 1.0 * cell + 1.1 * edge; }
          skCoat = 1.0;
        ${cabin ? `} else if (skT == 13.0) { // cartel de LED: una columna de 7 puntos por número de uLed
          if (abs(vLocN.z) > 0.6 && uLedN > 0.0) { vec2 g = vec2((vLocN.z < 0.0 ? 1.0 - vLens.x : vLens.x) * (uLedN + 4.0) - 2.0, (1.0 - vLens.y) * 10.0 - 1.5), k = floor(g), fr = fract(g) - 0.5; float px = fwidth(g.x), on = 0.0;
            if (k.x >= 0.0 && k.x < uLedN && k.y >= 0.0 && k.y < 7.0) on = mod(floor(uLed[int(k.x)] / exp2(k.y)), 2.0); on *= mix(1.0 - smoothstep(0.32, 0.5, length(fr)), 0.72, smoothstep(0.35, 0.9, px));
            skGlow = uLedDark > 0.5 ? 0.03 + on * 1.6 : 0.42 * (1.0 - on * 0.96); diffuseColor.rgb *= uLedDark > 0.5 ? 0.2 : 1.0 - on * 0.95; }` : ''}` : ''}
        } else { skRough = clamp(skRough + (skB.b - 0.5) * 0.12, 0.03, 1.0); }
        ${cabin && LIVIANO ? 'if (skT == 6.0) { diffuseColor.rgb = vec3(0.012, 0.014, 0.015); skMetal = 0.0; skRough = 0.05; skCoat = 0.7; }' : ''}${cabin && !LIVIANO ? `if (skT == 6.0) { // vidrio: se ve la cabina y, del otro lado, la calle
          float far = length(vViewPosition); vec3 rd = normalize(vRay), wd = inverseTransformDirection(normalize(-vViewPosition), viewMatrix), amb = textureLod(uStreet, vec3(0.0, 1.0, 0.0), uStreetA.w).rgb * 0.6 + textureLod(uStreet, vec3(uStreetA.x, 0.25, uStreetA.y), uStreetA.w).rgb * 0.4;
          vec4 cb = cabin(vLoc, rd, amb, uCabLamp, step(far, 60.0)); skIn = (cb.rgb + (cb.a > 0.0 ? streetTap(wd, 1.0) * cb.a * 0.5 : vec3(0.0))) * vec3(0.52, 0.56, 0.55); diffuseColor.rgb = vec3(0.004); skMetal = 0.0; skRough = 0.04; skCoat = 1.0; }` : ''}
        ${coat ? `if (skT == 3.0) { float px = length(fwidth(vLoc)); if (px < 0.012) { vec3 fc = floor(vLoc * 260.0); vec3 fk = fract(sin(vec3(dot(fc, vec3(127.1, 311.7, 74.7)), dot(fc, vec3(269.5, 183.3, 246.1)), dot(fc, vec3(113.5, 271.9, 124.6)))) * 43758.5453) - 0.5; skTilt = fk * 0.34 * (1.0 - smoothstep(0.002, 0.012, px)); } } // escamas de la pintura metalizada` : ''}
        if (uSkin > 0.0 && skT != 6.0 && skMetal < 0.5) { // mojado: lo poroso oscurece, todo se alisa
          float wetK = uSkin * (0.55 + 0.45 * skB.b); diffuseColor.rgb *= 1.0 - wetK * (skT == 3.0 || skT == 0.0 ? 0.08 : 0.34); skRough = mix(skRough, skRough * 0.5, wetK * (skT == 8.0 || skT == 10.0 ? 0.6 : 0.85)); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * skRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * skMetal;')
      .replace('#include <normal_fragment_maps>', LIVIANO ? '#include <normal_fragment_maps>' : '#include <normal_fragment_maps>\nnormal = skBump(normal, -vViewPosition, skH, faceDirection); normal = normalize(normal + skTilt);')
      .replace('#include <emissivemap_fragment>', LIVIANO ? 'totalEmissiveRadiance += vColor.rgb * min(vMat.z * uGlowGain * skGlow, mix(1.6, 0.8, 1.0 - min(vColor.r, min(vColor.g, vColor.b)) / max(max(vColor.r, max(vColor.g, vColor.b)), 1e-3)));' : 'totalEmissiveRadiance += vColor.rgb * vMat.z * uGlowGain * skGlow + skIn;');
    if (coat) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= clamp(skCoat, 0.0, 1.0); material.clearcoatRoughness = clamp(material.clearcoatRoughness + (skB.b - 0.4) * 0.12, 0.03, 1.0); material.clearcoatF0 = vec3(0.065);')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        if (uStreetP.w > 0.5) {
          radiance = streetTap(inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix), streetLod(material.roughness));
          clearcoatRadiance = streetTap(inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix), streetLod(material.clearcoatRoughness) - 1.0);
        }`);
    if (barniz) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        { float bf = 1.0 - dotNVms; bf *= bf; bf *= bf; reflectedLight.indirectSpecular += getIBLRadiance(geometryViewDir, normal, 0.07 + 0.25 * skRough) * (0.05 + 0.55 * bf) * clamp(skCoat, 0.0, 1.0); }`);
    if (cabin) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0')); // la luz de freno va dentro de la carrocería: no tiene que encender sus espejos ni su caja
    if (rim) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', RIM_GLSL);
  };
  m.customProgramCacheKey = () => `surface-${slots}-${+spin}-${+rim}-${+(coat || barniz)}-${+!!cabin}-${+!!livery}`;
  return m;
}

/** Vértices de las torres: los volúmenes salientes se miden en metros, no en fracciones del edificio estirado. */
const BUILDING_VERTEX = /* glsl */ `
  vec3 bS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  if (aSurf.x > 10.5) { // balcón: losa de 18 cm y baranda de 95 cm a escala real, sea cual sea el edificio
    transformed.y = aPane.z + aPane.y / bS.y; if (abs(position.x) > 0.455) transformed.x = sign(position.x) * (0.462 + aPane.w / bS.x); else transformed.z = sign(position.z) * (0.462 + aPane.w / bS.z);
  } else { vec2 q = max(abs(position.xz) - 0.47, 0.0), sg = sign(position.xz); float y0 = instanceMatrix[3].y; vec2 mt = q * bS.xz;
    if (aSurf.x > 8.5) { // toldo: 75 cm de alto a 2,8 m de la vereda, vuela 1,1 m
      mt = q / 0.062 * 1.1; transformed.y = (2.8 + (position.y - 0.095) / 0.04 * 0.75 - y0) / bS.y;
    } else mt = 0.5 * (1.0 - exp(-mt / 0.5)); // cornisas y balcones: como mucho medio metro, sin perder el orden
    transformed.xz = sg * (min(abs(position.xz), vec2(0.47)) + mt / bS.xz); }`;

/** Material único de las tres torres instanciadas (muro, molduras, toldos, vidrios y ventanas encendidas). */
export function buildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uGrain: LOOK.uGrain, uSkin: LOOK.uSkin, uNightLit: LOOK.uNightLit, uWinLit: LOOK.uWinLit });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMat, aSurf; attribute vec4 aPane; varying vec3 vMat, vM, vMN; varying vec2 vSurf, vB; varying vec4 vPane;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${BUILDING_VERTEX}
        vMat = aMat; vSurf = vec2(aSurf.x, aSurf.x == 2.0 ? step(3.2, aSurf.z * bS.y + instanceMatrix[3].y) : aSurf.z); vMN = normal; vM = vec3(transformed.x * bS.x, instanceMatrix[3].y + transformed.y * bS.y, transformed.z * bS.z);
        vB = vec2(fract(dot(instanceMatrix[3].xz, vec2(0.01371, 0.02297)) + bS.y * 0.37), instanceMatrix[3].y + bS.y);
        // Cada paño se reparte en hojas de ~1,5 m de ancho y pisos de ~3 m.
        vec2 pm = vec2(aPane.z * (abs(normal.x) > 0.5 ? bS.z : bS.x), aPane.w * bS.y); vec2 nc = max(floor(pm / vec2(1.55, 2.9) + 0.5), 1.0); vPane = aSurf.x > 10.5 ? aPane : vec4(aPane.xy * nc, pm / nc);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vMat, vM, vMN; varying vec2 vSurf, vB; varying vec4 vPane; uniform float uSkin, uNightLit, uWinLit;
        ${GRAIN_GLSL}
        float bH(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float bT = floor(vSurf.x + 0.5), bR = vMat.x, bMt = vMat.y, bHt = 0.0, seed = vB.x; vec3 bGlow = vec3(0.0); vec2 bTilt = vec2(0.0);
        vec3 bN = abs(vMN); float bRoof = step(0.6, bN.y); vec2 bUV = bN.y > 0.6 ? vM.xz : bN.x > bN.z ? vM.zy : vM.xy;
        vec4 gA = texture2D(uGrain, bUV * 0.55), gB = texture2D(uGrain, bUV * 0.061 + seed); float drip = texture2D(uGrain, vec2(bUV.x * 0.16, bUV.y * 0.012 + seed)).a;
        if (bT == 2.0) {
          // Un revoque por edificio: arena, ladrillo, piedra, crema u hormigón.
          float k = fract(seed * 7.31); vec3 tint = k < 0.24 ? vec3(1.35, 1.12, 0.84) : k < 0.44 ? vec3(1.3, 0.8, 0.62) : k < 0.66 ? vec3(1.02, 1.0, 0.95) : k < 0.84 ? vec3(1.5, 1.4, 1.2) : vec3(1.0, 1.06, 1.1);
          diffuseColor.rgb *= tint * (0.8 + 0.42 * gB.b) * (0.9 + 0.2 * gA.g);
          float soot = (1.0 - bRoof) * (smoothstep(0.45, 0.95, drip) * 0.26 + 0.28 * (1.0 - smoothstep(0.0, 4.5, vM.y + gB.b * 2.0))); // chorreado y salpicado de vereda
          diffuseColor.rgb *= 1.0 - soot; bR = clamp(0.86 + (gB.b - 0.5) * 0.24 - soot * 0.1, 0.4, 1.0);
          vec2 jf = abs(fract(bUV / vec2(2.4, 1.5)) - 0.5), jw = fwidth(bUV / vec2(2.4, 1.5)); float joint = max(smoothstep(0.492 - jw.x, 0.5, jf.x), smoothstep(0.488 - jw.y, 0.5, jf.y)) * (1.0 - bRoof) * (1.0 - smoothstep(0.15, 0.6, max(jw.x, jw.y)));
          diffuseColor.rgb *= 1.0 - joint * 0.3; bHt = gA.g * 0.007 + gA.b * 0.012 - joint * 0.01;
          if (vSurf.y > 0.5 && vM.y < 3.5 && bRoof < 0.5) { // planta baja: vidrieras con marco, zócalo y portones
            vec2 c = vec2(bUV.x / 3.4, vM.y); float id = floor(c.x), fx = fract(c.x), fw = fwidth(c.x) + 1e-4, h = bH(vec2(id + 3.0, seed * 91.0));
            float pane = smoothstep(0.07, 0.07 + fw, fx) * smoothstep(0.07, 0.07 + fw, 1.0 - fx) * step(0.55, vM.y) * step(vM.y, 2.75), mull = 1.0 - smoothstep(0.008, 0.008 + fw, abs(fx - 0.5));
            if (h < 0.3) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.135, 0.14) * (0.7 + 0.3 * step(0.35, fract(vM.y * 8.0))), pane); bR = mix(bR, 0.55, pane); }
            else { float gl = pane * (1.0 - mull); diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.6 * pane), vec3(0.03, 0.036, 0.04) + 0.05 * gB.b, gl); bR = mix(bR, 0.07, gl); bMt = mix(bMt, 0.25, gl); bHt *= 1.0 - gl; bGlow = vec3(1.0, 0.72, 0.42) * gl * (0.35 + 0.65 * smoothstep(0.4, 2.4, vM.y)) * (0.5 + gA.b) * step(0.42, h) * uNightLit * 0.8; }
          }
        } else if (bT == 6.0 || bT == 7.0) {
          vec2 id = floor(vPane.xy), f = fract(vPane.xy), px = fwidth(vPane.xy) + 1e-4; float ps = vSurf.y * 57.0 + seed * 131.0, h = bH(id + ps), h2 = bH(id * 1.7 + ps + 9.0);
          float far = smoothstep(0.25, 0.9, max(px.x, px.y)); vec2 e = min(f, 1.0 - f) * vPane.zw; float frame = 1.0 - smoothstep(0.035, 0.035 + max(px.x * vPane.z, px.y * vPane.w), min(e.x, e.y)); frame = mix(frame, 0.12, far);
          float drop = h2 < 0.55 ? h2 * 1.5 : 0.08, blind = smoothstep(1.0 - drop - px.y, 1.0 - drop + px.y, f.y); blind = mix(blind, 0.3, far); // persiana a media altura distinta en cada hoja
          float on = step(1.0 - clamp(uWinLit * (bT == 7.0 ? 1.9 : 0.55), 0.0, 0.92), h), depth = 0.35 + 0.65 * smoothstep(0.0, 0.85, f.y);
          vec3 lamp = mix(vec3(1.0, 0.6, 0.27), vec3(0.95, 0.9, 0.78), h2) * mix(1.0, 0.42, step(0.86, h2)); float furn = 0.65 + 0.35 * step(0.4, bH(floor(vec2(f.x * 4.0, f.y * 3.0)) + id * 3.1 + ps));
          diffuseColor.rgb = mix(vec3(0.018, 0.024, 0.03) + 0.03 * h * depth, vec3(0.34, 0.32, 0.28) * (0.75 + 0.25 * step(0.3, fract(f.y * 26.0)) * (1.0 - far)), blind * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.072, 0.076), frame); bR = mix(mix(0.05 + 0.08 * gA.b, 0.32, blind * 0.7), 0.6, frame); bMt = (1.0 - frame) * 0.3 * (1.0 - blind * 0.6);
          bGlow = lamp * on * (1.0 - frame) * mix(depth * furn, 0.55, blind) * uNightLit * (0.5 + 1.1 * h2); bTilt = (vec2(h, h2) - 0.5) * 0.045; // cada vidrio refleja un cielo apenas distinto
        } else if (bT == 9.0) { // lona a rayas con los colores de siempre
          float k = fract(seed * 13.7); vec3 a = k < 0.3 ? vec3(0.27, 0.05, 0.045) : k < 0.55 ? vec3(0.045, 0.13, 0.085) : k < 0.8 ? vec3(0.075, 0.07, 0.066) : vec3(0.36, 0.21, 0.06); float w = fwidth(bUV.x * 1.7), st = mix(smoothstep(0.5 - w, 0.5 + w, abs(fract(bUV.x * 1.7) - 0.5) * 2.0), 0.5, smoothstep(0.3, 1.0, w));
          diffuseColor.rgb = mix(a, vec3(0.5, 0.47, 0.41), st * step(0.35, fract(seed * 5.3))) * (0.65 + 0.5 * gB.b); bR = 0.92; bHt = gA.b * 0.02; bMt = 0.0;
        } else if (bT == 11.0) { // baranda de hierro o parapeto macizo, según el edificio
          float w = fwidth(bUV.x * 8.0), bars = mix(1.0 - smoothstep(0.2, 0.2 + w, abs(fract(bUV.x * 8.0) - 0.5) * 2.0), 0.24, smoothstep(0.35, 1.0, w)); bars = max(bars, smoothstep(0.88, 0.9, vPane.y));
          float solid = step(0.55, fract(seed * 3.7)); vec3 stucco = diffuseColor.rgb * 1.25 * (0.72 + 0.5 * gB.b) * (0.85 + 0.3 * gA.g);
          float rail = step(0.02, vPane.y) * (1.0 - solid); diffuseColor.rgb = mix(stucco, mix(vec3(0.02, 0.022, 0.025), vec3(0.075, 0.08, 0.085), bars), rail); bR = mix(0.85, mix(0.3, 0.5, bars), rail); bMt = 0.4 * rail; bHt = gA.g * 0.004;
        } else bGlow = vColor.rgb * vMat.z;
        if (bT != 6.0 && bT != 7.0) bGlow += diffuseColor.rgb * vec3(1.0, 0.7, 0.42) * uNightLit * 0.55 * exp(-max(vM.y, 0.0) * 0.15) * (1.0 - bRoof); // baño de las farolas en los pisos bajos
        if (uSkin > 0.0 && bT != 6.0 && bT != 7.0) { float wk = uSkin * (0.5 + 0.5 * drip); diffuseColor.rgb *= 1.0 - 0.36 * wk; bR = mix(bR, bR * 0.5, wk); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bMt;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        ${LIVIANO ? '' : 'normal = skBump(normal, -vViewPosition, bHt, faceDirection);'} normal = normalize(normal + bTilt.x * cross(normal, viewMatrix[1].xyz) + bTilt.y * viewMatrix[1].xyz);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += bGlow;');
  };
  m.customProgramCacheKey = () => 'building';
  return m;
}
/**
 * Follaje de tarjetas: la normal "inflada" vale para las dos caras (sin esto, media copa queda negra), la luz del sol
 * atraviesa las hojas a contraluz, cada ejemplar tiene su verde y el recorte conserva la densidad a lo lejos.
 */
export function foliageMaterial(map, time) {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true, roughness: 0.82, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    if (time) sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vTree; ${time ? `uniform float uTime;` : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${time ? WIND : ''}
        vec2 tq = fract(instanceMatrix[3].xz * vec2(0.1731, 0.2917)); vTree = mix(vec3(0.86, 0.96, 0.9), vec3(1.22, 1.08, 0.72), fract(tq.x + tq.y)) * (0.86 + 0.28 * tq.y);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTree;')
      .replace('#include <alphatest_fragment>', 'vec2 tx = vMapUv * vec2(textureSize(map, 0)); vec2 tdx = dFdx(tx), tdy = dFdy(tx); diffuseColor.a *= 1.0 + 0.22 * max(0.0, 0.5 * log2(max(dot(tdx, tdx), dot(tdy, tdy)))); diffuseColor.rgb *= vTree;\n#include <alphatest_fragment>')
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.directSpecular *= 0.2; reflectedLight.indirectSpecular *= 0.3; reflectedLight.directDiffuse *= vec3(0.62, 0.66, 0.5); // hoja mate: al sol sigue verde, no blanca
        #if NUM_DIR_LIGHTS > 0
          { vec3 L = directionalLights[0].direction; float thru = pow(saturate(dot(-geometryViewDir, L)), 3.0) * 0.26 + 0.09 * saturate(0.4 - dot(normal, L));
            reflectedLight.directDiffuse += directionalLights[0].color * thru * diffuseColor.rgb * vec3(0.36, 0.5, 0.1) * vColor.r; }
        #endif`);
  };
  m.customProgramCacheKey = () => `foliage-${!!time}`;
  return m;
}
/** Balanceo del follaje y los troncos instanciados. */
export const WIND = `float ph = instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.17, amp = 0.012 * position.y;
  transformed.x += (sin(uTime * 1.7 + ph) + 0.5 * sin(uTime * 4.1 + ph * 3.0 + position.y * 1.3)) * amp;
  transformed.z += cos(uTime * 1.3 + ph) * amp * 0.7 + sin(uTime * 7.0 + position.x * 4.0 + ph) * 0.012;`;

/** La sombra tiene que deformarse igual que el edificio. */
export function buildingDepthMaterial() {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aSurf; attribute vec4 aPane;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${BUILDING_VERTEX}`); };
  m.customProgramCacheKey = () => 'building-depth';
  return m;
}
