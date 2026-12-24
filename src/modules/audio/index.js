/**
 * audio — a handful of short sounds for the moments that matter (sounds.js), and silence in between. There is no music and no
 * background: nothing plays unless something has just happened, and the browser's sound engine sleeps until then.
 *
 *   built, a street laid, pulled down, not possible here      `audio:play` from the tools (place, road, bulldoze, error)
 *   a ship drops anchor                                       `audio:play` from the harbour (bell for the Crown, cannon for pirates)
 *   a bargain, a house improved, a new rank                   `audio:play` from the rewards (coins, improved, rank), with what is
 *                                                             to be seen of it
 *
 *   world.audio.api = { play(name), sounds, muted }           `muted` is remembered in this browser
 */
import { Kit, SOUNDS } from './sounds.js';

export const name = 'audio';

const LOUD = 0.32, KEY = 'pirate-cities.muted';
/** Seconds before the same sound may be heard again: many houses are improved at once. */
const REST = { improved: 4, rank: 6, error: 0.25, coins: 0.3 };
let ctx = null, kit = null, world = null, allowed = false, muted = false, until = 0, nap = 0, last = {}, offs = [];

export async function init({ world: w, events }) {
  world = w;
  try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
  world.audio = { api: { play, sounds: Object.keys(SOUNDS), get muted() { return muted; }, set muted(on) { muted = !!on; try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* idem */ } } } };
  // a browser lets a page make itself heard once somebody has touched it
  const touched = () => { allowed = true; for (const t of ['pointerdown', 'keydown']) window.removeEventListener(t, touched, true); };
  for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, touched, true);
  offs = [touched];
  let ready = false;
  const on = (event, fn) => offs.push(events.on(event, (...p) => { if (ready) fn(...p); }));
  events.on('game:ready', () => { ready = true; });             // a town that is being built or opened makes no noise
  on('audio:play', play);
}

/** `score`: what a sound may want to know, such as when the fireworks burst. → whether it is heard */
export function play(sound, score) {
  const recipe = Object.hasOwn(SOUNDS, sound) && SOUNDS[sound], now = performance.now() / 1000;
  if (!recipe || muted || !allowed || document.hidden || now - (last[sound] ?? -9) < (REST[sound] || 0.1)) return false;
  last[sound] = now;
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const out = ctx.createGain(), limit = ctx.createDynamicsCompressor();
      out.gain.value = LOUD;
      out.connect(limit); limit.connect(ctx.destination);
      kit = new Kit(ctx, out);
    }
    if (ctx.state === 'suspended') ctx.resume();
    until = Math.max(until, recipe(kit, ctx.currentTime + 0.01, score));
    clearTimeout(nap);
    nap = setTimeout(() => ctx.suspend(), (until - ctx.currentTime) * 1000 + 300);
  } catch (err) { console.debug('[audio]', err); return false; }        // a town without sound is still a town
  return true;
}

export function dispose() {
  for (const off of offs) off();
  offs = [];
  clearTimeout(nap);
  if (ctx) ctx.close();
  ctx = kit = null;
  until = 0; last = {}; allowed = false;
  if (world) world.audio = { api: null };
}
