/**
 * farms — fields of food crops and tobacco.
 *
 * `world.farms = { version, list, api }`. A field takes whatever open ground the player draws over that is worth the
 * plough (shared/areas.js, model.js), claims it, so that nothing is built through it, and closes up when a street cuts
 * across. What it yields depends on the soil under it, on how long the crop has grown and on how worn the soil is; the
 * economy asks for `totals()` once an hour and says how many hands turned up.
 *
 *   api.survey(shape, use)    what a gesture would give: ok, reason, cost, area, soil, hands, gives, reached
 *   api.create(shape, use, opts)     api.sow(id, use)     api.remove(id, { refund })     api.at(x, z) / get(id)
 *   api.soilAt(x, z)          api.yieldOf(field)          api.totals()                   api.harvest(use, m², soil, worn)
 *   shape = { a, b } dragged rectangle | { points, r } brush
 *
 * Events: farms:changed { type, entity, version }.
 */
import { FarmsModel } from './model.js';
import { plantField } from './layout.js';
import { FieldLook } from './look.js';
import { FARM_USES } from '../../shared/farmCatalog.js';
import { dragRect } from '../../shared/region.js';

export const name = 'farms';

let ctx = null, model = null, look = null, offs = [], reshape = 0, drape = 0;

export async function init(c) {
  ctx = c;
  const { world, events } = ctx;
  model = new FarmsModel(world, events);
  look = new FieldLook(ctx);
  await look.init();
  const props = () => world.props.api;

  model.onArea = (field, what) => {
    if (what === 'gone') { look.drop(field.id); if (props()) props().removeSet(field.id); return; }
    if (what === 'laid') {
      const t = world.terrain.api;
      if (t && t.clearVegetationPolygon && field.outline[0]) t.clearVegetationPolygon(field.outline[0]);
      field.yard = null;
    }
    const { plants, items, yard } = plantField(world, field, { density: look.density });
    field.yard = yard;
    look.build(field, plants);
    if (props()) props().placeSet(field.id, items);
  };

  Object.assign(world.farms, { version: 0, list: model.list });
  world.farms.api = {
    uses: FARM_USES,
    get list() { return model.list; },
    get lastError() { return model.lastError || null; },
    survey: (shape, use, opts) => model.survey(shape, use, opts),
    create: (shape, use, opts) => model.create(shape, use, opts),
    dragRect: (a, b) => dragRect(world, a, b),
    sow: (id, use, opts) => model.sow(id, use, opts),
    changeCost: (field, use) => model.changeCost(field, use),
    remove: (id, opts) => model.remove(id, opts),
    refundFor: (field) => model.refundFor(field),
    get: (id) => model.get(id),
    at: (x, z) => model.at(x, z),
    soilAt: (x, z) => model.soilAt(x, z),
    yieldOf: (field) => model.yieldOf(field),
    harvest: (use, area, soil, worn) => model.harvest(use, area, soil, worn),
    totals: () => model.totals(),
    weeklyUpkeep: () => model.weeklyUpkeep(),
    hour: (worked) => model.hour(worked),
  };

  if (world.history) world.history.keep('farms', { ...model.keeper(), settle: () => { if (reshape) { reshape = 0; if (model.list.length) model.reshape(); } } });

  if (world.saves) world.saves.keep('farms', { save: () => model.save(), load: (part) => model.load(part), finish: () => { reshape = 0; } });

  offs = [
    events.on('roads:changed', () => { reshape = 2; }),
    events.on('terrain:changed', () => { if (model.list.length) drape = 20; }),
  ];
}

export function update(dt, elapsed) {
  if (reshape && !--reshape && model.list.length) model.reshape();      // once the network has settled, as the parks do
  if (drape && !--drape) look.drape();
  for (const f of model.list) look.grow(f);
  look.update(elapsed);
}

export function dispose() {
  for (const off of offs) off();
  offs = [];
  if (look) look.dispose();
  if (ctx) Object.assign(ctx.world.farms, { version: 0, list: [], api: null });
  ctx = model = look = null;
}
