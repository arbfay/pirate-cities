/**
 * The town's yard — timber and stone, and where they come from and go to (`economy.stock`, `economy.materials`).
 *
 * Woods and quarries bring logs and blocks; builders' yards saw and dress them, or a good part is lost (HEWN). Houses take
 * what they are made of when they go up or are improved, and the damp uses up a little of everything every week. What
 * the town lacks ships bring in, so many loads a week, at a price. So a town without woods can grow, but not as fast,
 * and it pays for every plank.
 *
 *   take(need)       a house wants to start: what is there is handed out → what it is still owed
 *   deliver(owed)    the same for a house that waits; `owed` shrinks to what is still missing → true when it has everything
 *   spare(need)      is there enough for an improvement without touching the reserve?
 *   hour(state)      an hour goes by: work, repairs, ships
 *
 * Quantities are cartloads, flows are per week. Pure, so it runs in node for the tests.
 */
import { MATERIAL_IDS, CARGO, ROOM, ROOM_PER_BUILDER, RESERVE, RESERVE_EACH, LANDED, LANDED_PER_HAND, HEWN, SAWS, DECAY, nothing, valueOf } from '../../shared/materials.js';
import { SERVES } from '../../shared/zoneCatalog.js';
import { clamp01 } from '../../shared/math.js';

const WEEK = 24 * 7;
const CREDIT = 0.1;              // share of what it owes the ships that the town pays each hour
const RECENT = 1 / 48;           // building comes in bursts: what it takes is averaged over some two days
const each = (fn) => ({ timber: fn('timber'), stone: fn('stone') });

export class Yard {
  constructor(economy) {
    this.economy = economy;
    economy.stock = economy.stock || { ...CARGO };
    this._due = 0;               // ƒ owed to the ships
    this._handed = nothing();    // handed out since the last hour
    economy.materials = { made: nothing(), logs: nothing(), sawn: 1, repairs: nothing(), building: nothing(), landed: nothing(), owed: nothing(), room: ROOM, due: 0 };
  }

  take(need) { const owed = { timber: need.timber, stone: need.stone }; this.deliver(owed); return owed; }
  deliver(owed) {
    const { stock } = this.economy;
    for (const m of MATERIAL_IDS) { const n = Math.min(owed[m], Math.max(0, stock[m])); stock[m] -= n; owed[m] -= n; this._handed[m] += n; if (owed[m] < 0.01) owed[m] = 0; }
    return !owed.timber && !owed.stone;
  }
  reserve(m) { return RESERVE[m] + RESERVE_EACH[m] * (this.economy.population || 0); }
  spare(need) { const { stock } = this.economy; return MATERIAL_IDS.every((m) => !need[m] || stock[m] - need[m] >= this.reserve(m) * 0.5); }

  /**
   * @param {{ logs, blocks, sawyers, dockers, houses, services, owed, builders }} s  loads a week from the woods and quarries;
   *   people at work in builders' yards and warehouses; what all houses and all public buildings are made of; what houses
   *   that are going up still wait for; how well the town is supplied with builders, 0..1; what ships charge against the usual price
   */
  hour({ logs = 0, blocks = 0, sawyers = 0, dockers = 0, houses = nothing(), services = nothing(), owed = nothing(), builders = 0, freight = 1 }) {
    const e = this.economy, { stock } = e, raw = { timber: logs, stone: blocks }, all = logs + blocks;
    const room = ROOM + ROOM_PER_BUILDER * sawyers, sawn = all > 0 ? clamp01(sawyers * SAWS / all) : 1, use = HEWN + (1 - HEWN) * sawn, care = 1 - SERVES.repairs * builders;
    const made = each((m) => raw[m] * use * this.space(m, room)), repairs = each((m) => (houses[m] * DECAY.house + services[m] * DECAY.service) * care);
    for (const m of MATERIAL_IDS) stock[m] = Math.max(0, stock[m] + (made[m] - repairs[m]) / WEEK);

    // ships bring what is missing, no more than they can land; a town in debt gets little on credit
    const lacking = each((m) => Math.max(0, this.reserve(m) + owed[m] - stock[m])), most = (LANDED + LANDED_PER_HAND * dockers) / WEEK * (e.money < 0 ? 0.25 : 1);
    const share = Math.min(1, most / Math.max(1e-9, lacking.timber + lacking.stone)), landed = each((m) => lacking[m] * share);
    for (const m of MATERIAL_IDS) stock[m] += landed[m];
    this._due += valueOf(landed) * freight;
    const paid = this._due * CREDIT;
    this._due -= paid;

    const was = e.materials, smooth = (old, now) => old + (now * WEEK - old) * RECENT;
    e.materials = {
      made, logs: raw, sawn, repairs, room, owed: { ...owed },
      building: each((m) => smooth(was.building[m], this._handed[m])), landed: each((m) => smooth(was.landed[m], landed[m])),
      due: paid * WEEK,
    };
    this._handed = nothing();
  }
  /** Room for more, 0..1: the axes rest when the yard is full, and the trees stay standing. */
  space(m, room = this.economy.materials.room) { return clamp01((room - this.economy.stock[m]) / (room * 0.1)); }
}
