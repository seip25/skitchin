import * as THREE from 'three';
import { CURB_H, LAYER_NO_REFLECT, MAX_ROAD_CARS, ROAD_HALF, VIEW_AHEAD, VIEW_BEHIND, WALK_END } from '../config.js';
import { lerp, puddleThreshold, smoothstep, snoise } from '../utils/math.js';
import { asphaltTextures, concreteTextures, grassTextures, roadMacroTexture } from './ProceduralTextures.js';
import * as G from './shaders/road.glsl.js';
import { CROSS_SLOTS } from './Crossings.js';
import { ANCHO_GLSL, calzada } from './Calzada.js';
import { LIVIANO } from '../rendering/Liviano.js';

const SEG = 48, ROWS = 24;
const COUNT = Math.ceil((VIEW_AHEAD + VIEW_BEHIND) / SEG) + 1;

// Sección transversal del borde derecho: [lat, altura, nx, ny]. Se espeja para el lado izquierdo.
const VERGE = [
  [ROAD_HALF, 0, -1, 0], [ROAD_HALF, CURB_H, -1, 0],
  [ROAD_HALF, CURB_H, 0, 1], [WALK_END, CURB_H, 0, 1], [15.4, 0.12, 0, 1], [19, 0.02, 0, 1], [27, 0.1, 0, 1], [42, 0.4, 0, 1], [80, 1.5, 0, 1], [150, 4, 0, 1],
];
// Perfil W del guardarraíl.
const RAIL = [[15.16, 0.86], [15.08, 0.8], [15.08, 0.74], [15.19, 0.68], [15.19, 0.63], [15.08, 0.57], [15.08, 0.51], [15.16, 0.45]];

/** Calzada infinita: un pool de segmentos cuyos vértices se reescriben al reciclarse. */
export class RoadSystem {
  constructor(scene, path) {
    this.path = path;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.hills = 1;

    this.uniforms = {
      uTime: { value: 0 }, uRain: { value: 1 }, uFlash: { value: 0 },
      uPuddleTh: { value: 0.4 }, uWet: { value: 1 }, uTile: { value: new THREE.Vector2() }, uMacro: { value: roadMacroTexture() },
      uPlanarTex: { value: null }, uPlanarMatrix: { value: new THREE.Matrix4() }, uPlanarOn: { value: 0 },
      uFocal: { value: new THREE.Vector2(1, 1) },
      uCars: { value: Array.from({ length: MAX_ROAD_CARS }, () => new THREE.Vector4()) },
      uCarFx: { value: Array.from({ length: MAX_ROAD_CARS }, () => new THREE.Vector4()) },
      uRiders: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, -1e5, 0)) },
      uCross: { value: Array.from({ length: CROSS_SLOTS }, () => new THREE.Vector2(-1e5, 0)) }, // cruces: s de cada cebra
      uLampColor: { value: new THREE.Color() }, uUrban: { value: 0 },
      uSlab: { value: new THREE.Vector4() }, uVia: { value: new THREE.Vector3() }, uCordon: { value: new THREE.Vector2() }, uTierra: { value: new THREE.Vector3(1e7, 1e7, 1) }, uAncho: calzada.u, uEje: calzada.e, uCentro: calzada.c, uDoble: { value: 0 }, uVerge: { value: new THREE.Vector2(1e6, 1e6) },
    };
    this.roadMaterial = this._roadMaterial();
    this.vergeMaterial = this._vergeMaterial();
    this.railMaterial = new THREE.MeshStandardMaterial({ color: 0x8b949b, metalness: 0.85, roughness: 0.34, side: THREE.DoubleSide });

    this.segments = Array.from({ length: COUNT }, () => this._createSegment());
    this.reset();
  }

  // ---------------------------------------------------------------- materiales
  _roadMaterial() {
    const t = asphaltTextures();
    this.uniforms.uTile.value.copy(t.map.repeat); if (LIVIANO) return this._liviana(t);
    const m = new THREE.MeshPhysicalMaterial({
      map: t.map, normalMap: t.normalMap, roughnessMap: t.ormMap, aoMap: t.ormMap,
      roughness: 1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
    });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${G.ROAD_VERT_PARS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${G.ROAD_VERT_MAIN}`);
      // Las farolas llegan por lampPools(); quitar los SpotLight reales del asfalto ahorra mucho en fragment.
      // La luz de freno (puntual) tiñe la calle, pero su brillo en el agua lo da el reflejo planar: sin esto queda un punto rojo suelto.
      const lights = THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', 'clearcoatSpecularDirect = vec3( 0.0 );\n#if 0');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <clearcoat_pars_fragment>', `#include <clearcoat_pars_fragment>\n${G.ROAD_FRAG_PARS}`)
        .replace('#include <map_fragment>', G.ROAD_ALBEDO)
        .replace('#include <roughnessmap_fragment>', G.ROAD_ROUGHNESS)
        .replace('#include <normal_fragment_maps>', G.ROAD_NORMAL)
        .replace('#include <clearcoat_normal_fragment_maps>', G.ROAD_CC_NORMAL)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${G.ROAD_PHYSICAL}`)
        .replace('#include <lights_fragment_begin>', lights)
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${G.ROAD_REFLECTION}`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${G.ROAD_LIGHTS_END}`);
    };
    return m;
  }

  /** El mismo asfalto para el celular: las sombras y luces de los autos van aparte, en Manchas. */
  _liviana(t) {
    const m = new THREE.MeshStandardMaterial({ map: t.map, roughnessMap: t.ormMap, roughness: 1, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${G.ROAD_VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${G.ROAD_VERT_MAIN}`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <clearcoat_pars_fragment>', G.ROAD_FRAG_PARS).replace('#include <map_fragment>', G.ROAD_ALBEDO).replace('#include <roughnessmap_fragment>', G.ROAD_ROUGHNESS)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'))
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${G.ROAD_LIGHTS_END_LIVIANO}`);
    };
    return m;
  }

  _vergeMaterial() {
    const c = concreteTextures(), g = grassTextures();
    const m = new THREE.MeshStandardMaterial({ map: c.map, normalMap: LIVIANO ? null : c.normalMap, roughness: 0.5, metalness: 0, side: THREE.DoubleSide });
    const extra = { uGrass: { value: g.map }, uGrassN: { value: g.normalMap }, uGTile: { value: g.map.repeat } };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, extra, { uLampColor: this.uniforms.uLampColor, uUrban: this.uniforms.uUrban, uWet: this.uniforms.uWet, uCordon: this.uniforms.uCordon, uAncho: calzada.u, uEje: calzada.e, uCentro: calzada.c, uDoble: this.uniforms.uDoble, uVerge: this.uniforms.uVerge, uTierra: this.uniforms.uTierra });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRoad;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace(LIVIANO ? '#include <clearcoat_pars_fragment>' : '#include <normalmap_pars_fragment>', `${LIVIANO ? '' : '#include <normalmap_pars_fragment>'}
          varying vec2 vRoad; uniform sampler2D uGrass, uGrassN; uniform vec2 uGTile; uniform float uUrban, uWet; uniform vec3 uTierra; uniform vec2 uCordon, uVerge; uniform float uDoble;
          ${ANCHO_GLSL}
          ${G.LAMPS_GLSL}`)
        .replace('#include <map_fragment>', `
          float ax = abs(vRoad.x);
          float grass = smoothstep(${WALK_END.toFixed(2)}, ${(WALK_END + 0.25).toFixed(2)}, ax) * (1.0 - uUrban);
          vec3 con = texture2D(map, vMapUv).rgb * mix(0.62, 0.45, smoothstep(14.0, 30.0, ax));
          float bordillo = ax - anchoAt(vRoad.y);
          con *= 1.0 - 0.35 * step(bordillo, 0.22); // cordón más sucio
          float gs = texture2D(uGrass, vRoad * vec2(0.031, 0.017)).g * 4.0 + texture2D(map, vRoad * 0.043).g;
          float cantero = step(uVerge.x, vRoad.y) * step(vRoad.y, uVerge.y) * smoothstep(0.24, 0.34, bordillo) * (1.0 - smoothstep(10.2, 10.4, ax + 0.25 * sin(vRoad.y * 0.7) * gs)); // franja de tierra y pasto entre el cordón y la vereda
          if (uDoble > 0.5) { // doble vereda: tierra junto al cordón, sendero de losas, franja de tierra y pasto con árboles, y la vereda de cada frente
            float lote = floor(vRoad.y / 11.0), hl = fract(sin(lote * 12.9898 + step(0.0, vRoad.x) * 78.233) * 43758.5453), borra = 0.12 * sin(vRoad.y * 1.7) + 0.5 * (gs - 0.6);
            float senda = smoothstep(1.6, 1.7, bordillo) * (1.0 - smoothstep(3.1, 3.2, bordillo)) * step(0.16, hl), junta = max(1.0 - smoothstep(0.03, 0.07, abs(mod(vRoad.y, 2.2) - 1.1)), 1.0 - smoothstep(0.03, 0.06, abs(bordillo - 1.66)));
            float frente = smoothstep(4.55, 4.75, bordillo + borra * 0.2), junta2 = max(1.0 - smoothstep(0.02, 0.05, abs(mod(vRoad.y, 0.9) - 0.45)), 1.0 - smoothstep(0.02, 0.05, abs(mod(bordillo, 0.9) - 0.45)));
            con *= mix(1.0, 1.34 * (1.0 - 0.45 * junta), senda); con = mix(con, con * mix(vec3(0.94, 0.9, 0.84), hl > 0.66 ? vec3(1.18, 0.80, 0.66) : vec3(1.12, 1.08, 1.0), step(0.33, hl)) * (1.0 - 0.3 * junta2), frente);
            cantero = step(uVerge.x, vRoad.y) * step(vRoad.y, uVerge.y) * smoothstep(0.24, 0.34, bordillo) * (1.0 - max(senda, frente));
          }
          float redc = step(bordillo, 0.24) * step(uCordon.x, vRoad.y) * step(vRoad.y, uCordon.y); // cordón pintado de rojo, gastado
          con = mix(con, vec3(0.30, 0.055, 0.05) * (0.5 + 2.2 * con.g), redc * smoothstep(0.1, 0.32, texture2D(map, vMapUv * 0.23).g + 0.12));
          vec3 gr = texture2D(uGrass, vRoad * uGTile).rgb * (0.7 + 1.1 * texture2D(uGrass, vRoad * uGTile * 0.13).g * 4.0);
          diffuseColor.rgb = mix(con * mix(1.5, 1.0, uWet), gr * mix(1.7, 1.0, uWet), grass); // seco: más claro
          vec3 tierra = vec3(0.122, 0.098, 0.070) * (0.62 + 1.5 * texture2D(map, vRoad * 0.31).g) * mix(1.25, 0.7, uWet);
          float yuyo = smoothstep(0.30, 0.62, texture2D(uGrass, vRoad * vec2(0.37, 0.21)).g * 2.6 + 0.30 * sin(vRoad.y * 0.21 + sin(vRoad.y * 0.053) * 3.0) + 0.16 * sin(ax * 2.1 + vRoad.y * 0.13));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(tierra, gr * mix(1.7, 1.0, uWet), yuyo), cantero); grass = max(grass, cantero);
          float dt = smoothstep(uTierra.x - 5.0, uTierra.x + 5.0, vRoad.y) * step(vRoad.y, uTierra.y); // junto a la calle de tierra no hay vereda: tierra pisada y yuyos hacia afuera
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.225, 0.165, 0.103) * (0.62 + 1.7 * texture2D(map, vRoad * 0.31).g + 1.5 * texture2D(map, vRoad * 0.047).g) * mix(1.25, 0.7, uWet), gr * mix(1.7, 1.0, uWet), yuyo * 0.75 * smoothstep(9.0, 14.0, ax)), dt); grass = max(grass, dt);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(0.8, 0.24, uWet) + 0.5 * texture2D(map, vMapUv * 0.31).g * uWet, mix(0.95, 0.72, uWet), grass);')
        .replace('#include <normal_fragment_maps>', LIVIANO ? '' : `
          vec3 mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(uGrassN, vRoad * uGTile).xyz, grass) * 2.0 - 1.0;
          normal = normalize(tbn * mapN);`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse += BRDF_Lambert(material.diffuseColor) * lampPools(vRoad);')
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0'));
    };
    return m;
  }

  // ---------------------------------------------------------------- geometría
  _grid(cols, material, receive = true) {
    const n = cols * (ROWS + 1), g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage));
    const mesh = new THREE.Mesh(g, material);
    mesh.receiveShadow = receive;
    mesh.frustumCulled = true;
    this.group.add(mesh);
    return mesh;
  }
  static _index(cols, skip) {
    const idx = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < cols - 1; c++) {
      if (skip?.(c)) continue;
      const a = r * cols + c;
      idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
    return idx;
  }

  _createSegment() {
    const roadCols = 9, vergeCols = VERGE.length * 2, railCols = RAIL.length * 2;
    const road = this._grid(roadCols, this.roadMaterial);
    road.geometry.setIndex(RoadSystem._index(roadCols));
    road.layers.set(LAYER_NO_REFLECT);
    const verge = this._grid(vergeCols, this.vergeMaterial);
    verge.geometry.setIndex(RoadSystem._index(vergeCols, (c) => c === VERGE.length - 1 || c === VERGE.length - 3 || c === VERGE.length + 1));
    verge.layers.set(LAYER_NO_REFLECT);
    const rail = this._grid(railCols, this.railMaterial);
    rail.geometry.setIndex(RoadSystem._index(railCols, (c) => c === RAIL.length - 1));
    return { index: -999, road, verge, rail };
  }

  _build(seg, index) {
    seg.index = index;
    const s0 = index * SEG, o = new THREE.Vector3(), p = new THREE.Vector3();
    this.path.toWorld(s0 + SEG / 2, 0, 0, o);
    const fill = (mesh, cols, fn) => {
      const pos = mesh.geometry.attributes.position, nor = mesh.geometry.attributes.normal, uv = mesh.geometry.attributes.uv;
      for (let r = 0; r <= ROWS; r++) {
        const s = s0 + (r / ROWS) * SEG, h = this.path.heading(s), ch = Math.cos(h), sh = Math.sin(h);
        for (let c = 0; c < cols; c++) {
          const [lat, y, nx, ny, u = lat] = fn(c, s), i = r * cols + c;
          this.path.toWorld(s, lat, y, p);
          pos.setXYZ(i, p.x - o.x, p.y, p.z - o.z);
          nor.setXYZ(i, nx * ch, ny, nx * sh);
          uv.setXY(i, u, s);
        }
      }
      pos.needsUpdate = nor.needsUpdate = uv.needsUpdate = true;
      mesh.geometry.computeBoundingSphere();
      mesh.position.copy(o); mesh.updateMatrixWorld();
    };
    fill(seg.road, 9, (c, s) => { const w = calzada.half(s); return [lerp(-w, w, c / 8), 0, 0, 1]; });
    const V = VERGE.length;
    fill(seg.verge, V * 2, (c, s) => {
      // El lado izquierdo recorre el perfil al revés para mantener el mismo sentido de los triángulos.
      const left = c < V, idx = left ? V - 1 - c : c - V;
      let [l, y, nx, ny] = VERGE[idx]; if (idx < 3) l = calzada.half(s);
      if (this.real && idx >= 4) {
        // En barrios reales la acera termina en 15.5 m: así no tapa plazas, playas ni el río y nunca se pliega en curvas cerradas.
        if (idx === 4) { l = calzada.borde(s); y = 0.13; }
        else { l = calzada.borde(s) + 0.4; y = -0.14; }
      } else if (this.real && idx === 3) l = Math.min(l, calzada.borde(s) - 0.4);
      const lat = left ? -l : l;
      const hill = smoothstep(24, 90, l) * this.hills * (3.2 + 4 * snoise(s * 0.006 + (left ? 40 : 0), l * 0.012));
      // La cara vertical del cordón necesita UV propia o su base tangente degenera.
      const u = idx === 0 ? Math.sign(lat) * (l - CURB_H) : lat;
      return [lat, y * (l > 20 ? this.hills : 1) + hill, left ? -nx : nx, ny, u];
    });
    const R = RAIL.length;
    fill(seg.rail, R * 2, (c) => {
      const left = c < R, i = left ? c : c - R, [l, y] = RAIL[i];
      const a = RAIL[Math.max(0, i - 1)], b = RAIL[Math.min(R - 1, i + 1)], dl = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dl, dy) || 1;
      return [left ? -l : l, y, (left ? -1 : 1) * (dy / len), -dl / len];
    });
  }

  reset() { for (const s of this.segments) s.index = -999; }
  groundHeight(s, lat) { return Math.abs(lat) > calzada.half(s) ? CURB_H : 0; }

  setStage(stage) {
    this.real = !!stage.real;
    this.hills = stage.hills ?? 1 - stage.urban;
    this.uniforms.uUrban.value = stage.grass !== undefined ? 1 - stage.grass : smoothstep(0.4, 0.8, stage.urban);
    const far = [-1e7, -1e7], u = this.uniforms;
    u.uSlab.value.fromArray(stage.slab ?? [...far, ...far]); u.uVia.value.set(...(stage.oneWay ?? far), stage.singleLine ? 1 : 0); u.uCordon.value.fromArray(stage.cordon ?? far); u.uVerge.value.fromArray(stage.verge ?? [1e6, 1e6]); u.uDoble.value = stage.dobleVereda ? 1 : 0; u.uTierra.value.set(...(stage.tierra ?? [1e7, 1e7]), stage.sinLineas ? 0 : 1); // antes llama a calzada.setStage (main.js)
    for (const s of this.segments) s.rail.visible = stage.rail ?? stage.urban < 0.5;
    this.reset();
  }
  setPuddles(level) { this.uniforms.uPuddleTh.value = puddleThreshold(level); }

  update(playerS, time) {
    this.uniforms.uTime.value = time % 600;
    const first = Math.floor((playerS - VIEW_BEHIND) / SEG);
    let budget = this.segments.some((x) => x.index === -999) ? 99 : 1; // en marcha, a lo sumo un segmento por frame
    for (let i = first; i < first + COUNT && budget > 0; i++) {
      const slot = this.segments[((i % COUNT) + COUNT) % COUNT];
      if (slot.index !== i) { this._build(slot, i); budget--; }
    }
  }
}
