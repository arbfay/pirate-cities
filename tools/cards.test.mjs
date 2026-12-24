// The cards: every offer and every charter has one, it says in a few large words what the rules will do, and it has a picture.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import test from 'node:test';
import { ART, bubble, effects, face, mood } from '../src/modules/ui/cards.js';
import { icon } from '../src/modules/ui/icons.js';
import { OFFERS } from '../src/modules/simulation/offers.js';
import { CHARTERS, GOOD_IDS, PLAIN, SIDE_IDS } from '../src/shared/trade.js';
import { port } from './port.mjs';

const WEEK = 24 * 7, none = icon('no such icon');
const words = (s) => String(s).split(/\s+/).filter(Boolean).length;
/** A ship with an offer of one kind, in a town that can say yes to anything. */
function visit(kind, { store = 15, crown = 40, pirates = 40 } = {}) {
  const p = port({ hides: 1 });
  p.run(WEEK * 3);
  Object.assign(p.state.standing, { crown, pirates });
  Object.assign(p.e.stock, { timber: 300, stone: 200 });
  for (const g of GOOD_IDS) p.state.store[g] = store;
  p.state.ships.length = 0;
  p.notes.length = 0;
  const ship = p.api.call(null, kind, { anchored: true });
  return { ...p, ship, card: () => face(ship, p.api.answers(ship), p.e), over: () => bubble(ship, p.api.answers(ship)) };
}

test('every offer has a card of a few words, a picture, and an answer for each thing the player can say', () => {
  for (const kind of Object.keys(OFFERS)) {
    const p = visit(kind), f = p.card(), b = p.over(), said = p.api.answers(p.ship);
    const all = [f.title, f.line, f.sum && `${f.sum.n} ${f.sum.of || ''}`, ...(f.rows || []).flatMap(([, big, w]) => [big, w]), ...(f.bars || []).map((x) => `${x.name} ${x.value}`), ...f.answers.flatMap((a) => [a.says, a.then])].filter(Boolean).join(' ');
    assert.ok(!/undefined|NaN|null|Infinity/.test(all + b.text), `${kind}: ${all}`);
    assert.ok(words(all) <= 40, `${kind}: ${words(all)} words`);
    assert.ok(ART.includes(f.art), `${kind}: ${f.art}`);
    assert.deepEqual(f.answers.map((a) => a.id), said.map((a) => a.id));
    assert.ok(f.sum || f.unasked, `${kind} shows one large figure`);
    for (const i of [b.icon, ...(f.rows || []).map(([x]) => x)]) assert.notEqual(icon(i), none, `${kind}: ${i}`);
    assert.equal(f.unasked, !!OFFERS[kind].unasked, 'only those who asked nicely can be sent away');
    if (f.bars) assert.ok(f.bars.length === 2 && f.bars.every((x) => x.value > 0) && f.bars[1].on);
    if (f.unasked) assert.ok(f.answers.every((a) => a.then), `${kind}: what comes of either answer`);
  }
});

test('what a card promises is what happens: the sum, and how either side takes it', () => {
  for (const kind of Object.keys(OFFERS)) for (const { id } of visit(kind, { store: 60 }).card().answers) {
    const p = visit(kind, { store: 60 }), f = p.card(), a = f.answers.find((x) => x.id === id), was = { ...p.state.standing }, text = p.over().text;
    if (!a.ok) continue;
    const { pay } = p.api.accept(p.ship.id, id);
    if (f.sum && !f.sum.of) assert.equal(f.sum.n.replace(/[^\d]/g, ''), String(Math.abs(pay)), `${kind}: ${f.sum.n} and ${pay}`);
    if (pay && id !== 'refuse') assert.equal(text.replace(/[^\d]/g, ''), String(Math.abs(pay)), `${kind}: her bubble says so too`);
    for (const side of SIDE_IDS) {
      const by = p.state.standing[side] - was[side], shown = a.mood[side];
      assert.ok(Math.sign(by) === Math.sign(shown) && Math.abs(by) <= Math.abs(shown) + 1e-6, `${kind} ${id}: ${side} ${by}, ${mood(shown)}`);
    }
  }
});

test('with nothing in store the card says so, and the button waits', () => {
  for (const kind of ['navy', 'loot']) {
    const p = visit(kind);
    p.state.store[p.ship.offer.good] = 0;
    const f = p.card();
    assert.ok(!f.answers[0].ok && /none of the \d+/.test(f.line) && f.sum.of === 'each');
    assert.deepEqual([p.over().tone, /^0 \/ \d+$/.test(p.over().text)], ['none', true]);
  }
});

test('a ship without a question has a card too, and no bubble with a price', () => {
  const p = visit('navy');
  for (const state of ['arriving', 'leaving', 'anchored']) {
    Object.assign(p.ship, { state, over: true });
    const f = p.card();
    assert.ok(f.title && f.line && ART.includes(f.art) && !f.answers.length && f.unasked && p.over() === null);
  }
});

test('a charter shows everything it changes, as numbers, and says which way is good', () => {
  for (const c of Object.values(CHARTERS)) {
    const rows = effects(c.perks);
    assert.equal(rows.length, Object.keys(c.perks).length);
    for (const r of rows) assert.ok(/\d/.test(r.big) && words(r.words) <= 8 && icon(r.icon) !== none, `${c.name}: ${JSON.stringify(r)}`);
    assert.ok(rows.some((r) => r.good), `${c.name} is worth something`);
  }
  const all = effects(Object.fromEntries(Object.entries(PLAIN).filter(([k]) => k !== 'guarded')));
  assert.ok(all.every((r) => r.words), 'nothing a charter can change is left without a name');
  assert.deepEqual(effects({ theft: 0.5, trouble: 1.2, moorings: 1, floor: 30 }).map((r) => [r.big, r.good]), [['−50 %', true], ['+20 %', false], ['+1', true], ['30', true]]);
});

test('every picture is there, and small enough for a phone', () => {
  let all = 0;
  for (const name of new Set(ART)) { const { size } = statSync(new URL(`../public/assets/cards/${name}.webp`, import.meta.url)); all += size; assert.ok(size > 4000 && size < 70000, `${name}: ${size}`); }
  assert.ok(all < 2e6, `${all} bytes`);
});

test('nothing on a card is printed small', () => {
  const css = readFileSync(new URL('../src/modules/ui/cards.css', import.meta.url), 'utf8'), card = css.slice(css.indexOf('/* ---------- a card'), css.indexOf('/* ---------- the harbour panel')), rest = css.slice(css.indexOf('/* ---------- the harbour panel'));
  const sizes = (text) => [...text.matchAll(/font(?:-size)?:[^;]*?(?:calc\((\d+) \* var\(--u\)\)|(?<![\d.])(\d+)px)/g)].map((m) => +(m[1] || m[2]));
  assert.ok(sizes(card).length > 15 && Math.min(...sizes(card)) >= 17 && Math.min(...sizes(rest)) >= 16, `${Math.min(...sizes(card))}, ${Math.min(...sizes(rest))}`);
});

test('who asks for nothing but a trade waits under the bell; who wants an answer makes himself heard', () => {
  for (const kind of Object.keys(OFFERS)) {
    const p = visit(kind), n = p.notes.find((x) => x.ship === p.ship.id);
    assert.deepEqual([n.filed, n.urgent, n.open], [!OFFERS[kind].unasked, !!OFFERS[kind].unasked, 'harbour'], kind);
    assert.ok(p.ship.until > p.ship.since && p.ship.since === p.state.hours);
  }
});
