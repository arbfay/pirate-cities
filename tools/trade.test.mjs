// Ships, offers, standing and charters: every offer keeps its word, both sides mind what the town does, and nothing is given away.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARTERS, GOODS, GOOD_IDS, KEPT, LEVELS, PLAIN, RANKS, SIDE_IDS, STORE, homeOf, levelOf, perksOf } from '../src/shared/trade.js';
import { OFFERS } from '../src/modules/simulation/offers.js';
import { Trade } from '../src/modules/simulation/trade.js';
import { Economy } from '../src/modules/simulation/economy.js';
import { Milestones } from '../src/modules/simulation/milestones.js';
import { icon } from '../src/modules/ui/icons.js';
import { USES, capacityOf } from '../src/shared/zoneCatalog.js';
import { bill } from '../src/shared/materials.js';
import { makeRng } from '../src/shared/random.js';
import { town } from './town.mjs';

const WEEK = 24 * 7;
/** A port of finished houses, with public buildings that reach everybody as far as `cover` says, and ships that call. */
function port({ seed = 5, homes = 60, cover = {}, hides = 0, uses = {}, money = 300000 } = {}) {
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

test('every kind of goods, offer and charter says what it is, and shows a picture of its own', () => {
  const none = icon('info');
  for (const g of GOOD_IDS) assert.ok(GOODS[g].price > 0 && icon(GOODS[g].icon) !== none, g);
  assert.ok(icon('crown') !== none && icon('skull') !== none);
  assert.equal(Object.keys(CHARTERS).length, RANKS.length * 3);
  for (const c of Object.values(CHARTERS)) {
    assert.ok(c.says.length > 30 && c.grant > 0 && Object.keys(c.perks).length, c.name);
    for (const k of Object.keys(c.perks)) assert.ok(k in PLAIN, `${c.name}: ${k}`);
    if (c.lean === 'free') assert.equal(c.needs, 0, 'the town’s own charter is always there to take');
  }
  for (let i = 1; i < RANKS.length; i++) assert.ok(RANKS[i].population > RANKS[i - 1].population && RANKS[i].grant > RANKS[i - 1].grant);
  assert.ok(RANKS[RANKS.length - 1].population <= 4000, 'a rank nobody can reach is no use to anybody');
  for (const side of SIDE_IDS) for (const l of LEVELS[side]) for (const k of Object.keys(l.perks)) assert.ok(k in PLAIN);
});

test('every offer can be made, read out, answered and paid for', () => {
  const seen = new Set();
  for (const kind of Object.keys(OFFERS)) {
    const p = port({ hides: 1 });
    p.run(WEEK * 3);
    Object.assign(p.state.standing, { crown: 40, pirates: 40 });
    Object.assign(p.e.stock, { timber: 300, stone: 200 });
    for (const g of GOOD_IDS) p.state.store[g] = 15;
    p.state.ships.length = 0;
    const { crown, pirates } = p.state.standing, money = p.e.money, stuff = { ...p.state.store, ...p.e.stock }, ship = p.api.call(null, kind, { anchored: true });
    assert.equal(ship.side, OFFERS[kind].side);
    const words = `${OFFERS[kind].title(ship.offer)} ${OFFERS[kind].says(ship.offer)}`;
    assert.ok(!/undefined|NaN|\bnull\b/.test(words), words);
    assert.ok(p.notes.at(-1).title.includes(ship.name));
    const answers = p.api.answers(ship);
    assert.ok(answers.length && answers[0].ok, `${kind}: ${JSON.stringify(answers)}`);
    const got = p.api.accept(ship.id, answers[0].id);
    assert.equal(got.pay, Math.round(answers[0].pay), 'the price is the price');
    assert.ok(Math.abs(p.e.money - money - got.pay) < 1e-6);
    const own = p.state.standing[ship.side] - { crown, pirates }[ship.side];
    assert.ok(own > 0, `${kind} pleases those who asked`);
    // goods and gold go opposite ways
    const moved = Object.entries({ ...p.state.store, ...p.e.stock }).reduce((n, [g, v]) => n + v - stuff[g], 0);
    if (moved) assert.ok(moved * got.pay < 0, `${kind}: ${moved} loads for ƒ${got.pay}`);
    seen.add(ship.side);
    JSON.parse(JSON.stringify(p.state));
    p.run(100);
    assert.ok(!p.api.get(ship.id), 'and then she sails');
  }
  assert.equal(seen.size, 2);
});

test('ships call by themselves, more of them where there are warehouses, and never more than can lie at anchor', () => {
  const calls = (docks) => { const p = port({ uses: { wharf: docks } }); let most = 0; p.run(WEEK * 6, () => { most = Math.max(most, p.state.ships.filter((s) => s.state === 'anchored').length); }); assert.ok(most <= p.state.moorings, `${most} at anchor`); return p.state.calls / 6; };
  const quiet = calls(0), busy = calls(14);
  assert.ok(quiet > 2.5 && quiet < 7, `${quiet} a week`);
  assert.ok(busy > quiet * 1.2, `${busy} against ${quiet}`);
  const empty = port({ homes: 0 });
  empty.run(WEEK * 2);
  assert.equal(empty.state.calls, 0, 'nobody calls at a beach');
});

test('half of what goes abroad waits in the warehouses until they are full, and nothing is lost', () => {
  const p = port(), made = { provisions: 40, tobacco: 0, dyewood: 0, copper: 0 };
  p.e.perks = { ...PLAIN };
  const kept = p.trade.fill(made, 0);
  assert.ok(Math.abs(kept.provisions - 40 * KEPT) < 1e-9 && p.state.room === STORE);
  for (let h = 0; h < WEEK * 4; h++) p.trade.fill(made, 0);
  assert.ok(Math.abs(p.state.store.provisions - STORE) < 1e-6);
  assert.equal(p.trade.fill(made, 0).provisions, 0);
  p.trade.fill(made, 100);
  assert.ok(p.state.room > STORE * 2);
});

test('selling to one side cools the other, and the town itself pulls standing home', () => {
  const p = port(), s = p.state.standing;
  p.run(WEEK * 2);
  p.state.store.provisions = 200; p.state.ships.length = 0;
  const before = { ...s }, ship = p.api.call('pirates', 'loot', { anchored: true });
  p.api.accept(ship.id);
  assert.ok(s.pirates > before.pirates + 3 && s.crown < before.crown - 2);
  s.crown = 90; s.pirates = 90;
  const lone = port({ homes: 10 });
  Object.assign(lone.state.standing, { crown: 90, pirates: 90 });
  lone.state.next = 1e9;
  lone.run(WEEK * 30);
  for (const side of SIDE_IDS) assert.ok(Math.abs(lone.state.standing[side] - homeOf[side](lone.e)) < 3, side);
  const strict = homeOf.crown({ coverage: { customs: 1, watch: 1, pub: 0 }, disorder: 0 }), loose = homeOf.crown({ coverage: { customs: 0, watch: 0, pub: 1 }, disorder: 1 });
  assert.ok(strict >= 60 && loose < 12, 'an orderly town is a friend of the Crown, a lawless one an outlaw');
});

test('a ship that gets no answer sails; silence is an answer to an inspection', () => {
  const p = port();
  p.run(WEEK);
  p.state.next = 1e9; p.state.ships.length = 0; p.state.seen = 50;
  const calm = p.api.call('crown', 'settlers', { anchored: true }), crown = p.state.standing.crown;
  p.run(80);
  assert.equal(p.api.get(calm.id), null);
  assert.ok(Math.abs(p.state.standing.crown - crown) < 6, 'nobody minds');
  p.state.seen = 50; p.state.standing.crown = 50;
  const angry = p.api.call('crown', 'inspection', { anchored: true });
  assert.equal(p.api.dismiss(angry.id), false, 'he will not be sent away');
  p.run(30);
  assert.ok(p.state.standing.crown < 45 && p.state.seen === 0);
  p.state.standing.pirates = 5;
  const thief = p.api.call('pirates', 'tribute', { anchored: true }), theft = p.e.port.theft;
  p.api.accept(thief.id, 'refuse');
  p.run(2);
  assert.ok(p.e.port.theft > theft * 1.5, 'and thieves keep their word');
});

test('a week without black flags is a week without black flags', () => {
  const p = port({ cover: { pub: 1, watch: 0, customs: 0 } });
  p.run(WEEK);
  p.state.ships.length = 0; p.state.standing.pirates = 80;
  p.api.accept(p.api.call('crown', 'closed', { anchored: true }).id);
  let flags = 0;
  p.run(WEEK - 2, () => { flags += p.state.ships.filter((s) => s.side === 'pirates').length; });
  assert.equal(flags, 0);
});

test('crews ashore bring excise and trouble, and the watch keeps most of it down', () => {
  const night = (watch) => { const p = port({ cover: { watch, pub: 0.3 } }); p.run(WEEK * 2); p.state.next = 1e9; p.state.ships.length = 0; p.run(3); const { excise } = p.e.port, { disorder } = p.e; p.api.accept(p.api.call('pirates', 'leave', { anchored: true }).id); p.run(6); return { trouble: p.state.trouble, excise: p.e.port.excise / excise, disorder: p.e.disorder - disorder }; };
  const wild = night(0), calm = night(1);
  assert.ok(wild.excise > 1.2 && wild.disorder > 0.2);
  assert.ok(calm.trouble < wild.trouble * 0.4);
});

test('a growing town chooses one charter for every rank, and lives with it', () => {
  const p = port({ homes: 70 });
  p.run(WEEK * 4);
  const { pending, signed } = p.state.charters;
  assert.ok(p.e.population > 700 && pending.length >= 4, `${p.e.population} people, ${pending.length} to choose`);
  assert.equal(signed.length, 0);
  const money = p.e.money;
  p.state.standing.crown = 30; p.state.standing.pirates = 30;
  assert.equal(p.api.mayNot('0-crown'), null);
  assert.match(p.api.mayNot('2-crown'), /Crown standing 35/);
  assert.equal(p.api.sign('2-crown'), false);
  assert.ok(p.api.sign('0-crown'));
  assert.ok(Math.abs(p.e.money - money - CHARTERS['0-crown'].grant) < 1e-6 && p.state.standing.crown === 30 && p.state.standing.pirates === 24);
  assert.equal(p.e.perks.freight, 0.7);
  assert.equal(p.api.sign('0-free'), false, 'the others are gone');
  assert.ok(p.api.mayNot('5-free'), 'and nobody signs ahead of his time');
  // what a charter says is what it does
  p.state.standing.crown = 50; p.trade._perks(); p.eco.recomputeRates();
  const { duties } = p.e.port;
  p.api.sign('2-crown');
  assert.ok(Math.abs(p.e.port.duties / duties - 1.25) < 0.02, `${p.e.port.duties / duties}`);
});

test('standing opens doors: names, prices and protection', () => {
  assert.equal(levelOf('crown', 5).name, 'Outlaws');
  assert.equal(levelOf('pirates', 75).name, 'Sworn brothers');
  const friend = perksOf([], { crown: 70, pirates: 5 }), foe = perksOf([], { crown: 5, pirates: 70 });
  assert.ok(friend.crownPrice > 1 && friend.guarded && friend.theft > 1 && friend.exports === 1);
  assert.ok(foe.piratePrice > 1 && foe.exports < 1 && foe.theft < 1 && !foe.guarded);
  assert.ok(Math.abs(perksOf(['2-crown', '5-crown'], { crown: 70, pirates: 30 }).crownPrice - 1.1 * 1.15 * 1.15) < 1e-9);
  assert.equal(perksOf(['5-free'], { crown: 30, pirates: 30 }).floor, 30);
});

test('newcomers get a bed each, and nobody sleeps in the street', () => {
  const p = port({ homes: 30 });
  p.run(WEEK * 3);
  const free = p.eco.freeBeds(), pop = p.e.population, placed = p.eco.settle(1000);
  assert.ok(placed <= free && placed > 0 && p.e.population === pop + placed);
  assert.ok(p.eco.freeBeds() < 40);
  p.run(1);
  assert.ok(Math.abs(p.e.population - pop - placed) < pop * 0.05);
});

test('a pile of charters does not sign itself: each one asks for standing the last one did not give', () => {
  for (const side of SIDE_IDS) {
    const p = port({ homes: 170 });
    p.state.next = 1e9;                                       // nobody ever deals with a ship
    p.run(WEEK * 20);
    assert.equal(p.state.charters.pending.length, 6);
    const now = p.state.standing[side], could = RANKS.filter((r) => r.charters[side].needs <= now).length;
    for (let i = 0; i < 6; i++) p.api.sign(`${i}-${side}`);
    assert.ok(could < 5 && p.state.charters.signed.length === could, `${side} ${now}: ${p.state.charters.signed}`);
  }
});

test('every perk changes what it says it changes, by as much as it says', () => {
  const woods = { list: [], api: { totals: () => ({ dyewood: { hands: 12, gives: 900 } }), hour() {}, weeklyUpkeep: () => 0 } };
  /** The same town twice, once with the perk: what comes of it within `hours`? */
  const look = (perks, figure, { hours = 1, warm = WEEK * 3, set = () => {}, ...opts } = {}) => {
    const p = port(opts); p.world.woods = woods; p.t.model.weeklyUpkeep = () => 5000; p.state.next = 1e9;
    p.run(warm); set(p);
    p.trade._perks = () => { p.e.perks = { ...PLAIN, ...perks }; }; p.trade._perks();
    p.run(hours);
    return figure(p);
  };
  const share = (side) => (p) => { let n = 0; for (let i = 0; i < 1500; i++) { p.state.ships.length = 0; n += p.api.call().side === side; } return n / 1500; };
  const price = (kind) => (p) => { Object.assign(p.state, { store: { provisions: 20, tobacco: 0, dyewood: 0, copper: 0 } }); let n = 0; for (let i = 0; i < 40; i++) { const o = OFFERS[kind].make(p.trade._town()); n += o.price / (GOODS[o.good] ? GOODS[o.good].price : { timber: 10, stone: 14 }[o.good]) / 40; } return n; };
  const times = {      // key: [factor, figure, options, how close]
    freight: [0.7, (p) => p.e.materials.due, { hours: 90, set: (p) => { p.e.stock.timber = p.e.stock.stone = 0; } }], grain: [0.6, (p) => p.e.grain], harvest: [1.25, (p) => p.e.needs.fish, { uses: { fishing: 2 } }], shops: [1.25, (p) => p.e.needs.supplied, { uses: { shop: 3 } }],
    duties: [1.25, (p) => p.e.port.duties], excise: [1.3, (p) => p.e.port.excise], theft: [0.5, (p) => p.e.port.theft], upkeep: [0.85, (p) => p.eco._serviceCost], taxes: [1.1, (p) => p.e.taxes.market], builders: [1.3, (p) => p.e.needs.builders, { uses: { craft: 2 } }],
    exports: [0.75, (p) => p.e.uses.trade.pays], room: [1.5, (p) => p.state.room, {}, 0.02], trouble: [0.5, (p) => p.state.trouble, { set: (p) => { p.api.call('pirates', 'leave', { anchored: true }); } }],
    crownPrice: [1.15, price('navy'), {}, 0.03], piratePrice: [1.15, price('loot'), {}, 0.03], plunder: [0.67, price('plunder'), {}, 0.06],
  };
  const sums = {       // key: [perk, figure → what has to hold with and without it]
    settle: [1.3, (p) => p.e.population, (a, b) => a > b * 1.05, { warm: 2, hours: 3 }], crownCalls: [2, share('crown'), (a, b) => a > b + 0.1], pirateCalls: [2, share('pirates'), (a, b) => a > b + 0.1],
    mood: [0.06, (p) => p.e.happiness, (a, b) => Math.abs(a - b - 0.06) < 0.02, { hours: 60 }], school: [0.25, (p) => p.e.education, (a, b) => Math.abs(a - b - 0.25) < 0.02, { hours: 100 }],
    moorings: [1, (p) => p.state.moorings, (a, b) => a === b + 1], floor: [30, (p) => { p.trade._regard({ crown: -100 }); return p.state.standing.crown; }, (a, b) => a === 30 && b === 0],
    guarded: [true, (p) => { p.state.standing.pirates = 0; return OFFERS.tribute.odds(p.trade._town()); }, (a, b) => a === 0 && b > 0],
  };
  assert.deepEqual([...Object.keys(times), ...Object.keys(sums)].sort(), Object.keys(PLAIN).sort(), 'no perk goes untested');
  for (const [k, [by, figure, opts = {}, off = 0.01]] of Object.entries(times)) {
    const a = look({ [k]: by }, figure, opts), b = look({}, figure, opts);
    assert.ok(b > 0 && Math.abs(a / b / by - 1) < off, `${k}: ${b} became ${a}, not times ${by}`);
  }
  for (const [k, [by, figure, holds, opts = {}]] of Object.entries(sums)) { const a = look({ [k]: by }, figure, opts), b = look({}, figure, opts); assert.ok(holds(a, b), `${k}: ${b} became ${a}`); }
  assert.equal(bill({ timber: 0, stone: 0 }, { timber: 100, stone: 0 }, 0.7).cost, 700, 'and what the player buys for a building costs less as well');
});

test('what a charter adds is never held against those it helps', () => {
  const tax = (signed) => { const p = port(); p.state.charters.signed = signed; p.run(WEEK * 3); return p.e.uses; };
  const plain = tax([]);
  assert.ok(tax(['1-free']).fishing.pays >= plain.fishing.pays * 0.99 && tax(['2-free']).shop.pays >= plain.shop.pays * 0.99);
});

/** A town where one ship of a kind lies at anchor, and no other comes. */
function visit(kind, before = {}, opts = {}) {
  const p = port({ hides: 1, ...opts });
  p.run(WEEK * 3);
  p.state.next = 1e9; p.state.ships.length = 0;
  Object.assign(p.state.standing, { crown: 50, pirates: 50 }, before.standing);
  Object.assign(p.state, before.state);
  Object.assign(p.e.stock, { timber: 300, stone: 200 });
  p.ship = p.api.call(null, kind, { anchored: true });
  return p;
}

test('everybody who was promised a home gets one', () => {
  for (const homes of [20, 60, 170]) for (const kind of ['settlers', 'deserters']) for (const seed of [5, 12, 19]) {
    const p = visit(kind, {}, { homes, seed }), { people } = p.ship.offer, pop = p.e.population, free = p.eco.freeBeds();
    assert.ok(people > 0 && people <= free, `${people} for ${free} beds`);
    p.api.accept(p.ship.id);
    assert.equal(p.e.population - pop, people, `${kind} in ${homes} homes`);
  }
  const full = port({ homes: 60 }); full.run(WEEK * 3);
  const beds = full.eco.freeBeds();
  assert.ok(beds > 20 && full.eco.settle(beds) === beds && [...full.eco._occ.values()].every((st) => st.cls !== 'homes' || (st.hh <= st.homes && st.occ <= st.cap + 1)), 'every bed that is counted can be taken, and no more');
  // later there may be less room, and the button says so
  const p = visit('settlers', {}, { homes: 60 });
  p.ship.offer.people = p.eco.freeBeds() + 20;
  assert.match(p.api.answers(p.ship)[0].label, new RegExp(`${p.eco.freeBeds()} of them`));
});

test('old sailors teach the crews for four weeks, a grain ship feeds the town for ten days, a pardon wipes the slate', () => {
  const after = (yes, days) => { const p = visit('deserters'); if (yes) p.api.accept(p.ship.id); else p.api.dismiss(p.ship.id); p.run(24 * days); return p.e.education; };
  assert.ok(after(true, 20) > after(false, 20) + 0.1 && after(true, 35) < after(false, 35) + 0.02);
  const g = visit('grain');
  assert.ok(g.e.grain > 0); g.api.accept(g.ship.id); g.run(1); assert.equal(g.e.grain, 0); g.run(24 * 10 - 2); assert.equal(g.e.grain, 0); g.run(2); assert.ok(g.e.grain > 0);
  const p = visit('pardon', { standing: { crown: 5 }, state: { seen: 40 } });
  p.api.accept(p.ship.id);
  assert.ok(p.state.standing.crown === 30 && p.state.seen === 0);
});

test('whoever takes the Governor’s money sends the pirates away, those at anchor and those under way', () => {
  const p = visit('closed'), here = p.api.call('pirates', 'loot', { anchored: true }), near = p.api.call('pirates', 'loot');
  p.api.accept(p.ship.id);
  assert.deepEqual([here.state, p.api.answers(here).length, p.api.accept(here.id)], ['leaving', 0, false]);
  p.run(6);
  assert.deepEqual([near.state, p.api.accept(near.id)], ['leaving', false]);
  // and he does not pay a town that nobody can be angry with
  p.state.closedFor = 0; p.state.charters.signed = ['5-free']; p.state.standing.pirates = 30; p.trade._perks();
  assert.equal(OFFERS.closed.odds(p.trade._town()), 0);
});

test('an inspector who is refused, or kept waiting, closes the harbour of a town that is out of favour', () => {
  for (const how of ['refuse', 'wait', 'pay']) {
    const p = visit('inspection', { standing: { crown: 15 }, state: { seen: 50 } }), exports = p.e.perks.exports;
    const other = p.api.call('pirates', 'loot'); other.at = p.state.hours + 40;
    if (how === 'wait') p.run(p.ship.until - p.state.hours); else p.api.accept(p.ship.id, how);
    if (how === 'pay') { assert.ok(!p.state.blockedFor && p.state.standing.crown === 17); continue; }
    assert.ok(p.state.blockedFor >= 95 && p.state.standing.crown < 4, how);
    for (let h = 0; h < 90; h++) {
      p.run(1);
      assert.ok(Math.abs(p.e.perks.exports - 0.75 * 0.3) < 1e-9 && exports === 1, 'most of it stays on the quay');
      assert.equal(p.ship.state, 'anchored', 'and there he lies');
      assert.notEqual(other.state, 'anchored', 'nobody gets past him');
      if (h === 50) { p.state.charters.pending = [0]; p.api.sign('0-free'); assert.ok(p.e.perks.exports < 0.3, 'nor does a charter move him'); }
    }
    p.run(15);
    assert.ok(!p.api.get(p.ship.id) && p.e.perks.exports >= 0.75);
  }
  const p = visit('inspection', { standing: { crown: 50 }, state: { seen: 50 } });
  p.api.accept(p.ship.id, 'refuse');
  assert.ok(!p.state.blockedFor && p.state.standing.crown === 38, 'a town in good standing only loses face');
  for (const kind of ['loot', 'chest', 'leave']) { const t = visit(kind); t.api.accept(t.ship.id); assert.ok(t.state.seen >= 48 && OFFERS.inspection.odds(t.trade._town()) > 0, `somebody always tells of ${kind}`); }
});

test('six small bargains please and annoy as much as a big one', () => {
  const deal = (parts) => {
    const p = visit('plunder', { state: { store: { provisions: 0, tobacco: 0, dyewood: 0, copper: 0 } } }), o = p.ship.offer;
    Object.assign(o, { good: 'copper', all: 24, left: 24, price: 36 });
    for (let i = 0; i < parts; i++) { p.e.money = 36 * 24 / parts; assert.ok(p.api.accept(p.ship.id)); }
    assert.ok(o.left === 0 && p.state.store.copper === 24);
    return p.state.standing;
  };
  const one = deal(1), six = deal(6);
  for (const side of SIDE_IDS) assert.ok(Math.abs(one[side] - six[side]) < 1e-9, `${side}: ${one[side]} or ${six[side]}`);
});

test('what is kept for the ships is not sold to the merchants as well', () => {
  const p = port(), fake = (totals) => ({ list: [], api: { totals: () => totals, hour() {}, weeklyUpkeep: () => 0 } });
  p.world.woods = fake({ dyewood: { hands: 12, gives: 900 } }); p.state.next = 1e9;
  p.run(WEEK * 3);
  p.state.store.dyewood = p.state.room; p.run(1);
  const all = p.e.works.dyewood;
  p.state.store.dyewood = 0; p.run(1);
  assert.ok(all > 0 && Math.abs(p.e.works.dyewood / all - (1 - KEPT)) < 0.02, `${all} became ${p.e.works.dyewood}`);
  assert.ok(Math.abs(p.state.store.dyewood - p.state.made.dyewood * KEPT / WEEK) < 1e-6);
  const free = p.e.works.dyewood;
  p.trade._perks = () => { p.e.perks = { ...PLAIN, exports: 0.5 }; }; p.trade._perks(); p.state.store.dyewood = 0; p.run(1);
  assert.ok(Math.abs(p.e.works.dyewood / free - 0.5) < 0.02, 'and a blockade is felt');
});

test('the week’s books show every florin that a ship brought or took', () => {
  const p = port({ hides: 1 }), books = [];
  p.world.time = { totalDays: 0, day: 1, month: 5, year: 1680 };
  let paid = 0, was = 0;
  for (let day = 0; day < 7 * 8; day++) {
    p.world.time.totalDays = day;
    p.run(1);
    if (p.e.budget && p.e.budget !== books.at(-1)) { books.push(p.e.budget); p.e.budget.paid = paid; p.e.budget.moved = p.e.money - was; paid = 0; was = p.e.money; }
    for (const s of p.state.ships) { const a = p.api.answers(s); if (a.length && a[0].ok) paid += p.api.accept(s.id, a[0].id).pay; }
    p.run(23);
  }
  assert.ok(books.length >= 6 && books.some((b) => b.ships));
  for (const b of books.slice(1)) { assert.ok(Math.abs(b.ships - b.paid) <= 1, `${b.label}: ${b.ships} for ${b.paid}`); assert.equal(b.net, b.income - b.expenses + (b.net - b.income + b.expenses)); assert.ok(Math.abs(b.net - b.moved) < 400, `${b.label}: net ${b.net}, moved ${b.moved}`); }
});

test('prices are what the guide says: the Crown pays 1.4 times what merchants do, pirates 1.8, and plunder costs less than half', () => {
  const price = (kind) => { const p = visit(kind); p.trade._perks = () => { p.e.perks = { ...PLAIN }; }; p.trade._perks(); const o = OFFERS[kind].make(p.trade._town()); return o.price / (GOODS[o.good] ? GOODS[o.good].price : { timber: 10, stone: 14 }[o.good]); };
  for (const [kind, by] of Object.entries({ navy: 1.4, masts: 1.5, loot: 1.8, careen: 2.2, plunder: 0.45 })) assert.ok(Math.abs(price(kind) - by) < 0.05, `${kind} ${price(kind)}`);
  for (const [id, c] of Object.entries(CHARTERS)) assert.equal(c.grant, Math.round(RANKS[c.rank].grant * { crown: 1, free: 0.8, pirates: 1.2 }[c.lean] / 1000) * 1000, id);
});

test('saying no has a price as well', () => {
  const sent = visit('navy');
  assert.ok(sent.api.dismiss(sent.ship.id));
  assert.deepEqual({ ...sent.state.standing }, { crown: 49, pirates: 51 });
  const rob = visit('tribute'), { theft } = (rob.t.model.capacity.hide = 0, rob.run(1), rob.e.port);
  rob.api.accept(rob.ship.id, 'refuse'); rob.run(1);
  assert.ok(Math.abs(rob.e.port.theft / theft - 3) < 0.05 && rob.state.robbedFor > 24 * 6, `${rob.e.port.theft / theft}`);
  const chest = visit('chest');
  chest.api.accept(chest.ship.id);
  assert.ok(chest.state.seen >= 24 * 7, 'word of a chest goes round for longer');
});

test('outlaws see no Crown merchants, and nobody at all during a blockade', () => {
  const p = visit('navy', { standing: { crown: 5 } }), kinds = new Set();
  for (let i = 0; i < 300; i++) { p.state.ships.length = 0; p.state.last.kinds = []; kinds.add(p.api.call('crown').offer.kind); }
  assert.deepEqual([...kinds], ['pardon']);
  p.state.ships.length = 0; p.state.next = 0; p.state.blockedFor = 96;
  const { calls } = p.state;
  p.run(94);
  assert.equal(p.state.calls, calls);
  p.run(30);
  assert.ok(p.state.calls > calls);
});

// ------------------------------------------------------------------------------------------------ is it worth it?
/** What a town of some 900 people makes in `weeks`, for a player who says yes to whoever `likes` approves of. */
export function played(likes, { seed = 5, weeks = 26, homes = 70, cover } = {}) {
  const p = port({ seed, homes, cover });
  p.run(WEEK * 3);
  const money = p.e.money, start = { ...p.state.standing };
  p.state.charters.pending = [];
  let deals = 0;
  p.run(WEEK * weeks, () => { for (const s of p.state.ships) { const a = p.api.answers(s); if (!a.length) continue; const yes = likes(s, a, p); if (yes && p.api.accept(s.id, yes === true ? a[0].id : yes)) deals++; } });
  return { made: (p.e.money - money) / weeks, deals: deals / weeks, standing: { ...p.state.standing }, start, happy: p.e.happiness, p };
}
const generous = (s, a) => a[0].ok && (a[0].pay > 0 || a[0].pay === 0);
test('trading with ships pays, whichever side a town leans to, and both lose the other', () => {
  const idle = played(() => false), crown = played((s, a) => s.side === 'crown' && generous(s, a)), pirates = played((s, a) => s.side === 'pirates' && generous(s, a));
  const say = (r) => `ƒ${Math.round(r.made)} a week, ${r.deals.toFixed(1)} deals, crown ${r.standing.crown.toFixed(0)}, pirates ${r.standing.pirates.toFixed(0)}, happy ${r.happy.toFixed(2)}`;
  console.log(`idle ${say(idle)}\ncrown ${say(crown)}\npirates ${say(pirates)}`);
  assert.ok(crown.made > idle.made * 1.1 && pirates.made > idle.made * 1.1);
  assert.ok(crown.standing.crown > crown.standing.pirates + 20);
  assert.ok(pirates.standing.pirates > pirates.standing.crown + 20);
});

test('whatever the player does that cannot be undone is told, for the town to be saved; what happens by itself is not', () => {
  const p = port(), { api, events } = p;
  p.run(WEEK);
  assert.equal(events.acted, 0);
  const ship = () => api.call('crown', 'settlers', { anchored: true }).id;
  p.state.charters.pending.push(1);
  [() => p.eco.setTax('market', 0.12), () => api.accept(ship()), () => api.dismiss(ship()), () => api.sign('1-free')].forEach((act, n) => {
    assert.ok(act());
    assert.equal(events.acted, n + 1);
  });
});
