# Skitch Storm

Carrera de patinaje urbano a alta velocidad, de día o de noche, con sol o bajo la tormenta, en el espíritu del *Skitchin'* de Genesis: te enganchas a los autos, robas su velocidad, sueltas y sales impulsado. Hecho con Three.js y Vite. Todo (autos, personajes, ciudad, texturas, cielo, sonido) se genera por código: no hay archivos externos que descargar.

## Arrancar

```bash
npm install
npm run dev      # desarrollo, http://localhost:5173
npm run build    # versión final en dist/
npm run preview  # sirve dist/
```

Requiere Node 20.19 o superior y un navegador con WebGL2 y aceleración por hardware.

## Controles

| Tecla | Acción |
| --- | --- |
| `W A S D` / flechas | impulso, dirección, freno |
| `Espacio` (mantener) o `E` | engancharse al auto cercano; al soltar sales impulsado |
| `Espacio` sin auto cerca, o `J` | saltar |
| `Shift` + dirección | derrape, carga un mini-turbo |
| `F` · `1` `2` | golpe · elegir bate o cadena |
| `Q` | turbo |
| En el aire | `A/D` giro, `W/S` mortal (hay que volver a pulsar), `E` estrella, `F` agarre |
| `H` `V` `M` `P` | ajustes, cámara, sonido, pausa |

También funciona con gamepad.

### En el celular

El impulso es automático; se juega con dos pulgares, en vertical o apaisado.

- **Izquierda, palanca:** arrastra para girar. Hacia abajo frena; hacia abajo y al costado, derrapa.
- **Derecha, botón grande:** cambia solo entre `SALTAR`, `ENGANCHAR` (mantén apretado), `SOLTAR` y `TRUCO`.
- `GOLPE` y `TURBO` aparecen únicamente cuando sirven.

## Hora y clima

Se eligen en el menú o en plena carrera con `H`:

- **Hora:** amanecer, día, atardecer o noche. En `AUTO` sale del reloj de tu dispositivo.
- **Clima:** despejado, nublado, lluvia o tormenta. En `AUTO` se sortea antes de cada carrera; no consulta el pronóstico real.

Cambian el cielo, el sol o la luna, la niebla, el alumbrado, las ventanas y el agarre: en seco se dobla mejor y no hay spray ni charcos. Las recetas están en `src/world/Atmosphere.js`.

Cuanto más tiempo sigas enganchado, mayor será el impulso, pero el agarre se gasta y el conductor se pone nervioso. Si se vacía, te caes.

## Estructura

```
src/
  main.js                     clase Game: carga, estados, bucle, resolución dinámica
  config.js                   carriles, capas de render y las tres ciudades
  core/                       ajustes, entrada, audio sintetizado, cámaras
  assets/AssetLoader.js       ÚNICO punto para conectar .glb y .hdr propios
  world/
    RoadPath.js               eje curvo infinito de la carretera
    RoadSystem.js             tramos reciclados y material del asfalto mojado
    Roadside.js               farolas, árboles, edificios, carteles, rampas, objetos
    Environment.js            cielo, PMREM, montañas, skyline, rayos, sol y sombras
    Atmosphere.js             hora x clima: una receta que leen todos los sistemas
    WeatherSystem.js          lluvia, salpicaduras y spray
    ProceduralTextures.js     albedo, normal, rugosidad y AO generados
    shaders/                  GLSL de ruido, carretera y fachadas
  entities/                   jugador, rivales, tráfico, vehículos, esqueleto y poses
  rendering/                  reflejo planar y cadena de postprocesado
  ui/                         HUD con retrovisor en vivo, controles táctiles y panel de ajustes
```

## Usar tus propios modelos

1. Copia los archivos a `public/models/` y `public/hdr/`.
2. En `src/assets/AssetLoader.js` cambia el `null` que corresponda:

```js
export const ASSETS = {
  hdr: 'hdr/tormenta_2k.hdr',
  skater: 'models/skater.glb',
  sedan: 'models/sedan.glb',
  suv: null, // sigue siendo procedural
  // ...
};
```

- Unidades en metros, Y arriba, frente mirando a **-Z**, origen en el suelo.
- Los autos se escalan solos al largo de su tipo. Si el material de la carrocería contiene `paint` en el nombre, recibe el color aleatorio del tráfico.
- El patinador reproduce los clips `skate`, `skitch`, `air` y `crash` si existen; con uno solo, usa siempre ese.
- Si un archivo falta o está roto, sale un aviso en la consola y se mantiene la malla procedural.

## Ajustes

`H` abre el panel: hora, clima, sombras, oclusión ambiental, reflejos, lluvia, charcos, bloom, gotas en el lente, resolución, SMAA y volumen, todo en tiempo real. Con *Resolución dinámica* activa, el juego baja la resolución interna si no llega a 60 FPS y la recupera cuando sobra margen.

Parámetros de URL: `?q=baja|media|alta|ultra` (calidad inicial), `?stage=0|1|2` (ciudad), `?hora=amanecer|dia|atardecer|noche`, `?clima=despejado|nublado|lluvia|tormenta`, `?manual` (sin bucle, para depurar con `__game.step(dt)` y `__game.render(dt)`).

## Notas técnicas

- **Sombras:** las versiones actuales de Three.js retiraron `PCFSoftShadowMap`. Se usa `PCFShadowMap`, que ahora da el borde suave que daba aquel.
- **Orden del postprocesado:** N8AO, bloom selectivo, lente y aberración, ACES, viñeta y SMAA.
- **Agua:** el mismo campo de ruido decide los charcos en el shader y en la física (`waterAt()`), así que lo que se ve mojado también salpica y resbala.

El ruido simplex en GLSL se basa en el trabajo de Ian McEwan y Stefan Gustavson (webgl-noise, licencia MIT).
