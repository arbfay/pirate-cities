/**
 * Milestones (population thresholds with cash rewards) and city alerts (service shortages,
 * unemployment, deficits). Emits `notification` { kind, title, text } and `milestone`.
 */
import { fmt } from './economy.js';

export const MILESTONES = [
  { name: 'Anchorage', population: 120, reward: 25000 },
  { name: 'Fishing Village', population: 400, reward: 40000 },
  { name: 'Trading Post', population: 1000, reward: 60000 },
  { name: 'Free Village', population: 2200, reward: 90000 },
  { name: 'Harbour Town', population: 4000, reward: 120000 },
  { name: 'Market Town', population: 7000, reward: 160000 },
  { name: 'Merchant Port', population: 11000, reward: 200000 },
  { name: 'Fortified Port', population: 16000, reward: 260000 },
  { name: 'Free Port', population: 24000, reward: 320000 },
  { name: 'Corsair Haven', population: 34000, reward: 400000 },
  { name: 'Maritime City', population: 50000, reward: 500000 },
  { name: 'Merchant Republic', population: 70000, reward: 650000 },
  { name: 'Grand Republic', population: 100000, reward: 800000 },
  { name: 'Sea Power', population: 150000, reward: 1000000 },
  { name: 'Maritime Empire', population: 250000, reward: 1500000 },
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
    check('well', pop >= 20 && cov.well < 0.5, 'warning', 'Water shortage', 'Dig water wells close to homes. Nearby pubs can then open their kitchens.');
    check('grain', pop >= 50 && cov.granary < 0.5, 'warning', 'Empty larders', 'Build a granary near hungry families to keep them in town.');
    check('watch', pop >= 150 && e.disorder > 0.25, 'warning', 'Rowdy patrons', 'Place the Town Watch near homes served by pubs.');
    check('church', pop >= 300 && cov.church < 0.3 && e.unemployment > 0.2, 'info', 'Families leaving', 'Church relief helps households stay until they find work.');
    check('hide', e.port?.theft > 300, 'info', 'Gold going missing', 'A treasure hide protects up to ƒ200,000 from theft. You can still spend the gold.');
    check('unemployment', pop >= 200 && e.unemployment > 0.15, 'warning', 'High unemployment', `${Math.round(e.unemployment * 100)} % of the workforce is out of work. Zone commercial or industrial areas.`);
    // structural shortage: more jobs than a fully occupied housing stock could ever staff
    check('jobs', pop >= 200 && e.jobs > 60 && e.unemployment < 0.05 && e.jobs > e.residentialCapacity * 0.62 * 1.25, 'info', 'Businesses need workers', 'Companies cannot find staff — zone more housing.');
    check('happiness', pop >= 100 && e.happiness < 0.4, 'warning', 'Citizens are unhappy', 'Happiness is low. Check services, taxes and traffic.');
    check('deficit', e.net < 0 && e.money < 60000, 'warning', 'Budget deficit', `The city loses ƒ${fmt(-e.net)} a ${e.period || 'week'}. Raise taxes or cut services.`);
    check('bankrupt', e.money < 0, 'alert', 'The city is broke', 'Services run at reduced efficiency until the budget recovers.');
    e.alerts = alerts;
  }
}
