import { MATERIALS, MATERIAL_IDS } from '../../shared/materials.js';
import { ZONE_IDS } from '../../shared/zoneCatalog.js';
import { CHARTERS, RANKS } from '../../shared/trade.js';
import { h, svg, setText, setClass, fmtInt, fmtMoney, fmtPct, fmtDate, fmtClock, fmtSigned, clamp01 } from './dom.js';
import { icon, ICONS } from './icons.js';
import { periodOf } from './tooltip.js';

/** The town's rank. */
export const milestoneName = (eco) => (eco.milestone && eco.milestone.name) || 'Founding';
export function dayPhase(hour) {
  if (hour < 5) return 'Night';
  if (hour < 7) return 'Dawn';
  if (hour < 11.5) return 'Morning';
  if (hour < 13.5) return 'Noon';
  if (hour < 17.5) return 'Afternoon';
  if (hour < 19.5) return 'Evening';
  if (hour < 21) return 'Dusk';
  return 'Night';
}

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };

/** Top bar: brand + city name + milestone badge, date / day-dial clock / speed, money / population / happiness, settings & shortcuts. */
export function createTopBar(hud) {
  const { world, events, tooltip } = hud;
  const eco = world.economy;
  const per = () => periodOf(world);
  const perAdj = () => ({ week: 'Weekly', month: 'Monthly', day: 'Daily', year: 'Yearly' })[per()] || 'Monthly';

  // ---------- left: brand ----------
  const cityName = h('div.fc-brand-city', { contenteditable: 'true', spellcheck: 'false', role: 'textbox', 'aria-label': 'City name' }, eco.cityName || 'Porto Corallo');
  cityName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); cityName.blur(); }
    if (e.key === 'Escape') { cityName.textContent = eco.cityName; cityName.blur(); }
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  });
  const rename = () => {
    const v = cityName.textContent.trim().slice(0, 32) || eco.cityName;
    if (v !== eco.cityName) { eco.cityName = v; events.emit('city:renamed', v); }
    return v;
  };
  cityName.addEventListener('blur', () => { cityName.textContent = rename(); });
  // a name half typed counts when the page is left, before the town is saved
  for (const going of ['visibilitychange', 'pagehide']) window.addEventListener(going, () => { if (document.activeElement === cityName) rename(); }, true);
  const tierEl = h('b', milestoneName(eco));
  const msFill = h('i');
  const brandSub = h('div.fc-brand-sub', h('span.fc-ms-badge', svg(icon('trophy')), tierEl), h('div.fc-ms-progress', msFill));
  tooltip.attach(brandSub, () => {
    const ms = eco.milestone || {};
    const rows = [{ k: 'Population', v: fmtInt(eco.population || 0) }];
    if (ms.next) rows.push({ k: 'Next rank', v: `${ms.next} · ${fmtInt(ms.nextPopulation || 0)}` });
    for (const id of (eco.trade && eco.trade.charters.signed) || []) rows.push({ k: RANKS[CHARTERS[id].rank].name, v: CHARTERS[id].name });
    return { icon: 'trophy', color: '#ffd66b', title: milestoneName(eco), desc: ms.next ? 'A town that grows large enough gets a new name, and chooses a charter to go with it.' : 'There is no higher rank.', rows, progress: ms.next ? ms.progress || 0 : 1 };
  });
  // timber and stone in the town's yard, one above the other
  const stock = MATERIAL_IDS.map((id) => ({ id, v: h('b', '0') }));
  const yardEl = h('button.fc-yard', { 'aria-label': 'Timber and stone', onClick: () => hud.treasury.toggle() }, stock.map(({ id, v }) => h('span', svg(icon(MATERIALS[id].icon)), v)));
  tooltip.attach(yardEl, () => {
    const m = eco.materials, n = (v) => Math.round(v).toLocaleString('en-US'), rows = [];
    if (m) for (const id of MATERIAL_IDS) {
      const used = m.repairs[id] + m.building[id], name = MATERIALS[id].name;
      rows.push({ k: `${name} from your own ${id === 'timber' ? 'woods' : 'quarries'}`, v: `+${n(m.made[id])}`, cls: m.made[id] > 0 ? 'free' : '', per: true }, { k: `${name} by ship`, v: `+${n(m.landed[id])}`, cls: m.landed[id] > 1 ? 'upkeep' : '', per: true }, { k: `${name} used`, v: `−\u2060${n(used)}`, per: true });
    }
    return { icon: 'timber', color: '#c08a52', title: 'Timber and stone', desc: `Houses are built of it, and the damp eats a little every week. What you do not fell or cut yourself comes by ship, for ƒ${MATERIALS.timber.price} and ƒ${MATERIALS.stone.price} a load. The yard holds ${n(m ? m.room : 0)} of each.`, rows };
  });
  const left = h('div.fc-panel.fc-top-left',
    h('div.fc-brand', h('div.fc-crest', { html: ICONS.crest }), h('div.fc-brand-text', cityName, brandSub)), h('div.fc-divider'), yardEl,
  );
  tooltip.attach(cityName, { icon: 'pin', title: 'City name', desc: 'Click to rename your city. Enter confirms, Esc cancels.' });

  // ---------- centre: date · clock · speed ----------
  const dateDay = h('div.fc-date-day');
  const dateSub = h('div.fc-date-sub');
  const dateEl = h('div.fc-date', svg(icon('calendar')), h('div.fc-date-text', dateDay, dateSub));

  // 24 h day dial (CS2 style): 12:00 at the top, 00:00 at the bottom. Day arc + night ring only; the
  // sun / moon marker rides OUTSIDE the ring so it never collides with the arc, and the digits carry the exact time.
  const dialSvg = sv('svg', { viewBox: '0 0 44 44', class: 'fc-dial-svg' });
  const defs = sv('defs', {});
  defs.innerHTML = `<linearGradient id="fc-dayGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff9d5c"/><stop offset="0.5" stop-color="#cfefff"/><stop offset="1" stop-color="#ff9d5c"/></linearGradient>
    <radialGradient id="fc-sunGlow"><stop offset="0" stop-color="#ffe9a8"/><stop offset="0.55" stop-color="#ffd66b"/><stop offset="1" stop-color="#ff9d5c"/></radialGradient>`;
  dialSvg.appendChild(defs);
  dialSvg.appendChild(sv('circle', { class: 'ring-night', cx: 22, cy: 22, r: 10.5 }));
  dialSvg.appendChild(sv('path', { class: 'arc-day', d: 'M11.5 22 A10.5 10.5 0 0 1 32.5 22' }));
  const markerG = sv('g', { class: 'marker' });
  const sunG = sv('g', { class: 'sun', transform: 'translate(22 6.5)' });
  sunG.appendChild(sv('circle', { class: 'sun-glow', cx: 0, cy: 0, r: 4.8 }));
  sunG.appendChild(sv('circle', { class: 'sun-disc', cx: 0, cy: 0, r: 3 }));
  const moonG = sv('g', { class: 'moon', transform: 'translate(22 6.5)' });
  moonG.appendChild(sv('circle', { class: 'moon-glow', cx: 0, cy: 0, r: 4.4 }));
  moonG.appendChild(sv('path', { class: 'moon-disc', d: 'M1.3 -3a3.3 3.3 0 1 0 1.7 5.5a2.7 2.7 0 0 1 -1.7 -5.5z' }));
  markerG.append(sunG, moonG);
  dialSvg.appendChild(markerG);
  const dialWrap = h('div.fc-dial');
  dialWrap.appendChild(dialSvg);

  const hh = h('span.hh', '00'), mm = h('span.mm', '00');
  const clockDigits = h('div.fc-clock-digits', hh, h('span.colon', ':'), mm);
  const clockPhase = h('div.fc-clock-phase', 'Afternoon');
  const clockEl = h('div.fc-clock', dialWrap, h('div.fc-clock-text', clockDigits, clockPhase));
  tooltip.attach(clockEl, () => ({ icon: 'clock', title: `${fmtClock(world.time.hour)} · ${dayPhase(world.time.hour)}`, desc: `One in-game hour passes every ${world.time.secondsPerHour} s at 1×. Drag the time-of-day slider in Settings to stage a screenshot.`, rows: [{ k: 'Night factor', v: `${Math.round((world.env.nightFactor || 0) * 100)} %` }], progress: (((world.time.hour % 24) + 24) % 24) / 24 }));

  // Speed: four unlabelled glyphs read as decoration, so every button carries its multiplier as text
  // ("Pause · 1× · 4× · 8×") and the group is captioned. A visitor can see at a glance that time runs.
  const speedBtns = [];
  const speedLabels = [];
  const speedDefs = [[0, 'pause', 'Pause', 'Space'], [1, 'play', 'Normal speed', '1'], [2, 'fast2', 'Fast', '2'], [3, 'fast3', 'Fastest', '3']];
  const multipliers = () => (world.simulation && world.simulation.api && world.simulation.api.speedMultipliers) || [0, 1, 4, 8];
  const speedEl = h('div.fc-speed', { role: 'group', 'aria-label': 'Simulation speed' });
  for (const [s, ic, label, key] of speedDefs) {
    const lab = h('span.fc-speed-label', s === 0 ? 'Pause' : `${multipliers()[s]}×`);
    const b = h('button', { class: ic === 'pause' ? 'pause' : '', 'aria-label': label, onClick: () => hud.setSpeed(s) }, svg(icon(ic)), lab);
    tooltip.attach(b, () => ({ icon: ic, title: s === 0 ? label : `${label} · ${multipliers()[s]}×`, key: s === 0 ? key : `Shift+${key}`, desc: s === 0 ? 'Freeze the simulation. Building still works while paused.' : `Run the city at ${multipliers()[s]}× speed.` }));
    speedBtns.push(b);
    speedLabels.push(lab);
    speedEl.appendChild(b);
  }
  /** The simulation module may publish different multipliers than the default [0,1,4,8]. */
  function refreshSpeedLabels() {
    const m = multipliers();
    for (let s = 1; s < speedLabels.length; s++) setText(speedLabels[s], `${m[s]}×`);
  }
  const center = h('div.fc-panel.fc-time', dateEl, h('div.fc-divider'), clockEl, h('div.fc-divider'), speedEl);

  // ---------- right: stats + buttons ----------
  const moneyV = h('div.fc-stat-value', fmtMoney(eco.money));
  const moneySubIcon = svg(icon('income'));
  const moneySubText = h('span');
  const moneySub = h('div.fc-stat-sub', moneySubIcon, moneySubText);
  const moneyEl = h('button.fc-stat.money', { 'aria-label': 'Treasury and taxes', 'aria-expanded': 'false', onClick: () => hud.treasury.toggle() }, h('div.fc-stat-icon', svg(icon('coin'))), h('div.fc-stat-body', moneyV, moneySub));
  tooltip.attach(moneyEl, () => {
    const net = (eco.income || 0) - (eco.expenses || 0);
    const tax = eco.taxRate || {};
    return {
      icon: 'coin', color: '#ffd66b', title: 'Treasury', key: 'T', desc: `${perAdj()} budget in gold florins. Click to set the taxes. Treasure hides keep gold safe and available to spend.`,
      rows: [
        { k: 'Income', v: `${fmtMoney(eco.income || 0)} / ${per()}`, cls: 'free' },
        { k: 'Expenses', v: `${fmtMoney(-(eco.expenses || 0))} / ${per()}`, cls: 'upkeep' },
        { k: 'Net', v: `${fmtMoney(net, { sign: true })} / ${per()}`, cls: net >= 0 ? 'free' : 'upkeep' },
        ...(eco.port ? [
          { k: 'Pub excise', v: fmtMoney(eco.port.excise), cls: 'free' },
          { k: 'Customs duties', v: fmtMoney(eco.port.duties), cls: 'free' },
          { k: 'Theft', v: fmtMoney(-eco.port.theft), cls: 'upkeep' },
          { k: 'Hidden gold', v: `${fmtMoney(Math.min(Math.max(0, eco.money), eco.port.storage))} / ${fmtMoney(eco.port.storage)}` },
        ] : []),
        { k: 'Tax rate', v: `${ZONE_IDS.map((k) => Math.round((tax[k] || 0) * 1000) / 10).join(' · ')} %` },
      ],
    };
  });

  const popV = h('div.fc-stat-value', fmtInt(eco.population));
  const popSubIcon = svg(icon('income'));
  const popSubText = h('span');
  const popSub = h('div.fc-stat-sub', popSubIcon, popSubText);
  const popEl = h('div.fc-stat.pop', h('div.fc-stat-icon', svg(icon('people'))), h('div.fc-stat-body', popV, popSub));
  tooltip.attach(popEl, () => {
    const unemployed = Math.max(0, (eco.workers || 0) - (eco.jobs || 0));
    return {
      icon: 'people', color: '#8fe0ff', title: 'Population', desc: `${milestoneName(eco)} — ${fmtInt(eco.households || 0)} households.`,
      rows: [
        { k: 'Workers', v: fmtInt(eco.workers || 0) },
        { k: 'Jobs', v: fmtInt(eco.jobs || 0) },
        { k: 'Unemployed', v: fmtInt(unemployed), cls: unemployed > (eco.workers || 0) * 0.1 ? 'upkeep' : '' },
      ],
    };
  });

  const happyV = h('div.fc-stat-value', fmtPct(eco.happiness));
  const meterFill = h('i');
  const happyIcon = h('div.fc-stat-icon', svg(icon('happiness')));
  const happyEl = h('div.fc-stat.happy', happyIcon, h('div.fc-stat-body', happyV, h('div.fc-meter', meterFill)));
  tooltip.attach(happyEl, () => ({ icon: 'happiness', color: '#6fe08c', title: 'Happiness', desc: 'Public buildings, food, shops, families in cottages, parks and low taxes raise it. Smoke, brawls and idle hands lower it. Unhappy people pay less, and leave.', rows: [{ k: 'City average', v: fmtPct(eco.happiness), cls: eco.happiness > 0.65 ? 'free' : eco.happiness > 0.4 ? '' : 'upkeep' }, { k: 'Taxes they pay', v: fmtPct(eco.spirit ?? 1), cls: (eco.spirit ?? 1) < 0.9 ? 'upkeep' : 'free' }], progress: eco.happiness }));

  const bellBadge = h('span.fc-badge');
  const bellBtn = h('button.fc-ibtn.fc-bell', { 'aria-label': 'Notifications', onClick: () => hud.toasts.centre.toggle() }, svg(icon('bell')), bellBadge);
  tooltip.attach(bellBtn, () => ({ icon: 'bell', title: 'Notifications', key: 'N', desc: hud.toasts.unread ? `${hud.toasts.unread} unread. Ships, budget reports and warnings collect here.` : 'Ships, budget reports and warnings collect here.' }));
  hud.toasts.onChange(({ unread }) => { setText(bellBadge, unread > 9 ? '9+' : String(unread)); setClass(bellBtn, 'has-unread', unread > 0); });
  // world grid overlay (terrain module): 8 m cells, heavier every 64 m
  const terrainApi = () => (world.terrain && world.terrain.api) || null;
  const gridBtn = h('button.fc-ibtn', { 'aria-label': 'Grid', 'aria-pressed': 'false', onClick: () => { const t = terrainApi(); if (t && t.toggleGrid) t.toggleGrid(); } }, svg(icon('grid')));
  tooltip.attach(gridBtn, () => ({
    icon: 'grid', title: 'Grid', key: 'G',
    desc: 'Shows an 8 m grid on the ground (the size of a zoning cell), with a heavier line every 64 m. While it is on, road points snap to grid corners — hold Shift to place freely.',
  }));
  const syncGrid = () => { const on = !!(terrainApi() && terrainApi().gridVisible); gridBtn.classList.toggle('is-on', on); gridBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); };
  events.on('grid:changed', syncGrid);
  const settingsBtn = h('button.fc-ibtn', { 'aria-label': 'Settings', onClick: () => hud.settings.toggle() }, svg(icon('settings')));
  tooltip.attach(settingsBtn, { icon: 'settings', title: 'Settings', key: 'O', desc: 'Save the town or go back to the start screen; graphics quality, weather and time of day.' });
  const keysBtn = h('button.fc-ibtn', { 'aria-label': 'Keyboard shortcuts', onClick: () => hud.shortcuts.toggle() }, svg(icon('keyboard')));
  tooltip.attach(keysBtn, { icon: 'keyboard', title: 'Keyboard shortcuts', key: '?', desc: 'Everything you can do without touching the mouse.' });
  const right = h('div.fc-panel.fc-top-right', moneyEl, h('div.fc-divider'), popEl, h('div.fc-divider'), happyEl, h('div.fc-divider'), gridBtn, bellBtn, settingsBtn, keysBtn);

  const el = h('div.fc-top', left, center, right);
  hud.root.appendChild(el);

  // ---------- updates ----------
  let lastMoney = eco.money, popHistory = [], lastPopSample = 0, lastDateKey = '', lastHappyIcon = '';
  const bump = (v) => { v.classList.remove('bump'); void v.offsetWidth; v.classList.add('bump'); };

  // gold that is still in the air: spent and earned as it is, but not counted here until it lands
  let coming = 0, landing = 0;
  /** `pay` is on its way in `n` coins. → what each of them calls when it lands */
  function expect(pay, n) {
    coming += pay;
    clearTimeout(landing);
    landing = setTimeout(() => { coming = 0; refreshStats(); }, 4000);          // whatever happens to a coin, the sum is right in the end
    refreshStats();
    return () => { coming = Math.max(0, coming - pay / n); if (coming < 0.5) coming = 0; refreshStats(); moneyEl.classList.remove('is-paid'); void moneyEl.offsetWidth; moneyEl.classList.add('is-paid'); };
  }

  function refreshStats() {
    if (document.activeElement !== cityName && eco.cityName && cityName.textContent !== eco.cityName) cityName.textContent = eco.cityName;
    const money = (eco.money || 0) - coming;
    setText(moneyV, fmtMoney(money));
    setClass(moneyV, 'is-neg', money < 0);
    if (Math.abs(money - lastMoney) > 0.5) { bump(moneyV); lastMoney = money; }
    const net = (eco.income || 0) - (eco.expenses || 0);
    setText(moneySubText, `${fmtMoney(net, { sign: true })} / ${per()}`);
    setClass(moneySub, 'is-pos', net > 0); setClass(moneySub, 'is-neg', net < 0);
    const netIcon = net < 0 ? 'expense' : 'income';
    if (moneySubIcon.dataset.ic !== netIcon) { moneySubIcon.dataset.ic = netIcon; moneySubIcon.innerHTML = icon(netIcon); }

    const waits = eco.materials && eco.materials.owed;
    for (const { id, v } of stock) { setText(v, fmtInt(Math.floor((eco.stock && eco.stock[id]) || 0))); setClass(v, 'is-neg', !!waits && waits[id] > 0.5); }

    const pop = eco.population || 0;
    setText(popV, fmtInt(pop));
    setText(tierEl, milestoneName(eco));
    const ms = eco.milestone;
    msFill.style.width = `${Math.round((ms && ms.next ? ms.progress || 0 : 1) * 100)}%`;
    const now = performance.now();
    const lastPop = popHistory.length ? popHistory[popHistory.length - 1][1] : pop;
    if (Math.abs(pop - lastPop) > Math.max(50, lastPop * 0.2)) popHistory = []; // data load / city import — not a trend
    if (!popHistory.length || now - lastPopSample > 2000) { popHistory.push([now, pop]); lastPopSample = now; while (popHistory.length > 1 && now - popHistory[0][0] > 30000) popHistory.shift(); }
    const delta = popHistory.length ? pop - popHistory[0][1] : 0;
    if (delta !== 0) { setText(popSubText, `${fmtSigned(delta)} citizens`); const ic = delta > 0 ? 'income' : 'expense'; if (popSubIcon.dataset.ic !== ic) { popSubIcon.dataset.ic = ic; popSubIcon.innerHTML = icon(ic); } popSubIcon.style.display = ''; }
    else { setText(popSubText, `${fmtInt(eco.jobs || 0)} jobs`); popSubIcon.style.display = 'none'; }
    setClass(popSub, 'is-pos', delta > 0); setClass(popSub, 'is-neg', delta < 0);

    const hp = clamp01(eco.happiness || 0);
    setText(happyV, fmtPct(hp));
    meterFill.style.width = `${Math.round(hp * 100)}%`;
    meterFill.style.setProperty('--m', hp >= 0.65 ? '#6fe08c' : hp >= 0.4 ? '#ffc247' : '#ff6b6b');
    setClass(happyEl, 'is-low', hp < 0.55 && hp >= 0.35); setClass(happyEl, 'is-bad', hp < 0.35);
    const hIcon = hp < 0.35 ? 'sad' : 'happiness';
    if (hIcon !== lastHappyIcon) { lastHappyIcon = hIcon; happyIcon.innerHTML = `<span class="fc-icon">${icon(hIcon)}</span>`; }
  }

  let lastDeg = NaN;
  function refreshTime() {
    const t = world.time;
    const hour = ((t.hour % 24) + 24) % 24;
    const c = fmtClock(hour);
    setText(hh, c.slice(0, 2)); setText(mm, c.slice(3, 5));
    const paused = t.paused || t.speed === 0;
    setText(clockPhase, paused ? 'Paused' : dayPhase(hour));
    setClass(clockEl, 'is-running', !paused); setClass(clockEl, 'is-paused', paused);
    const deg = Math.round(((hour / 24) * 360 + 180) * 10) / 10; // 12:00 → top
    if (deg !== lastDeg) { lastDeg = deg; markerG.setAttribute('transform', `rotate(${deg} 22 22)`); sunG.setAttribute('transform', `translate(22 6.5) rotate(${-deg})`); moonG.setAttribute('transform', `translate(22 6.5) rotate(${-deg})`); }
    const night = (world.env.nightFactor ?? (hour < 6 || hour > 19.5 ? 1 : 0)) > 0.5;
    setClass(dialWrap, 'is-night', night);
    const key = `${t.day}-${t.month}-${t.year}`;
    if (key !== lastDateKey) {
      lastDateKey = key;
      const d = fmtDate(t);
      setText(dateDay, `${t.day} ${d.month.slice(0, 3)} ${t.year}`);
      setText(dateSub, d.weekday);
    }
    for (let i = 0; i < speedBtns.length; i++) setClass(speedBtns[i], 'is-on', (paused ? 0 : t.speed) === i);
    setClass(speedEl, 'is-paused', paused);
  }

  refreshStats();
  refreshSpeedLabels();
  refreshTime();
  return { el, refreshStats, expect, refreshTime, refreshSpeedLabels, cityName, moneyEl, settingsBtn, keysBtn, bellBtn, gridBtn, speedEl, speedBtns };
}
