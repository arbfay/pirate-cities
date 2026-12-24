/**
 * harbour — the ships that call, the jetties by the warehouses, and the wreck on the bar.
 *
 * Who comes, when and why is decided by the simulation (`economy.trade.ships`, see simulation/trade.js). This module gives
 * every one of them a hull, a flag and a mooring, sails her in from the horizon and out again, and says where she is.
 * Jetties go up by themselves: one with the first warehouse, and another for every three after that.
 *
 *   world.harbour.api   boxOf(id) → { x, z, w, d, yaw, height, y } of a ship, for picking and the cage around a selection
 *                       ships() → [{ id, ship, …box }], ready → Promise
 * Events in: trade:changed, building:added, building:removed. Out: audio:sfx (a gun or a bell when a ship anchors).
 */
import { Gfx, Kit } from './gfx.js';
import { jetty, wreck } from './jetty.js';
import { along, course, jettiesFor, jettySpot, moorings, reef } from './places.js';
import { SAILING } from '../simulation/trade.js';
import { makeRng, hash2 } from '../../shared/random.js';

export const name = 'harbour';

/** Length, beam and height of the box around a ship. */
const SIZE = { galleon: { w: 46, d: 13, height: 36 }, pinnace: { w: 28, d: 9, height: 17 } };
const DRIFTED = 150;            // the town has moved this far before ships look for other moorings
let ctx = null, gfx = null, berths = [], centre = null, dirty = true, timer = 0;
const afloat = new Map();       // ship id → what is drawn of her
const piers = [];               // { spot, mesh, owner }
const offs = [];

export async function init(c) {
  ctx = c;
  const { world, events } = ctx;
  gfx = new Gfx(ctx);
  await gfx.load();
  world.harbour = { api: { boxOf, ships: () => [...afloat.values()].map((a) => ({ id: a.ship.id, ship: a.ship, ...boxOf(a.ship.id) })), get moorings() { return berths; }, get jetties() { return piers.map((p) => p.spot); } } };
  offs.push(events.on('building:added', (b) => { if (b.type === 'wharf') dirty = true; }), events.on('building:removed', (b) => { if (b.type === 'wharf') dirty = true; }));
  offs.push(events.on('trade:changed', sync));
  // draw one of each once, so that the first sail on the horizon does not stop the game to compile
  const models = [];
  for (const kind of Object.keys(SIZE)) for (const side of ['crown', 'pirates']) { const g = gfx.ship(kind, side); if (g) { g.position.set(0, -400, 0); models.push(g); } }
  offs.push(events.on('game:ready', () => { for (const g of models) gfx.group.remove(g); }));
  events.on('game:ready', placeWreck);
  sync();
}

const water = () => ctx.world.terrain.waterLevel;

/** The middle of the waterfront, or of the town while it has none. */
function heart() {
  const { world } = ctx, list = world.buildings.list, quays = list.filter((b) => b.type === 'wharf'), of = quays.length ? quays : list;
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
    if (ship.state === 'leaving' && !a.out) { a.out = true; a.way = course(ctx.world, a.berth, true, a.side); a.p = 0; a.hull.userData.setSails(true); }
  }
  for (const [id, a] of afloat) if (!trade.ships.some((s) => s.id === id)) {
    if (a.out) a.gone = true;                                                        // she sails on until she is out of sight
    else { gfx.group.remove(a.hull); afloat.delete(id); }                            // she left while weeks went by at once
  }
}

function launch(ship) {
  const at = heart();
  if (!centre || (Math.hypot(at.x - centre.x, at.z - centre.z) > DRIFTED && !afloat.size)) { centre = at; berths = moorings(ctx.world, at); }
  const berth = berths[ship.mooring] || berths[berths.length - 1], hull = berth && gfx.ship(ship.hull, ship.side);
  if (!hull) return;
  const side = hash2(ship.mooring + 3, ship.id.length + ship.name.length) % 2 ? 1 : -1, here = ship.state === 'anchored';
  afloat.set(ship.id, { ship, hull, berth, side, way: course(ctx.world, berth, false, side), p: here ? 1 : 0, out: false, gone: false, phase: berth.x * 0.37, quiet: here });
  if (here) moor(afloat.get(ship.id));
}
function moor(a) {
  a.moored = true;
  a.hull.userData.setSails(a.ship.hull === 'galleon');       // the big ones air their sails, and everybody can see whose they are
  if (!a.quiet) ctx.events.emit('audio:sfx', { kind: a.ship.side === 'crown' ? 'bell' : 'cannon', x: a.berth.x, z: a.berth.z });
}

function boxOf(id) {
  const a = afloat.get(id);
  if (!a) return null;
  return { x: a.hull.position.x, z: a.hull.position.z, yaw: a.hull.rotation.y, y: water() - 1, ...SIZE[a.ship.hull] };
}

/** Put up the jetties the warehouses ask for, and take away those that have none any more. */
function layJetties() {
  dirty = false;
  const { world } = ctx, quays = world.buildings.list.filter((b) => b.type === 'wharf').sort((a, b) => a.id - b.id), want = jettiesFor(quays.length), props = world.props.api;
  for (let i = piers.length - 1; i >= 0; i--) {
    const { spot, mesh, owner } = piers[i];
    if (piers.length <= want && quays.some((q) => Math.hypot(q.x - spot.x, q.z - spot.z) < 170)) continue;
    gfx.group.remove(mesh); mesh.geometry.dispose();
    if (props) props.removeSet(owner);
    piers.splice(i, 1);
  }
  const free = (x, z) => !world.land.at(x, z) && !(world.buildings.api && world.buildings.api.at && world.buildings.api.at(x, z));
  for (const q of quays) {
    if (piers.length >= want) break;
    const spot = jettySpot(world, q, piers.map((p) => p.spot), free);
    if (!spot) continue;
    const kit = new Kit(spot.x, water(), spot.z, spot.yaw), owner = `jetty-${q.id}`, crane = piers.length % 2 === 0;
    jetty(kit, spot.length, { crane, head: crane ? 14 : 9 });
    piers.push({ spot, owner, mesh: gfx.timbers(kit.made, owner) });
    if (props) props.placeSet(owner, kit.props);
  }
}

function placeWreck() {
  const { world } = ctx, spot = reef(world, makeRng(hash2(world.seed, 4099)), world.buildings.list.length ? heart() : world.landing);
  if (!spot) return;
  const kit = new Kit(spot.x, water(), spot.z, hash2(world.seed, 11) % 628 / 100);
  wreck(kit, -spot.depth - 0.2, { length: 23, beam: 8, height: 6.5, ry: 0.7, rgb: [0.55, 0.60, 0.56] });
  gfx.timbers(kit.made, 'wreck');
}

export function update(dt) {
  if (!gfx) return;
  timer += dt;
  if (dirty && timer > 0.5) { timer = 0; layJetties(); }
  if (!afloat.size) return;
  const { time, simulation } = ctx.world, steps = (simulation && simulation.api.speedMultipliers) || [0, 1, 4, 8], pace = time.paused ? 0 : steps[time.speed] || 0;
  const t = ctx.engine.globalUniforms.uTime.value, step = dt * pace / (SAILING * (time.secondsPerHour || 20));
  for (const [id, a] of afloat) {
    const { hull, ship, berth, phase } = a, big = ship.hull === 'galleon';
    let { x, z, yaw } = berth;
    if (!a.moored || a.out) {
      // slowing down as she comes in, gathering way as she leaves; late ones make haste
      a.p = Math.min(1, a.p + step * (ship.state === 'anchored' || a.gone ? 3 : 1));
      const q = along(a.way, a.out ? a.p * a.p : 1 - (1 - a.p) * (1 - a.p));
      x = q.x; z = q.z; yaw = Math.atan2(-q.dz, q.dx);
      if (a.p >= 1 && !a.out) moor(a);
      if (a.p >= 1 && a.out) { gfx.group.remove(hull); afloat.delete(id); continue; }
    } else yaw += 0.05 * Math.sin(t * 0.09 + phase);                                             // she swings at her cable
    const k = big ? 0.6 : 1;
    hull.position.set(x, water() + 0.10 * k * Math.sin(t * 0.5 + phase), z);
    hull.rotation.set(0.022 * k * Math.sin(t * 0.62 * k + phase), yaw, 0.009 * k * Math.sin(t * 0.41 + phase * 1.7));
  }
}

export function dispose() { for (const off of offs) off(); }
