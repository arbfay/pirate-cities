/**
 * Showcase for the farms module: ?showcase=farms
 *
 * Fields of both crops at three stages on the best soil of the map, along a street and beside a slanting one.
 * Presets: farms_hero, farms_rows.
 */
export async function showcase(ctx) {
  const { world } = ctx, roads = world.roads.api, farms = world.farms.api, free = { free: true, silent: true };
  const [spot] = world.terrain.api.land.landings(), at = (u, v) => ({ x: spot.x + u, z: spot.z + v });
  roads.build([at(-150, 60), at(150, 60)], 'local');
  roads.build([at(20, 60), at(110, -110)], 'local');
  await new Promise((r) => setTimeout(r, 200));
  const fields = [[at(-140, 70), at(-20, 170), 'crops', 1], [at(0, 70), at(130, 165), 'tobacco', 1], [at(-120, 50), at(-10, -40), 'crops', 0.4], [at(92, -30), at(170, -90), 'tobacco', 0.7]];
  for (const [a, b, use, ripe] of fields) { const f = farms.create({ a, b }, use, free); if (f) f.ripe = ripe; else console.warn('[farms/showcase]', farms.lastError); }
  const P = window.__game.presets, view = (distance, yaw, pitch, u = 0, v = 60) => ({ target: { ...at(u, v) }, distance, yaw, pitch });
  P.farms_hero = view(240, 0.5, 0.5);
  P.farms_rows = view(48, 0.8, 0.26, -60, 90);
}
