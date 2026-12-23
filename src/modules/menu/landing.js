/**
 * Choosing where to land — the second page of the start screen.
 *
 * A chart of the seed's land with the places worth starting at (terrain/Land.js) pinned on it, and beside it what
 * the ground round the chosen one offers. A click anywhere else on the chart surveys that spot instead.
 *
 *   const step = createLanding(host, { onLand(place), onBack() })
 *   step.show(source, cityName)       source from heightsource.js; source.land must be there
 *   step.place                        the place chosen now
 */
import { paintRelief, LAND_INK, VIEW_HALF } from './Minimap.js';
import { describeLanding, SURVEY } from '../terrain/Land.js';

const rgb = ([, c]) => `rgb(${c.join(',')})`;
const FACTS = [
  { id: 'soil', label: 'River soil', hint: 'for fields', ink: rgb(LAND_INK.soil) },
  { id: 'woods', label: 'Woods', hint: '', ink: rgb(LAND_INK.woods) },
  { id: 'stone', label: 'Rock', hint: '', ink: rgb(LAND_INK.stone) },
  { id: 'room', label: 'Level ground', hint: 'to build on', ink: '#b98a4c' },
];
const NEAR = 1500;                // metres at which copper is worth a mention
const metres = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);

export const LANDING_MARKUP = `
  <section class="fm-land" aria-labelledby="fm-land-title">
    <header><h2 id="fm-land-title">Where will you land?</h2><p>The land decides what your town can live on. Pick a flag, or any other spot on the chart.</p></header>
    <div class="fm-land-chart">
      <canvas id="fm-landmap" role="img" aria-label="Chart of the land"></canvas>
      <div id="fm-pins"></div>
    </div>
    <div class="fm-land-side">
      <div id="fm-places" role="group" aria-label="Places to land"></div>
      <div id="fm-place" aria-live="polite"></div>
      <div class="fm-land-go">
        <button class="fm-choice" id="fm-back" type="button">Back</button>
        <button class="fm-choice" id="fm-go" type="button">Land here</button>
      </div>
    </div>
  </section>`;

export function createLanding(host, { onLand, onBack }) {
  const $ = (id) => host.querySelector('#' + id), canvas = $('fm-landmap'), pins = $('fm-pins'), places = $('fm-places'), card = $('fm-place'), go = $('fm-go');
  const S = { land: null, list: [], place: null };
  const at = (v) => (v + VIEW_HALF) / (2 * VIEW_HALF) * 100;

  const button = (cls, text, label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = text; b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  function choose(place) {
    S.place = place;
    for (const el of [...pins.children, ...places.children]) { const on = S.list[+el.dataset.n] === place; el.dataset.on = on ? '1' : ''; el.setAttribute('aria-pressed', String(on)); }
    let own = pins.querySelector('.fm-own');
    if (S.list.includes(place)) { if (own) own.remove(); } else {
      if (!own) { own = document.createElement('i'); own.className = 'fm-own'; pins.appendChild(own); }
      own.style.left = `${at(place.x)}%`; own.style.top = `${at(place.z)}%`;
      own.dataset.bad = place.ok === false ? '1' : '';
    }
    go.disabled = place.ok === false;
    card.replaceChildren();
    const h = document.createElement('h3'), p = document.createElement('p');
    h.textContent = place.ok === false ? 'Not here' : place.name;
    p.textContent = place.ok === false ? place.reason : place.says;
    card.append(h, p);
    if (place.ok === false) return;
    const dl = document.createElement('dl'), s = place.survey;
    for (const f of FACTS) {
      const dt = document.createElement('dt'), dd = document.createElement('dd'), v = Math.round(s[f.id] * 100);
      dt.textContent = f.label;
      dd.innerHTML = `<i style="--w:${v}%;--ink:${f.ink}"></i><span>${v} %</span>`;
      dl.append(dt, dd);
    }
    const note = document.createElement('p');
    note.className = 'fm-land-note';
    note.textContent = `Of the ground within ${SURVEY} m. ${s.quay > 200 ? `It is ${metres(s.quay)} to the nearest water a boat can reach.` : s.sea < 260 ? 'The sea is at your door.' : `On the river, ${metres(s.sea)} from the sea.`}`;
    card.append(dl, note);
    if (s.copper <= NEAR) { const ore = document.createElement('span'); ore.className = 'fm-land-ore'; ore.textContent = `Copper ${metres(s.copper)} away.`; note.append(' ', ore); }
  }

  canvas.addEventListener('click', (e) => {
    if (!S.land) return;
    const r = canvas.getBoundingClientRect(), to = (v) => (v * 2 - 1) * VIEW_HALF;
    choose(describeLanding(S.land, to((e.clientX - r.left) / r.width), to((e.clientY - r.top) / r.height)));
  });
  $('fm-back').addEventListener('click', onBack);
  go.addEventListener('click', () => { if (S.place && S.place.ok !== false) onLand(S.place); });

  return {
    get place() { return S.place; },
    show(source) {
      S.land = source.land;
      S.list = source.land.landings();
      paintRelief(canvas, source, { grid: 260, land: source.land });
      pins.replaceChildren();
      places.replaceChildren();
      S.list.forEach((p, n) => {
        const pin = button('fm-pin', '', p.name, () => choose(p)), row = button('fm-row', p.name, p.name, () => choose(p));
        pin.dataset.n = row.dataset.n = n;
        pin.style.left = `${at(p.x)}%`; pin.style.top = `${at(p.z)}%`;
        pins.appendChild(pin); places.appendChild(row);
      });
      choose(S.list[0] || describeLanding(source.land, 0, 0));
      go.focus({ preventScroll: true });
    },
    choose,
  };
}
