import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * Cached asset loading. All paths are relative to /public, e.g. assets.loadTexture('/assets/shared/Grass004/color.jpg').
 */
export class AssetLoader {
  constructor(renderer, events, maxAnisotropy) {
    this.events = events;
    this.manager = new THREE.LoadingManager();
    this.manager.onProgress = (url, loaded, total) => events?.emit('assets:progress', { url, loaded, total });
    this.manager.onError = (url) => console.warn('[assets] failed to load', url);
    this.textureLoader = new THREE.TextureLoader(this.manager);
    this.gltfLoader = new GLTFLoader(this.manager);
    this.cache = new Map();
    this.maxAnisotropy = maxAnisotropy ?? renderer?.capabilities.getMaxAnisotropy() ?? 1;
  }

  /**
   * @param {string} url
   * @param {{srgb?:boolean, repeat?:[number,number]|number, anisotropy?:number, flipY?:boolean, wrap?:THREE.Wrapping}} opts
   */
  loadTexture(url, opts = {}) {
    const key = 'tex:' + url + JSON.stringify(opts);
    if (this.cache.has(key)) return this.cache.get(key);
    const p = new Promise((resolve, reject) => {
      this.textureLoader.load(url, (tex) => {
        tex.colorSpace = opts.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = tex.wrapT = opts.wrap ?? THREE.RepeatWrapping;
        if (opts.repeat != null) {
          const r = Array.isArray(opts.repeat) ? opts.repeat : [opts.repeat, opts.repeat];
          tex.repeat.set(r[0], r[1]);
        }
        tex.anisotropy = opts.anisotropy ?? this.maxAnisotropy;
        if (opts.flipY != null) tex.flipY = opts.flipY;
        tex.needsUpdate = true;
        resolve(tex);
      }, undefined, reject);
    });
    this.cache.set(key, p);
    return p;
  }

  /**
   * Load a PBR texture set. `files` maps material slots to URLs:
   * { map, normalMap, roughnessMap, metalnessMap, aoMap, displacementMap, emissiveMap, alphaMap }
   * Returns an object with loaded textures (missing entries are omitted).
   */
  async loadPBR(files, opts = {}) {
    const entries = Object.entries(files).filter(([, url]) => !!url);
    const results = await Promise.all(entries.map(([slot, url]) => this.loadTexture(url, { ...opts, srgb: slot === 'map' || slot === 'emissiveMap' }).catch(() => null)));
    const out = {};
    entries.forEach(([slot], i) => { if (results[i]) out[slot] = results[i]; });
    return out;
  }

  loadGLTF(url) {
    const key = 'gltf:' + url;
    if (this.cache.has(key)) return this.cache.get(key);
    const p = new Promise((resolve, reject) => this.gltfLoader.load(url, resolve, undefined, reject));
    this.cache.set(key, p);
    return p;
  }
}
