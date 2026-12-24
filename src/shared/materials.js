// Timber and stone: what building takes, what the town keeps in its yard, and what ships ask for the rest.
// Quantities are cartloads. Everything about materials is in this table; the economy, the houses, the tools and the
// menu read it from here.

export const MATERIALS = {
  timber: { name: 'Timber', icon: 'timber', color: '#c08a52', price: 10 },
  stone: { name: 'Stone', icon: 'stone', color: '#c9c3b4', price: 14 },
};
export const MATERIAL_IDS = Object.keys(MATERIALS);
export const nothing = () => ({ timber: 0, stone: 0 });

/** What the settlers bring ashore. */
export const CARGO = { timber: 320, stone: 80 };
/** What the town can keep of each, and how much more for everybody who works in a builders' yard. */
export const ROOM = 600, ROOM_PER_BUILDER = 5;
/** The town has ships bring in what it lacks up to this much, and a little more for every inhabitant. */
export const RESERVE = { timber: 40, stone: 16 }, RESERVE_EACH = { timber: 0.03, stone: 0.012 };
/** Loads a week that ships can land: any port, and more for every warehouse hand. */
export const LANDED = 420, LANDED_PER_HAND = 4;
/** Share of a log or a block that is of use when it is only hewn on the spot; the rest takes a builders' yard. */
export const HEWN = 0.6;
/** Loads a week that one worker in a builders' yard can saw and dress. */
export const SAWS = 7;
/** Share of what a house or a public building is made of that a week of heat, rain and shipworm uses up. */
export const DECAY = { house: 0.08, service: 0.04 };
/** Loads per metre of street, by type. */
export const STREETS = { local: { timber: 0, stone: 0 }, avenue: { timber: 0, stone: 0.5 }, path: { timber: 0.3, stone: 0 } };

/** What a house of `cells` cells takes. Plank walls to begin with; from level 3 up they stand on stone. */
export function houseNeeds(cells, level = 1) {
  return { timber: cells * (0.7 + 0.1 * level), stone: cells * 0.15 * Math.max(0, level - 2) };
}
export const lessOf = (a, b) => ({ timber: Math.max(0, a.timber - b.timber), stone: Math.max(0, a.stone - b.stone) });
export const times = (a, k) => ({ timber: a.timber * k, stone: a.stone * k });
export const valueOf = (a) => MATERIAL_IDS.reduce((sum, m) => sum + (a[m] || 0) * MATERIALS[m].price, 0);

/**
 * Paying for something the player builds: what the yard holds is used, the rest is bought from a ship on the spot.
 * → { use, buy, cost } where cost is what the bought part adds to the price; `freight` is what ships charge against the usual
 */
export function bill(stock, need, freight = 1) {
  const use = nothing(), buy = nothing();
  for (const m of MATERIAL_IDS) { const n = Math.round(need[m] || 0); use[m] = stock ? Math.min(n, Math.floor(Math.max(0, stock[m]))) : n; buy[m] = n - use[m]; }
  return { use, buy, cost: Math.round(valueOf(buy) * freight) };
}
export function settle(economy, { use }) { if (economy.stock) for (const m of MATERIAL_IDS) economy.stock[m] -= use[m]; }
/** “40 timber, 90 stone”, leaving out what is not needed. */
export const inWords = (a) => MATERIAL_IDS.filter((m) => Math.round(a[m] || 0) > 0).map((m) => `${Math.round(a[m]).toLocaleString('en-US')} ${MATERIALS[m].name.toLowerCase()}`).join(', ');
