/**
 * What stands on the cards: for every kind of offer a picture, one large figure and as few words as will do, and for every
 * charter what it changes as a row of numbers. Only words and numbers, no page: shipcard.js, masts.js and charters.js draw them.
 *
 *   face(ship, answers, economy) → { art, title, sum, line, bars, rows, unasked, answers: [{ …answer, says, mood }] }
 *   bubble(ship, answers)        → { icon, text, tone }     what is read over her mast
 *   effects(perks)               → [{ icon, big, words, good }]
 *   ART                          every picture a card can ask for, public/assets/cards/<name>.webp (tools/cards.mjs takes them)
 */
import { CHARTERS, GOODS, GOOD_IDS, SIDES } from '../../shared/trade.js';
import { MATERIALS } from '../../shared/materials.js';
import { OFFERS, goodsName } from '../simulation/offers.js';
import { fmtInt, fmtMoney } from './dom.js';

const GRAIN = 0.6;                                        // what the grain ship asks, next to the usual price (offers.js)
const gold = (n) => ({ n: fmtMoney(n, { sign: true }), tone: n < 0 ? 'down' : 'up' });
const units = (good) => goodsName(good).split(' of ')[0];   // casks, hogsheads, loads
const goodIcon = (good) => (GOODS[good] || MATERIALS[good]).icon;
const bars = (a, x, b, y) => [{ name: a, value: x }, { name: b, value: y, on: true }];

/** A ship that buys: what you get now, next to what it would bring otherwise. With nothing in store, the price of one. */
const buys = (them, other, worth) => ({
  icon: (o) => goodIcon(o.good),
  art: (o, side) => `${o.good}-${side}`,
  face(o, [sell], e) {
    const n = Math.round(sell.pay / o.price), left = o.want - o.got, one = worth(o, e);
    return {
      sum: n ? gold(sell.pay) : { n: fmtMoney(o.price), of: 'each', tone: '' }, bars: bars(other, one * (n || 1), them, o.price * (n || 1)),
      line: n < left ? `You have ${n || 'none'} of the ${left} they want` : `They want ${left}`,
      says: { sell: n ? `Sell ${n} ${units(o.good)}` : 'Nothing to sell' },
    };
  },
  bubble: (o, [sell]) => (sell.ok ? gold(sell.pay) : { n: `0 / ${o.want - o.got}`, tone: 'none' }),
});
const market = (o) => GOODS[o.good].price, yard = (o, e) => Math.round(MATERIALS[o.good].price * e.perks.freight);

const CARDS = {
  navy: buys('The navy', 'Merchants', market),
  loot: buys('Pirates', 'Merchants', market),
  masts: buys('The navy', 'They cost you', yard),
  careen: buys('Pirates', 'They cost you', yard),
  plunder: {
    icon: (o) => goodIcon(o.good), art: (o, side) => `${o.good}-${side}`,
    face(o, [buy]) {
      const n = Math.round(-buy.pay / o.price), worth = (GOODS[o.good] || MATERIALS[o.good]).price;
      return { sum: n ? gold(buy.pay) : { n: fmtMoney(o.price), of: 'each', tone: '' }, bars: bars('Worth', worth * (n || 1), 'You pay', o.price * (n || 1)), line: n < o.left ? `They have ${o.left}` : 'Best not to ask whose it was', says: { buy: n ? `Buy ${n} ${units(o.good)}` : `Buy ${units(o.good)}` } };
    },
    bubble: (o, [buy]) => (buy.ok ? gold(buy.pay) : { n: fmtMoney(-o.price, { sign: true }), tone: 'none' }),
  },
  grain: {
    icon: 'crops', art: 'grain',
    face: (o) => ({ sum: gold(-o.cost), bars: bars('Usual price', Math.round(o.cost / GRAIN / 10) * 10, 'This ship', o.cost), line: `Feeds the town for ${o.days} days`, says: { buy: 'Buy the grain' } }),
  },
  settlers: { icon: 'people', art: 'settlers', face: (o) => ({ sum: { n: fmtInt(o.people), of: 'people' }, line: 'They ask for a place to live, and you have empty homes' }) },
  deserters: { icon: 'people', art: 'deserters', face: (o) => ({ sum: { n: fmtInt(o.people), of: 'sailors' }, line: 'They want to settle here', rows: [['guild', '4 weeks', 'your crews learn from them']] }) },
  closed: { icon: 'skull', art: 'closed', face: (o) => ({ sum: gold(o.pay), rows: [['skull', `${o.days} days`, 'no pirate may drop anchor here']], says: { close: 'Close the harbour' } }) },
  pardon: { icon: 'charter', art: 'pardon', face: (o) => ({ sum: gold(-o.cost), line: 'The past is forgotten, and merchants may call again' }) },
  leave: { icon: 'pub', art: 'leave', face: (o) => ({ sum: gold(o.pay), rows: [['pub', '2 nights', 'of full pubs and brawls']] }) },
  chest: { icon: 'hide', art: 'chest', face: (o) => ({ sum: gold(o.pay), line: 'It goes into your treasure hide', rows: [['eye', '8 days', 'the Crown may come and look']] }) },
  inspection: {
    icon: 'eye', art: 'inspection',
    face: (o) => ({ line: '“This town trades with pirates.”', then: { pay: 'And it is forgotten', refuse: o.closes ? 'He blocks your harbour for 4 days' : 'The Governor hears of it' } }),
  },
  tribute: { icon: 'warning', art: 'tribute', face: () => ({ line: '“Pay, or things go missing.”', then: { pay: 'And they sail on', refuse: 'Three times the theft, for a week' } }) },
};

/** The picture and the words of a ship that has nothing to ask now: she comes, she goes, or she is done. */
function quiet(ship, blocked) {
  const [title, line] = ship.state === 'arriving' ? ['Sails on the horizon', 'She drops anchor in a few hours. Then you hear what they want.']
    : ship.state === 'leaving' ? ['Outward bound', 'She is on her way.']
      : blocked && ship.offer.closes ? ['The harbour is blocked', 'She lies across its mouth, and nobody gets past her.'] : ['The business is done', 'She sails with the tide.'];
  return { art: ship.side === 'crown' ? 'pardon' : 'tribute', title, line, answers: [], unasked: true };
}

export function face(ship, answers, economy) {
  if (!answers.length) return quiet(ship, economy.trade.blockedFor > 0);
  const o = ship.offer, kind = OFFERS[o.kind], card = CARDS[o.kind], { says = {}, then = {}, ...rest } = card.face(o, answers, economy);
  return {
    title: kind.title(o, ship), art: typeof card.art === 'function' ? card.art(o, ship.side) : card.art, unasked: !!kind.unasked, ...rest,
    answers: answers.map((a) => ({ ...a, says: says[a.id] || a.label, then: then[a.id] || null, mood: kind.moods[a.id] })),
  };
}

export function bubble(ship, answers) {
  if (!answers.length) return null;
  const card = CARDS[ship.offer.kind], o = ship.offer, icon = typeof card.icon === 'function' ? card.icon(o) : card.icon;
  if (card.bubble) { const { n, tone } = card.bubble(o, answers); return { icon, text: n, tone }; }
  if (o.people) return { icon, text: fmtInt(o.people), tone: '' };
  return { icon, text: fmtMoney(answers[0].pay, { sign: true }), tone: answers[0].pay < 0 ? 'down' : 'up' };
}

/** How a side takes it, in a word. */
export const mood = (points) => (points >= 8 ? 'delighted' : points > 0 ? 'pleased' : points <= -8 ? 'furious' : 'annoyed');

// ------------------------------------------------------------------------------------------------ charters
/** Each thing a charter can change: its picture, its name, and whether less of it is better. */
const PERKS = {
  freight: ['timber', 'price of timber and stone by ship', true], grain: ['crops', 'price of grain from abroad', true], harvest: ['fish', 'food from fields and sea'],
  shops: ['shop', 'customers for every shop'], settle: ['people', 'families moving in'], duties: ['customs', 'customs duties'], excise: ['pub', 'taxes from pubs'],
  theft: ['hide', 'theft', true], trouble: ['warning', 'brawls with crews', true], upkeep: ['services', 'cost of public buildings', true], exports: ['ship', 'earned on every cargo'],
  builders: ['mallet', 'work done by builders'], taxes: ['taxes', 'taxes'], room: ['industry', 'room in the warehouses'],
  crownPrice: ['coin', 'paid by the Crown'], piratePrice: ['coin', 'paid by pirates'], crownCalls: ['crown', 'Crown ships'], pirateCalls: ['skull', 'pirate ships'], plunder: ['hide', 'price of plunder', true],
  mood: ['happiness', 'happiness'], school: ['guild', 'better trained crews'], moorings: ['ship', 'ship at anchor'], floor: ['star', 'is the least either side thinks of you'],
};
export function effects(perks) {
  return Object.entries(perks).map(([k, v]) => {
    const [icon, words, less] = PERKS[k], by = k === 'floor' || k === 'moorings' ? v : Math.round((k === 'mood' || k === 'school' ? v : v - 1) * 100);
    return { icon, words, big: k === 'floor' ? String(v) : `${by > 0 ? '+' : '−'}${Math.abs(by)}${k === 'moorings' ? '' : ' %'}`, good: less ? by < 0 : by > 0 };
  });
}

export const ART = [
  ...[...GOOD_IDS, 'timber', 'stone'].flatMap((good) => Object.keys(SIDES).map((side) => `${good}-${side}`)),
  ...Object.values(CARDS).map((c) => c.art).filter((a) => typeof a === 'string'), ...Object.keys(CHARTERS),
];
export const picture = (name) => `/assets/cards/${name}.webp`;
