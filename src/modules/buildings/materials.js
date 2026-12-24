/**
 * Material library for the buildings module. Every entry is a lit MeshStandardMaterial built from CC0 scans
 * (public/assets/shared), patched for instanced world-scale UVs (or the procedural walls) and registered with the engine
 * for cascaded shadows. Wetness comes from the effects module's global material hook: never patch uWetness here.
 */
import * as THREE from 'three';
import { makeRng } from '../../shared/random.js';
import { patchFacade, patchInstanceUv, patchAtlas, patchPortRoof, FACADE_UNIFORMS } from './facadeShader.js';

const S = '/assets/shared/';
/** Scans from Poly Haven (CC0). One ARM map serves occlusion and roughness. */
const SETS = { planks: 'weathered_brown_planks', limewash: 'damaged_plaster', stone: 'coral_stone_wall', timber: 'old_planks_02', thatch: 'reed_roof_03', shakes: 'roof_slates_02', terracotta: 'roof_09' };

/**
 * Hanging-board atlas: eight emblems cut in worn paint. Trade signs of the period were pictures, not words.
 * Order: skull, tankard, anchor, fish, bell, key, ship, cutlasses.
 */
export const SIGN_EMBLEMS = 8;
function makeEmblemAtlas() {
  const n = 128, c = document.createElement('canvas');
  c.width = n * SIGN_EMBLEMS; c.height = n;
  const g = c.getContext('2d'), rng = makeRng(1680);
  const boards = ['#1d1a17', '#5b2a1c', '#1f3a40', '#7a6236', '#3b2417', '#223220', '#23344e', '#491c18'];
  const ink = ['#d9cda8', '#e0b75f', '#d8cfae', '#26333a', '#d9a441', '#cfb070', '#dccfa7', '#cfc9b4'];
  g.lineCap = g.lineJoin = 'round';
  const shape = [
    () => { g.beginPath(); g.arc(64, 52, 25, 0, 7); g.fill(); g.fillRect(50, 66, 28, 17); g.lineWidth = 8;
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(64 - 34 * s, 80); g.lineTo(64 + 34 * s, 108); g.stroke(); }
      g.fillStyle = boards[0]; for (const s of [-1, 1]) { g.beginPath(); g.arc(64 + 10 * s, 52, 7, 0, 7); g.fill(); }
      g.fillRect(56, 72, 3, 11); g.fillRect(63, 72, 3, 11); g.fillRect(70, 72, 3, 11); },
    () => { g.fillRect(38, 42, 42, 58); g.lineWidth = 8; g.strokeRect(80, 54, 18, 30); g.fillStyle = '#efe6cd';
      for (const [x, y, r] of [[44, 38, 11], [59, 33, 13], [75, 38, 11]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } },
    () => { g.lineWidth = 9; g.beginPath(); g.moveTo(64, 38); g.lineTo(64, 102); g.moveTo(44, 50); g.lineTo(84, 50); g.stroke();
      g.beginPath(); g.arc(64, 72, 32, 0.25, Math.PI - 0.25); g.stroke(); g.lineWidth = 6; g.beginPath(); g.arc(64, 28, 9, 0, 7); g.stroke(); },
    () => { g.beginPath(); g.ellipse(58, 64, 34, 17, 0, 0, 7); g.fill(); g.beginPath(); g.moveTo(84, 64); g.lineTo(112, 44); g.lineTo(106, 64); g.lineTo(112, 84); g.fill();
      g.fillStyle = boards[3]; g.beginPath(); g.arc(40, 59, 4, 0, 7); g.fill(); },
    () => { g.beginPath(); g.moveTo(34, 92); g.quadraticCurveTo(46, 78, 46, 56); g.arc(64, 48, 18, Math.PI, 0); g.quadraticCurveTo(82, 78, 94, 92); g.fill();
      g.beginPath(); g.arc(64, 100, 7, 0, 7); g.fill(); g.fillRect(60, 20, 8, 12); },
    () => { g.lineWidth = 9; g.beginPath(); g.arc(64, 38, 15, 0, 7); g.stroke(); g.beginPath(); g.moveTo(64, 53); g.lineTo(64, 106); g.moveTo(64, 104); g.lineTo(82, 104); g.moveTo(64, 88); g.lineTo(78, 88); g.stroke(); },
    () => { g.beginPath(); g.moveTo(22, 78); g.lineTo(106, 78); g.lineTo(92, 102); g.lineTo(38, 102); g.fill(); g.fillRect(61, 22, 6, 56);
      g.beginPath(); g.moveTo(70, 28); g.quadraticCurveTo(108, 50, 70, 72); g.fill(); g.beginPath(); g.moveTo(57, 34); g.quadraticCurveTo(28, 52, 57, 70); g.fill(); },
    () => { g.lineWidth = 8; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(64 - 34 * s, 28); g.quadraticCurveTo(64 + 14 * s, 50, 64 + 30 * s, 98); g.stroke();
      g.lineWidth = 6; g.beginPath(); g.moveTo(64 + 12 * s, 92); g.lineTo(64 + 38 * s, 80); g.stroke(); g.lineWidth = 8; } },
  ];
  shape.forEach((draw, i) => {
    g.save(); g.translate(i * n, 0);
    g.fillStyle = boards[i]; g.fillRect(0, 0, n, n);
    g.strokeStyle = ink[i]; g.lineWidth = 4; g.strokeRect(7, 7, n - 14, n - 14);
    g.fillStyle = g.strokeStyle = ink[i]; draw();
    // salt and sun: scratches in the board's own colour, then a grain of dark flecks
    for (let k = 0; k < 150; k++) {
      g.fillStyle = k % 3 ? 'rgba(20,14,9,0.28)' : boards[i];
      g.fillRect(rng() * n, rng() * n, 2 + rng() * 15, 0.6 + rng() * 1.5);
    }
    g.restore();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Staves and iron hoops wrapped once round a barrel. */
function makeCooperage() {
  const w = 128, h = 128, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d'), rng = makeRng(77);
  for (let i = 0; i < 16; i++) {
    const l = 26 + rng() * 13;
    g.fillStyle = `hsl(${24 + rng() * 8} ${30 + rng() * 14}% ${l}%)`; g.fillRect(i * 8, 0, 8, h);
    g.fillStyle = 'rgba(18,10,5,0.7)'; g.fillRect(i * 8, 0, 1, h);
    for (let k = 0; k < 9; k++) { g.fillStyle = `rgba(${rng() < 0.5 ? '255,214,160' : '20,10,4'},0.10)`; g.fillRect(i * 8 + 1 + rng() * 6, rng() * h, 1, 12 + rng() * 40); }
  }
  for (const y of [0.13, 0.30, 0.66, 0.83]) {
    g.fillStyle = '#2b2826'; g.fillRect(0, y * h, w, 6);
    g.fillStyle = 'rgba(190,150,110,0.35)'; g.fillRect(0, y * h, w, 1);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y * h + 6, w, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Tarred fishing net, knotted on the diagonal. */
function makeNetAlpha() {
  const n = 128, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, n, n);
  g.strokeStyle = '#fff'; g.lineWidth = 4.5;
  for (let i = -4; i <= 8; i++) for (const s of [1, -1]) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32 + s * n, n); g.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export async function createMaterials(ctx) {
  const { engine, assets } = ctx, loaded = {};
  await Promise.all(Object.entries(SETS).map(async ([key, id]) => {
    const at = `${S}${id}/`;
    loaded[key] = await assets.loadPBR({ map: at + 'color.jpg', normalMap: at + 'normal.jpg', roughnessMap: at + 'arm.jpg', aoMap: at + 'arm.jpg' }, { anisotropy: engine.maxAnisotropy });
  }));
  FACADE_UNIFORMS.uRoofMap.value = loaded.timber.map || null;

  const mats = {};
  const finish = (key, mat) => {
    // Wetness / snow come from the effects module's global material hook (engine.addMaterialHook);
    // do NOT patch uWetness locally — the environment hook already declares that uniform.
    engine.registerMaterial(mat);
    mat.name = 'buildings/' + key;
    mats[key] = mat;
    return mat;
  };
  const std = (set, extra = {}) => new THREE.MeshStandardMaterial({ ...loaded[set], roughness: 1, metalness: 0, ...extra });

  // Walls: the facade patch cuts casements, shutters and timber framing into these three. normalScale is pushed well
  // above 1: at the 40-70 m a player actually uses, a 1K plaster normal at default strength is invisible.
  const facade = (key, set, extra) => finish(key, patchFacade(std(set, { normalScale: new THREE.Vector2(1.9, 1.9), ...extra })));
  facade('planks', 'planks', { roughness: 1 });
  facade('limewash', 'limewash', { roughness: 1, normalScale: new THREE.Vector2(1.5, 1.5) });
  facade('stone', 'stone', { roughness: 1 });
  // Roofs. A thatch tile covers one whole slope, so the scan's own ridge cap lands on the ridge.
  const nrm = (k) => ({ normalScale: new THREE.Vector2(k, k) });
  finish('thatch', patchPortRoof(std('thatch', nrm(1.6)), { scale: 3.4, fit: true, moss: 0.22 }));
  finish('shakes', patchPortRoof(std('shakes', nrm(1.7)), { scale: 3.0, moss: 0.24 }));
  finish('terracotta', patchPortRoof(std('terracotta', nrm(1.5)), { scale: 2.6, moss: 0.16 }));
  // Loose timber, cloth, cooperage and the small things that hang off a pirate's house.
  finish('timber', patchInstanceUv(std('timber'), 'long', 1.6));
  finish('fabric', new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, side: THREE.DoubleSide }));
  finish('barrel', new THREE.MeshStandardMaterial({ map: makeCooperage(), roughness: 0.78 }));
  finish('iron', new THREE.MeshStandardMaterial({ color: 0x2a2725, roughness: 0.58, metalness: 0.55 }));
  finish('lamp', new THREE.MeshStandardMaterial({ color: 0x8a5a26, emissive: 0xff9a3c, emissiveIntensity: 0, roughness: 0.4 }));
  finish('sign', patchAtlas(new THREE.MeshStandardMaterial({ map: makeEmblemAtlas(), roughness: 0.82 }), SIGN_EMBLEMS));
  finish('net', patchInstanceUv(new THREE.MeshStandardMaterial({ color: 0x6d5c40, roughness: 0.95, alphaMap: makeNetAlpha(), alphaTest: 0.4, side: THREE.DoubleSide }), 'xy', 0.9));
  return { mats, uniforms: FACADE_UNIFORMS };
}
