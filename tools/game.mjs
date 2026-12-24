// The real game without a screen, for tests: every module that shapes a town, with its own streets, houses, trees and ships. Only
// drawing is left out. A frame goes by when somebody calls frame().
import { registerHooks } from 'node:module';
import * as THREE from 'three';
import { QUALITY } from '../src/core/Config.js';
import { EventBus } from '../src/core/EventBus.js';
import { History } from '../src/core/History.js';
import { Saves } from '../src/core/Save.js';
import { World } from '../src/core/World.js';

const nothing = () => {};
const paper = new Proxy({}, {
  get: (_, k) => (/ImageData$/.test(String(k)) && k !== 'putImageData' ? (x, y, w = x, h = y) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h })
    : k === 'measureText' ? () => ({ width: 10 }) : /^create/.test(String(k)) ? () => ({ addColorStop: nothing, setTransform: nothing }) : nothing),
  set: () => true,
});
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => paper }), createElementNS: () => ({ style: {}, addEventListener: nothing, removeEventListener: nothing }), addEventListener: nothing, removeEventListener: nothing };
globalThis.window ??= { addEventListener: nothing, removeEventListener: nothing, location: { search: '', href: '' } };
// pictures of the ground are read pixel by pixel, which takes a real canvas
registerHooks({ load(url, context, next) {
  const file = next(url, context);
  if (!url.includes('/terrain/textures.js')) return file;
  const blank = 'export async function loadLayerArrays() { return { albedo: new THREE.Texture(), normal: new THREE.Texture(), size: 1, avg: LAYERS.map(() => [0.5, 0.5, 0.5]) }; }\nasync function unused(';
  return { ...file, source: file.source.toString().replace('export async function loadLayerArrays(', blank) };
} });

const MODULES = ['terrain', 'roads', 'zoning', 'buildings', 'parks', 'farms', 'works', 'simulation', 'harbour'];
let games = 0;

export async function game({ seed = 1337, quality = 'low' } = {}) {
  const events = new EventBus(), params = new URLSearchParams('services_visuals=0'), nr = ++games;
  const config = { mapSize: 2048, seed, time: 14, weather: 'clear', paused: false, demo: false, params, get: (k, or = null) => params.get(k) ?? or };
  const world = new World(config), camera = new THREE.PerspectiveCamera(), scene = new THREE.Scene(), texture = () => new THREE.Texture();
  Object.assign(world.env, { horizonColor: new THREE.Color(0.6, 0.7, 0.8), moonDirection: new THREE.Vector3(0, 1, 0), moonColor: new THREE.Color(1, 1, 1) });
  world.history = new History(world, events);
  world.saves = new Saves(world, events);
  camera.position.set(0, 200, 300);
  camera.updateMatrixWorld();
  const rest = (o, or) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : or(t, k)) });       // whatever else is asked for does nothing
  const renderer = rest({ xr: {}, shadowMap: {}, state: { buffers: { depth: { setMask: nothing } } }, capabilities: { getMaxAnisotropy: () => 1 }, getDrawingBufferSize: (v) => (v ? v.set(100, 100) : v), getClearAlpha: () => 1 }, () => nothing);
  const engine = rest({ LAYER_REFLECTED: 3, LAYER_NO_AO: 1, maxAnisotropy: 1, quality: QUALITY[quality], globalUniforms: rest({}, (o, k) => (o[k] = { value: 0 })), renderer, camera, scene, renderEnabled: false, elapsed: 0, frame: 0 }, () => nothing);
  const hull = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial())); return { scene: g }; };
  const assets = { loadPBR: async () => ({ map: texture(), normalMap: texture(), roughnessMap: texture(), aoMap: texture() }), loadTexture: async () => texture(), loadGLTF: async () => hull() };
  const sets = new Map(), notes = [], errors = [], modules = {}, ctx = { engine, renderer, scene, camera, world, events, assets, config, modules, input: null, cameraController: null };
  world.props.api = { placeSet: (id, items) => sets.set(id, items), removeSet: (id) => sets.delete(id), refresh: nothing };
  events.on('notification', (n) => notes.push(n));
  for (const m of MODULES) { modules[m] = await import(`../src/modules/${m}/index.js?game=${nr}`); await modules[m].init(ctx); }       // a module knows only one world at a time
  const sim = modules.simulation.api;
  const frame = (dt = 1 / 60) => { engine.frame++; engine.elapsed += dt; for (const m of MODULES) if (modules[m].update) try { modules[m].update(dt, engine.elapsed); } catch (err) { errors.push(`${m}: ${err.message}`); } };
  return {
    world, events, sim, sets, notes, errors, scene, frame,
    frames: (n, dt) => { for (let i = 0; i < n; i++) frame(dt); },
    /** Hours of the town's life, one frame each. */
    live: (hours) => { Object.assign(world.time, { speed: 0, paused: true }); for (let i = 0; i < hours; i++) { sim.tick(60); frame(); } },
    /** Seconds in front of the screen, at the highest speed. */
    watch: (seconds) => { Object.assign(world.time, { speed: 3, paused: false }); for (let i = 0; i < seconds * 10; i++) frame(0.1); Object.assign(world.time, { speed: 0, paused: true }); },
  };
}

/** The way main.js opens a town. */
export async function reopen(text, { frames = 5, ...opts } = {}) {
  const town = JSON.parse(text), g = await game({ seed: town.seed, ...opts });
  g.world.saves.read(town);
  g.frames(frames);
  g.world.saves.start();
  g.events.emit('game:ready');
  return g;
}
