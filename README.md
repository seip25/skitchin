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
| En el aire | Flechas o `WASD` eligen la pirueta, `Espacio`/`E` hace una distinta cada vez, `F` mantiene un agarre |
| `H` `V` `P` | ajustes, cámara, pausa |
| `M` `N` | silencio, otra canción |

También funciona con gamepad.

### En el celular

El impulso es automático; se juega con dos pulgares, en vertical o apaisado.

- **Flechas a los costados**, a media altura: un toque corrige apenas y mantenerlas dobla a fondo.
- **`FRENAR` y `TURBO`** abajo a la izquierda. Frenar mientras doblas a buena velocidad, derrapa. `TURBO` aparece cuando tienes uno.
- **`SALTAR` y `GOLPE`** abajo a la derecha.
- **`AGARRAR`** aparece encima del auto que tienes a mano: con un toque alcanza. Enganchado, `SALTAR` pasa a ser `SOLTAR`.
- **En el aire:** las flechas giran, `FRENAR` pasa a `MORTAL`, `GOLPE` a `AGARRE` y `SALTAR` a `TRUCO`, que hace uno distinto cada vez.

## Tránsito

- **Autos:** en la calle hay siempre 6 rápidos cada 4 lentos en tu mano, y 4 de frente. Los rápidos llegan por detrás, te pasan y buscan carril; los lentos van casi siempre por la derecha.
- **Cruces:** cada dos cuadras, más o menos, hay un semáforo o una cebra con baliza. Los autos frenan en rojo y cuando cruza gente. Los apurados sólo ceden si la persona les queda justo delante.
- **La jugada:** cuélgate de un rápido, adelanta y suelta cuando avise `¡VA A FRENAR!`. Si no sueltas, sales igual `DE LARGO` con la inercia, pero con menos impulso.
- **Peatones:** no frenan por ti. Chocar a uno te tira; pasarle al ras lo asusta y suma puntos.

La frecuencia de cruces, los tiempos del semáforo y la cantidad de gente están al comienzo de `src/world/Crossings.js`.

## Barrios de Uruguay

Siete recorridos sobre calles reales: Centro (18 de Julio hasta el Obelisco), Tres Cruces (Bulevar Artigas), Paso Molino (Agraciada hasta el Palacio Legislativo), La Teja (Carlos María Ramírez), Cerro (Grecia hasta la costa), Ciudad del Plata (Ruta 1 y Ruta 1 Vieja) y Playa Pascual (Ruta 1, Río de la Plata y la rambla).

- **Real:** el trazado, las esquinas y sus nombres, la ubicación y el tamaño de los edificios, su altura medida por satélite, el agua, los tanques de La Teja y los semáforos (se usa una parte, para no cortar el ritmo).
- **Aproximado:** el ancho de la calle (el juego necesita seis carriles; lo que estorba se corre), las fachadas, los comercios, buena parte de los árboles y algunas cebras. El terreno es plano, y el Cerro se dibuja más alto (190 m en vez de 134) para que asome.

Los datos ya están en `src/data`: el juego no pide nada a la red. Para rehacerlos o agregar un barrio hace falta Python con `pyarrow numpy shapely imagecodecs`: baja los recortes con `tools/descargar.py` (tipos `segment`, `building`, `infrastructure`, `land`, `land_use` y `water`), suma el recorrido a la tabla `S` de `tools/uruguay.py`, copia el resultado a `src/data` y anótalo en `src/world/Uruguay.js` y `src/config.js`.

**Créditos (no los quites; en el juego están en el enlace `Créditos` del menú):** © colaboradores de OpenStreetMap, vía Overture Maps, con contornos de Microsoft y Google Open Buildings (ODbL). Alturas: Google Open Buildings 2.5D Temporal (CC BY 4.0). La base derivada en `src/data` queda bajo ODbL.

## Música

Cinco canciones originales, escritas para este juego y tocadas en vivo por el navegador: no hay grabaciones, samples ni archivos de audio, así que no dependen de licencias de terceros.

| Canción | Estilo | BPM |
| --- | --- | --- |
| Asfalto caliente | punk rock | 184 |
| Paragolpes | rock | 138 |
| Sin frenos | hardcore | 206 |
| Cadena oxidada | metal callejero | 116 |
| Marea negra | surf punk | 172 |

Van pasando solas. En los ajustes (`H` o el engranaje) se elige una fija o se baja la música sin tocar los efectos. Las partituras están en `src/core/Songs.js`, escritas como texto (`E` acorde abierto, `e` apagado con la palma, `-` deja sonar), y los instrumentos en `src/core/Music.js`.

## Piruetas y flujo

| Dirección en el aire | Pirueta |
| --- | --- |
| Arriba / abajo | Mortal / mortal atrás |
| Izquierda / derecha | 360 (en la moto, tonel) |
| Arriba + costado | Tonel |
| Abajo + costado | Sacacorchos |

- **Botón de truco:** elige solo, según el tiempo de vuelo y el vehículo. Suma 720, doble mortal, águila, zancada, bala y superman; tailwhip en el monopatín; kickflip, heelflip y 360 flip en el skate; sin manos en la moto.
- **Agarre:** safety, mute, indy, método o superman según la dirección. Se combina con cualquier giro y paga por tiempo.
- **Barandas:** se suben solas al ir de frente o al caer cerca (la moto no). Rampa, baranda y rampa forman una línea: la cadena de trucos sigue viva hasta que tocas el suelo. El techo de un auto también la mantiene.
- **Salto común:** es bajo (menos de un metro) y da para un truco rápido. No pasa por encima de los autos: si saltas contra uno, chocas. Un truco suelto en el piso suma puntos, pero no turbo.
- **Volar sobre el tráfico:** sólo con una rampa o con la catapulta, que es saltar justo después de soltarte de un auto.
- **Aterrizaje:** terminar el truco justo antes de tocar el suelo es `¡PERFECTO!` (×1,5). Empezarlo muy tarde paga la mitad, o te tira.
- **Flujo:** trucos, enganches y pasadas al ras llenan la barra azul y dan velocidad. Llena, desata la furia: 7 segundos con puntos dobles y más velocidad máxima.

Los trucos se definen en `src/entities/Tricks.js` y sus poses en `AIR`, en `src/entities/Rider.js`. La cámara lenta de las rampas se apaga en los ajustes (`H`).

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
  core/                       ajustes, entrada, audio sintetizado, música (Music.js, Songs.js), cámaras
  assets/AssetLoader.js       ÚNICO punto para conectar .glb y .hdr propios
  world/
    RoadPath.js               eje curvo infinito de la carretera
    RoadSystem.js             tramos reciclados y material del asfalto mojado
    Uruguay.js                barrios reales: edificios, bocacalles, agua e hitos
    Crossings.js              semáforos, cebras y peatones
    Roadside.js               farolas, árboles, edificios, carteles, rampas, barandas, objetos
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

Al arrancar, el juego mira la placa de video, si es celular o PC y cuántos núcleos y memoria hay, y elige el nivel de gráficos (`src/core/Equipo.js`). Si en carrera no alcanza ni bajando la resolución, baja un nivel solo y lo recuerda una semana. Con `auto`, `baja`, `media`, `alta` o `ultra` en el panel se cambia a mano y queda guardado. No se envía ningún dato: se decide en el navegador.

En celulares y tablets el juego usa un modo liviano (`src/rendering/Liviano.js`): pinta la escena una sola vez, directo a la pantalla y con el suavizado de bordes de la placa, con materiales más cortos, modelos simples a lo lejos y sin dibujar lo que no entra en la vista. La resolución se cuenta en puntos reales de la pantalla y nunca baja de 560 en el lado corto; con la resolución automática baja si va lento y sube si sobra fuerza. `?liviano=1` lo fuerza en una PC y `?liviano=0` lo apaga en un celular. El panel de ajustes muestra los FPS y la resolución en uso.

`H` abre el panel: hora, clima, sombras, oclusión ambiental, reflejos, lluvia, charcos, bloom, gotas en el lente, resolución, SMAA, volumen, música y canción, todo en tiempo real. Con *Resolución dinámica* activa, el juego baja la resolución interna si no llega a 60 FPS y la recupera cuando sobra margen.

Parámetros de URL: `?q=baja|media|alta|ultra` (calidad fija, sin detección), `?stage=0…7` (mapa; sin él arranca en La Teja), `?hora=amanecer|dia|atardecer|noche`, `?clima=despejado|nublado|lluvia|tormenta`, `?manual` (sin bucle, para depurar con `__game.step(dt)` y `__game.render(dt)`).

## Notas técnicas

- **Sombras:** las versiones actuales de Three.js retiraron `PCFSoftShadowMap`. Se usa `PCFShadowMap`, que ahora da el borde suave que daba aquel.
- **Orden del postprocesado:** N8AO, bloom selectivo, lente y aberración, ACES, viñeta y SMAA.
- **Agua:** el mismo campo de ruido decide los charcos en el shader y en la física (`waterAt()`), así que lo que se ve mojado también salpica y resbala.

El ruido simplex en GLSL se basa en el trabajo de Ian McEwan y Stefan Gustavson (webgl-noise, licencia MIT).

## Salas en línea

`JUGAR EN LÍNEA` crea una sala con código y contraseña o entra a una (hasta 8 personas). La invitación por WhatsApp lleva un link con las dos cosas, después del `#`, así que no pasa por ningún servidor. Se puede hablar en la sala y corriendo: apretando la T (o el botón HABLAR) o con detección automática.

Cada equipo simula a su jugador y su tránsito; por el WebSocket viajan posiciones, golpes, el auto del que vas colgado, los resultados y la voz. Los rivales de la máquina los mueve quien da la largada y, si se va, los toma otra persona. El código está en `src/online/` y el servidor en `server/` (ver `server/README.md`).

Para probar en tu PC: `npm run salas` en una terminal, `npm run dev` en otra, y abrir el juego en dos ventanas.
