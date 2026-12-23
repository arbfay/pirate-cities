// Shared by the build menu, the park tool, the parks module and the economy.
// Costs in florins per square metre, upkeep per 100 m² a week. `charm` is how much a large park of this
// kind lifts the homes round it (0..1); see parks/index.js for reach.
export const PARK_STYLES = {
  grove: {
    name: 'Palm Grove', cost: 6, upkeep: 2.0, charm: 0.85, color: 0x7fc56a, icon: 'grove',
    description: 'Grass, palms and winding paths with benches in the shade. The cheapest way to make a street worth living on.',
  },
  market: {
    name: 'Market Square', cost: 14, upkeep: 4.5, charm: 0.75, color: 0xe0a95a, icon: 'market',
    description: 'A cobbled square with rows of stalls under sailcloth, and one thing in the middle for people to meet at.',
  },
  garden: {
    name: 'Physic Garden', cost: 18, upkeep: 6.5, charm: 1.0, color: 0xb6d36b, icon: 'garden',
    description: 'Beds of herbs and flowers in rows behind a low fence. Dear to keep, and the best neighbour a house can have.',
  },
  battery: {
    name: 'Shore Battery', cost: 16, upkeep: 5.0, charm: 0.55, color: 0xc08a72, icon: 'battery',
    description: 'Packed earth, a row of guns trained on the water, and a flag to say whose harbour this is.',
  },
};
export const PARK_IDS = Object.keys(PARK_STYLES);
for (const id of PARK_IDS) PARK_STYLES[id].id = id;

/** Smallest and largest park, in square metres. */
export const PARK_MIN = 100, PARK_MAX = 16000;
/** Share of the price that comes back when a park or a decoration is taken away. */
export const PARK_REFUND = 0.5;

// Single decorations. `kinds` are prop ids (one is picked per placement), `r` the ground it needs in metres,
// `step` the spacing when the mouse is dragged, `free` skips facing the nearest street.
export const DECOR = {
  palm: { name: 'Coconut Palm', kinds: ['palm_a', 'palm_b', 'palm_c'], cost: 60, r: 0.9, step: 7, free: true, icon: 'palm', description: 'Drag to plant a row.' },
  tree: { name: 'Shade Tree', kinds: ['tree_broad', 'tree_broad_b', 'tree_small'], cost: 80, r: 1.1, step: 8, free: true, icon: 'tree', description: 'Broad crowns and frangipani. Drag to plant a row.' },
  shrub: { name: 'Shrubs', kinds: ['bush_a', 'bush_b'], cost: 20, r: 0.6, step: 1.8, free: true, icon: 'shrub', description: 'Drag along a path or a wall for a hedge.' },
  flowers: { name: 'Wild Flowers', kinds: ['tuft_flower'], cost: 5, r: 0.35, step: 0.9, free: true, icon: 'flowers', description: 'Drag to scatter.' },
  bench: { name: 'Plank Bench', kinds: ['plank_bench'], cost: 40, r: 1.0, step: 4, icon: 'bench', description: 'Somewhere to watch the ships from.' },
  lantern: { name: 'Lantern Post', kinds: ['lantern_post'], cost: 90, r: 0.45, step: 16, icon: 'lantern', description: 'Lights the ground round it after dark.' },
  torch: { name: 'Torch', kinds: ['torch'], cost: 45, r: 0.4, step: 10, icon: 'torch', description: 'More light than a lantern, and more smoke.' },
  stall: { name: 'Market Stall', kinds: ['stall'], cost: 260, r: 1.9, step: 5, icon: 'market', description: 'Fruit, fish and stolen silk under an awning.' },
  casks: { name: 'Casks and Crates', kinds: ['barrel', 'crate_a', 'crate_b', 'sacks'], cost: 30, r: 0.7, step: 1.4, icon: 'casks', description: 'Drag for a heap of cargo.' },
  fence: { name: 'Driftwood Fence', kinds: ['fence_drift', 'fence_drift_b'], cost: 12, r: 0.4, step: 2, along: true, icon: 'fence', description: 'Drag to run a fence.' },
  cannon: { name: 'Cannon', kinds: ['cannon'], cost: 420, r: 1.3, step: 5, icon: 'battery', description: 'Points away from the nearest street until you turn it.' , away: true },
  anchor: { name: 'Old Anchor', kinds: ['anchor'], cost: 150, r: 1.0, step: 6, icon: 'anchor', description: 'From a ship nobody asks about.' },
  boat: { name: 'Rowing Boat', kinds: ['rowboat'], cost: 120, r: 1.6, step: 5, icon: 'boat', description: 'Hauled up and drying out.' },
  flag: { name: 'Black Flag', kinds: ['black_flag'], cost: 180, r: 0.6, step: 20, icon: 'flag', description: 'So there is no misunderstanding.' },
  fire: { name: 'Cooking Fire', kinds: ['cookfire'], cost: 70, r: 1.1, step: 8, icon: 'fire', description: 'A pot, three stones and a tale getting longer.' },
};
export const DECOR_IDS = Object.keys(DECOR);
for (const id of DECOR_IDS) DECOR[id].id = id;
