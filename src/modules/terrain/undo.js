/**
 * Undo for the ground (see core/History): its height, its trees and where undergrowth may grow.
 *
 * Not only the player shapes the ground: a house levels its plot when it goes up. So the keeper remembers
 * the ground as it last saw it, and whatever has changed since is entered in the entry on top, first value
 * wins. Undoing puts all of that back except round houses that were built later and are still there; those
 * samples are handed back, to wait in the entry below.
 */
import { edgeDistance, inPoly, polyBounds, rectPoly } from '../../shared/plots.js';

const TILE = 32;            // samples per side of the patches handed to the mesh
const REACH = { h: 5, t: 1.5, m: 3 };   // metres round a house where its own ground, trees and undergrowth stay

/** Heights changed one by one, handed to the mesh in patches: `add` every sample, then `done`. */
export function patches(hm, changed) {
  const tiles = new Map(), at = (i) => i * hm.spacing - hm.half;
  return {
    add(k) {
      const i = k % hm.N, j = (k - i) / hm.N, id = Math.floor(j / TILE) * 1000 + Math.floor(i / TILE), t = tiles.get(id);
      if (!t) tiles.set(id, { i0: i, i1: i, j0: j, j1: j });
      else { t.i0 = Math.min(t.i0, i); t.i1 = Math.max(t.i1, i); t.j0 = Math.min(t.j0, j); t.j1 = Math.max(t.j1, j); }
    },
    done() { hm.version++; for (const t of tiles.values()) changed(t, at(t.i0), at(t.j0), at(t.i1), at(t.j1)); },
  };
}

export function groundKeeper({ world, hm, vegetation, changed }) {
  const { trees, clearMask: mask, maskN, maskCell, half } = vegetation;
  let seen = null;
  const place = {
    h: (k) => [(k % hm.N) * hm.spacing - hm.half, Math.floor(k / hm.N) * hm.spacing - hm.half],
    t: (i) => [trees[i].x, trees[i].z],
    m: (k) => [((k % maskN) + 0.5) * maskCell - half, (Math.floor(k / maskN) + 0.5) * maskCell - half],
  };
  const compare = (now, old, into, n) => { for (let k = 0; k < n; k++) { const v = now(k); if (v !== old[k]) { if (!into.has(k)) into.set(k, old[k]); old[k] = v; } } };

  return {
    look: () => null,
    diff(_before, last) {
      if (!seen) {
        seen = { h: Float32Array.from(hm.data), t: Uint8Array.from(trees, (t) => t.alive), m: Uint8Array.from(mask), version: hm.version };
        return last || null;
      }
      const out = last || { h: new Map(), t: new Map(), m: new Map() };
      if (hm.version !== seen.version) compare((k) => hm.data[k], seen.h, out.h, hm.data.length);
      seen.version = hm.version;
      compare((i) => trees[i].alive, seen.t, out.t, trees.length);
      compare((k) => mask[k], seen.m, out.m, mask.length);
      return out.h.size + out.t.size + out.m.size ? out : null;
    },
    put(diff, { since }) {
      const houses = world.buildings.list.filter((b) => b.id >= since).map((b) => { const poly = rectPoly(b.x, b.z, b.w, b.d, b.yaw); return { poly, box: polyBounds(poly, 6) }; });
      const lived = (x, z, reach) => houses.some(({ poly, box: b }) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && (inPoly(poly, x, z) || edgeDistance(poly, x, z) < reach));
      const left = { h: new Map(), t: new Map(), m: new Map() }, moved = patches(hm, changed);
      for (const what of ['h', 't', 'm']) for (const [k, v] of diff[what]) {
        const [x, z] = place[what](k);
        if (lived(x, z, REACH[what])) { left[what].set(k, v); continue; }
        if (what === 't') trees[k].alive = v;
        else if (what === 'm') mask[k] = v;
        else { hm.data[k] = v; moved.add(k); }
      }
      moved.done();
      vegetation._forceUpdate = vegetation._undergrowthDirty = true;
      return left;
    },
    /** Both together; where they disagree the first one knows the older ground. */
    join(first, second) {
      if (!first || !second) return first || second;
      for (const what of ['h', 't', 'm']) for (const [k, v] of second[what]) if (!first[what].has(k)) first[what].set(k, v);
      return first;
    },
  };
}
