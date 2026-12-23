/**
 * The kinds of ground the player draws, and who looks after each: for everything that treats them alike (picking,
 * demolishing, streets and decorations running into them). All of them are shared/areas.js underneath.
 */
export const AREA_KINDS = {
  park: { name: 'Park', of: (world) => world.parks.api, blocks: 'a park is laid out here' },
  farm: { name: 'Field', of: (world) => world.farms.api, blocks: 'a field grows here' },
  wood: { name: 'Woods', of: (world) => world.woods.api, blocks: 'woodcutters work here' },
  quarry: { name: 'Quarry', of: (world) => world.quarries.api, blocks: 'this is a quarry' },
};
export const isArea = (kind) => kind in AREA_KINDS;
/** The area a spot belongs to → { kind, entity } | null */
export function areaAt(world, x, z) {
  const c = world.land.at(x, z);
  return c && isArea(c.kind) && c.entity ? { kind: c.kind, entity: c.entity } : null;
}
export const areaOf = (world, kind, id) => { const api = isArea(kind) && AREA_KINDS[kind].of(world); return (api && api.get(id)) || null; };
