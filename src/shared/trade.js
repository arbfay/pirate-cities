// What ships carry, what the Crown and the pirates think of the town, and the charters a growing town can choose from.
// Everything about trade that the simulation, the harbour panel, the menu and the tests need to agree on is in these tables.
// The offers themselves are in modules/simulation/offers.js.

/**
 * Goods that wait in the warehouses for a ship. `price` is what passing merchants pay for one (florins), `of` how to say
 * it with a number. Timber and stone, which ships also ask for, lie in the town's yard (shared/materials.js).
 */
export const GOODS = {
  provisions: { name: 'Smoked provisions', of: 'casks of provisions', icon: 'smokehouse', color: '#e08a3c', price: 35, from: 'Curing sheds' },
  tobacco: { name: 'Tobacco', of: 'hogsheads of tobacco', icon: 'tobacco', color: '#86a83a', price: 60, from: 'Tobacco fields and curing sheds' },
  dyewood: { name: 'Dye-wood', of: 'loads of dye-wood', icon: 'dyewood', color: '#a8433a', price: 45, from: 'Woods cut for dye-wood' },
  copper: { name: 'Copper', of: 'loads of copper', icon: 'ore', color: '#4f9e86', price: 80, from: 'Quarries on a vein of copper' },
};
export const GOOD_IDS = Object.keys(GOODS);
export const noGoods = () => Object.fromEntries(GOOD_IDS.map((g) => [g, 0]));
/** Room in the warehouses for each kind of goods, and more for everybody who works there. */
export const STORE = 24, STORE_PER_HAND = 0.5;
/** Share of what is made that goes to the warehouses until they are full. The rest is sold to passing merchants. */
export const KEPT = 0.5;
/** Casks a week that one worker in a curing shed smokes for the warehouses. */
export const SMOKES = 0.3;

/** Hours a ship takes from the horizon to her mooring, and back. */
export const SAILING = 4;

/** The two buyers. `home` is where standing drifts to when nobody trades: the town itself pleases one more than the other. */
export const SIDES = {
  crown: { name: 'The Crown', short: 'Crown', icon: 'crown', color: '#e2b84a', other: 'pirates', likes: 'Likes customs houses, the watch and quiet streets. Dislikes black flags in the harbour.' },
  pirates: { name: 'The Brethren', short: 'Pirates', icon: 'skull', color: '#d9d2c0', other: 'crown', likes: 'Like pubs, and a watch that looks the other way. Dislike customs officers.' },
};
export const SIDE_IDS = Object.keys(SIDES);
export const START_STANDING = 30;
export const homeOf = {
  crown: (e) => 15 + 25 * e.coverage.customs + 20 * e.coverage.watch - 25 * e.disorder,
  pirates: (e) => 15 + 30 * e.coverage.pub + 15 * (1 - e.coverage.watch) - 10 * e.coverage.customs,
};
/** What a standing is called, from `from` up (0..100), and what comes with it. */
export const LEVELS = {
  crown: [
    { from: 0, name: 'Outlaws', says: 'The navy keeps merchants away: whatever the town ships earns a quarter less. No Crown ship comes to trade.', perks: { exports: 0.75 } },
    { from: 12, name: 'Tolerated', says: 'Crown ships call now and then.', perks: {} },
    { from: 35, name: 'Loyal subjects', says: 'Crown buyers pay 5 % more, and customs duties bring in 10 % more.', perks: { crownPrice: 1.05, duties: 1.1 } },
    { from: 60, name: 'Friends of the Governor', says: 'Crown buyers pay 15 % more, duties bring in 25 % more, and a frigate sees off anyone who wants tribute.', perks: { crownPrice: 1.15, duties: 1.25, guarded: true } },
  ],
  pirates: [
    { from: 0, name: 'Prey', says: 'They steal half as much again, and send for tribute.', perks: { theft: 1.5 } },
    { from: 12, name: 'Landlubbers', says: 'A black flag calls now and then.', perks: {} },
    { from: 35, name: 'Good company', says: 'Pirates pay 5 % more.', perks: { piratePrice: 1.05 } },
    { from: 60, name: 'Sworn brothers', says: 'Pirates pay 15 % more, and thieves keep their hands off a third of what they used to take.', perks: { piratePrice: 1.15, theft: 0.67 } },
  ],
};
export const levelOf = (side, standing) => LEVELS[side].reduce((best, l) => (standing >= l.from ? l : best));

/** What charters and standing change. Multipliers are multiplied together, sums added; `guarded` is on or off. */
const SUMS = ['mood', 'school', 'moorings', 'floor'];
export const PLAIN = {
  freight: 1, grain: 1, harvest: 1, shops: 1, settle: 1, duties: 1, excise: 1, theft: 1, trouble: 1, upkeep: 1, exports: 1, builders: 1, taxes: 1, room: 1,
  crownPrice: 1, piratePrice: 1, crownCalls: 1, pirateCalls: 1, plunder: 1, mood: 0, school: 0, moorings: 0, floor: 0, guarded: false,
};
export function perksOf(signed, standing) {
  const out = { ...PLAIN }, all = [...signed.map((id) => CHARTERS[id].perks), ...SIDE_IDS.map((s) => levelOf(s, standing[s]).perks)];
  for (const perks of all) for (const [k, v] of Object.entries(perks)) out[k] = v === true ? true : SUMS.includes(k) ? out[k] + v : out[k] * v;
  return out;
}

/**
 * What a town is called as it grows. Each rank asks a question, and the charter that answers it is signed for good: one
 * leans towards the Crown, one towards the pirates, and one is the town's own. `grant` is florins, on signing.
 */
export const RANKS = [
  { name: 'Anchorage', population: 40, grant: 25000, asks: 'Who stands behind the settlers?', charters: {
    crown: { name: 'Royal Patent', says: 'The Crown sends building material at cost: timber and stone that come by ship are 30 % cheaper.', perks: { freight: 0.7 } },
    free: { name: 'Settlers’ Compact', says: 'Everybody has a say. Families move in 30 % faster, and the town is a little happier.', perks: { settle: 1.3, mood: 0.02 } },
    pirates: { name: 'Articles of the Brethren', says: 'Captains call more often, and sell their plunder a quarter cheaper.', perks: { pirateCalls: 1.4, plunder: 0.75 } },
  } },
  { name: 'Fishing Village', population: 120, grant: 45000, asks: 'Who feeds the town?', charters: {
    crown: { name: 'Victualling Contract', needs: 20, says: 'The navy’s own grain fleet calls: grain from abroad costs 40 % less.', perks: { grain: 0.6 } },
    free: { name: 'Right of Common', says: 'Fields and fishermen feed a quarter more people.', perks: { harvest: 1.25 } },
    pirates: { name: 'Open Taverns', needs: 20, says: 'No closing time. Pubs bring in 30 % more excise, and crews ashore make a fifth more trouble.', perks: { excise: 1.3, trouble: 1.2 } },
  } },
  { name: 'Trading Post', population: 300, grant: 80000, asks: 'Who may trade here?', charters: {
    crown: { name: 'Licensed Port', needs: 35, says: 'Customs duties bring in 25 % more, and Crown buyers pay 10 % more.', perks: { duties: 1.25, crownPrice: 1.1 } },
    free: { name: 'Free Market', says: 'Shops keep a quarter more people supplied, and warehouses hold a quarter more.', perks: { shops: 1.25, room: 1.25 } },
    pirates: { name: 'Open Harbour', needs: 35, says: 'Anybody may drop anchor. There is room for one more ship, pirates call a fifth more often, and they pay 10 % more.', perks: { moorings: 1, pirateCalls: 1.2, piratePrice: 1.1 } },
  } },
  { name: 'Harbour Town', population: 700, grant: 130000, asks: 'Who keeps order?', charters: {
    crown: { name: 'Garrison', needs: 45, says: 'Soldiers at the gate. Theft, and trouble with crews ashore, fall by half, and customs duties bring in 15 % more.', perks: { theft: 0.5, trouble: 0.5, duties: 1.15 } },
    free: { name: 'Town Militia', says: 'Neighbours stand watch and mend what is broken. Public buildings cost 15 % less to keep, and crews make a fifth less trouble.', perks: { upkeep: 0.85, trouble: 0.8 } },
    pirates: { name: 'Captain’s Word', needs: 45, says: 'Nobody steals from the captains’ friends: theft falls by four fifths. Word gets round, and they call a fifth more often.', perks: { theft: 0.2, pirateCalls: 1.2 } },
  } },
  { name: 'Merchant Port', population: 1500, grant: 220000, asks: 'What is the port known for?', charters: {
    crown: { name: 'Navigation Charter', needs: 55, says: 'Trading houses, curing sheds, tobacco, dye-wood and copper all earn 15 % more.', perks: { exports: 1.15 } },
    free: { name: 'Guild Charter', says: 'Masters and apprentices come from far away. Crews are better trained, builders get 30 % more done, and customs duties bring in 10 % more.', perks: { school: 0.25, builders: 1.3, duties: 1.1 } },
    pirates: { name: 'Prize Court', needs: 55, says: 'Captured cargo is sold here. Plunder costs a third less, and pirates pay 15 % more.', perks: { plunder: 0.67, piratePrice: 1.15 } },
  } },
  { name: 'Free Port', population: 3000, grant: 350000, asks: 'Whose flag flies over it?', charters: {
    crown: { name: 'Seat of the Governor', needs: 65, says: 'Taxes bring in 10 % more. Crown ships call half as often again, and pay 15 % more.', perks: { taxes: 1.1, crownCalls: 1.5, crownPrice: 1.15 } },
    free: { name: 'Free City', says: 'The town is its own master, and proud of it. People are happier, and neither side’s regard falls below 30.', perks: { mood: 0.06, floor: 30 } },
    pirates: { name: 'Haven of the Brethren', needs: 65, says: 'Pirates call half as often again and pay 20 % more, and pubs bring in 30 % more excise.', perks: { pirateCalls: 1.5, piratePrice: 1.2, excise: 1.3 } },
  } },
];
/** Every charter by id: { id, rank, lean, grant, name, says, needs, perks }. */
export const CHARTERS = {};
RANKS.forEach((rank, i) => { for (const [lean, c] of Object.entries(rank.charters)) { const id = `${i}-${lean}`; CHARTERS[id] = Object.assign(c, { id, rank: i, lean, needs: c.needs || 0, grant: Math.round(rank.grant * { crown: 1, free: 0.8, pirates: 1.2 }[lean] / 1000) * 1000 }); } });
/** How signing one goes down with either side. The one it leans to does not think more of the town for it, or a row of charters would open the door for each other. */
export const SIGNED = { crown: { crown: 0, pirates: -6 }, free: { crown: 0, pirates: 0 }, pirates: { crown: -6, pirates: 0 } };
