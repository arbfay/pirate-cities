import { h, svg, clear, setText, act, settle, fmtHours, fmtMoney, hudZoom } from './dom.js';
import { icon } from './icons.js';
import { face, mood, picture } from './cards.js';
import { SIDES, SIDE_IDS } from '../../shared/trade.js';

/** Who is pleased with an answer and who is not. */
export const moods = (m) => SIDE_IDS.filter((side) => m[side]).sort((a, b) => m[b] - m[a]).map((side) => h('span', { class: `fc-mood ${m[side] > 0 ? 'is-up' : 'is-down'}`, title: `${SIDES[side].name}: ${mood(m[side])}` }, h('i', { class: `fc-flag ${side}` }, svg(icon(SIDES[side].icon))), `${m[side] > 0 ? '▲' : '▼'} ${mood(m[side])}`));

/**
 * The card of one ship: what they want, what it brings next to what it is worth, who will like it, and the answers.
 * It stands beside her, and goes when she has her answer, when she sails, or when the player looks at something else.
 */
export function createShipCard(hud) {
  const { world, events } = hud, eco = world.economy, el = h('div.fc-card', { role: 'dialog', tabindex: '-1' });
  hud.root.appendChild(el);
  let id = null, shown = '', until = null;
  const api = () => world.simulation.api.trade, isOpen = () => id != null;

  const button = (a, cls, onClick) => h('button', { class: `fc-act ${cls}`, disabled: !a.ok, onClick: act(onClick) }, a.then ? h('span', h('b', a.says), h('small', a.then)) : a.says, a.then && a.pay ? h('em', fmtMoney(a.pay, { sign: true })) : null);
  const answer = (a) => { const at = id; if (api().accept(at, a.id) !== false && id === at) close(); };

  function draw(ship) {
    const f = face(ship, api().answers(ship), eco), now = JSON.stringify([ship.id, f]);
    if (now !== shown && !el.querySelector('.fc-act:active')) {
      const held = el.contains(document.activeElement) && document.activeElement !== el ? [...el.querySelectorAll('button')].indexOf(document.activeElement) : -1;
      shown = now;
      clear(el);
      el.setAttribute('aria-label', f.title);
      const stuck = f.answers.find((a) => !a.ok), several = f.answers.length > 1;
      until = h('b');
      el.append(
        h('div.fc-art', { style: { backgroundImage: `url(${picture(f.art)})` } }, ship.state === 'anchored' ? h('span.fc-stay', { title: 'How long she stays' }, svg(icon('clock')), until) : null, h('i', { class: `fc-seal fc-flag ${ship.side}` }, svg(icon(SIDES[ship.side].icon)))),
        h('button.fc-card-close', { 'aria-label': 'Close', onClick: close }, svg(icon('close'))),
        h('div.fc-card-in',
          h('h2', f.title), h('div.fc-who', `${ship.captain}, the ${ship.name}`),
          f.sum ? h('div', { class: `fc-sum is-${f.sum.tone || 'plain'}` }, f.sum.n, f.sum.of ? h('small', ` ${f.sum.of}`) : null) : null,
          f.bars ? h('div.fc-bars', f.bars.flatMap((b) => [h('span', b.name), h('i', { class: b.on ? 'is-on' : '', style: { '--w': `${b.value / Math.max(...f.bars.map((x) => x.value)) * 100}%` } }), h('b', fmtMoney(b.value))])) : null,
          f.line ? h('p', f.line) : null,
          f.rows ? h('div.fc-fx', f.rows.map(([i, big, words]) => h('div', svg(icon(i)), h('b', big), h('span', words)))) : null,
          !several && f.answers.length ? h('div.fc-moods', moods(f.answers[0].mood)) : null,
          stuck ? h('p.fc-stuck', stuck.why) : null,
          several ? f.answers.map((a, i) => h('div.fc-way', button(a, i ? 'is-way' : 'is-way is-first', () => answer(a)), h('div.fc-moods', moods(a.mood)))) : f.answers.map((a) => button(a, 'is-first', () => answer(a))),
          f.unasked ? null : h('button.fc-act.is-no', { onClick: act(() => { const gone = id; close(); api().dismiss(gone); }) }, 'No, thanks')));
      if (el.classList.contains('is-open')) keep();
      if (held >= 0) (el.querySelectorAll('button')[held] || el).focus({ preventScroll: true });
    }
    if (until) setText(until, fmtHours(Math.max(1, ship.until - eco.trade.hours)));
  }

  /** Beside the ship, on the side where there is room, between the top bar and the dock. On phones the style sheet says where. */
  function stand() {
    const zoom = hudZoom(hud.root), wide = window.innerWidth / zoom, high = window.innerHeight / zoom, gap = 14, w = el.offsetWidth, tall = el.offsetHeight;
    const ship = hud.masts.spot(id) || { x: wide / 2, y: high * 0.45, w: 0, h: 0 }, off = Math.max(ship.w / 2, 80) + 26;
    const top = hud.top.el.getBoundingClientRect().bottom / zoom + gap, bottom = hud.toolbar.dock.getBoundingClientRect().top / zoom - gap;
    let x = ship.x + off;
    if (x + w > wide - gap) x = ship.x - off - w >= gap ? ship.x - off - w : ship.x < wide / 2 ? wide - gap - w : gap;
    el.style.setProperty('--x', `${Math.round(x)}px`);
    el.style.setProperty('--y', `${Math.round(Math.max(top, Math.min(bottom - tall, ship.y - ship.h / 2 - tall * 0.4)))}px`);
  }

  /** Words came or went while it was open: still not below the dock. */
  function keep() {
    const zoom = hudZoom(hud.root), over = el.getBoundingClientRect().top / zoom + el.offsetHeight - (hud.toolbar.dock.getBoundingClientRect().top / zoom - 14);
    if (over > 0) el.style.setProperty('--y', `${Math.round(parseFloat(el.style.getPropertyValue('--y')) - over)}px`);
  }

  function open(ship) {
    if (ship.id === id) return;
    hud.tooltip.hide();
    if (hud.toolbar.openId) hud.toolbar.closeTray();
    id = ship.id; shown = '';
    if (!hud.masts.spot(id)) { const box = world.harbour && world.harbour.api.boxOf(id); if (box) hud.lookAt([box], 70, hud.root.classList.contains('is-phone') ? [0, -0.24] : [0, 0]); }
    // her outline in the water, as for anything else that is picked
    if (!world.selection || world.selection.id !== id) { world.selection = { kind: 'ship', id, entity: ship }; events.emit('entity:selected', world.selection); }
    draw(ship); stand(); settle();
    el.classList.add('is-open'); hud.root.classList.add('card-open');
    el.scrollTop = 0; el.focus({ preventScroll: true });
    hud.masts.refresh();
  }
  function close() {
    if (!isOpen()) return;
    const was = id;
    id = null; until = null;
    el.classList.remove('is-open'); hud.root.classList.remove('card-open');
    if (el.contains(document.activeElement)) document.activeElement.blur();
    if (world.selection && world.selection.id === was) { world.selection = null; events.emit('entity:selected', null); }
    hud.masts.refresh();
  }
  function refresh() {
    if (!isOpen()) return;
    const ship = api().get(id);
    if (!ship || ship.state === 'leaving') close(); else draw(ship);
  }
  window.addEventListener('resize', () => { if (isOpen()) stand(); });
  return { el, open, close, refresh, get isOpen() { return isOpen(); }, get ship() { return id; } };
}
