import { h, svg, clear, setClass, hudZoom } from './dom.js';
import { icon } from './icons.js';
import { bubble } from './cards.js';
import { SIDES } from '../../shared/trade.js';

const ABOVE = 5;             // metres between the top of her mast and the point of the bubble
const LONG = 72;             // hours at anchor, for a ship that came in before that was written down

/** Share of her stay that is left, 0..1. */
export const stays = (ship, hours) => { const all = ship.since == null ? LONG : ship.until - ship.since; return Math.max(0, Math.min(1, all > 0 ? (ship.until - hours) / all : 0)); };
/** Her flag in a ring that runs out as her stay does. */
export function flag(ship, hours) {
  const at = ship.state === 'anchored' ? stays(ship, hours) : 0;
  return h('span.fc-ring', { style: { '--t': `${Math.round(at * 100)}%` } }, h('i', { class: `fc-flag ${ship.side}` }, svg(icon(SIDES[ship.side].icon))));
}

/**
 * Offers over the masts: what every ship wants, in a bubble above her: her flag, the goods, the money, and a ring that runs out
 * as her stay does. A click opens her card. Only what is in sight has one; the Harbour button leads there from anywhere else.
 */
export function createMasts(hud) {
  const { world, ctx } = hud, layer = h('div.fc-masts'), bubbles = new Map();
  hud.root.prepend(layer);
  const at = ctx.camera.position.clone();
  let zoom = 1, wide = 0, high = 0, top = 0, bottom = 0;

  function measure() {
    zoom = hudZoom(hud.root); wide = window.innerWidth / zoom; high = window.innerHeight / zoom;
    top = hud.top.el.getBoundingClientRect().bottom / zoom + 8; bottom = high - 20;
  }
  /** What her bubble says now; drawn anew only when that changes, and never while a finger is on it. */
  function refresh() {
    const t = world.economy.trade, api = world.simulation && world.simulation.api.trade;
    if (!t || !api || !world.harbour) return;
    measure();
    for (const [id, b] of bubbles) if (!t.ships.some((s) => s.id === id && s.state !== 'leaving')) { b.el.remove(); bubbles.delete(id); }
    for (const ship of t.ships) {
      if (ship.state === 'leaving') continue;
      let b = bubbles.get(ship.id);
      if (!b) {
        b = { ship, key: '', el: h('button.fc-mast', { onClick: () => hud.harbour.open(ship.id) }), x: null, w: 0, h: 0 };
        bubbles.set(ship.id, b); layer.appendChild(b.el);
      }
      b.ship = ship;
      const says = bubble(ship, api.answers(ship)), left = Math.round(stays(ship, t.hours) * 50), key = JSON.stringify([says, left, ship.state, ship.over]);
      setClass(b.el, 'is-picked', hud.card.ship === ship.id);
      if (key === b.key || b.el.matches(':active')) continue;
      b.key = key;
      clear(b.el);
      b.el.append(flag(ship, t.hours));
      if (says) b.el.append(svg(icon(says.icon), 'fc-mast-goods'), h('b', { class: says.tone ? `is-${says.tone}` : '' }, says.text));
      else if (ship.state === 'anchored') { const blocks = ship.offer.closes && t.blockedFor > 0; b.el.append(svg(icon(blocks ? 'warning' : 'check'), `fc-mast-goods${blocks ? ' is-down' : ''}`)); }
      setClass(b.el, 'is-small', !says);
      setClass(b.el, 'is-urgent', !!says && !!api.offers[ship.offer.kind].unasked);
      b.el.setAttribute('aria-label', `The ${ship.name}${says ? `: ${api.offers[ship.offer.kind].title(ship.offer)}, ${says.text}` : ''}`);
      b.w = b.el.offsetWidth; b.h = b.el.offsetHeight;
    }
  }

  /** Every frame: over the mast, below the top bar, and never on top of one another. */
  function place() {
    if (!bubbles.size) return;
    const set = [];
    for (const b of bubbles.values()) {
      const box = world.harbour.api.boxOf(b.ship.id);
      let there = false;
      if (box && hud.visible) {
        at.set(box.x, box.y + box.height * 0.3, box.z).project(ctx.camera);
        there = at.z < 1 && Math.abs(at.x) < 1 && Math.abs(at.y) < 1;
        if (there) { at.set(box.x, box.y + box.height + ABOVE, box.z).project(ctx.camera); b.x = Math.max(b.w / 2 + 6, Math.min(wide - b.w / 2 - 6, (at.x * 0.5 + 0.5) * wide)); b.y = Math.min(bottom, Math.max(top + b.h, (0.5 - at.y * 0.5) * high)); set.push(b); }
      }
      if (there !== b.there) { b.there = there; b.el.style.visibility = there ? '' : 'hidden'; }
    }
    // the nearest to the bottom of the screen keeps her place, the others make room
    set.sort((p, q) => q.y - p.y);
    set.forEach((b, i) => { for (let j = 0; j < i; j++) { const o = set[j]; if (Math.abs(b.x - o.x) < (b.w + o.w) / 2 + 4 && b.y > o.y - o.h - 14 && b.y - b.h < o.y) b.y = o.y - o.h - 15; } });
    for (const b of set) { const to = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px) translate(-50%, -100%)`; if (to !== b.to) b.el.style.transform = b.to = to; }
  }
  window.addEventListener('resize', measure);
  // they lie over the map, which goes on zooming under them
  layer.addEventListener('wheel', (e) => { e.preventDefault(); ctx.renderer.domElement.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false });

  return {
    refresh, place,
    /** Where a ship's bubble is, in the units of the interface, or null when she is out of sight. */
    spot(id) { const b = bubbles.get(id); return b && b.there ? { x: b.x, y: b.y, w: b.w, h: b.h } : null; },
  };
}
