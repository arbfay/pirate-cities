/**
 * Milestones (population thresholds with cash rewards) and city alerts (service shortages,
 * unemployment, deficits). Emits `notification` { kind, title, text } and `milestone`.
 */
import { fmt } from './economy.js';

export const MILESTONES = [
  { name: 'Anchorage', population: 40, reward: 25000 },
  { name: 'Fishing Village', population: 120, reward: 40000 },
  { name: 'Trading Post', population: 250, reward: 60000 },
  { name: 'Free Village', population: 500, reward: 90000 },
  { name: 'Harbour Town', population: 900, reward: 120000 },
  { name: 'Market Town', population: 1500, reward: 160000 },
  { name: 'Merchant Port', population: 2300, reward: 200000 },
  { name: 'Fortified Port', population: 3300, reward: 260000 },
  { name: 'Free Port', population: 4500, reward: 320000 },
  { name: 'Corsair Haven', population: 6000, reward: 400000 },
  { name: 'Maritime City', population: 8000, reward: 500000 },
  { name: 'Merchant Republic', population: 10500, reward: 650000 },
  { name: 'Grand Republic', population: 13500, reward: 800000 },
  { name: 'Sea Power', population: 17000, reward: 1000000 },
  { name: 'Maritime Empire', population: 22000, reward: 1500000 },
];

const ALERT_COOLDOWN_HOURS = 24 * 3;

export class Milestones {
  constructor(world, events) {
    this.world = world;
    this.events = events;
    this.index = -1; // last reached milestone
    this.reached = [];
    this._alertTimers = new Map(); // key → hour count when it may fire again
    this._activeAlerts = new Set();
    this.hour = 0;
    this._hadResidents = false;
    this._update();
  }

  _update() {
    const e = this.world.economy;
    const next = MILESTONES[this.index + 1] || null;
    e.milestone = {
      index: this.index,
      name: this.index >= 0 ? MILESTONES[this.index].name : 'Founding',
      next: next ? next.name : null,
      nextPopulation: next ? next.population : null,
      nextReward: next ? next.reward : null,
      progress: next ? Math.min(1, e.population / next.population) : 1,
      reached: this.reached.slice(),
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
    // milestones (only one per hour so the notifications don't flood on fast-forward)
    const next = MILESTONES[this.index + 1];
    if (next && e.population >= next.population) {
      this.index++;
      this.reached.push({ name: next.name, day: t.totalDays, population: e.population });
      e.money += next.reward;
      this.events.emit('milestone', { index: this.index, ...next });
      this.events.emit('notification', {
        kind: 'milestone',
        title: `Milestone: ${next.name}`,
        text: `${e.cityName} reached ${fmt(next.population)} residents. Reward ƒ${fmt(next.reward)}.`,
      });
    }
    this._update();

    // alerts
    const pop = e.population;
    const cov = e.coverage;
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
