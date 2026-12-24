// A town without a renderer for the tests: the real streets, plots, public buildings, parks, fields, woods and quarries.
import { World } from '../src/core/World.js';
import { RoadNetwork } from '../src/modules/roads/RoadNetwork.js';
import { ZoneGrid } from '../src/modules/zoning/ZoneGrid.js';
import { ServicesModel } from '../src/modules/simulation/services.js';
import { ParksModel } from '../src/modules/parks/model.js';
import { FarmsModel } from '../src/modules/farms/model.js';
import { WoodsModel } from '../src/modules/works/woods.js';
import { QuarriesModel } from '../src/modules/works/quarries.js';
import { rectPoly } from '../src/shared/plots.js';

export const CURVE = { curve: 'bezier' };
/** `bus`: a real EventBus, for modules that listen; without one events go nowhere. */
export function town(bus = null) {
  const world = new World({ mapSize: 2048, seed: 7, time: 12, weather: 'clear' }), notes = [];
  const events = bus || { emit: (type, n) => { if (type === 'notification') notes.push(n); if (type === 'roads:changed') grid.dirty = true; } };
  if (bus) { bus.on('notification', (n) => notes.push(n)); bus.on('roads:changed', () => { grid.dirty = true; }); }
  const net = new RoadNetwork(world, events);
  world.roads.api = { build: (p, t = 'local', o) => net.build(p, t, o), remove: (i) => net.remove(i), nearest: (x, z, d) => net.nearest(x, z, d), sampleEdge: (i, t, s) => net.sampleEdge(i, t, s) };
  const grid = new ZoneGrid(world, events);
  const sync = () => { grid.dirty = true; grid.ensure(); world.zones.lots = grid.lots; };
  world.zones.api = { plotAt: (...a) => grid.plotAt(...a) };
  world.land.onChange(() => { grid.dirty = true; });
  const services = new ServicesModel(world, events, world.economy), parks = new ParksModel(world, events), farms = new FarmsModel(world, events), woods = new WoodsModel(world, events), quarries = new QuarriesModel(world, events);
  world.services.list = services.list;
  world.parks.api = parks;
  world.farms.api = farms;
  world.farms.list = farms.list;
  for (const [k, m] of [['woods', woods], ['quarries', quarries]]) Object.assign(world[k], { api: m, list: m.list });
  const zone = (type = 'cottage') => { grid.dirty = true; grid.ensure(); grid.paintRect(-500, -500, 500, 500, type); world.zones.lots = grid.lots; };
  /** Put a house on every lot, the way the buildings module records them. */
  const settle = () => { sync(); world.buildings.list = grid.lots.map((l, i) => { l.buildingId = 'b' + i; return { id: 'b' + i, lotId: l.id, x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw, prints: [{ x: l.x, z: l.z, w: l.w, d: l.d, yaw: l.yaw }] }; }); };
  world.buildings.api = { remove: (id) => { const i = world.buildings.list.findIndex((b) => b.id === id); if (i < 0) return false; const [b] = world.buildings.list.splice(i, 1); const l = grid.lotById(b.lotId); if (l) l.buildingId = null; return true; } };
  world.economy.money = 1e6;
  return { world, events, net, roads: world.roads.api, grid, model: services, services: services.api, parks, farms, woods, quarries, zone, sync, settle, notes };
}
export const box = (l) => rectPoly(l.x, l.z, l.w, l.d, l.yaw);
/** A block closed by curved streets, about 190 × 170 m. */
export function block() {
  const t = town();
  t.roads.build([{ x: -90, z: -90 }, { x: 90, z: -90 }]);
  t.roads.build([{ x: -90, z: -90 }, { x: -90, z: 20 }, { x: 0, z: 90 }], 'local', CURVE);
  t.roads.build([{ x: 0, z: 90 }, { x: 90, z: 70 }, { x: 90, z: -90 }], 'local', CURVE);
  return t;
}
