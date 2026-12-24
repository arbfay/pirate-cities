import '@fontsource/cinzel/latin-800.css';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-700.css';
import { Config } from './core/Config.js';
import { EventBus } from './core/EventBus.js';
import { Engine } from './core/Engine.js';
import { World } from './core/World.js';
import { History } from './core/History.js';
import { Saves, Unopened, trouble } from './core/Save.js';
import * as towns from './core/TownStore.js';
import { Input } from './core/Input.js';
import { CameraController } from './core/CameraController.js';
import { AssetLoader } from './core/AssetLoader.js';
import { installDebugAPI } from './core/DebugAPI.js';
import { MODULES } from './modules/registry.js';
import { makeRng } from './shared/random.js';
import { pitchCamp, drawBack } from './shared/camp.js';

const loadingBar = document.getElementById('loading-bar');
const loadingStatus = document.getElementById('loading-status');
let menuModule = null;
const setLoading = (fraction, text) => {
  if (loadingBar) loadingBar.style.width = `${Math.round(fraction * 100)}%`;
  if (loadingStatus && text) loadingStatus.textContent = text;
  // §5b: the start screen mirrors core progress inside its own panel while modules initialise.
  try { menuModule?.setProgress?.(fraction, text); } catch (_) { /* the menu must never block boot */ }
};

/** What a promise comes to, or null if it fails or takes too long: a browser that stores nothing must still start the game. */
const soon = (promise, ms) => Promise.race([promise, new Promise((ok) => setTimeout(ok, ms, null))]).catch(() => null);

async function boot() {
  const canvas = document.getElementById('game');
  const config = new Config();
  const events = new EventBus();
  const engine = new Engine({ canvas, config, events });
  const world = new World(config);
  world.history = new History(world, events);
  world.saves = new Saves(world, events);
  const assets = new AssetLoader(engine.renderer, events, engine.maxAnisotropy);
  const input = new Input(canvas);
  const cameraController = new CameraController(engine.camera, input, world, canvas);

  const ctx = {
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    camera: engine.camera,
    world,
    events,
    assets,
    input,
    cameraController,
    config,
    modules: {},
    moduleStatus: {},
    uiRoot: document.getElementById('ui-root'),
  };
  const debug = installDebugAPI(ctx);

  engine.onUpdate(function coreInput(dt) {
    input.beginFrame();
    cameraController.update(dt);
  });
  engine.onAfterRender(() => input.endFrame());

  // --- a saved town: asked for before the page was loaded again, or chosen on the start screen ---
  let saved = config.showcase || config.headless ? null : await soon(towns.asked(), 20000);

  // --- start screen: runs BEFORE module init so it can choose the seed the world is built from ---
  if (config.menu && !saved) {
    try {
      const shelves = towns.list().then((list) => ({ list }), () => ({ list: [], refused: true }));
      ctx.towns = (await soon(shelves, 3000)) || { list: [], later: shelves };
      const menu = await import('./modules/menu/index.js');
      ctx.modules.menu = menu;
      menuModule = menu;
      document.getElementById('loading')?.classList.add('hidden');
      const choice = await menu.showStartScreen(ctx);
      if (choice && choice.mode === 'open') saved = choice.saved;
      else if (choice) {
        if (Number.isFinite(choice.seed)) {
          config.seed = choice.seed;
          world.seed = choice.seed;
          world.rng = makeRng(choice.seed);
        }
        if (choice.cityName) world.economy.cityName = choice.cityName;
        config.demo = choice.mode === 'demo';
        ctx.startChoice = choice;
      }
      if (choice) events.emit('game:start', choice);
      document.getElementById('loading')?.classList.remove('hidden');
    } catch (err) {
      console.error('[main] start screen failed, continuing without it', err);
      ctx.moduleStatus.menu = { ok: false, error: String(err && err.stack || err) };
    }
  }

  if (saved) {
    try {
      saved.town = JSON.parse(saved.text);
      const why = trouble(saved.town) || (saved.town.size !== world.size ? 'It was built on a map of another size.' : null);
      if (why) throw new Unopened(why);
      config.seed = world.seed = saved.town.seed;
      world.rng = makeRng(world.seed);
      config.demo = false;
      ctx.opened = { ...saved, text: null, town: null };
    } catch (err) { sorry(saved, err); return; }
  }

  // --- load modules in order ---
  const list = [...MODULES].sort((a, b) => a.order - b.order).filter((m) => !config.focus || config.focus.includes(m.name));
  let i = 0;
  for (const entry of list) {
    setLoading((i / (list.length + 1)) * 0.9, `Loading ${entry.name}`);
    const t0 = performance.now();
    try {
      const mod = await entry.load();
      ctx.modules[entry.name] = mod;
      if (typeof mod.init === 'function') await mod.init(ctx);
      if (typeof mod.update === 'function') {
        const fn = (dt, elapsed) => mod.update(dt, elapsed);
        fn.moduleName = entry.name;
        engine.onUpdate(fn);
      }
      ctx.moduleStatus[entry.name] = { ok: true, ms: Math.round(performance.now() - t0) };
      events.emit(`module:ready:${entry.name}`, mod);
    } catch (err) {
      console.error(`[main] module "${entry.name}" failed to initialise`, err);
      ctx.moduleStatus[entry.name] = { ok: false, error: String(err && err.stack || err) };
      debug.errors.push(`module ${entry.name}: ${err && err.message}`);
    }
    i++;
  }
  // Demo construction waits for update ticks to flush edits. Skip the hidden scene
  // draws until the opening camera is in place. Showcases can rely on real renders.
  engine.renderEnabled = !!config.showcase;
  engine.start();
  events.emit('modules:ready');

  // --- module showcases (?showcase=roads,props) ---
  if (config.showcase) {
    const showcases = import.meta.glob('./modules/*/showcase.js');
    for (const name of config.showcase) {
      const key = `./modules/${name}/showcase.js`;
      setLoading(0.91, `Showcase ${name}`);
      try {
        if (!showcases[key]) throw new Error(`no showcase.js for module "${name}"`);
        const mod = await showcases[key]();
        await mod.showcase(ctx);
        ctx.moduleStatus[`showcase:${name}`] = { ok: true };
      } catch (err) {
        console.error(`[main] showcase "${name}" failed`, err);
        ctx.moduleStatus[`showcase:${name}`] = { ok: false, error: String(err && err.stack || err) };
        debug.errors.push(`showcase ${name}: ${err && err.message}`);
      }
    }
  }

  // --- demo city ---
  if (config.demo) {
    setLoading(0.92, 'Building city');
    try {
      const { buildDemoCity } = await import('./demo/DemoCity.js');
      await buildDemoCity(ctx);
      ctx.moduleStatus.demo = { ok: true };
    } catch (err) {
      console.error('[main] demo city failed', err);
      ctx.moduleStatus.demo = { ok: false, error: String(err && err.stack || err) };
      debug.errors.push(`demo: ${err && err.message}`);
    }
  }

  // --- saved town ---
  if (saved) {
    setLoading(0.92, 'Everybody back to their places');
    try {
      world.saves.read(saved.town);
    } catch (err) { sorry(saved, err); return; }
    saved.town = saved.text = null;
    if (world.props.api) world.props.api.refresh();
    await debug.waitStable(4);
  }

  // A new town opens where the player chose to land, or at the first place the map has to offer.
  if (!config.demo && !config.showcase && !saved) {
    const spot = world.landing = landingFor(ctx);
    if (spot) {
      debug.presets.newcity = { target: { x: spot.x, z: spot.z }, distance: 250, yaw: 0.6, pitch: 0.56 };
      config.cam = 'newcity';
      pitchCamp(world, spot);
      if (config.debug) console.log('[main] landing', spot);
    }
  }
  if (config.demo && !config.params.has('cam') && !config.headless && debug.presets.harbour) config.cam = 'harbour';
  if (!saved || config.params.has('cam')) debug.setCamera(config.cam, true) || debug.setCamera('city', true);
  if (!engine.renderEnabled) {
    setLoading(0.97, 'Preparing graphics');
    engine.stop();
    try {
      await engine.prepareScene();
    } catch (err) {
      console.warn('[main] shader precompilation failed, compiling on first draw', err);
    } finally {
      engine.start();
    }
  }
  engine.renderEnabled = true;
  // a new town opens on the settlers' camp, then draws back to where a street can be laid
  const near = world.landing && !config.headless && config.cam === 'newcity' ? { ...debug.presets.newcity, distance: 62, pitch: 0.36 } : null;
  if (near) debug.setCamera(near, true);
  await debug.waitStable(2);
  setLoading(1, 'Ready');
  document.getElementById('loading')?.classList.add('hidden');
  debug.ready = true;
  world.saves.start();
  events.emit('game:ready');
  if (near) drawBack(cameraController, near, debug.presets.newcity);
  if (config.debug) console.log('[main] ready', debug.stats());
}

/**
 * A saved town that does not open. It is left alone, to try again some other day, and the player is told on the start screen:
 * what stands here now is half a town at best, and must never be saved over the real one.
 */
function sorry({ info }, err) {
  console.error('[main] could not open the saved town', err);
  towns.excuse(`${info.name} could not be opened. ${err instanceof Unopened ? err.message : 'Something in it is damaged.'}`);
  const quality = new URLSearchParams(window.location.search).get('quality');
  window.location.replace(window.location.pathname + (quality ? `?quality=${quality}` : ''));
}

/** Where a new town starts: the start screen's choice, `?land=x,z`, or the best place of this seed. */
function landingFor({ config, world, startChoice }) {
  if (startChoice && startChoice.landing) return startChoice.landing;
  const land = world.terrain.api && world.terrain.api.land, [x, z] = (config.get('land') || '').split(',').map(Number);
  if (Number.isFinite(x) && Number.isFinite(z) && world.inBounds(x, z) && (!land || land.dry(x, z))) return { x, z, name: 'Landing' };
  const best = land && land.landings()[0];
  return best ? { x: best.x, z: best.z, name: best.name } : null;
}

boot().catch((err) => {
  console.error('[main] fatal', err);
  const el = document.getElementById('loading-status');
  if (el) el.textContent = 'Failed to start: ' + (err && err.message);
});
