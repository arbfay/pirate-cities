/**
 * The ground of a saved town (see core/Save): what people have changed about the map its seed gives.
 *
 * Only the samples that were levelled, dug or cut are kept, as the heights they have now, and where the land is drawn finer for it. Trees are counted off in the order
 * they are planted in, which holds as long as the same trees are planted: another graphics setting plants more or fewer of
 * them. Then the ground that was cleared decides which ones are gone.
 */
import { pack, packMask, packRuns, unpack, unpackMask, unpackRuns } from '../../shared/pack.js';
import { Unopened } from '../../core/Save.js';
import { patches } from './undo.js';

const COARSE = 64, SAME_MAP = 0.5;      // samples between the heights that identify a map, and how far they may be out

export function savedGround({ world, hm, vegetation, chunks, changed }) {
  const { trees, clearMask } = vegetation, fresh = Float32Array.from(hm.data);
  const outline = () => { const out = []; for (let j = 0; j < hm.N; j += COARSE) for (let i = 0; i < hm.N; i += COARSE) out.push(fresh[j * hm.N + i]); return Float32Array.from(out); };
  const where = (list, test) => { const at = []; for (let k = 0; k < list.length; k++) if (test(list[k], k)) at.push(k); return at; };

  return {
    save() {
      const dug = where(hm.data, (h, k) => h !== fresh[k]), cut = where(trees, (t) => t.size !== 1);
      return {
        map: pack(outline()), at: packRuns(dug), heights: pack(Float32Array.from(dug, (k) => hm.data[k])), cleared: packMask(clearMask), fine: where(chunks, (c) => c.fine),
        trees: { mark: vegetation.mark, gone: packRuns(where(trees, (t) => !t.alive)), cut: packRuns(cut), size: pack(Float32Array.from(cut, (i) => trees[i].size)) },
      };
    },
    load({ map, at, heights, fine = [] }) {
      const was = unpack(map, Float32Array), now = outline();
      if (was.length !== now.length || was.some((h, k) => Math.abs(h - now[k]) > SAME_MAP)) throw new Unopened('The map it was built on has changed since.');
      world.coast.distance(0, 0);                                  // open water is where it was before anybody built (core/Coast)
      const h = unpack(heights, Float32Array), moved = patches(hm, changed);
      unpackRuns(at).forEach((k, n) => { hm.data[k] = h[n]; moved.add(k); });
      moved.done();
      for (const k of fine) if (chunks[k]) chunks[k].fine = true;
    },
    /** Once everything stands again: putting it there has cleared ground of its own accord. */
    finish({ cleared, trees: { mark, gone, cut, size } }) {
      unpackMask(cleared, clearMask);
      if (mark === vegetation.mark) {
        const s = unpack(size, Float32Array);
        for (const t of trees) { t.alive = 1; t.size = 1; }
        for (const i of unpackRuns(gone)) trees[i].alive = 0;
        unpackRuns(cut).forEach((i, n) => { trees[i].size = s[n]; });
      } else for (const t of trees) if (!t.horizon) t.alive = vegetation.isCleared(t.x, t.z) ? 0 : 1;
      vegetation._forceUpdate = vegetation._undergrowthDirty = true;
    },
  };
}
