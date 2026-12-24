/**
 * History — undo and redo for what the player builds, paints and pulls down (`world.history`).
 *
 * The town lives on between an action and its undo: houses go up, people move in, taxes are paid. So an
 * entry is no copy of the town but the difference one action made, and undoing it puts only that back.
 * What it cost comes back too, in florins, timber and stone. Entries are undone last one first, and undoing one is itself recorded as the entry that redoes it.
 *
 * Every module that owns something the player can change hands in a keeper under its name in ORDER:
 *   look()              what is there now, as references (it runs before every action)
 *   diff(before, last)  what has changed since, or null; `last` is the previous answer while a drag goes on
 *   put(diff, entry)    put it back the way it was; may return what had to be left alone (see `ground`)
 *   settle() / after()  finish work the module would do next frame / once everything is back in place
 *
 *   run(label, action, { stroke })   do something undoable. Calls with the same `stroke` make one entry.
 *   undo() / redo()                  → the label, or null            peek() → { undo, redo } labels or null
 *
 * Events: history:changed { undo, redo, did } where did = 'undo' | 'redo' | null.
 */
import { MATERIAL_IDS, nothing, valueOf } from '../shared/materials.js';

const ORDER = ['roads', 'services', 'parks', 'farms', 'woods', 'quarries', 'zones', 'buildings', 'ground'];
// a street moves the plots, the plots their houses, then parks and fields change shape, and that moves plots again
const SETTLE = ['zones', 'buildings', 'parks', 'farms', 'woods', 'quarries', 'zones', 'buildings'];
const DEPTH = 40;
const holding = ({ stock }) => ({ ...stock });

export class History {
  constructor(world, events) {
    this.world = world;
    this.events = events;
    this.keepers = {};
    this._undo = [];
    this._redo = [];
    this._open = null;       // the entry a drag is still adding to
    this._busy = false;
    this._stamp = null;
  }

  keep(name, keeper) { this.keepers[name] = keeper; }
  peek() { const top = (a) => (a.length ? a[a.length - 1].label : null); return { undo: top(this._undo), redo: top(this._redo) }; }
  clear() { this._undo.length = this._redo.length = 0; this._open = null; this._tell(null); }

  run(label, action, { stroke = null } = {}) {
    if (this._busy) return action();
    this._trust();
    const same = stroke && this._open && this._open.stroke === stroke;
    if (!same) { this._catchUp(); this._open = { ...this._start(label), stroke }; }
    const entry = this._open, out = this._record(entry, action);
    if (!entry.kept && ORDER.some((n) => n !== 'ground' && entry.diff[n])) {
      entry.kept = true;
      this._undo.push(entry);
      if (this._undo.length > DEPTH) this._undo.shift();
      this._redo.length = 0;
      this._tell(null);
    }
    if (!stroke) this._close();
    return out;
  }

  undo() { return this._step(this._undo, this._redo, 'undo'); }
  redo() { return this._step(this._redo, this._undo, 'redo'); }

  _step(from, to, did) {
    if (this._busy) return null;
    this._trust();
    this._catchUp();
    const entry = from[from.length - 1], { economy } = this.world;
    if (!entry) return null;
    if (entry.spent < 0 && economy.money + entry.spent < 0) {
      this.events.emit('notification', { kind: 'warning', title: `Cannot ${did} that`, text: `It would cost ƒ${Math.round(-entry.spent).toLocaleString('en-US')}, more than the treasury holds.` });
      return null;
    }
    from.pop();
    const mirror = this._start(entry.label);
    let left = null;
    this._record(mirror, () => { left = this._put(entry); });
    mirror.before = null;
    to.push(mirror);
    // ground a new house still stands on waits for the day that house goes
    if (did === 'undo') this._ground(left);
    this._tell(did);
    return entry.label;
  }

  _put(entry) {
    const { economy } = this.world;
    let left = null;
    for (const n of ORDER) if (this.keepers[n] && entry.diff[n]) left = this.keepers[n].put(entry.diff[n], entry) || left;
    for (const n of ORDER) if (this.keepers[n] && this.keepers[n].after) this.keepers[n].after();
    economy.money += entry.spent;
    this._stock(entry.used);
    this.events.emit('economy:changed', economy);
    return left;
  }

  /** Timber and stone come back as well. Redoing something the yard can no longer supply buys the rest. */
  _stock(used) {
    const { economy } = this.world, { stock } = economy;
    if (!stock) return;
    const short = nothing();
    for (const m of MATERIAL_IDS) { stock[m] += used[m] || 0; if (stock[m] < 0) { short[m] = -stock[m]; stock[m] = 0; } }
    economy.money -= Math.round(valueOf(short) * (economy.perks ? economy.perks.freight : 1));
  }

  _start(label) {
    const entry = { label, spent: 0, used: nothing(), since: this.keepers.buildings ? this.keepers.buildings.nextId() : 0, before: {}, diff: {}, kept: false };
    for (const n of ORDER) if (this.keepers[n]) entry.before[n] = this.keepers[n].look();
    return entry;
  }

  /** What was just changed reaches everybody at once instead of over the next frames. */
  settle() { for (const n of SETTLE) if (this.keepers[n] && this.keepers[n].settle) this.keepers[n].settle(); }

  _record(entry, action) {
    const { economy } = this.world, money = economy.money, had = holding(economy);
    this._busy = true;
    try { return action(); } finally {
      this.settle();
      this._busy = false;
      entry.spent += money - economy.money;
      for (const m of MATERIAL_IDS) entry.used[m] += (had[m] || 0) - ((economy.stock && economy.stock[m]) || 0);
      for (const n of ORDER) if (this.keepers[n]) entry.diff[n] = this.keepers[n].diff(entry.before[n], entry.diff[n]);
      this._stamp = this._now();
    }
  }

  /** The entry is complete: let go of the town as it was before. */
  _close() {
    const open = this._open;
    if (!open) return;
    this._open = open.before = null;
    if (!open.kept) this._ground(open.diff.ground);
  }

  /** What houses built since have done to the ground belongs to the entry before: it goes when they go. */
  _catchUp() {
    this._close();
    const { ground } = this.keepers, top = this._undo[this._undo.length - 1];
    if (!ground) return;
    const diff = ground.diff(null, top && top.diff.ground);
    if (top) top.diff.ground = diff;
  }
  _ground(more) {
    const top = this._undo[this._undo.length - 1];
    if (top && more) top.diff.ground = this.keepers.ground.join(top.diff.ground, more);
  }

  _now() { const w = this.world; return `${w.roads.version}|${w.services.version}`; }
  /** Streets or public buildings that changed behind our back (a script, the demo city) make the entries worthless. */
  _trust() { if (this._stamp && this._stamp !== this._now() && (this._undo.length || this._redo.length)) this.clear(); }
  _tell(did) { this.events.emit('history:changed', { ...this.peek(), did }); }
}
