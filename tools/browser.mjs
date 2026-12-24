// Just enough of a browser for core/TownStore and modules/saves, for tests: shelves (IndexedDB), locks, and a page that can be left.
//   shelves.drop()       the browser closes them, as a phone does now and then       shelves.full = true       no room left
//   other.holds(id)      another window has this town open, until the function it returns is called
//   page.open(), page.hide(), page.close()       listeners are called the way a browser does it; a page just opened has none yet
const later = (fn) => setTimeout(fn, 0), error = (name) => Object.assign(new Error(name), { name });
const request = (result) => { const r = { result }; later(() => r.onsuccess && r.onsuccess()); return r; };

class Shelf {
  constructor(key) { this.key = key; this.rows = new Map(); }
  put(v, k) { this.rows.set(this.key ? v[this.key] : k, structuredClone(v)); return request(); }
  get(k) { return request(structuredClone(this.rows.get(k))); }
  getAll(range) { return request([...this.rows].filter(([k]) => !range || range(k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => structuredClone(v))); }
  delete(k) { for (const key of [...this.rows.keys()]) if (typeof k === 'function' ? k(key) : key === k) this.rows.delete(key); return request(); }
}
export const shelves = {
  all: null, open: [], full: false, refused: false,
  drop() { for (const db of this.open.splice(0)) db.closed = true; },
  clear() { this.drop(); this.all = null; this.full = this.refused = false; },
};
globalThis.IDBKeyRange = { bound: (a, b) => (k) => k >= a && k <= b };
globalThis.indexedDB = { open() {
  const req = {};
  later(() => {
    if (shelves.refused) { req.error = error('SecurityError'); req.onerror(); return; }
    const fresh = !shelves.all;
    shelves.all ??= {};
    const db = req.result = {
      closed: false, close() { this.closed = true; }, createObjectStore: (n, { keyPath } = {}) => { shelves.all[n] = new Shelf(keyPath); },
      transaction() {
        if (db.closed) throw error('InvalidStateError');
        const before = new Map(Object.entries(shelves.all).map(([n, s]) => [n, new Map(s.rows)])), t = { error: null, objectStore: (n) => shelves.all[n], commit() {} };
        later(() => {
          if (!shelves.full || !t.oncomplete) { if (t.oncomplete) t.oncomplete(); return; }
          for (const [n, rows] of before) shelves.all[n].rows = rows;
          t.error = error('QuotaExceededError');
          t.onabort();
        });
        return t;
      },
    };
    shelves.open.push(db);
    if (fresh) req.onupgradeneeded();
    req.onsuccess();
  });
  return req;
} };

const held = new Map();
const lock = (name) => { let free; held.set(name, new Promise((go) => { free = () => { held.delete(name); go(); }; })); return free; };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { async request(name, { signal }, fn) {
  while (held.has(name)) await Promise.race([held.get(name), new Promise((_, no) => signal.addEventListener('abort', () => no(error('AbortError'))))]);
  lock(name);
  return fn({ name });
} } } });
export const other = { holds: (id) => lock(`pirate-cities.${id}`) };

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const target = (more) => ({ on: {}, addEventListener(n, fn) { (this.on[n] ??= []).push(fn); }, removeEventListener() {}, call(type) { for (const fn of this.on[type] || []) fn({ type }); }, ...more });
const doc = target({ visibilityState: 'visible', createElement: () => ({ getContext: () => null }) }), win = target({ went: null, location: { href: 'http://game/', assign(url) { win.went = url; } } });
globalThis.sessionStorage = store();
globalThis.document = doc;
globalThis.window = win;
export const page = {
  win,
  open() { doc.on = {}; win.on = {}; win.went = null; doc.visibilityState = 'visible'; },
  hide() { doc.visibilityState = 'hidden'; doc.call('visibilitychange'); },
  close() { win.call('pagehide'); doc.visibilityState = 'hidden'; doc.call('visibilitychange'); },
};
