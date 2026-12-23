// What woods and rocky hills can be used for: one table for the menu, the tools, the works module, the economy and the tests.
//
// Like fields, both have a choice of two uses: the first serves the town, the second earns more. Costs are in florins per
// square metre, upkeep per 1,000 m² a week, `hands` and yields per 1,000 m² with a full crew on the best ground.
export const WOOD_USES = {
  timber: {
    name: 'Timber', note: 'builds the town', cost: 0.15, upkeep: 6, hands: 1.5, holds: 320, color: 0x9a6b3c, icon: 'timber',
    description: 'Oak and pine for frames, planks and repairs. What your own woods give need not come by ship. Builders’ yards saw it, or a good part of every log is lost to the axe.',
  },
  dyewood: {
    name: 'Dye-wood', note: 'sells abroad', cost: 0.2, upkeep: 7, hands: 1.8, worth: 1150, color: 0xa8433a, icon: 'dyewood',
    description: 'Logwood and fustic, which the dyers of Europe pay well for. It needs no curing, but fetches only half until warehouses can ship it.',
  },
};
export const WOOD_IDS = Object.keys(WOOD_USES);

export const QUARRY_USES = {
  stone: {
    name: 'Stone', note: 'builds the town', cost: 0.5, upkeep: 8, hands: 1.8, gives: 20, color: 0xb8b2a4, icon: 'stone',
    description: 'Blocks for churches, the watch, cobbled streets and the better houses. A quarry never runs out.',
  },
  ore: {
    name: 'Copper', note: 'a rare vein', cost: 0.9, upkeep: 14, hands: 3, earns: 330, color: 0x4f9e86, icon: 'ore',
    description: 'Follows a vein of copper into the hill. It pays better than anything else the land gives, if warehouses can ship the ore, and one day it runs out. Not every map has one.',
  },
};
export const QUARRY_IDS = Object.keys(QUARRY_USES);
for (const table of [WOOD_USES, QUARRY_USES]) for (const id of Object.keys(table)) table[id].id = id;
const other = (ids) => (use) => ids[(ids.indexOf(use) + 1) % ids.length];
export const otherWood = other(WOOD_IDS), otherQuarry = other(QUARRY_IDS);

/** Smallest and largest piece of ground one crew works, in square metres. */
export const WOOD_MIN = 800, WOOD_MAX = 24000, QUARRY_MIN = 500, QUARRY_MAX = 12000;
/** Share of the price that comes back when the work is given up, and what another use costs per square metre. */
export const WORK_REFUND = 0.5, WORK_CHANGE = 0.05;
/** Carts go this far across open ground from the nearest street: streets cannot climb to where the rock is. */
export const WOOD_REACH = 45, QUARRY_REACH = 70;
/** Ground thinner than this is left out: open woods, loose stones, traces of ore. */
export const THIN_WOODS = 0.3, THIN_ROCK = 0.3, THIN_ORE = 0.25;

/** Share of all the trees a full crew fells in a week, while there are plenty. */
export const FELLING = 0.2;
/** Share of a wood that grows in a week when half of it stands; less when there is little left to seed it, or no room. */
export const REGROWTH = 0.055;
/** A crew told to leave some standing stops here. What grows back after that is what it takes. */
export const SPARED = 0.4;
/** Share of a vein of ore a full crew takes out in a week. */
export const MINING = 1 / 30;
