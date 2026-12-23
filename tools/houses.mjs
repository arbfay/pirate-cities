// The real buildings module for the tests: the town of town.mjs with houses that are built, improved, converted and
// undone by the game's own code. Only what a browser would draw on is a stand-in.
import * as THREE from 'three';
import { History } from '../src/core/History.js';
import { Economy } from '../src/modules/simulation/economy.js';
import { makeRng } from '../src/shared/random.js';
import { town } from './town.mjs';

const paper = new Proxy({}, { get: (_, k) => (k === 'getImageData' || k === 'createImageData' ? (x, y, w = x, h = y) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : k === 'measureText' ? () => ({ width: 10 }) : /^create/.test(String(k)) ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
const canvas = () => ({ width: 1, height: 1, style: {}, getContext: () => paper });

export async function houses({ streets, use = 'cottage', economy = false } = {}) {
  globalThis.document ??= { createElement: canvas };
  const module = await import(`../src/modules/buildings/index.js?town=${houses.n = (houses.n || 0) + 1}`);      // it keeps its houses to itself: one module, one town
  const t = town(), { world, grid } = t, on = {};
  const events = { on: (type, fn) => { (on[type] ||= []).push(fn); return () => {}; }, emit: (type, p) => { t.events.emit(type, p); for (const fn of on[type] || []) fn(p); } };
  const texture = () => new THREE.Texture();
  const pbr = async () => ({ map: texture(), normalMap: texture(), roughnessMap: texture(), aoMap: texture() });
  const engine = new Proxy({ LAYER_REFLECTED: 3, LAYER_NO_AO: 1, maxAnisotropy: 1, quality: { drawDistance: 1000, density: 1 }, globalUniforms: {} }, { get: (o, k) => (k in o ? o[k] : () => {}) });
  const h = world.history = new History(world, events);
  const sync = () => { if (grid.dirty) grid.ensure(); world.zones.lots = grid.lots; };
  const changed = () => { sync(); world.zones.version = (world.zones.version || 0) + 1; events.emit('zones:changed', {}); };
  world.services.version = 0;
  h.keep('roads', t.net.keeper());
  h.keep('zones', { look: () => { sync(); return grid.look(); }, diff: (b) => grid.diff(b), put: (d, e) => { grid.put(d, e.since, e.diff.buildings ? e.diff.buildings.back : []); changed(); }, settle: changed });
  await module.init({ engine, scene: new THREE.Scene(), world, events, config: { seed: 7 }, assets: { loadPBR: pbr, loadTexture: async () => texture() }, camera: new THREE.PerspectiveCamera() });
  for (const [a, b, type] of streets) t.roads.build([a, b], type || 'local');
  grid.dirty = true; sync();
  const paint = (cells, to, opts) => { const n = grid.paintCells(cells, to, opts).length; if (n) changed(); return n; };
  if (use) paint(grid.cells, use);
  let eco = null;
  if (economy) { eco = new Economy(world, events, t.model, makeRng(3)); eco.quiet = true; world.simulation = { api: { household: () => null } }; }
  const api = world.buildings.api, list = () => world.buildings.list;
  return { ...t, h, eco, api, list, paint, changed, grow: (days) => api.fastForward(days * 86400), lotOf: (b) => grid.lotById(b.lotId) };
}
