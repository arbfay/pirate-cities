/**
 * What a ship may want: one entry per kind of offer, for the Crown and for the pirates.
 *
 *   odds(s)        how likely it is next to the others of its side, 0 when the town has nothing to do with it
 *   make(s)        the terms → fields of the offer (numbers only, so an offer can be saved)
 *   title, says    in the player's words (functions of the offer and the ship)
 *   answers(o, s)  what the player can say: [{ id, label, pay: ƒ (minus = it costs), ok, why }]; `why` says what is missing
 *   moods          how each side takes an answer: { answerId: { crown, pirates } }, in points of standing
 *   take(o, s, id) it is agreed: change the town → { …the mood (less of it for part of a cargo), pay, over, stay }
 *   lapse(o, s)    the ship leaves without an answer (only where silence is an answer)
 *
 * `s` is what trade.js hands in: { e, pop, trade, perks, rng, between(a, b), free (places in empty homes), hides, settle(n) }.
 */
import { GOODS, GOOD_IDS } from '../../shared/trade.js';
import { MATERIALS } from '../../shared/materials.js';
import { fmt } from './economy.js';

const five = (n) => Math.max(5, Math.round(n / 5) * 5), tens = (n) => Math.round(n / 10) * 10, hundreds = (n) => Math.max(100, Math.round(n / 100) * 100);
const LOADS = { timber: 'loads of timber', stone: 'loads of stone' };
export const goodsName = (good) => (GOODS[good] ? GOODS[good].of : LOADS[good]);
const valueOf = (good) => (GOODS[good] ? GOODS[good].price : MATERIALS[good].price);
/** Where a good lies: the warehouses, or the yard. */
const shelf = (s, good) => (GOODS[good] ? s.trade.store : s.e.stock);
const have = (s, good) => Math.floor(shelf(s, good)[good] || 0);
const roomFor = (s, good) => Math.max(0, Math.floor((GOODS[good] ? s.trade.room : s.e.materials.room) - (shelf(s, good)[good] || 0)));

/** Goods the town makes or has: the ones worth asking for. */
const stocked = (s) => GOOD_IDS.filter((g) => s.trade.made[g] > 0.5 || s.trade.store[g] >= 8);
const pickBy = (s, list, weight) => { let x = s.rng() * list.reduce((n, g) => n + weight(g), 0); return list.find((g) => (x -= weight(g)) < 0) || list[0]; };
const part = (mood, share) => ({ crown: mood.crown * share, pirates: mood.pirates * share });
/** A ship that buys, for `k` times what a merchant pays. It takes what there is, and the rest as long as it lies here. */
const buying = (k, crown, pirates) => ({
  moods: { sell: { crown, pirates } },
  answers: (o, s) => { const n = Math.min(have(s, o.good), o.want - o.got); return [{ id: 'sell', label: n > 0 ? `Sell ${n}` : 'Sell', pay: n * o.price, ok: n > 0, why: `You have ${have(s, o.good)} in store` }]; },
  take: (o, s) => {
    const n = Math.min(have(s, o.good), o.want - o.got), share = n / o.want;
    shelf(s, o.good)[o.good] -= n; o.got += n;
    return { pay: n * o.price, ...part({ crown, pirates }, share), over: o.got >= o.want };
  },
  price: (s, good) => Math.round(valueOf(good) * k(s)),
});
const navy = buying((s) => 1.4 * s.perks.crownPrice, 5, -3), masts = buying((s) => 1.5 * s.perks.crownPrice, 5, -2);
const loot = buying((s) => 1.8 * s.perks.piratePrice, -4, 5), careen = buying((s) => 2.2 * s.perks.piratePrice, -3, 5);

export const OFFERS = {
  // ------------------------------------------------------------------------------------------------ the Crown
  navy: {
    side: 'crown', odds: (s) => (stocked(s).length ? 4 : 0),
    make: (s) => { const good = pickBy(s, stocked(s), (g) => 1 + s.trade.store[g] / 20); return { good, want: five(s.trade.room * s.between(0.4, 1)), got: 0, price: navy.price(s, good) }; },
    title: (o) => `The navy buys ${goodsName(o.good).split(' of ')[1]}`,
    says: (o) => `Wanted for the fleet: ${o.want} ${goodsName(o.good)}, at ƒ${o.price} each. Merchants pay ƒ${valueOf(o.good)}.`,
    moods: navy.moods, answers: navy.answers, take: navy.take,
  },
  masts: {
    side: 'crown', odds: (s) => (s.e.stock.timber > 120 || s.e.stock.stone > 90 ? 2 : 0),
    make: (s) => { const good = s.e.stock.stone > 90 && (s.e.stock.timber <= 120 || s.rng() < 0.4) ? 'stone' : 'timber'; return { good, want: five(Math.min(160, s.e.stock[good] * s.between(0.3, 0.7))), got: 0, price: masts.price(s, good), costs: Math.round(valueOf(good) * s.perks.freight) }; },
    title: (o) => (o.good === 'stone' ? 'Stone for the Crown’s fort' : 'Masts for the fleet'),
    says: (o) => `The yard at the capital asks for ${o.want} ${goodsName(o.good)}, at ƒ${o.price} each. By ship they cost you ƒ${o.costs}.`,
    moods: masts.moods, answers: masts.answers, take: masts.take,
  },
  grain: {
    side: 'crown', odds: (s) => (s.e.grain > 250 && s.trade.grainFor <= 0 ? 2 : 0),
    make: (s) => ({ days: 10, cost: tens(s.e.grain * 10 / 7 * 0.6) }),
    title: () => 'A grain ship',
    says: (o) => `Enough grain to feed the town for ${o.days} days, for a little more than half of what it would cost you to buy.`,
    answers: (o, s) => [{ id: 'buy', label: 'Buy the cargo', pay: -o.cost, ok: s.e.money >= o.cost, why: 'Not enough gold' }],
    moods: { buy: { crown: 3, pirates: -1 } },
    take(o, s) { s.trade.grainFor = o.days * 24; return { ...this.moods.buy, pay: -o.cost, over: true }; },
  },
  settlers: {
    side: 'crown', odds: (s) => (s.free >= 8 ? 2.5 : 0),
    make: (s) => ({ people: Math.min(s.free, Math.round(12 + s.pop * s.between(0.03, 0.07))) }),
    title: () => 'Families from home',
    says: (o) => `${o.people} people with their chests and children ask for a place to live. There are empty homes for them.`,
    answers: (o, s) => [{ id: 'land', label: s.free >= o.people || s.free < 4 ? 'Let them land' : `Let ${s.free} of them land`, pay: 0, ok: s.free >= 4, why: 'No empty homes left' }],
    moods: { land: { crown: 3, pirates: 0 } },
    take(o, s) { s.settle(o.people); return { ...this.moods.land, pay: 0, over: true }; },
  },
  closed: {
    side: 'crown', odds: (s) => (s.trade.standing.pirates > Math.max(25, s.perks.floor + 5) && s.trade.closedFor <= 0 ? 1 : 0),     // not where they cannot take it amiss
    make: (s) => ({ days: 7, pay: hundreds(1500 + s.pop * 3) }),
    title: () => 'No black flags for a week',
    says: (o) => `The Governor pays ƒ${fmt(o.pay)} if you turn every pirate away for ${o.days} days, also those who lie here now. They will not forget it.`,
    answers: (o) => [{ id: 'close', label: 'Close the harbour to them', pay: o.pay, ok: true }],
    moods: { close: { crown: 8, pirates: -10 } },
    take(o, s) { s.trade.closedFor = o.days * 24; return { ...this.moods.close, pay: o.pay, over: true }; },
  },
  inspection: {
    side: 'crown', brief: true, unasked: true, odds: (s) => (s.trade.seen > 0 ? 1.5 + (40 - Math.min(40, s.trade.standing.crown)) / 8 : 0),
    make: (s) => ({ fine: hundreds(500 + s.pop * 1.5), closes: s.trade.standing.crown < 20 }),
    title: () => 'Inspection',
    says: (o) => `“This town trades with pirates.” The captain wants a fine of ƒ${fmt(o.fine)}, or ${o.closes ? 'he lies across the harbour mouth for four days: no other captain gets in, and most of what you make stays on the quay' : 'he writes to the Governor'}.`,
    answers: (o, s) => [{ id: 'pay', label: 'Pay the fine', pay: -o.fine, ok: s.e.money >= o.fine, why: 'Not enough gold' }, { id: 'refuse', label: o.closes ? 'Let him try' : 'Let him write', pay: 0, ok: true }],
    moods: { pay: { crown: 2, pirates: -1 }, refuse: { crown: -12, pirates: 4 } },
    take(o, s, id) { s.trade.seen = 0; if (id === 'pay') return { ...this.moods.pay, pay: -o.fine, over: true }; if (o.closes) s.trade.blockedFor = 96; return { ...this.moods.refuse, pay: 0, over: true, stay: o.closes ? 96 : 0 }; },
    lapse: (o, s) => { s.trade.seen = 0; if (o.closes) s.trade.blockedFor = 96; return { crown: -12, pirates: 2, stay: o.closes ? 96 : 0 }; },
  },
  pardon: {
    side: 'crown', odds: (s) => (s.trade.standing.crown < 15 && s.pop > 60 ? 3 : 0),
    make: (s) => ({ cost: hundreds(2500 + s.pop * 5) }),
    title: () => 'The Governor’s pardon',
    says: (o) => `For ƒ${fmt(o.cost)} the past is forgotten: a sealed letter, and merchants may call again. The pirates will laugh about it, but not kindly.`,
    answers: (o, s) => [{ id: 'buy', label: 'Buy the pardon', pay: -o.cost, ok: s.e.money >= o.cost, why: 'Not enough gold' }],
    moods: { buy: { crown: 25, pirates: -8 } },
    take(o, s) { s.trade.seen = 0; return { ...this.moods.buy, pay: -o.cost, over: true }; },
  },
  // ------------------------------------------------------------------------------------------------ the pirates
  loot: {
    side: 'pirates', odds: (s) => (stocked(s).length ? 4 : 0),
    make: (s) => { const good = pickBy(s, stocked(s), (g) => 1 + s.trade.store[g] / 20); return { good, want: five(s.trade.room * s.between(0.25, 0.7)), got: 0, price: loot.price(s, good) }; },
    title: (o) => `Paid in gold, for ${goodsName(o.good).split(' of ')[1]}`,
    says: (o) => `Up to ${o.want} ${goodsName(o.good)}, at ƒ${o.price} each, and no questions. Merchants pay ƒ${valueOf(o.good)}.`,
    moods: loot.moods, answers: loot.answers, take: loot.take,
  },
  careen: {
    side: 'pirates', odds: (s) => (s.e.stock.timber > 60 ? 2 : 0),
    make: (s) => ({ good: 'timber', want: five(Math.min(80, s.e.stock.timber * s.between(0.25, 0.6))), got: 0, price: careen.price(s, 'timber') }),
    title: () => 'A leaking hull',
    says: (o) => `They were chased onto a reef and need ${o.want} loads of timber, today, at ƒ${o.price} each.`,
    moods: careen.moods, answers: careen.answers, take: careen.take,
  },
  plunder: {
    side: 'pirates', odds: (s) => (GOOD_IDS.some((g) => roomFor(s, g) >= 10) ? 3 : 0),
    make: (s) => {
      const goods = [...GOOD_IDS.filter((g) => roomFor(s, g) >= 10), ...['timber', 'stone'].filter((m) => roomFor(s, m) >= 40)], good = goods[Math.floor(s.rng() * goods.length)], bulk = !GOODS[good];
      const all = five(Math.min(roomFor(s, good), bulk ? s.between(40, 120) : s.trade.room * s.between(0.3, 0.8)));
      return { good, all, left: all, price: Math.max(1, Math.round(valueOf(good) * 0.45 * s.perks.plunder)) };
    },
    title: () => 'Cargo that fell off a ship',
    says: (o) => `${o.left} ${goodsName(o.good)}, at ƒ${o.price} each. Merchants pay ƒ${valueOf(o.good)}, and the navy more. Best not to ask whose it was.`,
    answers: (o, s) => { const n = Math.min(o.left, roomFor(s, o.good), Math.floor(Math.max(0, s.e.money) / o.price)); return [{ id: 'buy', label: n > 0 ? `Buy ${n}` : 'Buy', pay: -n * o.price, ok: n > 0, why: s.e.money < o.price ? 'Not enough gold' : 'No room to store it' }]; },
    moods: { buy: { crown: -3, pirates: 4 } },
    take(o, s) {
      const n = Math.min(o.left, roomFor(s, o.good), Math.floor(Math.max(0, s.e.money) / o.price)), share = n / o.all;
      shelf(s, o.good)[o.good] += n; o.left -= n;
      return { pay: -n * o.price, ...part(this.moods.buy, share), over: o.left <= 0 };
    },
  },
  leave: {
    side: 'pirates', odds: (s) => (s.e.coverage.pub > 0.15 ? 2.5 : 0),
    make: (s) => ({ pay: hundreds(500 + s.pop * 1.1) }),
    title: () => 'Shore leave',
    says: (o) => `Eighty men with full purses want two nights in your pubs. They leave ƒ${fmt(o.pay)} behind, and broken furniture. The watch will be busy.`,
    answers: (o) => [{ id: 'land', label: 'Let them ashore', pay: o.pay, ok: true }],
    moods: { land: { crown: -3, pirates: 5 } },
    take(o, s) { s.trade.rowdyFor = 48; return { ...this.moods.land, pay: o.pay, over: true, stay: 48 }; },
  },
  chest: {
    side: 'pirates', odds: (s) => (s.hides > 0 ? 1.5 : 0),
    make: (s) => ({ pay: hundreds(900 + s.pop * 0.9) }),
    title: () => 'A chest to look after',
    says: (o) => `“Keep this in your treasure hide until we are back, and don’t open it.” They pay ƒ${fmt(o.pay)}. If the Crown hears of it there will be an inspection.`,
    answers: (o) => [{ id: 'keep', label: 'Take the chest', pay: o.pay, ok: true }],
    moods: { keep: { crown: -5, pirates: 6 } },
    take(o, s) { s.trade.seen = Math.max(s.trade.seen, 24 * 8); return { ...this.moods.keep, pay: o.pay, over: true }; },
  },
  deserters: {
    side: 'pirates', odds: (s) => (s.free >= 12 && s.pop > 80 ? 1.5 : 0),
    make: (s) => ({ people: Math.min(s.free, Math.round(s.between(10, 24))) }),
    title: () => 'Tired of the sea',
    says: (o) => `${o.people} sailors want to leave the trade and settle. They know every current on this coast, and for four weeks your crews would learn from them. Some have deserted from the navy.`,
    answers: (o, s) => [{ id: 'land', label: s.free >= o.people || s.free < 4 ? 'Take them in' : `Take ${s.free} of them in`, pay: 0, ok: s.free >= 4, why: 'No empty homes left' }],
    moods: { land: { crown: -4, pirates: 2 } },
    take(o, s) { s.settle(o.people); s.trade.taughtFor = 24 * 28; return { ...this.moods.land, pay: 0, over: true }; },
  },
  tribute: {
    side: 'pirates', brief: true, unasked: true, odds: (s) => (s.trade.standing.pirates < 12 && s.pop > 100 && !s.perks.guarded ? 5 : 0),
    make: (s) => ({ sum: hundreds(1200 + s.pop * 3) }),
    title: () => 'Tribute',
    says: (o) => `“ƒ${fmt(o.sum)}, and we sail on. Otherwise things go missing.” Refuse, and thieves take three times as much for a week.`,
    answers: (o, s) => [{ id: 'pay', label: 'Pay them', pay: -o.sum, ok: s.e.money >= o.sum, why: 'Not enough gold' }, { id: 'refuse', label: 'Not a florin', pay: 0, ok: true }],
    moods: { pay: { crown: -2, pirates: 6 }, refuse: { crown: 3, pirates: -2 } },
    take(o, s, id) { if (id !== 'pay') s.trade.robbedFor = 168; return { ...this.moods[id], pay: id === 'pay' ? -o.sum : 0, over: true }; },
    lapse: (o, s) => { s.trade.robbedFor = 168; return { crown: 1, pirates: -1 }; },
  },
};
for (const [id, o] of Object.entries(OFFERS)) o.id = id;
