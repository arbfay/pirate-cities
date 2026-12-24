import { RANKS } from '../../shared/trade.js';
import { h, svg, fmtMoney, hudZoom, zoomRect } from './dom.js';
import { icon, ICONS } from './icons.js';

/** How many coins make the trip for a sum. */
const coinsFor = (pay) => Math.round(Math.max(3, Math.min(12, 3 + pay / 400)));
const BANNER = 11000;

/**
 * The part of a reward that is interface: coins on their way to the treasury, which counts them as they land, the sum over the
 * ship that paid it, and the banner of a new rank. When and why is decided by the rewards module.
 */
export function createCheer(hud) {
  const { world, events, ctx } = hud;
  const air = h('div.fc-air', { 'aria-hidden': 'true' });
  hud.root.appendChild(air);
  const calm = () => !!(world.rewards && world.rewards.api && world.rewards.api.calm);

  // a bargain is struck in a panel, often with the ship behind it: then the gold comes from under the finger
  let finger = null;
  window.addEventListener('pointerdown', (e) => { finger = { x: e.clientX, y: e.clientY, at: performance.now() }; }, true);
  const pressed = () => {
    if (finger && performance.now() - finger.at < 1500) return finger;
    const b = document.activeElement;                          // by the keyboard, then
    if (!b || !hud.root.contains(b)) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };

  /** Where a sum starts from, in the units of the interface: the ship if she is in plain sight, else the button that was pressed. */
  function origin(at) {
    const z = hudZoom(hud.root);
    let from = null;
    if (at) {
      const p = ctx.cameraController.target.clone().set(at.x, at.y, at.z).project(ctx.camera), x = (p.x * 0.5 + 0.5) * window.innerWidth, y = (0.5 - p.y * 0.5) * window.innerHeight;
      const under = document.elementFromPoint(x, y);
      if (p.z < 1 && !(under && hud.root.contains(under) && under.closest('.fc-panel, .fc-card, .fc-choose'))) from = { x, y };
    }
    from = from || pressed() || { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    return { x: from.x / z, y: from.y / z };
  }

  function gold({ pay, at }) {
    if (!hud.visible) return;
    const from = origin(at), still = calm();
    const sum = h('div', { class: `fc-gain${pay < 0 ? ' is-neg' : ''}${still ? ' is-still' : ''}`, style: { left: `${Math.max(78, Math.min(window.innerWidth / hudZoom(hud.root) - 78, from.x))}px`, top: `${from.y - 34}px` } }, fmtMoney(pay, { sign: true }));
    air.appendChild(sum);
    setTimeout(() => sum.remove(), 1900);
    if (still || pay <= 0 || !air.animate) return;
    const r = zoomRect(hud.top.moneyEl.querySelector('.fc-stat-icon').getBoundingClientRect(), hudZoom(hud.root)), to = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const n = coinsFor(pay), lands = hud.top.expect(pay, n);
    for (let i = 0; i < n; i++) {
      const coin = h('i.fc-fly'), a = (i / n) * Math.PI * 2, w = 34 + Math.random() * 26, x = from.x + Math.cos(a) * w, y = from.y + Math.sin(a) * w * 0.7 - 26;
      air.appendChild(coin);
      const go = (p, s) => `translate(${p.x}px, ${p.y}px) scale(${s})`;
      const trip = coin.animate([
        { transform: go(from, 0.3), opacity: 0, easing: 'cubic-bezier(0.1, 0.8, 0.4, 1)' },
        { transform: go({ x, y }, 1.15), opacity: 1, offset: 0.36, easing: 'cubic-bezier(0.55, 0, 0.85, 0.5)' },
        { transform: go(to, 0.75), opacity: 1 },
      ], { duration: 860 + Math.random() * 120, delay: 180 + i * 50, fill: 'both' });
      trip.onfinish = trip.oncancel = () => { coin.remove(); lands(); };
    }
  }

  // ---------- a new rank ----------
  let banner = null, timer = 0;
  function close() {
    if (!banner) return;
    const old = banner;
    banner = null;
    clearTimeout(timer);
    hud.root.classList.remove('has-rank');
    old.classList.add('is-leaving');
    setTimeout(() => old.remove(), 300);
  }
  function rank({ index, name }) {
    close();
    const say = RANKS[index];
    banner = h('div', { class: `fc-panel fc-rank${calm() ? ' is-still' : ''}`, role: 'status' },
      h('div.fc-rank-crest', { html: ICONS.crest }),
      h('div.fc-rank-says', h('span', `${world.economy.cityName} is now ${/^[AEIOU]/.test(name) ? 'an' : 'a'}`), h('b', name)),
      say ? h('div.fc-rank-asks', h('span', say.asks), h('button.fc-btn.primary', { onClick: () => { close(); hud.harbour.open('charter'); } }, svg(icon('charter')), 'Choose a charter')) : null,
      h('button.fc-info-close', { 'aria-label': 'Close', onClick: close }, svg(icon('close'))));
    const wait = () => { clearTimeout(timer); timer = setTimeout(close, BANNER); };
    banner.addEventListener('pointerenter', () => clearTimeout(timer));
    banner.addEventListener('pointerleave', wait);
    hud.root.appendChild(banner);
    hud.root.classList.add('has-rank');
    wait();
  }

  events.on('reward:gold', gold);
  events.on('reward:rank', rank);
  return { close, get isOpen() { return !!banner; } };
}
