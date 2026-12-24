/**
 * parks — open ground: parks and squares, the yards of public buildings, and the player's own decorations.
 *
 * `world.parks = { version, list, decor, api }`. A park takes whatever ground is left between streets,
 * houses and public buildings (shared/region.js), is laid out in one of four styles (layout.js) and claims its land,
 * so nothing is built through it. A new street trims the parks it crosses. Every prop a park comes with can
 * be taken away and anything from the decoration list put down, in parks or anywhere else that is free.
 *
 *   api.survey(shape, style)  what a gesture would give, and why not       api.create(shape, style, opts)
 *   api.restyle(id, style)    api.remove(id, { refund })                   api.at(x, z) / get(id)
 *   api.canDecorate(type, x, z) / decorate(type, x, z, { yaw }) / removeDecor(id, { refund })
 *   api.thingAt(x, z) / clearItem(park, item)                              api.amenityAt(x, z)
 *   shape = { a, b } dragged rectangle | { points, r } brush | { x, z } fill the block
 *
 * Events: parks:changed { type, entity, version }.
 */
import { ParksModel } from './model.js';
import { ParkGround, pathField, rectField } from './ground.js';
import { yardOf } from './yards.js';
import { dragRect } from '../../shared/region.js';
import { PARK_STYLES, DECOR } from '../../shared/parkCatalog.js';
import { hashString } from '../../shared/random.js';

export const name = 'parks';

const SURFACE = {
  grove: { base: 'none', paving: 'earth' }, market: { base: 'cobbles', paving: 'cobbles' },
  garden: { base: 'none', paving: 'cobbles' }, battery: { base: 'earth', paving: 'cobbles' },
};

let ctx = null, model = null, ground = null, offs = [], reshape = 0;
const meshes = new Map();        // park or service id → ground mesh

export async function init(c) {
  ctx = c;
  const { world, events } = ctx;
  model = new ParksModel(world, events);
  ground = new ParkGround(ctx);
  await ground.init();

  model.onArea = (park, what) => {
    if (what === 'gone') { drop(park.id); return; }
    if (what !== 'dressed') {
      ground.drop(meshes.get(park.id));
      const { layout, region } = park, bed = layout.beds.length ? rectField(layout.beds) : undefined;
      meshes.set(park.id, ground.build({ bounds: region.bounds, edge: region.edge, path: pathField(layout), bed, ...SURFACE[park.style], seed: park.seed }));
      const t = world.terrain.api;
      if (t && t.clearVegetationPolygon && park.outline[0]) t.clearVegetationPolygon(park.outline[0]);
    }
    dress(park.id, model.itemsOf(park));
  };
  model.onDecor = () => dress('decor', model.decor.map((d) => ({ kind: d.prop, x: d.x, z: d.z, yaw: d.yaw, s: d.s, far: d.far })));

  Object.assign(world.parks, { version: 0, list: model.list, decor: model.decor });
  world.parks.api = {
    styles: PARK_STYLES, decorTypes: DECOR,
    get list() { return model.list; },
    get decor() { return model.decor; },
    get lastError() { return model.lastError || null; },
    survey: (shape, style, opts) => model.survey(shape, style, opts),
    create: (shape, style, opts) => model.create(shape, style, opts),
    dragRect: (a, b) => dragRect(world, a, b),
    changeCost: (park, style) => model.changeCost(park, style),
    restyle: (id, style, opts) => model.restyle(id, style || model.get(id).style, opts),
    rename: (id, text) => { const p = model.get(id); if (p && text) { p.name = String(text).slice(0, 40); model._bump('changed', p); } },
    remove: (id, opts) => model.remove(id, opts),
    refundFor: (e) => model.refundFor(e),
    get: (id) => model.get(id),
    at: (x, z) => model.at(x, z),
    canDecorate: (type, x, z, opts) => model.canDecorate(type, x, z, opts),
    facing: (type, x, z) => model.facing(type, x, z),
    decorate: (type, x, z, opts) => model.decorate(type, x, z, opts),
    removeDecor: (id, opts) => model.removeDecor(id, opts),
    thingAt: (x, z, reach) => model.thingAt(x, z, reach),
    itemsOf: (park) => model.itemsOf(park),
    clearItem: (park, item) => model.clearItem(park, item),
    tidy: () => { if (model.decor.length) model.tidy(); },
    amenityAt: (x, z) => model.amenityAt(x, z),
    weeklyUpkeep: () => model.weeklyUpkeep(),
  };

  if (world.history) world.history.keep('parks', {
    ...model.keeper(),
    settle: () => { if (reshape) { reshape = 0; if (model.list.length || model.decor.length) model.reshape(); } },
    after: () => { if (model.decor.length) model.tidy(); },        // a house may stand by now where an ornament did
  });

  // the streets have just come back, but none of them is new: nothing makes way for them (likewise in farms and works)
  if (world.saves) world.saves.keep('parks', { save: () => model.save(), load: (part) => model.load(part), finish: () => { reshape = 0; } });

  offs = [
    events.on('roads:changed', () => { reshape = 2; }),
    events.on('service:added', yard),
    events.on('service:removed', (rec) => drop(rec.id)),
    events.on('building:added', (b) => { if (b && model.decor.length) model.tidy(b); }),
  ];
}

function dress(id, items) { const p = ctx.world.props.api; if (p && p.placeSet) p.placeSet(id, items); }
function drop(id) {
  ground.drop(meshes.get(id));
  meshes.delete(id);
  const p = ctx.world.props.api;
  if (p && p.removeSet) p.removeSet(id);
}

/** The yard of a public building; its own houses and hedges are the building's business (simulation/visuals). */
function yard(rec) {
  if (!rec || !rec.plot) return;
  const { edge, items, paths } = yardOf(rec), P = rec.plot.poly, xs = P.map((p) => p.x), zs = P.map((p) => p.z);
  ground.drop(meshes.get(rec.id));
  meshes.set(rec.id, ground.build({
    bounds: { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) },
    edge, path: pathField({ paths }), base: rec.type === 'church' ? 'none' : 'earth', paving: 'cobbles', seed: hashString(rec.id),
  }));
  dress(rec.id, items);
  if (model.decor.length) model.tidy(rec);
}

export function update() {
  // the network settles over a frame or two (junction corners); cut the parks once, afterwards
  if (reshape && !--reshape && (model.list.length || model.decor.length)) model.reshape();
}

export function dispose() {
  for (const off of offs) off();
  offs = [];
  if (ground) ground.dispose();
  meshes.clear();
  if (ctx) Object.assign(ctx.world.parks, { version: 0, list: [], decor: [], api: null });
  ctx = model = ground = null;
}
