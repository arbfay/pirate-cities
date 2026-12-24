/**
 * PBR materials for the streets.
 *
 * Lanes are packed earth that carts have cut into; market streets are cobbles that have lost stones to it; boardwalks,
 * sidewalks and kerbs are timber. The carriageway materials are patched via onBeforeCompile: every vertex carries
 * (lateral, along, distToEndA, distToEndB), so the fragment shader can lay wheel ruts, gutters, weeds and puddles
 * analytically, over a scan and a baked aggregate that gives the ground grain at 40 m.
 * A 4096×1 "info" texture indexed by the per-vertex segment slot tints the selected street without touching geometry.
 */
import * as THREE from 'three';
import { ROAD_TYPES } from './RoadTypes.js';
import { makeRng } from '../../shared/random.js';

const INFO_SLOTS = 4096;

// Poly Haven scans: color, normal, and one ARM map that carries occlusion and roughness. `rmean` is the measured mean of the
// scan's own roughness. three multiplies the map into `material.roughness`, so dividing by it makes the map vary AROUND
// the authored value instead of replacing it.
const TEX_SETS = {
  earth: { dir: '/assets/shared/brown_mud_dry', rmean: 0.53 },
  cobbles: { dir: '/assets/shared/cobblestone_floor_04', rmean: 0.63 },
  boards: { dir: '/assets/shared/old_planks_02', rmean: 0.67 },
};

/** material key → { set, tile (m per texture repeat), linear tint, roughness, normalScale … } */
const MATERIAL_DEFS = {
  // `grain` boosts the aggregate's albedo contrast around `pivot`, the tinted scan's own mean luminance, so stones separate
  // instead of averaging to grey. `coat` is a clearcoat lobe that puts a highlight on the street at a low sun, and
  // `wetCoat`/`wetRough`/`wetAlb` are where the surface goes when it is soaked.
  // `earth` is how much of the surface is bare ground: 1 gives cart ruts, puddles and a weedy crown, a small
  // value gives cobbles with stones missing and mud trodden between them.
  asphalt_local: { set: 'earth', tile: 3.1, linear: [1.75, 1.62, 1.50], roughness: 0.92, normalScale: 1.5, asphalt: 'local', earth: 1.0, detail: 0.45, grain: 0.10, pivot: 0.17, aggTile: 4.2, coat: 0.02, coatR: 0.5, wetRough: 0.20, wetAlb: 0.62 },
  asphalt_avenue: { set: 'cobbles', tile: 2.9, linear: [1.16, 1.04, 0.88], roughness: 0.80, normalScale: 1.7, asphalt: 'avenue', earth: 0.22, detail: 0.18, grain: 0.06, pivot: 0.17, aggTile: 4.2, coat: 0.05, coatR: 0.42, wetRough: 0.18, wetAlb: 0.70 },
  // boardwalks: planks laid across the way you walk, so the scan is turned a quarter
  path: { set: 'boards', tile: 2.3, turn: true, linear: [0.50, 0.37, 0.25], roughness: 0.84, normalScale: 1.4, coat: 0.03, coatR: 0.5, wetRough: 0.34, wetAlb: 0.70 },
  sidewalk: { set: 'boards', tile: 2.3, turn: true, linear: [0.55, 0.40, 0.26], roughness: 0.84, normalScale: 1.5, paved: true, planks: true, coat: 0.03, coatR: 0.5, wetRough: 0.34, wetAlb: 0.70 },
  // the kerb is a squared log; the darkened face still comes from the baked aDark attribute
  curb: { set: 'boards', tile: 1.5, linear: [0.32, 0.21, 0.13], roughness: 0.86, normalScale: 1.2, paved: true, coat: 0.03, coatR: 0.5, wetRough: 0.34, wetAlb: 0.70 },
  granite: { set: 'boards', tile: 1.2, linear: [0.26, 0.18, 0.11], roughness: 0.86, normalScale: 1.2, paved: true, coat: 0.03, coatR: 0.5, wetRough: 0.34, wetAlb: 0.70 },
  // The verge is NOT a lawn: it is the graded roadside slope. Kept dark and dirt-tinted (the mesher bakes a
  // gravel/dirt band and kerb-contact AO into its vertex colour) so no bright smooth band hugs the kerb.
  skirt: { set: 'earth', tile: 3.1, linear: [0.95, 1.12, 0.86], roughness: 0.85, normalScale: 1.25, skirt: true, wet: 0.45, wetRough: 0.55, wetAlb: 0.82 },
};


const GLSL_WET_DECL = /* glsl */ `
uniform float uWetness;        // engine.globalUniforms.uWetness (0 dry … 1 soaked)
uniform float uRoughMean;      // this scan's own roughness-map mean, so the map varies AROUND the base
uniform vec3 uWetTune;         // x = how much this surface responds, y = wet roughness, z = wet albedo factor
`;

/**
 * Replaces <roughnessmap_fragment>: the scan divided by its own mean, so `material.roughness` really is the mean response.
 * GLSL_WET_ROUGH then pulls the lobe down in the rain. Together with the clearcoat the JS side raises, a wet street
 * mirrors the lanterns above it instead of going matte.
 */
const GLSL_ROUGH = /* glsl */ `
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
  roughnessFactor *= clamp( texelRoughness.g / max( uRoughMean, 0.02 ), 0.62, 1.42 );
#endif
`;
const GLSL_WET_ROUGH = '\nroughnessFactor = mix( roughnessFactor, uWetTune.y, rdWet );\n';
const GLSL_WET_ALBEDO = /* glsl */ `
float rdWet = clamp( uWetness * uWetTune.x, 0.0, 1.0 );
diffuseColor.rgb *= mix( 1.0, uWetTune.z, rdWet );
`;

const GLSL_COMMON_FRAG = /* glsl */ `
uniform float uNight;
uniform sampler2D uInfoTex;
varying vec4 vRoad;
varying vec2 vTurns;
varying vec3 vWPos;
varying float vSeg;
varying float vDark;
varying vec2 vRoadUv;   // (lateral, along) in the road's own frame, metres — on the junction fan it is the dominant arm's frame
`;

const GLSL_HEADER_FRAG = /* glsl */ `
uniform float uLaneCenters[6];
uniform int uLaneCount;
uniform float uCwHalf;
uniform float uDetail;
uniform float uGrain;
uniform float uEarth;
uniform float uPivot;
uniform sampler2D uAgg;
uniform vec2 uAggScale;

float rd_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float rd_vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rd_hash(i), rd_hash(i + vec2(1.0, 0.0)), f.x), mix(rd_hash(i + vec2(0.0, 1.0)), rd_hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/** Diffuse stage (after map_fragment): tonal variation, wear, gutters, the ground itself, selection tint. */
const GLSL_GROUND = /* glsl */ `
float rdTrack = 0.0;
float midLane = 0.0;
float rdWet0 = 0.0;      // standing water in the ruts and hollows, whatever the weather
vec3 rdAgg = vec3(0.5);
vec4 rdInfo = texture2D(uInfoTex, vec2((vSeg + 0.5) / ${INFO_SLOTS.toFixed(1)}, 0.5));
{
  float lat = vRoad.x; float dA = vRoad.z; float dB = vRoad.w;
  bool isFan = dA < -5.0e4;
  float macro = 0.5, macro2 = 0.5, macro3 = 0.5;
  #ifdef USE_MAP
  macro = texture2D(map, vWPos.xz * 0.0131 + vec2(0.37, 0.11)).g;
  macro2 = texture2D(map, vWPos.xz * 0.0029 + vec2(0.71, 0.53)).r;
  macro3 = texture2D(map, vWPos.xz * 0.061 + vec2(0.13, 0.83)).b;
  #endif
  if (uGrain > 0.0) {
    // AGGREGATE: 6-14 cm stones baked by makeAggregate, sampled in world space so it never repeats
    // with the road UVs, plus a 11 m cluster octave. This is what the scans cannot deliver at road scale.
    rdAgg = texture2D(uAgg, vWPos.xz * uAggScale.x).rgb;
    float agM = texture2D(uAgg, vWPos.xz * uAggScale.y + vec2(0.37, 0.61)).r;
    diffuseColor.rgb *= (0.70 + 0.62 * rdAgg.r) * (0.84 + 0.32 * agM);
    // chip contrast: push every stone away from the surface's own mean so the stones separate
    float gl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb *= clamp(1.0 + uGrain * (gl - uPivot) / max(uPivot, 1e-3), 0.45, 1.9);
  }
  // low-frequency tonal variation
  diffuseColor.rgb *= (0.85 + 0.30 * macro) * (0.92 + 0.18 * macro2) * (0.80 + 0.41 * macro3);
  if (!isFan && abs(lat) < 500.0) {
    // wheel-track wear: two trodden, darker bands 1.7 m apart per lane, with the lighter dust between them
    float track = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= uLaneCount) break;
      float dl = lat - uLaneCenters[i];
      float u = abs(abs(dl) - 0.85);
      track += exp(-u * u * 3.4);
      midLane += exp(-dl * dl * 5.5);
    }
    rdTrack = clamp(track, 0.0, 1.0);
    midLane = clamp(midLane, 0.0, 1.0);
    // carts turn every way in the last few metres of a dead end: sweep the ruts out before the bulb
    {
      float dDead = min(vTurns.x > 0.5 ? dA : 1e5, vTurns.y > 0.5 ? dB : 1e5);
      rdTrack *= smoothstep(0.0, 9.0, dDead);
      midLane *= smoothstep(0.0, 9.0, dDead);
    }
    diffuseColor.rgb *= 1.0 - rdTrack * (0.17 + 0.11 * macro2);
    diffuseColor.rgb *= 1.0 + 0.045 * midLane * (1.0 - rdTrack);
    // kerb foot: contact AO over 0.45 m plus a 0.7 m gutter stain (dust, oil, leaf litter)
    float toKerb = uCwHalf - abs(lat);
    float ao = 1.0 - smoothstep(0.0, 0.45, toKerb);
    float grime = 1.0 - smoothstep(0.0, 0.7, toKerb);
    diffuseColor.rgb *= (1.0 - 0.64 * ao * ao) * (1.0 - 0.26 * grime);
  }
  // ---------------------------------------------------------------------------------------------
  // JUNCTION FAN, worn in the junction's own frame:
  //   vRoadUv = (lateral, along) of the DOMINANT arm (the mesher textures the fan in that frame),
  //   vTurns.y = the node's own along-coordinate, so clat is the lateral of the CROSS arm,
  //   vDark    = 0 at the node, 1 on the kerb line, so the rim terms follow the real fan boundary.
  else if (isFan) {
    float rlat = vRoadUv.x;                 // lateral in the dominant arm's frame
    float clat = vRoadUv.y - vTurns.y;      // lateral in the crossing arm's frame
    float rim = clamp(vDark, 0.0, 1.0);
    // wheel paths of BOTH approaches, ±0.85 m about every lane centre, exactly as on a segment
    float tr = 0.0, ml = 0.0;
    for (int i = 0; i < 6; i++) {
      if (i >= uLaneCount) break;
      float da = rlat - uLaneCenters[i], db = clat - uLaneCenters[i];
      float ua = abs(abs(da) - 0.85), ub = abs(abs(db) - 0.85);
      tr = max(tr, max(exp(-ua * ua * 3.4), exp(-ub * ub * 3.4)));
      ml = max(ml, max(exp(-da * da * 5.5), exp(-db * db * 5.5)));
    }
    // turning scuff: the quarter-circle every left/right turn sweeps. abs() folds all four corners
    // into one ring test centred on (±cwHalf, ±cwHalf).
    float rt = max(uCwHalf * 0.60, 1.5);
    float dArc = length(vec2(abs(rlat), abs(clat)) - vec2(uCwHalf)) - rt;
    tr = max(tr, exp(-dArc * dArc * 2.4) * 0.72);
    rdTrack = clamp(tr, 0.0, 1.0) * (1.0 - 0.40 * rim);
    midLane = clamp(ml, 0.0, 1.0) * (1.0 - 0.6 * rdTrack);
    // every path crosses the middle, so the core polishes darker; oil drips where traffic stands
    float core = 1.0 - smoothstep(0.10, 0.80, rim);
    float oil = smoothstep(0.52, 0.86, macro3) * core;
    // carts slow down and grind in the last few metres before a crossing
    float brake = smoothstep(0.34, 0.70, rim) * (1.0 - smoothstep(0.70, 0.94, rim)) * rdTrack;
    // the wear must read as CONTRAST, not as an overall dimming: unworn ground keeps its tone and the
    // polished bands drop away from it, so the pad matches the arms' mean while gaining their structure
    diffuseColor.rgb *= 1.0 + 0.11 * (1.0 - rdTrack);
    diffuseColor.rgb *= 1.0 - rdTrack * (0.26 + 0.14 * macro2) - 0.06 * core - 0.14 * oil - 0.09 * brake;
    diffuseColor.rgb *= 1.0 + 0.075 * midLane;
    // extra low-frequency tonal blotching
    diffuseColor.rgb *= (0.90 + 0.23 * macro) * (0.95 + 0.11 * macro3);
    // kerb-foot contact AO and the gutter grime ring, following the fan's real boundary
    float ao = smoothstep(0.87, 1.0, rim);
    float grime = smoothstep(0.54, 1.0, rim);
    diffuseColor.rgb *= (1.0 - 0.62 * ao * ao) * (1.0 - 0.34 * grime);
  }
  // ---------------------------------------------------------------------------------------------
  // THE GROUND ITSELF. Lanes are packed earth that carts have cut into; market streets are cobbles that
  // have lost stones to it. Both share one field of hollows, so mud and puddles run on across junctions.
  {
    vec2 w = vWPos.xz;
    float n1 = rd_vnoise(w * 0.22), n2 = rd_vnoise(w * 0.71 + 11.0), n3 = rd_vnoise(w * 2.9 + 5.0);
    float hollow = n1 * 0.62 + n2 * 0.30 + n3 * 0.08;
    // two ruts per lane, wandering a hand's breadth so they never look ruled
    float rut = isFan ? rdTrack * 0.45 : rdTrack * (0.55 + 0.45 * n2);
    float bare = clamp(uEarth + (1.0 - uEarth) * smoothstep(0.60, 0.78, hollow + 0.10 * rut), 0.0, 1.0);
    vec3 dust = vec3(0.225, 0.170, 0.115), loam = vec3(0.092, 0.068, 0.047);
    vec3 soil = mix(dust, loam, clamp(0.25 + 0.65 * rut + 0.5 * (n2 - 0.5), 0.0, 1.0)) * (0.78 + 0.44 * n3);
    diffuseColor.rgb = uEarth > 0.9 ? diffuseColor.rgb * clamp(dot(soil, vec3(0.3, 0.59, 0.11)) / 0.150, 0.42, 1.5) : mix(diffuseColor.rgb, soil, bare * 0.86);
    // weeds hold on where no wheel runs: the crown of the lane and the foot of the boardwalk
    float edge = isFan ? smoothstep(0.80, 1.0, clamp(vDark, 0.0, 1.0)) : 1.0 - smoothstep(0.1, 1.15, uCwHalf - abs(lat));
    float crown = isFan ? 0.0 : (1.0 - smoothstep(0.15, 0.62, abs(lat))) * step(0.9, uEarth);
    float weed = clamp((edge * 1.1 + crown * 0.85) * smoothstep(0.42, 0.70, n2 * 0.6 + n3 * 0.5), 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.110, 0.030) * (0.7 + 0.9 * n3), weed * 0.72);
    // rainwater that never quite drains
    float pool = smoothstep(0.655, 0.705, hollow + 0.085 * rut - 0.10 * weed - (uEarth > 0.9 ? 0.0 : 0.055)) * (uEarth > 0.9 ? 1.0 : 0.55);
    float damp = smoothstep(0.56, 0.66, hollow + 0.085 * rut) * bare;
    diffuseColor.rgb *= 1.0 - 0.42 * damp;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.050, 0.038, 0.026), pool * 0.80);
    rdWet0 = pool;
  }
  // selection tint
  diffuseColor.rgb = mix(diffuseColor.rgb, rdInfo.rgb, rdInfo.a);
}
`;

/** Sidewalks: no two boards alike. */
const GLSL_PLANKS = /* glsl */ `
{
  // one greyer, one newer, one gone soft. Boards lie across the walk, 23 cm wide.
  float board = floor(vRoadUv.y / 0.2305);
  float h = fract(sin(board * 12.9898 + floor(vSeg + 0.5) * 3.17) * 43758.5453);
  diffuseColor.rgb *= 0.74 + 0.50 * h;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.12, 0.84), step(0.90, h));
  diffuseColor.rgb *= 1.0 - 0.45 * step(h, 0.055);
}
`;
const GLSL_PAVED = /* glsl */ `
vec4 rdInfo = texture2D(uInfoTex, vec2((vSeg + 0.5) / ${INFO_SLOTS.toFixed(1)}, 0.5));
diffuseColor.rgb *= 1.0 - vDark;
diffuseColor.rgb = mix(diffuseColor.rgb, rdInfo.rgb, rdInfo.a * 0.6);
`;
const VERT_ATTRS = '#include <common>\nattribute vec4 aRoad;\nattribute vec2 aTurns;\nattribute float aSeg;\nattribute float aDark;\nvarying vec4 vRoad;\nvarying vec2 vTurns;\nvarying vec3 vWPos;\nvarying float vSeg;\nvarying float vDark;\nvarying vec2 vRoadUv;';
const VERT_BODY = '#include <begin_vertex>\nvRoad = aRoad;\nvTurns = aTurns;\nvSeg = aSeg;\nvDark = aDark;\nvRoadUv = uv;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;';

// aggregate detail normal: a second, world-space sample of the asphalt normal map at ≈0.5 m tiling. Roads are
// near-horizontal so a world (x, 0, z) perturbation rotated into view space is a faithful approximation.
const GLSL_DETAIL_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  // relief of the baked aggregate: this is what makes the low sun rake across the stones instead of
  // sliding over a flat plane, so the surface reads as three-dimensional at 40-80 m
  vec3 dw = vec3(rdAgg.g * 2.0 - 1.0, 0.0, rdAgg.b * 2.0 - 1.0) * (uDetail * (1.0 - 0.30 * rdTrack));
  normal = normalize(normal + (viewMatrix * vec4(dw, 0.0)).xyz);
}
normal = normalize(mix(normal, nonPerturbedNormal, rdWet0 * 0.96));
`;

function asphaltUniforms(type, shared, def) {
  const laneCenters = new Float32Array(6);
  const lanes = [];
  for (const off of type.laneOffsets) lanes.push(off, -off);
  lanes.slice(0, 6).forEach((v, i) => { laneCenters[i] = v; });
  return {
    uLaneCenters: { value: laneCenters },
    uLaneCount: { value: Math.min(6, lanes.length) },
    uCwHalf: { value: type.cwHalf },
    uDetail: { value: def.detail },
    uGrain: { value: def.grain },
    uEarth: { value: def.earth },
    uPivot: { value: def.pivot },
    uAgg: shared.uAgg,
    // x = aggregate repeats per metre (1/3.2 m → 6-14 cm stones), y = the macro cluster octave (1/11 m)
    uAggScale: { value: new THREE.Vector2(1 / def.aggTile, 1 / (def.aggTile * 3.4)) },
    uNight: shared.uNight,
    uInfoTex: shared.uInfoTex,
    ...wetUniforms(def, shared),
  };
}

/** roughness-map normalisation + the wet response, shared by every road material. */
function wetUniforms(def, shared) {
  const set = TEX_SETS[def.set];
  return {
    uWetness: shared.uWetness,
    uRoughMean: { value: (set && set.rmean) || 0.5 },
    uWetTune: { value: new THREE.Vector3(def.wet == null ? 1 : def.wet, def.wetRough == null ? 0.30 : def.wetRough, def.wetAlb == null ? 0.80 : def.wetAlb) },
  };
}

function patchAsphalt(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERT_ATTRS).replace('#include <begin_vertex>', VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_WET_DECL + GLSL_COMMON_FRAG + GLSL_HEADER_FRAG)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + GLSL_WET_ALBEDO + GLSL_GROUND)
      // ruts are polished by wheels, the rest is not
      .replace('#include <roughnessmap_fragment>', GLSL_ROUGH
        + '\nroughnessFactor = min(1.4, roughnessFactor - 0.13 * rdTrack);'
        + '\nroughnessFactor = mix(roughnessFactor, 0.42, uNight * 0.30 * (1.0 - rdWet) * (1.0 - uEarth));'
        + '\nroughnessFactor = mix(roughnessFactor, 0.17, rdWet0);'      // any smoother and the sun in a puddle dazzles
        + GLSL_WET_ROUGH + '\nroughnessFactor = clamp(roughnessFactor, 0.045, 1.0);')
      .replace('#include <normal_fragment_maps>', GLSL_DETAIL_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += rdInfo.rgb * (rdInfo.a * 0.22);');
  };
  material.customProgramCacheKey = () => 'roads-street-v2';
  material.userData.roadUniforms = uniforms;
  return material;
}

function patchPaved(material, shared, def) {
  const uniforms = { uNight: shared.uNight, uInfoTex: shared.uInfoTex, ...wetUniforms(def, shared) };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', VERT_ATTRS).replace('#include <begin_vertex>', VERT_BODY);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_WET_DECL + GLSL_COMMON_FRAG)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + GLSL_WET_ALBEDO + (def.planks ? GLSL_PLANKS : '') + GLSL_PAVED)
      .replace('#include <roughnessmap_fragment>', GLSL_ROUGH + GLSL_WET_ROUGH + '\nroughnessFactor = clamp(roughnessFactor, 0.045, 1.0);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += rdInfo.rgb * (rdInfo.a * 0.15);');
  };
  material.customProgramCacheKey = () => 'roads-paved-v6' + (def.planks ? '-planks' : '');
  material.userData.roadUniforms = uniforms;
  return material;
}

/** The verge and the boardwalks carry no road attributes: they only need the roughness normalisation and the wet response. */
function patchPlain(material, shared, def) {
  const uniforms = wetUniforms(def, shared);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + GLSL_WET_DECL)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + GLSL_WET_ALBEDO)
      .replace('#include <roughnessmap_fragment>', GLSL_ROUGH + GLSL_WET_ROUGH + '\nroughnessFactor = clamp(roughnessFactor, 0.045, 1.0);');
  };
  material.customProgramCacheKey = () => 'roads-plain-v1';
  material.userData.roadUniforms = uniforms;
  return material;
}

/**
 * A tileable aggregate whose stones are 6-14 cm at the tiling used, so they survive minification and still read as stone at
 * 60 m, where a scan has averaged to a flat colour.
 *
 * R = albedo modulation (chip lightness, mean ≈ 0.5) · G,B = the matching surface normal's x,z (0.5 = flat).
 * Deterministic from `seed`; sampled in world space so it never repeats with the road UVs.
 */
function makeAggregate(seed) {
  const rng = makeRng(seed);
  const S = 512, N = S * S;
  const h = new Float32Array(N);
  const alb = new Float32Array(N);
  for (let i = 0; i < N; i++) { const n = rng(); h[i] = n * 0.10; alb[i] = 0.40 + n * 0.14; }
  // three size bands of chips: coarse aggregate, grit, sand. Some stones are pale quartz, some dark basalt.
  const bands = [[520, 4.0, 8.5, 1.0], [1900, 2.0, 4.2, 0.75], [5200, 0.9, 2.0, 0.5]];
  for (const [count, r0, r1, hAmp] of bands) {
    for (let k = 0; k < count; k++) {
      const cx = rng() * S, cy = rng() * S, r = r0 + rng() * (r1 - r0);
      const tone = 0.26 + rng() * 0.56;          // pale quartz … dark basalt
      const rise = hAmp * (0.35 + rng() * 0.65);
      const ri = Math.ceil(r) + 1;
      for (let dy = -ri; dy <= ri; dy++) {
        for (let dx = -ri; dx <= ri; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > r) continue;
          const w = Math.sqrt(Math.max(0, 1 - (d / r) * (d / r)));
          const x = (((cx + dx) | 0) % S + S) % S, y = (((cy + dy) | 0) % S + S) % S;
          const i = y * S + x;
          h[i] = Math.max(h[i], rise * w);
          alb[i] = alb[i] * (1 - w * 0.9) + tone * w * 0.9;
        }
      }
    }
  }
  // scattered voids so the surface is not a uniform gravel field
  for (let k = 0; k < 260; k++) {
    const cx = rng() * S, cy = rng() * S, r = 3 + rng() * 11;
    const ri = Math.ceil(r);
    for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      const d = Math.hypot(dx, dy); if (d > r) continue;
      const w = (1 - d / r) ** 2;
      const i = ((((cy + dy) | 0) % S + S) % S) * S + ((((cx + dx) | 0) % S + S) % S);
      alb[i] *= 1 - 0.45 * w;
      h[i] *= 1 - 0.6 * w;
    }
  }
  const data = new Uint8Array(N * 4);
  const at = (x, y) => h[(((y % S) + S) % S) * S + (((x % S) + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      // Sobel of the height field → tangent-space normal xz (the strength is applied in the shader)
      const gx = at(x + 1, y) - at(x - 1, y);
      const gy = at(x, y + 1) - at(x, y - 1);
      data[i * 4] = Math.round(Math.min(1, Math.max(0, alb[i])) * 255);
      data[i * 4 + 1] = Math.round(Math.min(1, Math.max(0, -gx * 3.2 + 0.5)) * 255);
      data[i * 4 + 2] = Math.round(Math.min(1, Math.max(0, -gy * 3.2 + 0.5)) * 255);
      data[i * 4 + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export class RoadMaterials {
  constructor(engine) {
    this.engine = engine;
    this.materials = new Map();
    // info texture: one RGBA8 pixel per segment slot (alpha 0 = no tint)
    this.infoData = new Uint8Array(INFO_SLOTS * 4);
    this.infoTex = new THREE.DataTexture(this.infoData, INFO_SLOTS, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.infoTex.minFilter = this.infoTex.magFilter = THREE.NearestFilter;
    this.infoTex.wrapS = this.infoTex.wrapT = THREE.ClampToEdgeWrapping;
    this.infoTex.colorSpace = THREE.NoColorSpace;
    this.infoTex.needsUpdate = true;
    this.aggregate = makeAggregate(90210);
    // uWetness is the ENGINE's global uniform: one write by the environment module reaches every road
    // material, and declaring it here makes the environment hook skip its own declaration (see ARCHITECTURE §3).
    this.shared = {
      uNight: { value: 0 }, uInfoTex: { value: this.infoTex }, uAgg: { value: this.aggregate },
      uWetness: engine.globalUniforms.uWetness,
    };
    this.wetness = -1;

    for (const [key, def] of Object.entries(MATERIAL_DEFS)) {
      // A clearcoat lobe needs MeshPhysicalMaterial, and USE_CLEARCOAT is baked into the program, so the
      // coat must exist from the first compile — a dry street keeps a small one and rain
      // only raises it, which costs no recompile when the weather turns.
      const m = def.coat
        ? new THREE.MeshPhysicalMaterial({ roughness: def.roughness, metalness: 0, clearcoat: def.coat, clearcoatRoughness: def.coatR, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
        : new THREE.MeshStandardMaterial({ roughness: def.roughness, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      m.color.setRGB(def.linear[0], def.linear[1], def.linear[2], THREE.LinearSRGBColorSpace);
      m.name = 'roads/' + key;
      if (def.skirt) {
        // vertex alpha fades the verge into the terrain; rgb carries the terrain ground tint at the toe
        m.transparent = true;
        m.vertexColors = true;
        m.depthWrite = true;
        m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
      }
      // the effects module's global wet hook patches these materials too; halving its share keeps the
      // combined darkening at 55 % instead of stacking to 24 %, while its puddles,
      // rain rings and snow still work
      m.userData.wetness = 0.5;
      if (def.asphalt) patchAsphalt(m, asphaltUniforms(ROAD_TYPES[def.asphalt], this.shared, def));
      else if (def.paved) patchPaved(m, this.shared, def);
      else patchPlain(m, this.shared, def);
      engine.registerMaterial(m);
      this.materials.set(key, m);
    }
  }

  get(key) {
    return this.materials.get(key) || this.materials.get('curb');
  }

  /** Per-frame: the dew sheen of the night. */
  setNight(f) { this.shared.uNight.value = f; }

  /**
   * Rain: the water film is a smooth dielectric layer over the rough aggregate, which is exactly a
   * clearcoat lobe. `uWetness` already drives roughness and albedo inside the shaders; this raises the
   * coat so a wet street MIRRORS the lamps and the sky instead of merely going darker.
   */
  setWetness(w) {
    w = Math.min(1, Math.max(0, w || 0));
    if (Math.abs(w - this.wetness) < 0.004) return;
    this.wetness = w;
    for (const [key, m] of this.materials) {
      const def = MATERIAL_DEFS[key];
      if (!def || !def.coat || !m.isMeshPhysicalMaterial) continue;
      const k = w * (def.wet == null ? 1 : def.wet);
      m.clearcoat = def.coat + (1 - def.coat) * k;
      m.clearcoatRoughness = def.coatR * (1 - k) + 0.045 * k;
    }
  }

  /** Write one slot of the info texture: `color` THREE.Color (sRGB), alpha 0..1. Call commitInfo() afterwards. */
  setInfoSlot(slot, color, alpha) {
    if (slot <= 0 || slot >= INFO_SLOTS) return;
    const d = this.infoData, i = slot * 4;
    if (!alpha) { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; return; }
    const c = _lin.copy(color).convertSRGBToLinear();
    d[i] = Math.round(Math.min(1, c.r) * 255); d[i + 1] = Math.round(Math.min(1, c.g) * 255); d[i + 2] = Math.round(Math.min(1, c.b) * 255);
    d[i + 3] = Math.round(Math.min(1, alpha) * 255);
  }
  clearInfo() { this.infoData.fill(0); }
  commitInfo() { this.infoTex.needsUpdate = true; }

  /** Load the PBR texture sets and attach them to the materials (sRGB albedo, linear data maps). */
  async load(assets) {
    const aniso = this.engine.maxAnisotropy;
    const sets = {};
    await Promise.all(Object.entries(TEX_SETS).map(async ([name, { dir }]) => {
      sets[name] = await assets.loadPBR({ map: `${dir}/color.jpg`, normalMap: `${dir}/normal.jpg`, roughnessMap: `${dir}/arm.jpg`, aoMap: `${dir}/arm.jpg` }, { anisotropy: aniso });
    }));
    for (const [key, def] of Object.entries(MATERIAL_DEFS)) {
      const m = this.materials.get(key);
      const t = sets[def.set];
      const rep = 1 / def.tile;
      for (const slot of ['map', 'normalMap', 'roughnessMap', 'aoMap']) {
        if (!t[slot]) continue;
        const tex = t[slot].clone();
        tex.repeat.set(rep, rep);
        if (def.turn) tex.rotation = Math.PI / 2;
        tex.needsUpdate = true;
        m[slot] = tex;
      }
      if (m.normalMap) m.normalScale.set(def.normalScale, def.normalScale);
      if (m.aoMap) m.aoMapIntensity = 0.7;
      m.needsUpdate = true;
    }
  }

  dispose() {
    for (const m of this.materials.values()) m.dispose();
    this.infoTex.dispose();
    this.aggregate.dispose();
  }
}
const _lin = new THREE.Color();
