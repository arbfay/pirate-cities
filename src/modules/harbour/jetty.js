/** What stands in the water: timber jetties stacked with cargo, and the wreck on the bar. Both are laid with a Kit (gfx.js). */

/** What the reef left of a wooden ship: keel, stem, stern post, most of the ribs and a mast. */
export function wreck(k, v, { length, beam, height, ry, rgb }) {
  const c = Math.cos(ry), s = Math.sin(ry), n = Math.round(length / 1.7);
  const P = (a, y, b) => [a * c + b * s, v + y, b * c - a * s];
  k.beam(P(-length / 2, 0, 0), P(length / 2, 0, 0), 0.6, { rgb });
  k.beam(P(length / 2, 0, 0), P(length / 2 + 2.6, height * 1.15, 0), 0.5, { rgb });
  k.beam(P(-length / 2, 0, 0), P(-length / 2 - 1.1, height * 1.2, 0), 0.5, { rgb });
  for (let i = 1; i < n; i++) {
    const t = i / n, a = (t - 0.5) * length, B = beam / 2 * Math.pow(Math.sin(Math.PI * Math.min(0.94, t * 0.9 + 0.06)), 0.55);
    const gone = 0.75 * (0.5 + 0.5 * Math.sin(i * 5.1));
    for (const side of [-1, 1]) {
      let q = P(a, 0, 0);
      for (let j = 1; j <= 5; j++) {
        const f = j / 5;
        if (f > 1 - gone * (side > 0 ? 1 : 0.55)) break;
        const r = P(a, height * Math.pow(f, 1.6), side * B * Math.sin(f * 1.75) / Math.sin(1.75));
        k.beam(q, r, 0.34 - 0.03 * j, { rgb });
        q = r;
      }
    }
  }
  k.beam([-3, v + 0.2, 1], [3.5, 7.5, -4], 0.6, { round: true, rgb }).beam([-0.5, 3.6, -5.5], [2.6, 4.6, 1.8], 0.26, { round: true, rgb });
}

/** Boards on piles, running out along local +w from the beach, with a head to lie alongside. `deep(u, w)` is the water there, in metres. */
export function jetty(k, length, { head = 13, crane = false, deep = () => 9 } = {}) {
  const deck = 1.55, wide = 4.2, board = 0.46;
  for (let i = 0, w = 0; w < length; i++, w += board) {
    k.board(Math.sin(i * 12.9) * 0.09, deck - 0.1 + Math.sin(i * 4.1) * 0.012, w, wide + Math.sin(i * 7.7) * 0.22, 0.1, board - 0.05, [0.9 + 0.16 * Math.sin(i * 3.3), 0.9 + 0.14 * Math.sin(i * 3.3), 0.88 + 0.12 * Math.sin(i * 2.9)]);
  }
  for (let i = 0, u = -head / 2; u < head / 2; i++, u += board) k.board(u, deck - 0.08 + Math.sin(i * 5.3) * 0.012, length + 1.9, board - 0.05, 0.1, 5.2, [0.95 + 0.12 * Math.sin(i * 2.1), 0.94, 0.9]);
  for (const s of [-1, 1]) k.beam([s * 1.7, deck - 0.25, -0.6], [s * 1.7, deck - 0.25, length + 0.4], 0.26);
  for (const w of [-0.4, 4.1]) k.beam([-head / 2 - 0.2, deck - 0.25, length + w], [head / 2 + 0.2, deck - 0.25, length + w], 0.26);
  const pile = (u, w, up) => k.beam([u, -8, w], [u, up, w], 0.52, { round: true, rgb: [0.6, 0.6, 0.58] });
  for (let w = 0.5; w < length; w += 4.4) {
    const tall = Math.round(w / 4.4) % 2 === 0;
    for (const s of [-1, 1]) pile(s * 2.05, w, deck + (tall ? 0.95 : 0.1));
    k.beam([-2.2, deck - 0.5, w], [2.2, deck - 0.5, w], 0.24);
    k.beam([-2.0, -1.4, w], [2.0, deck - 0.6, w], 0.17);
  }
  for (let u = -head / 2 + 0.3; u <= head / 2; u += (head - 0.6) / 4) for (const w of [-0.3, 4.2]) pile(u, length + w, deck + 1.0);
  const put = (kind, u, w, yaw = 0, o = {}) => k.put(kind, u, w, yaw, { v: deck, ...o });
  put('lantern_post', -1.6, 3, Math.PI / 2); put('lantern_post', head / 2 - 1, length + 3.4, -Math.PI / 2);
  for (const [kind, u, w, yaw] of [['barrel', 1.4, 6.0, 0], ['barrel', 1.3, 6.9, 1], ['crate_b', 1.2, 8.6, 0.1], ['rope_coil', -1.4, 10, 0], ['barrel', -head / 2 + 1.0, length + 1.0, 0],
    ['barrel', -head / 2 + 1.9, length + 0.8, 2], ['barrel', -head / 2 + 1.2, length + 1.9, 1], ['crate_a', -head / 2 + 3.2, length + 1.2, 0.2], ['sacks', -head / 2 + 2.3, length + 3.2, 0.6],
    ['rope_coil', head / 2 - 2.6, length + 3.5, 1], ['bucket', 1.5, length - 3, 0], ['crate_b', -1.2, length - 5, 1.5]]) put(kind, u, w, yaw);
  if (crane) {
    // sheerlegs with a cask on the hook
    k.beam([2.2, deck, length + 0.4], [4.2, deck + 6.4, length + 3.4], 0.3, { round: true }).beam([5.6, deck, length + 0.4], [4.2, deck + 6.4, length + 3.4], 0.3, { round: true });
    k.beam([3.9, deck, length - 2.2 + 2.4], [4.2, deck + 6.3, length + 3.4], 0.07, { rgb: [0.6, 0.5, 0.35] }).beam([4.2, deck + 6.3, length + 3.4], [4.2, deck + 2.5, length + 3.6], 0.06, { rgb: [0.6, 0.5, 0.35] });
    put('barrel', 4.2, length + 3.6, 0, { v: deck + 1.5 });
  }
  for (const [u, w, yaw] of [[4.1, 9, 0.1], [-4.0, 14, 3.0], [3.9, 17.5, -0.15], [-4.1, 22, 0.1]]) if (w < length - 1 && deep(u, w - 2.5) > 0.3 && deep(u, w + 2.5) > 0.3) k.put('rowboat', u, w, yaw, { v: -0.28 });
}
