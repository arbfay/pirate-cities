/**
 * Ranks (a town that grows large enough gets a new name and a charter to choose, see shared/trade.js) and alerts
 * (shortages, unemployment, deficits). Emits `notification` { kind, title, text } and `milestone`.
 */
import { GOOD_IDS, RANKS } from '../../shared/trade.js';
import { fmt } from './economy.js';

const ALERT_COOLDOWN_HOURS = 24 * 3;

export class Milestones {
  constructor(world, events, trade = null) {
    this.world = world;
    this.trade = trade;
    this.events = events;
    this.index = -1;           // last rank reached
    this._alertTimers = new Map(); // key → hour count when it may fire again
    this._activeAlerts = new Set();
    this.hour = 0;
    this._hadResidents = false;
    this._update();
  }

  /** For a saved town (see core/Save): which rank it has, and which warnings it has had lately. */
  save() { return { index: this.index, hour: this.hour, settled: this._hadResidents, told: [...this._alertTimers], active: [...this._activeAlerts] }; }
  load({ index, hour, settled, told, active }) {
    Object.assign(this, { index, hour, _hadResidents: settled, _alertTimers: new Map(told), _activeAlerts: new Set(active) });
    this._update();
  }

  _update() {
    const e = this.world.economy;
    const next = RANKS[this.index + 1] || null;
    e.milestone = {
      index: this.index,
      name: this.index >= 0 ? RANKS[this.index].name : 'Founding',
      next: next ? next.name : null,
      nextPopulation: next ? next.population : null,
      progress: next ? Math.min(1, e.population / next.population) : 1,
    };
  }

  /** Call once per game hour after the economy updated. */
  tick() {
    this.hour++;
    const e = this.world.economy;
    const t = this.world.time;

    if (!this._hadResidents && e.population >= 5) {
      this._hadResidents = true;
      this.events.emit('notification', { kind: 'info', title: 'First residents', text: `The first families have moved into ${e.cityName}.` });
    }
    // ranks (only one per hour so the notifications don't flood on fast-forward)
    const next = RANKS[this.index + 1];
    if (next && e.population >= next.population) {
      this.index++;
      if (this.trade) this.trade.rank(this.index);
      this.events.emit('milestone', { index: this.index, name: next.name, population: next.population });
      this.events.emit('notification', { kind: 'milestone', title: `${e.cityName} is now ${/^[AEIOU]/.test(next.name) ? 'an' : 'a'} ${next.name}`, text: `${next.asks} Choose a charter for the town.`, open: 'harbour', ship: 'charter' });
    }
    this._update();

    // alerts
    const pop = e.population, cov = e.coverage, port = e.trade;
    const alerts = [];
    const check = (key, cond, kind, title, text) => {
      if (!cond) { this._activeAlerts.delete(key); return; }
      alerts.push({ key, kind, title, text });
      if (this._activeAlerts.has(key)) return;
      const until = this._alertTimers.get(key) || 0;
      if (this.hour < until) return;
      this._activeAlerts.add(key);
      this._alertTimers.set(key, this.hour + ALERT_COOLDOWN_HOURS);
      this.events.emit('notification', { kind, title, text });
    };
    check('well', pop >= 15 && cov.well < 0.5, 'warning', 'Water shortage', 'Dig water wells close to homes. Nearby pubs can then open their kitchens.');
    check('grain', pop >= 30 && e.food < 0.5, 'warning', 'Empty larders', 'Build a granary near hungry families, draw food crops on good soil, or zone fishing huts along the water.');
    check('dear', pop >= 250 && e.needs.fed < 0.35 && e.grain > 400, 'info', 'Grain is dear', `Ships bring in grain for ƒ${fmt(e.grain)} a week, and the more it takes, the more it costs. Draw food crops where the soil is rich, or zone fishing huts.`);
    check('outlaws', port && pop >= 60 && port.standing.crown < 12, 'warning', 'The Crown has had enough', 'The navy keeps merchants away, and what you ship earns a quarter less. Refuse a pirate or two, and build a customs house and a watch.');
    check('full', port && GOOD_IDS.some((g) => port.made[g] > 1 && port.store[g] >= port.room - 1), 'info', 'The warehouses are full', 'Goods are waiting for a ship. More warehouses hold more, and draw more ships.');
    check('watch', pop >= 60 && e.disorder > 0.25, 'warning', 'Rowdy patrons', 'Place the Town Watch near homes served by pubs.');
    check('church', pop >= 100 && cov.church < 0.3 && e.unemployment > 0.2, 'info', 'Families leaving', 'Church relief helps households stay until they find work.');
    check('hide', e.port?.theft > 300, 'info', 'Gold going missing', 'A treasure hide protects up to ƒ200,000 from theft. You can still spend the gold.');
    check('unemployment', pop >= 80 && e.unemployment > 0.15, 'warning', 'High unemployment', `${Math.round(e.unemployment * 100)} % of the workforce is out of work, pays little and starts to leave. Zone workshops, a market or the waterfront.`);
    // structural shortage: more jobs than a fully occupied housing stock could ever staff
    check('jobs', pop >= 80 && e.jobs > 30 && e.unemployment < 0.05 && e.jobs > e.residentialCapacity * 0.62 * 1.25, 'info', 'Not enough hands', 'Workshops, warehouses and fields are short of people. Lodging houses bring workers quickest.');
    const m = e.materials, wait = m ? m.owed : { timber: 0, stone: 0 };
    check('timber', wait.timber > 12, 'warning', 'Builders wait for timber', 'Houses stand half finished. Set woodcutters to work near a street, or wait for the ships: they land only so much a week.');
    check('stone', wait.stone > 5, 'warning', 'Builders wait for stone', 'The better houses stand on stone. Open a quarry where the hills are bare rock, or wait for the ships.');
    check('saw', m && m.logs.timber + m.logs.stone > 60 && m.sawn < 0.5, 'info', 'Good timber goes to waste', 'Without builders’ yards to saw it, four loads in ten are lost to the axe.');
    check('shops', pop >= 120 && e.needs.supplied < 0.4, 'info', 'Nothing in the shops', 'People walk miles for bread and candles. Zone shops and taverns to lift their mood.');
    check('cargo', e.uses.trade.jobs + e.uses.curing.jobs + (e.works ? e.works.hands : 0) > 40 && e.needs.cargo < 0.4, 'info', 'Casks pile up', 'Trading houses and curing sheds earn half their worth until warehouses can ship their goods.');
    check('leaf', e.farms.leaf > 2 && e.farms.cured * e.needs.cargo < 0.4, 'info', 'Raw leaf sells cheap', 'Tobacco fetches a third of its price until curing sheds have dried it and warehouses ship it.');
    check('happiness', pop >= 50 && e.happiness < 0.45, 'warning', 'The town is in a bad mood', 'Unhappy people pay less and move away. Look at water, food, shops, taxes and smoke near homes.');
    check('deficit', e.net < 0 && e.money < 60000, 'warning', 'Budget deficit', `The city loses ƒ${fmt(-e.net)} a ${e.period || 'week'}. Raise taxes or cut services.`);
    check('bankrupt', e.money < 0, 'alert', 'The city is broke', 'Services run at reduced efficiency until the budget recovers.');
    e.alerts = alerts;
  }
}
