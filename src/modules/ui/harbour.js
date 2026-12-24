import { h, svg, clear, setText, setClass, act, fmtHours, fmtInt, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { bubble } from './cards.js';
import { flag } from './masts.js';
import { lines, signed } from './charters.js';
import { GOODS, GOOD_IDS, LEVELS, SIDES, SIDE_IDS, homeOf, levelOf } from '../../shared/trade.js';

/**
 * Harbour panel, opened from the dock: the ships in a row each, what the Crown and the pirates think of the town, what waits in
 * the warehouses and the charters signed. What a ship wants is on her card (shipcard.js), what a rank asks on three cards
 * (charters.js); `open` with a ship or 'charter' leads there. Everything comes from `economy.trade`.
 */
export function createHarbour(hud) {
  const { world, tooltip } = hud, eco = world.economy;
  const api = () => world.simulation && world.simulation.api.trade, trade = () => eco.trade;
  let shown = '', seats = new Map();                   // what the lists were drawn from; the order of the ships since the panel opened

  // ---------- standing ----------
  const sides = SIDE_IDS.map((id) => {
    const def = SIDES[id], level = h('span'), value = h('b'), fill = h('i.fill'), home = h('i.home');
    const el = h('div.fc-side', { style: { '--chip': def.color } }, h('i', { class: `fc-flag ${id}` }, svg(icon(def.icon))), h('div.body', h('div.head', level, value), h('div.bar', fill, home, LEVELS[id].slice(1).map((l) => h('i.tick', { style: { left: `${l.from}%` } })))));
    tooltip.attach(el, () => { const now = levelOf(id, trade().standing[id]), next = LEVELS[id][LEVELS[id].indexOf(now) + 1]; return { icon: def.icon, color: def.color, title: `${def.name}: ${now.name.toLowerCase()}`, desc: `${now.says} ${def.likes}`, rows: [...(next ? [{ k: `“${next.name}” from`, v: String(next.from) }] : []), { k: 'Where the town by itself puts it', v: fmtInt(Math.max(0, homeOf[id](eco))) }, { k: 'Earned from them in seven days', v: fmtMoney(api().earned(id)) }] }; });
    return { el, refresh() {
      const v = trade().standing[id];
      setText(level, levelOf(id, v).name); setText(value, fmtInt(v));
      fill.style.width = `${v}%`; home.style.left = `${Math.max(0, Math.min(100, homeOf[id](eco)))}%`;
    } };
  });

  // ---------- goods ----------
  const goods = GOOD_IDS.map((id) => {
    const def = GOODS[id], have = h('b'), fill = h('i.fill'), el = h('div.fc-good', { style: { '--chip': def.color } }, h('div', svg(icon(def.icon)), have), h('div.bar', fill));
    tooltip.attach(el, () => ({ icon: def.icon, color: def.color, title: def.name, desc: `Made by: ${def.from.toLowerCase()}. Half of it is kept for ships until the warehouses are full; passing merchants buy the rest${id === 'provisions' ? '' : `, at ƒ${def.price} each at best`}.`, rows: [{ k: 'Made in a week', v: trade().made[id] >= 0.5 ? `+${fmtInt(trade().made[id])}` : 'none' }] }));
    return { el, refresh() {
      const t = trade(), n = Math.floor(t.store[id] + 1e-6);
      el.setAttribute('aria-label', `${def.name}: ${n} of ${t.room}`);
      setText(have, String(n));
      fill.style.width = `${Math.min(100, n / t.room * 100)}%`; setClass(el, 'is-idle', t.made[id] < 0.5 && n < 1);
    } };
  });

  const room = h('span');

  // ---------- ships ----------
  function row(ship) {
    const t = trade(), a = api(), says = bubble(ship, a.answers(ship)), kind = a.offers[ship.offer.kind], left = h('small');
    left.dataset.ship = ship.id;
    return h('button.fc-ship', { data: { ship: ship.id }, onClick: act(() => open(ship.id)) }, flag(ship, t.hours),
      h('span.body', h('b', says ? kind.title(ship.offer, ship) : `The ${ship.name}`), left),
      says ? h('em', { class: says.tone ? `is-${says.tone}` : '' }, svg(icon(says.icon)), says.text) : null);
  }
  const when = (ship) => {
    const t = trade();
    if (ship.state === 'arriving') return 'On the horizon';
    if (ship.state === 'leaving') return 'Outward bound';
    if (ship.over && ship.offer.closes && t.blockedFor > 0) return `Blocks the harbour for ${fmtHours(t.blockedFor)}`;
    return ship.over ? 'Sails with the tide' : `Stays ${fmtHours(Math.max(1, ship.until - t.hours))}`;
  };

  const ships = h('div.fc-ships'), calm = h('p'), note = h('button.fc-note', { onClick: act(() => open('charter')) }, svg(icon('charter')), h('span'));
  const papers = h('div.fc-papers'), papersSection = h('div.fc-set-section', h('h4', 'Charters signed'), papers);
  const el = h('div.fc-panel.fc-settings.fc-harbour', { role: 'dialog', 'aria-label': 'Harbour' },
    h('div.fc-set-head', svg(icon('ship')), h('h3', 'Harbour'), h('button.fc-info-close', { 'aria-label': 'Close harbour', onClick: () => close() }, svg(icon('close')))),
    h('div.fc-set-section', note, ships, calm), h('div.fc-set-section', h('h4', 'What they think of you'), sides.map((s) => s.el)),
    h('div.fc-set-section', h('h4', 'In the warehouses', room), h('div.fc-goods', goods.map((g) => g.el))), papersSection,
  );
  hud.root.appendChild(el);

  /** The rows are drawn anew only when something about them changed, and never while a button is held down: the click would land on one that is gone. */
  function draw() {
    const t = trade(), a = api();
    if (!t || !a) return;
    if (!el.querySelector('button:active')) {
      const now = JSON.stringify([t.charters, t.ships.map((s) => [s.id, s.state, s.over, bubble(s, a.answers(s))]), t.hours >> 1]);
      if (now !== shown) {
        shown = now;
        clear(ships);
        // those at anchor first when the panel opens; after that everybody keeps her place, whatever becomes of her
        const order = { anchored: 0, arriving: 1, leaving: 2 };
        for (const s of [...t.ships].sort((x, y) => order[x.state] - order[y.state])) if (!seats.has(s.id)) seats.set(s.id, seats.size);
        for (const s of [...t.ships].sort((x, y) => seats.get(x.id) - seats.get(y.id))) ships.appendChild(row(s));
        const n = t.charters.pending.length;
        note.style.display = n ? '' : 'none';
        setText(note.lastChild, n > 1 ? `Choose ${n} charters` : 'Choose a charter');
        clear(papers);
        for (const c of signed(t)) papers.appendChild(h('div', h('b', c.name), h('div.fc-fx', lines(c))));
        papersSection.style.display = t.charters.signed.length ? '' : 'none';
        calm.style.display = t.ships.length ? 'none' : '';
      }
    }
    setText(calm, t.blockedFor > 0 ? `A frigate lies across the harbour mouth for ${fmtHours(t.blockedFor)} more.` : eco.population < 30 ? 'Captains begin to call once some thirty people live here.' : 'Nobody at anchor. Warehouses draw more ships.');
    for (const left of ships.querySelectorAll('small')) { const s = a.get(left.dataset.ship); if (s) setText(left, when(s)); }
  }
  function refresh() {
    const t = trade();
    if (!t) return;
    hud.toolbar.refreshHarbour(t.ships.filter((s) => s.state === 'anchored' && !s.over).length + t.charters.pending.length);
    hud.card.refresh();
    hud.masts.refresh();
    if (!isOpen()) return;
    for (const r of [...sides, ...goods]) r.refresh();
    setText(room, `room for ${t.room} of each`);
    draw();
  }
  const isOpen = () => el.classList.contains('is-open');
  const others = () => { for (const p of [hud.settings, hud.treasury, hud.toasts.centre]) if (p.isOpen) p.close(); };

  /** `at`: a ship, whose card opens; 'charter' for the question a new rank asks; nothing for the panel, with the ships in sight. */
  function open(at = null) {
    const ship = at && at !== 'charter' ? api().get(at) : null;
    tooltip.hide();
    others();
    if (ship && ship.state !== 'leaving') { close(); hud.card.open(ship); return; }
    if (at === 'charter' && hud.charters.open()) { close(); hud.card.close(); return; }
    hud.card.close();
    seats = new Map(); shown = '';
    el.classList.add('is-open');
    hud.root.classList.add('settings-open', 'harbour-open');
    setClass(hud.toolbar.harbourBtn, 'is-open', true);
    hud.toolbar.harbourBtn.setAttribute('aria-expanded', 'true');
    refresh();
    // from the far end of the town, the way to the ships: all of them in the part of the picture the panel leaves free
    const there = world.harbour ? world.harbour.api.ships().filter((s) => s.ship.state === 'anchored') : [];
    const phone = hud.root.classList.contains('is-phone'), free = phone ? Infinity : el.offsetLeft;
    if (there.length && !there.every((s) => { const b = hud.masts.spot(s.id); return b && b.x + b.w / 2 < free; })) hud.lookAt(there, 85, phone ? [0, 0.5] : [0.17, 0]);
  }
  function close() {
    if (!isOpen()) return;
    el.classList.remove('is-open');
    hud.root.classList.remove('settings-open', 'harbour-open');
    setClass(hud.toolbar.harbourBtn, 'is-open', false);
    hud.toolbar.harbourBtn.setAttribute('aria-expanded', 'false');
  }
  return { el, open, close, refresh, toggle: () => (isOpen() ? close() : open()), get isOpen() { return isOpen(); } };
}
