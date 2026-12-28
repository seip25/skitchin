import * as THREE from 'three';
import { NOISE_GLSL } from './noise.glsl.js';
import { LOOK } from './surface.glsl.js';

/**
 * Fachadas procedurales: ventanas encendidas por oficina, montantes, planta baja comercial.
 * Trabaja en metros a partir de la escala de cada instancia, así que un mismo cubo sirve para todo edificio.
 */
export function facadeMaterial({ far = false, real = false, uniforms }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uGrain: LOOK.uGrain, uSkin: LOOK.uSkin });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFac; varying vec3 vFacN; varying float vSeed; varying float vWorldY; varying float vTop, vTall;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 fs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vFac = position * fs; vFacN = normal; vTop = fs.y * (1.0 - position.y); vTall = fs.y;
        vSeed = fract(dot(instanceMatrix[3].xz, vec2(0.01371, 0.02297)) + fs.y * 0.37);
        vWorldY = (instanceMatrix * vec4(position, 1.0)).y - min(instanceMatrix[3].y, 0.0); // los barrios hundidos cuentan desde su propio piso`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vFac; varying vec3 vFacN; varying float vSeed; varying float vWorldY; varying float vTop, vTall;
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
        #ifdef FACADE_REAL
          float r1 = fract(vSeed * 53.7), r2 = fract(vSeed * 17.3), r3 = fract(vSeed * 131.9), house = step(vTall, 8.4);
          // Paleta rioplatense: revoques crema/arena/ocre, terracota, celeste pálido, verde salvia, gris piedra y ladrillo visto.
          vec3 paint = r1 < 0.22 ? vec3(0.62, 0.58, 0.50) : r1 < 0.38 ? vec3(0.56, 0.46, 0.32) : r1 < 0.50 ? vec3(0.49, 0.28, 0.20) : r1 < 0.60 ? vec3(0.36, 0.44, 0.48) : r1 < 0.70 ? vec3(0.40, 0.46, 0.36) : r1 < 0.82 ? vec3(0.46, 0.45, 0.42) : vec3(0.42, 0.20, 0.13);
          if (house < 0.5) paint = mix(paint, vec3(0.50, 0.48, 0.44), 0.52); // edificios: crema, travertino y revoque claro
          // Ladrillo visto en ~20% de fachadas (con junta de mortero en escala real).
          float isBrick = step(0.80, r1) * (1.0 - roof);
          if (isBrick > 0.5) {
            vec2 buv = vec2(fuv.x * 3.8, fuv.y * 10.5);
            float row = floor(buv.y); buv.x += mod(row, 2.0) * 0.5;
            vec2 bf = fract(buv), bfw = max(fwidth(buv), 1e-3);
            float mortar = 1.0 - smoothstep(0.07 - bfw.x, 0.07 + bfw.x, bf.x) * smoothstep(0.11 - bfw.y, 0.11 + bfw.y, bf.y);
            float bvar = 0.86 + 0.28 * hash12(floor(buv) + sd);
            float bfade = 1.0 - smoothstep(0.35, 1.1, max(bfw.x, bfw.y));
            paint = mix(paint * bvar, vec3(0.46, 0.44, 0.40), mortar * 0.65 * bfade);
          }
          // Textura de revoque, humedad/manchas de lluvia bajo aleros y AO en el encuentro con la vereda.
          float plaster = 0.92 + 0.11 * snoise(fuv * vec2(0.38, 0.24) + sd) - 0.07 * smoothstep(0.25, 1.0, snoise(vec2(fuv.x * 1.4, fuv.y * 0.11) + sd));
          float groundAO = 0.58 + 0.42 * smoothstep(0.0, 2.4, vWorldY + snoise(fuv * 0.6) * 0.35);
          paint *= plaster * groundAO * min(1.05, uWall * 1.18);
          float shopHere = step(1.0 - uShopP, fract(vSeed * 91.1)) * step(3.5, vTall);
          // Vidrio con reflejo del cielo según la hora (evita huecos negros planos de día).
          glassCol = mix(vec3(0.025, 0.036, 0.048), uHaze * 0.24 + vec3(0.028, 0.048, 0.068), 0.62) * (0.85 + 0.3 * hash12(id + sd + 19.0));
          if (house > 0.5) { // casas montevideanas: zócalo de piedra, puertas de madera, ventanas con persiana, reja y cornisa
            float fl = floor(vWorldY / 2.95), yy = vWorldY - fl * 2.95, cw = 2.6 + r2 * 1.05, xi = floor(fuv.x / cw), xf = (fract(fuv.x / cw) - 0.5) * cw, ff = max(fwidth(fuv.x), 1e-3), k = hash12(vec2(xi, fl) + sd * 1.3), door = step(0.68, k) * step(fl, 0.5);
            vec2 hw = door > 0.5 ? vec2(0.48, 1.08) : vec2(0.62, 0.64); float yc = door > 0.5 ? 1.08 : 1.62;
            vec2 e = vec2(abs(xf), abs(yy - yc)) - hw; float ed = max(e.x, e.y);
            float open = (1.0 - smoothstep(-ff, ff, ed)) * step(0.85, vTop) * (1.0 - roof);
            float frame = (1.0 - smoothstep(-ff, ff, ed - 0.12)) * step(0.85, vTop) * (1.0 - roof) - open;
            float sill = (1.0 - smoothstep(-ff, ff, abs(xf) - hw.x - 0.16)) * (1.0 - smoothstep(-ff, ff, abs(yy - (yc - hw.y - 0.08)) - 0.06)) * (1.0 - door) * step(0.85, vTop) * (1.0 - roof);
            float lintelSh = smoothstep(0.0, 0.22, (yc + hw.y) - yy); // sombra del dintel arriba de la ventana
            float blind = door > 0.5 ? 1.0 : step(1.0 - fract(k * 7.7) * 1.05, (yy - yc) / 1.28 + 0.5);
            float hb = smoothstep(0.7, 2.2, ff); open = mix(open, 0.22 * (1.0 - roof), hb); frame *= 1.0 - hb; sill *= 1.0 - hb;
            vec3 leaf = door > 0.5 ? mix(vec3(0.16, 0.085, 0.045), vec3(0.07, 0.12, 0.09), step(0.5, r2)) : vec3(0.36, 0.35, 0.32) * (0.72 + 0.28 * step(0.28, fract(yy * 10.0)));
            // Zócalo oscuro en los primeros 60 cm y moldura de cornisa arriba.
            float zocalo = (1.0 - smoothstep(0.55, 0.65, vWorldY)) * (1.0 - roof);
            float cornice = (1.0 - smoothstep(0.38, 0.48, vTop)) * (1.0 - roof);
            float corniceSh = smoothstep(0.42, 0.52, vTop) * (1.0 - smoothstep(0.52, 0.85, vTop)) * (1.0 - roof);
            wall = mix(paint, paint * 0.62, zocalo * 0.75);
            wall = mix(wall, vec3(0.62, 0.60, 0.56), clamp(frame + sill, 0.0, 1.0));
            wall *= 1.0 - corniceSh * 0.26;
            wall = mix(wall, mix(paint * 1.24, vec3(0.68, 0.65, 0.60), 0.35), cornice);
            wall = mix(wall, leaf * (0.78 + 0.22 * lintelSh), open * blind);
            // Reja vertical sutil en ventanas de planta baja.
            float bars = step(0.82, fract(fuv.x * 7.5)) * (1.0 - hb) * (1.0 - door) * step(fl, 0.5) * step(0.45, r3);
            win = open * (1.0 - blind) * (1.0 - bars * 0.7);
            glassCol *= 0.65 + 0.35 * lintelSh;
            winEmit = warm * step(1.0 - uLit * 0.82, k) * win * 0.62;
          } else { // apartamentos montevideanos: losas, balcones con baranda, pilares, dinteles y pretil
            float slab = 1.0 - smoothstep(0.08, 0.14 + fw.y, fr.y);
            float slabSh = smoothstep(0.86, 0.96, fr.y) * (1.0 - blur); // sombra bajo cada losa de balcón
            float pilaster = (1.0 - smoothstep(0.06, 0.10 + fw.x, abs(fr.x - 0.5) * 2.0 - 0.84)) * (1.0 - blur);
            float cornice = (1.0 - smoothstep(0.55, 0.75, vTop)) * (1.0 - roof);
            float corniceSh = smoothstep(0.65, 0.85, vTop) * (1.0 - smoothstep(0.85, 1.35, vTop)) * (1.0 - roof);
            wall = mix(paint, mix(paint * 1.28, vec3(0.66, 0.64, 0.60), 0.35), slab * (1.0 - blur) * step(0.25, r2));
            wall *= 1.0 - slabSh * 0.28 * step(0.25, r2);
            wall = mix(wall, paint * 0.82, pilaster * step(r2, 0.58) * 0.5);
            wall *= 1.0 - corniceSh * 0.25;
            wall = mix(wall, mix(paint * 1.22, vec3(0.64, 0.62, 0.58), 0.4), cornice);
            // Balcón con baranda de hierro o vidrio en la parte baja de las aberturas (~55% de edificios).
            float hasBalc = step(0.42, r2) * (1.0 - blur) * step(4.6, vWorldY);
            float railBand = step(0.10, fr.y) * step(fr.y, 0.40) * hasBalc;
            float topRail = smoothstep(0.36, 0.39, fr.y) * step(fr.y, 0.41) * hasBalc;
            float balusters = step(0.76, fract(fuv.x * 6.5)) * railBand;
            float railMask = clamp(topRail + balusters * 0.65, 0.0, 1.0);
            // Sombra de dintel en el borde superior del vidrio + marco claro.
            float winShade = 0.62 + 0.38 * smoothstep(0.92, 0.55, fr.y);
            glassCol *= winShade;
            win *= (1.0 - railMask * 0.85) * (1.0 - cornice);
            wall = mix(wall, vec3(0.16, 0.18, 0.20), railMask * a.x * (1.0 - roof));
            winEmit *= (1.0 - railMask * 0.75) * (1.0 - cornice);
          }
          // Azotea con pretil claro en el borde y membrana gris/teja roja en el interior.
          vec3 roofCol = r2 < 0.26 ? vec3(0.28, 0.11, 0.075) : r2 < 0.68 ? vec3(0.20, 0.20, 0.19) : vec3(0.31, 0.30, 0.28);
          float rNoise = 0.9 + 0.2 * snoise(vFac.xz * 0.25 + sd);
          wall = mix(wall, roofCol * rNoise, roof);
          // Planta baja: comercios sobrios con toldo a rayas, vidriera cálida y cortina metálica, o hall de edificio.
          if (shop > 0.5) {
            shopEmit *= mix(0.14, 1.0, uShop);
            if (shopHere > 0.5) {
              float openShop = step(0.24, sh1);
              // Paleta sobria de carteles de barrio (azul marino, bordó, verde botella, ocre, grafito, crema).
              float sc = fract(sh1 * 13.7);
              vec3 fasciaCol = sc < 0.18 ? vec3(0.08, 0.17, 0.34) : sc < 0.36 ? vec3(0.42, 0.11, 0.10) : sc < 0.54 ? vec3(0.10, 0.28, 0.19) : sc < 0.72 ? vec3(0.55, 0.38, 0.12) : sc < 0.86 ? vec3(0.15, 0.16, 0.18) : vec3(0.62, 0.57, 0.47);
              float awning = step(0.05, sfx) * step(sfx, 0.95) * step(3.05, vWorldY) * step(vWorldY, 3.45) * step(0.42, fract(sh1 * 5.3));
              float stripe = step(0.5, fract(fuv.x * 2.2));
              vec3 awningCol = mix(fasciaCol * 1.15, vec3(0.76, 0.73, 0.67), stripe);
              float awnSh = smoothstep(2.65, 3.05, vWorldY) * step(vWorldY, 3.05) * step(0.42, fract(sh1 * 5.3));
              float fascia = step(0.08, sfx) * step(sfx, 0.92) * step(3.52, vWorldY) * step(vWorldY, 4.18);
              float fasciaText = fascia * step(0.18, sfx) * step(sfx, 0.82) * step(3.72, vWorldY) * step(vWorldY, 3.98) * step(0.45, hash12(floor(vec2(fuv.x * 4.5, vWorldY * 3.0)) + sd));
              win = glassz * openShop * (1.0 - awning);
              winEmit = vec3(0.0);
              wall = mix(paint * 0.78, fasciaCol, fascia);
              wall = mix(wall, vec3(0.86, 0.83, 0.75), fasciaText * 0.7);
              wall = mix(wall, awningCol, awning);
              // Cortina metálica acanalada en locales cerrados.
              vec3 shutter = vec3(0.24, 0.25, 0.26) * (0.76 + 0.24 * step(0.32, fract(vWorldY * 8.5)));
              wall = mix(wall, shutter, glassz * (1.0 - openShop) * (1.0 - awning));
              glassCol *= 1.0 - awnSh * 0.45;
              // Emisión nocturna cálida de vidriera y cartelera (sin bloques neón chillones).
              vec3 warmSign = mix(fasciaCol * 1.6 + vec3(0.25, 0.20, 0.12), vec3(1.0, 0.86, 0.62), fasciaText * 0.75);
              shopEmit = (warm * glassz * (0.34 + 0.18 * snoise(fuv * vec2(1.1, 0.8) + sd)) * openShop * (1.0 - awnSh * 0.35) + warmSign * fascia * 0.95 * step(0.35, sh1)) * shop * mix(0.10, 1.0, uShop);
            } else {
              shopEmit = vec3(0.0);
              if (house < 0.5) {
                float en = step(abs(sfx - 0.5), 0.14) * step(0.12, vWorldY) * step(vWorldY, 2.75);
                float enFrame = step(abs(sfx - 0.5), 0.17) * step(vWorldY, 2.9) - en;
                wall = mix(paint * 0.80, vec3(0.28, 0.27, 0.25), enFrame);
                win = en * 0.85; winEmit = warm * en * uLit * 0.55;
              }
            }
          }
          winEmit *= mix(0.28, 1.0, uShop);
        #endif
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
