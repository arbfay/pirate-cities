/**
 * Save — a whole town as text, and back again (`world.saves`).
 *
 * A saved town holds what people have made of the map its seed gives, not how they came to it: opening one plays nothing
 * back. Every module that owns something keeps its own part, under its name in ORDER:
 *   save()          what it cannot work out again, as plain data (numbers, words, lists; long lists see shared/pack.js)
 *   load(part)      take it over in a fresh world of the same seed. Whatever comes earlier in ORDER is there already
 *   finish(part)    once everything stands (optional): what the others have disturbed on the way
 *   start(part)     the player sees the town (optional): let it run on
 *
 *   write()         → text       await read(text)      start()        keep(name, part)
 *
 * What a part holds may change with the game, but towns people have saved must open for good. Whoever changes what an old
 * part means raises VERSION and adds to UPDATES how a town of the version before becomes one of the new. The same goes for the
 * shape of the maps: a town is only at home on the map it was built on (terrain/saved.js refuses any other).
 */
export const VERSION = 1;
/** version → (town) => the same town as the next version writes it */
const UPDATES = {};

const ORDER = ['ground', 'roads', 'services', 'parks', 'farms', 'woods', 'quarries', 'zones', 'buildings', 'harbour', 'simulation', 'messages', 'view'];

/** Why a town cannot be opened, in words for the player; null if it can. */
export function trouble(town) {
  if (!town || typeof town !== 'object' || !Number.isInteger(town.version) || !town.parts) return 'This is not a saved town.';
  return town.version > VERSION ? 'It was saved by a newer version of the game. Reload the page and try again.' : null;
}

/** The player is told `message`; any other error on the way is the game's own business. */
export class Unopened extends Error {}

export class Saves {
  constructor(world, events) {
    this.world = world;
    this.events = events;
    this.parts = {};
    this._opened = null;
  }
  keep(name, part) { this.parts[name] = part; }

  write() {
    const { world, parts } = this, { history, landing, seed, size, env } = world;
    if (history) history.settle();
    const town = { version: VERSION, seed, size, landing, weather: env.weather, parts: {} };
    for (const n of ORDER) if (parts[n]) town.parts[n] = parts[n].save();
    return JSON.stringify(town);
  }

  /** Throws when the town cannot be opened; the world is then of no use any more. */
  read(text) {
    let town = typeof text === 'string' ? JSON.parse(text) : text;
    const why = trouble(town);
    if (why) throw new Unopened(why);
    while (town.version < VERSION) town = UPDATES[town.version](town);
    // a town without its fields, because their module is out of order today, would soon be saved that way
    if (Object.keys(town.parts).some((n) => !this.parts[n])) throw new Unopened('Part of the game did not start. Reload the page and try again.');
    const { world, events } = this, unmute = events.mute(['notification', 'audio:sfx']);
    try {
      world.landing = town.landing;
      for (const step of ['load', 'finish']) for (const n of ORDER) if (this.parts[n] && this.parts[n][step] && town.parts[n]) this.parts[n][step](town.parts[n]);
      world.env.weather = town.weather;
      events.emit('weather:set', town.weather);
    } finally { unmute(); }
    if (world.history) world.history.clear();
    this._opened = town;
  }

  start() {
    const town = this._opened;
    this._opened = null;
    if (town) for (const n of ORDER) if (this.parts[n] && this.parts[n].start && town.parts[n]) this.parts[n].start(town.parts[n]);
  }
}
