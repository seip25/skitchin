import * as THREE from 'three';
import { NOISE_GLSL } from './noise.glsl.js';
import { LOOK } from './surface.glsl.js';

/**
 * Fachadas procedurales: ventanas encendidas por oficina, montantes, planta baja comercial.
 * Trabaja en metros a partir de la escala de cada instancia, así que un mismo cubo sirve para todo edificio.
 */
export function facadeMaterial({ far = false, uniforms }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uGrain: LOOK.uGrain, uSkin: LOOK.uSkin });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFac; varying vec3 vFacN; varying float vSeed; varying float vWorldY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 fs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vFac = position * fs; vFacN = normal;
        vSeed = fract(dot(instanceMatrix[3].xz, vec2(0.01371, 0.02297)) + fs.y * 0.37);
        vWorldY = (instanceMatrix * vec4(position, 1.0)).y - min(instanceMatrix[3].y, 0.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFac; varying vec3 vFacN; varying float vSeed; varying float vWorldY;
        uniform float uLit, uSkin, uWall, uHazeAmt; uniform sampler2D uGrain; uniform vec3 uHaze; uniform float uFlash;
        ${NOISE_GLSL}`)
      .replace('#include <map_fragment>', `
        float side = step(0.5, abs(vFacN.x)), roof = step(0.5, abs(vFacN.y));
        vec2 fuv = vec2(mix(vFac.x, vFac.z, side), vWorldY);
        float style = fract(vSeed * 7.31);
        vec2 cell = style < 0.4 ? vec2(1.5, 3.6) : style < 0.75 ? vec2(3.2, 3.4) : vec2(2.2, 3.1);
        vec2 gap = style < 0.4 ? vec2(0.05, 0.13) : style < 0.75 ? vec2(0.22, 0.24) : vec2(0.27, 0.2);
        vec2 cuv = fuv / cell, id = floor(cuv), fr = fract(cuv), fw = max(fwidth(cuv), 1e-4);
        vec2 a = smoothstep(gap - fw, gap + fw, fr) * smoothstep(gap - fw, gap + fw, 1.0 - fr);
        float win = a.x * a.y, blur = smoothstep(0.35, 1.1, max(fw.x, fw.y));
        float cover = (1.0 - 2.0 * gap.x) * (1.0 - 2.0 * gap.y);
        win = mix(win, cover, blur) * (1.0 - roof);
        float sd = floor(vSeed * 1000.0) + side * 17.0 + step(0.0, vFacN.x + vFacN.z) * 5.0;
        float rl = hash12(id + sd), office = hash12(vec2(floor(id.x / 5.0) + sd, id.y));
        float lit = step(1.0 - uLit * (0.35 + office * 0.9), rl);
        lit = mix(lit, uLit * 0.8, blur);
        float tone = hash12(id * 1.7 + sd + 3.0);
        vec3 warm = mix(vec3(1.0, 0.62, 0.28), vec3(1.0, 0.86, 0.62), tone);
        vec3 lightCol = mix(warm, vec3(0.62, 0.82, 1.0), step(0.62, office) * 0.8);
        // Interior: techo iluminado, muebles en sombra abajo, persianas a distinta altura y montante central.
        float shade = step(fr.y, 1.0 - gap.y - tone * 0.42 * step(0.5, fract(tone * 7.0)));
        float interior = (0.25 + 0.75 * smoothstep(0.15, 0.8, fr.y)) * (0.6 + 0.4 * hash12(floor(vec2(fr.x * 5.0, fr.y * 3.0)) + id * 3.1)) * mix(0.35, 1.0, shade) * (1.0 - 0.75 * (1.0 - smoothstep(0.015, 0.03, abs(fr.x - 0.5))));
        interior = mix(interior, 0.5, blur);
        vec3 wall = style < 0.4 ? vec3(0.05, 0.065, 0.08) : style < 0.75 ? mix(vec3(0.17, 0.165, 0.155), vec3(0.2, 0.12, 0.085), step(0.6, fract(vSeed * 31.0))) : vec3(0.11, 0.115, 0.12);
        wall *= uWall; wall *= 0.75 + 0.35 * (hash12(floor(fuv * vec2(0.33, 1.7)) + sd)) - 0.25 * (1.0 - smoothstep(0.0, 5.0, vWorldY));
        vec3 winEmit = lightCol * lit * interior * (0.25 + tone * tone * 1.25) * win;
        float shop = 0.0; vec3 shopEmit = vec3(0.0);
        #ifndef FACADE_FAR
          // Planta baja: vidrieras y marquesinas de color que tiñen el pavimento mojado.
          shop = (1.0 - step(4.6, vWorldY)) * (1.0 - roof);
          float sid = floor(fuv.x / 6.5), sfx = fract(fuv.x / 6.5), sh1 = hash12(vec2(sid, sd + 9.0));
          vec3 neon = 0.5 + 0.5 * cos(6.2831 * (sh1 * 3.0 + vec3(0.0, 0.33, 0.67)));
          float glassz = step(0.06, sfx) * step(sfx, 0.94) * step(0.6, vWorldY) * step(vWorldY, 3.2);
          float sign = step(0.1, sfx) * step(sfx, 0.9) * step(3.45, vWorldY) * step(vWorldY, 4.2);
          shopEmit = (warm * glassz * (0.3 + 0.16 * snoise(fuv * vec2(1.3, 0.9) + sd) + 0.12 * step(0.5, fract(fuv.x * 0.45))) * step(0.3, sh1) + neon * sign * 2.2 * step(0.35, sh1)) * shop;
          win *= 1.0 - shop; winEmit *= 1.0 - shop; win += glassz * shop;
        #endif
        vec3 glassCol = mix(vec3(0.014, 0.022, 0.032), uHaze * 0.16 + vec3(0.015, 0.028, 0.042), 0.45);
        // Grano y manchas del revoque; el chorreado baja desde cornisas y se oscurece con la lluvia.
        vec4 gr = texture2D(uGrain, fuv * 0.5), gm = texture2D(uGrain, fuv * 0.057 + vSeed); float drip = texture2D(uGrain, vec2(fuv.x * 0.17, fuv.y * 0.013 + vSeed)).a;
        wall *= (0.86 + 0.28 * gm.b) * (0.93 + 0.14 * gr.g) * (1.0 - 0.3 * smoothstep(0.5, 0.95, drip) * (1.0 - roof)) * (1.0 - 0.3 * uSkin * (0.5 + 0.5 * drip));
        diffuseColor.rgb = mix(wall, glassCol, win);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.82 + (gm.b - 0.5) * 0.26, 0.9, roof) * (1.0 - 0.45 * uSkin), 0.07 + 0.1 * gm.g, win);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = win * 0.22;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifndef FACADE_FAR
          float fRelief = -0.35 * win + (0.014 * gr.g + 0.012 * gr.b) * (1.0 - win) * (1.0 - roof);
          vec3 dpx = dFdx(vViewPosition), dpy = dFdy(vViewPosition);
          float dhx = dFdx(fRelief), dhy = dFdy(fRelief);
          vec3 r1n = cross(dpy, normal), r2n = cross(normal, dpx);
          float det = dot(dpx, r1n);
          if (abs(det) > 1e-6) normal = normalize(normal - (det < 0.0 ? -1.0 : 1.0) * (dhx * r1n + dhy * r2n) * 0.35 / max(abs(det), 1e-4));
        #endif`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = winEmit * uLitGain + shopEmit * uShop;')
      .replace('uniform float uLit,', `uniform float uLitGain, uShop, uLit,`);
    if (far) {
      // El skyline vive más allá de la niebla: calima propia, más densa abajo.
      sh.fragmentShader = `#define FACADE_FAR\n${sh.fragmentShader}`.replace('#include <fog_fragment>', `
        float hz = 0.36 + 0.6 * exp(-max(vWorldY, 0.0) / 46.0);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze * (1.0 + uFlash * 1.5), clamp(hz * uHazeAmt, 0.0, 0.97));`);
    }
  };
  m.customProgramCacheKey = () => `facade-${far}`;
  return m;
}
