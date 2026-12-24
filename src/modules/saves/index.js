/**
 * saves — keeps the player's town (`world.saves.api`).
 *
 * The game saves by itself: every EVERY seconds if anything has happened (a new town after FIRST), when the player looks away
 * from the page, and before it is loaded again. A town has one place for that, always up to date. `copy()` puts one beside it that
 * stays as it is; going on from a copy starts a place of its own. Nothing is saved unasked before the player has done something, so
 * a look at the demo port or at a copy leaves no trace.
 *
 *   now({ quiet, leaving }) → true or false      copy()      file()      again(url) the page anew, same town
 *   leave({ anyway }) to the start screen        state → { at, busy, why, help, stuck }
 *       `why` it is not being saved and what `help`s, in words; `stuck`: the player wanted to leave and could not
 *
 * Whatever a player does that cannot be undone says so with `player:acted`; the rest is told by the history.
 * Events: town:saved { at, why }.
 */
import * as store from '../../core/TownStore.js';
import { fmtDate } from '../ui/dom.js';

export const name = 'saves';

const EVERY = 120, FIRST = 20, PICTURE = [320, 180];       // seconds on the wall: a slow computer counts fewer in the game
const FILE = 'You can still save it to a file, from the settings.';
let ctx = null, info = null, touched = false, seen = '', acts = 0, last = 0, picture = null, wanted = [], warned = false, working = null, live = false, alone = false;
const state = { at: 0, busy: false, why: null, help: '', stuck: false };

export async function init(c) {
  ctx = c;
  const { world, events, engine, cameraController, config, opened } = ctx, kept = !!opened && !(opened.info.copy || opened.taken || opened.file);
  info = opened ? { ...opened.info, copy: false, id: kept ? opened.info.id : store.newId() } : { id: store.newId(), copy: false, demo: config.demo };
  picture = info.picture || null;
  if (kept) state.at = info.savedAt;
  touched = kept || !!(opened && opened.file);
  alone = !config.headless && !config.showcase;            // pages made for pictures and tests save only when told to
  store.ready();
  store.claim(info.id);
  Object.assign(world.saves, { api: { now, copy, file, leave, again, state } });
  world.saves.keep('view', {
    save: () => { const { target: { x, y, z }, distance, yaw, pitch } = cameraController.getView(), game = window.__game; return { at: { target: { x, y, z }, distance, yaw, pitch }, presets: info.demo && game ? game.presets : null }; },
    load: ({ at, presets }) => { cameraController.setView(at, true); if (presets && window.__game) Object.assign(window.__game.presets, presets); },
  });
  const acted = () => { acts++; if (live) touched = true; };       // the demo port is built the way a player would
  events.on('history:changed', (p) => { if (p.undo || p.did) acted(); });
  events.on('city:renamed', acted);
  events.on('player:acted', acted);
  events.on('trade:changed', () => { acts++; });
  events.on('game:ready', () => {
    live = true; last = performance.now();
    if (opened && opened.taken) events.emit('notification', { kind: 'info', title: 'Open in two places', text: 'This town is open in another window as well. From here on they are two towns, each saved on its own.' });
  });
  engine.onAfterRender(() => { if (wanted.length && engine.renderEnabled) { picture = paint(engine.renderer.domElement) || picture; for (const go of wanted.splice(0)) go(); } });
  document.addEventListener('visibilitychange', away);
  window.addEventListener('pagehide', away);
  // back again through the browser's history, just as it was: by now the town may have gone on somewhere else
  window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); });
}

export function update() {
  const t = performance.now();
  if (!live || !alone || t - last < (state.at ? EVERY : FIRST) * 1000 || ctx.input.drag) return;
  last = t;
  if (touched && sign() !== seen) now({ quiet: true });
}

/** Changes whenever there is something new to save. */
function sign() {
  const { world: w } = ctx, e = w.economy;
  return [acts, w.time.elapsedGameSeconds, w.time.hour, w.env.weather, e.money, e.cityName, w.roads.version, w.zones.version, w.buildings.version, w.services.version, w.parks.version, w.farms.version, w.woods.version, w.quarries.version, Object.values(e.taxRate)].join('|');
}

function describe(more) {
  const { world: { economy: e, time, seed } } = ctx;
  return { ...info, name: e.cityName, seed, savedAt: Date.now(), date: `${time.day} ${fmtDate(time).month} ${time.year}`, rank: e.milestone ? e.milestone.name : '', population: e.population, money: Math.round(e.money), picture, ...more };
}
function paint(canvas) {
  try {
    const [w, h] = PICTURE, c = document.createElement('canvas'), k = Math.max(w / canvas.width, h / canvas.height);
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(canvas, (w - canvas.width * k) / 2, (h - canvas.height * k) / 2, canvas.width * k, canvas.height * k);
    return c.toDataURL('image/jpeg', 0.75);
  } catch { return null; }
}
/** The canvas can only be read right after it was drawn on. */
const look = () => new Promise((go) => { wanted.push(go); setTimeout(go, 500); });

/** Puts the town away as it is this moment, all in one go: the page may be closing. → { town, what } or null, and then `state.why` */
async function put(more) {
  let text = null;
  try {
    const town = describe(more);
    text = ctx.world.saves.write();
    const what = sign();
    await store.put(town, text);
    Object.assign(state, { why: null, help: '', stuck: false });
    return { town, what };
  } catch (err) {
    state.why = !text ? 'Something in the game has gone wrong.' : err && err.name === 'QuotaExceededError' ? 'The browser has no room left for it.' : 'The browser does not let the game store anything.';
    state.help = text ? FILE : goBack();
    console.warn('[saves]', err);
    return null;
  }
}
/** What to do when the town cannot even be written down. */
const goBack = () => (state.at ? 'What was saved before is safe: load the page again to go on from there.' : 'None of it is saved yet.');
const tell = (kind, title, text, more) => ctx.events.emit('notification', { kind, title, text, ...more });

/**
 * `quiet` when the game saves by itself: then only trouble is told, and once. `leaving` when the player is on the way out.
 * Calls while a save is under way wait for that one, and then see whether anything is left to do.
 */
async function now({ quiet = false, leaving = false } = {}) {
  if (!live) return false;
  if (!quiet) touched = true;                                      // whoever asks for it wants to keep it
  while (working) { await working; if (sign() === seen) return !state.why; }
  const work = async () => {
    state.busy = true;
    await look();
    const done = await put();
    state.busy = false;
    last = performance.now();
    if (done) { state.at = done.town.savedAt; seen = done.what; warned = false; touched = true; }
    ctx.events.emit('town:saved', { at: state.at, why: state.why });
    if (done && !quiet && !leaving) tell('success', `${done.town.name} is saved`, '', { life: 2600, quiet: true });
    if (!done && !(quiet && warned)) { warned = true; tell('warning', leaving ? 'Still here: the town could not be saved' : 'The town is not being saved', `${state.why} ${state.help}`); }
    return !!done;
  };
  working = work();
  try { return await working; } finally { working = null; state.busy = false; }
}

/** The player looks away, perhaps for good: no time for a new picture, or for anything else that has to wait. */
function away(e) {
  if (!live || !alone || !touched || (e.type !== 'pagehide' && document.visibilityState !== 'hidden') || sign() === seen) return;
  const going = put();
  seen = sign();
  going.then((done) => { if (done) state.at = done.town.savedAt; else seen = ''; ctx.events.emit('town:saved', { at: state.at, why: state.why }); });
}

async function copy() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});     // somebody means to keep this
  await look();
  const done = await put({ id: store.newId(), copy: true });
  if (done) tell('success', 'A copy is put aside', `${done.town.name} on ${done.town.date}. You find it on the start screen, under your towns.`);
  else tell('warning', 'No copy was made', `${state.why} ${state.help}`);
  return !!done;
}

async function file() {
  await look();
  let town = null, blob = null;
  try { town = describe(); blob = store.toFile(town, ctx.world.saves.write()); } catch (err) {
    console.warn('[saves]', err);
    tell('warning', 'No file was made', `Something in the game has gone wrong. ${goBack()}`);
    return false;
  }
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = store.fileName(town);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

/**
 * Back to the start screen. If the town cannot be saved the player is told, and stays, unless it is to be `anyway`.
 * Until the page has really gone the town lives on, and `away` sees to whatever still happens in it.
 */
async function leave({ anyway = false } = {}) {
  if (touched && !anyway && !(await now({ leaving: true }))) { state.stuck = true; return false; }
  const url = new URL(window.location.href), quality = url.searchParams.get('quality');
  window.location.assign(url.pathname + (quality ? `?quality=${quality}` : ''));
  return true;
}
/** Load the page again under another address and go on with this town, or with the copy it was a look at. */
async function again(url) {
  const look = !touched && ctx.opened;
  if (!look && !(await now({ leaving: true }))) return false;
  store.askFor(look ? ctx.opened.info.id : info.id);
  window.location.assign(url);
  return true;
}

export function dispose() { document.removeEventListener('visibilitychange', away); window.removeEventListener('pagehide', away); }
