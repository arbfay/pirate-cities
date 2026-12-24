// A small port for tests, with ships that call: the real economy, trade and ranks, without a page or a picture.
import { Trade } from '../src/modules/simulation/trade.js';
import { Economy } from '../src/modules/simulation/economy.js';
import { Milestones } from '../src/modules/simulation/milestones.js';
import { USES, capacityOf } from '../src/shared/zoneCatalog.js';
import { makeRng } from '../src/shared/random.js';
import { town } from './town.mjs';

/** A port of finished houses, with public buildings that reach everybody as far as `cover` says, and ships that call. */
export function port({ seed = 5, homes = 60, cover = {}, hides = 0, uses = {}, money = 300000 } = {}) {
  const t = town(), { world } = t, e = world.economy, notes = [];
  const events = { acted: 0, emit: (type, n) => { if (type === 'notification') notes.push(n); if (type === 'player:acted') events.acted++; } };
  Object.assign(e, { money, cityName: 'Testport' });
  const cov = { well: 0.9, granary: 0.9, pub: 0.6, church: 0.6, guild: 0.4, watch: 0.7, customs: 0.7, ...cover };
  Object.assign(t.model, { rawCoverageAt: (x, z, id) => cov[id] });
  Object.assign(t.model.capacity, { hide: hides * 200000 });
  Object.assign(t.model.strain, Object.fromEntries(Object.keys(cov).map((k) => [k, 1])));
  t.model.updateStrain = () => {};
  const eco = new Economy(world, events, t.model, makeRng(seed)), trade = new Trade(world, events, eco, t.model, makeRng(seed + 1)), ranks = new Milestones(world, events, trade);
  let id = 0;
  const mix = { cottage: homes * 0.6, lodging: homes * 0.4, shop: homes * 0.14, trade: homes * 0.1, craft: homes * 0.12, curing: homes * 0.12, fishing: homes * 0.1, wharf: homes * 0.1, ...uses };
  for (const [type, n] of Object.entries(mix)) for (let i = 0; i < Math.round(n); i++) {
    const cells = USES[type].lots.width[0] * USES[type].lots.depth[1], cap = capacityOf(type, cells, 2);
    world.buildings.list.push({ id: ++id, type, level: 2, state: 'built', x: (id % 20) * 30, z: Math.floor(id / 20) * 30, w: 24, d: 32, residents: USES[type].zone === 'homes' ? cap : 0, jobs: USES[type].zone === 'homes' ? 0 : cap });
  }
  const run = (hours, each) => { for (let h = 0; h < hours; h++) { for (let m = 0; m < 60; m++) eco.minute(); ranks.tick(); if (each) each(h); } };
  return { t, world, e, eco, trade, api: trade.api, ranks, state: e.trade, notes, events, run };
}
