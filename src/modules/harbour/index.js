/**
 * harbour — the ships that call, the jetties by the warehouses, and the wreck on the bar.
 *
 * Who comes, when and why is decided by the simulation (`economy.trade.ships`, see simulation/trade.js). This module gives
 * every one of them a hull, a flag and a mooring as near to the town as the water allows, sails her in from the horizon and
 * out again, and says where she is.
 * Jetties go up by themselves: one with the first warehouse, and another for every three after that.
 *
 *   world.harbour.api   boxOf(id) → { x, z, w, d, yaw, height, y, parts } of a ship: the box round all of her for the cage of a
 *                       selection, and `parts`, the hull and the rigging, for picking
 *                       ships() → [{ id, ship, …box }], ready → Promise
 * Events in: trade:changed, roads:changed. Out: audio:play (a gun or a bell when a ship anchors), ship:moored.
 */
import { Gfx, Kit } from './gfx.js';
import { jetty, wreck } from './jetty.js';
import { course, jettiesFor, jettyFits, jettySpot, moorings, reef, sailing, soundings } from './places.js';
import { SAILING } from '../../shared/trade.js';
import { makeRng, hash2 } from '../../shared/random.js';

export const name = 'harbour';

/** Length, beam and height of the box around a ship. */
const SIZE = { galleon: { w: 46, d: 13, height: 36 }, pinnace: { w: 28, d: 9, height: 17 } };
/** What of that box is ship: the hull, and the masts and sails over it. */
const PARTS = { galleon: [{ w: 44, d: 11, height: 11 }, { w: 30, d: 4.5, height: 36 }], pinnace: [{ w: 26, d: 7, height: 6 }, { w: 17, d: 3, height: 17 }] };
const DRIFTED = 150;            // the town has moved this far before ships look for other moorings
let ctx = null, gfx = null, berths = [], centre = null, water = null, dirty = true, timer = 0, quayside = '', laid = 0, wreckAt = null, wreckNear = null;
const afloat = new Map();       // ship id → what is drawn of her
let asLeft = new Map();         // ship id → how far on her way she was when the town was saved, while it is opened
const piers = [];               // { spot, mesh, owner }
const offs = [];

export async function init(c) {
  ctx = c;
  const { world, events } = ctx;
  gfx = new Gfx(ctx);
  await gfx.load();
  world.harbour = { api: { boxOf, ships: () => [...afloat.values()].map((a) => ({ id: a.ship.id, ship: a.ship, ...boxOf(a.ship.id) })), get moorings() { return berths; }, get jetties() { return piers.map((p) => p.spot); } } };
  offs.push(events.on('roads:changed', () => { dirty = true; }));
  offs.push(events.on('trade:changed', sync));
  // draw one of each once, so that the first sail on the horizon does not stop the game to compile
  const models = [];
  for (const kind of Object.keys(SIZE)) for (const side of ['crown', 'pirates']) { const g = gfx.ship(kind, side); if (g) { g.position.set(0, -400, 0); models.push(g); } }
  offs.push(events.on('game:ready', () => { for (const g of models) gfx.group.remove(g); }));
  events.on('game:ready', placeWreck);
  // jetties, moorings, ships and the wreck are where they were, wherever the town has grown to since
  if (world.saves) world.saves.keep('harbour', {
    save: () => ({ wreckNear, centre, berths, laid, piers: piers.map(({ spot, n }) => ({ spot, n })), ships: [...afloat].filter(([, a]) => !a.gone).map(([id, { p, out }]) => [id, { p, out }]) }),
    load(was) {
      ({ wreckNear, centre, berths } = was);
      for (const { spot, n } of was.piers) putUp(spot, n);
      laid = was.laid;
      asLeft = new Map(was.ships || []);
      if (!centre) return;
      water = soundings(world);
      // the bank of a new street can cut a mooring off: ships that lay there never noticed, but nobody could sail in today
      if (berths.some((b) => !course(world, b, { water }))) chart(centre);
    },
    finish: () => { asLeft = new Map(); },                          // by now the simulation is back, and has sent them all out
  });
  sync();
}

const level = () => ctx.world.terrain.waterLevel;
const wharves = () => ctx.world.buildings.list.filter((b) => b.type === 'wharf');

/** The middle of the waterfront, or of the town while it has none. */
function heart() {
  const { world } = ctx, list = world.buildings.list, quays = wharves(), of = quays.length ? quays : list;
  if (!of.length) return world.landing || { x: 0, z: 0 };
  return { x: of.reduce((n, b) => n + b.x, 0) / of.length, z: of.reduce((n, b) => n + b.z, 0) / of.length };
}

/** Bring what is drawn in line with what the simulation says. */
function sync() {
  const { trade } = ctx.world.economy;
  if (!trade || !gfx) return;
  for (const ship of trade.ships) {
    const a = afloat.get(ship.id);
    if (!a) { launch(ship); continue; }
    if (ship.state === 'leaving' && !a.out) { a.out = true; a.p = Math.min(1, Math.sqrt(a.s / a.way.length)); a.hull.userData.setSails(true); }
  }
  for (const [id, a] of afloat) if (!trade.ships.some((s) => s.id === id)) {
    if (a.out) a.gone = true;                                                        // she sails on until she is out of sight
    else { gfx.group.remove(a.hull); afloat.delete(id); }                            // she left while weeks went by at once
  }
}

/** What ships keep clear of besides each other: the heads of the jetties, and the wreck. */
const inTheWay = () => [...piers.map(({ spot }) => ({ x: spot.x + Math.sin(spot.yaw) * spot.length, z: spot.z + Math.cos(spot.yaw) * spot.length, r: 14 })), ...(wreckAt ? [{ x: wreckAt.x, z: wreckAt.z, r: 26 }] : [])];

/** Look for moorings near a spot, in the water as it is today. */
function chart(at) { centre = at; water = soundings(ctx.world); berths = moorings(ctx.world, at, { water, avoid: inTheWay() }); }

function launch(ship) {
  const left = asLeft.get(ship.id), at = heart(), { world } = ctx;
  if (ship.state === 'leaving' && !left) return;             // gone before anybody saw her
  if (!centre || (Math.hypot(at.x - centre.x, at.z - centre.z) > DRIFTED && !afloat.size && !left)) chart(at);
  const berth = berths[ship.mooring] || berths[berths.length - 1], hull = berth && gfx.ship(ship.hull, ship.side);
  if (!hull) return;
  const side = hash2(ship.mooring + 3, ship.id.length + ship.name.length) % 2 ? 1 : -1;
  const { p, out } = left || { p: ship.state === 'anchored' ? 1 : 0, out: false }, here = !out && p >= 1;
  const way = course(world, berth, { side, water, avoid: [...inTheWay(), ...berths.map(({ x, z }) => ({ x, z, r: 34 }))] });
  if (!way) return;                                          // no way in from the sea: better unseen than aground
  const s = way.length * (out ? p * p : (1 - p) * (1 - p)), from = sailing(way, s, out);
  afloat.set(ship.id, { ship, hull, berth, way, p, s, out, gone: false, phase: berth.x * 0.37, quiet: here });
  hull.position.set(from.x, level(), from.z); hull.rotation.y = from.yaw;
  if (here) moor(afloat.get(ship.id));
}
function moor(a) {
  a.moored = true;
  a.hull.userData.setSails(a.ship.hull === 'galleon');       // the big ones air their sails, and everybody can see whose they are
  if (a.quiet) return;
  ctx.events.emit('audio:play', a.ship.side === 'crown' ? 'bell' : 'cannon');
  ctx.events.emit('ship:moored', { id: a.ship.id, side: a.ship.side });
}

function boxOf(id) {
  const a = afloat.get(id);
  if (!a) return null;
  const { x, z } = a.hull.position, at = { x, z, yaw: a.hull.rotation.y, y: level() - 1 };
  return { ...at, ...SIZE[a.ship.hull], parts: PARTS[a.ship.hull].map((p) => ({ ...at, ...p })) };
}

/** Put up the jetties the warehouses ask for, and take away those that have none any more or that a new street runs over. */
function layJetties() {
  dirty = false;
  const { world } = ctx, quays = wharves().sort((a, b) => a.id - b.id), want = jettiesFor(quays.length), props = world.props.api, houses = world.buildings.api;
  const free = (x, z) => !world.land.at(x, z) && !world.land.nearRoad(x, z, 0.4) && !(houses && houses.at && houses.at(x, z));
  for (let i = piers.length - 1; i >= 0; i--) {
    const { spot, mesh, owner } = piers[i];
    if (piers.length <= want && quays.some((q) => Math.hypot(q.x - spot.x, q.z - spot.z) < 170) && jettyFits(world, spot, free)) continue;
    gfx.group.remove(mesh); mesh.geometry.dispose();
    if (props) props.removeSet(owner);
    piers.splice(i, 1);
  }
  for (const q of quays) {
    if (piers.length >= want) break;
    const spot = jettySpot(world, q, piers.map((p) => p.spot), (x, z) => free(x, z) && !berths.some((b) => Math.hypot(b.x - x, b.z - z) < 28));
    if (spot) putUp(spot, ++laid);
  }
}
/** The `n`th jetty the town has built; every other one gets a crane. */
function putUp(spot, n) {
  const { world } = ctx, kit = new Kit(spot.x, level(), spot.z, spot.yaw), owner = `jetty-${n}`, crane = n % 2 === 1, dx = Math.sin(spot.yaw), dz = Math.cos(spot.yaw), at = (u, w) => [spot.x + dx * w + dz * u, spot.z + dz * w - dx * u];
  jetty(kit, spot.length, { crane, head: crane ? 14 : 9, deep: (u, w) => level() - world.terrain.getHeight(...at(u, w)) });
  piers.push({ spot, owner, n, mesh: gfx.timbers(kit.made, owner) });
  if (world.props.api) world.props.api.placeSet(owner, kit.props);
  const { api } = world.terrain;
  if (api && api.clearVegetationPolygon) api.clearVegetationPolygon([at(-3, -2), at(3, -2), at(3, spot.length), at(-3, spot.length)].map(([x, z]) => ({ x, z })), 1.5);
}

function placeWreck() {
  const { world } = ctx;
  wreckNear = wreckNear || world.landing || heart();
  const spot = reef(world, makeRng(hash2(world.seed, 4099)), wreckNear);
  if (!spot) return;
  wreckAt = spot;
  const kit = new Kit(spot.x, level(), spot.z, hash2(world.seed, 11) % 628 / 100);
  wreck(kit, -spot.depth - 0.2, { length: 23, beam: 8, height: 6.5, ry: 0.7, rgb: [0.55, 0.60, 0.56] });
  gfx.timbers(kit.made, 'wreck');
}

export function update(dt) {
  if (!gfx) return;
  timer += dt;
  if (timer > 0.5) {
    timer = 0;
    const now = wharves().map((b) => b.id).join();          // built, pulled down, undone or put to another use: it all comes to this
    if (dirty || now !== quayside) { quayside = now; layJetties(); }
  }
  if (!afloat.size) return;
  const { time, simulation } = ctx.world, steps = (simulation && simulation.api.speedMultipliers) || [0, 1, 4, 8], pace = time.paused ? 0 : steps[time.speed] || 0;
  const t = ctx.engine.globalUniforms.uTime.value, step = dt * pace / (SAILING * (time.secondsPerHour || 20));
  for (const [id, a] of afloat) {
    const { hull, ship, way, phase } = a, big = ship.hull === 'galleon';
    if (!a.moored || a.out) {
      // slowing down as she comes in, gathering way as she leaves; late ones make haste
      a.p = Math.min(1, a.p + step * (ship.state === 'anchored' || a.gone ? 3 : 1));
      a.s = way.length * (a.out ? a.p * a.p : (1 - a.p) * (1 - a.p));
      if (a.p >= 1 && !a.out) moor(a);
      if (a.p >= 1 && a.out) { gfx.group.remove(hull); afloat.delete(id); continue; }
    }
    const { x, z, yaw: heading } = sailing(way, a.s, a.out), yaw = heading + 0.05 * Math.sin(t * 0.09 + phase) * Math.max(0, 1 - a.s / 60);      // at anchor she swings at her cable
    const k = big ? 0.6 : 1;
    hull.position.set(x, level() + 0.10 * k * Math.sin(t * 0.5 + phase), z);
    hull.rotation.set(0.022 * k * Math.sin(t * 0.62 * k + phase), yaw, 0.009 * k * Math.sin(t * 0.41 + phase * 1.7));
  }
}

export function dispose() { for (const off of offs) off(); }
