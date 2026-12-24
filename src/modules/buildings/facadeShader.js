/**
 * Shader patches for the buildings module (onBeforeCompile on MeshStandardMaterial).
 *
 *  - patchFacade(material): the walls. A unit box scaled per instance becomes a building mass; the vertex stage derives
 *    wall coordinates in metres from the instance scale, so planks, limewash and stone tile at real-world size, and the
 *    fragment stage cuts a grid of casements, doors, shutters and half-timbering fitted to each face. Windows are real
 *    openings: a box-parallax march gives every pane a reveal with its own inward-facing normal and occlusion, the glass
 *    reflects an analytic sky, and a proud sill drops a sun-directional shadow. Lamps flicker behind them at night (uNight).
 *  - patchInstanceUv(material, mode): world-scale UVs for the other instanced parts (timber, nets).
 *  - patchPortRoof(material): thatch, shakes and clay tiles, with moss, soot and a dark eave.
 *  - patchAtlas(material, cols): per-instance atlas column (hanging signs).
 *
 * Per-instance attributes used by the walls: aParams (floorH, style, seed, groundH),
 * aParams2 (bayW, PORT_WALL, litBias, texScale), aTint (info-view tint).
 */

export const FACADE_UNIFORMS = {
  uNight: { value: 0 },
  uTime: { value: 0 },
  uInfo: { value: 0 },
  uRoofMap: { value: null },
  uSunDir: { value: null }, // THREE.Vector3, direction the sunlight travels (set by index.js)
  uSunStrength: { value: 1 },
  // --- explicit sky-reflection probe (see SKY_GLSL) ---------------------------------------------
  // The PMREM probe is effectively sky-only: a vertical pane seen from above reflects *downwards*, where the probe
  // returns ~0. These three radiances give the panes an analytic sky/horizon/ground dome with a floored fresnel, so a
  // pane always answers the light. Written every frame by index.js from world.env.
  uSkyUp: { value: null },   // THREE.Vector3 zenith radiance
  uSkyHz: { value: null },   // THREE.Vector3 horizon radiance
  uSkyDn: { value: null },   // THREE.Vector3 what a downward reflection sees (ground + city bounce)
  uGndBounce: { value: null }, // THREE.Vector3 warm bounce added to facade indirect diffuse
};

/**
 * aParams.y: PLAIN is a bare wall, chimney or cask; HOUSE has windows and doors. aParams2.y switches on a HOUSE wall:
 *   +1 half-timbered (posts, rails and braces over the wall), +2 upper storey (no door, no base course).
 */
export const PORT_WALL = { BARE: 0, FRAMED: 1, UPPER: 2, UPPER_FRAMED: 3 };
export const STYLE = { PLAIN: 0, HOUSE: 1 };

/** Bay layout of a wall — must match the GLSL below so generators can place geometry on a bay. */
export function bayLayout(faceW, bayW) {
  const sideM = 0.55;
  const usable = Math.max(faceW - 2 * sideM, 0.5);
  const nB = Math.max(1, Math.floor(usable / Math.max(bayW, 1.2) + 0.35));
  const bay = usable / nB;
  return { sideM, usable, nB, bay, x0: -faceW / 2 + sideM };
}

const SCALE_GLSL = /* glsl */ `
#ifdef USE_INSTANCING
  vec3 iSc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#else
  vec3 iSc = vec3(1.0);
#endif
`;

const UV_ASSIGN = /* glsl */ `
#ifdef USE_MAP
  vMapUv = iUv;
#endif
#ifdef USE_NORMALMAP
  vNormalMapUv = iUv;
#endif
#ifdef USE_ROUGHNESSMAP
  vRoughnessMapUv = iUv;
#endif
#ifdef USE_METALNESSMAP
  vMetalnessMapUv = iUv;
#endif
#ifdef USE_AOMAP
  vAoMapUv = iUv;
#endif
#ifdef USE_EMISSIVEMAP
  vEmissiveMapUv = iUv;
#endif
#ifdef USE_ALPHAMAP
  vAlphaMapUv = iUv;
#endif
`;

const FACADE_VERT_PARS = /* glsl */ `
attribute vec4 aParams;
attribute vec4 aParams2;
attribute vec3 aTint;
varying vec2 vFacade;
varying vec4 vFaceInfo;
varying vec4 vP1;
varying vec4 vP2;
varying vec3 vTint;
`;

const FACADE_VERT = /* glsl */ `
${SCALE_GLSL}
{
  vec3 fN = normal;
  float fRoof = step(0.5, abs(fN.y));
  vec2 fac; float faceW; float faceH; float faceId;
  if (abs(fN.x) > 0.5) {
    fac = vec2((0.5 - sign(fN.x) * position.z) * iSc.z, position.y * iSc.y);
    faceW = iSc.z; faceH = iSc.y; faceId = fN.x > 0.0 ? 0.0 : 1.0;
  } else if (abs(fN.z) > 0.5) {
    fac = vec2((0.5 + sign(fN.z) * position.x) * iSc.x, position.y * iSc.y);
    faceW = iSc.x; faceH = iSc.y; faceId = fN.z > 0.0 ? 2.0 : 3.0;
  } else {
    fac = vec2((position.x + 0.5) * iSc.x, (position.z + 0.5) * iSc.z);
    faceW = iSc.x; faceH = iSc.z; faceId = 4.0;
  }
  vFacade = fac;
  vFaceInfo = vec4(faceW, faceH, fRoof, faceId);
  vP1 = aParams; vP2 = aParams2; vTint = aTint;
  vec2 iUv = fac / max(aParams2.w, 0.25);
  ${UV_ASSIGN}
}
`;

/**
 * Analytic sky dome for the glazing specular. `uSkyUp / uSkyHz / uSkyDn` are radiances, not
 * irradiances: a pane reflects what it points at, and a vertical pane viewed from above points at
 * the ground, so `uSkyDn` carries the city/ground bounce and is floored well above black in
 * index.js. `fSkyFresnel` is a Schlick ramp with a *floor* (~11 %) — the "8-15 % of sky luminance"
 * the material target asks for — so a frontal pane is never black and a grazing pane goes bright.
 */
const SKY_PARS_GLSL = /* glsl */ `
uniform vec3 uSkyUp;
uniform vec3 uSkyHz;
uniform vec3 uSkyDn;
vec3 fSkyAt(float ry) {
  vec3 above = mix(uSkyHz, uSkyUp, smoothstep(0.015, 0.50, ry));
  return mix(uSkyDn, above, smoothstep(-0.22, 0.02, ry));
}
float fSkyFresnel(float ndv) { return 0.140 + 0.72 * pow(1.0 - clamp(ndv, 0.0, 1.0), 4.0); }
`;

const FACADE_FRAG_PARS = /* glsl */ `
uniform float uNight;
uniform float uTime;
uniform float uInfo;
uniform float uSunStrength;
uniform vec3 uSunDir;
uniform sampler2D uRoofMap;
varying vec2 vFacade;
varying vec4 vFaceInfo;
varying vec4 vP1;
varying vec4 vP2;
varying vec3 vTint;
float fHash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float fVal(vec2 p) {
  vec2 i = floor(p), fr = fract(p);
  fr = fr * fr * (3.0 - 2.0 * fr);
  float a = fHash21(i), b = fHash21(i + vec2(1.0, 0.0)), c = fHash21(i + vec2(0.0, 1.0)), d = fHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, fr.x), mix(c, d, fr.x), fr.y);
}
float fBox2(vec2 d, vec2 aa) { return (1.0 - smoothstep(-aa.x, aa.x, d.x)) * (1.0 - smoothstep(-aa.y, aa.y, d.y)); }
float gWinMask;   // glass + frame coverage, so <aomap_fragment> can skip the wall AO on glazing
float gAO;        // recess / sill / plinth ambient occlusion, applied to the indirect light
${SKY_PARS_GLSL}
`;

const FACADE_FRAG = /* glsl */ `
{
  gWinMask = 0.0;
  gAO = 1.0;
  float floorH = max(vP1.x, 2.0);
  // Per-instance constants still pick up rounding noise when they are interpolated, and the hashes below
  // amplify it into per-pixel speckle. Snap them back to the values that were written.
  float style = floor(vP1.y + 0.5);
  float seed = floor(vP1.z * 4096.0 + 0.5) / 4096.0;
  float groundH = max(vP1.w, floorH);
  float bayW = max(vP2.x, 1.2);
  float wallKind = vP2.y;
  float litBias = vP2.z;
  float faceW = vFaceInfo.x, faceH = vFaceInfo.y, roof = vFaceInfo.z, faceId = floor(vFaceInfo.w + 0.5);
  vec2 f = vFacade;
  float px = max(fwidth(f.x), fwidth(f.y));
  if (roof > 0.5) {
    // walls end under a pitched roof: what shows of the top is boards in shadow, or bare terrace stone
    if (style > 0.5) diffuseColor.rgb = texture2D(uRoofMap, f / 2.0).rgb * 0.75;
    gAO = 0.7;
  } else {
    // ---------------------------------------------------------------- shared facade frame (view space)
    vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 fNv = nonPerturbedNormal;
    vec3 fTv = normalize(cross(upV, fNv) + vec3(1e-5));
    vec3 fBv = cross(fNv, fTv);
    vec3 vDir = -normalize(vViewPosition);            // camera -> fragment
    vec3 ts = vec3(dot(vDir, fTv), dot(vDir, fBv), dot(vDir, fNv));
    vec3 sunV = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
    vec3 Lts = vec3(dot(-sunV, fTv), dot(-sunV, fBv), dot(-sunV, fNv));
    float sunFace = smoothstep(0.02, 0.30, Lts.z) * uSunStrength;
    // low-frequency macro variation kills the tiling of the 1 m albedo sets
    float macro = fVal(f * 0.21 + seed * 11.0) * 0.62 + fVal(f * 0.062 + seed * 4.0) * 0.38;
    float corner = 1.0 - smoothstep(0.0, 0.55, min(f.x, faceW - f.x));

  if (style > 0.5) {
    // ================================================================ bay / floor layout
    float sideM = 0.55;
    float u = f.x - sideM;
    float usable = max(faceW - 2.0 * sideM, 0.5);
    float nB = max(1.0, floor(usable / bayW + 0.35));
    float bay = usable / nB;
    float bi = floor(u / bay);
    float uu = fract(u / bay);
    float inside = step(0.0, u) * step(u, usable);
    float isGround = step(f.y, groundH);
    float yA = f.y - groundH;
    float fi = mix(floor(yA / floorH) + 1.0, 0.0, isGround);
    float vv = mix(fract(yA / floorH), f.y / groundH, isGround);
    float h = mix(floorH, groundH, isGround);
    float nFl = floor((faceH - groundH - 0.10) / floorH + 0.001);
    float floorOk = mix(step(fi, nFl), 1.0, isGround);
    float hCell = fHash21(vec2(bi * 7.0 + faceId * 131.0, fi * 13.0 + seed * 977.0));
    float hCell2 = fHash21(vec2(fi * 3.1 + seed * 311.0, bi * 5.7 + faceId * 71.0));
    float frontFace = step(1.5, faceId) * step(faceId, 2.5);
    // texel footprint relative to one bay: fades the window grid into its area average (anti-moire)
    float lod = smoothstep(0.10, 0.42, px / max(bay, 1.0));

    // small casements, no two bays alike
    float upperBox = step(1.5, wallKind), framed = step(0.5, mod(wallKind + 0.01, 2.0));
    float doorBay = floor(nB * 0.5);
    float isDoor = isGround * (1.0 - upperBox) * step(abs(bi - doorBay), 0.1) * frontFace;
    float blankBay = step(0.80, fHash21(vec2(bi * 3.7 + faceId * 17.0 + seed * 41.0, fi * 9.1 + 2.0))) * (1.0 - isDoor);
    float wW = min(bay * 0.40, mix(0.70, 1.02, hCell2)), wH = mix(0.86, 1.22, fHash21(vec2(seed * 71.0, fi + 5.0)));
    float wC = (1.05 + wH * 0.5) / h;
    wW = mix(wW, 1.06, isDoor); wH = mix(wH, 2.02, isDoor); wC = mix(wC, (2.02 * 0.5 + 0.04) / h, isDoor);
    vec3 frameCol = mix(vec3(0.095, 0.060, 0.036), vec3(0.23, 0.19, 0.145), step(0.6, fract(seed * 13.7)));
    float frameRough = 0.80, frameMet = 0.05;
    // bottle-green crown glass over a dark, lamp-warm room: a dielectric, so the tint is the room behind it and
    // glassRefl scales the analytic sky reflection added below
    vec3 glassTint = mix(vec3(0.018, 0.021, 0.015), vec3(0.036, 0.032, 0.021), hCell2);
    float glassRough = 0.26, glassRefl = 0.36;
    float recessD = mix(0.15, 0.10, isDoor);            // opening depth in metres
    float plinthH = 0.30 * (1.0 - upperBox);            // stone base course

    // ------------------------------------------------------------------ opening + parallax reveal
    vec2 p = vec2((uu - 0.5) * bay, (vv - wC) * h);
    vec2 hwv = vec2(wW, wH) * 0.5;
    vec2 dd = abs(p) - hwv;
    vec2 aa = fwidth(f) * 0.9 + 0.004;
    float topOk = step(f.y + 0.3, faceH);
    float mask = inside * floorOk * topOk * (1.0 - blankBay);
    float openF = fBox2(dd, aa) * mask;

    // parallax into the reveal. invZ is clamped hard (grazing angles otherwise stretch the offset
    // without bound, which serrated the jamb) and the AA width grows with it so the edge stays soft.
    float invZ = 1.0 / max(-ts.z, 0.30);
    vec2 pB = p + ts.xy * (recessD * invZ);           // where the ray meets the glass plane
    vec2 aaB = aa * (1.0 + recessD * invZ * 3.0);
    vec2 dBk = abs(pB) - hwv;
    float openB = fBox2(dBk, aaB);
    // where the ray leaves the opening sideways -> depth of the visible reveal point
    float tx = abs(ts.x) > 1e-4 ? ((ts.x > 0.0 ? hwv.x : -hwv.x) - p.x) / ts.x : 1e5;
    float ty = abs(ts.y) > 1e-4 ? ((ts.y > 0.0 ? hwv.y : -hwv.y) - p.y) / ts.y : 1e5;
    float revD = clamp(-ts.z * min(tx, ty), 0.0, recessD);
    float hitX = step(tx, ty);
    vec3 revN = normalize(mix(-sign(ts.y) * fBv, -sign(ts.x) * fTv, hitX) + fNv * 0.30);
    float reveal = clamp(openF - openF * openB, 0.0, 1.0);

    // frame ring sits at the back of the reveal, glass inside it
    const float frameT = 0.075;
    float innerOpen = fBox2(dBk + frameT, aaB);
    float glass = openF * innerOpen;
    float frame = max(openF * openB - glass, 0.0);

    // leaded quarries, about a hand across; the leads melt into the pane before they can shimmer
    float nx = max(2.0, floor(wW / 0.27 + 0.5)), ny = max(2.0, floor(wH / 0.31 + 0.5));
    vec2 qd = (abs(fract((pB + hwv) / vec2(wW / nx, wH / ny) + 0.5) - 0.5)) * vec2(wW / nx, wH / ny);
    float bars = max(1.0 - smoothstep(0.013 - aaB.x, 0.013 + aaB.x, qd.x), 1.0 - smoothstep(0.013 - aaB.y, 0.013 + aaB.y, qd.y));
    bars *= 1.0 - smoothstep(0.018, 0.060, px);
    bars = max(bars, 1.0 - smoothstep(0.030 - aaB.x, 0.030 + aaB.x, abs(pB.x))) * (1.0 - isDoor);
    bars = clamp(bars, 0.0, 1.0) * (1.0 - lod);
    frame += glass * bars;
    glass *= 1.0 - bars;

    // ------------------------------------------------------------------ recess occlusion + sun shadow
    // ambient: a recessed pane sees a reduced slice of sky. This is the dark head band and the
    // shaded jambs, and because it lands on the INDIRECT term it survives into shadowed facades.
    float rd = max(recessD, 0.04);
    float aoHead = smoothstep(0.0, 2.2, (hwv.y - pB.y) / rd);
    float aoSide = smoothstep(0.0, 1.6, (hwv.x - abs(pB.x)) / rd);
    float aoFoot = smoothstep(0.0, 3.0, (pB.y + hwv.y) / rd);
    float glassAO = mix(0.34, 1.0, aoHead) * mix(0.66, 1.0, aoSide) * mix(0.80, 1.0, aoFoot);
    float revAO = mix(1.0, 0.22, revD / rd);

    // sun: the head/jamb of the reveal throws a hard shadow across the pane
    vec2 pS = pB + Lts.xy * (recessD / max(Lts.z, 0.02));
    float sunLit = fBox2(abs(pS) - hwv, aaB * 1.4);
    float shade = mix(1.0, sunLit, sunFace * 0.92);          // 1 = lit, ~0.08 = shadowed

    // ------------------------------------------------------------------ blinds / doors / glass look
    float blinds = step(0.80, hCell) * (1.0 - isDoor);
    // weathered house paint: verdigris, oxblood, mustard, indigo, tar
    float hueId = floor(fract(seed * 5.37) * 5.0);
    vec3 paintCol = hueId < 0.5 ? vec3(0.060, 0.165, 0.150) : hueId < 1.5 ? vec3(0.215, 0.050, 0.032)
                  : hueId < 2.5 ? vec3(0.290, 0.180, 0.050) : hueId < 3.5 ? vec3(0.050, 0.085, 0.150) : vec3(0.050, 0.038, 0.028);
    vec3 bareWood = vec3(0.150, 0.105, 0.068);
    // boards of the door, and the odd window nailed shut with driftwood
    float dPl = abs(fract(pB.x / 0.21 + 0.5) - 0.5) * 0.21;
    float fine = 1.0 - smoothstep(0.015, 0.06, px);
    vec3 doorCol = mix(paintCol, bareWood, 0.30 + 0.45 * fVal(pB * vec2(9.0, 2.0) + seed * 60.0));
    doorCol *= 1.0 - 0.60 * (1.0 - smoothstep(0.006, 0.020, dPl)) * fine;
    doorCol *= 1.0 - 0.40 * (1.0 - smoothstep(0.05, 0.075, abs(abs(pB.y) - 0.62))) * fine;
    float slat = abs(fract((pB.y + pB.x * 0.16 * (hCell2 - 0.5)) / 0.24) - 0.5) * 0.24;
    vec3 blindCol = bareWood * mix(0.85, 1.7, fHash21(vec2(floor(pB.y / 0.24), hCell * 90.0))) * smoothstep(0.004, 0.020, 0.12 - slat);
    // Dielectric pane: the tint is the dark room behind the glass (never black), the sky lives in
    // the explicit reflection below. metalness 0 keeps it off the dead env probe entirely.
    vec3 gcol = glassTint * (0.72 + 0.56 * hCell2);
    // interior floor: the bottom of a punched window shows a warm-lit room, the top shows sky
    gcol *= mix(vec3(1.26, 1.14, 0.98), vec3(0.92, 0.98, 1.10), smoothstep(-hwv.y, hwv.y, pB.y));
    float gmet = 0.0, grou = glassRough;
    // per-pane reflectivity spread, kept inside 0.82-1.18 so no pane can out-shine its neighbours
    float grefl = glassRefl * (0.82 + 0.36 * fract(hCell * 5.31 + hCell2 * 0.37));
    gcol = mix(gcol, blindCol, blinds);  gmet = mix(gmet, 0.02, blinds);  grou = mix(grou, 0.60, blinds);  grefl = mix(grefl, 0.55, blinds);
    gcol = mix(gcol, doorCol, isDoor);   gmet = mix(gmet, 0.04, isDoor);  grou = mix(grou, 0.55, isDoor);  grefl = mix(grefl, 0.45, isDoor);
    gcol *= mix(1.0, 0.55, 1.0 - shade);

    // ------------------------------------------------------------------ wall detail
    // sill: proud cast-stone shelf with a real, sun-directional drop shadow on the wall below
    float sillT = 0.10, sillProj = 0.14;
    float sillTop = step(-hwv.y - sillT, p.y) * step(p.y, -hwv.y + 0.005) * step(abs(p.x), hwv.x + 0.11) * mask * (1.0 - isDoor);
    float drop = sillProj * clamp(Lts.y / max(Lts.z, 0.06), 0.0, 8.0);
    float latt = -sillProj * clamp(Lts.x / max(Lts.z, 0.06), -8.0, 8.0);
    float below = -(p.y + hwv.y + sillT);
    float sillShadow = step(0.0, below) * (1.0 - smoothstep(drop * 0.55, drop + 0.06, below))
                     * (1.0 - smoothstep(hwv.x + 0.02, hwv.x + 0.16, abs(p.x - latt)))
                     * mask * (1.0 - isDoor) * sunFace;
    float ambSill = step(0.0, below) * (1.0 - smoothstep(0.0, 0.34, below))
                  * (1.0 - smoothstep(hwv.x + 0.02, hwv.x + 0.20, abs(p.x))) * mask * (1.0 - isDoor);
    float grime = (1.0 - smoothstep(0.0, 1.7, below)) * (1.0 - smoothstep(hwv.x * 0.85, hwv.x * 1.15, abs(p.x)))
                * (0.4 + 0.6 * fVal(vec2(p.x * 5.0, bi * 3.0 + seed))) * mask;
    float edgeV = min(vv, 1.0 - vv) * h;
    // plinth: darker base course with a shadow line at its head
    float plinth = plinthH > 0.01 ? 1.0 - smoothstep(plinthH - 0.06, plinthH + 0.06, f.y) : 0.0;
    float plinthLine = plinthH > 0.01 ? (1.0 - smoothstep(0.0, 0.16, abs(f.y - plinthH))) : 0.0;
    // ground-floor head: the first-floor slab / fascia soffit shades the top of the ground storey
    float gfHead = isGround * (1.0 - smoothstep(0.0, 0.55, groundH - f.y)) * inside;

    vec3 wallBase = diffuseColor.rgb;
    // patchy render + weather staining: a 1K plaster map tiled at 3 m mips away to nothing by 30 m,
    // so the mottling that stops a wall reading as a flat colour field has to be procedural
    float stain = fVal(f * vec2(0.9, 0.42) + seed * 23.0);
    float dirtRun = smoothstep(0.55, 1.0, fVal(vec2(f.x * 1.5 + seed * 31.0, 0.5)))
                  * smoothstep(0.0, 0.35, 1.0 - f.y / max(faceH, 1.0));
    diffuseColor.rgb *= 0.80 + 0.40 * macro;
    diffuseColor.rgb *= 0.93 + 0.14 * stain;
    diffuseColor.rgb *= 1.0 - 0.13 * dirtRun;
    roughnessFactor = clamp(roughnessFactor * (0.92 + 0.18 * macro), 0.25, 1.0);
    diffuseColor.rgb *= 1.0 - 0.18 * grime;
    diffuseColor.rgb *= 1.0 - 0.12 * corner;
    diffuseColor.rgb *= 1.0 - 0.34 * ambSill - 0.34 * sillShadow;
    // plinth: cast stone / painted base, clearly a different material from the wall above
    vec3 plinthCol = mix(vec3(0.30, 0.295, 0.285), wallBase * 0.55, 0.35) * (0.86 + 0.26 * macro);
    diffuseColor.rgb = mix(diffuseColor.rgb, plinthCol, plinth * 0.75);
    diffuseColor.rgb *= 1.0 - 0.26 * plinthLine;
    diffuseColor.rgb *= 1.0 - 0.30 * gfHead;
    diffuseColor.rgb *= 0.84 + 0.16 * smoothstep(0.0, 1.8, f.y);
    float portWood = 0.0;                                // timber laid over the wall: frame + shutters
    float gone = 1.0 - smoothstep(0.012, 0.045, px);     // board joints fade out ahead of the window grid
    if (framed > 0.5) {
      // posts on the bay lines, sill and head rails, and one brace leaning across every blank bay
      float hew = 0.018 * (fVal(f * vec2(1.3, 1.3) + seed * 9.0) - 0.5);
      float post = min(abs(fract(u / bay + 0.5) - 0.5) * bay, min(f.x, faceW - f.x) - 0.02);
      float rail = min(edgeV, abs((vv - wC) * h + hwv.y + 0.15));
      float slope = (hCell > 0.5 ? 1.0 : -1.0) * h / bay;
      float brace = abs(p.y + (wC - 0.5) * h - p.x * slope) / sqrt(1.0 + slope * slope) + 4.0 * (1.0 - blankBay * inside);
      float d = min(min(post, rail + 0.015), brace + 0.01) + hew;
      portWood = 1.0 - smoothstep(0.085, 0.085 + aa.x + 0.010, d);
      float cut = (1.0 - smoothstep(0.09, 0.17, d)) * (1.0 - portWood);
      vec3 oak = mix(vec3(0.060, 0.040, 0.027), vec3(0.120, 0.088, 0.060), fVal(f * vec2(7.0, 1.6) + seed * 31.0));
      portWood *= 1.0 - max(openF, 0.0);
      diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.34 * cut), oak, portWood);
    }
    // plank shutters: painted, sun-split, and here and there one gone or hanging off a hinge
    float side = sign(p.x), hS = fHash21(vec2(hCell * 53.0 + side, fi + seed * 19.0));
    float hang = step(0.86, hS) * 0.13;
    vec2 sp = vec2(abs(p.x) - hwv.x - 0.05, p.y);
    sp += vec2(sp.y, -sp.x) * hang;
    float sW = wW * 0.52;
    vec2 sd = abs(sp - vec2(sW * 0.5, 0.0)) - vec2(sW * 0.5, hwv.y + 0.04);
    float shut = fBox2(sd, aa) * mask * (1.0 - isDoor) * step(0.16, hS) * step(0.25, fract(seed * 3.31));
    float boards = abs(fract(sp.x / 0.13 + 0.5) - 0.5) * 0.13;
    vec3 shutCol = mix(paintCol, bareWood, 0.18 + 0.60 * fVal(vec2(sp.x * 24.0, p.y * 2.2) + hS * 70.0));
    shutCol *= 1.0 - 0.55 * (1.0 - smoothstep(0.004, 0.016, boards)) * gone;
    shutCol *= 1.0 + 0.30 * (1.0 - smoothstep(0.045, 0.06, abs(abs(p.y) - hwv.y * 0.6))) * gone;
    float shutSh = fBox2(sd - 0.05, aa * 2.0) * mask * (1.0 - isDoor) * step(0.16, hS) * step(0.25, fract(seed * 3.31));
    diffuseColor.rgb *= 1.0 - 0.38 * shutSh * (1.0 - shut);
    diffuseColor.rgb = mix(diffuseColor.rgb, shutCol, shut);
    portWood = max(portWood, shut);
    // damp climbs out of the ground and rust-coloured salt runs down from the eaves
    float damp = (1.0 - upperBox) * (1.0 - smoothstep(0.2, 1.5, f.y + 0.9 * fVal(vec2(f.x * 0.9, seed * 8.0))));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.56, 0.60, 0.50), damp * 0.8);
    roughnessFactor = mix(roughnessFactor, 0.84, portWood);
    vec3 wallCol = diffuseColor.rgb;
    float wallRough = roughnessFactor, wallMet = metalnessFactor;

    // ------------------------------------------------------------------ composite reveal / sill / frame / glass
    vec3 revCol = wallCol * mix(0.62, 1.0, shade);
    diffuseColor.rgb = mix(diffuseColor.rgb, revCol, reveal);
    roughnessFactor = mix(roughnessFactor, min(1.0, wallRough * 1.05), reveal);
    // sill: a plank, slightly proud, catches the sky
    vec3 sillCol = frameCol * 1.35;
    diffuseColor.rgb = mix(diffuseColor.rgb, sillCol, sillTop * 0.92);
    roughnessFactor = mix(roughnessFactor, 0.62, sillTop * 0.92);
    diffuseColor.rgb = mix(diffuseColor.rgb, frameCol * mix(0.55, 1.0, shade), frame);
    roughnessFactor = mix(roughnessFactor, frameRough, frame);
    metalnessFactor = mix(metalnessFactor, frameMet, frame);
    diffuseColor.rgb = mix(diffuseColor.rgb, gcol, glass);
    roughnessFactor = mix(roughnessFactor, grou, glass);
    metalnessFactor = mix(metalnessFactor, gmet, glass);

    // ------------------------------------------------------------------ explicit sky reflection
    // A vertical pane seen from above points at the ground, where the PMREM sky probe is black: fSkyAt() gives it a dome.
    float paneNdV = clamp(dot(fNv, -vDir), 0.0, 1.0);
    float paneRy = dot(reflect(vDir, fNv), upV);
    vec3 paneSky = fSkyAt(paneRy);
    // within one opening the head sees more sky than the cill: the top-to-bottom gradient the
    // critique asked for, on top of the natural gradient R.y gives down a tall facade
    float paneGrad = 0.74 + 0.52 * smoothstep(-hwv.y, hwv.y, pB.y);
    vec3 paneRefl = paneSky * fSkyFresnel(paneNdV) * paneGrad;
    // the reveal shades its own pane, and a recessed pane sees less of the dome
    float reflOcc = mix(0.55, 1.0, glassAO) * mix(0.72, 1.0, shade);
    float reflW = glass * grefl + (frame * 0.46 + reveal * 0.24) * 0.12;
    // past the LOD crossover the grid dissolves into its area average, so the reflection has to
    // follow it or a tower would lose all specular exactly where it matters most (hero altitude)
    float reflFar = clamp((wW * wH) / max(bay * h, 0.01), 0.0, 0.88) * mask;
    vec3 skyGlaze = paneRefl * reflOcc * mix(reflW, reflFar * 0.26, lod);
    totalEmissiveRadiance += skyGlaze * (1.0 - uInfo);   // info views stay flat-shaded

    // ------------------------------------------------------------------ ambient occlusion of the openings
    float nearN = 1.0 - lod;
    float ao = 1.0;
    ao *= mix(1.0, glassAO, clamp((glass + frame) * nearN, 0.0, 1.0));
    ao *= mix(1.0, revAO, clamp(reveal * nearN, 0.0, 1.0));
    ao *= 1.0 - 0.45 * ambSill * nearN;
    ao *= 1.0 - 0.30 * gfHead;
    ao *= 1.0 - 0.22 * plinthLine;
    ao *= 1.0 - 0.18 * corner;
    gAO = clamp(ao, 0.06, 1.0);

    // normals: reveal side walls face inwards, glass + sill are flat, everything fades at distance
    float gA_pre = clamp((wW * wH) / max(bay * h, 0.01), 0.0, 0.88) * mask;
    normal = normalize(mix(normal, revN, clamp(reveal * nearN, 0.0, 1.0)));
    normal = normalize(mix(normal, fNv, clamp((glass + frame) * nearN, 0.0, 1.0)));
    normal = normalize(mix(normal, normalize(fNv * 0.42 + fBv * 0.92), clamp(sillTop * nearN * 0.30, 0.0, 1.0)));

    gWinMask = clamp((glass + frame) * nearN + gA_pre * lod, 0.0, 1.0);

    // ------------------------------------------------------------------ distance dissolve
    // The far average has to include the frames, or a wall of windows collapses into a black mirror.
    float gA = gA_pre;
    const float frameFrac = 0.20;
    vec3 glassAvg = mix(gcol * 1.25, frameCol, frameFrac);
    float metAvg = mix(gmet, frameMet, frameFrac);
    float rouAvg = mix(grou, frameRough, frameFrac);
    vec3 farCol = mix(wallCol * 0.94, glassAvg, gA);
    diffuseColor.rgb = mix(diffuseColor.rgb, farCol, lod);
    roughnessFactor = mix(roughnessFactor, mix(wallRough, rouAvg, gA), lod);
    metalnessFactor = mix(metalnessFactor, mix(wallMet, metAvg, gA), lod);
    gAO = mix(gAO, 1.0 - 0.16 * gA, lod);

    // ------------------------------------------------------------------ night lights
    float nightOn = smoothstep(0.06, 0.42, uNight);
    float frac = clamp(litBias * 0.68 * nightOn, 0.0, 1.0);
    float lit = smoothstep(frac + 0.06, frac - 0.06, hCell) * (1.0 - isDoor) * nightOn;
    // tallow and whale oil: nothing cooler than amber, and none of it quite steady
    vec3 lc = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.60, 0.26), hCell2);
    float bright = mix(0.22, 0.85, fract(hCell * 17.0)) * mix(1.0, 0.42, blinds);
    bright *= 0.90 + 0.10 * sin(uTime * (5.0 + 6.0 * hCell) + hCell2 * 40.0) * sin(uTime * 2.3 + hCell * 60.0);
    bright *= mix(1.0, 0.35, blinds);
    if (upperBox < 0.5) {                  // street lanterns and open doors on the ground floor
      float wash = exp(-max(vFacade.y, 0.0) * 0.40) * (0.35 + 0.65 * smoothstep(-0.2, 0.9, sin(vFacade.x * 0.41 + seed * 61.0)));
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.47, 0.17) * (0.34 * nightOn * wash);
    }
    float winMask = mix(glass, gA, lod);
    float emiss = clamp(winMask, 0.0, 1.0) * lit * bright;
    totalEmissiveRadiance += lc * emiss * 0.86;
    // spill onto the reveal so lit windows glow into their own opening
    totalEmissiveRadiance += lc * reveal * lit * bright * 0.34 * nearN;
    diffuseColor.rgb = mix(diffuseColor.rgb, lc * 0.14, min(1.0, emiss));
    metalnessFactor *= 1.0 - 0.85 * min(1.0, emiss);
    gAO = mix(gAO, 1.0, min(1.0, emiss));
  } else {
    diffuseColor.rgb *= (0.88 + 0.24 * macro) * (0.84 + 0.16 * smoothstep(0.0, 1.0, f.y));
    diffuseColor.rgb *= 1.0 - 0.10 * corner;
    gAO = 1.0 - 0.16 * corner;
  }
  }
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, vTint * (0.35 + 0.65 * lum), uInfo);
  totalEmissiveRadiance += vTint * 0.12 * uInfo;
}
`;

/**
 * Replacement for <aomap_fragment>. Identical to the stock chunk except:
 *  - the wall AO map is faded out over glazing (gWinMask) — otherwise the masonry AO shows up inside
 *    every reflective pane, which is what made daytime glass read as a dirty grey hole;
 *  - the facade's own recess occlusion (gAO: window head band, jambs, sill underside, plinth line,
 *    parapet upstand) is applied to BOTH indirect diffuse and indirect specular, and it works with
 *    or without an aoMap, so openings stay tucked in even on unshadowed, purely ambient faces.
 */
const AO_FRAG = /* glsl */ `
	float ambientOcclusion = 1.0;
#ifdef USE_AOMAP
	ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	ambientOcclusion = mix( ambientOcclusion, 1.0, clamp( gWinMask, 0.0, 1.0 ) );
#endif
	ambientOcclusion *= clamp( gAO, 0.0, 1.0 );
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT )
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN )
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
`;

/**
 * Shadow-hue correction, injected after <lights_fragment_end> on every buildings material.
 *
 * The scene's sky fill is strongly blue, and on a purely ambient (shadowed) elevation it swamps the
 * wall's own albedo: our shadowed facades measured hue 252-264 deg (lavender) where CS2 holds
 * 32-44 deg. The fix keeps the *luminance* of the indirect term exactly as the lighting produced it
 * and rotates only its chromaticity back towards the material's own, retaining ~22 % of the sky's
 * cast so a shadow still measures cooler in B/R than the sunlit side. A small warm ground bounce is
 * then added, which is the other half of what CS2 does.
 *
 * Written as a replacement for the include so the effects module's wetness hook — which also
 * rewrites <lights_fragment_end> and re-emits the stock chunk first — still composes correctly.
 */
const SHADOW_HUE_FRAG = /* glsl */ `
#include <lights_fragment_end>
{
  const vec3 bLumW = vec3(0.2126, 0.7152, 0.0722);
  vec3 bInd = reflectedLight.indirectDiffuse;
  float bIl = dot(bInd, bLumW);
  vec3 bAlb = diffuseColor.rgb + 0.012;
  float bAl = max(dot(bAlb, bLumW), 1e-4);
  vec3 bNeutral = bAlb * (bIl / bAl);              // same luminance, illuminant forced to white
  reflectedLight.indirectDiffuse = mix(bNeutral, bInd, 0.16);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uGndBounce;
}
`;

/** Injects SHADOW_HUE_FRAG (and the uniform it needs) into a material's fragment shader. */
function patchShadowHue(shader) {
  if (shader.fragmentShader.includes('bLumW')) return;   // never apply the rotation twice
  if (!shader.fragmentShader.includes('uniform vec3 uGndBounce')) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uGndBounce;');
  }
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', SHADOW_HUE_FRAG);
}

function chainKey(material, key) {
  const prev = material.customProgramCacheKey;
  const isDefault = !prev || prev.toString().includes('return \'\'') || prev.toString().length < 40;
  material.customProgramCacheKey = function () { return key + (isDefault ? '' : '|' + prev.call(this)); };
}

/** Procedural facade material patch (see file header). */
export function patchFacade(material) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    if (previous) previous.call(this, shader, renderer);
    Object.assign(shader.uniforms, FACADE_UNIFORMS);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + FACADE_VERT_PARS)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n' + FACADE_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FACADE_FRAG_PARS)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(mix(normal, nonPerturbedNormal, vFaceInfo.z));')
      .replace('#include <emissivemap_fragment>', FACADE_FRAG + '\n#include <emissivemap_fragment>')
      .replace('#include <aomap_fragment>', AO_FRAG);
    patchShadowHue(shader);
  };
  chainKey(material, 'bld-facade-port2');
  return material;
}

/** World-scale UVs for instanced parts. mode: 'xy' (front faces of boxes and panels) or 'long' (beams and boards, along their length). */
export function patchInstanceUv(material, mode, texScale = 1) {
  let expr;
  switch (mode) {
    case 'xy': expr = 'vec2(iSc.x, iSc.y)'; break;
    case 'long': return patchTimberUv(material, texScale);
    default: throw new Error(`patchInstanceUv: unknown mode ${mode}`);
  }
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    if (previous) previous.call(this, shader, renderer);
    shader.uniforms.uGndBounce = FACADE_UNIFORMS.uGndBounce;
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>',
      `#include <uv_vertex>\n${SCALE_GLSL}\n{ vec2 iUv = uv * ${expr} / ${texScale.toFixed(3)};\n${UV_ASSIGN}\n}`);
    patchShadowHue(shader);
  };
  chainKey(material, 'bld-iuv2-' + mode + '-' + texScale.toFixed(2));
  return material;
}

/** Beams, posts and boards: the scan's boards always run along the longer side of each face. */
function patchTimberUv(material, texScale) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    if (previous) previous.call(this, shader, renderer);
    shader.uniforms.uGndBounce = FACADE_UNIFORMS.uGndBounce;
    shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
${SCALE_GLSL}
{
  vec2 tSz = abs(normal.x) > 0.7 ? iSc.zy : abs(normal.y) > 0.7 ? iSc.xz : iSc.xy;
  vec2 iUv = uv * tSz;
  if (tSz.x > tSz.y) iUv = iUv.yx;
  iUv = iUv / ${texScale.toFixed(3)} + fract(instanceMatrix[3].xz * vec2(0.37, 0.53) + instanceMatrix[3].y);
${UV_ASSIGN}
}`);
    patchShadowHue(shader);
  };
  chainKey(material, 'bld-timber-' + texScale.toFixed(2));
  return material;
}

/**
 * Port roofs (thatch, cedar shakes, old clay). The scans carry their own courses, so this only adds what a
 * tiling texture cannot: broad fading, moss on the damp lower slope, soot at the ridge and a dark eave.
 * `fit` maps exactly one tile up the slope (the thatch scan includes its stitched ridge cap).
 */
export function patchPortRoof(material, { scale = 3, fit = false, moss = 0.4 } = {}) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    if (previous) previous.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vRoofUv;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
${SCALE_GLSL}
{
  vec2 sl = vec2(iSc.x, sqrt(iSc.y * iSc.y + 0.25 * iSc.z * iSc.z));
  vec2 mUv = uv * sl;
  float rSeed = fract(dot(instanceMatrix[3].xz, vec2(0.137, 0.271)));
  vRoofUv = vec4(mUv, uv.y, rSeed);
  vec2 iUv = vec2(mUv.x / ${scale.toFixed(3)} + rSeed, ${fit ? 'uv.y * 0.985 + 0.008' : `mUv.y / ${scale.toFixed(3)}`});
${UV_ASSIGN}
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vRoofUv;
float rHash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float rVal(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(rHash(i),rHash(i+vec2(1.,0.)),f.x),mix(rHash(i+vec2(0.,1.)),rHash(i+vec2(1.,1.)),f.x),f.y);}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `
{
  vec2 ruv = vRoofUv.xy + vRoofUv.w * 40.0;
  float slope = vRoofUv.z;
  float broad = rVal(ruv * 0.42), mid = rVal(ruv * 1.7 + 7.0);
  diffuseColor.rgb *= (0.76 + 0.42 * broad) * (0.88 + 0.24 * mid);
  float mossy = smoothstep(0.52, 0.86, broad * 0.6 + mid * 0.5 + 0.22 * (1.0 - slope)) * ${moss.toFixed(2)};
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(0.82, 1.02, 0.46), mossy);
  // a patch of newer or missing covering, one in a few roofs
  vec2 cell = floor(ruv * vec2(0.55, 0.62));
  if (rHash(cell + 3.0) < 0.10) diffuseColor.rgb *= mix(vec3(0.62), vec3(1.34, 1.22, 1.02), step(0.5, rHash(cell + 9.0)));
  diffuseColor.rgb *= 1.0 - 0.34 * (1.0 - smoothstep(0.0, 0.07, slope));
  diffuseColor.rgb *= 1.0 - 0.20 * smoothstep(0.93, 1.0, slope);
}
#include <emissivemap_fragment>`);
    shader.uniforms.uGndBounce = FACADE_UNIFORMS.uGndBounce;
    patchShadowHue(shader);
  };
  chainKey(material, `bld-portroof-${scale.toFixed(2)}-${fit ? 1 : 0}-${moss.toFixed(2)}`);
  return material;
}

/** Per-instance atlas column: attribute aVariant selects one of `cols` columns of the map/emissiveMap. */
export function patchAtlas(material, cols = 8) {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    if (previous) previous.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aVariant;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>\n{ vec2 iUv = vec2((uv.x + aVariant) / ${cols.toFixed(1)}, uv.y);\n${UV_ASSIGN}\n}`);
  };
  chainKey(material, 'bld-atlas-' + cols);
  return material;
}
