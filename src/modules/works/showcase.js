/**
 * Showcase for the works module: ?showcase=works
 *
 * Two woods where the map is thickest, one hardly touched and one felled down to what its crew spares, and a stone
 * and a copper quarry in the rock (stone alone on a map without copper).
 * Presets: works_wood, works_quarry.
 */
export async function showcase(ctx) {
  const { world } = ctx, { land } = world.terrain.api, roads = world.roads.api, free = { free: true, silent: true };
  const spots = land.landings(), near = (id) => spots.find((s) => s.id === id) || spots[0];
  const P = window.__game.presets;

  /** The best ground for `use` around a point, with a street laid along it. */
  const work = async (model, use, from, reach) => {
    let best = null;
    for (let z = -reach; z <= reach; z += 20) for (let x = -reach; x <= reach; x += 20) {
      const a = { x: from.x + x - 42, z: from.z + z - 34 }, s = model.survey({ a, b: { x: a.x + 84, z: a.z + 68 } }, use);
      if (s.ok && (!best || s.gives > best.gives)) best = { a, gives: s.gives };
    }
    if (!best) return null;
    const { a } = best;
    roads.build([{ x: a.x - 30, z: a.z + 78 }, { x: a.x + 114, z: a.z + 78 }], 'local', free);
    await new Promise((r) => setTimeout(r, 200));
    const area = model.create({ a, b: { x: a.x + 84, z: a.z + 68 } }, use, free);
    if (!area) console.warn('[works/showcase]', use, model.lastError);
    return area;
  };
  const view = (area, distance, yaw, pitch) => ({ target: { x: area.x, z: area.z }, distance, yaw, pitch });

  const woods = world.woods.api, quarries = world.quarries.api, coast = near('woods');
  const thick = await work(woods, 'timber', coast, 200), felled = await work(woods, 'dyewood', coast, 200);
  if (thick) thick.stand = 0.9;
  if (felled) felled.stand = 0.42;
  const [vein] = land.veins();
  const ore = vein && await work(quarries, 'ore', vein, 60), stone = await work(quarries, 'stone', vein || near('stone'), 160);
  if (felled) P.works_wood = view(felled, 150, 0.5, 0.55);
  if (ore || stone) P.works_quarry = view(ore || stone, 170, 0.4, 0.55);
}
