/**
 * What land can be zoned for: four zones, and in each a choice of two uses. The first use of a zone serves the
 * town, the second earns about twice as much from the same ground. Everything that differs between uses is in
 * this table; the rest of the game asks here instead of comparing ids.
 *
 *   lots    plot sizes in 8 m cells, along the street and back from it
 *   hold    people living (homes) or working (the rest) there, per cell, at level 1 and level 5
 *   tax     what each of them is worth to the taxman, ƒ a week at a rate of 100 %, when the use is fully needed
 *   duty    what each worker's goods pay at the customs house, ƒ a week, for a full crew under full coverage
 *   smoke   how much the neighbours mind, 0..1
 *   quay    has to stand by open water (see core/Coast)
 *   hours   game hours to build one at level 1
 */
export const ZONES = {
  homes: { name: 'Homes', icon: 'house', color: '#8fd95a', wanted: 'People want to move in.' },
  market: { name: 'Market', icon: 'shop', color: '#62c6ff', wanted: 'There is money to be made in trade.' },
  workshops: { name: 'Workshops', icon: 'industry', color: '#f1b634', wanted: 'Craftsmen are looking for a workshop.' },
  waterfront: { name: 'Waterfront', icon: 'customs', color: '#b07cfa', wanted: 'Boats need somewhere to land.' },
};

export const USES = {
  cottage: {
    zone: 'homes', name: 'Cottages', one: 'Cottage', icon: 'house', color: '#a4e06a', note: 'Content families',
    description: 'Plank cottages with a kitchen garden that grows a third of what they eat. Few people to a plot, but settled ones: they lift the mood of the whole town, pay a fair tax each and stay when times are hard.',
    lots: { width: [2, 3], depth: [2, 4] }, hold: [0.9, 1.3], tax: 70, duty: 0, smoke: 0, hours: 1.1,
  },
  lodging: {
    zone: 'homes', name: 'Lodging Houses', one: 'Lodging House', icon: 'apartments', color: '#2ea86f', note: 'Three times the hands',
    description: 'Tall narrow houses let by the room to sailors and labourers. They bring three times the hands, who pay little, drink a lot and make trouble. Without work they pay next to nothing, and leave.',
    lots: { width: [3, 4], depth: [3, 4] }, hold: [2.8, 4.6], tax: 42, duty: 0, smoke: 0, hours: 2.0,
  },
  shop: {
    zone: 'market', name: 'Shops and Taverns', one: 'Shop', icon: 'shop', color: '#7fd4ff', note: 'Supplies the town',
    description: 'Bakers, chandlers and taverns. Every worker keeps ten townspeople supplied, and a town that lacks nothing is a happy one that pays its taxes.',
    lots: { width: [2, 4], depth: [2, 4] }, hold: [0.9, 1.5], tax: 130, duty: 1.5, smoke: 0, hours: 1.5,
  },
  trade: {
    zone: 'market', name: 'Trading Houses', one: 'Trading House', icon: 'tower', color: '#3f7be8', note: 'High tax and duties',
    description: 'Merchants, factors and retired captains. Few jobs, but the best taxes and duties in town, as long as warehouses can move their goods. They want skilled crews.',
    lots: { width: [3, 4], depth: [3, 4] }, hold: [0.6, 1.1], tax: 420, duty: 9, smoke: 0, hours: 2.6,
  },
  craft: {
    zone: 'workshops', name: 'Builders’ Yards', one: 'Builders’ Yard', icon: 'industry', color: '#ffd166', note: 'Builds the town faster',
    description: 'Smiths, sawyers and carpenters. With enough of them houses go up more than half as fast again, are improved sooner, and streets and public buildings cost up to 30 % less to keep.',
    lots: { width: [3, 4], depth: [3, 4] }, hold: [1.1, 1.7], tax: 110, duty: 1, smoke: 0.5, hours: 1.9,
  },
  curing: {
    zone: 'workshops', name: 'Curing Sheds', one: 'Curing Shed', icon: 'smokehouse', color: '#e08a3c', note: 'Earns from export',
    description: 'Meat, fish and tobacco, smoked and packed for sale abroad. Plenty of jobs and good money, if warehouses can move the casks. The smoke hangs over the neighbours.',
    lots: { width: [3, 4], depth: [3, 4] }, hold: [1.5, 2.3], tax: 165, duty: 6, smoke: 1, hours: 1.9,
  },
  fishing: {
    zone: 'waterfront', name: 'Fishing Huts', one: 'Fishing Hut', icon: 'fish', color: '#c996ff', note: 'Feeds the town', quay: true,
    description: 'Boats hauled up between the huts. Every fisherman feeds twelve people, up to 60 % of the town, who then need no grain from abroad. Needs open water close by.',
    lots: { width: [2, 3], depth: [2, 4] }, hold: [0.9, 1.3], tax: 90, duty: 1, smoke: 0, hours: 1.0,
  },
  wharf: {
    zone: 'waterfront', name: 'Warehouses', one: 'Warehouse', icon: 'customs', color: '#a350f0', note: 'Moves goods abroad', quay: true,
    description: 'Stores, slipways and stevedores. Trading houses and curing sheds earn only half their worth until there are warehouses enough to ship their goods. With nothing to ship they stand idle. Needs open water close by.',
    lots: { width: [3, 4], depth: [3, 4] }, hold: [1.3, 2.0], tax: 125, duty: 5, smoke: 0.2, hours: 2.2,
  },
};

export const ZONE_IDS = Object.keys(ZONES);
export const USE_IDS = Object.keys(USES);
USE_IDS.forEach((id, i) => Object.assign(USES[id], { id, index: i + 1 }));
for (const z of ZONE_IDS) Object.assign(ZONES[z], { id: z, uses: USE_IDS.filter((u) => USES[u].zone === z) });

/** The zone a use, a plot or a building belongs to, or null. */
export const zoneOf = (type) => (USES[type] ? USES[type].zone : null);
export const isHome = (type) => zoneOf(type) === 'homes';
/** The other thing the same ground could be used for. */
export const otherUse = (type) => (USES[type] ? ZONES[USES[type].zone].uses.find((u) => u !== type) : null);

/**
 * What the uses do for the town. The economy works with these, and the menu quotes them: people one worker in a
 * shop supplies and one fisherman feeds, how much faster builders build and how much upkeep they save at best,
 * and the share of its food a cottage grows in its garden.
 */
export const SERVES = { shop: 10, fishing: 12, builders: 0.6, repairs: 0.3, garden: 0.3 };

/** People living in, or working at, `cells` cells of a use at a level. */
export function capacityOf(type, cells, level = 1) {
  const [lo, hi] = (USES[type] || USES.cottage).hold;
  return Math.max(2, Math.round(cells * (lo + (hi - lo) * (Math.max(1, Math.min(5, level)) - 1) / 4)));
}
