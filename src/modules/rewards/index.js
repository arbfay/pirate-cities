/**
 * rewards — makes success visible, and lets it be heard at the same moment.
 *
 *   small    a shop or trading house takes money: a coin or two over its roof, as often as the town earns another ƒ10
 *            a house is finished: a ring of dust, and it stretches once
 *            a house is improved: sparkles round it, a stretch, three notes
 *   medium   a bargain or a charter brings gold: a fountain of coins at the ship, and more of them on their way to the treasury
 *            a pirate drops anchor: the gun you hear has a cloud now
 *   large    the town reaches a new rank: three guns, fireworks where the player is looking, a banner
 *
 * What it looks like is in plan.js, what draws it in effects/Bursts.js, and the part of it that is interface in ui/cheer.js. Only
 * what the player can see is celebrated, a few houses at a time, so that a large town at full speed is not one long firework.
 * With `calm` on (Settings, or the system's own wish for less motion) nothing flashes, shakes or flies across the screen, and
 * every message is still there to read.
 *
 *   world.rewards.api = { calm, show(what, about) }
 * Events in: trade:deal, building:levelup, building:completed, milestone, ship:moored. Out: audio:play, reward:gold { pay, at },
 * reward:rank { index, name, population }.
 */
import * as THREE from 'three';
import { GUNS, over, shells } from '../../shared/salute.js';
import { hash2, makeRng } from '../../shared/random.js';
import * as plan from './plan.js';

export const name = 'rewards';

const KEY = 'pirate-cities.calm', WEEK = 7 * 86400;
const TAKE = 10;               // ƒ for every coin over a shop
const SIGHT = 1100;            // metres from which a single house can still be made out
let ctx = null, rng = null, calm = false, clock = 0, offs = [], agenda = [], houses = [], nextHouse = 0, purse = 0, nextTaking = 0, lastGame = null, showing = 0;
const v = new THREE.Vector3();

export async function init(c) {
  ctx = c;
  const { world, events } = ctx;
  rng = makeRng(hash2(world.seed, 0xc0145));           // its own dice: nothing that happens in the town may depend on them
  calm = remembered();
  world.rewards = { api: { get calm() { return calm; }, set calm(on) { calm = !!on; try { localStorage.setItem(KEY, calm ? '1' : '0'); } catch { /* private mode */ } }, show } };
  let ready = false;
  const on = (event, fn) => offs.push(events.on(event, (p) => { if (ready) fn(p); }));
  offs.push(events.on('game:ready', () => { ready = true; }));             // a town that is being built or opened celebrates nothing
  on('trade:deal', gold);
  on('building:levelup', (b) => queue(b, 'improved'));
  on('building:completed', (b) => queue(b, 'finished'));
  on('milestone', rank);
  on('ship:moored', ({ id, side }) => { if (side === 'pirates') broadside(id); });
}

function remembered() {
  try { const was = localStorage.getItem(KEY); if (was) return was === '1'; } catch { /* idem */ }
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
/** For the console and the pictures in the guide: show('rank', { index: 3 }), show('gold', { pay: 900 }), show('improved', house). */
function show(what, about = {}) {
  if (what === 'gold') gold({ pay: 500, ship: ctx.world.economy.trade.ships.find((s) => s.state === 'anchored') || null, ...about });
  else if (what === 'rank') { showing = 0; rank({ index: 0, name: 'Anchorage', population: 40, ...about }); } else queue(about, what);
}

// ------------------------------------------------------------------------------------------------ what the player sees
/** Is a point in view, and how far away? 0: no. */
function sight(x, y, z, within = Infinity) {
  const { camera } = ctx;
  v.set(x, y, z);
  const far = v.distanceTo(camera.position);
  if (far > within) return 0;
  v.project(camera);
  return Math.abs(v.x) < 1.04 && Math.abs(v.y) < 1.04 && v.z < 1 ? far : 0;
}
const burst = (list) => { const fx = ctx.world.effects && ctx.world.effects.api; if (fx) fx.burst(list); };
const later = (seconds, fn) => { agenda.push({ at: clock + seconds, fn }); };
/** Fewer sparks on a slow machine; the same number of rockets. */
const rich = () => Math.min(1.15, 0.45 + 0.55 * (ctx.engine.quality.particles ?? 1));

// ------------------------------------------------------------------------------------------------ gold
function gold({ ship, pay }) {
  ctx.events.emit('audio:play', 'coins');
  const box = ship && ctx.world.harbour && ctx.world.harbour.api.boxOf(ship.id);
  let at = null;
  if (box) {
    const y = box.y + box.height * 0.32, far = sight(box.x, y, box.z);
    if (far) {
      at = { x: box.x, y, z: box.z };
      // on this side of her sails, or they would hide it
      const eye = ctx.camera.position, k = box.w * 0.32 / Math.max(1, Math.hypot(eye.x - box.x, eye.z - box.z));
      if (pay > 0) burst(plan.coins(rng, [box.x + (eye.x - box.x) * k, y, box.z + (eye.z - box.z) * k], calm ? 5 : plan.coinsFor(pay), far, { calm }));
    }
  }
  ctx.events.emit('reward:gold', { pay, at });
}

/** The market and the trading houses: a coin for every ƒ10 they bring in, over whichever of them is in view. */
function takings() {
  const { world } = ctx, now = world.time.elapsedGameSeconds;
  if (!Number.isFinite(now)) return;
  const gone = lastGame == null ? 0 : now - lastGame;
  lastGame = now;
  const { uses } = world.economy, weekly = uses ? uses.shop.pays + uses.trade.pays : 0;
  if (!(gone > 0) || gone > 86400 || !(weekly > 0)) return;
  purse = Math.min(purse + weekly * gone / WEEK, TAKE * 3);
  if (purse < TAKE || clock < nextTaking || calm) return;
  const n = Math.floor(purse / TAKE), shops = [];
  for (const b of world.buildings.list) if ((b.type === 'shop' || b.type === 'trade') && b.state === 'built') { const far = sight(b.x, b.y + b.height, b.z, SIGHT * 0.6); if (far) shops.push([b, far]); }
  purse -= n * TAKE;
  nextTaking = clock + 0.9;
  if (!shops.length) return;
  const [b, far] = rng.pick(shops);
  burst(plan.takings(rng, [b.x, b.y + b.height * 0.95, b.z], Math.min(3, n), far));
}

// ------------------------------------------------------------------------------------------------ houses
function queue(b, what) {
  if (!b || houses.length > 24 || houses.some((q) => q.b === b)) return;
  houses.push({ b, what, since: clock });
}
function nextInLine() {
  while (houses.length) {
    const { b, what, since } = houses.shift();
    if (b.state !== 'built' && what === 'finished' || clock - since > 5) continue;          // old news
    const far = sight(b.x, b.y + (b.height || 8) * 0.6, b.z, SIGHT);
    if (!far) continue;
    const { api } = ctx.world.buildings;
    if (api && api.stretch && !calm) api.stretch(b.id);
    burst(what === 'finished' ? plan.finished(rng, b, far) : plan.sparkle(rng, b, far, { level: b.level, calm }));
    if (what === 'improved') ctx.events.emit('audio:play', 'improved');
    nextHouse = clock + (calm ? 0.35 : 0.16);
    return;
  }
}

// ------------------------------------------------------------------------------------------------ guns and fireworks
/** Guns that could fire a salute: [{ at: [x, y, z], dir: [x, z] }]. Batteries and yards first, then ships at anchor, then the heads of the jetties. */
function guns() {
  const { world, camera } = ctx, ground = (x, z) => world.terrain.getHeight(x, z), out = [];
  const props = world.props && world.props.api;
  if (props && props.find) for (const { x, z, yaw = 0 } of props.find('cannon')) { const dir = [Math.sin(yaw), Math.cos(yaw)]; out.push({ at: [x + dir[0] * 1.9, ground(x, z) + 1.1, z + dir[1] * 1.9], dir }); }
  const port = world.harbour && world.harbour.api;
  if (port) {
    for (const s of port.ships()) if (s.ship.state !== 'leaving') {
      // the broadside that the player can see
      const side = [Math.sin(s.yaw), Math.cos(s.yaw)], turn = side[0] * (camera.position.x - s.x) + side[1] * (camera.position.z - s.z) < 0 ? -1 : 1, dir = [side[0] * turn, side[1] * turn];
      for (const t of [-0.2, 0.05, 0.25]) out.push({ ship: s.id, at: [s.x + along(s, t)[0] + dir[0] * s.d * 0.4, s.y + 4.2, s.z + along(s, t)[1] + dir[1] * s.d * 0.4], dir });
    }
    for (const j of port.jetties) out.push({ at: [j.x + Math.sin(j.yaw) * j.length, world.terrain.waterLevel + 2.2, j.z + Math.cos(j.yaw) * j.length], dir: [Math.sin(j.yaw), Math.cos(j.yaw)] });
  }
  return out;
}
/** A place along a ship's length; her box is `w` long and lies across its own yaw. */
const along = (s, t) => [Math.cos(s.yaw) * s.w * t, -Math.sin(s.yaw) * s.w * t];

function fire(g) {
  const far = sight(...g.at);
  if (far) burst(plan.shot(rng, g.at, g.dir, far, { calm }));
  if (!calm) ctx.cameraController.shake(far ? 0.32 : 0.2);
}
/** A pirate says good day. */
function broadside(id) { const mine = guns().filter((g) => g.ship === id); if (mine.length) fire(mine[1]); }

function rank(m) {
  const { events, cameraController, camera, world } = ctx, { index = 0 } = m;
  events.emit('reward:rank', m);
  if (clock < showing) return;                           // two ranks in one go: one show is enough
  showing = clock + over(index);
  events.emit('audio:play', 'rank', { shells: shells(index, calm) });
  const battery = guns().map((g) => ({ g, far: sight(...g.at) })).sort((a, b) => !a.far - !b.far || a.far - b.far).slice(0, 6).map(({ g }) => g);
  GUNS.forEach((at, i) => later(at, () => { if (battery.length) fire(battery[i % battery.length]); else if (!calm) cameraController.shake(0.25); }));
  const climb = 0.9;
  shells(index, calm).forEach((at, i) => later(at - climb, () => {
    const eye = camera.position.toArray(), ray = (x, y) => v.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize().toArray();
    const spot = plan.inTheSky(rng, { eye, ray, ground: (x, z) => Math.max(world.terrain.waterLevel, world.terrain.getHeight(x, z)), distance: cameraController.distance, side: i % 2 ? 1 : -1 });
    burst(plan.rocket(rng, spot.at, spot.ground, spot.far, { climb, rich: rich(), calm, eye, day: (world.env.nightFactor ?? 0) < 0.5 }));
  }));
}

export function update(dt) {
  if (!ctx) return;
  clock += dt;
  for (let i = 0; i < agenda.length; i++) if (clock >= agenda[i].at) { const [{ fn }] = agenda.splice(i--, 1); fn(); }
  if (houses.length && clock >= nextHouse) nextInLine();
  takings();
}

export function dispose() {
  for (const off of offs) off();
  offs = []; agenda = []; houses = []; clock = nextHouse = nextTaking = purse = showing = 0; lastGame = null;
  if (ctx) ctx.world.rewards = { api: null };
  ctx = null;
}
