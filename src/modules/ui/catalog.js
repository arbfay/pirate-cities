import { LOCAL_IDS, SERVICE_TYPES } from '../../shared/portServices.js';
/**
 * HUD catalogue: tool categories, sub-menu items, zone colours, service buildings, info-view legends,
 * shortcuts. Costs are display values and are forwarded to the tools module in the `tool:select` options.
 * Service ids / costs mirror src/modules/simulation/services.js so `world.services.api.place(type, x, z)`
 * receives the same ids the HUD shows.
 */
import { PARK_STYLES, DECOR } from '../../shared/parkCatalog.js';
import { ROAD_BUILD_COST, ROAD_UPKEEP } from '../../shared/roadPrices.js';

/** Cities: Skylines II style zone colour chips (light/dark density). */
export const ZONE_COLORS = {
  'res-low': '#8fd95a',
  'res-high': '#2ea86f',
  'com-low': '#62c6ff',
  'com-high': '#2b6fdc',
  ind: '#f1b634',
  office: '#b57cf0',
};

export const ZONE_LABELS = {
  'res-low': 'Low Density Residential',
  'res-high': 'High Density Residential',
  'com-low': 'Low Density Commercial',
  'com-high': 'High Density Commercial',
  ind: 'Industrial',
  office: 'Office',
};

/** Compact density-last labels for tight rows (selection-panel kind line). */
export const ZONE_SHORT = {
  'res-low': 'Residential · Low',
  'res-high': 'Residential · High',
  'com-low': 'Commercial · Low',
  'com-high': 'Commercial · High',
  ind: 'Industrial',
  office: 'Office',
};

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
  traffic: { label: 'Traffic Flow', icon: 'traffic', color: '#ff8a65', desc: 'Colour roads by congestion — green free-flowing, red jammed.', legend: { low: 'Free flow', high: 'Jammed', stops: ['#3ddc84', '#ffd54f', '#ff7043', '#d50000'] }, stat: 'congestion', invert: true },
  landvalue: { label: 'Land Value', icon: 'landvalue', color: '#ffd66b', desc: 'Where the city is worth the most. Patrols, parish relief, guilds and happy residents raise values. Nearby workshops lower them.', legend: { low: 'Low', high: 'High', stops: ['#1e3a5f', '#2b8ac6', '#6fe08c', '#ffd66b'] }, stat: 'landValue' },
  pollution: { label: 'Pollution', icon: 'pollution', color: '#b58cff', desc: 'Ground and air pollution from workshops and traffic.', legend: { low: 'Clean', high: 'Toxic', stops: ['#2ea86f', '#c8b560', '#9b6b3f', '#5d2e8c'] }, stat: 'pollution', invert: true },
  happiness: { label: 'Happiness', icon: 'happiness', color: '#6fe08c', desc: 'How content each household is. Fix the red blocks first.', legend: { low: 'Unhappy', high: 'Delighted', stops: ['#ff5252', '#ffc247', '#8fd95a', '#2ea86f'] }, stat: 'happiness' },
  ...Object.fromEntries(LOCAL_IDS.map(id => {
    const { label, color, icon, desc } = SERVICES[id];
    return [id, { label, icon, color, desc, service: id, stat: 'coverage.' + id,
      legend: { low: 'Unserved', high: 'Served', stops: ['#1b1b2f', color] } }];
  })),
  zoning: { label: 'Zoning', icon: 'zone', color: '#8fd95a', desc: 'Show all zoned lots and their density.', legend: { chips: Object.entries(ZONE_LABELS).map(([id, label]) => ({ id, label, color: ZONE_COLORS[id] })) } },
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
        { k: 'Capacity', v: r.capacity ? `${r.capacity.toLocaleString('en-US')} veh/h` : 'Pedestrians only' },
      ],
      options: { type: id, cost: r.cost, upkeep: r.upkeep, capacity: r.capacity },
    })),
  },
  {
    id: 'zoning', label: 'Zoning', icon: 'chart', key: '2', color: '#8fd95a',
    desc: 'Paint zones next to roads. Buildings grow where there is demand.',
    items: Object.entries(ZONE_LABELS).map(([id, label]) => ({ id, tool: 'zone', label, icon: zoneIcon(id), color: ZONE_COLORS[id], cost: 0, desc: zoneDesc(id), options: { type: id } })),
  },
  {
    id: 'services', label: 'Services', icon: 'citadel', key: '3', color: '#4fc3f7',
    desc: 'Provision households, shelter gold and earn duties on trade.',
    items: Object.entries(SERVICES).map(([id, s]) => ({ id, tool: 'service', label: s.label, icon: s.icon, color: s.color, cost: s.cost, upkeep: s.upkeep, desc: s.desc, stats: [s.radius ? `${s.radius} m radius` : 'Port-wide', `${s.capacity.toLocaleString('en-US')} ${s.unit}`], options: { type: id, cost: s.cost, upkeep: s.upkeep } })),
  },
  {
    id: 'parks', label: 'Parks', icon: 'grove', key: '4', color: '#7fc56a',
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
    id: 'bulldoze', label: 'Demolish', icon: 'mallet', key: '5', tool: 'bulldoze', hue: 'danger', color: '#ff6b6b',
    desc: 'Demolish roads, buildings, parks and zoning. Refunds 50 % of build cost.', options: { refund: 0.5 },
  },
  {
    id: 'info', label: 'Charts', icon: 'compass', key: '6', color: '#b57cf0',
    desc: 'Overlay city data: traffic, land value, pollution, happiness…',
    items: Object.entries(INFO_VIEWS).map(([id, v]) => ({ id, thumbId: `view:${id}`, tool: 'info', label: v.label, icon: v.icon, color: v.color, cost: null, desc: v.desc, options: { view: id } })),
  },
];

function hexOf(c) { return '#' + c.toString(16).padStart(6, '0'); }
export function zoneIcon(id) {
  return { 'res-low': 'house', 'res-high': 'apartments', 'com-low': 'shop', 'com-high': 'tower', ind: 'industry', office: 'office' }[id] || 'zone';
}
function zoneDesc(id) {
  return {
    'res-low': 'Small villas and family homes on quiet streets.',
    'res-high': 'Apartment blocks. Dense housing, needs good transit and services.',
    'com-low': 'Corner shops, cafés and small stores serving the neighbourhood.',
    'com-high': 'Market halls and trading houses. Heavy traffic and high tax income.',
    ind: 'Workshops and warehouses provide jobs and produce pollution.',
    office: 'Merchant guilds employ educated citizens without polluting the district.',
  }[id];
}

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
  { group: 'Tools', keys: [['3']], desc: 'Services' },
  { group: 'Tools', keys: [['4']], desc: 'Parks and decorations' },
  { group: 'Tools', keys: [['5']], desc: 'Demolish' },
  { group: 'Tools', keys: [['6']], desc: 'Info views' },
  { group: 'Tools', keys: [['<'], ['>']], desc: 'Turn a decoration, or a building placed with Shift' },
  { group: 'Tools', keys: [['['], [']']], desc: 'Brush size for zones and parks' },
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
