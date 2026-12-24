/**
 * works — woodcutting and quarries.
 *
 * `world.woods` and `world.quarries` = { version, list, api }. Both are ground the player draws over (shared/areas.js) and
 * a crew works (shared/worked.js), like the fields. Woodcutters fell the terrain's own trees; what they leave grows back.
 * A quarry cuts benches into the hillside. The economy asks both for `totals()` once an hour, and says with `hour()` how
 * many hands turned up; what they bring goes to the town's yard (simulation/yard.js) or abroad.
 *
 *   api.survey(shape, use)    what a gesture would give     api.create(shape, use, opts)     api.sow(id, use)
 *   api.remove(id, { refund })     api.at(x, z) / get(id)   api.totals()                     api.wants(area) / givesNow(area)
 *   woods.api.setSpare(id, bool)   leave some trees standing, or fell them all               quarries.api.canChange(area, use)
 *   shape = { a, b } dragged rectangle | { points, r } brush
 *
 * Events: woods:changed, quarries:changed { type, entity, version }.
 */
import * as THREE from 'three';
import { WoodsModel } from './woods.js';
import { QuarriesModel } from './quarries.js';
import { WoodLook } from './woodlook.js';
import { QuarryLook } from './quarrylook.js';
import { Tracks } from './tracks.js';
import { yardOf, campItems, quarryItems } from './layout.js';
import { WOOD_USES, QUARRY_USES } from '../../shared/workCatalog.js';
import { dragRect } from '../../shared/region.js';

export const name = 'works';

let ctx = null, woods = null, quarries = null, woodLook = null, quarryLook = null, tracks = null, group = null, offs = [], reshape = 0, drape = 0, day = -1;

const apiOf = (model, uses) => ({
  uses,
  get list() { return model.list; },
  get lastError() { return model.lastError || null; },
  dragRect: (a, b) => dragRect(ctx.world, a, b),
  ...Object.fromEntries(['survey', 'create', 'sow', 'changeCost', 'remove', 'refundFor', 'get', 'at', 'groundAt', 'totals', 'wants', 'givesNow', 'weeklyUpkeep', 'hour', 'measure', 'yield'].map((k) => [k, (...a) => model[k](...a)])),
});

export async function init(c) {
  ctx = c;
  const { world, events } = ctx;
  group = new THREE.Group();
  group.name = 'works';
  group.matrixAutoUpdate = false;
  ctx.scene.add(group);
  woods = new WoodsModel(world, events);
  quarries = new QuarriesModel(world, events);
  woodLook = new WoodLook(ctx, woods, group);
  quarryLook = new QuarryLook(ctx, group);
  tracks = new Tracks(ctx, group);
  woodLook.init();
  await Promise.all([quarryLook.init(), tracks.init()]);
  const props = (id, items) => { const p = world.props.api; if (p) { if (items) p.placeSet(id, items); else p.removeSet(id); } };
  const track = (area, yard) => tracks.lay(area.id, yard, area.reached ? yard.road : null);

  woods.onArea = (wood, what) => {
    if (what === 'gone') { woodLook.gone(wood.id); tracks.drop(wood.id); props(wood.id, null); return; }
    const yard = wood.yard = what === 'laid' ? yardOf(world, wood, 9) : wood.yard;
    if (what === 'laid') woodLook.laid(wood, yard); else woodLook.opened(wood, yard);
    track(wood, yard);
    props(wood.id, campItems(wood, yard));
  };
  quarries.onArea = (quarry, what) => {
    if (what === 'gone') { quarryLook.drop(quarry.id); tracks.drop(quarry.id); props(quarry.id, null); return; }
    const t = world.terrain.api, yard = quarry.yard = what === 'laid' ? yardOf(world, quarry, 7) : quarry.yard;
    if (what === 'laid') {
      quarryLook.dig(quarry.region, quarry.before);
      if (t && t.clearVegetationPolygon && quarry.outline[0]) t.clearVegetationPolygon(quarry.outline[0]);
    } else quarryLook.dug(quarry.region);
    quarry.before = quarry.region;
    quarryLook.build(quarry);
    track(quarry, yard);
    props(quarry.id, quarryItems(world, quarry, yard));
  };

  Object.assign(world.woods, { version: 0, list: woods.list, api: Object.assign(apiOf(woods, WOOD_USES), { lasting: (...a) => woods.lasting(...a), setSpare: (id, on) => woods.setSpare(id, on), thickAt: (x, z) => woods.thickAt(x, z) }) });
  Object.assign(world.quarries, { version: 0, list: quarries.list, api: Object.assign(apiOf(quarries, QUARRY_USES), { canChange: (q, use) => quarries.canChange(q, use), rockAt: (x, z) => quarries.rockAt(x, z), oreAt: (x, z) => quarries.oreAt(x, z) }) });

  const settle = () => { if (reshape) { reshape = 0; reshapeAll(); } };
  if (world.history) { world.history.keep('woods', { ...woods.keeper(), settle: () => { settle(); woods.gauge(); }, after: () => woods.gauge() }); world.history.keep('quarries', { ...quarries.keeper(), settle }); }

  if (world.saves) {
    world.saves.keep('woods', {
      save: () => ({ ...woods.save(), trees: woodLook.save() }),
      load: ({ trees, ...saved }) => { woodLook.load(trees); woods.load(saved); woodLook.settle(); },
      finish: () => { reshape = 0; },
    });
    world.saves.keep('quarries', quarries);
  }

  offs = [
    events.on('roads:changed', () => { reshape = 2; }),
    events.on('terrain:changed', () => { if (woods.list.length || quarries.list.length) drape = 12; }),
    events.on('history:changed', () => { woodLook.dirty = true; if (quarries.list.length) drape = 4; }),
  ];
}

function reshapeAll() { for (const m of [woods, quarries]) if (m.list.length) m.reshape(); }

export function update() {
  if (reshape && !--reshape) reshapeAll();                                // once the network has settled, as the parks do
  if (drape && !--drape) { quarryLook.drape(); tracks.drape(); woodLook.dirty = true; }
  for (const w of woods.list) woodLook.show(w);
  const today = Math.floor(ctx.world.time.totalDays || 0);
  if (today !== day) { day = today; woodLook.regrow(); }
  woodLook.update();
}

export function dispose() {
  for (const off of offs) off();
  offs = [];
  for (const l of [woodLook, quarryLook, tracks]) if (l) l.dispose();
  if (ctx) { ctx.scene.remove(group); for (const k of ['woods', 'quarries']) Object.assign(ctx.world[k], { version: 0, list: [], api: null }); }
  ctx = woods = quarries = woodLook = quarryLook = tracks = group = null;
}
