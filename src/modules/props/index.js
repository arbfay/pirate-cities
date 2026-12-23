/**
 * props — street furniture.
 *
 * Scatters lanterns, casks, crates, market stalls and handcarts along the road network
 * (`roads.api.sampleEdge`, `roads:changed`), driftwood fences and yard clutter along lot boundaries
 * (`zones.api.lotsFor`), and boats, nets, torches and guns along the foreshore. Everything is
 * instanced with per-instance distance and frustum culling plus a tree LOD, so the draw-call count
 * stays flat as the city grows.
 *
 * Street lighting: lanterns on posts every thirty paces, alternating sides, and torches where a crowd
 * gathers. Each lays a warm pool on the ground and hangs a halo on its flame; the ones nearest the
 * camera (up to ~14) also get a real PointLight.
 *
 * `world.props.api.place(kind, items)` pins set dressing that other modules own (landmarks, the
 * waterfront). It stays put when `refresh()` re-scatters after the network changes.
 * `placeSet(owner, items)` / `removeSet(owner)` do the same for things that come and go: parks, yards
 * and the player's own decorations.
 */
import { PropAssets } from './PropAssets.js';
import { PropRenderer } from './PropRenderer.js';
import { PropScatter } from './PropScatter.js';

export const name = 'props';

let ctxRef = null;
let assets = null;
let renderer = null;
let scatter = null;
let offs = [];
let pending = -1;
let density = 1;
let lastRefreshMs = 0;
let refreshCount = 0;

export async function init(ctx) {
  ctxRef = ctx;
  const { world, events } = ctx;

  assets = new PropAssets(ctx);
  await assets.load();
  renderer = new PropRenderer(ctx, assets);
  scatter = new PropScatter(ctx, assets);

  world.props.api = {
    refresh: () => refresh(),
    setDensity: (f) => { density = Math.max(0, Math.min(2, Number(f) || 0)); schedule(0.05); },
    get density() { return density; },
    stats: () => ({
      ...renderer.stats,
      sources: scatter.sources.length,
      refreshMs: +lastRefreshMs.toFixed(1),
      refreshes: refreshCount,
      counts: { ...scatter.counts },
      models: assets.modelSizes,
    }),
    /**
     * Permanent set dressing from another module (harbour, squares): `kind` is any id in PropAssets.
     * Survives re-scatters. Items are { x, z, yaw, y?, s?, tint? }.
     */
    place: (kind, items) => {
      for (const it of [].concat(items)) {
        const item = { yaw: 0, s: 1, ...it };
        if (item.y == null) item.y = scatter.groundY(item.x, item.z);
        scatter.extras.push({ kind, item });
      }
      schedule(0.2);
    },
    /**
     * Everything one owner has standing about (a park, a public building's yard, the player's own
     * decorations). Replaces what that owner had before, straight away and without scattering the town
     * again. Items are { kind, x, z, yaw, s?, far? }; lanterns and torches bring their own light,
     * and `far` is how many metres away it is still drawn, if that is further than its kind usually is.
     */
    placeSet: (id, items) => { scatter.placeSet(id, items); renderer.fit(); },
    removeSet: (id) => { if (scatter.removeSet(id)) renderer.fit(); },
    /** Debug: every placement of one kind (used by the showcase to aim the cameras). */
    itemsOf: (kindId) => {
      const k = assets.kinds.get(kindId);
      return k ? k.items.slice() : [];
    },
  };

  const bump = () => schedule(0.3);
  offs.push(events.on('roads:changed', bump));
  offs.push(events.on('zones:changed', bump));
  offs.push(events.on('building:added', () => schedule(1.2)));
  offs.push(events.on('building:removed', () => schedule(1.2)));
  offs.push(events.on('terrain:ready', () => schedule(0.4)));

  if (world.roads && world.roads.segments && world.roads.segments.size) refresh();
}

function schedule(delay) {
  pending = pending < 0 ? delay : Math.min(pending, delay);
}

function refresh() {
  if (!scatter || !renderer) return;
  const t0 = performance.now();
  scatter.scatter(density);
  renderer.sources = scatter.sources;
  renderer.build();
  lastRefreshMs = performance.now() - t0;
  refreshCount++;
  pending = -1;
}

export function update(dt, elapsed) {
  if (!ctxRef || !renderer) return;
  const { world, camera } = ctxRef;
  if (pending >= 0) {
    pending -= dt;
    if (pending <= 0) refresh();
  }
  const night = world.env && typeof world.env.nightFactor === 'number' ? world.env.nightFactor : 0;
  assets.setNight(night, elapsed, world.env);
  renderer.update(dt, camera);
  renderer.updateLights(camera, night, dt);
}

export function dispose() {
  for (const off of offs) { try { off(); } catch { /* ignore */ } }
  offs = [];
  if (renderer) renderer.dispose();
  if (assets) assets.dispose();
  if (ctxRef) ctxRef.world.props.api = null;
  renderer = null; assets = null; scatter = null; ctxRef = null;
  pending = -1;
}
