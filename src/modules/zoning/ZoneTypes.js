/** Zone uses as the grid needs them: painted cells hold `index` (0 = unzoned), lots merge within `width` × `depth`. */
import { USES, USE_IDS } from '../../shared/zoneCatalog.js';

export const ZONE_TYPES = USE_IDS.map((id) => ({ id, index: USES[id].index, zone: USES[id].zone, label: USES[id].name, color: USES[id].color, quay: !!USES[id].quay, width: USES[id].lots.width, depth: USES[id].lots.depth }));

/** index (1…) → record; index 0 = unzoned */
export const ZONE_BY_INDEX = [null, ...ZONE_TYPES];

/** Resolve a use (id string, index, record or null) to its index, 0 for none; -1 when unknown. */
export function zoneIndexOf(type) {
  if (type == null || type === '' || type === 'none') return 0;
  if (typeof type === 'number') return type >= 0 && type <= ZONE_TYPES.length ? type | 0 : -1;
  if (typeof type === 'object' && type.index != null) return type.index;
  return USES[type] ? USES[type].index : -1;
}
