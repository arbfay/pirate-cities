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
import { makeRng } from '../src/shared/random.js';
import { town } from './town.mjs';

const WEEK = 24 * 7;
/** A port of finished houses, with public buildings that reach everybody as far as `cover` says, and ships that call. */
function port({ seed = 5, homes = 60, cover = {}, hides = 0, uses = {}, money = 300000 } = {}) {
  const t = town(), { world } = t, e = world.economy, notes = [];
  const events = { emit: (type, n) => { if (type === 'notification') notes.push(n); } };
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
  return { t, world, e, eco, trade, api: trade.api, ranks, state: e.trade, notes, run };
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
  assert.ok(Math.abs(p.e.money - money - CHARTERS['0-crown'].grant) < 1e-6 && p.state.standing.crown === 38 && p.state.standing.pirates === 24);
  assert.equal(p.e.perks.freight, 0.7);
  assert.equal(p.api.sign('0-free'), false, 'the others are gone');
  assert.ok(p.api.mayNot('5-free'), 'and nobody signs ahead of his time');
  // what a charter says is what it does
  const duties = p.e.port.duties;
  p.state.standing.crown = 50; p.api.sign('2-crown');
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
