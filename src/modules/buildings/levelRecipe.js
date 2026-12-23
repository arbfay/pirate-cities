/**
 * How much a building holds, kept free of rendering so it can be tested headless. A plot is worth so many
 * people per cell (shared/zoneCatalog.js), a little more or less from one house to the next, and more with
 * every level, so improving a house never puts anybody out on the street.
 */
import { makeRng, hash2 } from '../../shared/random.js';
import { capacityOf, isHome } from '../../shared/zoneCatalog.js';

/** → { residents, jobs, rise }: `rise` 0..1 is how far up its range of storeys this level builds. */
export function recipeFor(b, site) {
  const luck = 0.88 + 0.24 * makeRng(hash2(b.seed | 0, 4177))();      // the same at every level
  const n = capacityOf(b.type, (site.w * site.d / 64) * luck, b.level), home = isHome(b.type);
  return { residents: home ? n : 0, jobs: home ? 0 : n, rise: (Math.max(1, Math.min(5, b.level || 1)) - 1) / 4 };
}
