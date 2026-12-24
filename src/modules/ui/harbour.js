import { h, svg, clear, setText, setClass, moneyNodes, fmtInt, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { CHARTERS, GOODS, GOOD_IDS, LEVELS, RANKS, SIDES, SIDE_IDS, homeOf, levelOf } from '../../shared/trade.js';

/** “2 days”, “7 hours” */
const time = (hours) => (hours >= 36 ? `${Math.round(hours / 24)} days` : hours >= 2 ? `${Math.round(hours)} hours` : 'an hour');

/**
 * Harbour panel, opened from the dock, by clicking a ship or from her message: who lies at anchor and what they want, the
 * charter a new rank asks for, what the Crown and the pirates think of the town, and what waits in the warehouses.
 * Everything comes from `economy.trade`; answers go to `simulation.api.trade`.
 */
export function createHarbour(hud) {
  const { world, tooltip } = hud, eco = world.economy;
  const api = () => world.simulation && world.simulation.api.trade, trade = () => eco.trade;
  let picked = null, pen = null, shown = '';           // the ship to point out; the charter about to be signed; what the lists were drawn from
  let asked = null, seats = new Map(), settled = 0;    // the rank whose charters are shown; the order of the ships since the panel opened; when a click last moved things about

  /** What a click does can put another button under the pointer, so the second half of a double click is not for that one. */
  const SETTLE = 400;
  const act = (fn) => (e) => { if (e.timeStamp - settled < SETTLE) return; settled = e.timeStamp; fn(); };
  const button = (label, onClick, { cls = '', off = false, title = '' } = {}) => h('button', { class: `fc-btn ${cls}`, disabled: off, title: title || null, onClick: act(onClick) }, label);
  const gold = (n) => (n ? h('b', { class: n > 0 ? 'is-pos' : 'is-neg' }, fmtMoney(n, { sign: true })) : null);

  // ---------- standing ----------
  const sides = SIDE_IDS.map((id) => {
    const def = SIDES[id], level = h('span.level'), value = h('b'), fill = h('i.fill'), home = h('i.home');
    const el = h('div.fc-side', { style: { '--chip': def.color } }, svg(icon(def.icon)), h('div.body', h('div.head', h('span.name', def.name), level, value), h('div.bar', fill, home, LEVELS[id].slice(1).map((l) => h('i.tick', { style: { left: `${l.from}%` } })))));
    tooltip.attach(el, () => { const now = levelOf(id, trade().standing[id]), next = LEVELS[id][LEVELS[id].indexOf(now) + 1]; return { icon: def.icon, color: def.color, title: `${def.name}: ${now.name.toLowerCase()}`, desc: `${now.says} ${def.likes}`, rows: [...(next ? [{ k: `“${next.name}” from`, v: String(next.from) }] : []), { k: 'Where the town by itself puts it', v: fmtInt(Math.max(0, homeOf[id](eco))) }, { k: 'Earned from them in seven days', v: fmtMoney(api().earned(id)) }] }; });
    return { el, refresh() {
      const v = trade().standing[id];
      setText(level, levelOf(id, v).name); setText(value, fmtInt(v));
      fill.style.width = `${v}%`; home.style.left = `${Math.max(0, Math.min(100, homeOf[id](eco)))}%`;
    } };
  });

  // ---------- goods ----------
  const goods = GOOD_IDS.map((id) => {
    const def = GOODS[id], have = h('b'), made = h('span.v'), fill = h('i.fill'), el = h('div.fc-good', { style: { '--chip': def.color } }, svg(icon(def.icon)), h('div.body', h('div.head', h('span.name', def.name), made, have), h('div.bar', fill)));
    tooltip.attach(el, () => ({ icon: def.icon, color: def.color, title: def.name, desc: `Made by: ${def.from.toLowerCase()}. Half of it is kept for ships until the warehouses are full; passing merchants buy the rest${id === 'provisions' ? '' : `, at ƒ${def.price} each at best`}.` }));
    return { el, refresh() {
      const t = trade(), n = Math.floor(t.store[id] + 1e-6);
      setText(have, `${n} / ${t.room}`); setText(made, t.made[id] >= 0.5 ? `+${fmtInt(t.made[id])} a week` : 'none made');
      fill.style.width = `${Math.min(100, n / t.room * 100)}%`; setClass(el, 'is-idle', t.made[id] < 0.5 && n < 1);
    } };
  });

  // ---------- ships ----------
  const ships = h('div.fc-ships');
  function shipCard(ship) {
    const def = SIDES[ship.side], a = api(), kind = a.offers[ship.offer.kind], card = h('div', { class: `fc-ship${ship.id === picked ? ' is-picked' : ''}`, style: { '--chip': def.color }, data: { ship: ship.id } });
    const who = h('div.who', svg(icon(def.icon)), h('span', `The ${ship.name}, ${ship.captain}`), h('button.fc-info-close', { 'aria-label': 'Show the ship', title: 'Show the ship', onClick: () => { const b = world.harbour && world.harbour.api.boxOf(ship.id); if (b) hud.focusOn({ x: b.x, z: b.z, size: 60 }); } }, svg(icon('camera'))));
    if (ship.state !== 'anchored') { card.append(who, h('div.says', ship.state === 'arriving' ? 'Sails on the horizon. She will be at anchor in a few hours.' : 'Outward bound.')); return card; }
    const left = h('span.left'), acts = h('div.acts');
    left.dataset.until = ship.until;
    if (ship.over && ship.offer.closes && trade().blockedFor > 0) { card.append(who, h('div.says', 'She lies across the harbour mouth, and nobody gets past her.'), h('div.foot', left)); return card; }
    if (ship.over) { card.append(who, h('div.says', 'The business is done. She sails with the tide.')); return card; }
    const o = ship.offer, got = o.got ? ` ${o.got} loaded so far.` : '';
    card.append(who, h('div.title', kind.title(o, ship)), h('div.says', moneyNodes(kind.says(o, ship) + got)), acts);
    for (const x of a.answers(ship)) acts.appendChild(button([x.label, gold(x.pay)], () => { a.accept(ship.id, x.id); }, { cls: 'primary', off: !x.ok, title: x.ok ? '' : x.why }));
    const stuck = a.answers(ship).find((x) => !x.ok);
    if (!kind.unasked) acts.appendChild(button('Send away', () => a.dismiss(ship.id)));
    card.append(h('div.foot', stuck ? h('span.why', stuck.why) : null, left));
    return card;
  }

  // ---------- charters ----------
  const charter = h('div.fc-set-section.fc-charter'), signed = h('div.fc-accounts');
  function drawCharter(t) {
    clear(charter);
    const { pending } = t.charters;
    if (!pending.includes(asked)) asked = pending.length ? pending[0] : null;
    const i = asked;
    charter.style.display = note.style.display = i == null ? 'none' : '';
    if (i == null) return;
    const rank = RANKS[i], next = pending[(pending.indexOf(i) + 1) % pending.length];
    setText(note.lastChild, pending.length > 1 ? `${pending.length} charters wait for your choice` : 'A charter waits for your choice');
    charter.append(h('div.fc-set-label', `A charter for the ${rank.name}`, pending.length > 1 ? h('button.fc-link', { onClick: act(() => { asked = next; pen = null; draw(true); }) }, `Next: ${RANKS[next].name}`) : null), h('div.asks', rank.asks, ' One answer, for good.'));
    for (const c of Object.values(rank.charters)) {
      const no = api().mayNot(c.id), def = SIDES[c.lean], sure = pen === c.id;
      charter.appendChild(h('div', { class: `fc-choice${no ? ' is-locked' : ''}`, style: { '--chip': def ? def.color : '#8fd95a' } },
        h('div.head', svg(icon(def ? def.icon : 'house')), h('span.name', c.name), gold(c.grant)), h('div.says', c.says),
        h('div.acts', no ? h('span.why', `Needs ${no}`) : sure ? [button('Not yet', () => { pen = null; draw(true); }), button('Sign it for good', () => { pen = null; api().sign(c.id); }, { cls: 'primary' })] : button('Choose', () => { pen = c.id; draw(true); }))));
    }
  }

  const note = h('button.fc-note', { onClick: () => charter.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, svg(icon('charter')), h('span'));
  const calm = h('div.fc-set-hint');
  const shipSection = h('div.fc-set-section', h('div.fc-set-label', 'Ships'), ships, calm);
  const signedSection = h('div.fc-set-section', h('div.fc-set-label', 'Charters signed'), signed);
  const el = h('div.fc-panel.fc-settings.fc-harbour', { role: 'dialog', 'aria-label': 'Harbour' },
    h('div.fc-set-head', svg(icon('ship')), h('h3', 'Harbour'), h('button.fc-info-close', { 'aria-label': 'Close harbour', onClick: () => close() }, svg(icon('close')))),
    h('div.fc-set-section', sides.map((s) => s.el), note), shipSection, charter,
    h('div.fc-set-section', h('div.fc-set-label', 'In the warehouses'), goods.map((g) => g.el)), signedSection,
  );
  hud.root.appendChild(el);

  /** Ships and charters are drawn anew only when something about them changed, and never while a button is held down: the click would land on one that is gone. */
  function draw(force = false) {
    const t = trade(), a = api();
    if (!t || !a) return;
    if (!force && el.querySelector('.fc-btn:active')) return;
    const now = JSON.stringify([picked, pen, t.charters, t.ships.map((s) => [s.id, s.state, s.over, s.offer, a.answers(s)]), t.charters.pending.length && [t.standing.crown | 0, t.standing.pirates | 0]]);
    if (force || now !== shown) {
      shown = now;
      clear(ships);
      // those at anchor first when the panel opens; after that everybody keeps her place, whatever becomes of her
      const order = { anchored: 0, arriving: 1, leaving: 2 };
      for (const s of [...t.ships].sort((x, y) => (y.id === picked) - (x.id === picked) || order[x.state] - order[y.state])) if (!seats.has(s.id)) seats.set(s.id, seats.size);
      for (const s of [...t.ships].sort((x, y) => seats.get(x.id) - seats.get(y.id))) ships.appendChild(shipCard(s));
      drawCharter(t);
      clear(signed);
      for (const id of t.charters.signed) signed.appendChild(h('div.fc-signed', h('b', CHARTERS[id].name), h('span', CHARTERS[id].says)));
      signedSection.style.display = t.charters.signed.length ? '' : 'none';
      calm.style.display = t.ships.length ? 'none' : '';
    }
    setText(calm, t.blockedFor > 0 ? `A frigate lies across the harbour mouth for ${time(t.blockedFor)} more.` : eco.population < 30 ? 'Captains begin to call once some thirty people live here.' : 'Nobody at anchor. Warehouses draw more ships.');
    for (const left of ships.querySelectorAll('.left')) setText(left, `Sails in ${time(Math.max(1, left.dataset.until - t.hours))}`);
  }
  function refresh() {
    const t = trade();
    if (!t) return;
    hud.toolbar.refreshHarbour(t.ships.filter((s) => s.state === 'anchored' && !s.over).length + t.charters.pending.length);
    if (!isOpen()) return;
    for (const r of [...sides, ...goods]) r.refresh();
    draw();
  }
  const isOpen = () => el.classList.contains('is-open');
  /** `at`: a ship to point out, or 'charter' for the question a new rank asks. */
  function open(at = null) {
    const ship = at === 'charter' ? null : at;
    tooltip.hide();
    if (hud.settings.isOpen) hud.settings.close();
    if (hud.treasury.isOpen) hud.treasury.close();
    if (hud.toasts.centre.isOpen) hud.toasts.centre.close();
    picked = ship; pen = null; seats = new Map(); shown = '';
    el.classList.add('is-open');
    hud.root.classList.add('settings-open', 'harbour-open');
    setClass(hud.toolbar.harbourBtn, 'is-open', true);
    hud.toolbar.harbourBtn.setAttribute('aria-expanded', 'true');
    refresh();
    const card = ship && ships.querySelector(`[data-ship="${ship}"]`);
    if (card) card.scrollIntoView({ block: 'nearest' });
    else if (at === 'charter' && asked != null) charter.scrollIntoView({ block: 'start' });
  }
  function close() {
    if (!isOpen()) return;
    picked = null; pen = null;
    el.classList.remove('is-open');
    hud.root.classList.remove('settings-open', 'harbour-open');
    setClass(hud.toolbar.harbourBtn, 'is-open', false);
    hud.toolbar.harbourBtn.setAttribute('aria-expanded', 'false');
    if (world.selection && world.selection.kind === 'ship') { world.selection = null; hud.events.emit('entity:selected', null); }
  }
  return { el, open, close, refresh, toggle: () => (isOpen() ? close() : open()), get isOpen() { return isOpen(); } };
}
