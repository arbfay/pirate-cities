/**
 * simulation module — game clock, economy, population, demand, ships and charters, ranks and public buildings.
 *
 * World contract (ARCHITECTURE.md §4/§5):
 *   world.time       hour/day/month/year/speed advanced here; `time:tick` every frame
 *   world.economy    money, population, households, jobs, workers, income, expenses, taxRate,
 *                    happiness, demand{…} (+ employed, unemployment, coverage, budget, milestone…)
 *                    income / expenses / net are per game week (economy.period === 'week')
 *   world.services   { api, list, types, version } — place(type,x,z), coverageAt(x,z,type)
 *   simulation.api   setSpeed, setTax, tick, stats (+ fastForward, setInfoView, …)
 * Events: time:tick (frame), sim:tick (game minute), economy:changed (hour), economy:budget (week),
 *         notification, milestone, trade:changed (a ship, a deal, a charter), service:added/removed, services:changed, time:day/week/month/year.
 *
 * Pure logic per frame (O(1)); O(buildings) once per game hour. Service-building visuals and the
 * coverage info-view live in visuals.js and load lazily on first use.
 */
import { hashString } from '../../shared/random.js';
import { GameClock, SPEED_MULTIPLIER } from './clock.js';
import { ServicesModel, SERVICE_TYPES, SERVICE_IDS } from './services.js';
import { Economy } from './economy.js';
import { Milestones } from './milestones.js';
import { Trade } from './trade.js';
import { RANKS } from '../../shared/trade.js';

export const name = 'simulation';

let ctx = null, clock = null, services = null, economy = null, milestones = null, trade = null, visuals = null;
let minuteCounter = 0;
let hourWatch = 0;
const notifications = [];

export const api = {
  types: SERVICE_TYPES,
  serviceIds: SERVICE_IDS,
  ranks: RANKS,
  speedMultipliers: SPEED_MULTIPLIER,
  notifications,
  services: null,

  /** 0 paused · 1 normal · 2 double · 3 quadruple */
  setSpeed(step) { return clock.setSpeed(step); },
  getSpeed() { return ctx.world.time.speed; },
  setTax(type, rate) { return economy.setTax(type, rate); },
  getTax(type) { return ctx.world.economy.taxRate[type]; },
  /** Ships, standing and charters (trade.js). */
  get trade() { return trade ? trade.api : null; },
  /** Timber and stone: what houses take, what is there (yard.js). */
  get yard() { return economy ? economy.yard : null; },
  /** Who lives in a building; pass what this returned to move them back in (undo). */
  household(id, back) { return economy ? economy.household(id, back) : null; },
  /** Local land value 0..1 at a world point (services nearby, industry within 120 m, city happiness). */
  landValueAt(x, z) { return economy ? economy.landValueAt(x, z) : ctx.world.economy.landValue; },

  /** Step the simulation by whole game minutes (deterministic, no rendering involved). */
  tick(minutes = 1) {
    const n = Math.max(0, Math.floor(minutes));
    if (n === 0) return;
    clock.resetPending();
    const reportBefore = economy.lastBudget();
    const bulk = n > 60; // long fast-forwards: one summary sim:tick instead of thousands
    economy.quiet = bulk;
    for (let i = 0; i < n; i++) { clock.advance(60); simMinute(bulk); }
    economy.quiet = false;
    clock.resetPending();
    if (bulk) {
      // one summary instead of a budget notification per skipped week
      const report = economy.lastBudget();
      if (report && report !== reportBefore) economy.notifyBudget(report);
      ctx.events.emit('trade:changed', { ship: null, trade: ctx.world.economy.trade });
      emitSimTick(true);
    }
  },
  /** Advance the world by `gameSeconds` instantly (demo start). */
  fastForward(gameSeconds) { api.tick(Math.round(gameSeconds / 60)); },

  /** Snapshot of everything the HUD / critics want to know. */
  stats() {
    const w = ctx.world, e = w.economy, t = w.time;
    return {
      time: { hour: +t.hour.toFixed(3), day: t.day, month: t.month, year: t.year, weekday: t.weekday, totalDays: t.totalDays, speed: t.speed, paused: t.paused, text: clock.format() },
      money: Math.round(e.money), income: e.income, expenses: e.expenses, net: e.net, period: e.period,
      population: e.population, households: e.households, jobs: e.jobs, workers: e.workers, employed: e.employed,
      residentialCapacity: e.residentialCapacity,
      unemployment: +e.unemployment.toFixed(3), jobFill: +e.jobFill.toFixed(3), happiness: +e.happiness.toFixed(3),
      education: +e.education.toFixed(3), pollution: +e.pollution.toFixed(3), congestion: +e.congestion.toFixed(3), landValue: +e.landValue.toFixed(3),
      demand: { ...e.demand }, taxRate: { ...e.taxRate }, demandByUse: { ...e.demandByUse }, needs: { ...e.needs }, uses: structuredClone(e.uses),
      coverage: { ...e.coverage }, port: { ...e.port }, disorder: e.disorder, services: services.stats(), serviceBuildings: services.list.length,
      milestone: e.milestone, standing: { ...e.trade.standing }, ships: e.trade.ships.map((s) => `${s.side} ${s.offer.kind} ${s.state}`), store: { ...e.trade.store }, budget: e.budget, alerts: e.alerts.map((a) => a.key),
      minuteTicks: minuteCounter,
    };
  },
  formatTime() { return clock.format(); },
  setInfoView(type) { return services.setInfoView(type); },
  getInfoView() { return services.infoView; },
  notify(kind, title, text) { ctx.events.emit('notification', { kind, title, text }); },
  /** Internals for debugging. */
  internals() { return { clock, services, economy, milestones, trade, visuals }; },
};

function simMinute(quiet) {
  minuteCounter++;
  const ranHour = economy.minute();
  if (ranHour) {
    hourWatch++;
    milestones.tick();
  }
  if (!quiet) emitSimTick(false);
}
function emitSimTick(fastForward) {
  const t = ctx.world.time;
  ctx.events.emit('sim:tick', { minute: minuteCounter, hour: t.hour, day: t.day, month: t.month, year: t.year, fastForward });
}

export async function init(c) {
  ctx = c;
  const { world, events, config } = ctx;
  const rng = world.rng.fork(hashString('simulation'));

  clock = new GameClock(world, events);
  services = new ServicesModel(world, events, world.economy);
  world.services.api = services.api;
  world.services.list = services.list;
  world.services.types = SERVICE_TYPES;
  world.services.version = 0;
  world.services.infoView = null;
  economy = new Economy(world, events, services, rng);
  trade = new Trade(world, events, economy, services, world.rng.fork(hashString('ships')));
  milestones = new Milestones(world, events, trade);
  api.services = services.api;
  world.simulation = { api };
  if (world.history) world.history.keep('services', services.keeper());
  if (world.saves) {
    world.saves.keep('services', services);
    world.saves.keep('simulation', {
      save: () => ({ clock: clock.save(), economy: economy.save(), trade: trade.save(), ranks: milestones.save(), notifications }),
      load(was) {
        clock.load(was.clock);
        economy.load(was.economy);
        trade.load(was.trade);
        milestones.load(was.ranks);
        notifications.splice(0, Infinity, ...was.notifications);
        events.emit('time:set', world.time.hour);
        events.emit('economy:changed', world.economy);
        events.emit('trade:changed', { ship: null, trade: world.economy.trade });
      },
      start: (was) => clock.start(was.clock),
    });
  }

  events.on('notification', (n) => {
    if (!n || n.quiet) return;
    notifications.unshift({ ...n, day: world.time.totalDays, hour: world.time.hour });
    if (notifications.length > 50) notifications.length = 50;
  });
  // keep the projected income/expenses fresh when the road network changes
  events.on('roads:changed', () => economy.recomputeRates());
  events.on('parks:changed', () => economy.recomputeRates());
  services.api.onChange(() => economy.recomputeRates());

  if (config.get('services_visuals', '1') !== '0') {
    const { ServiceVisuals } = await import('./visuals.js');
    visuals = new ServiceVisuals(ctx, services);
  }

  economy.recomputeRates();
  events.emit('economy:changed', world.economy);
}

export function update(dt) {
  const n = clock.update(dt);
  for (let i = 0; i < n; i++) simMinute(false);
  if (visuals) visuals.update(dt);
}

export function dispose() {
  if (visuals) visuals.dispose();
}
