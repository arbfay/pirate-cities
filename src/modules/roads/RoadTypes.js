/**
 * What streets are made of, as cross-sections.
 *
 * All profile coordinates are metres. `lat` is the signed lateral offset from the road
 * centreline (positive = right of a→b travel, i.e. the side that carries a→b traffic with
 * right-hand driving). Profile heights are relative to the road surface at the centreline.
 *
 * Edge strips are defined as offsets from the carriageway (asphalt) edge and are evaluated with
 * a variable sidewalk width `sw`, so the same profile can be stretched around junction corners.
 * A profile point is `[off, y, alpha?, dark?]`: `y` may be the marker `SURFACE` (sits on the terrain) or
 * `TERRAIN` (buried below the terrain); `alpha` (default 1) is the vertex opacity used by the
 * skirt material so the embankment fades into the ground instead of showing a seam; `dark` (default 0)
 * is baked ambient occlusion (0..1 darkening) for kerb faces and gutters, read by the paved shader.
 */
export const TERRAIN = 'T';
export const SURFACE = 'S';
/** Road surface sits this far above the terrain. */
export const BED = 0.05;
/** Skirts are buried this far below the terrain. */
export const BURY = 0.45;
/** SURFACE points sit this far above the terrain. */
export const SKIN = 0.035;
/** Verge (alpha-faded skirt) width beyond the sidewalk — only the slope-fill region next to the road.
 * Kept short and dark: a long bright lawn skirt reads as a halo hugging every kerb. */
const VERGE = 3.0;
/** How far the roadside dirt/gravel band reaches out from the sidewalk edge (baked into the skirt tint). */
export const SHOULDER_DIRT = 1.5;

/** Standard kerb + sidewalk + verge/skirt edge, parametrised by sidewalk width. */
function curbEdge(sw) {
  return [
    // 17 cm kerb: AO-darkened vertical face, 3 cm chamfer that catches the sun, flat top.
    // The face is deliberately much darker than both the gutter and the kerb top so the edge reads as a
    // 3-tone shadow line (dark gutter → black face → bright chamfer/top) at 60 m, not as a painted seam.
    { mat: 'curb', uv: 'along', pts: [[0, 0, 1, 0.82], [0.02, 0.13, 1, 0.62], [0.05, 0.17, 1, 0.0], [0.2, 0.17, 1, 0.0]] },
    { mat: 'sidewalk', uv: 'road', pts: [[0.2, 0.17, 1, 0.12], [0.2 + sw, 0.20]] },
    // the verge is never fully opaque and never wide: the fade starts at the sidewalk edge and is over
    // within 3 m, so no lawn-coloured halo can form against the turf
    { mat: 'skirt', uv: 'road', pts: [[0.2 + sw, 0.20, 0.88], [0.45 + sw, SURFACE, 0.66], [1.1 + sw, SURFACE, 0.34], [1.9 + sw, SURFACE, 0.14], [0.2 + sw + VERGE, TERRAIN, 0]] },
  ];
}
function pathEdge() {
  return [
    // 10 cm granite kerb edging the setts: a dark AO-tucked reveal, a lit chamfer and a 24 cm top face
    { mat: 'granite', uv: 'along', pts: [[0, -0.01, 1, 0.86], [0.02, 0.06, 1, 0.5], [0.05, 0.10, 1, 0.12], [0.29, 0.098, 1, 0.06], [0.32, 0.05, 1, 0.42]] },
    { mat: 'skirt', uv: 'road', pts: [[0.32, 0.03, 0.86], [0.62, SURFACE, 0.6], [1.25, SURFACE, 0.26], [2.6, TERRAIN, 0]] },
  ];
}

export const ROAD_TYPES = {
  local: {
    id: 'local', name: 'Muddy lane', width: 12, lanes: 2, speed: 11, laneWidth: 3.8,
    cwHalf: 3.8, sidewalk: 2.0, hasCurb: true,
    asphaltMat: 'asphalt_local', rank: 2,
    asphaltPts: [[-3.8, -0.076], [0, 0], [3.8, -0.076]],
    edge: curbEdge,
    laneOffsets: [1.9],
    pedestrianOffsets: [5.0],
    cornerRadius: 3.0,
  },
  avenue: {
    id: 'avenue', name: 'Cobbled market street', width: 24, lanes: 4, speed: 15, laneWidth: 4.5,
    cwHalf: 9.0, sidewalk: 2.8, hasCurb: true,
    asphaltMat: 'asphalt_avenue', rank: 3,
    asphaltPts: [[-9.0, -0.15], [0, 0], [9.0, -0.15]],
    edge: curbEdge,
    laneOffsets: [2.25, 6.75],
    pedestrianOffsets: [10.6],
    cornerRadius: 6.0,
  },
  path: {
    id: 'path', name: 'Boardwalk', width: 3, lanes: 0, speed: 5, laneWidth: 1.2,
    cwHalf: 1.2, sidewalk: 0.0, hasCurb: false,
    asphaltMat: 'path', rank: 1,
    asphaltPts: [[-1.2, -0.012], [0, 0.01], [1.2, -0.012]],
    edge: pathEdge,
    laneOffsets: [],
    pedestrianOffsets: [0.5],
    cornerRadius: 1.2,
  },
};

/** Height of the asphalt surface at lateral offset `lat` relative to the centreline (crown/camber). */
export function surfaceOffset(type, lat) {
  const p = type.asphaltPts;
  if (lat <= p[0][0]) return p[0][1];
  for (let i = 1; i < p.length; i++) {
    if (lat <= p[i][0]) {
      const f = (lat - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
      return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f;
    }
  }
  return p[p.length - 1][1];
}

/** How far the terrain is cut below the centreline surface in the corridor (keeps it under the cambered edges). */
export function bedDrop(type) {
  return Math.abs(surfaceOffset(type, type.cwHalf)) + BED + 0.05;
}

/** Public, contract-shaped `types` object ({ local:{ width, lanes, speed }, … }) plus the full definition. */
export function publicTypes() {
  const out = {};
  for (const [k, t] of Object.entries(ROAD_TYPES)) {
    out[k] = { id: t.id, name: t.name, width: t.width, lanes: t.lanes, speed: t.speed, laneWidth: t.laneWidth, sidewalk: t.sidewalk, carriageway: t.cwHalf * 2, definition: t };
  }
  return out;
}
