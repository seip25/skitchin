import * as THREE from 'three';
import { NOISE_GLSL } from './noise.glsl.js';

/**
 * Fachadas procedurales: ventanas encendidas por oficina, montantes, planta baja comercial.
 * Trabaja en metros a partir de la escala de cada instancia, así que un mismo cubo sirve para todo edificio.
 */
export function facadeMaterial({ far = false, real = false, uniforms }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFac; varying vec3 vFacN; varying float vSeed; varying float vWorldY; varying float vTop, vTall;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 fs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vFac = position * fs; vFacN = normal; vTop = fs.y * (1.0 - position.y); vTall = fs.y;
        vSeed = fract(dot(instanceMatrix[3].xz, vec2(0.01371, 0.02297)) + fs.y * 0.37);
        vWorldY = (instanceMatrix * vec4(position, 1.0)).y;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFac; varying vec3 vFacN; varying float vSeed; varying float vWorldY; varying float vTop, vTall;
        uniform float uLit, uWall, uHazeAmt; uniform vec3 uHaze; uniform float uFlash;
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
        #ifdef FACADE_REAL
          float r1 = fract(vSeed * 53.7), r2 = fract(vSeed * 17.3), house = step(vTall, 8.4);
          vec3 paint = r1 < 0.24 ? vec3(0.56, 0.54, 0.49) : r1 < 0.4 ? vec3(0.5, 0.43, 0.29) : r1 < 0.5 ? vec3(0.44, 0.25, 0.18) : r1 < 0.6 ? vec3(0.3, 0.38, 0.42) : r1 < 0.7 ? vec3(0.34, 0.41, 0.3) : r1 < 0.84 ? vec3(0.37, 0.36, 0.34) : vec3(0.3, 0.14, 0.09);
          if (house < 0.5) paint = mix(paint, vec3(0.42, 0.4, 0.36), 0.62); // en altura mandan el revoque gris y la crema
          paint *= (0.93 + 0.1 * snoise(fuv * vec2(0.35, 0.22) + sd) - 0.06 * smoothstep(0.3, 1.0, snoise(vec2(fuv.x * 1.6, fuv.y * 0.12) + sd))) * (0.72 + 0.28 * smoothstep(0.0, 3.0, vWorldY + snoise(fuv * 0.7) * 0.7)) * min(1.0, uWall * 1.15);
          float shopHere = step(1.0 - uShopP, fract(vSeed * 91.1)) * step(3.6, vTall);
          if (house > 0.5) { // casas: puerta, ventanas con persiana y pretil
            float fl = floor(vWorldY / 2.95), yy = vWorldY - fl * 2.95, cw = 2.7 + r2 * 1.1, xi = floor(fuv.x / cw), xf = (fract(fuv.x / cw) - 0.5) * cw, ff = max(fwidth(fuv.x), 1e-3), k = hash12(vec2(xi, fl) + sd * 1.3), door = step(0.68, k) * step(fl, 0.5);
            vec2 hw = door > 0.5 ? vec2(0.48, 1.05) : vec2(0.62, 0.62); float yc = door > 0.5 ? 1.05 : 1.6;
            vec2 e = vec2(abs(xf), abs(yy - yc)) - hw; float ed = max(e.x, e.y), open = (1.0 - smoothstep(-ff, ff, ed)) * step(0.8, vTop) * (1.0 - roof), frame = (1.0 - smoothstep(-ff, ff, ed - 0.11)) * step(0.8, vTop) * (1.0 - roof) - open;
            float blind = door > 0.5 ? 1.0 : step(1.0 - fract(k * 7.7) * 1.1, (yy - yc) / 1.24 + 0.5); // persiana a media altura
            float hb = smoothstep(0.7, 2.2, ff); open = mix(open, 0.22 * (1.0 - roof), hb); frame *= 1.0 - hb;
            vec3 leaf = door > 0.5 ? mix(vec3(0.12, 0.06, 0.03), vec3(0.05, 0.09, 0.07), step(0.5, r2)) : vec3(0.3, 0.29, 0.26) * (0.7 + 0.3 * step(0.25, fract(yy * 9.0)));
            wall = mix(paint, vec3(0.5, 0.49, 0.46), frame) * (1.0 - 0.35 * (1.0 - step(0.45, vWorldY)) * (1.0 - roof)); wall = mix(wall, wall * 1.25, (1.0 - step(0.35, vTop)) * (1.0 - roof)); wall = mix(wall, leaf, open * blind);
            win = open * (1.0 - blind); winEmit = warm * step(1.0 - uLit * 0.8, k) * win * 0.55;
          } else { // apartamentos: losas y balcones claros en cada piso
            float slab = 1.0 - smoothstep(0.1, 0.1 + fw.y, fr.y); wall = mix(paint, paint * 1.3, slab * (1.0 - blur) * step(0.4, r2)) * (1.0 - 0.3 * step(0.86, fr.x) * step(r2, 0.5) * (1.0 - blur));
          }
          vec3 roofCol = r2 < 0.3 ? vec3(0.2, 0.07, 0.045) : r2 < 0.7 ? vec3(0.15, 0.148, 0.14) : vec3(0.28, 0.28, 0.27); wall = mix(wall, roofCol, roof);
          if (shop > 0.5) { shopEmit *= mix(0.12, 1.0, uShop); if (shopHere > 0.5) { win = glassz * step(0.22, sh1); winEmit = vec3(0.0); wall = mix(paint * 0.8, mix(neon, vec3(0.5), 0.35) * 0.4 + 0.03, sign * step(0.35, sh1)); wall = mix(wall, vec3(0.2, 0.21, 0.21) * (0.75 + 0.25 * step(0.3, fract(vWorldY * 7.0))), glassz * step(sh1, 0.22)); } else { shopEmit = vec3(0.0); if (house < 0.5) { float en = step(abs(sfx - 0.5), 0.11) * step(vWorldY, 2.6); win = en * 0.8; wall *= 0.86; winEmit = warm * en * uLit * 0.5; } } }
          winEmit *= mix(0.25, 1.0, uShop);
        #endif
        diffuseColor.rgb = mix(wall, vec3(0.012, 0.018, 0.024), win);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.62, 0.1, win);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = winEmit * uLitGain + shopEmit * uShop;')
      .replace('uniform float uLit,', `uniform float uLitGain, uShop, ${real ? 'uShopP, ' : ''}uLit,`);
    if (real) sh.fragmentShader = `#define FACADE_REAL\n${sh.fragmentShader}`;
    if (far) {
      // El skyline vive más allá de la niebla: calima propia, más densa abajo.
      sh.fragmentShader = `#define FACADE_FAR\n${sh.fragmentShader}`.replace('#include <fog_fragment>', `
        float hz = 0.36 + 0.6 * exp(-max(vWorldY, 0.0) / 46.0);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze * (1.0 + uFlash * 1.5), clamp(hz * uHazeAmt, 0.0, 0.97));`);
    }
  };
  m.customProgramCacheKey = () => `facade-${far}-${real}`;
  return m;
}
