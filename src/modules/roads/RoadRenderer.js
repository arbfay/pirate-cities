/**
 * Turns the network into meshes. Geometry is cached per segment / per junction as raw typed arrays
 * and batched per 256 m tile and material, so a change only re-tessellates the touched segments and
 * re-merges the tiles they live in.
 */
import * as THREE from 'three';
import { mergeRaw } from './GeomBuilder.js';
import { buildSegmentPieces, buildJunctionPieces, layoutFor } from './RoadMesher.js';

const TILE = 256;
const CAST_SHADOW = new Set(['curb', 'granite']);

export class RoadRenderer {
  constructor(ctx, network, materials) {
    this.ctx = ctx;
    this.engine = ctx.engine;
    this.world = ctx.world;
    this.network = network;
    this.materials = materials;
    this.quality = ctx.engine.quality.density;
    this.castShadows = ctx.engine.quality.name !== 'low';
    this.group = new THREE.Group();
    this.group.name = 'roads';
    ctx.scene.add(this.group);
    this.pieces = new Map(); // key → { tile, byMat }
    this.tiles = new Map(); // tileKey → { members:Set<key>, meshes:Map<mat,Mesh>, group }
    this.stats = { tiles: 0, meshes: 0, lastFlushMs: 0 };
  }

  get dirty() {
    const n = this.network;
    return n.dirtySegments.size > 0 || n.dirtyNodes.size > 0 || n.removedSegments.size > 0 || n.removedNodes.size > 0;
  }

  flush() {
    if (!this.dirty) return;
    const t0 = performance.now();
    const net = this.network;
    const affected = new Set();
    for (const id of net.removedSegments) this._drop('s:' + id, affected);
    for (const id of net.removedNodes) this._drop('n:' + id, affected);
    for (const id of net.dirtySegments) {
      const seg = net.segments.get(id);
      if (!seg) { this._drop('s:' + id, affected); continue; }
      this._set('s:' + id, buildSegmentPieces(seg, net, this.world, this.quality), affected);
    }
    for (const id of net.dirtyNodes) {
      const node = net.nodes.get(id);
      if (!node) { this._drop('n:' + id, affected); continue; }
      this._set('n:' + id, buildJunctionPieces(node, net, this.world), affected);
    }
    net.clearDirty();
    for (const tk of affected) this._rebuildTile(tk);
    this.stats.tiles = this.tiles.size;
    let meshes = 0;
    for (const t of this.tiles.values()) meshes += t.meshes.size;
    this.stats.meshes = meshes;
    this.stats.lastFlushMs = +(performance.now() - t0).toFixed(1);
  }

  _tileKey(bbox) {
    const cx = (bbox.minX + bbox.maxX) / 2, cz = (bbox.minZ + bbox.maxZ) / 2;
    return Math.floor(cx / TILE) + ',' + Math.floor(cz / TILE);
  }

  _drop(key, affected) {
    const p = this.pieces.get(key);
    if (!p) return;
    this.pieces.delete(key);
    const tile = this.tiles.get(p.tile);
    if (tile) { tile.members.delete(key); affected.add(p.tile); }
  }

  _set(key, piece, affected) {
    this._drop(key, affected);
    if (!piece) return;
    const tk = this._tileKey(piece.bbox);
    let tile = this.tiles.get(tk);
    if (!tile) {
      tile = { members: new Set(), meshes: new Map(), group: new THREE.Group() };
      tile.group.name = 'roads-tile-' + tk;
      tile.group.matrixAutoUpdate = false;
      this.group.add(tile.group);
      this.tiles.set(tk, tile);
    }
    tile.members.add(key);
    this.pieces.set(key, { tile: tk, byMat: piece.byMat });
    affected.add(tk);
  }

  _rebuildTile(tk) {
    const tile = this.tiles.get(tk);
    if (!tile) return;
    const byMat = new Map();
    for (const key of tile.members) {
      const p = this.pieces.get(key);
      if (!p) continue;
      for (const [mat, raw] of p.byMat) {
        if (!byMat.has(mat)) byMat.set(mat, []);
        byMat.get(mat).push(raw);
      }
    }
    for (const [mat, mesh] of tile.meshes) {
      if (!byMat.has(mat)) { tile.group.remove(mesh); mesh.geometry.dispose(); tile.meshes.delete(mat); }
    }
    for (const [mat, raws] of byMat) {
      const geo = mergeRaw(raws, layoutFor(mat));
      if (!geo) continue;
      let mesh = tile.meshes.get(mat);
      if (!mesh) {
        mesh = new THREE.Mesh(geo, this.materials.get(mat));
        mesh.name = 'roads/' + mat;
        mesh.receiveShadow = true;
        mesh.castShadow = this.castShadows && CAST_SHADOW.has(mat);
        mesh.matrixAutoUpdate = false;
        // large static geometry shows up in planar water reflections; the fading skirt is kept out of the
        // GTAO pre-pass (it would leave an AO halo along the fade) — the main camera renders that layer too
        if (mat === 'skirt') mesh.layers.set(this.engine.LAYER_NO_AO);
        mesh.layers.enable(this.engine.LAYER_REFLECTED);
        tile.group.add(mesh);
        tile.meshes.set(mat, mesh);
      } else {
        mesh.geometry.dispose();
        mesh.geometry = geo;
      }
    }
    if (tile.members.size === 0) {
      this.group.remove(tile.group);
      this.tiles.delete(tk);
    }
  }

  dispose() {
    for (const tile of this.tiles.values()) for (const mesh of tile.meshes.values()) mesh.geometry.dispose();
    this.ctx.scene.remove(this.group);
    this.tiles.clear();
    this.pieces.clear();
  }
}
