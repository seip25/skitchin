import * as THREE from 'three';
import { HILL_GLSL, relieve } from './world/Relieve.js'; // primero: prepara los shaders de Three antes de crear materiales
import { STAGES } from './config.js';
import { clamp, damp } from './utils/math.js';
import { LINEAS, LINEAS_MIN, Settings } from './core/Settings.js';
import { LOD } from './utils/lod.js';
import { Graficos } from './core/Equipo.js';
import { Input } from './core/Input.js';
import { GameAudio } from './core/Audio.js';
import { CameraRig } from './core/CameraRig.js';
import { RoadPath } from './world/RoadPath.js';
import { calzada } from './world/Calzada.js';
import { RoadSystem } from './world/RoadSystem.js';
import { Roadside } from './world/Roadside.js';
import { Environment } from './world/Environment.js';
import { atmosphere, hourNow, HOUR_NAMES, rollSky, SKY_NAMES } from './world/Atmosphere.js';
import { WeatherSystem } from './world/WeatherSystem.js';
import { setAnisotropy } from './world/ProceduralTextures.js';
import { Player } from './entities/Player.js';
import { Rivals } from './entities/Rivals.js';
import { RIDES } from './entities/Rider.js';
import { Crossings, setRoute } from './world/Crossings.js';
import { StreetLife } from './entities/StreetLife.js';
import { Ciclistas } from './entities/Ciclistas.js';
import { RealCity, realStage } from './world/Uruguay.js';
import { TrafficSystem } from './entities/TrafficSystem.js';
import { Caminera } from './entities/Caminera.js';
import { Obras } from './entities/Obras.js';
import { Esquineros } from './entities/Esquineros.js';
import { Globos } from './entities/Globos.js';
import { PlanarReflection } from './rendering/PlanarReflection.js';
import { StreetProbe } from './rendering/StreetProbe.js';
import { Directo, LIVIANO, Manchas } from './rendering/Liviano.js';
import { PostProcessing } from './rendering/PostProcessing.js';
import { HUD } from './ui/HUD.js';
import { HOUR_LABEL, SettingsPanel, SKY_LABEL } from './ui/SettingsPanel.js';
import { TouchControls } from './ui/TouchControls.js';
import { botonPantalla } from './ui/Pantalla.js';
import { creditos } from './ui/Creditos.js';
import { Sala } from './online/Sala.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const nextFrame = () => new Promise((r) => setTimeout(r, 0)); // cede el hilo para que la pantalla de carga se pinte

class Game {
  async init() {
    const say = async (t) => { $('play').textContent = t; await nextFrame(); };
    // ------------------------------------------------------------- renderer
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: LIVIANO, stencil: false, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; // lo aplica la escena si se dibuja directo; con post lo hace ToneMappingEffect
    renderer.toneMappingExposure = 1.3;
    renderer.shadowMap.enabled = true;
    // En three r182+ PCFSoftShadowMap se fusionó con PCFShadowMap (que ahora es suave y usa shadow.radius).
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false; // una sola actualización por frame aunque haya 3 pases de escena
    renderer.info.autoReset = false;
    setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    this.settings = new Settings(); this.input = new Input(); this.audio = new GameAudio(this.settings);
    this.coarse = matchMedia('(pointer: coarse)').matches; this.graficos = new Graficos(this.settings, renderer.getContext(), query.get('q')); // según la placa y si es celular
    if (HOUR_NAMES.includes(query.get('hora'))) this.settings.set('hour', query.get('hora')); if (SKY_NAMES.includes(query.get('clima'))) this.settings.set('sky', query.get('clima'));
    this.skyRoll = rollSky();

    // ------------------------------------------------------------- mundo
    const scene = this.scene = new THREE.Scene(); this.path = new RoadPath(7);
    await say('ASFALTO…'); this.road = new RoadSystem(scene, this.path);
    await say('CIUDAD…'); this.env = new Environment(scene, renderer); this.roadside = new Roadside(scene, this.path, this.env, this.road.uniforms); this.weather = new WeatherSystem(scene, scene.fog); this.uruguay = new RealCity(scene, this.path, this.env);
    await say('TRÁFICO…'); this.traffic = new TrafficSystem(scene, this.path, this.road.uniforms); this.crossings = this.traffic.crossings = new Crossings(scene, this.path, this.road.uniforms); this.life = new StreetLife(scene, this.path, this.crossings); this.bicis = new Ciclistas(scene, this.path, this.crossings); this.ley = new Caminera(scene, this.path, this.traffic, this.crossings); this.obras = this.traffic.obras = new Obras(scene, this.path); this.oficios = new Esquineros(scene, this.path, this.crossings, this.traffic); this.globos = new Globos(scene);
    await say('CORREDORES…'); this.player = new Player(scene, this.path, this._events()); await nextFrame(); this.rivals = new Rivals(scene, this.path);
    this.rig = new CameraRig(this.path); this.camera = this.rig.camera; this.camera.layers.enableAll(); scene.add(this.camera);

    this.reflection = new PlanarReflection(renderer, scene, this.road.uniforms); this.street = new StreetProbe(renderer, scene, this.road.uniforms); this.street.hidden = [this.traffic.group];
    this.post = LIVIANO ? new Directo(renderer, scene, this.camera) : new PostProcessing(renderer, scene, this.camera, this.settings); if (LIVIANO) this.manchas = new Manchas(scene, this.path, this.road.uniforms, HILL_GLSL);
    this.hud = new HUD(renderer, scene, this.rig.mirror, this.road.uniforms); this.panel = new SettingsPanel(this.settings, this.graficos);
    if (this.graficos.movil) this.graficos.observa((g) => { const b = g.nivel === 'baja'; LOD.cerca = b ? 0.5 : 0.65; this.reflection.cada = 3; this.hud.cada = b ? 8 : 5; }); // pantalla chica: se ahorra donde no se ve
    this.touch = new TouchControls(this.input); addEventListener('touchstart', () => { this.coarse = true; }, { once: true, passive: true, capture: true }); // portátiles con pantalla táctil

    // Los SpotLight/PointLight deben iluminar todas las capas.
    this.headlight = new THREE.SpotLight(0xfff1d6, 0, 42, 0.55, 0.65, 1.4);
    scene.add(this.headlight, this.headlight.target);
    scene.traverse((o) => { if (o.isLight) o.layers.enableAll(); });

    const s = this.settings;
    s.watch('shadows', (n) => {
      const l = this.env.sun; l.castShadow = n > 0;
      if (this.roadside) this.roadside.shadowSpots = n > 0;
      if (n) { l.shadow.mapSize.set(n, n); l.shadow.map?.dispose(); l.shadow.map = null; }
    });
    s.watch('rain', () => this._water()); s.watch('puddles', () => this._water()); s.watch('hour', () => this._look()); s.watch('sky', () => this._look());
    s.watch('reflections', (v) => { this.reflection.setScale(v); this.street.setSize(v >= 0.6 ? 192 : 96); this.street.every = v >= 0.6 ? 3 : 5; });
    s.watch('scale', () => { this.dyn = 1; this.ceil = 1; if (!this.graficos.aplicando) this.inutil = false; this.techo = false; this.previo = 0; this.resize(); }); s.watch('adaptive', (v) => { if (!v) { this.dyn = 1; this.resize(); } });
    addEventListener('resize', () => this.resize());
    this.env.onThunder = (d) => this.audio.thunder(d); this.traffic.onHonk = () => this.audio.honk(); this.crossings.onScare = (f) => { this.audio.scare(); this.globos.dice('susto', f.rig.root); }; this.bicis.onRoce = () => this.audio.scare(); this.rivals.onPelea = (r, o, ko, d) => { if (d < 22) { this.audio.punch(true); if (ko) this.weather.burst(o.rider.root.position, 30, 1); } if (ko) r.festeja = 1.6; if (ko && d < 60) this.globos.dice('rival', r.rider.root); if (ko && d < 90) this.hud.toast(`${r.name} TIRÓ A ${o.name}`, 0, 1); }; this.rivals.onColgado = (r) => { this.player.stamina = Math.min(100, this.player.stamina + 25); this.audio.hitch(); this.hud.toast(`¡${r.name} SE COLGÓ!${this.coarse ? '' : ' · F: GOLPE'}`, 0, 1); };
    this.oficios.onSusto = (f) => { this.audio.scare(); this.globos.dice('susto', f.rig.root); }; this.oficios.onDice = (t, de) => { this.globos.dice(t, de); if (t === 'poli') this.audio.silbato(); };
    this.obras.onPozo = (vos) => { this.audio.pozo(); if (vos) this.hud.toast('POZO', 0, 1); }; this.obras.onCono = () => this.audio.scrape();
    this.rivals.onEmpujon = () => this.audio.punch(false);
    this.obras.onEstampa = (r, c, de) => { // alguien se llevó puesto el contenedor o la volqueta
      const p = this.player, d = r ? Math.abs(r.s - p.s) : 0; if (d > 70) return; this.audio.tacho(1 - d / 70); if (!r) return; this.weather.burst(r.rider.root.position, 26, 1); this.globos.dice('estampa', r.rider.root);
      const que = { contenedor: 'AL CONTENEDOR', volqueta: 'A LA VOLQUETA', obra: 'A LA ZANJA', auto: 'CONTRA UN AUTO' }[c.k]; if (de === 'vos') { p.addScore(750, `¡${r.name} ${que}!`); p.shake = Math.max(p.shake, 0.4); } else if (de) { de.festeja = 1.6; this.hud.toast(`${de.name} MANDÓ A ${r.name} ${que}`, 0, 1); }
    };
    this.traffic.onTaxi = (c) => this.globos.dice('taxi', c.veh.group, 1.75); this.audio.onTema = (c) => this.globos.dice('musica', c.veh.group, 1.75);
    this.rivals.onBurla = (r) => this.globos.dice('rival', r.rider.root);
    this.ley.onSale = (q, m) => { const vos = q === this.player; this.audio.sirena(); this.hud.toast(vos ? (m === 'colgado' ? '¡EL PATRULLERO TE VIO COLGADO! SOLTATE' : `¡${this.ley.uy ? 'LA CAMINERA' : 'LA POLICÍA'}! ACELERÁ`) : `¡LOS CHANCHOS ATRÁS DE ${q.name}!`, 0, 1); };
    this.ley.onFin = (como, q, m) => { const p = this.player; if (q !== p) { if (como === 'multa') this.hud.toast(`MULTARON A ${q.name}`, 0, 1); return; } if (como === 'multa') { this.audio.silbato(); this.hud.toast('¡MULTA! −500', 0, 1); } else if (como === 'zafo') { this.audio.perfect(); p.addScore(400, 'LOS PERDISTE'); } else if (como === 'disimulo') p.addScore(150, 'TE HICISTE EL DISTRAÍDO'); };
    this.life.onSusto = (f) => this.globos.dice('susto', f.rig.root); this.life.onSteal = (v) => { this.audio.scare(); if (v) this.globos.dice('robo', v.rig.root); this.hud.toast('¡LE ARREBATARON EL CELULAR!', 0, 1); }; this.life.onRescue = () => this.audio.punch(true); this.audio.onSong = (s) => this.hud.toast(`♪ ${s.name}`, 0, 1);

    this.time = 0; this.state = 'menu'; this.level = 0; this.stageIndex = +(query.get('stage') ?? STAGES.findIndex((s) => s.id === 'lateja')) % STAGES.length; this.fps = 60; this.muestras = []; this.acc = { t: 0, n: 0 };
    this.sala = new Sala(this); this.red = this.sala.red;
    await say('CLIMA…'); this._menu(); this.load(this.stageIndex); this.resize();
    this.step(0.016); this.render(0.016);
    $('play').disabled = false; $('play').textContent = 'CORRER'; $('jugaronline').disabled = false; $('play').focus(); this.sala.arranca();
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'race') this.pause(); });
    this.last = performance.now(); if (!query.has('manual')) renderer.setAnimationLoop((t) => this.loop(t));
  }

  // --------------------------------------------------------------- flujo
  load(i) {
    const nivel = this.sala.id ? 0 : this.level; this.stageIndex = i; this.stage = STAGES[i]; const real = this.stage.real ? realStage(this.stage.id) : null; this.path.reset(11 + i * 37 + nivel * 5, real?.heads); setRoute(real?.crossings ?? null); relieve.setStage(real, this.path);
    this.slowT = 0; this.tempo = 1;
    calzada.setStage(this.stage); this.road.setStage(this.stage); this.env.setStage(this.stage); this.roadside.setStage(this.stage); this.uruguay.setStage(this.stage); this.obras.setStage(this.stage, real && this.uruguay.paradas, real?.estacionados); this.oficios.setStage(this.stage, real); this.globos.limpia(); this.traffic.setStage(this.stage, this.uruguay.paradas); this._look();
    this.player.reset(); this.rivals.reset(nivel); if (this.red.on) this.red.parrilla(); this.traffic.reset(0); this.crossings.reset(); this.life.setStage(real && this.uruguay.people, real && this.uruguay.paradas); this.bicis.setStage(this.stage); this.ley.setStage(this.stage); this.hud.frame = 0; this.raceTime = 0; this.hurt = 0; this.street.reset(); this._syncMenu();
  }
  /** Hora y clima. En AUTO la hora sale del reloj del dispositivo y el clima se sortea antes de cada carrera. */
  _look() {
    if (!this.stage) return; const s = this.settings, h = this.fija?.hour ?? s.get('hour'), k = this.fija?.sky ?? s.get('sky'), hour = h === 'auto' ? hourNow() : h, sky = k === 'auto' ? this.skyRoll : k, key = this.stage.id + hour + sky;
    if (key !== this.lookKey) { // hornear el cielo cuesta unos milisegundos: sólo si cambió el cielo
      this.lookKey = key; const look = this.look = atmosphere(this.stage, hour, sky);
      const skyKey = (this.stage.hours?.[hour] ? this.stage.id : '') + hour + sky, bake = skyKey !== this.skyBakeKey; this.skyBakeKey = skyKey;
      this.env.setLook(look, bake);
      for (const x of [this.roadside, this.traffic, this.crossings, this.oficios, this.weather, this.uruguay]) x.setLook(look);
      this.road.uniforms.uWet.value = look.wet; this.reflection.setSeco(look.wet === 0); s.factor = { rain: look.rain, puddles: look.puddles }; this._water(); this.street.reset();
    }
    this._syncMenu();
  }
  _water() { const r = this.settings.level('rain'); this.weather.setRain(r); this.road.uniforms.uRain.value = r; this.road.setPuddles(this.settings.level('puddles')); }
  start() {
    this.audio.start(); if (this.state === 'paused') return this.resume();
    this.audio.raceSong(); this.larga();
  }
  /** Carga el barrio y se para en la largada. En una sala la cuenta la da el servidor. */
  larga() {
    this.slowT = 0; this.tempo = 1; this.load(this.stageIndex); this.state = 'count'; this.count = 3.2; this.lastCount = 4; $('menu').hidden = true; $('hud').hidden = false; this.touch.show(this.coarse); this.hud.touch = this.input.autoPush = this.coarse; document.body.classList.toggle('coarse', this.coarse); this.rig.p.lat = this.player.lat; this.hud.frame = 0; this.hud.layout(innerWidth, innerHeight); document.activeElement?.blur();
  }
  pause() { if (this.red.on) { if (!document.hidden) this.sala.pausa(); return; } this.state = 'paused'; this.touch.show(false); $('result').hidden = false; $('result').innerHTML = '<strong>PAUSA</strong>'; $('play').textContent = 'SEGUIR'; $('menu').hidden = false; $('play').focus(); }
  resume() { this.state = 'race'; this.touch.show(this.coarse); $('menu').hidden = true; $('result').hidden = true; $('play').textContent = 'CORRER'; }
  finish(ko) {
    if (this.red.on && ko) return this.red.knockout(); this.state = 'over'; const rank = this.finalRank = this.rivals.rankOf(this.player.s), t = this.raceTime, m = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    this.player.rider.st.fiesta = ko ? 0 : rank <= 3 ? 1 : -1; if (!ko) (rank <= 3 ? this.audio.fury() : this.audio.silbato());
    this.hud.big(ko ? 'K.O.' : rank === 1 ? '¡1º!' : `${rank}º`, 2200); if (this.player.car) this.player._release(false);
    if (this.red.on) { this.red.termina(this.player.score); return this.sala.llegue(); }
    setTimeout(() => {
      const won = !ko && rank <= 3, name = this.stage.name; if (won) { const n = (this.stageIndex + 1) % STAGES.length; if (n === 0) this.level++; this.stageIndex = n; }
      $('result').innerHTML = `<strong>${ko ? 'FUERA DE CARRERA' : `${rank}º EN ${name}`}</strong>${m} · ${this.player.score} puntos<br>${won ? `Siguiente: ${STAGES[this.stageIndex].name}` : 'Termina entre los tres primeros para avanzar'}`;
      $('result').hidden = false; $('play').textContent = won ? 'SIGUIENTE CIUDAD' : 'REINTENTAR'; $('menu').hidden = false; $('hud').hidden = true; this.touch.show(false); this.skyRoll = rollSky(); this.state = 'menu'; this.load(this.stageIndex); $('play').focus();
    }, ko ? 2400 : 3400);
  }

  _menu() {
    const group = (el, items, get, pick) => { for (const [k, label] of items) { const b = document.createElement('button'); b.type = 'button'; b.role = 'radio'; b.textContent = label; b.dataset.k = k; b.onclick = () => { pick(k); this._syncMenu(); }; el.append(b); } el.sync = () => [...el.children].forEach((b) => b.setAttribute('aria-checked', b.dataset.k === String(get()))); };
    group($('rides'), ['inline', 'scooter', 'eskate', 'moto'].map((k) => [k, RIDES[k].short]), () => this.player.rider.kind, (k) => this.player.setRide(k));
    for (const [el, real] of [['cities', false], ['uruguay', true]]) group($(el), STAGES.map((s, i) => [i, s.name, !!s.real]).filter((x) => x[2] === real), () => this.stageIndex, (i) => { if (+i !== this.stageIndex || this.state === 'menu') { if (this.state === 'paused') { $('result').hidden = true; $('play').textContent = 'CORRER'; $('hud').hidden = true; this.state = 'menu'; } this.load(+i); } });
    const names = (l) => [['auto', 'AUTO'], ...Object.entries(l).map(([k, t]) => [k, t.toUpperCase()])], s = this.settings;
    group($('hours'), names(HOUR_LABEL), () => s.get('hour'), (k) => s.set('hour', k)); group($('skies'), names(SKY_LABEL), () => s.get('sky'), (k) => { if (k === 'auto') this.skyRoll = rollSky(); s.set('sky', k); this._look(); });
    $('play').onclick = () => this.start(); $('gear').onclick = () => this.panel.toggle(); botonPantalla(); creditos();
  }
  _syncMenu() {
    for (const id of ['rides', 'cities', 'uruguay', 'hours', 'skies']) $(id).sync?.(); if (!$('hours').sync) return;
    if (this.look) { $('hours').firstChild.textContent = `AUTO · ${HOUR_LABEL[hourNow()].toUpperCase()}`; $('skies').firstChild.textContent = `AUTO · ${SKY_LABEL[this.skyRoll].toUpperCase()}`; }
    $('ridedesc').textContent = this.player.ride.desc;
  }

  _events() {
    const a = this.audio; return {
      toast: (t, p, c) => this.hud.toast(t, p, c), hitch: () => { a.hitch(); this.hud.toast('¡ENGANCHADO!', 0, 1); }, release: (s) => s && a.whoosh(), boost: () => a.whoosh(), drift: () => {}, jump: (ramp, v) => { a.jump(); if (ramp && v > 12) this.slow(0.5, 0.42); }, trick: (t, n) => a.trick(n), perfect: () => { a.perfect(); this.hud.toast('¡PERFECTO!', 0, 1); }, grind: () => {},
      fury: () => { a.fury(); this.hud.toast('¡FURIA! PUNTOS ×2', 0, 1); },
      land: (v, w) => { a.land(v, w); this.rig.kick(v * 0.34); this.weather.burst(this.player.pos, 10 + Math.round(w * 34 + v * 2), 0.7 + v * 0.05); }, crash: (why) => { a.crash(); this.slow(0.25, 0.16); this.hud.toast(why, 0, 1); this.weather.burst(this.player.pos, 60, 1.3); }, damage: (n) => { this.hurt = Math.min(1, this.hurt + n / 28); }, scrape: () => a.scrape(), punched: () => a.punch(true),
    };
  }

  /** Cámara lenta: factor y segundos reales. Sólo afecta al bucle en vivo, no a step(). */
  slow(f, secs) { if (!this.red.on && this.settings.get('slowmo')) { this.slowF = f; this.slowT = secs; } }
  _tempo(dt) { this.slowT = (this.slowT ?? 0) - dt; const to = this.slowT > 0 ? this.slowF : 1; this.tempo = damp(this.tempo ?? 1, to, to < 1 ? 22 : 7, dt); return dt * this.tempo; }

  // --------------------------------------------------------------- simulación
  _combat() {
    const p = this.player, i = this.input; if (i.pressed('w1')) p.weapon = p.weapon === 'bate' || !p.items.bate ? null : 'bate'; if (i.pressed('w2')) p.weapon = p.weapon === 'cadena' || !p.items.cadena ? null : 'cadena';
    if (!i.pressed('punch') || p.punch > (p.mode === 'skitch' ? 0 : 0.25) || p.mode === 'crash' || p.mode === 'air') return;
    const reach = p.weapon === 'cadena' ? 3 : 2.1, r = this.rivals.list.filter((x) => x.mode !== 'crash' && !x.ausente && !(x.red && x.y > 1.3) && Math.abs(x.s - p.s) < reach && Math.abs(x.lat - p.lat) < reach).sort((x, y) => Math.abs(x.s - p.s) - Math.abs(y.s - p.s))[0];
    p.punch = 1; p.rider.st.hit = 1; p.rider.st.hitSide = r ? Math.sign(r.lat - p.lat) || 1 : p.steer < -0.1 ? -1 : 1; this.audio.punch(!!r);
    if (!r) return; const dmg = { bate: 48, cadena: 36 }[p.weapon] ?? 22, ko = this.rivals.hit(r, dmg, Math.sign(r.lat - p.lat) || 1); p.shake = 0.5; if (p.mode === 'skitch') p.stamina = Math.min(100, p.stamina + (ko ? 35 : 7)); // pelear colgado te afirma
    p.addScore(ko ? 500 : 60, ko ? `¡${r.name} AL PISO!` : 'GOLPE');
    if (p.weapon && --p.items[p.weapon] <= 0) p.weapon = null;
  }
  _pickups() {
    const p = this.player; for (const k of this.roadside.pickups) {
      if (k.taken || Math.abs(k.s - p.s) > 1.3 || Math.abs(k.lat - p.lat) > 1.15 || p.y > 1.8) continue;
      k.taken = true; k.group.visible = false; this.audio.pickup();
      if (k.type === 'vida') { p.health = Math.min(100, p.health + 35); this.hud.toast('+35 VIDA', 0, 1); } else if (k.type === 'turbo') { p.items.turbo = Math.min(3, p.items.turbo + 1); this.hud.toast('TURBO', 0, 1); } else { p.items[k.type] = Math.min(9, p.items[k.type] + 3); p.weapon = k.type; this.hud.toast(k.type.toUpperCase(), 0, 1); }
    }
  }

  step(dt) {
    const { player: p, input: i } = this; i.poll(); this.sala.update(dt);
    if (i.pressed('settings')) this.panel.toggle(); if (i.pressed('camera')) this.rig.next(); if (i.pressed('mute')) this.audio.toggleMute(); if (i.pressed('song')) this.audio.skipSong();
    if (i.pressed('confirm') && (this.state === 'menu' || this.state === 'paused') && !$('play').disabled && !this.sala.id && !this.sala.abierta) { this.start(); i.endFrame(); return; }
    if (i.pressed('restart') && !this.red.on && (this.state === 'race' || this.state === 'paused' || this.state === 'over')) { this.start(); i.endFrame(); return; }
    if (i.pressed('pause')) { if (this.state === 'race') this.pause(); else if (this.state === 'paused') this.resume(); }
    if (this.state === 'paused') { i.endFrame(); return; }
    this.time += dt;
    const racing = this.state === 'race' || this.state === 'over';
    if (this.state === 'count') { this.count = this.red.on ? this.red.falta() ?? 9 : this.count - dt; const n = Math.ceil(this.count); if (n < 4 && n !== this.lastCount) { this.lastCount = n; if (n > 0) { this.hud.big(String(n)); this.audio.beep(false); } else { this.state = 'race'; this.hud.big('¡YA!'); this.audio.beep(true); } } }

    this.traffic.update(dt, p, this.weather, this.settings); // antes que el jugador: enganchado, copia la posición ya actualizada
    if (racing) {
      if (this.state === 'race') { this.raceTime = this.red.on ? this.red.tiempo() : this.raceTime + dt; this._combat(); this._pickups(); }
      p.update(dt, this.state === 'over' ? IDLE : i, this);
      if (this.state === 'race') { if (p.s >= this.stage.length) this.finish(false); else if (p.health <= 0) this.finish(true); }
    } else { p.v = 0; p.steer = 0; p._visual(dt, IDLE); }
    this.obras.update(dt, p, this.traffic, this.rivals, this.roadside); this.ley.update(dt, p, this.rivals, this, this.state === 'race', this.stage.length); this.crossings.update(dt, p, this.traffic, this.time); this.life.update(dt, p); this.bicis.update(dt, p);
    this.oficios.update(dt, p, this.obras); this.globos.update(dt, this.camera);
    this.rivals.update(dt, p, this.traffic, this.weather, this.settings, racing, this.oficios.on ? this.crossings.peds.concat(this.oficios.list, this.bicis.zona ? this.bicis.list : []) : this.bicis.zona ? this.crossings.peds.concat(this.bicis.list) : this.crossings.peds, this.roadside);

    this.red.update(dt);
    if (racing && p.y < 0.05 + (Math.abs(p.lat) > calzada.half(p.s) ? 0.14 : 0) && p.v > 3 && p.mode !== 'roof') { const dr = p.mode === 'drift'; this.weather.footSpray(p.pos, this.path.heading(p.s), p.v, p.water * 1.3 + 0.1 + (dr ? 1.1 : 0), dt, 0.24, dr ? -p.driftDir : 0); }
    if (p.mode === 'grind') this.weather.sparks(p.pos, this.path.heading(p.s), p.v, dt * 260); else if (p.fury > 0 && p.mode === 'ride') this.weather.sparks(p.pos, this.path.heading(p.s), p.v, dt * 70);
    this.hurt = Math.max(0, this.hurt - dt * 1.3);

    // Sombras de contacto de los 6 corredores más cercanos
    const u = this.road.uniforms.uRiders.value; u[0].set(p.lat, p.s, Math.max(0, 1 - p.y * 0.6)); [...this.rivals.list].sort((a, b) => Math.abs(a.s - p.s) - Math.abs(b.s - p.s)).slice(0, 5).forEach((r, k) => u[k + 1].set(r.lat, r.s, 1));
    relieve.setRef(p.pos.x, p.pos.z);
    this.manchas?.update(); this.road.update(p.s, this.time); this.roadside.update(p.s, this.time);
    this.rig.update(dt, p, this.state === 'menu' || (this.state === 'paused' && this.raceTime === 0) ? 'menu' : this.state === 'over' && p.mode === 'ride' && p.health > 0 ? 'final' : 'chase', innerWidth / innerHeight);
    this.env.update(dt, this.time, this.focus.copy(p.pos).addScaledVector(this.camera.getWorldDirection(this.dir), 14), this.camera.position, clamp(p.s / this.stage.length));
    this.uruguay.update(this.camera.position, this.time); if (LIVIANO) this.uruguay.aligera(this.camera, p.s, this.stage.length);
    this.weather.update(dt, this.time, this.camera, this.roadside.spots, this.env.flash, this.stage);
    this.audio.update(p, this.traffic, this.settings.level('rain'), racing);
    if (this.headlight && this.look) {
      const hasLamp = p.rider.kind === 'moto' || p.rider.kind === 'scooter' || p.rider.kind === 'bmx';
      const power = hasLamp ? (this.look.lamps * 140) : 0;
      this.headlight.intensity = power; if (LIVIANO) this.headlight.visible = this.look.lamps > 0.02 && hasLamp;
      if (power > 0.5) {
        this.path.toWorld(p.s + 0.7, p.lat, p.y + 0.92, this.headlight.position);
        this.path.toWorld(p.s + 24, p.lat + p.steer * 2.5, p.y + 0.1, this.headlight.target.position); this.headlight.target.position.y += relieve.dy(this.headlight.target.position.x, this.headlight.target.position.z);
        this.headlight.target.updateMatrixWorld();
      }
    }
    if (this.state !== 'menu') this.hud.update(p, this.rivals.nearest(p), this.state === 'over' ? this.finalRank : this.rivals.rankOf(p.s), this.raceTime, this.stage, this.stage.real ? this.uruguay.corner(this.stage.id, p.s) : '', this.ley);
    if (this.coarse && this.state !== 'menu') this.touch.update(p, this, dt);
    const boost = clamp((p.v - 15) / 24); this.post.update(dt, this.time, { speed: racing ? boost : 0, hitched: p.mode === 'skitch', hurt: this.hurt, rain: this.settings.level('rain'), wetBase: this.settings.get('lens') });
    i.endFrame();
  }

  render(dt) {
    const r = this.renderer; r.info.reset(); r.shadowMap.needsUpdate = this.settings.get('shadows') > 0; // la consume el primer pase
    if (LIVIANO) { // primero lo que va a texturas y recién después la pantalla: a la placa de un celular le cuesta caro ir y volver
      this.scene.matrixWorldAutoUpdate = false; this.scene.updateMatrixWorld(); const espejo = this.state !== 'menu' && !$('hud').hidden; this.cuadro = (this.cuadro ?? 0) + 1; r.shadowMap.needsUpdate &&= this.cuadro % 2 === 1;
      relieve.flat(() => this.reflection.render(relieve.on ? this.rig.flat : this.camera)); if (espejo) this.hud.pintaEspejo(); this.post.render(dt); if (espejo) this.hud.ponEspejo(); return;
    }
    this.street.update(this.path, this.player.s); relieve.flat(() => this.reflection.render(relieve.on ? this.rig.flat : this.camera)); this.post.render(dt);
    if (this.state !== 'menu' && !$('hud').hidden) this.hud.renderMirror();
  }

  loop(t) {
    const raw = (t - this.last) / 1000; this.last = t; const dt = clamp(raw, 0.001, 0.05);
    this.step(this._tempo(dt)); if (this.red.on) for (let q = Math.min(raw, 0.25) - dt; q > 0.004; q -= 0.05) this.step(Math.min(q, 0.05)); // en una sala el reloj es de todos: si el equipo viene lento, se simula igual lo que falta
    this.render(dt); this._adapt(raw);
    const p = this.player; this.audio.mix(this.state === 'menu' || this.state === 'paused' ? this.state : 'race', this.slowT > 0 || (p.mode === 'crash' && p.crashT < 0.9)); // también en pausa, cuando step() no corre
  }

  /** Resolución dinámica: baja rápido si no llega a 60, sube despacio y recuerda el techo que falló. */
  _adapt(raw) {
    if (raw > 0.25) return; const a = this.acc; a.t += raw; a.n++; if (this.graficos.movil) this.muestras.push(raw); if (a.t < 1) return; const ms = (a.t / a.n) * 1000; this.fps = Math.round(1000 / ms); a.t = a.n = 0; this.panel.stats(this.fps, this.renderer.domElement, this.renderer.info.render);
    if (this.graficos.movil) return this._adaptMovil();
    if (this.state === 'race' && this.time > 6) { const n = this.graficos.medir(ms, this.dyn); if (n) this.hud.toast(`GRÁFICOS: ${n.toUpperCase()}`, 0, 1); }
    if (!this.settings.get('adaptive') || this.state === 'paused') return;
    if (ms > 18.6 && this.dyn > 0.42) { this.ceil = this.dyn * 0.97; this.dyn = Math.max(0.42, this.dyn * clamp(17 / ms, 0.72, 0.94)); this.good = 0; this.resize(); } else if (ms < 17.4) { this.good = (this.good ?? 0) + 1; if (this.good > 7 && this.dyn < this.ceil * 0.96) { this.dyn = Math.min(this.ceil, this.dyn * 1.07); this.good = 0; this.resize(); } if (this.good > 45) { this.ceil = 1; this.good = 0; } }
  }
  /**
   * En el celular se mide sólo corriendo y con el cuadro típico (los tirones de carga no cuentan). Si va lento baja un paso, y si eso no da velocidad es que el
   * límite no son los puntos: vuelve atrás y no insiste. Si va a pleno, prueba un paso más nítido y se lo queda sólo si no pierde fluidez.
   */
  _adaptMovil() {
    const m = this.muestras.sort((a, b) => a - b), ms = m[m.length >> 1] * 1000; this.muestras = []; if (this.state !== 'race' || this.time < 6) return;
    const n = this.graficos.medir(ms, this.dyn, this.pr <= this.piso * 1.02 || this.inutil); if (n) { this.previo = 0; this.hud.toast(`GRÁFICOS: ${n.toUpperCase()}`, 0, 1); return; }
    if (!this.settings.get('adaptive')) return; const paso = (k) => { this.previo = ms; this.espera = 0; this.dynAntes = this.dyn; this.sube = k > 1; this.dyn *= k; this.lentos = this.good = 0; this.resize(); };
    if (this.previo) {
      if (++this.espera < 3) return; const mal = this.sube ? ms > Math.max(17.6, this.previo * 1.06) : ms > this.previo * 0.93; this.previo = 0;
      if (mal) { this.dyn = this.dynAntes; if (this.sube) this.techo = true; else this.inutil = true; this.resize(); } return;
    }
    if (ms > 21) { this.good = 0; if (this.inutil || this.pr <= this.piso * 1.02) return; this.lentos = (this.lentos ?? 0) + 1; if (this.lentos >= 3) paso(0.86); return; }
    this.lentos = 0; if (ms > 17.3 || this.techo || this.pr >= devicePixelRatio * 0.98 || this.dyn > 1.45) { this.good = 0; return; }
    this.good = (this.good ?? 0) + 1; if (this.good >= 5) paso(1.13);
  }
  resize() {
    if (!this.post || !this.stage) return; const w = innerWidth, h = innerHeight, corta = Math.min(w, h), movil = this.graficos.movil; this.piso = movil ? Math.min(devicePixelRatio, LINEAS_MIN / corta) : 0.35;
    this.pr = Math.min(devicePixelRatio, movil ? 3 : 2, Math.max(this.piso, this.settings.get('scale') * (movil ? LINEAS / corta : 1) * (this.dyn ?? 1)));
    this.renderer.setPixelRatio(this.pr); this.renderer.setSize(w, h, false); this.post.setSize(w, h); this.reflection.setSize(w * this.pr, h * this.pr);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.hud.layout(w, h);
  }
}
const IDLE = { hold: () => false, pressed: () => false, trickDir: () => ({ x: 0, y: 0 }), steer: 0 };
Game.prototype.focus = new THREE.Vector3(); Game.prototype.dir = new THREE.Vector3();

const game = new Game(); window.__game = game; // útil para depurar desde la consola
game.init().catch((e) => { console.error(e); $('play').textContent = 'ERROR AL INICIAR'; $('ridedesc').textContent = `Este juego necesita WebGL2 con aceleración por hardware. ${e.message}`; });
