// What a field can be used for: one table for the menu, the tool, the farms module, the economy and the tests.
//
// Like the zones, fields have two uses: food crops serve the town, tobacco earns more. Both live off the soil under
// them (terrain/Land.js), 0..1. Costs are in florins per square metre, upkeep per 1,000 m² a week, and `hands` and the
// yields are per 1,000 m², yields on the best soil with a full crew.
export const FARM_USES = {
  crops: {
    name: 'Food Crops', note: 'feeds the town', cost: 0.4, upkeep: 6, hands: 1.4, feeds: 38, wear: -0.16, color: 0xd8b83c, icon: 'crops',
    description: 'Maize, beans and cassava. Whoever eats from the fields needs no grain from abroad, and the soil gets its rest.',
  },
  tobacco: {
    name: 'Tobacco', note: 'sells abroad', cost: 0.45, upkeep: 9, hands: 2.6, earns: 170, wear: 0.09, color: 0x86a83a, icon: 'tobacco',
    description: 'Sells well once curing sheds have dried it and warehouses can ship it, and for a third of that raw. It wears out the soil, so change to food crops now and then.',
  },
};
export const FARM_IDS = Object.keys(FARM_USES);
for (const id of FARM_IDS) FARM_USES[id].id = id;
export const otherCrop = (use) => FARM_IDS[(FARM_IDS.indexOf(use) + 1) % FARM_IDS.length];

/** Smallest and largest field, in square metres. */
export const FARM_MIN = 600, FARM_MAX = 24000;
/**
 * Changing the crop, florins per square metre: seed and ploughing, for the ground is cleared already. Cheap, or nobody
 * would rest the soil; and no less than what tobacco costs over food crops, or sowing those first would save money.
 */
export const FARM_CHANGE = 0.05;
/** Share of the price that comes back when a field is given up. */
export const FARM_REFUND = 0.5;
/** A field has to come this close to a street, or nobody gets there to work it. */
export const FARM_REACH = 14;
/** Days from sowing to a full harvest. */
export const GROWING_DAYS = 5;
/** What worn-out soil still yields. */
export const WORN_YIELD = 0.25;
/** What raw leaf fetches against cured leaf that is shipped by the cask. */
export const RAW_LEAF = 0.33;
/** 1,000 m² of leaf (best soil, full crew) that one curer can hang and dry. */
export const CURES = 0.12;
