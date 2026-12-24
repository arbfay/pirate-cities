import { MATERIALS, MATERIAL_IDS } from '../../shared/materials.js';
import { h, svg, setText, setClass, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { ZONES, ZONE_IDS } from '../../shared/zoneCatalog.js';

const TAXED = ZONE_IDS.map((id) => ({ id, label: ZONES[id].name, icon: ZONES[id].icon, color: ZONES[id].color }));
const MAX = 30;       // per cent; what the simulation accepts
const DODGE = 12;     // from here on people start to dodge the taxman (economy.js, recomputeRates)

/** What to tell the player about the rates as they stand. */
function advice(rates) {
  const top = Math.max(...rates);
  if (top > 26) return 'Above 26 % so many dodge the taxman that you take in less, not more.';
  if (top > DODGE) return `Above ${DODGE} % some start to dodge the taxman, and fewer want to settle or trade here.`;
  if (Math.max(...rates) < 7) return 'Low taxes please the town and draw settlers and traders.';
  return 'Lower taxes please the town and draw settlers; higher ones fill the treasury.';
}

/** Treasury dropdown, opened from the money in the top bar: a tax slider per zone and the weekly accounts. */
export function createTreasury(hud) {
  const { world, tooltip } = hud, eco = world.economy;
  const sim = () => world.simulation && world.simulation.api;
  const pct = (rate) => Math.round(rate * 1000) / 10;

  const rows = TAXED.map((t) => {
    const rate = h('b'), takes = h('span.takes');
    const input = h('input', { type: 'range', min: '0', max: String(MAX), step: '0.5', 'aria-label': `Tax on ${t.label.toLowerCase()}, per cent` });
    const row = h('div.fc-tax', { style: { '--chip': t.color } },
      h('div.fc-tax-head', svg(icon(t.icon)), h('span.name', t.label), takes, rate),
      h('div.fc-slider', h('div.track'), input));
    let held = false;
    input.addEventListener('input', () => { held = true; if (sim()) sim().setTax(t.id, input.value / 100); });
    input.addEventListener('change', () => { held = false; });
    input.addEventListener('pointerup', () => input.blur());       // hand the keyboard back to the map
    return { ...t, el: row, refresh() {
      const v = pct((eco.taxRate && eco.taxRate[t.id]) || 0);
      if (!held) input.value = String(v);
      row.style.setProperty('--at', `${(v / MAX) * 100}%`);
      setText(rate, `${v} %`);
      input.setAttribute('aria-valuetext', `${v} per cent`);
      setText(takes, fmtMoney((eco.taxes && eco.taxes[t.id]) || 0));
      setClass(row, 'is-steep', v > DODGE);
    } };
  });
  const hint = h('div.fc-set-hint'), mood = h('b'), paid = h('b');

  const account = (label, value) => {
    const v = h('span.v'), el = h('div.fc-account', h('span.k', label), v);
    return { el, refresh() { const n = value(); setText(v, fmtMoney(n, { sign: true })); setClass(v, 'is-pos', n > 0); setClass(v, 'is-neg', n < 0); } };
  };
  const cost = (k) => -((eco.costs && eco.costs[k]) || 0), port = (k) => (eco.port && eco.port[k]) || 0;
  const accounts = [
    account('Taxes', () => TAXED.reduce((n, t) => n + ((eco.taxes && eco.taxes[t.id]) || 0), 0)),
    account('Pub excise', () => port('excise')),
    account('Customs duties', () => port('duties')),
    account('Tobacco sold', () => (eco.farms && eco.farms.sold) || 0),
    account('Dye-wood and copper sold', () => (eco.works && eco.works.sold) || 0),
    account('Grain from abroad', () => cost('grain')),
    account('Timber and stone from abroad', () => cost('materials')),
    account('Public buildings', () => cost('services')),
    account('Streets', () => cost('roads')),
    account('Parks', () => cost('parks')),
    account('Fields', () => cost('farms')),
    account('Woods and quarries', () => cost('works')),
    account('Town hall', () => cost('admin')),
    account('Theft', () => -port('theft')),
  ];
  // timber and stone: what is in the yard, and what comes and goes in a week
  const loads = (v) => Math.round(v).toLocaleString('en-US'), store = MATERIAL_IDS.map((id) => {
    const have = h('b'), flow = h('span.v'), row = h('div.fc-account', h('span.k', MATERIALS[id].name, ' ', have), flow);
    return { el: row, refresh() {
      const m = eco.materials, used = m ? m.repairs[id] + m.building[id] : 0;
      setText(have, loads(Math.floor((eco.stock && eco.stock[id]) || 0)));
      setText(flow, m ? `+${loads(m.made[id])} own, +${loads(m.landed[id])} by ship, −${loads(used)}` : '');
    } };
  });
  const net = account('Left over', () => (eco.income || 0) - (eco.expenses || 0));
  net.el.classList.add('is-total');
  const deals = account('Deals with ships, last seven days', () => (eco.trade ? eco.trade.deals.reduce((n, d) => n + d.pay, 0) : 0));

  const el = h('div.fc-panel.fc-settings.fc-treasury', { role: 'dialog', 'aria-label': 'Treasury' },
    h('div.fc-set-head', svg(icon('coin')), h('h3', 'Treasury'), h('button.fc-info-close', { 'aria-label': 'Close treasury', onClick: () => close() }, svg(icon('close')))),
    h('div.fc-set-section', h('div.fc-set-label', 'Taxes', h('span', 'per week')), rows.map((r) => r.el), hint, h('div.fc-set-label', 'Effect on happiness', mood), h('div.fc-set-label', 'Paid by a town in this mood', paid)),
    h('div.fc-set-section', h('div.fc-set-label', 'Accounts', h('span', 'per week')), h('div.fc-accounts', accounts.map((a) => a.el), net.el, deals.el)),
    h('div.fc-set-section', h('div.fc-set-label', 'The town’s yard', h('span', 'loads per week')), h('div.fc-accounts', store.map((a) => a.el))),
  );
  hud.root.appendChild(el);

  function refresh() {
    for (const r of [...rows, ...accounts, ...store, net, deals]) r.refresh();
    setText(hint, advice(TAXED.map((t) => pct((eco.taxRate && eco.taxRate[t.id]) || 0))));
    const m = Math.round((eco.taxMood || 0) * 100);
    setText(mood, m ? `${m > 0 ? '+' : '−'}${Math.abs(m)} %` : 'none');
    setClass(mood, 'is-pos', m > 0); setClass(mood, 'is-neg', m < 0);
    const share = eco.spirit == null ? 1 : eco.spirit;
    setText(paid, `${Math.round(share * 100)} %`);
    setClass(paid, 'is-neg', share < 0.9);
  }
  function open() {
    tooltip.hide();
    if (hud.settings.isOpen) hud.settings.close();
    if (hud.harbour.isOpen) hud.harbour.close();
    if (hud.toasts.centre.isOpen) hud.toasts.centre.close();
    el.classList.add('is-open');
    hud.root.classList.add('settings-open');
    setClass(hud.top.moneyEl, 'is-on', true);
    hud.top.moneyEl.setAttribute('aria-expanded', 'true');
    refresh();
  }
  function close() {
    el.classList.remove('is-open');
    hud.root.classList.remove('settings-open');
    setClass(hud.top.moneyEl, 'is-on', false);
    hud.top.moneyEl.setAttribute('aria-expanded', 'false');
  }
  return { el, open, close, refresh, toggle: () => (el.classList.contains('is-open') ? close() : open()), get isOpen() { return el.classList.contains('is-open'); } };
}
