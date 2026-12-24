/**
 * Ships that call: who comes, what they want, and what each deal does to the town's standing with the Crown and the pirates.
 *
 *   api.accept(shipId, answerId)   say yes (or one of the answers of an offer)      api.dismiss(shipId)   send her away
 *   api.answers(ship)              what the player can say now, see offers.js       api.sign(charterId)   answer a rank's question
 *   api.call(side, kind, { anchored, hull })   have a ship come now (demo port, tests)
 *
 * Everything that has to be remembered is in `economy.trade`, as plain numbers and words:
 *   hours                counts game hours; `at` and `until` of ships are given in it
 *   standing             { crown, pirates }, 0..100. It drifts to where the town itself puts it (shared/trade.js, homeOf)
 *   store, room, made    goods waiting in the warehouses, room for each kind, loads a week that are made of each
 *   ships                { id, name, captain, side, hull, state: 'arriving'|'anchored'|'leaving', at, since, until, mooring, over, offer }; at anchor from hour `since` to `until`
 *   grainFor, closedFor, rowdyFor, robbedFor, blockedFor, taughtFor, seen     hours that something still lasts (`seen`: that the Crown has heard of a deal with pirates)
 *   trouble              0..1, what crews ashore add to disorder and theft
 *   deals                [{ hour, side, pay }] of the last week
 *   charters             { signed: [id], pending: [rank] }
 * What it all changes is boiled down to `economy.perks` (PLAIN in shared/trade.js lists every key), which the economy reads.
 *
 * Pure: the ships are drawn by the harbour module, what they want is shown by ui/masts.js and ui/shipcard.js.
 */
import { CHARTERS, GOOD_IDS, KEPT, PLAIN, SAILING, SIDES, SIDE_IDS, SIGNED, START_STANDING, STORE, STORE_PER_HAND, homeOf, levelOf, noGoods, perksOf } from '../../shared/trade.js';
import { clamp, clamp01 } from '../../shared/math.js';
import { OFFERS } from './offers.js';
import { fmt } from './economy.js';

const WEEK = 24 * 7;
const FIRST = 30;                 // people a place needs before a captain bothers to look
const BETWEEN = 36;               // hours between two ships, on average, for a port without warehouses
const DOCKS = 200;                // this many warehouse hands double the traffic
const STAY = [44, 72], BRIEF = [20, 28], AFTER = 5;      // hours at anchor; for those who do not ask nicely; once the business is done
const DRIFT = 0.2 / WEEK;         // share of the way home that standing moves in an hour
const SEEN = 60;                  // hours the talk of a deal with pirates goes round
const NAMES = {
  crown: ['Resolution', 'Golden Lion', 'Constant Friend', 'Saint George', 'Providence', 'Concord', 'Charlotte', 'Prudence', 'Good Intent', 'White Swan', 'Loyal Subject', 'Sovereign'],
  pirates: ['Black Gull', 'Merry Widow', 'Hangman’s Regret', 'Salt Rat', 'Night Heron', 'Crooked Penny', 'Grinning Jack', 'Last Mercy', 'Devil’s Bargain', 'Sea Urchin', 'Rascal', 'Red Hand'],
};
const CAPTAINS = {
  crown: ['Captain Ashworth', 'Captain Pell', 'Captain Lorimer', 'Captain Vance', 'Captain Treby', 'Commodore Harcourt', 'Captain Osgood'],
  pirates: ['One-Eyed Nell', 'Captain Marrow', 'Barnaby Tom', 'Mad Agnes', 'Captain Cutwater', 'Black Pascal', 'Red Odile', 'Old Gallows', 'Captain Sprat'],
};

export class Trade {
  constructor(world, events, economy, services, rng) {
    Object.assign(this, { world, events, economy, services, rng });
    this.state = world.economy.trade = {
      hours: 0, standing: { crown: START_STANDING, pirates: START_STANDING }, store: noGoods(), room: STORE, made: noGoods(), hands: 0,
      ships: [], calls: 0, next: 0, last: { side: null, kinds: [] }, moorings: 2,
      grainFor: 0, closedFor: 0, rowdyFor: 0, robbedFor: 0, blockedFor: 0, taughtFor: 0, seen: 0, trouble: 0,
      deals: [], charters: { signed: [], pending: [] },
    };
    world.economy.perks = { ...PLAIN };
    economy.trade = this;
    const self = this;
    this.api = {
      accept: (id, answer) => self.accept(id, answer), dismiss: (id) => self.dismiss(id), answers: (ship) => self.answers(ship), sign: (id) => self.sign(id), mayNot: (id) => self.mayNot(id),
      call: (side, kind, opts) => self.call(side, kind, opts), get: (id) => self.ship(id), offers: OFFERS, earned: (side) => self.earned(side),
    };
  }

  /** Everything is in `economy.trade`, which a saved town brings back before this (see economy.js). */
  save() { return { rng: this.rng.state }; }
  load({ rng }) { this.rng.state = rng; this.state = this.world.economy.trade; }

  ship(id) { return this.state.ships.find((s) => s.id === id) || null; }
  /** What offers.js gets to see of the town. */
  _town() {
    const { rng, economy, services } = this, e = this.world.economy;
    return { e, pop: e.population, trade: this.state, perks: e.perks, rng, between: (a, b) => a + (b - a) * rng(), free: economy.freeBeds(), hides: services.capacity.hide || 0, settle: (n) => economy.settle(n) };
  }
  _tell(n) { if (!this.economy.quiet) this.events.emit('notification', n); }
  /** Not while weeks go by at once: whoever runs them says so once, afterwards (simulation/index.js). */
  _acted() { this.events.emit('player:acted'); }
  _changed(ship) { if (!this.economy.quiet) this.events.emit('trade:changed', { ship: ship || null, trade: this.state }); }

  // ------------------------------------------------------------------------------------------------ the passing of time
  /**
   * What is made this hour, in loads a week: half of it goes to the warehouses until they are full.
   * → loads a week that were kept, which the town therefore did not sell
   */
  fill(made, hands) {
    const t = this.state, kept = noGoods();
    t.made = made; t.hands = hands;
    t.room = Math.round((STORE + STORE_PER_HAND * hands) * this.world.economy.perks.room);
    for (const g of GOOD_IDS) {
      const n = Math.max(0, Math.min(made[g] * KEPT / WEEK, t.room - t.store[g]));
      t.store[g] += n; kept[g] = n * WEEK;
    }
    return kept;
  }

  hour() {
    const t = this.state, e = this.world.economy;
    t.hours++;
    for (const k of ['grainFor', 'closedFor', 'rowdyFor', 'robbedFor', 'blockedFor', 'taughtFor', 'seen']) t[k] = Math.max(0, t[k] - 1);
    t.deals = t.deals.filter((d) => t.hours - d.hour < WEEK);
    for (const side of SIDE_IDS) this._move(side, (clamp(homeOf[side](e), 0, 100) - t.standing[side]) * DRIFT);

    for (const ship of [...t.ships]) {
      if (ship.state === 'arriving' && t.hours >= ship.at) { if (this._barred(ship)) this._sail(ship); else this._anchor(ship); }
      else if (ship.state === 'anchored' && t.hours >= ship.until) {
        const kind = OFFERS[ship.offer.kind];
        const left = !ship.over && kind.lapse ? kind.lapse(ship.offer, this._town()) : null;
        if (left) this._regard(left);
        if (left && left.stay) { ship.over = true; ship.until = t.hours + left.stay; this._changed(ship); } else this._sail(ship);
      } else if (ship.state === 'leaving' && t.hours >= ship.at) { t.ships.splice(t.ships.indexOf(ship), 1); this._changed(ship); }
    }
    const crews = t.ships.filter((s) => s.side === 'pirates' && s.state === 'anchored').length;
    t.trouble = clamp01((0.3 * crews + (t.rowdyFor > 0 ? 0.6 : 0)) * (1 - 0.7 * e.coverage.watch) * e.perks.trouble);
    t.moorings = Math.min(4, 2 + (t.hands >= 60 ? 1 : 0) + e.perks.moorings);
    this._perks();

    if (e.population >= FIRST && t.hours >= t.next && t.blockedFor <= 0 && t.ships.filter((s) => s.state !== 'leaving').length < t.moorings) {
      this.call();
      t.next = t.hours + this._wait();
    }
  }
  /** Is the harbour closed to her? A frigate across its mouth stops everybody, the player's word to the Governor only pirates. */
  _barred(ship) { return this.state.blockedFor > 0 || (ship.side === 'pirates' && this.state.closedFor > 0); }
  /** What charters, standing and a blockade come to. */
  _perks() {
    const { charters, standing, blockedFor } = this.state, perks = perksOf(charters.signed, standing);
    if (blockedFor > 0) perks.exports *= 0.3;
    this.world.economy.perks = perks;
  }
  _wait() {
    const { crown, pirates } = this._odds(), { perks } = this.world.economy, all = crown + pirates, busy = all > 0 ? (crown * perks.crownCalls + pirates * perks.pirateCalls) / all : 1;
    return Math.max(8, Math.round(BETWEEN / (1 + this.state.hands / DOCKS) / busy * (0.6 + 0.8 * this.rng())));
  }

  // ------------------------------------------------------------------------------------------------ ships
  /** How likely the next ship is to fly either flag. */
  _odds() {
    const { standing, closedFor, last } = this.state, w = (side) => (standing[side] + 15) * (last.side === side ? 0.6 : 1);
    return { crown: w('crown'), pirates: closedFor > 0 ? 0 : w('pirates') };
  }
  /** Offers a side could make now: [[kind, odds]]. */
  _wants(side, s) {
    const outlawed = side === 'crown' && this.state.standing.crown < 12, stale = [...this.state.last.kinds, ...this.state.ships.map((x) => x.offer.kind)];
    return Object.values(OFFERS).filter((o) => o.side === side && (!outlawed || o.unasked || o.id === 'pardon')).map((o) => [o.id, o.odds(s) * (stale.includes(o.id) ? 0.2 : 1)]).filter(([, w]) => w > 0);
  }

  /** A ship comes in. Without a side or a kind, chance decides, by who likes the town and what it has to offer. */
  call(side = null, kind = null, { anchored = false, hull = null } = {}) {
    const t = this.state, { perks } = this.world.economy, s = this._town(), pick = (list) => { let x = this.rng() * list.reduce((n, [, w]) => n + w, 0); return (list.find(([, w]) => (x -= w) < 0) || list[0] || [null])[0]; };
    if (kind) side = OFFERS[kind].side;
    if (!side) {
      const odds = this._odds(), open = SIDE_IDS.filter((q) => odds[q] > 0 && this._wants(q, s).length);
      if (!open.length) return null;
      side = pick(open.map((q) => [q, odds[q] * (q === 'crown' ? perks.crownCalls : perks.pirateCalls)]));
    }
    kind = kind || pick(this._wants(side, s));
    if (!kind) return null;
    const taken = new Set(t.ships.map((x) => x.mooring)), used = new Set(t.ships.flatMap((x) => [x.name, x.captain])), one = (list) => list[Math.floor(this.rng() * list.length)];
    let mooring = 0; while (taken.has(mooring)) mooring++;
    const fresh = (list) => list.filter((n) => !used.has(n)), names = fresh(NAMES[side]), big = OFFERS[kind].unasked || this.rng() < (side === 'crown' ? 0.5 : 0.35);
    const ship = { id: 'ship-' + ++t.calls, name: one(names), captain: one(fresh(CAPTAINS[side])), side, hull: hull || (big ? 'galleon' : 'pinnace'), state: 'arriving', at: t.hours + SAILING, until: 0, mooring, over: false, offer: { kind, ...OFFERS[kind].make(s) } };
    t.ships.push(ship);
    t.last = { side, kinds: [kind, ...t.last.kinds].slice(0, 2) };
    if (anchored) this._anchor(ship);
    else this._changed(ship);
    return ship;
  }
  _anchor(ship) {
    const t = this.state, kind = OFFERS[ship.offer.kind], [a, b] = kind.brief ? BRIEF : STAY;
    ship.state = 'anchored'; ship.since = t.hours;
    ship.until = t.hours + Math.round(a + (b - a) * this.rng());
    this._tell({ kind: ship.side, icon: SIDES[ship.side].icon, title: `${kind.title(ship.offer, ship)}: the ${ship.name}`, text: kind.says(ship.offer, ship), open: 'harbour', ship: ship.id, filed: !kind.unasked, urgent: !!kind.unasked });       // her bubble says it
    this._changed(ship);
  }
  _sail(ship) { ship.state = 'leaving'; ship.at = this.state.hours + SAILING; this._changed(ship); }

  answers(ship) { return ship && ship.state === 'anchored' && !ship.over ? OFFERS[ship.offer.kind].answers(ship.offer, this._town()) : []; }

  /** → { pay } or false */
  accept(id, answerId) {
    const ship = this.ship(id), list = this.answers(ship), answer = answerId ? list.find((a) => a.id === answerId) : list[0];
    if (!answer || !answer.ok) return false;
    const t = this.state, r = OFFERS[ship.offer.kind].take(ship.offer, this._town(), answer.id), pay = Math.round(r.pay);
    if (pay) { this.economy.deal(pay); t.deals.push({ hour: t.hours, side: ship.side, pay }); }
    this._regard(r);
    if (ship.side === 'pirates' && !OFFERS[ship.offer.kind].unasked) t.seen = Math.max(t.seen, SEEN);      // somebody always tells
    if (r.over) { ship.over = true; ship.until = t.hours + (r.stay || AFTER); }
    if (t.closedFor > 0) for (const s of [...t.ships]) if (s.side === 'pirates' && s.state === 'anchored') this._sail(s);
    this._perks();
    this._changed(ship);
    this._acted();
    if (pay) this.events.emit('trade:deal', { ship, pay });
    this.events.emit('economy:changed', this.world.economy);
    return { pay };
  }
  /** No, thank you. Those who asked nicely mind a little; whoever wants an answer gets it from the list. */
  dismiss(id) {
    const ship = this.ship(id);
    if (!ship || ship.state !== 'anchored' || (!ship.over && OFFERS[ship.offer.kind].unasked)) return false;
    if (!ship.over && !ship.offer.got) this._regard({ [ship.side]: -1, [SIDES[ship.side].other]: 1 });
    this._sail(ship);
    this._acted();
    return true;
  }
  /** Florins earned from a side in the last week; what was spent on their goods counts against it. */
  earned(side) { return this.state.deals.reduce((n, d) => n + (d.side === side ? d.pay : 0), 0); }

  // ------------------------------------------------------------------------------------------------ standing and charters
  _regard(r) { for (const side of SIDE_IDS) if (r[side]) this._move(side, r[side]); }
  _move(side, by) {
    const { standing } = this.state, was = levelOf(side, standing[side]);
    standing[side] = clamp(standing[side] + by, this.world.economy.perks.floor, 100);
    const now = levelOf(side, standing[side]);
    if (now !== was) this._tell({ kind: side, icon: SIDES[side].icon, title: `${SIDES[side].name}: ${now.name.toLowerCase()}`, text: now.says, open: 'harbour' });
  }
  /** A new rank: there is a charter to choose. */
  rank(i) { this.state.charters.pending.push(i); this._changed(); }
  /** Why a charter cannot be signed now, or null. */
  mayNot(id) {
    const c = CHARTERS[id], { charters, standing } = this.state;
    if (!c || !charters.pending.includes(c.rank)) return 'not on the table';
    return SIDES[c.lean] && standing[c.lean] < c.needs ? `${SIDES[c.lean].short} standing ${c.needs}` : null;
  }
  sign(id) {
    if (this.mayNot(id)) return false;
    const c = CHARTERS[id], { charters, standing } = this.state;
    charters.pending = charters.pending.filter((r) => r !== c.rank);
    charters.signed.push(id);
    this.economy.deal(c.grant);
    this._regard(SIGNED[c.lean]);
    this._perks();
    this._tell({ kind: 'milestone', title: `${c.name} signed`, text: `${c.says} ƒ${fmt(c.grant)} goes into the treasury.` });
    this.economy.recomputeRates();
    this._changed();
    this._acted();
    if (c.grant) this.events.emit('trade:deal', { ship: null, pay: c.grant });
    this.events.emit('economy:changed', this.world.economy);
    return true;
  }
}
