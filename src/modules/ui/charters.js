import { h, svg, clear, act, settle, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { effects, picture } from './cards.js';
import { moods } from './shipcard.js';
import { CHARTERS, RANKS, SIDES, SIDE_IDS, SIGNED } from '../../shared/trade.js';

/** What a charter changes, one line for each thing: a picture, a number, a few words. */
export const lines = (charter) => effects(charter.perks).map((f) => h('div', svg(icon(f.icon)), h('b', { class: f.good ? 'is-up' : 'is-down' }, f.big), h('span', f.words)));

/**
 * The question a new rank asks, as three cards side by side: the Crown's answer, the town's own, the pirates'. It takes the
 * whole screen, and the clock waits: a charter is signed for good. The first click picks a card up, the second one signs.
 */
export function createCharters(hud) {
  const { world } = hud, eco = world.economy, el = h('div.fc-choose', { role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
  hud.root.appendChild(el);
  let rank = null, pen = null, shown = '', speed = 0;
  const api = () => world.simulation.api.trade, isOpen = () => rank != null;

  function card(c) {
    const no = api().mayNot(c.id), side = c.lean, sure = pen === c.id, standing = no ? eco.trade.standing[side] : 0;
    return h('div', { class: `fc-card is-choice${no ? ' is-locked' : ''}${sure ? ' is-sure' : ''}`, data: { charter: c.id } },
      h('div.fc-art', { style: { backgroundImage: `url(${picture(c.id)})` } }, h('i', { class: `fc-seal fc-flag ${side}` }, svg(icon(SIDES[side] ? SIDES[side].icon : 'house')))),
      h('div.fc-card-in',
        h('h2', c.name), h('div.fc-grant', h('b', fmtMoney(c.grant, { sign: true })), moods(SIGNED[side])),
        h('div.fc-fx', lines(c)),
        h('div.fc-push', no
          ? h('div.fc-need', h('span', side === 'crown' ? 'The Crown does not trust you enough yet' : 'The pirates do not trust you enough yet'), h('i', { style: { '--w': `${Math.min(100, standing / c.needs * 100)}%` } }), h('b', `${Math.floor(standing)} of ${c.needs}`))
          : sure ? [h('button.fc-act.is-first', { onClick: act(() => sign(c)) }, 'Sign it for good'), h('button.fc-act.is-no', { onClick: act(() => { pen = null; draw(); }) }, 'Not yet')]
            : h('button.fc-act.is-first', { onClick: act(() => { pen = c.id; draw(); }) }, 'Choose'))));
  }
  function draw() {
    const { charters, standing } = eco.trade, now = JSON.stringify([rank, pen, charters.pending, SIDE_IDS.map((s) => standing[s] | 0)]);
    if (now === shown) return;
    const at = el.querySelector('.fc-choose-row'), scrolled = at && shown.startsWith(`[${rank},`) ? at.scrollLeft : 0, held = el.contains(document.activeElement) && document.activeElement.closest('[data-charter]');
    shown = now;
    clear(el);
    const r = RANKS[rank], more = charters.pending.length - 1, row = h('div.fc-choose-row', Object.values(r.charters).map(card));
    el.setAttribute('aria-label', r.asks);
    el.append(h('div.fc-choose-head', h('span', `${eco.cityName} is ${/^[AEIOU]/.test(r.name) ? 'an' : 'a'} ${r.name}`), h('h1', r.asks)), row,
      h('div.fc-choose-foot', h('button.fc-act.is-dark', { onClick: act(close) }, 'Decide later'), h('span', more ? `${more} more ${more > 1 ? 'questions wait' : 'question waits'} after this one` : 'You find it again under Harbour')));
    row.scrollLeft = scrolled;
    const again = held && el.querySelector(`[data-charter="${held.dataset.charter}"] button`);
    if (again) again.focus({ preventScroll: true });
  }
  function sign(c) {
    pen = null;
    if (!api().sign(c.id)) { draw(); return; }
    const { pending } = eco.trade.charters;
    if (pending.length) { rank = pending[0]; draw(); el.focus({ preventScroll: true }); } else close();
  }

  /** → false when no rank has a question open */
  function open() {
    const { pending } = eco.trade.charters;
    if (!pending.length) return false;
    if (isOpen()) return true;
    hud.tooltip.hide();
    if (hud.toolbar.openId) hud.toolbar.closeTray();
    rank = pending[0]; pen = null; shown = '';
    speed = world.time.paused ? 0 : world.time.speed;
    if (speed) hud.setSpeed(0);
    draw(); settle();
    el.classList.add('is-open'); hud.root.classList.add('is-choosing');
    el.focus({ preventScroll: true });
    // on a phone the cards lie side by side: begin with one that can be signed now
    const first = el.querySelector('.fc-card:not(.is-locked)'), row = el.querySelector('.fc-choose-row');
    if (first && row.scrollWidth > row.clientWidth + 4) row.scrollLeft = first.offsetLeft - (row.clientWidth - first.offsetWidth) / 2;
    return true;
  }
  function close() {
    if (!isOpen()) return;
    rank = null; pen = null;
    if (el.contains(document.activeElement)) document.activeElement.blur();
    el.classList.remove('is-open'); hud.root.classList.remove('is-choosing');
    if (speed && world.time.speed === 0) hud.setSpeed(speed);
  }
  return { el, open, close, get isOpen() { return isOpen(); } };
}
/** Everything signed so far, for the harbour panel. */
export const signed = (trade) => trade.charters.signed.map((id) => CHARTERS[id]);
