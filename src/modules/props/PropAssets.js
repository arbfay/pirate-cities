/**
 * props — asset & material library.
 *
 * Loads the shared CC0 models a harbour is littered with (casks, crates, chests, cannon, lanterns), builds
 * every procedural prop and material the module uses, and registers each lit material with the engine
 * before the first render (ARCHITECTURE §3) so CSM shadows and the environment hooks apply.
 *
 * The result is a map of "kinds": id → { parts:[{geometry, material, cast, receive, tint}],
 * lodParts, lodDist, maxDist, cap, radius }. The renderer turns each part into one InstancedMesh.
 */
import * as THREE from 'three';
import { bakeModel } from '../../shared/bakeModel.js';
import { buildPalm, makeFrondTexture, makePalmBarkTexture } from '../../shared/palm.js';
import { makeRng } from '../../shared/random.js';
import { makeFlagMaterial, makeJollyRogerTexture } from '../../shared/flag.js';
import {
  makeLeafCardTexture, makeBarkTexture, makeHaloTexture,
  makeGrassCardTexture, makeContactTexture, makeLightPoolTexture, makeSoilDecalTexture,
} from './PropTextures.js';
import { makeTree, makeHaloQuad, makeShrub } from './PropGeometry.js';
import { makeGroundQuad, makeGrassTuft, makeRock } from './PropDressing.js';
import * as pirate from './PirateProps.js';
import * as work from './WorkProps.js';

const SHARED = '/assets/shared/';

/** Scanned props: kind id → model, real-world scale, and how it is drawn. */
const MODELS = {
  barrel: { id: 'wine_barrel_01', scale: 1.1, maxDist: 210, cap: 520 },
  crate_a: { id: 'wooden_crate_01', scale: 1.5, maxDist: 190, cap: 320 },
  crate_b: { id: 'wooden_crate_02', scale: 1.5, maxDist: 190, cap: 320 },
  basket: { id: 'wicker_basket_02', scale: 1.7, maxDist: 110, cap: 200, cast: false },
  bucket: { id: 'wooden_bucket_02', scale: 1.4, maxDist: 100, cap: 200, cast: false },
  chest: { id: 'treasure_chest', scale: 1.0, maxDist: 150, cap: 80 },
  cannon: { id: 'cannon_01', scale: 1.0, maxDist: 320, cap: 120 },
};
/** Past this many metres casks and guns swap to a built stand-in: there are hundreds of them in view. */
const LOD_NEAR = 32;

/** Materials that never need to reach the shadow map: every caster costs one draw call per cascade. */
const NO_CAST = new Set([
  'lamp_glow', 'fire', 'fire_night', 'net', 'cork', 'rope', 'stone', 'bone', 'fruit_a', 'fruit_b', 'leaf_dry',
  'tuft_a', 'tuft_b', 'tuft_c', 'tuft_flower', 'bed', 'contact', 'lightpool',
]);

/** Largest distance from the local origin any vertex of the kind reaches (frustum culling). */
function kindRadius(parts) {
  let r = 0;
  for (const p of parts) {
    const bs = p.geometry.boundingSphere;
    if (!bs) continue;
    r = Math.max(r, bs.center.length() + bs.radius);
  }
  return r || 1;
}

/**
 * Vegetation albedo. Two rounds ago foliage measured 4.8x too bright at 1.2x reference chroma;
 * the correction overshot to 2-7x too DARK (crown Y 0.008 against cs2_04's 0.047-0.056). These are
 * the two numbers that land it in the middle — raise them and the whole canopy moves together.
 */
const FOLIAGE_GAIN = 2.05;
const GRASS_GAIN = 1.30;
/** Night ambient floor for vegetation: a crown under a streetlight is dim, never a black cutout. */
const NIGHT_FLOOR = 0.05;
/** Peak linear radiance of a streetlamp's ground pool (MAX-blended, so this is a hard ceiling). */
const POOL_PEAK = 0.15;

/** Drawn larger than life [across, up], to go with the chunky houses. Whatever has to meet its neighbour, as a fence does, keeps its size. */
const LARGER = [[/^palm/, 1.4, 1.18], [/^(tree|bush)/, 1.35, 1.25], [/^(barrel|crate|basket|bucket|chest|sacks|rope_coil|anchor|shot|cannon)/, 1.25, 1.25]];

export class PropAssets {
  constructor(ctx) {
    this.ctx = ctx;
    this.engine = ctx.engine;
    this.kinds = new Map();
    this.materials = new Map();
    this.nightMaterials = [];      // { mat, intensity } — emissive scaled by nightFactor
    this.shared = {
      uTime: { value: 0 },
      uNight: { value: 0 },
      uWind: { value: new THREE.Vector3(0.7, 0.7, 0.5) },   // xz = direction, z-comp = strength
      uNightFloor: { value: NIGHT_FLOOR },
    };
    this.modelSizes = {};
    this.lampHeight = pirate.LANTERN_AT.y + 0.35;
    this.disposables = [];
  }

  mat(key, material) {
    material.name = 'props/' + key;
    this.engine.registerMaterial(material);
    this.materials.set(key, material);
    return material;
  }

  /**
   * Night ambient floor. Vegetation lit only by the sun goes to pure black the moment the sun sets,
   * and the p4 critic caught crowns rendering as black cutouts beside daylight-green ones in the
   * same frame. This adds a small albedo-scaled term that only exists at night, so a crown outside
   * every light pool still reads as a dim canopy instead of a hole in the sky.
   * Wraps any onBeforeCompile the material already carries (the wind sway).
   */
  nightLit(material) {
    const prev = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey;
    material.customProgramCacheKey = () => `${prevKey ? prevKey.call(material) : 'props'}-nl2`;
    material.onBeforeCompile = (sh, renderer) => {
      if (prev) prev.call(material, sh, renderer);
      sh.uniforms.uNight = this.shared.uNight;
      sh.uniforms.uNightFloor = this.shared.uNightFloor;
      sh.fragmentShader = `uniform float uNight;\nuniform float uNightFloor;\n${sh.fragmentShader}`
        .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
  totalEmissiveRadiance += mix(diffuseColor.rgb, min(dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)), 0.4) * vec3(0.60, 0.85, 0.95), 0.7) * uNight * uNightFloor;`);
    };
    return material;
  }

  /** Wind sway for card foliage: object-space displacement growing with height, phased by the
   *  instance's world position so a row of street trees never breathes in unison. */
  sway(material, key, amp, minY) {
    material.customProgramCacheKey = () => `props-sway-${key}`;
    material.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.shared.uTime;
      sh.uniforms.uWind = this.shared.uWind;
      sh.vertexShader = `uniform float uTime;\nuniform vec3 uWind;\n${sh.vertexShader}`
        .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
  #ifdef USE_INSTANCING
    vec3 swayOrigin = instanceMatrix[3].xyz;
  #else
    vec3 swayOrigin = vec3(0.0);
  #endif
  float swayPh = swayOrigin.x * 0.21 + swayOrigin.z * 0.17;
  float swayH = max(0.0, transformed.y - ${minY.toFixed(2)});
  float swayA = ${amp.toFixed(3)} * uWind.z * swayH;
  float swayT = sin(uTime * 1.15 + swayPh) * 0.7 + sin(uTime * 2.31 + swayPh * 1.7) * 0.3;
  transformed.x += swayT * swayA * uWind.x;
  transformed.z += swayT * swayA * uWind.y;`);
    };
    return material;
  }

  async load() {
    const q = this.engine.quality;
    const aniso = this.engine.maxAnisotropy;

    /* ---------------------------------------------------------- textures */
    const leafA = makeLeafCardTexture(512, 2201, 104, 0.28, 0);
    const leafB = makeLeafCardTexture(512, 3307, 86, 0.24, 0);
    const blossom = makeLeafCardTexture(512, 5501, 106, 0.24, 2);
    const shrub = makeLeafCardTexture(512, 4409, 98, 0.31, 1);
    const bark = makeBarkTexture(4111);
    const halo = makeHaloTexture();
    const frond = makeFrondTexture(), palmBark = makePalmBarkTexture();
    const net = pirate.makeNetTexture(), roger = makeJollyRogerTexture();
    this.disposables.push(leafA, leafB, blossom, shrub, bark, halo, frond, palmBark, net, roger);
    for (const t of [leafA, leafB, blossom, shrub, frond]) t.anisotropy = aniso;
    const planks = await this.ctx.assets.loadPBR({
      map: `${SHARED}old_planks_02/color.jpg`, normalMap: `${SHARED}old_planks_02/normal.jpg`,
      roughnessMap: `${SHARED}old_planks_02/arm.jpg`,
    }, { anisotropy: aniso });

    const reed = await this.ctx.assets.loadPBR({
      map: `${SHARED}reed_roof_03/color.jpg`, normalMap: `${SHARED}reed_roof_03/normal.jpg`, roughnessMap: `${SHARED}reed_roof_03/arm.jpg`,
    }, { anisotropy: aniso });

    /* --------------------------------------------------------- materials */
    const S = (o) => new THREE.MeshStandardMaterial(o);
    this.mat('bark', S({ map: bark, color: 0xcfc4ae, roughness: 0.88, metalness: 0, vertexColors: true }));

    // card foliage: alpha-cut, double sided, vertex colour = baked crown AO (× per-instance tint)
    // roughness 0.70: a leaf has a waxy cuticle, so the canopy carries a broad
    // specular sheen off the sky probe. At 0.88-0.90 it sampled the PMREM as a uniform blur and the
    // whole crown read as matte cardboard.
    const foliage = (map, colour) => S({
      map, alphaTest: 0.38, side: THREE.DoubleSide, color: colour,
      roughness: 0.70, metalness: 0, vertexColors: true, envMapIntensity: 1.15,
    });
    // albedo is deliberately well under white: CS2 daytime foliage sits near Y 0.05 — near-black in
    // silhouette with colour only on the sunlit tops. White-albedo leaf cards are what made our
    // greens read 4.8x too bright against the reference.
    const F = (m) => { m.color.multiplyScalar(FOLIAGE_GAIN); return m; };
    this.nightLit(this.sway(this.mat('leaves', F(foliage(leafA, 0xa8c47c))), 'leaf', 0.055, 2.0));
    this.nightLit(this.sway(this.mat('leaves_b', F(foliage(leafB, 0xa2c078))), 'leaf', 0.055, 2.0));
    this.nightLit(this.sway(this.mat('blossom', F(foliage(blossom, 0xcdc6bd))), 'leaf', 0.05, 1.4));
    this.nightLit(this.sway(this.mat('shrub_leaf', F(foliage(shrub, 0xa4c07a))), 'shrub', 0.012, 0.2));
    this.nightLit(this.sway(this.mat('frond', F(foliage(frond, 0x9caa62))), 'palm', 0.022, 2.0));
    this.nightLit(this.mat('palm_bark', S({ map: palmBark, color: 0xd6cab4, roughness: 0.92, vertexColors: true })));

    // timber: the same plank scan the houses use, so a barrow and a wall weather alike
    const timber = (r, g, b) => S({ ...planks, color: new THREE.Color().setRGB(r, g, b), roughness: 1, normalScale: new THREE.Vector2(1.4, 1.4) });
    this.mat('wood', timber(0.50, 0.33, 0.19));
    this.mat('paint', timber(0.92, 0.88, 0.82));               // boat strakes, tinted per instance
    this.mat('canvas', S({ color: 0xd8d8d8, roughness: 0.95, side: THREE.DoubleSide }));   // awnings, tinted per stall
    this.mat('thatch', S({ ...reed, color: new THREE.Color(0.82, 0.54, 0.24), roughness: 1 }));
    this.mat('leaf_dry', S({ color: 0x6f4a22, roughness: 0.92, side: THREE.DoubleSide }));   // tobacco hung up to cure
    this.mat('log', S({ map: bark, color: 0xb9a68c, roughness: 0.92 }));
    this.mat('dyewood', S({ map: this.materials.get('wood').map, color: new THREE.Color(0.47, 0.13, 0.065), roughness: 0.8 }));   // heartwood of logwood
    this.mat('block', S({ color: 0x8d8574, roughness: 0.94, flatShading: true }));
    this.mat('dark', new THREE.MeshBasicMaterial({ color: 0x060504 }));
    this.mat('ore', S({ color: 0x3f6b58, roughness: 0.78 }));       // copper, gone green
    this.mat('rope', S({ color: 0x8f7a54, roughness: 0.95 }));
    this.mat('sack', S({ color: 0xa8946c, roughness: 0.98 }));
    this.mat('cork', S({ color: 0x8a5f3a, roughness: 0.9 }));
    this.mat('fruit_a', S({ color: 0xc9781f, roughness: 0.6 }));
    this.mat('fruit_b', S({ color: 0x6f8a2b, roughness: 0.6 }));
    this.mat('bone', S({ color: 0xcfc4a4, roughness: 0.75 }));
    this.mat('fish', S({ color: 0x9c9a8c, roughness: 0.42, metalness: 0.15 }));
    this.mat('iron', S({ color: 0x24211e, roughness: 0.62, metalness: 0.75, envMapIntensity: 1.1 }));
    this.nightLit(this.mat('net', S({ map: net, alphaTest: 0.35, side: THREE.DoubleSide, color: 0xc9b58a, roughness: 0.95 })));

    this.mat('jolly_roger', makeFlagMaterial(roger, this.shared.uTime));

    // open flame. `fire` always burns; `fire_night` is struck at dusk and shrinks to nothing by day
    for (const [key, always] of [['fire', 1], ['fire_night', 0]]) {
      const m = this.mat(key, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.customProgramCacheKey = () => `props-${key}-v1`;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.shared.uTime;
        sh.uniforms.uNight = this.shared.uNight;
        sh.vertexShader = `uniform float uTime;\nuniform float uNight;\nvarying float vFlame;\n${sh.vertexShader}`
          .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
  vFlame = uv.y;
  float flamePh = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
  float lick = uv.y * uv.y;
  transformed.x += lick * 0.07 * sin(uTime * 9.0 + flamePh + position.y * 6.0);
  transformed.z += lick * 0.07 * sin(uTime * 7.3 + flamePh * 1.4 + position.y * 7.0);
  transformed.y += lick * 0.10 * sin(uTime * 11.0 + flamePh);
  ${always ? '' : 'transformed *= step(0.12, uNight);'}`);
        sh.fragmentShader = `varying float vFlame;\n${sh.fragmentShader}`
          .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
  diffuseColor.rgb = mix(vec3(2.6, 1.25, 0.32), vec3(1.5, 0.20, 0.02), smoothstep(0.0, 0.85, vFlame));
  diffuseColor.a = 1.0 - smoothstep(0.55, 1.0, vFlame);`);
      };
    }
    // candle behind horn panes
    const glow = this.mat('lamp_glow', S({ color: 0x3a2a14, roughness: 0.4, emissive: 0xffa748, emissiveIntensity: 0 }));
    this.nightMaterials.push({ mat: glow, intensity: 7.0 });

    /* ------------------------------------------- ground cover & lot dressing */
    // four undergrowth species: fine lawn, tall meadow, dry weed, wildflower. A lawn is never one
    // flat green in a reference frame — it is a patchwork of these four at different albedos.
    const TUFTS = ['tuft_a', 'tuft_b', 'tuft_c', 'tuft_flower'];
    const tuftTex = TUFTS.map((_, i) => makeGrassCardTexture(256, 2207 + i * 613, i));
    for (const t of tuftTex) { t.anisotropy = aniso; this.disposables.push(t); }
    TUFTS.forEach((k, i) => {
      this.sway(this.mat(k, S({
        // a low alpha cut keeps thin blades alive through minification: at 0.42 a tuft 30 m away
        // mips away to nothing and the lawn goes back to being one flat green
        map: tuftTex[i], alphaTest: 0.28, side: THREE.DoubleSide,
        color: new THREE.Color(0xcedea4).multiplyScalar(GRASS_GAIN),
        roughness: 0.85, metalness: 0, envMapIntensity: 1.1,
      })), 'tuft', 0.06, 0.0);
      this.nightLit(this.materials.get(k));
    });
    this.mat('stone', S({ color: 0x8a8780, roughness: 0.70, metalness: 0 }));

    // dug beds by the cottage wall
    const bedTex = makeSoilDecalTexture(256, 337);
    bedTex.anisotropy = aniso;
    this.disposables.push(bedTex);
    this.mat('bed', S({
      map: bedTex, color: 0xd2c4b0, alphaTest: 0.5, roughness: 0.90, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));

    // unlit ground decals. `contact` multiplies the ground in linear space, which is the ambient
    // occlusion a 2 k shadow cascade cannot resolve: it is what stops a prop reading as pasted on.
    // `lightpool` adds the warm pool a luminaire lays on the pavement after dark.
    const contactTex = makeContactTexture(128);
    const poolTex = makeLightPoolTexture(256);
    this.disposables.push(contactTex, poolTex);
    this.contactMaterial = this.mat('contact', new THREE.MeshBasicMaterial({
      map: contactTex, blending: THREE.MultiplyBlending, transparent: true, opacity: 1,
      premultipliedAlpha: true,          // three requires it for MultiplyBlending; alpha is 1 anyway
      depthWrite: false, fog: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));
    // MAX blend, not additive: three overlapping discs per luminaire plus the neighbouring lamps
    // used to stack 4-6 additive layers and blow the pavement to Y 0.35 (CS2 lit asphalt: 0.059).
    // max() makes a pool an upper bound on the pavement, so a street of lamps can never exceed one
    // lamp's brightness however many pools overlap. Strength rides on `color`, not `opacity`.
    this.poolMaterial = this.mat('lightpool', new THREE.MeshBasicMaterial({
      map: poolTex, color: 0x000000, transparent: true, opacity: 1,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      depthWrite: false, fog: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    }));

    // halo billboards around lit luminaires (unlit, additive, NO_AO layer)
    this.haloMaterial = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: halo }, uColor: { value: new THREE.Color(1.0, 0.62, 0.28) }, uIntensity: { value: 0 } },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 origin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float s = length(instanceMatrix[0].xyz);
          vec4 mv = modelViewMatrix * origin;
          mv.xy += position.xy * s;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap; uniform vec3 uColor; uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          vec4 t = texture2D(uMap, vUv);
          gl_FragColor = vec4(uColor * t.rgb * t.a * uIntensity, t.a * uIntensity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    /* ------------------------------------------------------------ models */
    const load = (id) => this.ctx.assets.loadGLTF(`${SHARED}models/${id}/${id}.glb`)
      .catch((e) => { console.warn('[props] model missing:', id, e && e.message); return null; });
    const [lantern, ...loaded] = await Promise.all(['wooden_lantern_01', ...Object.values(MODELS).map((m) => m.id)].map(load));
    const adopt = (gltf, opts) => {
      const baked = bakeModel(gltf.scene, opts);
      for (const p of baked.parts) {
        if (p.material.map) p.material.map.anisotropy = aniso;
        this.engine.registerMaterial(p.material);
      }
      return baked;
    };

    /* ------------------------------------------------------------- kinds */
    const dd = Math.min(1.35, Math.max(0.55, q.density));
    const K = (id, parts, opts = {}) => {
      const list = parts.filter((p) => p.geometry && p.material);
      if (!list.length) return null;
      const [, wide, tall] = LARGER.find(([ids]) => ids.test(id)) || [null, 1, 1];
      const kind = {
        id, wide, tall,
        parts: list,
        lodParts: opts.lodParts || null,
        lodDist: (opts.lodDist || 90) * dd,
        maxDist: (opts.maxDist || 150) * dd,
        cap: Math.max(24, Math.round((opts.cap || 400) * dd)),
        radius: kindRadius(list) * Math.max(wide, tall),
        tint: !!opts.tint,
        reflected: !!opts.reflected,
        noAo: !!opts.noAo,
        nightOnly: !!opts.nightOnly,
        items: [],
      };
      this.kinds.set(id, kind);
      return kind;
    };
    const P = (geos, o = {}) => Object.entries(geos).map(([mk, geometry]) => ({
      geometry,
      material: this.materials.get(mk),
      cast: o.cast !== false && !NO_CAST.has(mk),
      receive: o.receive !== false,
      tint: Array.isArray(o.tintMat) ? o.tintMat.includes(mk) : o.tintMat === mk,
    })).filter((p) => p.material);

    // --- trees: broad shade trees, frangipani, and three coconut palms
    for (const [id, style, seed, leafMat] of [
      ['tree_broad', 0, 17, 'leaves'], ['tree_broad_b', 0, 91, 'leaves_b'], ['tree_small', 2, 73, 'blossom'],
    ]) {
      const remap = ({ leaves, blossom, ...rest }) => ({ ...rest, [leafMat]: leaves || blossom });
      K(id, P(remap(makeTree(seed, style)), { tintMat: leafMat }), {
        lodParts: P(remap(makeTree(seed, style, 1)), { tintMat: leafMat }),
        lodDist: 62, maxDist: 430, cap: 380, tint: true,
      });
    }
    ['palm_a', 'palm_b', 'palm_c'].forEach((id, i) => {
      const grow = (lod) => {
        const { trunk, foliage: crown } = buildPalm(makeRng(501 + i * 37), { tall: [7.2, 9.0, 5.4][i], lod });
        crown.computeBoundingSphere(); trunk.computeBoundingSphere();
        return P({ palm_bark: trunk, frond: crown }, { tintMat: 'frond' });
      };
      K(id, grow(0), { lodParts: grow(1), lodDist: 95, maxDist: 460, cap: 320, tint: true });
    });
    K('bush_a', P(makeShrub(311, 0), { cast: false, tintMat: 'shrub_leaf' }), { maxDist: 165, cap: 700, tint: true });
    K('bush_b', P(makeShrub(733, 1), { cast: false, tintMat: 'shrub_leaf' }), { maxDist: 165, cap: 700, tint: true });

    // --- scanned props
    Object.entries(MODELS).forEach(([id, spec], i) => {
      if (!loaded[i]) return;
      const { parts, size } = adopt(loaded[i], { scale: spec.scale });
      const list = parts.map((p) => ({ ...p, cast: spec.cast !== false, receive: true, tint: false }));
      const far = id === 'barrel' ? P(pirate.makeFarBarrel(size)) : id === 'cannon' ? P(pirate.makeFarCannon()) : null;
      this.modelSizes[id] = [+size.x.toFixed(2), +size.y.toFixed(2), +size.z.toFixed(2)];
      K(id, list, { maxDist: spec.maxDist, cap: spec.cap, ...(far ? { lodParts: far, lodDist: LOD_NEAR } : {}) });
    });

    // --- built props. Tinting the timber keeps two barrows side by side from matching board for board.
    const W = (id, geos, opts = {}) => K(id, P(geos, { tintMat: opts.tintMat || 'wood', cast: opts.cast }), { tint: true, ...opts });
    const post = W('lantern_post', pirate.makeLanternPost(), { maxDist: 260, cap: 200 });
    if (lantern) {
      const at = pirate.LANTERN_AT;
      for (const p of adopt(lantern, { scale: at.scale }).parts) {
        p.geometry.translate(at.x, at.y, at.z);
        p.geometry.computeBoundingSphere();
        post.parts.push({ ...p, cast: false, receive: true, tint: false });
      }
    }
    W('torch', pirate.makeTorch(), { maxDist: 240, cap: 160 });
    W('plank_bench', pirate.makePlankBench(), { maxDist: 140, cap: 240 });
    W('fence_drift', pirate.makeDriftFence(5), { maxDist: 125, cap: 640 });
    W('fence_drift_b', pirate.makeDriftFence(23), { maxDist: 125, cap: 640 });
    W('palisade', pirate.makeDriftFence(41, true), { maxDist: 150, cap: 460 });
    W('net_rack', pirate.makeNetRack(), { maxDist: 200, cap: 160 });
    W('fish_rack', pirate.makeFishRack(), { maxDist: 170, cap: 120 });
    W('handcart', pirate.makeHandcart(), { maxDist: 180, cap: 160 });
    W('timber_stack', pirate.makeTimberStack(), { maxDist: 210, cap: 140 });
    W('coop', pirate.makeCoop(), { maxDist: 170, cap: 160 });
    W('pillory', pirate.makePillory(), { maxDist: 200, cap: 24 });
    W('fingerpost', pirate.makeFingerpost(), { maxDist: 150, cap: 60 });
    W('cookfire', pirate.makeCookfire(), { maxDist: 170, cap: 60 });
    W('field_hut', pirate.makeFieldHut(), { maxDist: 520, cap: 60 });
    W('drying_shed', pirate.makeDryingShed(), { maxDist: 520, cap: 60 });
    W('log_pile', work.makeLogPile(), { maxDist: 420, cap: 80 });
    W('saw_pit', work.makeSawPit(), { maxDist: 300, cap: 60 });
    W('dye_pile', work.makeDyePile(), { maxDist: 320, cap: 90 });
    W('block_stack', work.makeBlockStack(), { maxDist: 420, cap: 90 });
    W('sheerlegs', work.makeSheerlegs(), { maxDist: 620, cap: 60 });
    W('mine_head', work.makeMineHead(), { maxDist: 520, cap: 40 });
    W('ore_heap', work.makeOreHeap(), { maxDist: 360, cap: 60 });
    W('scarecrow', pirate.makeScarecrow(), { maxDist: 170, cap: 60 });
    W('stall', pirate.makeStall(), { maxDist: 220, cap: 160, tintMat: 'canvas' });
    W('duckboard', pirate.makeDuckboard(), { maxDist: 130, cap: 1100, cast: false });
    W('rowboat', pirate.makeRowboat(), { maxDist: 260, cap: 160, tintMat: 'paint' });
    K('anchor', P(pirate.makeAnchor()), { maxDist: 180, cap: 60 });
    K('sacks', P(pirate.makeSacks()), { maxDist: 140, cap: 260 });
    K('rope_coil', P(pirate.makeRopeCoil()), { maxDist: 100, cap: 260 });
    K('shot', P(pirate.makeShot(), { cast: false }), { maxDist: 110, cap: 80 });
    K('black_flag', P(pirate.makeBlackFlag()), { maxDist: 420, cap: 24 });

    // --- ground cover: short-range, hard-capped, per-instance tinted
    TUFTS.forEach((k, i) => {
      K(k, P(makeGrassTuft(1301 + i * 197, i, k), { cast: false, tintMat: k }),
        { maxDist: 80, cap: 3000, tint: true, noAo: true });
    });
    K('rock_small', P(makeRock(457), { cast: false }), { maxDist: 95, cap: 260 });
    K('bed', P(makeGroundQuad('bed'), { cast: false }), { maxDist: 135, cap: 460, noAo: true });
    K('contact', P(makeGroundQuad('contact'), { cast: false, receive: false }),
      { maxDist: 130, cap: 2000, noAo: true });
    K('lightpool', P(makeGroundQuad('lightpool'), { cast: false, receive: false }),
      { maxDist: 260, cap: 700, noAo: true, nightOnly: true });

    // halo billboards (own kind, unlit + additive)
    K('halo', [{ geometry: makeHaloQuad(), material: this.haloMaterial, cast: false, receive: false, tint: false }],
      { maxDist: 340, cap: 320 });

    return this.kinds;
  }

  /** Drive night state: emissive luminaires, halo strength, signal cycle time, wind. */
  setNight(nightFactor, elapsed, env) {
    this.shared.uNight.value = nightFactor;
    this.shared.uTime.value = elapsed;
    if (env && env.wind) {
      const s = typeof env.windStrength === 'number' ? env.windStrength : 0.6;
      this.shared.uWind.value.set(env.wind.x || 0.7, env.wind.y || 0.7, 0.35 + 0.9 * s);
    }
    for (const { mat, intensity } of this.nightMaterials) mat.emissiveIntensity = intensity * nightFactor;
    if (this.haloMaterial) this.haloMaterial.uniforms.uIntensity.value = 0.85 * nightFactor;
    // linear peak radiance of a lantern's pool: tallow and whale oil, so amber
    if (this.poolMaterial) this.poolMaterial.color.setRGB(1.0, 0.66, 0.34).multiplyScalar(POOL_PEAK * nightFactor);
  }

  dispose() {
    for (const t of this.disposables) t.dispose();
    for (const m of this.materials.values()) m.dispose();
    if (this.haloMaterial) this.haloMaterial.dispose();
    for (const k of this.kinds.values()) {
      for (const p of k.parts) p.geometry.dispose();
      if (k.lodParts) for (const p of k.lodParts) p.geometry.dispose();
    }
    this.kinds.clear();
  }
}
