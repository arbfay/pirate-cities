/**
 * A building site: the sawn frame of what is going up (`constructionMass`, static) and the scaffolding round it
 * (`constructionDetail`, streamed near the camera). Parts are in the building's own frame, as in port.js.
 */
import { WOOD, gain } from '../../shared/palette.js';

const WALLS = new Set(['planks', 'limewash', 'stone']), RAW = gain(WOOD.raw), POLE = gain(WOOD.drift);

/** A house going up: sawn frames and floor joists that climb storey by storey. */
export function constructionMass(recipe, progress) {
  const out = [];
  const p = Math.max(0.05, Math.min(1, progress));
  const top = Math.max(1.2, recipe.main.h * Math.min(1, p * 1.15));
  const beam = (part, x, y, z, w, h, d, color = RAW) => {
    // offsets are in the part's own frame; walls are never turned, only the odd one leans
    out.push({ geo: 'box', mat: 'timber', x: part.x + x, y, z: part.z + z, w, h, d, color });
  };
  for (const part of recipe.mass) {
    if (part.geo !== 'box' || !WALLS.has(part.mat) || Math.min(part.w, part.d) < 2.5) continue;
    const y0 = part.y || 0, h = Math.min(part.h, top - y0);
    if (h < 0.35) continue;
    const hw = part.w / 2, hd = part.d / 2;
    const nx = Math.max(1, Math.round(part.w / 3)), nz = Math.max(1, Math.round(part.d / 3.4));
    for (let i = 0; i <= nx; i++) for (const s of [-1, 1]) beam(part, (i / nx - 0.5) * (part.w - 0.2), y0, s * (hd - 0.1), 0.2, h, 0.2);
    for (let j = 1; j < nz; j++) for (const s of [-1, 1]) beam(part, s * (hw - 0.1), y0, (j / nz - 0.5) * part.d, 0.2, h, 0.2);
    for (const s of [-1, 1]) {
      beam(part, 0, y0, s * (hd - 0.1), part.w, 0.22, 0.26);
      if (h >= part.h - 0.05) beam(part, 0, y0 + h - 0.2, s * (hd - 0.1), part.w, 0.22, 0.24);
    }
    beam(part, 0, y0 + 0.02, 0, part.w - 0.3, 0.12, part.d - 0.3);
  }
  return out;
}

export function constructionDetail(b, recipe, progress, rng) {
  const det = [];
  const p = Math.max(0.05, Math.min(1, progress));
  const m = recipe.main;
  const curH = Math.max(0.5, m.h * Math.min(1, p * 1.15));
  // scaffolding around the main volume
  const off = 0.8, sx = m.w / 2 + off, sz = m.d / 2 + off;
  const levels = Math.max(1, Math.floor(curH / 2.0));
  const along = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.5));
    const ry = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      det.push({ geo: 'cylLow', mat: 'timber', x: x0 + (x1 - x0) * t, y: 0, z: z0 + (z1 - z0) * t, w: 0.14, h: curH + 1.6, d: 0.14, color: POLE, t: 1 });
    }
    for (let l = 1; l <= levels; l++) {
      det.push({ geo: 'box', mat: 'timber', x: (x0 + x1) / 2, y: l * 2.0, z: (z0 + z1) / 2, w: len, h: 0.1, d: 0.1, ry, color: POLE, t: 1 });
      if (l % 2 === 0) det.push({ geo: 'box', mat: 'timber', x: (x0 + x1) / 2, y: l * 2.0 + 0.04, z: (z0 + z1) / 2, w: len, h: 0.05, d: 0.9, ry, color: RAW, t: 1 });
    }
  };
  along(m.x - sx, m.z - sz, m.x + sx, m.z - sz);
  along(m.x + sx, m.z - sz, m.x + sx, m.z + sz);
  along(m.x + sx, m.z + sz, m.x - sx, m.z + sz);
  along(m.x - sx, m.z + sz, m.x - sx, m.z - sz);
  return det;
}
