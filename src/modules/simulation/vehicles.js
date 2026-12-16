// Stationary service teams share the street silhouettes. Bake both colours for the
// service renderer, which merges all the stables into one vertex-coloured mesh.
import { buildVehicleGeometry, PAINT_COLOURS, BOX_COLOURS } from '../traffic/VehicleModels.js';
import { lin } from '../traffic/Geometry.js';

export function buildVehicle(model, rng) {
  const geo = buildVehicleGeometry(model, 1);
  const coat = lin(rng.pick(PAINT_COLOURS)[1]), cloth = lin(rng.pick(BOX_COLOURS));
  const { color, aSurf } = geo.attributes;
  for (let i = 0; i < color.count; i++) {
    if (aSurf.getX(i)) color.setXYZ(i, ...coat);
    else if (aSurf.getY(i)) color.setXYZ(i, ...cloth);
  }
  return [{ key: 'stable', geo }];
}
