/**
 * traffic — the townsfolk.
 *
 * One humanoid geometry; the walk cycle runs entirely in the vertex shader (limbs rotate about
 * their pivot, the body bobs), so several hundred walkers cost one draw call. Skin and hair tones
 * are derived in the shader from the per-instance seed so a crowd is not clone-like.
 *
 * aLimb: 0 body · 1 left arm · 2 right arm · 3 left leg · 4 right leg
 *        5 tricorn · 6 kerchief · 7 straw hat · 8 frock coat · 9 petticoat · 10 sack on the shoulder —
 *        clothes the vertex shader collapses to a point on the instances that are not wearing them, so
 *        one mesh yields several silhouettes (who wears what: pedWears in materials.js)
 * aLight: 8 hair · 9 skin (tint codes, not emission)
 */
import { MeshBuilder, lin } from './Geometry.js';

const SKIN = { color: lin(0xb98660), metal: 0, rough: 0.72, light: 9 };
const HAIR = { color: lin(0x6a4a34), metal: 0, rough: 0.80, light: 8 };
const SHIRT = { color: [1, 1, 1], paint: 1, metal: 0, rough: 0.78 };
const PANTS = { color: [1, 1, 1], paint2: 1, metal: 0, rough: 0.82 };
const BOOT = { color: lin(0x2b1d14), metal: 0.02, rough: 0.55 };
const SASH = { color: lin(0x7a2418), metal: 0, rough: 0.9 };
const LINEN = { color: lin(0xcdbd98), metal: 0, rough: 0.9 };
const FELT = { color: lin(0x211a15), metal: 0, rough: 0.92 };
const BRAID = { color: lin(0xb98a34), metal: 0.4, rough: 0.5 };
const STRAW = { color: lin(0xb8975a), metal: 0, rough: 0.95 };
const KERCHIEF = { color: lin(0x8c2a1e), metal: 0, rough: 0.9 };
const SACKING = { color: lin(0x9c8660), metal: 0, rough: 0.96 };

/** Elliptical tube along +Y. rings: [{ y, rx, rz, st }]. */
function tubeY(b, rings, sides, opt = {}) {
  const rows = [];
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const prev = rings[Math.max(0, i - 1)], next = rings[Math.min(rings.length - 1, i + 1)];
    const dy = next.y - prev.y || 1;
    const slope = -((next.rx - prev.rx) / dy);
    const row = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const x = (opt.cx || 0) + c * r.rx, z = (opt.cz || 0) + s * r.rz;
      const l = Math.hypot(c, slope, s * (r.rx / r.rz)) || 1;
      row.push(b.vert(x, r.y, z, c / l, slope / l, (s * (r.rx / r.rz)) / l, r.st));
    }
    rows.push(row);
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      b.quad(rows[i][k], rows[i][j], rows[i + 1][j], rows[i + 1][k]);
    }
  }
  for (const [end, ny] of [[0, -1], [rings.length - 1, 1]]) {
    if (opt.caps === false) continue;
    const r = rings[end];
    const c = b.vert(opt.cx || 0, r.y, opt.cz || 0, 0, ny, 0, r.st);
    const ring = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      ring.push(b.vert((opt.cx || 0) + Math.cos(a) * r.rx, r.y, (opt.cz || 0) + Math.sin(a) * r.rz, 0, ny, 0, r.st));
    }
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      if (ny > 0) b.tri(c, ring[k], ring[j]); else b.tri(c, ring[j], ring[k]);
    }
  }
}

const with_ = (st, limb, pivot) => ({ ...st, limb, pivot });

/** Three-cornered hat, one corner forward: a round crown and a brim cocked up on three sides. */
export function tricorn(b, x, y, z, r, felt, braid, n = 12) {
  const crown = [0, 1].map((k) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, rr = r * (k ? 0.42 : 0.52);
    return b.vert(x + Math.sin(a) * rr, y + (k ? r * 0.56 : 0), z + Math.cos(a) * rr, Math.sin(a), 0.35, Math.cos(a), felt);
  }));
  const cap = b.vert(x, y + r * 0.62, z, 0, 1, 0, felt);
  const rim = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, fold = 0.5 - 0.5 * Math.cos(a * 3);        // 0 at the corners, 1 mid-side
    const rr = r * (1.06 - 0.42 * fold), h = r * (0.06 + 0.50 * fold);
    return [b.vert(x + Math.sin(a) * rr, y + h, z + Math.cos(a) * rr, Math.sin(a), 0.4, Math.cos(a), felt),
      b.vert(x + Math.sin(a) * rr * 1.02, y + h + r * 0.07, z + Math.cos(a) * rr * 1.02, Math.sin(a), 0.4, Math.cos(a), braid)];
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.quad(crown[0][i], crown[0][j], crown[1][j], crown[1][i]);
    b.tri(crown[1][i], crown[1][j], cap);
    b.quad(crown[0][j], crown[0][i], rim[i][0], rim[j][0]); b.quad(crown[0][i], crown[0][j], rim[j][0], rim[i][0]);   // brim, both faces
    b.quad(rim[i][0], rim[j][0], rim[j][1], rim[i][1]); b.quad(rim[j][0], rim[i][0], rim[i][1], rim[j][1]);
  }
}

export function buildPedestrianGeometry(lod = 0) {
  const b = new MeshBuilder();
  const sides = lod === 0 ? 8 : 5;
  const hipY = 0.90, shoulderY = 1.43, headY = 1.545;

  // legs
  for (const sx of [-1, 1]) {
    const limb = sx < 0 ? 3 : 4;
    const px = sx * 0.093;
    const pv = [px, hipY, 0];
    const p = (st) => with_(st, limb, pv);
    const rings = lod === 0
      // sea boots turned down below the knee, breeches full above it
      ? [{ y: 0.06, rx: 0.062, rz: 0.070, st: BOOT }, { y: 0.40, rx: 0.074, rz: 0.084, st: BOOT }, { y: 0.41, rx: 0.098, rz: 0.108, st: BOOT }, { y: 0.50, rx: 0.100, rz: 0.110, st: BOOT },
         { y: 0.505, rx: 0.092, rz: 0.102, st: PANTS }, { y: 0.70, rx: 0.110, rz: 0.120, st: PANTS }, { y: hipY, rx: 0.112, rz: 0.120, st: PANTS }]
      : [{ y: 0.06, rx: 0.070, rz: 0.075, st: BOOT }, { y: 0.50, rx: 0.095, rz: 0.105, st: BOOT }, { y: hipY, rx: 0.110, rz: 0.118, st: PANTS }];
    tubeY(b, rings.map((r) => ({ ...r, st: p(r.st) })), sides, { cx: px, caps: false });
    b.box(px, 0.034, 0.030, 0.115, 0.068, 0.255, p(BOOT));
  }

  // torso
  const torso = lod === 0
    ? [{ y: 0.86, rx: 0.152, rz: 0.112 }, { y: 1.06, rx: 0.172, rz: 0.122 }, { y: 1.28, rx: 0.206, rz: 0.134 }, { y: shoulderY, rx: 0.200, rz: 0.124 }]
    : [{ y: 0.86, rx: 0.154, rz: 0.114 }, { y: 1.28, rx: 0.204, rz: 0.134 }, { y: shoulderY, rx: 0.196, rz: 0.124 }];
  tubeY(b, torso.map((r) => ({ ...r, st: SHIRT })), sides, {});
  // sash at the waist, and an open waistcoat showing linen down the front
  tubeY(b, [{ y: 0.93, rx: 0.170, rz: 0.130, st: SASH }, { y: 1.03, rx: 0.178, rz: 0.134, st: SASH }], sides, { caps: false });
  if (lod === 0) {
    b.box(0, 1.225, 0.126, 0.110, 0.36, 0.030, LINEN);
    b.box(0.115, 0.86, 0.105, 0.05, 0.20, 0.03, SASH);
  }

  // neck + head
  tubeY(b, [{ y: shoulderY - 0.02, rx: 0.056, rz: 0.053, st: SKIN }, { y: headY, rx: 0.052, rz: 0.050, st: SKIN }], sides, { caps: false });
  const hr = 0.105;
  const lat = lod === 0 ? [0.14, 0.38, 0.62, 0.86] : [0.32, 0.68];
  const headRings = lat.map((t) => {
    const a = (t - 0.5) * Math.PI;
    return { y: headY + 0.10 + Math.sin(a) * hr * 1.10, rx: Math.cos(a) * hr, rz: Math.cos(a) * hr * 0.94, st: t > 0.70 ? HAIR : SKIN };
  });
  tubeY(b, headRings, sides, { caps: false });
  // crown + chin caps
  const crown = b.vert(0, headY + 0.10 + hr * 1.12, 0, 0, 1, 0, HAIR);
  const chin = b.vert(0, headY + 0.10 - hr * 1.12, 0, 0, -1, 0, SKIN);
  {
    const topRing = [], botRing = [];
    const t0 = lat[0], t1 = lat[lat.length - 1];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const mk = (t, st) => {
        const la = (t - 0.5) * Math.PI;
        return b.vert(Math.cos(a) * Math.cos(la) * hr, headY + 0.10 + Math.sin(la) * hr * 1.12, Math.sin(a) * Math.cos(la) * hr * 0.94,
          Math.cos(a) * Math.cos(la), Math.sin(la), Math.sin(a) * Math.cos(la), st);
      };
      topRing.push(mk(t1, HAIR));
      botRing.push(mk(t0, SKIN));
    }
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      b.tri(crown, topRing[k], topRing[j]);
      b.tri(chin, botRing[j], botRing[k]);
    }
  }
  // hair sweep at the back of the head
  if (lod === 0) b.box(0, headY + 0.140, -0.056, 0.158, 0.125, 0.068, HAIR);

  // arms
  for (const sx of [-1, 1]) {
    const limb = sx < 0 ? 1 : 2;
    const px = sx * 0.242;
    const pv = [px, shoulderY - 0.03, 0];
    const p = (st) => with_(st, limb, pv);
    const rings = lod === 0
      ? [{ y: 0.945, rx: 0.042, rz: 0.042, st: p(SKIN) }, { y: 1.050, rx: 0.049, rz: 0.049, st: p(SKIN) },
         { y: 1.135, rx: 0.055, rz: 0.055, st: p(SHIRT) }, { y: 1.250, rx: 0.062, rz: 0.062, st: p(SHIRT) },
         { y: shoulderY - 0.01, rx: 0.079, rz: 0.074, st: p(SHIRT) }]
      : [{ y: 0.97, rx: 0.048, rz: 0.048, st: p(SKIN) }, { y: shoulderY - 0.01, rx: 0.072, rz: 0.070, st: p(SHIRT) }];
    tubeY(b, rings, Math.max(5, sides - 1), { cx: px, caps: false });
  }

  // --- clothes some of them wear. The hat is the silhouette, so the far model keeps those.
  const head = [0, headY + 0.10, 0], hip = [0, 1.0, 0], brow = headY + 0.155;
  tricorn(b, 0, brow, 0, 0.205, with_(FELT, 5, head), with_(BRAID, 5, head), lod === 0 ? 12 : 6);
  tubeY(b, [{ y: brow - 0.030, rx: 0.114, rz: 0.110, st: with_(KERCHIEF, 6, head) }, { y: brow + 0.030, rx: 0.112, rz: 0.108, st: with_(KERCHIEF, 6, head) }, { y: brow + 0.072, rx: 0.070, rz: 0.068, st: with_(KERCHIEF, 6, head) }], sides, {});
  tubeY(b, [{ y: brow, rx: 0.265, rz: 0.265, st: with_(STRAW, 7, head) }, { y: brow + 0.024, rx: 0.120, rz: 0.120, st: with_(STRAW, 7, head) }, { y: brow + 0.095, rx: 0.098, rz: 0.098, st: with_(STRAW, 7, head) }], lod === 0 ? 10 : 6, {});
  // coat skirts hang open at the front; a petticoat hides the boots
  tubeY(b, [{ y: 0.46, rx: 0.250, rz: 0.215, st: with_(SHIRT, 8, hip) }, { y: 1.00, rx: 0.186, rz: 0.142, st: with_(SHIRT, 8, hip) }], sides, { caps: false, cz: -0.028 });
  tubeY(b, [{ y: 0.10, rx: 0.300, rz: 0.290, st: with_(PANTS, 9, hip) }, { y: 0.62, rx: 0.225, rz: 0.205, st: with_(PANTS, 9, hip) }, { y: 1.00, rx: 0.172, rz: 0.132, st: with_(PANTS, 9, hip) }], sides, { caps: false });
  if (lod === 0) {
    b.box(0, brow + 0.005, -0.125, 0.07, 0.10, 0.05, with_(KERCHIEF, 6, head));                       // the knot
    b.box(0, 0.70, 0.215, 0.24, 0.50, 0.03, with_(LINEN, 9, hip));                                      // apron
    const load = [0.2, 1.4, -0.1];
    tubeY(b, [{ y: 1.30, rx: 0.12, rz: 0.13, st: with_(SACKING, 10, load) }, { y: 1.44, rx: 0.185, rz: 0.19, st: with_(SACKING, 10, load) }, { y: 1.62, rx: 0.165, rz: 0.17, st: with_(SACKING, 10, load) }, { y: 1.74, rx: 0.06, rz: 0.06, st: with_(SACKING, 10, load) }], sides, { cx: 0.20, cz: -0.17 });
  }

  return b.geometry();
}
