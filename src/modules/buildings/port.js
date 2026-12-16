/** Art layer for a Mediterranean port. Reuse the selected lot's capacity roll so
 * replacing a skyline never changes occupancy, employment or level-up decisions. */
import { bayLayout, STYLE } from './facadeShader.js';

const STUCCO = [
  [0.98, 0.82, 0.60], [1, 0.94, 0.79], [1, 0.71, 0.37], [0.91, 0.52, 0.34],
  [0.93, 0.80, 0.58], [0.87, 0.86, 0.73], [0.85, 0.62, 0.40],
];
const CLAY = [[0.41, 0.084, 0.027], [0.47, 0.14, 0.046], [0.26, 0.044, 0.02], [0.38, 0.105, 0.054]];
const SHUTTERS = [[0.02, 0.13, 0.12], [0.08, 0.22, 0.20], [0.09, 0.14, 0.20], [0.24, 0.07, 0.03]];
const LIMESTONE = [0.8, 0.66, 0.42], TIMBER = [0.19, 0.096, 0.042];
const CANVAS = [[0.55, 0.06, 0.036], [0.026, 0.23, 0.23], [0.86, 0.45, 0.11]];

export function portArchitecture(b, lot, recipe, rng) {
  const trade = b.type.startsWith('com');
  const guild = b.type === 'office';
  const workshop = b.type === 'ind';
  const villa = b.type === 'res-low';
  const mass = [], detail = [], stacks = [];
  const w = lot.w - (villa ? 3 : 1.4);
  const d = Math.min(lot.d - 3, villa ? 13 : workshop ? 26 : 21);
  const front = lot.d / 2 - 2;
  const z = front - d / 2;
  const floors = Math.min(recipe.floors, (guild ? 5 : 4) + rng.int(0, 2));
  const storey = workshop ? 4.2 : 3.25;
  const h = floors * storey + 0.42;
  const bayW = rng.range(2.85, 3.5);
  const wall = rng.pick(STUCCO), tiles = rng.pick(CLAY), shutter = rng.pick(SHUTTERS);
  const roofH = Math.min(w, d) * rng.range(0.17, 0.25);
  const box = (list, x, y, z, w, h, d, color, t = 1) =>
    list.push({ geo: 'box', mat: 'fabric', x, y, z, w, h, d, color, t });
  const roof = (x, y, z, width, height, depth) => {
    const turn = depth > width;
    mass.push({ geo: workshop ? 'gable' : 'hip35', mat: 'terracotta', x, y, z,
      w: Math.max(width, depth) + 0.55, h: height, d: Math.min(width, depth) + 0.55,
      ry: turn ? Math.PI / 2 : 0, color: tiles });
    box(mass, x, y - 0.24, z, width + 0.52, 0.24, depth + 0.52, TIMBER);
  };
  mass.push({ geo: 'box', mat: 'plaster_rough', x: 0, y: 0, z, w, h, d, color: wall,
    p1: [storey, STYLE.HOUSE, rng(), storey], p2: [bayW, 0.42, 0.64, 3] });
  roof(0, h, z, w, roofH, d);
  let height = h + roofH;

  // Guild lookouts and workshops have distinct silhouettes even at map scale.
  if (guild && w > 9 && d > 9 && rng.chance(0.52)) {
    const x = w * 0.24, span = Math.min(5, w * 0.37);
    const base = height + rng.range(3, 7);
    box(mass, x, h - 0.5, z, span, base - h + 0.5, span, wall);
    box(mass, x, base - 2.6, z, span + 0.45, 0.32, span + 0.45, LIMESTONE);
    for (const side of [-1, 1]) {
      box(mass, x, base - 2.25, z + side * span / 2, span * 0.5, 1.55, 0.1, TIMBER);
      box(mass, x + side * span / 2, base - 2.25, z, 0.1, 1.55, span * 0.5, TIMBER);
    }
    roof(x, base, z, span, 2.6, span);
    height = base + 2.6;
  } else if (workshop || rng.chance(0.44)) {
    const x = w * 0.29, top = height + (workshop ? 4 : 0.55);
    box(mass, x, h - 0.4, z, 0.86, top - h + 0.4, 0.86, wall);
    box(mass, x, top, z, 1.04, 0.25, 1.04, tiles);
    height = top + 0.25;
    if (workshop) stacks.push({ x, y: height, z });
  }

  // These parts stream only when the camera approaches the street.
  const { nB, bay, x0 } = bayLayout(w, bayW);
  const door = x0 + (Math.floor(nB / 2) + 0.5) * bay;
  box(detail, door, 0, front + 0.05, workshop ? 2.8 : 1.24, 2.36, 0.12, TIMBER);
  box(detail, door, 2.36, front + 0.07, workshop ? 3.1 : 1.6, 0.23, 0.24, LIMESTONE);
  if (trade) {
    const cloth = rng.pick(CANVAS);
    for (let i = 0; i < nB; i++) {
      const x = x0 + (i + 0.5) * bay;
      for (let j = 0; j < 5; j++) {
        detail.push({ geo: 'wedge', mat: 'fabric', x: x + (j - 2) * bay / 5, y: 2.85,
          z: front + 0.77, w: bay / 5, h: 0.55, d: 1.54, color: j % 2 ? LIMESTONE : cloth, t: 1 });
      }
    }
  }
  for (let f = 1; f < floors; f++) {
    const y = (f + 0.55) * storey - 0.8;
    for (let i = 0; i < nB; i++) {
      const x = x0 + (i + 0.5) * bay;
      const half = Math.min(0.31 * bay, 0.925);
      for (const side of [-1, 1]) box(detail, x + side * (half + 0.22), y, front + 0.065, 0.36, 1.6, 0.12, shutter, 0);
    }
    if (f === 1 || guild) {
      box(detail, 0, y - 0.23, front + 0.44, w - 1, 0.22, 1, LIMESTONE);
      box(detail, 0, y + 0.59, front + 0.88, w - 1, 0.1, 0.1, shutter);
      for (let i = 0; i <= nB * 3; i++) box(detail, (i / (nB * 3) - 0.5) * (w - 1), y - 0.05, front + 0.88, 0.09, 0.64, 0.09, shutter);
    }
  }
  return { mass, detail, stacks, vents: [], height, floors, main: { x: 0, z, w, d, h },
    residents: recipe.residents, jobs: recipe.jobs };
}
