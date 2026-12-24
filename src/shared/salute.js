/**
 * What happens when a town reaches a new rank, in seconds from the moment it does: three guns, then fireworks, more of them the
 * higher the rank. The sound (audio/sounds.js) and the sight (rewards) both go by this, so that a bang and its flash are one.
 */
export const GUNS = [1.3, 2.2, 3.1];
/** Never more than three bright things in any one second: some people cannot stand it. */
const SKY = [1.8, 2.6, 3.4, 4.0, 4.6, 5.2, 5.8, 6.4, 7.0];
/** When the fireworks burst for the `rank`th rank (0 is the first). `calm`: half as many, with time to breathe. */
export function shells(rank = 0, calm = false) {
  const list = SKY.slice(0, Math.min(SKY.length, 4 + Math.max(0, rank)));
  return calm ? list.filter((_, i) => i % 2 === 0) : list;
}
/** When it is over. */
export const over = (rank = 0) => shells(rank).at(-1) + 2.6;
