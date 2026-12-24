/**
 * The demo town: a small port that is already up and running, to look round in and to test with.
 *
 * It is laid out through the same calls the player's tools make, one or two of everything: streets, all eight uses, all
 * eight public buildings, the four kinds of park, fields, woodcutting, a quarry, and three ships at anchor with something
 * to offer. Same seed, same town.
 *
 * Everything is written in the town's own frame (see site.js): u along the shore, v out to sea, water from v = 0.
 */
import { USES, ZONE_IDS, capacityOf, isHome, otherUse } from '../shared/zoneCatalog.js';
import { clamp, lerp } from '../shared/math.js';
import { hash2 } from '../shared/random.js';
import { COLS, DEEP, MARKET, WIDE, pickSite } from './site.js';

/** What the blocks between them are for: first those along the front street, then the row behind, then the edge of town. */
const BLOCKS = [
  ['lodging', 'trade', 'shop', 'lodging'],
  ['cottage', 'shop', 'lodging', 'lodging'],
  ['cottage', 'cottage', 'cottage', 'craft'],
];
/** Row and column of the block that is built last, so there is always something going up. */
const SITE = [0, 3];
const FREE = { free: true, silent: true }, CURVE = { curve: 'bezier' };
const WEEK = 60 * 60 * 24 * 7;

export async function buildDemoCity(ctx) {
  const { world, events } = ctx, t0 = performance.now(), took = {};
  let last = t0;
  const mark = (name) => { const now = performance.now(); took[name] = Math.round(now - last); last = now; };
  /** One part of the town. If it fails the rest is still built. */
  const part = async (name, build) => {
    try { await build(); } catch (err) { console.error(`[demo] ${name} failed`, err); }
    await frames(ctx, 1);
    mark(name);
  };

  // Weeks go by while the town is built: no messages about them, and no clock running alongside.
  const unmute = events.mute ? events.mute('notification') : () => {};
  const { speed, paused } = world.time;
  Object.assign(world.time, { speed: 0, paused: true });
  events.emit('time:speed', 0);

  const roads = world.roads.api, zones = world.zones.api, buildings = world.buildings.api;
  const site = pickSite(world.terrain.api.land), { L, toLocal, shore, rows, middle } = site, front = rows[0];

  const along = (row, u0, u1, step = 47) => { const n = Math.round((u1 - u0) / step); return Array.from({ length: n + 1 }, (_, i) => { const u = lerp(u0, u1, i / n); return [u, row(u)]; }); };
  const street = (points, type = 'local', opts) => roads.build(points.map(([u, v]) => L(u, v)), type, opts);

  await part('streets', () => {
    world.terrain.api.clearVegetationPolygon([[-WIDE, -DEEP + 60], [WIDE, -DEEP + 60], [WIDE, 0], [-WIDE, 0]].map(([u, v]) => L(u, v)), 12);
    street(along(front, -WIDE, WIDE), 'avenue', CURVE);
    street(along(rows[1], COLS[0], COLS[4]), 'local', CURVE);
    street(along(rows[2], COLS[0], COLS[4]), 'local', CURVE);
    COLS.forEach((u, i) => street(rows.map((row) => [u, row(u)]), i === MARKET ? 'avenue' : 'local'));
    street(along((u) => shore(u) - 11, -92, 104, 28), 'path', CURVE);                                  // the boardwalk
    street([[COLS[MARKET], front(COLS[MARKET])], [COLS[MARKET], shore(COLS[MARKET]) - 11]], 'path');
    // a crescent in the west, and a lane that cuts across the grid in the east
    const [w, e] = [COLS[0], COLS[4]], [, b, c] = rows.map((row) => row(w));
    street([[w, c], [w - 62, c - 12], [w - 112, c + 32], [w - 106, b - 18], [w - 56, b + 8], [w, b]], 'local', CURVE);
    street([[e, rows[2](e)], [e + 128, front(e) - 34]], 'local');
    street([[e + 128, front(e) - 34], [e + 78, front(e) - 6], [WIDE, front(WIDE)]], 'local', CURVE);
    for (const lane of site.lanes) roads.build(lane.line, 'local', CURVE);
    roads.flush?.();
  });

  // Plots: a use for every block, then wharves and fishing huts wherever boats can land.
  const blockAt = (u, v) => { const j = rows.findIndex((row, k) => v < row(u) && (k === 2 || v > rows[k + 1](u))), i = COLS.findIndex((c, k) => u >= c && u < COLS[k + 1]); return [j, i]; };
  const useAt = (u, v) => {
    if (v > front(u)) return 'shop';
    if (u < COLS[0]) return 'cottage';
    if (u > COLS[4]) return v < rows[1](COLS[4]) - 20 ? 'curing' : 'craft';
    const [j, i] = blockAt(u, v);
    return j === SITE[0] && i === SITE[1] ? null : BLOCKS[j][i];
  };
  const later = [];
  const paint = (cells, use) => { if (cells.length) zones.paint(cells, use); };
  await part('plots', () => {
    const cells = new Map(Object.keys(USES).map((use) => [use, []])), r = WIDE + 230;
    for (const c of zones.cellsInRect(site.x - r, site.z - DEEP - 90, site.x + r, site.z + 160)) {
      const { u, v } = toLocal(c.x, c.z);
      if (Math.abs(u) > WIDE + 120 || v < rows[2](u) - 40) continue;
      const use = useAt(u, v);
      (use ? cells.get(use) : later).push(c);
    }
    for (const [use, list] of cells) paint(list, use);
    const quays = { wharf: [], fishing: [] };
    for (const lot of world.zones.lots) if (lot.cells.every((c) => zones.allows(c, 'wharf'))) quays[Math.abs(toLocal(lot.x, lot.z).u) < 100 ? 'wharf' : 'fishing'].push(...lot.cells);
    for (const use in quays) paint(quays[use], use);
  });

  await part('public buildings', () => {
    /** On the street front nearest (u, v), or the next best one round about. */
    const place = (type, u, v) => {
      for (let k = 0; k < 40; k++) {
        const a = k * 2.399963, r = 9 * Math.sqrt(k), p = L(u + Math.cos(a) * r, v + Math.sin(a) * r);
        if (world.services.api.place(type, p.x, p.z, FREE)) return;
      }
      console.warn(`[demo] no room for the ${type}: ${world.services.api.lastError}`);
    };
    for (const [type, u, row, dv] of [
      ['customs', 34, 0, 22], ['pub', -52, 0, -22], ['pub', 132, 1, 22], ['well', -130, 1, -22], ['well', 60, 2, 22], ['church', -46, 2, 24],
      ['watch', -150, 0, -22], ['watch', 150, 0, -22], ['guild', 44, 1, 22], ['granary', 140, 2, -22], ['hide', -240, 1, -30],
    ]) place(type, u, rows[row](u) + dv);
  });

  await part('parks', () => {
    /** Between the streets, `w` × `d` metres with one corner at (u, v). */
    const lay = (style, u, v, w, d) => world.parks.api.create({ a: L(u, v), b: L(u + w, v + d) }, style, FREE);
    const m = COLS[MARKET];
    lay('market', m + 10, front(m) - 12, 44, -34) || lay('market', m - 10, front(m) - 12, -44, -34);
    lay('garden', COLS[1] + 9, rows[2](COLS[1]) - 9, 46, -40);
    lay('grove', COLS[0] - 9, rows[1](COLS[0]) - 24, -52, -48);
    lay('battery', WIDE + 4, front(WIDE) + 8, 46, 36) || lay('battery', -WIDE - 4, front(-WIDE) + 8, -46, 36);
  });

  // The town did not wait for ships to bring planks: it is built, then there is a little left in the yard.
  const stock = world.economy.stock || {};
  Object.assign(stock, { timber: 1e6, stone: 1e6 });
  await part('houses', () => {
    const far = (lot) => { const { u, v } = toLocal(lot.x, lot.z); return Math.hypot(u, v - middle); };
    /** The older and better houses are in the middle of town. */
    const levelOf = (lot) => clamp(Math.round(3.3 - far(lot) / 95 + 2 * (hash2(hash2(world.seed, Math.round(lot.x)), Math.round(lot.z)) >>> 0) / 2 ** 32), 1, 5);
    matchHandsToWork(world.zones.lots, paint, levelOf, far);
    for (const lot of world.zones.lots) if (lot.buildingId == null && USES[lot.type]) buildings.spawn(lot, { built: true, level: levelOf(lot) });
  });

  await part('fields, woods and quarries', () => {
    const { farms, woods, quarries } = world;
    /** Open up the best ground along the streets that are there already, where nobody lives. */
    const open = (api, uses, worth, { w, d, back = [4], least, apart = 0, some = 0.45 }) => {
      const laid = [];
      for (const s of besideStreets(world, w, d, back, worth, least)) {
        if (laid.length >= uses.length) break;
        if (laid.some((o) => Math.hypot(o.x - s.c.x, o.z - s.c.z) < apart)) continue;
        const use = uses[laid.length], plan = api.survey(s, use, { free: true });
        if (plan.ok && plan.reached && !plan.joins && plan.area > w * d * some && api.create(s, use, FREE)) laid.push(s.c);
      }
    };
    open(farms.api, ['crops', 'tobacco', 'crops', 'crops'], farms.api.soilAt, { w: 112, d: 90, least: 0.24, apart: 100 });
    open(woods.api, ['timber', 'dyewood'], woods.api.thickAt, { w: 104, d: 84, back: [4, 16, 30], least: 0.42, apart: 130 });
    open(quarries.api, ['ore'], quarries.api.oreAt, { w: 84, d: 70, back: [6, 24, 45, 60], least: 0.15, some: 0.25 });
    open(quarries.api, ['stone'], quarries.api.rockAt, { w: 84, d: 70, back: [6, 24, 45, 60], least: 0.2, some: 0.25 });
    // some way into the work: worn fields, thinner woods, a vein that has been followed for a while
    for (const f of farms.list) f.worn = 0.25;
    woods.list.forEach((wood, i) => { wood.stand = i ? 0.74 : 0.62; });
    for (const q of quarries.list) q.vein = 0.7;
  });

  await part('people', async () => {
    const sim = ctx.modules.simulation.api, { hour, minute, day, weekday, month, year, totalDays } = world.time;
    for (const zone of ZONE_IDS) sim.setTax(zone, 0.085);
    const sign = () => { for (const id of ['0-free', '1-crown', '2-free', '2-crown']) sim.trade.sign(id); };
    for (let w = 0; w < 10; w++) { sim.fastForward(WEEK); sign(); }            // the last charter is left for whoever plays on
    Object.assign(world.time, { hour, minute, day, weekday, month, year, totalDays });     // the calendar, and with it the sun, stays put
    events.emit('time:set', hour);
    paint(later, BLOCKS[SITE[0]][SITE[1]]);
    world.zones.lots.filter((l) => l.buildingId == null && USES[l.type]).forEach((l, i) => buildings.spawn(l, { level: 2, progress: 0.2 + 0.15 * (i * 7 % 5) }));
  });
  Object.assign(stock, { timber: 460, stone: 190 });
  world.economy.money = Math.min(world.economy.money, 200000);     // as much as one treasure hide keeps safe

  await part('ships', () => {
    const { trade } = ctx.modules.simulation.api, port = world.economy.trade;
    port.ships.length = 0; port.seen = 0; port.last = { side: null, kinds: [] };
    Object.assign(port.standing, { crown: 42, pirates: 38 });
    Object.assign(port.store, { provisions: port.room * 0.7, tobacco: port.room * 0.5, dyewood: port.room * 0.3 });
    for (const [kind, hull] of [['loot', 'galleon'], ['navy', 'pinnace'], ['plunder', 'pinnace']]) trade.call(null, kind, { anchored: true, hull });
    port.next = port.hours + 20;
    events.emit('trade:changed', {});
  });

  await part('traffic', () => {
    world.props.api?.refresh?.();
    world.traffic.api?.setDensity?.(1.5);
    world.traffic.api?.spawnBurst?.(70);
  });

  Object.assign(world.time, { speed, paused });
  events.emit('time:speed', speed);
  unmute();
  cameras(ctx, site);
  console.info(`[demo] port at ${site.x.toFixed(0)}, ${site.z.toFixed(0)}: ${world.buildings.list.length} houses, ${world.economy.population} people, ${world.roads.segments.size} streets, ` +
    `${world.services.list.length} public buildings, ${world.parks.list.length} parks, ${world.farms.list.length} fields, ${world.woods.list.length} woods, ${world.quarries.list.length} quarries, ` +
    `${world.economy.trade.ships.length} ships in ${Math.round(performance.now() - t0)} ms ${JSON.stringify(took)}`);
}

/** Wait for `n` rendered frames, so that every module has seen what was just built. */
function frames({ engine }, n) {
  return new Promise((resolve) => { const start = engine.frame, step = () => (engine.frame - start >= n ? resolve() : requestAnimationFrame(step)); step(); });
}

/**
 * How many homes and how much work the plots add up to differs from map to map. Even them out: cottages near the middle
 * are let by the room where hands are short, lodging houses at the edge become cottages where there is no work for them.
 */
function matchHandsToWork(lots, paint, levelOf, far) {
  const holds = (lot, use) => capacityOf(use, lot.cells.length, levelOf(lot));
  const held = (home) => lots.reduce((n, l) => n + (USES[l.type] && isHome(l.type) === home ? holds(l, l.type) : 0), 0);
  let short = held(false) / 0.57 - held(true);
  const from = short > 0 ? 'cottage' : 'lodging', to = otherUse(from), side = Math.sign(short), turn = [];
  for (const l of lots.filter((q) => q.type === from).sort((a, b) => side * (far(a) - far(b)))) {
    if (short * side <= 0) break;
    short -= holds(l, to) - holds(l, from);
    turn.push(...l.cells);
  }
  paint(turn, to);
}

/** Free ground of w × d metres along any street or ahead of where it stops, best first: [{ a, b, c }], two corners and the middle. */
function besideStreets(world, w, d, back, worth, least) {
  const spots = [], free = (x, z) => !world.land.at(x, z) && !world.zones.api.lotAt(x, z);
  /** `n` points away from the street at `p`. */
  const look = (p, nx, nz, kerb) => {
    for (const off of back) {
      const at = (a, b) => ({ x: p.x + nz * a + nx * (kerb + off + b), z: p.z - nx * a + nz * (kerb + off + b) });
      let sum = 0, open = 0;
      for (let a = -2; a <= 2; a++) for (let b = 0; b <= 3; b++) { const c = at(a * w / 4.4, 5 + b * (d - 10) / 3); if (free(c.x, c.z)) { open++; sum += worth(c.x, c.z); } }
      if (open > 16 && sum / 20 > least) spots.push({ a: at(-w / 2, 0), b: at(w / 2, d), c: at(0, d / 2), value: sum / 20 });
    }
  };
  for (const seg of world.roads.segments.values()) {
    const pts = seg.points, step = Math.max(1, Math.round(pts.length / Math.max(1, Math.round(seg.length / 45)))), kerb = seg.width / 2;
    const way = (p, q) => { const l = Math.hypot(q.x - p.x, q.z - p.z) || 1; return [(q.x - p.x) / l, (q.z - p.z) / l]; };
    for (let i = Math.floor(step / 2); i < pts.length - 1; i += step) {
      const [x, z] = way(pts[i], pts[i + 1]);
      look(pts[i], -z, x, kerb); look(pts[i], z, -x, kerb);
    }
    for (const [id, p, q] of [[seg.a, pts[1], pts[0]], [seg.b, pts[pts.length - 2], pts[pts.length - 1]]]) {
      if (world.roads.nodes.get(id)?.segments.length === 1) look(q, ...way(p, q), kerb);
    }
  }
  return spots.sort((p, q) => q.value - p.value || p.c.x - q.c.x);
}

/** Named views for `?cam=`, `tools/shot.mjs` and the settings menu. Each has its own hour, unless the address gives one. */
function cameras({ world, config }, { L, vx, vz, rows, toLocal }) {
  const game = window.__game;
  if (!game) return;
  const sea = Math.atan2(vx, vz), m = COLS[MARKET];                       // the yaw of a camera out at sea
  const at = (u, v, up = 0) => { const p = L(u, v); return { x: p.x, y: world.terrain.getHeight(p.x, p.z) + up, z: p.z }; };
  const flag = world.harbour && world.harbour.api.ships()[0], ship = flag && toLocal(flag.x, flag.z), u = ship ? ship.u : 0;
  const views = {
    harbour: { target: at(u, rows[0](u) + 26, 4), distance: 235, yaw: sea + 0.24, pitch: 0.36, time: 16.4 },
    city: { target: at(0, rows[1](0)), distance: 420, yaw: sea + 0.56, pitch: 0.5, time: 16.4 },
    skyline: { target: at(10, rows[0](0), 12), distance: 400, yaw: sea + 0.3, pitch: 0.14, time: 16.6 },
    aerial: { target: at(0, rows[1](0) - 30), distance: 760, yaw: sea + 0.52, pitch: 0.86, time: 16.2 },
    top: { target: at(0, rows[1](0) - 30), distance: 780, yaw: sea, pitch: 1.52, time: 13 },
    street: { target: at(m, rows[0](m) - 34, 4), distance: 64, yaw: sea + Math.PI, pitch: 0.12, time: 17 },
    closeup: { target: at(m + 30, rows[0](m) - 28, 2), distance: 44, yaw: sea + 0.7, pitch: 0.42, time: 16.4 },
    night: { target: at(u, rows[0](u) + 10, 4), distance: 190, yaw: sea + 0.3, pitch: 0.3, time: 21.5 },
  };
  if (ship) views.ship = { target: at(ship.u - 6, ship.v - 22, 4), distance: 120, yaw: sea + 0.3, pitch: 0.34, time: 16.4 };
  for (const [name, list] of [['field', world.farms.list], ['wood', world.woods.list], ['quarry', world.quarries.list]]) {
    if (list[0]) views[name] = { target: { x: list[0].x, z: list[0].z }, distance: 170, yaw: sea + 0.5, pitch: 0.5, time: 16.4 };
  }
  if (config.params.has('time')) for (const view of Object.values(views)) delete view.time;
  Object.assign(game.presets, views);
}
