import { LOCAL_IDS, SERVICE_TYPES } from '../../shared/portServices.js';
/**
 * HUD catalogue: tool categories, sub-menu items, zone colours, service buildings, info-view legends,
 * shortcuts. Costs are display values and are forwarded to the tools module in the `tool:select` options.
 * Service ids / costs mirror src/modules/simulation/services.js so `world.services.api.place(type, x, z)`
 * receives the same ids the HUD shows.
 */
import { PARK_STYLES, DECOR } from '../../shared/parkCatalog.js';
import { FARM_USES, FARM_MAX, RAW_LEAF } from '../../shared/farmCatalog.js';
import { WOOD_USES, WOOD_MAX, QUARRY_USES, QUARRY_MAX, FELLING, REGROWTH } from '../../shared/workCatalog.js';
import { MATERIALS, STREETS, inWords, times } from '../../shared/materials.js';
import { ROAD_BUILD_COST, ROAD_UPKEEP } from '../../shared/roadPrices.js';
import { ZONES, USES, USE_IDS, SERVES, capacityOf } from '../../shared/zoneCatalog.js';

/** What land can be zoned for (shared/zoneCatalog.js), by use id. */
export const ZONE_COLORS = Object.fromEntries(USE_IDS.map((u) => [u, USES[u].color]));
export const ZONE_LABELS = Object.fromEntries(USE_IDS.map((u) => [u, USES[u].name]));

const pct = (v) => `${Math.round((v || 0) * 100)} %`;
/** The plot the yields in the menu are quoted for: 24 × 32 m. */
const PLOT = 12;
/** What a use does for the town, as it stands. */
const EFFECT = {
  cottage: (e) => [{ k: 'Townspeople in cottages', v: pct(e.population > 0 ? e.uses.cottage.residents / e.population : 0) }],
  lodging: (e) => [{ k: 'Out of work', v: pct(e.unemployment), cls: e.unemployment > 0.15 ? 'upkeep' : '' }],
  shop: (e) => [{ k: 'Town supplied', v: pct(e.needs.supplied) }],
  trade: (e) => [{ k: 'Cargo shipped', v: pct(e.needs.cargo) }],
  craft: (e) => [...(e.materials && e.materials.logs.timber + e.materials.logs.stone > 0 ? [{ k: 'Of the logs and blocks, sawn', v: pct(e.materials.sawn), cls: e.materials.sawn < 0.7 ? 'upkeep' : '' }] : []), { k: 'Building goes faster by', v: pct(e.needs.builders * SERVES.builders) }, { k: 'Upkeep saved', v: pct(e.needs.builders * SERVES.repairs) }],
  curing: (e) => [{ k: 'Cargo shipped', v: pct(e.needs.cargo) }],
  fishing: (e) => [{ k: 'Town fed on fish', v: pct(e.needs.fish) }, { k: 'Spent on grain', v: `−⁠ƒ${Math.round(e.grain || 0).toLocaleString('en-US')}`, cls: 'upkeep', per: true }],
  wharf: (e) => [{ k: 'Cargo shipped', v: pct(e.needs.cargo) }],
};
/** The figures that tell two uses of the same ground apart, for the menu and the panel of a plot. */
export function useRows(id, eco, { plot = true } = {}) {
  const use = USES[id], lo = capacityOf(id, PLOT, 1), hi = capacityOf(id, PLOT, 5), rate = (eco.taxRate && eco.taxRate[use.zone]) || 0;
  const worth = eco.uses ? eco.uses[id].worth : 1, tax = (n) => Math.round(n * use.tax * rate * worth);
  return [
    ...(plot ? [
      { k: `${use.zone === 'homes' ? 'People' : 'Jobs'} on 24 × 32 m`, v: `${lo} to ${hi}` },
      { k: `Tax from it at ${Math.round(rate * 1000) / 10} %`, v: `⁠ƒ${tax(lo)} to ƒ${tax(hi)}`, cls: 'free', per: true },
    ] : []),
    ...(worth < 0.95 ? [{ k: 'Earns, of its full worth', v: pct(worth), cls: 'upkeep' }] : []),
    ...(eco.needs ? EFFECT[id](eco) : []),
    { k: 'Demand', v: pct(eco.demandByUse && eco.demandByUse[id]) },
  ];
}

/** The same for a field: what 1,000 m² of rich soil give, and what the town makes of it now. */
export function farmRows(id, eco) {
  const f = FARM_USES[id], e = eco.farms || {}, needs = eco.needs || {}, florins = (v) => `ƒ${Math.round(v).toLocaleString('en-US')}`;
  return [
    ...(id === 'crops' ? [
      { k: 'Feeds, on the best soil', v: `${f.feeds} per 1,000 m²` },
      { k: 'Town fed by its own', v: pct(needs.fed), cls: needs.fed > 0.6 ? 'free' : '' },
      { k: 'Spent on grain', v: `−\u2060${florins(eco.grain || 0)}`, cls: 'upkeep', per: true },
      ...(e.eaten < 0.95 ? [{ k: 'Of the harvest eaten', v: pct(e.eaten), cls: 'upkeep' }] : []),
    ] : [
      { k: 'Sells for, on the best soil', v: `${florins(f.earns)} per 1,000 m²`, cls: 'free', per: true },
      { k: 'Raw leaf fetches', v: pct(RAW_LEAF) },
      ...(e.leaf > 0 ? [{ k: 'Cured in the sheds', v: pct(e.cured), cls: e.cured < 0.6 ? 'upkeep' : '' }] : []),
      { k: 'Cargo shipped', v: pct(needs.cargo) },
    ]),
    { k: 'Upkeep', v: `−\u2060${florins(f.upkeep)} per 1,000 m²`, cls: 'upkeep', per: true },
    { k: 'Hands', v: `${Math.round(f.hands * 10)} per 10,000 m²` },
  ];
}

/** The same for woods and quarries. */
export function workRows(id, eco) {
  const wood = WOOD_USES[id], def = wood || QUARRY_USES[id], florins = (v) => `ƒ${Math.round(v).toLocaleString('en-US')}`, stock = eco.stock || {}, m = eco.materials, needs = eco.needs || {};
  const yard = (what) => (m ? [
    { k: 'In the town’s yard', v: `${Math.floor(stock[what] || 0).toLocaleString('en-US')} loads` },
    { k: 'From abroad', v: `${Math.round(m.landed[what])} loads at ${florins(MATERIALS[what].price)}`, cls: m.landed[what] > 1 ? 'upkeep' : '', per: true },
    ...(m.sawn < 0.95 ? [{ k: 'Sawn in builders’ yards', v: pct(m.sawn), cls: 'upkeep' }] : []),
  ] : []);
  const first = {
    timber: () => [{ k: 'Fells, while trees are plenty', v: `${Math.round(def.holds * FELLING)} loads per 1,000 m²`, per: true }, { k: 'Grows back', v: `${Math.round(def.holds * REGROWTH)} loads per 1,000 m²`, per: true }, ...yard('timber')],
    dyewood: () => [{ k: 'Sells for, while trees are plenty', v: `${florins(def.worth * FELLING)} per 1,000 m²`, cls: 'free', per: true }, { k: 'What grows back', v: `${florins(def.worth * REGROWTH)} per 1,000 m²`, cls: 'free', per: true }, { k: 'Cargo shipped', v: pct(needs.cargo) }],
    stone: () => [{ k: 'Gives, in good rock', v: `${def.gives} loads per 1,000 m²`, per: true }, ...yard('stone')],
    ore: () => [{ k: 'Sells for, in a rich vein', v: `${florins(def.earns)} per 1,000 m²`, cls: 'free', per: true }, { k: 'Cargo shipped', v: pct(needs.cargo) }],
  }[id]();
  return [...first, { k: 'Upkeep', v: `−\u2060${florins(def.upkeep)} per 1,000 m²`, cls: 'upkeep', per: true }, { k: 'Hands', v: `${Math.round(def.hands * 10)} per 10,000 m²` }];
}
/** What something is built of, next to its price. */
const builtOf = (need) => (inWords(need) ? [{ k: 'Built of', v: `${inWords(need)}, bought if you have none` }] : []);

/**
 * `capacity` = vehicles per hour both directions (a reference figure for the player). `cost` (ƒ/m to build)
 * and `upkeep` (ƒ/m per week) come from shared/roadPrices.js, the table the tools and economy charge from.
 * `speed` matches ROAD_TYPES in roads/RoadTypes.js (what traffic drives at).
 */
export const ROAD_TYPES = {
  local: { label: 'Muddy Lane', kind: 'Lane', icon: 'road', color: '#d3dbe6', cost: ROAD_BUILD_COST.local, upkeep: ROAD_UPKEEP.local, capacity: 1200, width: 12, lanes: 2, speed: 11, desc: 'Packed earth rutted by carts, with a plank walk on each side to keep boots dry.' },
  avenue: { label: 'Cobbled Market Street', kind: 'Market Street', icon: 'avenue', color: '#8fd0ff', cost: ROAD_BUILD_COST.avenue, upkeep: ROAD_UPKEEP.avenue, capacity: 2800, width: 24, lanes: 4, speed: 15, desc: 'A broad cobbled street for coaches and cargo carts. Connect busy markets to the harbour.' },
  path: { label: 'Boardwalk', kind: 'Boardwalk', icon: 'path', color: '#9fe38f', cost: ROAD_BUILD_COST.path, upkeep: ROAD_UPKEEP.path, capacity: 0, width: 3, lanes: 0, speed: 5, desc: 'Planks laid over sand and mud. Reserved for people on foot.' },
};

export const SERVICES = Object.fromEntries(Object.entries(SERVICE_TYPES).map(([id, s]) => [id, {
  ...s, label: s.name, icon: id, color: '#' + s.color.toString(16).padStart(6, '0'), desc: s.description,
}]));

/**
 * Info views. `legend` drives the left-side legend panel: a gradient (stops) from `low` to `high`,
 * or categorical `chips`. `stat` names the world.economy field that gives the city average (0..1),
 * `service` maps to a simulation coverage overlay (world.services.api.setInfoView).
 */
export const INFO_VIEWS = {
  land: { label: 'The Land', icon: 'crops', color: '#d8b83c', desc: 'What the ground is good for: rich soil along the river, plain soil that yields a third of it, woods, rock, and on some maps copper.', legend: { chips: [{ id: 'soil', label: 'Rich soil', color: '#cfa521' }, { id: 'plain', label: 'Plain soil', color: '#9d9462' }, { id: 'woods', label: 'Woods', color: '#2f6b38' }, { id: 'rock', label: 'Rock', color: '#a9a5b3' }, { id: 'copper', label: 'Copper', color: '#3fae94' }] } },
  traffic: { label: 'Traffic Flow', icon: 'traffic', color: '#ff8a65', desc: 'Colour roads by congestion — green free-flowing, red jammed.', legend: { low: 'Free flow', high: 'Jammed', stops: ['#3ddc84', '#ffd54f', '#ff7043', '#d50000'] }, stat: 'congestion', invert: true },
  landvalue: { label: 'Land Value', icon: 'landvalue', color: '#ffd66b', desc: 'Where the city is worth the most. Patrols, parish relief, guilds and happy residents raise values. Nearby workshops lower them.', legend: { low: 'Low', high: 'High', stops: ['#1e3a5f', '#2b8ac6', '#6fe08c', '#ffd66b'] }, stat: 'landValue' },
  pollution: { label: 'Pollution', icon: 'pollution', color: '#b58cff', desc: 'Ground and air pollution from workshops and traffic.', legend: { low: 'Clean', high: 'Toxic', stops: ['#2ea86f', '#c8b560', '#9b6b3f', '#5d2e8c'] }, stat: 'pollution', invert: true },
  happiness: { label: 'Happiness', icon: 'happiness', color: '#6fe08c', desc: 'How content each household is. Fix the red blocks first.', legend: { low: 'Unhappy', high: 'Delighted', stops: ['#ff5252', '#ffc247', '#8fd95a', '#2ea86f'] }, stat: 'happiness' },
  ...Object.fromEntries(LOCAL_IDS.map(id => {
    const { label, color, icon, desc } = SERVICES[id];
    return [id, { label, icon, color, desc, service: id, stat: 'coverage.' + id,
      legend: { low: 'Unserved', high: 'Served', stops: ['#1b1b2f', color] } }];
  })),
  zoning: { label: 'Zoning', icon: 'zone', color: '#8fd95a', desc: 'Every plot by what it is zoned for.', legend: { chips: Object.entries(ZONE_LABELS).map(([id, label]) => ({ id, label, color: ZONE_COLORS[id] })) } },
};

export const CATEGORIES = [
  {
    id: 'roads', label: 'Roads', icon: 'signpost', key: '1', color: '#9fc4e8',
    desc: 'Muddy lanes, cobbled market streets and boardwalks.',
    items: Object.entries(ROAD_TYPES).map(([id, r]) => ({
      id, tool: 'road', label: r.label, icon: r.icon, color: r.color, cost: r.cost, unit: '/m', desc: r.desc,
      stats: [`${r.lanes ? r.lanes + ' lanes' : 'walk only'}`, `${r.speed} km/h`, `${r.width} m wide`],
      rows: [
        { k: 'Upkeep', v: `−⁠ƒ${Math.round(r.upkeep * 100)} per 100 m`, per: true, cls: 'upkeep' },
        ...builtOf(times(STREETS[id], 100)).map((r) => ({ ...r, k: 'Built of, per 100 m' })),
        { k: 'Capacity', v: r.capacity ? `${r.capacity.toLocaleString('en-US')} veh/h` : 'Pedestrians only' },
      ],
      options: { type: id, cost: r.cost, upkeep: r.upkeep, capacity: r.capacity },
    })),
  },
  {
    id: 'zoning', label: 'Zoning', icon: 'chart', key: '2', color: '#8fd95a',
    desc: 'Each zone has two uses: one serves the town, the other earns more while the town is well served. Paint again to change your mind.',
    items: USE_IDS.map((id) => {
      const u = USES[id];
      return { id, tool: 'zone', group: ZONES[u.zone].name, label: u.name, note: u.note, need: id, icon: u.icon, color: u.color, cost: 0, desc: u.description, rows: (world) => useRows(id, world.economy), options: { type: id } };
    }),
  },
  {
    id: 'land', label: 'Land', icon: 'crops', key: '3', color: '#d8b83c',
    desc: 'Draw fields on good soil, woodcutting in the woods and quarries in the hills. In each, one use serves the town and the other sells abroad. A street has to come near.',
    items: [...Object.values(FARM_USES).map((f) => ({
      id: 'farm-' + f.id, thumbId: 'farm:' + f.id, group: 'Fields', tool: 'farm', label: f.name, note: f.note, icon: f.icon, color: hexOf(f.color), cost: f.cost, price: `ƒ${f.cost}/m²`, unit: '/m²', desc: f.description,
      stats: ['Click sows a field', 'Drag for a rectangle', 'Shift paints', `Up to ${FARM_MAX.toLocaleString('en-US')} m²`],
      rows: (world) => farmRows(f.id, world.economy), options: { type: f.id, cost: f.cost },
    })), ...[['wood', 'Woods', WOOD_USES, WOOD_MAX], ['quarry', 'Hills', QUARRY_USES, QUARRY_MAX]].flatMap(([tool, group, uses, max]) => Object.values(uses).map((u) => ({
      id: `${tool}-${u.id}`, thumbId: `${tool}:${u.id}`, group, tool, label: u.name, note: u.note, icon: u.icon, color: hexOf(u.color), cost: u.cost, price: `ƒ${u.cost}/m²`, unit: '/m²', desc: u.description,
      stats: ['Click sets a crew to work', 'Drag for a rectangle', 'Shift paints', `Up to ${max.toLocaleString('en-US')} m²`],
      rows: (world) => workRows(u.id, world.economy), options: { type: u.id, cost: u.cost },
    })))],
  },
  {
    id: 'services', label: 'Services', icon: 'citadel', key: '4', color: '#4fc3f7',
    desc: 'Provision households, shelter gold and earn duties on trade.',
    items: Object.entries(SERVICES).map(([id, s]) => ({ id, tool: 'service', label: s.label, icon: s.icon, color: s.color, cost: s.cost, upkeep: s.upkeep, desc: s.desc, stats: [s.radius ? `${s.radius} m radius` : 'Port-wide', `${s.capacity.toLocaleString('en-US')} ${s.unit}`], rows: builtOf(s), options: { type: id, cost: s.cost, upkeep: s.upkeep } })),
  },
  {
    id: 'parks', label: 'Parks', icon: 'grove', key: '5', color: '#7fc56a',
    desc: 'Lay out a park, then stand things in it, or anywhere else there is room.',
    items: [
      ...Object.values(PARK_STYLES).map((s) => ({
        id: 'park-' + s.id, thumbId: 'park:' + s.id, group: 'Lay out', tool: 'park', label: s.name, icon: s.icon, color: hexOf(s.color), cost: s.cost, unit: '/m²', desc: s.description,
        stats: ['Click fills a block', 'Drag for a rectangle', 'Shift paints'],
        rows: [{ k: 'Upkeep', v: `−⁠ƒ${(s.upkeep * 10).toFixed(0)} per 1,000 m²`, per: true, cls: 'upkeep' }, { k: 'Charm', v: `${Math.round(s.charm * 100)} %` }],
        options: { type: s.id, cost: s.cost },
      })),
      ...Object.values(DECOR).map((d) => ({
        id: 'decor-' + d.id, thumbId: 'decor:' + d.id, group: 'Decorate', compact: true, tool: 'decor', label: d.name, icon: 'decor', color: '#c9b27a', cost: d.cost, desc: d.description,
        stats: ['Click for one', 'Drag for a row', '< > turn it'], options: { type: d.id, cost: d.cost },
      })),
    ],
  },
  {
    id: 'bulldoze', label: 'Demolish', icon: 'mallet', key: '6', tool: 'bulldoze', hue: 'danger', color: '#ff6b6b',
    desc: 'Demolish roads, buildings, parks, fields, woodcutting, quarries and zoning. Refunds 50 % of build cost.', options: { refund: 0.5 },
  },
  {
    id: 'info', label: 'Charts', icon: 'compass', key: '7', color: '#b57cf0',
    desc: 'What the land is good for, and how the town is doing: traffic, land value, pollution, happiness…',
    items: Object.entries(INFO_VIEWS).map(([id, v]) => ({ id, thumbId: `view:${id}`, tool: 'info', label: v.label, icon: v.icon, color: v.color, cost: null, desc: v.desc, options: { view: id } })),
  },
];

function hexOf(c) { return '#' + c.toString(16).padStart(6, '0'); }
export const SHORTCUTS = [
  { group: 'Camera', keys: [['W', 'A', 'S', 'D'], ['Arrows']], desc: 'Pan the camera' },
  { group: 'Camera', keys: [['Q'], ['E']], desc: 'Rotate left / right' },
  { group: 'Camera', keys: [['R'], ['F']], desc: 'Tilt up / down' },
  { group: 'Camera', keys: [['Wheel']], desc: 'Zoom towards the cursor' },
  { group: 'Camera', keys: [['RMB drag']], desc: 'Orbit' },
  { group: 'Camera', keys: [['MMB drag'], ['Alt', 'LMB']], chord: true, desc: 'Grab-the-ground pan' },
  { group: 'Camera', keys: [['Home']], desc: 'Reset the view' },
  { group: 'Tools', keys: [['1']], desc: 'Roads' },
  { group: 'Tools', keys: [['2']], desc: 'Zoning' },
  { group: 'Tools', keys: [['3']], desc: 'Land: fields, woods, quarries' },
  { group: 'Tools', keys: [['4']], desc: 'Services' },
  { group: 'Tools', keys: [['5']], desc: 'Parks and decorations' },
  { group: 'Tools', keys: [['6']], desc: 'Demolish' },
  { group: 'Tools', keys: [['7']], desc: 'Charts' },
  { group: 'Tools', keys: [['<'], ['>']], desc: 'Turn a decoration, or a building placed with Shift' },
  { group: 'Tools', keys: [['['], [']']], desc: 'Brush size for zones, parks and the land' },
  { group: 'Tools', keys: [['Ctrl', 'Z']], chord: true, desc: 'Undo (⌘ Z on a Mac)' },
  { group: 'Tools', keys: [['Ctrl', 'Shift', 'Z'], ['Ctrl', 'Y']], chord: true, desc: 'Redo' },
  { group: 'Tools', keys: [['Esc']], desc: 'Cancel tool / close panel' },
  { group: 'Tools', keys: [['Tab']], desc: 'Cycle items in the open sub-menu' },
  { group: 'Simulation', keys: [['Space']], desc: 'Pause / resume' },
  { group: 'Simulation', keys: [['+'], ['−']], desc: 'Faster / slower' },
  { group: 'Simulation', keys: [['Shift', '1-3']], chord: true, desc: 'Speed steps 1 · 2 · 3' },
  { group: 'Interface', keys: [['G']], desc: 'Show / hide the 8 m grid (road points snap to it)' },
  { group: 'Interface', keys: [['H']], desc: 'Hide / show the HUD (cinematic)' },
  { group: 'Interface', keys: [['T']], desc: 'Treasury and taxes' },
  { group: 'Interface', keys: [['O']], desc: 'Settings' },
  { group: 'Interface', keys: [['N']], desc: 'Notifications' },
  { group: 'Interface', keys: [['?'], ['F1']], desc: 'This shortcut list' },
];

export const WEATHERS = ['clear', 'cloudy', 'rain', 'fog', 'snow'];
export const QUALITIES = ['low', 'medium', 'high', 'ultra'];
