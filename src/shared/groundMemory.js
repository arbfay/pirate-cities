/**
 * What work has done to the ground, and stays there when whoever did it leaves: how worn a field's soil is, how much
 * of a wood is left, how much of a vein. Kept on a coarse grid of squares, without knowing what is remembered.
 *
 *   keep(region, value, at)          leave a value in the ground at game hour `at`
 *   read(region, fn, untouched)      the average of fn(value, at) over the region; `untouched` where nothing is known
 *   at(x, z)                         → { value, at } | null
 *   forget(region)                   somebody works there now and knows better
 *   save() / load(list)              for saved towns
 */
const STEP = 4;                  // metres a square

export class GroundMemory {
  constructor(world) { this.world = world; this.known = new Map(); }
  get size() { return this.known.size; }
  _n() { return Math.ceil(2 * this.world.half / STEP) + 1; }

  /** Every square a region covers, with how many of its samples lie in it (a square comes up once per row of samples). */
  _each({ cells, window: win }, fn) {
    const n = this._n();
    let last = -1, count = 0;
    for (const c of cells) {
      const i = c % win.N, k = Math.round((c - i) / win.N / STEP) * n + Math.round(i / STEP);
      if (k === last) { count++; continue; }
      if (count) fn(last, count);
      last = k; count = 1;
    }
    if (count) fn(last, count);
  }
  save() { return [...this.known].map(([k, { value, at }]) => [k, value, at]); }
  load(list) { this.known = new Map(list.map(([k, value, at]) => [k, { value, at }])); }
  keep(region, value, at) { this._each(region, (k) => this.known.set(k, { value, at })); }
  forget(region) { if (this.known.size) this._each(region, (k) => this.known.delete(k)); }
  read(region, fn, untouched) {
    if (!this.known.size) return untouched;
    let sum = 0, all = 0;
    this._each(region, (k, n) => { const w = this.known.get(k); all += n; sum += n * (w ? fn(w.value, w.at) : untouched); });
    return all ? sum / all : untouched;
  }
  at(x, z) {
    if (!this.known.size) return null;
    const { half } = this.world;
    return this.known.get(Math.round(Math.round(z + half) / STEP) * this._n() + Math.round(Math.round(x + half) / STEP)) || null;
  }
}
