/**
 * The colours of the town. Every use has a roof of its own colour, so that a town can be read from above, and the menu paints its
 * pictures with the same ones. The scans under them (public/assets/shared) are softened to an even half grey, so a colour in here
 * is the colour you get. Whoever cannot tell two of them apart has the shape to go by: see buildings/port.js.
 */
/** What a roof of each use is painted, two or three shades of it. */
export const ROOFS = {
  cottage: [0xc99a38, 0xbd8a2e, 0xd6ac48], lodging: [0xb8442a, 0xa63a24, 0xc65f33],
  shop: [0x268482, 0x2f958a, 0x20748e], trade: [0x284f96, 0x325fa8, 0x204082],
  craft: [0xb9780f, 0xab6c0c, 0xc4851a], curing: [0x6a3a2c, 0x7a4230, 0x5b332a],
  fishing: [0x8f6fa3, 0x9d7eb0, 0x806294], wharf: [0x694a80, 0x765690, 0x5b4070],
};
export const WALLS = {
  cottage: [0xe4d5a9, 0xe1b863, 0xd99074, 0x9ec5a8, 0xe5ddc8, 0x95bccd], lodging: [0xe5ddc8, 0xe1c27d, 0xdb977c, 0xa9cab1, 0xe4d5a9],
  shop: [0xe7e0ce, 0xe5ca83, 0xe3ad90, 0xb6d3c6], trade: [0xe8e2d5, 0xe4d5ad, 0xc4d6df],
  craft: [0xbc905c, 0xad7c4b, 0xcba571], curing: [0x9d6d45, 0x8a5e3a, 0xad8154], fishing: [0xdaceb4, 0x7db0be, 0xd68367, 0xbca781], wharf: [0xbc9870, 0xaa8358, 0xcfb48d],
};
export const WOOD = { oak: 0x6b5139, tar: 0x4e4138, drift: 0xbea883, raw: 0xd6b27c, trim: 0xf3e6c8 };
export const STONES = [0xd9cdb6, 0xc7baa2, 0xe4d8c0, 0xb7ab98];
/** Boards of sheds and boats, painted or bare. */
export const BOARDS = [0xac7b4a, 0xbb8f5b, 0x9c6c3f, 0xc9a470, 0x573c2d, 0x548f9c, 0xab4f36, 0xc99438, 0x45719c];
export const HULLS = [0xe58c6e, 0x5aa7b8, 0xf0c46a, 0xd6cab2];
/** Sailcloth, dyed for awnings, flags and washing. */
export const CLOTHS = [0xcd3e33, 0xf3c45a, 0x32a0a4, 0xed8d3b, 0x416bb3, 0xe4d9c1];
/** What belongs to everybody: churches, wells, the watch. */
export const CIVIC = { stone: 0xccbfa6, white: 0xe9ddc3, ochre: 0xe2bd74, planks: 0xb68857, roof: 0x59637a, kerb: 0xb5a68e, oak: 0x744e2f };

/** Linear gains for a softened scan (`mean` 0.5), or for plain cloth without one (1). */
export const gain = (hex, mean = 0.5) => [16, 8, 0].map((s) => Math.pow(((hex >> s) & 255) / 255, 2.2) / mean);
