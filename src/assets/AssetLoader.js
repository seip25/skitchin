import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/*
 * ===========================  PUNTO ÚNICO PARA TUS MODELOS REALES  ===========================
 * Todo el juego funciona sin archivos externos. Para usar modelos propios:
 *   1. Copia los archivos a /public/models y /public/hdr.
 *   2. Cambia el `null` correspondiente por la ruta, p. ej.  sedan: 'models/sedan.glb'
 * Si un archivo falta o falla, se avisa por consola y se mantiene la malla procedural.
 *
 * CONVENCIONES DE LOS .GLB
 *   - Unidades en metros, Y arriba, el frente mirando a -Z, origen en el suelo y centrado.
 *   - Autos: se escalan al largo del tipo (VEHICLES en VehicleFactory.js). Si el material de la
 *     carrocería se llama "paint" (o contiene esa palabra) recibe el color aleatorio del tráfico.
 *     Las luces de freno/faros y las ruedas procedurales se ocultan: usa las del modelo.
 *   - Patinador: si el .glb trae animaciones se reproducen por nombre: "skate", "skitch", "air",
 *     "crash" (ver Player.useModel). Con un solo clip, se usa siempre ese.
 *   - LOD (opcional): models/lod/<nombre>_LOD1.glb y _LOD2.glb, con los mismos nombres de mallas y
 *     materiales y el mismo origen que el modelo completo. Sin esos archivos se usa siempre el completo.
 */
export const ASSETS = {
  hdr: null, //      'hdr/storm_2k.hdr'  -> reemplaza el IBL del cielo procedural
  skater: null, //   'models/skater.glb'
  sedan: 'models/sedan.glb',
  suv: 'models/suv.glb',
  van: 'models/van.glb',
  taxi: 'models/taxi.glb',
  sport: 'models/sport.glb',
  pickup: 'models/pickup.glb',
  bus: 'models/bus.glb',
  truck: 'models/truck.glb',
  moto: 'models/moto.glb',
  scooter: 'models/scooter.glb',
  eskate: 'models/eskate.glb',
  bmx: 'models/bmx.glb',
  helmet: 'models/helmet.glb',
  backpack: 'models/backpack.glb',
  skate: 'models/skate.glb',
  ramp: 'models/ramp.glb',
  rail: 'models/rail.glb',
  lamp: 'models/lamp.glb',
  skater_body: 'models/skater_body.glb',
  pedestrian_body: 'models/pedestrian_body.glb', // las seis personas de la calle (PERSONAS en Crossings.js)
  pedestrian_body2: 'models/pedestrian_body2.glb',
  pedestrian_body3: 'models/pedestrian_body3.glb',
  pedestrian_body4: 'models/pedestrian_body4.glb',
  pedestrian_body5: 'models/pedestrian_body5.glb',
  pedestrian_body6: 'models/pedestrian_body6.glb',
  bldg_tower: 'models/bldg_tower.glb',
  bldg_classic: 'models/bldg_classic.glb',
  bldg_modern: 'models/bldg_modern.glb',
  bldg_uy: 'models/bldg_uy.glb',
  pickup_vida: 'models/pickup_vida.glb',
  pickup_turbo: 'models/pickup_turbo.glb',
  pickup_bate: 'models/pickup_bate.glb',
  pickup_cadena: 'models/pickup_cadena.glb',
  roof_gable: 'models/roof_gable.glb',
  lifeguard: 'models/lifeguard.glb',
  boat: 'models/boat.glb',
  parador: 'models/parador.glb',
};

const base = import.meta.env?.BASE_URL ?? './';
const cache = new Map();

/** Devuelve el gltf (compartido) o null si no hay ruta configurada / no se pudo cargar. */
export const loadModel = (name) => loadGLB(ASSETS[name]);

const WITH_LOD = new Set(['sedan', 'suv', 'van', 'taxi', 'sport', 'pickup', 'bus', 'truck', 'moto', 'scooter', 'eskate', 'bmx', 'helmet', 'skater_body', 'pedestrian_body', 'pedestrian_body2', 'pedestrian_body3', 'pedestrian_body4', 'pedestrian_body5', 'pedestrian_body6', 'bldg_tower', 'bldg_classic', 'bldg_modern']);
let lodsInstalled;
/** Devuelve [LOD1, LOD2] de un modelo, o null si no los tiene. Un modelo propio (otra ruta en ASSETS) no usa los LOD de serie. */
export async function loadLods(name) {
  if (!WITH_LOD.has(name) || ASSETS[name] !== `models/${name}.glb`) return null;
  // Una sola consulta: si la carpeta no está instalada no se piden los demás archivos (algunos servidores responden un HTML en vez de 404).
  lodsInstalled ??= fetch(`${base}models/lod/sedan_LOD1.glb`, { method: 'HEAD' }).then((r) => r.ok && !/html/.test(r.headers.get('content-type') ?? ''), () => false);
  if (!(await lodsInstalled)) return null;
  const lods = await Promise.all([1, 2].map((n) => loadGLB(`models/lod/${name}_LOD${n}.glb`)));
  return lods.every(Boolean) ? lods : null;
}

function loadGLB(url) {
  if (!url) return Promise.resolve(null);
  if (!cache.has(url)) {
    cache.set(url, new GLTFLoader().loadAsync(base + url).then((gltf) => {
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = true;
        const hasAO = !!o.geometry?.attributes?.color;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          if (hasAO) m.vertexColors = true;
          const n = (m.name || '').toLowerCase();
          if (m.envMapIntensity !== undefined) {
            m.envMapIntensity = /glass|chrome|visor/.test(n) ? 1.65 : /paint|rim|gold|accent|metal/.test(n) ? 1.35 : 1.15;
          }
          m.needsUpdate = true;
        }
      });
      return gltf;
    }).catch((e) => { console.warn(`[assets] No se pudo cargar "${url}", sigue la malla anterior.`, e); return null; }));
  }
  return cache.get(url);
}

/** Escala un modelo para que mida `length` metros en Z y lo apoya en el suelo. */
export function fitToLength(object, length) {
  const box = new THREE.Box3().setFromObject(object), size = box.getSize(new THREE.Vector3());
  object.scale.multiplyScalar(length / size.z);
  box.setFromObject(object); const c = box.getCenter(new THREE.Vector3());
  object.position.x -= c.x; object.position.z -= c.z; object.position.y -= box.min.y;
  return object;
}

let hdr;
export function loadHDR(pmrem) {
  if (!ASSETS.hdr) return Promise.resolve(null);
  hdr ??= new HDRLoader().loadAsync(base + ASSETS.hdr).then((t) => { const e = pmrem.fromEquirectangular(t).texture; t.dispose(); return e; })
    .catch((e) => { console.warn('[assets] HDR no disponible, sigue el cielo procedural.', e); return null; });
  return hdr;
}
