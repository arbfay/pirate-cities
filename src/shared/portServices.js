// Shared by the economy, build menu, coverage charts and placement tool.
// Costs in florins, upkeep per week; `timber` and `stone` in cartloads (shared/materials.js) come on top. Capacity units depend on the service. `w` × `d` × `height` is the building
// in metres; `plot` is the land it takes, in 8 m cells along the street × back from it.
export const SERVICE_TYPES = {
  well: {
    name: 'Water Well', group: 'provisions', radius: 245, capacity: 850, unit: 'residents',
    cost: 4000, timber: 10, stone: 30, upkeep: 52, workers: 2, w: 12, d: 12, height: 6, plot: [2, 2], color: 0x62caed, icon: '💧',
    description: 'Fresh water attracts settlers. A well within reach of a pub keeps its kitchen open.',
  },
  granary: {
    name: 'Granary', group: 'provisions', radius: 420, capacity: 1800, unit: 'residents',
    cost: 13000, timber: 120, stone: 20, upkeep: 185, workers: 9, w: 24, d: 19, height: 11, plot: [4, 3], color: 0xf4bb57, icon: '🌾',
    description: 'Stores grain, which comes by ship and gets dearer the more people live on it. Households settle faster and stay longer when food and water are both available.',
  },
  pub: {
    name: 'Dockside Pub', group: 'community', radius: 215, capacity: 550, unit: 'patrons',
    cost: 7300, timber: 80, stone: 10, upkeep: 85, workers: 8, w: 19, d: 17, height: 10, plot: [3, 3], color: 0xf69656, icon: '🍺',
    description: 'Earns excise and lifts spirits. Build in well range for full trade. Unwatched crowds cause trouble.',
  },
  church: {
    name: 'Church', group: 'community', radius: 340, capacity: 1250, unit: 'residents',
    cost: 19700, timber: 60, stone: 160, upkeep: 170, workers: 7, w: 23, d: 29, height: 23, plot: [4, 4], color: 0xffe4b2, icon: '✝',
    description: 'Parish relief helps struggling households stay. Full coverage halves departures during shortages or unemployment.',
  },
  hide: {
    name: 'Treasure Hide', group: 'treasury', radius: 0, capacity: 200000, unit: 'florins',
    cost: 11700, timber: 20, stone: 40, upkeep: 55, workers: 2, w: 14, d: 13, height: 5, plot: [2, 2], color: 0xfbd66d, icon: '🗝',
    description: 'Conceals up to ƒ200,000 anywhere in the port. Hidden gold stays spendable and safe from theft. Additional hides stack.',
  },
  watch: {
    name: 'Town Watch', group: 'treasury', radius: 330, capacity: 1250, unit: 'residents',
    cost: 15100, timber: 40, stone: 140, upkeep: 245, workers: 18, w: 18, d: 18, height: 19, plot: [3, 3], color: 0x87bbdc, icon: '🛡',
    description: 'Patrols calm pub crowds, protect exposed gold and make nearby homes more valuable.',
  },
  customs: {
    name: 'Customs House', group: 'trade', radius: 380, capacity: 1100, unit: 'jobs',
    cost: 25000, timber: 80, stone: 120, upkeep: 310, workers: 15, w: 28, d: 21, height: 13, plot: [4, 3], color: 0x82d2a5, icon: '⚓',
    description: 'Collects duties on whatever is made, sold or shipped in range. Trained navigators bring in more trade.',
  },
  guild: {
    name: 'Navigators’ Guild', group: 'trade', radius: 350, capacity: 220, unit: 'apprentices',
    cost: 28800, timber: 90, stone: 90, upkeep: 325, workers: 16, w: 24, d: 22, height: 17, plot: [4, 3], color: 0xc5a7f5, icon: '✧',
    description: 'Trains local apprentices over time. Skilled crews increase customs duties and demand for trading houses.',
  },
};

export const SERVICE_IDS = Object.keys(SERVICE_TYPES);
for (const id of SERVICE_IDS) SERVICE_TYPES[id].id = id;
export const LOCAL_IDS = SERVICE_IDS.filter(id => SERVICE_TYPES[id].radius);
export const PROVISIONS = ['well', 'granary'];
