/**
 * saves — keeps the player's town (`world.saves.api`).
 *
 * The game saves by itself: every EVERY seconds if anything has happened (a new town after FIRST), when the player looks away
 * from the page, and before it is loaded again. A town has one place for that, always up to date. `copy()` puts one beside it that
 * stays as it is; going on from a copy starts a place of its own. Nothing is saved unasked before the player has done something, so
 * a look at the demo port leaves no trace.
 *
 *   now({ quiet }) → true or false      copy()      file()      leave() to the start screen      again(url) the page anew, same town
 *   state → { at, busy, why }           `why` it is not being saved, in words
 *
 * Events: town:saved { at, why }.
 */
import * as store from '../../core/TownStore.js';
import { fmtDate } from '../ui/dom.js';

export const name = 'saves';

const EVERY = 120, FIRST = 20, PICTURE = [320, 180];
let ctx = null, info = null, touched = false, seen = '', calls = 0, timer = 0, picture = null, wanted = [], warned = false, working = null, live = false;
const state = { at: 0, busy: false, why: null };

export async function init(c) {
  ctx = c;
  const { world, events, engine, cameraController, opened } = ctx;
  info = opened ? { ...opened, copy: false, id: opened.copy ? store.newId() : opened.id } : { id: store.newId(), copy: false, demo: ctx.config.demo };
  picture = info.picture || null;
  if (opened && !opened.copy) state.at = opened.savedAt;
  touched = !!opened;
  store.ready();
  Object.assign(world.saves, { api: { now, copy, file, leave, again, state } });
  world.saves.keep('view', {
    save: () => { const { target: { x, y, z }, distance, yaw, pitch } = cameraController.getView(), game = window.__game; return { at: { target: { x, y, z }, distance, yaw, pitch }, presets: info.demo && game ? game.presets : null }; },
    load: ({ at, presets }) => { cameraController.setView(at, true); if (presets && window.__game) Object.assign(window.__game.presets, presets); },
  });
  events.on('history:changed', (p) => { if (p.undo || p.did) touched = true; });
  events.on('city:renamed', () => { touched = true; });
  events.on('trade:changed', () => { calls++; });
  events.on('game:ready', () => { live = true; hold(); });
  engine.onAfterRender(() => { if (wanted.length && engine.renderEnabled) { picture = paint(engine.renderer.domElement) || picture; for (const go of wanted.splice(0)) go(); } });
  document.addEventListener('visibilitychange', away);
  window.addEventListener('pagehide', away);
  // back again through the browser's history, just as it was: by now the town may have gone on somewhere else
  window.addEventListener('pageshow', (e) => { if (e.persisted) window.location.reload(); });
}

/** Nobody else may write over this town: if it is open in another tab as well, this one goes on beside it. */
function hold() {
  if (!navigator.locks) return;
  navigator.locks.request(`pirate-cities.${info.id}`, { ifAvailable: true }, (lock) => {
    if (lock) return new Promise(() => {});                        // held until the page goes
    info.id = store.newId(); state.at = 0;
    ctx.events.emit('notification', { kind: 'info', title: 'Open in two places', text: 'This town is open in another tab as well. From here on they are two towns, each saved on its own.' });
    return hold();
  }).catch(() => {});
}

export function update(dt) {
  timer += dt;
  if (!live || timer < (state.at ? EVERY : FIRST) || ctx.input.drag) return;
  timer = 0;
  if (touched && sign() !== seen) now({ quiet: true });
}

/** Changes whenever there is something new to save. */
function sign() {
  const { world: w } = ctx, e = w.economy;
  return [calls, w.time.elapsedGameSeconds, w.time.hour, w.env.weather, e.money, e.cityName, w.roads.version, w.zones.version, w.services.version, w.parks.version, w.farms.version, w.woods.version, w.quarries.version, Object.values(e.taxRate)].join('|');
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

async function put(town, text) {
  try { await store.put(town, text); state.why = null; } catch (err) {
    state.why = err && err.name === 'QuotaExceededError' ? 'The browser has no room left for it.' : 'The browser does not let the game store anything.';
    console.warn('[saves]', err);
  }
  return !state.why;
}

/** Calls while a save is under way wait for that one, and then see whether anything is left to do. */
async function now({ quiet = false } = {}) {
  if (!live) return false;
  while (working) { await working; if (sign() === seen) return !state.why; }
  const work = async () => {
    state.busy = true;
    await look();
    const town = describe(), text = ctx.world.saves.write(), what = sign(), ok = await put(town, text);
    state.busy = false;
    if (ok) { state.at = town.savedAt; seen = what; warned = false; touched = true; timer = 0; }
    ctx.events.emit('town:saved', { at: state.at, why: state.why });
    if (ok && !quiet) ctx.events.emit('notification', { kind: 'success', title: `${town.name} is saved`, life: 2600, quiet: true });
    if (!ok && (!quiet || !warned)) { warned = true; ctx.events.emit('notification', { kind: 'warning', title: 'The town is not being saved', text: `${state.why} You can still save it to a file, from the settings.` }); }
    return ok;
  };
  working = work();
  try { return await working; } finally { working = null; state.busy = false; }
}

/** The player looks away, perhaps for good: no time for a new picture, or for anything else that has to wait. */
function away() {
  if (!live || !touched || document.visibilityState !== 'hidden' || sign() === seen) return;
  const town = describe(), text = ctx.world.saves.write();
  seen = sign();
  put(town, text).then((ok) => { if (ok) state.at = town.savedAt; else seen = ''; ctx.events.emit('town:saved', { at: state.at, why: state.why }); });
}

async function copy() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});     // somebody means to keep this
  await look();
  const town = describe({ id: store.newId(), copy: true }), ok = await put(town, ctx.world.saves.write());
  ctx.events.emit('notification', ok ? { kind: 'success', title: 'A copy is put aside', text: `${town.name} on ${town.date}. You find it on the start screen, under your towns.` } : { kind: 'warning', title: 'No copy was made', text: state.why });
  return ok;
}

async function file() {
  await look();
  const town = describe(), a = document.createElement('a'), url = URL.createObjectURL(store.toFile(town, ctx.world.saves.write()));
  a.href = url; a.download = store.fileName(town);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Back to the start screen. If the town could not be saved the player has been told, and stays. */
async function leave() {
  if (touched && !(await now({ quiet: true }))) return false;
  const url = new URL(window.location.href), quality = url.searchParams.get('quality');
  live = false;
  window.location.assign(url.pathname + (quality ? `?quality=${quality}` : ''));
  return true;
}
/** Load the page again under another address and go on with this town. */
async function again(url) {
  if (await now({ quiet: true })) { store.askFor(info.id); live = false; window.location.assign(url); return true; }
  return false;
}

export function dispose() { document.removeEventListener('visibilitychange', away); window.removeEventListener('pagehide', away); }
