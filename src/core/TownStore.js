/**
 * TownStore — the towns saved in this browser (IndexedDB), and saved towns as files.
 *
 * Two shelves, so that the start screen need not read whole towns to list them: what there is to say about a town, and its text
 * (core/Save). A town the game saves by itself keeps one place, a copy the player asked for never changes again.
 *
 *   Info = { id, copy, name, seed, demo, savedAt, date, rank, population, money, picture }
 *   list() → [Info…] newest first       open(id) → Saved | null       put(info, text)       remove(id)
 *   claim(id) → is it this page's own from now on? A town belongs to the one page that has it open
 *   toFile(info, text) → Blob           fromFile(file) → { info, text }      fileName(info)
 *   askFor(id) / asked()                the town to open once the page has loaded again → Saved | null
 *   Saved = { info, text, taken, file } `taken`: another page has it open; `file`: it comes from a file, nobody keeps it here yet
 *   excuse(why) / excused()             what the start screen should tell the player
 */
import { trouble } from './Save.js';

const NAME = 'pirate-cities', LIST = 'towns', TEXT = 'texts', ASKED = 'pirate-cities.open', WHY = 'pirate-cities.why', GAME = 'Pirate Cities';
let opening = null;

/** A town is cut in pieces: anything longer than 64 kB a browser only fetches from the page later on, when it may be gone (see `change`). */
const PIECE = 30000;
const pieces = (id) => IDBKeyRange.bound(`${id}/`, `${id}/~`), piece = (id, n) => `${id}/${String(n).padStart(5, '0')}`;

const done = (req) => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
function database() {
  if (!opening) {
    opening = new Promise((ok, no) => {
      const req = indexedDB.open(NAME, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(LIST, { keyPath: 'id' }); req.result.createObjectStore(TEXT); };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); opening = null; };
        db.onclose = () => { opening = null; };
        ok(db);
      };
      req.onerror = () => no(req.error);
    });
    opening.catch(() => { opening = null; });
  }
  return opening;
}
/**
 * A browser may drop the shelves while the game goes on, a phone does when it has had other things to do. Then they are opened once
 * more; only a full disk stays full.
 */
async function using(act) {
  try { return await act(await database()); } catch (err) {
    if (err && err.name === 'QuotaExceededError') throw err;
    opening = null;
    return act(await database());
  }
}
/**
 * Runs `act(list, texts)` as one step: either both shelves change or neither does. It is committed at once, because the last
 * save of all is made while the page is being closed: a browser drops what still waits for an answer from a page that is gone.
 */
const change = (act) => using((db) => {
  const t = db.transaction([LIST, TEXT], 'readwrite');
  act(t.objectStore(LIST), t.objectStore(TEXT));
  if (t.commit) t.commit();
  return new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = () => no(t.error || new Error('The browser refused.')); });     // it says why only once it is over
});

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
/** Before the first save, so that a page that is being closed need not wait for the shelves to open. */
export const ready = () => database().then(() => true, () => false);
export const list = async () => (await using((db) => done(db.transaction(LIST).objectStore(LIST).getAll()))).sort((a, b) => b.savedAt - a.savedAt);
/** Both shelves at one moment: → { info, text } | null */
export async function read(id) {
  const [info, parts] = await using((db) => { const t = db.transaction([LIST, TEXT]); return Promise.all([done(t.objectStore(LIST).get(id)), done(t.objectStore(TEXT).getAll(pieces(id)))]); });
  return info && parts.length ? { info, text: parts.join('') } : null;
}
export const put = (info, townText) => change((infos, texts) => {
  infos.put(info);
  texts.delete(pieces(info.id));
  for (let n = 0; n * PIECE < townText.length; n++) texts.put(townText.slice(n * PIECE, (n + 1) * PIECE), piece(info.id, n));
});
export const remove = (id) => change((infos, texts) => { infos.delete(id); texts.delete(pieces(id)); });

// ------------------------------------------------------------------ whose town it is
/** How long to wait for a page that is just going, as this one does before it loads again [ms]. */
const PATIENCE = 1500;
const mine = new Set();
export function claim(id) {
  if (mine.has(id) || !navigator.locks) return Promise.resolve(true);
  return new Promise((ok) => {
    const give = new AbortController(), wait = setTimeout(() => give.abort(), PATIENCE);
    navigator.locks.request(`pirate-cities.${id}`, { signal: give.signal }, () => { clearTimeout(wait); mine.add(id); ok(true); return new Promise(() => {}); })      // held until the page goes
      .catch((err) => ok(err.name !== 'AbortError'));
  });
}
/** To go on with a town. It is claimed before it is read: whoever has it open may save it once more on the way out. */
export async function open(id) {
  const first = await read(id);
  if (!first || first.info.copy) return first;
  const taken = !(await claim(id)), now = await read(id);
  return now && { ...now, taken };
}

// ------------------------------------------------------------------ files
export const toFile = (info, townText) => new Blob([`{"game":${JSON.stringify(GAME)},"info":${JSON.stringify(info)},"town":${townText}}`], { type: 'application/json' });
export const fileName = ({ name, date }) => `${`${name} ${date}`.replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim() || 'Town'}.json`;
/** Somebody else may have written the file: what is shown of it has to be what it says it is. */
export async function fromFile(file) {
  let data = null;
  if (file.size < 5e7) try { data = JSON.parse(await file.text()); } catch { /* no saved town, whatever it is */ }
  const why = !data || data.game !== GAME ? 'This file is not a town saved by the game.' : trouble(data.town);
  if (why) throw new Error(why);
  const { town } = data, i = data.info || {}, words = (v, or) => (typeof v === 'string' && v ? v.slice(0, 60) : or), number = (v) => (Number.isFinite(v) ? v : 0);
  const picture = typeof i.picture === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(i.picture) ? i.picture : null;
  return { file: true, text: JSON.stringify(town), info: { id: newId(), copy: false, name: words(i.name, 'A town'), seed: number(town.seed), demo: !!i.demo, savedAt: number(i.savedAt), date: words(i.date, ''), rank: words(i.rank, ''), population: number(i.population), money: number(i.money), picture } };
}

// ------------------------------------------------------------------ across a reload of the page
const note = (key, value) => { try { if (value == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch { /* private mode */ } };
const take = (key) => { try { const v = sessionStorage.getItem(key); sessionStorage.removeItem(key); return v; } catch { return null; } };
export const askFor = (id) => note(ASKED, id);
export async function asked() {
  const id = take(ASKED);
  return id ? open(id) : null;
}
export const excuse = (why) => note(WHY, why);
export const excused = () => take(WHY);
