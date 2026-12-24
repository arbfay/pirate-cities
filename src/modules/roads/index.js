/**
 * roads module — road network graph, mesh generation and the public `world.roads.api`
 * (see ARCHITECTURE.md §4/§5). Rendering is tile-batched and only rebuilds what changed.
 * Highlights the selected road (`entity:selected`) through the shaders' info texture.
 */
import * as THREE from 'three';
import { RoadNetwork } from './RoadNetwork.js';
import { RoadMaterials } from './RoadMaterials.js';
import { RoadRenderer } from './RoadRenderer.js';
import { publicTypes } from './RoadTypes.js';

export const name = 'roads';

let network = null;
let renderer = null;
let materials = null;
let ctxRef = null;
const offs = [];

let selectedRoad = null;
let infoDirty = false;
const SELECT_COLOR = new THREE.Color(1.0, 0.8, 0.28);

export async function init(ctx) {
  ctxRef = ctx;
  const { engine, world, events, assets } = ctx;
  network = new RoadNetwork(world, events);
  materials = new RoadMaterials(engine);
  renderer = new RoadRenderer(ctx, network, materials);

  world.roads.api = {
    types: publicTypes(),
    build: (points, typeId = 'local', opts = {}) => network.build(points, typeId, opts),
    remove: (segmentId) => network.remove(segmentId),
    snap: (x, z, radius = 8) => network.snap(x, z, radius),
    nearest: (x, z, maxDist = 30) => network.nearest(x, z, maxDist),
    sampleEdge: (segmentId, t, side = 1) => network.sampleEdge(segmentId, t, side),
    segmentsInRadius: (x, z, r) => network.segmentsInRadius(x, z, r),
    laneGraph: () => network.laneGraph(),
    /** Extras (not in the contract, safe to ignore). */
    surfaceHeight: (x, z) => network.surfaceHeight(x, z),
    isOnRoad: (x, z) => network.surfaceHeight(x, z) != null,
    getSegment: (id) => network.segments.get(id) || null,
    getNode: (id) => network.nodes.get(id) || null,
    heightAt: (segmentId, s) => { const seg = network.segments.get(segmentId); return seg ? network.heightAt(seg, s) : null; },
    clear: () => network.clear(),
    flush: () => renderer.flush(),
    /** Cut away ground that something else graded up through the paving. */
    clearBeds: (segIds) => network.clearBeds(segIds),
    rebuild: () => { network.refreshAll(); renderer.flush(); },
    conformAll: () => network._conformTerrainFor([...network.segments.keys()], [...network.nodes.keys()]),
    stats: () => ({ segments: network.segments.size, nodes: network.nodes.size, version: world.roads.version, flattenCalls: network.flattenCalls, badFans: network.badFans || 0, ...renderer.stats }),
  };

  if (world.history) world.history.keep('roads', network.keeper());

  // terrain may (re)initialise after us — re-fit heights when it does
  offs.push(events.on('terrain:ready', () => { if (network.segments.size) network.refreshAll(); }));
  offs.push(events.on('entity:selected', (p) => {
    const id = p && p.kind === 'road' ? p.id : null;
    if (id !== selectedRoad) { selectedRoad = id; infoDirty = true; }
  }));
  offs.push(events.on('roads:changed', () => { infoDirty = true; }));

  await materials.load(assets);
}

function refreshInfo() {
  materials.clearInfo();
  if (selectedRoad) {
    const seg = network.segments.get(selectedRoad);
    if (seg) materials.setInfoSlot(seg.slot, SELECT_COLOR, 0.5);
  }
  materials.commitInfo();
  infoDirty = false;
}

export function update() {
  if (!renderer || !ctxRef) return;
  if (renderer.dirty) renderer.flush();
  materials.setNight(ctxRef.world.env.nightFactor || 0);
  // rain: the water film is a clearcoat lobe on top of the tarmac (roughness + albedo are driven inside
  // the shaders straight off the same uniform), so a wet street reflects the lamps above it
  materials.setWetness(ctxRef.engine.globalUniforms.uWetness.value);
  if (infoDirty) refreshInfo();
}

export function dispose() {
  for (const off of offs) if (typeof off === 'function') off();
  offs.length = 0;
  if (renderer) renderer.dispose();
  if (materials) materials.dispose();
  network = renderer = materials = null;
}
