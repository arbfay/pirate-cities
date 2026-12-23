/**
 * Coast — how far any spot is from open water (`world.coast`). Open water is the sea and whatever a boat can
 * reach from it: a flood fill from the edge of the map, so a pond in the middle of town does not count.
 *
 * Worked out once per terrain, on the 8 m zoning grid. A street or a plot may nibble at the shore afterwards;
 * that does not turn a harbour into a hillside.
 */
const CELL = 8;
/** How far from the water a plot may end and still be waterfront. */
export const QUAY_REACH = 60;

export class Coast {
  constructor(world) { this.world = world; this._d = null; this._n = 0; this._terrain = null; }

  /** Metres to open water; 0 in it, Infinity where there is none. */
  distance(x, z) {
    const d = this._distances(), n = this._n, i = Math.floor((x + this.world.half) / CELL), j = Math.floor((z + this.world.half) / CELL);
    return i < 0 || j < 0 || i >= n || j >= n ? Infinity : d[j * n + i];
  }
  isQuay(x, z) { return this.distance(x, z) <= QUAY_REACH; }
  /** The land has been made anew. */
  reset() { this._d = null; }

  _distances() {
    const { terrain, half, size } = this.world;
    if (this._d && this._terrain === terrain.isWater) return this._d;
    const n = this._n = Math.ceil(size / CELL), d = this._d = new Float32Array(n * n).fill(Infinity), open = [];
    this._terrain = terrain.isWater;
    const wet = (i, j) => terrain.isWater(-half + (i + 0.5) * CELL, -half + (j + 0.5) * CELL);
    const visit = (i, j) => { const k = j * n + i; if (d[k] !== 0 && wet(i, j)) { d[k] = 0; open.push(k); } };
    for (let i = 0; i < n; i++) { visit(i, 0); visit(i, n - 1); visit(0, i); visit(n - 1, i); }
    while (open.length) {
      const k = open.pop(), i = k % n, j = (k - i) / n;
      if (i > 0) visit(i - 1, j); if (i < n - 1) visit(i + 1, j); if (j > 0) visit(i, j - 1); if (j < n - 1) visit(i, j + 1);
    }
    // two sweeps of a chamfer transform: within a few per cent of the true distance
    const a = CELL, b = CELL * Math.SQRT2, relax = (k, i, j, di, dj, w) => { const p = i + di, q = j + dj; if (p >= 0 && q >= 0 && p < n && q < n) d[k] = Math.min(d[k], d[q * n + p] + w); };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = j * n + i; relax(k, i, j, -1, 0, a); relax(k, i, j, 0, -1, a); relax(k, i, j, -1, -1, b); relax(k, i, j, 1, -1, b); }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) { const k = j * n + i; relax(k, i, j, 1, 0, a); relax(k, i, j, 0, 1, a); relax(k, i, j, 1, 1, b); relax(k, i, j, -1, 1, b); }
    return d;
  }
}
