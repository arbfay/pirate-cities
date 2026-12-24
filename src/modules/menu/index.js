/**
 * menu module — the start screen.
 *
 * Unlike every other module this one is imported DIRECTLY by src/main.js *before* the module loop,
 * so the player's choice of seed reaches the terrain generator. Its `init()` is therefore a no-op:
 * by the time the registry gets here the screen has already been shown and dismissed.
 *
 * Contract (called by core):
 *   showStartScreen(ctx) -> Promise<{ mode:'new'|'demo', seed:number, cityName:string, quality?:string,
 *                                     landing?:{ x, z, name } }>      `landing` is where a new town starts
 *                        or { mode:'open', saved }     a saved town (core/TownStore); `ctx.towns` = { list, refused, later } are those there are
 *   setProgress(fraction, text)   optional, mirrors the core loading bar
 *   hide()
 *
 * The screen is skipped entirely when the URL pins the world (?demo=, ?showcase=, ?headless=),
 * so all screenshot tooling keeps working. See Config.menu.
 *
 * Notes on two deliberate choices:
 *  - The overlay is appended to <body>, not ctx.uiRoot, because core re-shows its own #loading
 *    (z-index 100) as soon as the choice resolves. Sitting above it lets the panel keep showing
 *    progress instead of the player staring at a bare bar.
 *  - The promise resolves on click but the overlay stays up, turns into a loading card and mirrors
 *    core's progress, then fades out on `game:ready`.
 */
import { injectStyles } from './styles.js';
import { suggestName, randomSeed } from './names.js';
import { makeHeightSource } from './heightsource.js';
import { paintRelief } from './Minimap.js';
import { createLanding, LANDING_MARKUP } from './landing.js';
import { createShelf, lineOf, SHELF_MARKUP } from './towns.js';
import { excused } from '../../core/TownStore.js';

export const name = 'menu';

const STORE_KEY = 'fable.menu.v2';
const QUALITIES = [
  ['low', 'Low', 'For slower computers. Lighter shadows and a 720p pixel budget.'],
  ['medium', 'Medium', 'For laptops and integrated graphics. Up to 1080p at 16:9.'],
  ['high', 'High', 'Soft shadows, ambient occlusion and water reflections.'],
  ['ultra', 'Ultra', '4K shadows and the longest draw distance.'],
];

let root = null;
let els = null;
let chartRequest = 0;
let chart = null;          // { seed, source } of the chart on show
let resolveChoice = null;
let progress = { target: 0.02, shown: 0, text: 'Preparing', stamp: 0, timer: 0 };
let observers = [];
let cleanups = [];
let disposed = false;

export async function init() {
  /* the start screen already ran; nothing to do at module-init time */
}

export function update() {}

// -------------------------------------------------------------------------------------- contract

/** Show the start screen and resolve once the player picks a world. */
export function showStartScreen(ctx) {
  const { world, config, events } = ctx;
  disposed = false;
  injectStyles();

  const restored = readStore();
  const currentQuality = config.quality || 'high';
  // The opening chart faces open sea. An explicit seed still wins.
  const seed0 = clampSeed(restored?.seed ?? (config.params.has('seed') ? config.seed : 831337));
  const name0 = (restored && restored.cityName) || '';

  root = document.createElement('div');
  root.className = 'fm-root';
  root.dataset.phase = 'choose';
  root.innerHTML = markup(seed0, suggestName(seed0), name0, currentQuality);
  const why = excused();
  document.body.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  els = {
    form: $('#fm-form'),
    nameInput: $('#fm-name'),
    seedInput: $('#fm-seed'),
    reroll: $('#fm-reroll'),
    seedmap: $('#fm-seedmap'),
    qnote: $('#fm-qnote'),
    newBtn: $('#fm-new'),
    demoBtn: $('#fm-demo'),
    lastBtn: $('#fm-last'),
    loadName: $('#fm-load-name'),
    loadMeta: $('#fm-load-meta'),
    bar: $('#fm-bar'),
    status: $('#fm-status-text'),
    pct: $('#fm-pct'),
    applyTxt: $('#fm-apply-txt'),
  };

  // ---- seed preview ------------------------------------------------------------
  refreshChart(seed0);

  // ---- seed field -------------------------------------------------------------------------
  let mapTimer = 0;
  cleanups.push(() => clearTimeout(mapTimer));
  const onSeedChanged = (seed, immediate) => {
    if (!els.nameInput.value) els.nameInput.placeholder = suggestName(seed);
    clearTimeout(mapTimer);
    mapTimer = setTimeout(() => refreshChart(seed), immediate ? 0 : 140);
  };
  on(els.seedInput, 'input', () => {
    const v = els.seedInput.value.trim();
    if (v === '') return;
    const parsed = parseInt(v, 10);
    const seed = clampSeed(parsed);
    // a number input ignores maxlength, so keep the field honest about what it is generating
    if (!Number.isFinite(parsed) || parsed !== seed) els.seedInput.value = String(seed);
    onSeedChanged(seed, false);
  });
  on(els.seedInput, 'blur', () => {
    const s = clampSeed(parseInt(els.seedInput.value, 10));
    els.seedInput.value = String(s);
    onSeedChanged(s, false);
  });
  on(els.reroll, 'click', () => {
    const s = randomSeed();
    els.seedInput.value = String(s);
    els.reroll.dataset.spin = '1';
    setTimeout(() => { if (els && els.reroll) delete els.reroll.dataset.spin; }, 520);
    onSeedChanged(s, true);
  });

  // ---- quality ----------------------------------------------------------------------------
  const setNote = (q, prefix) => {
    const row = QUALITIES.find((r) => r[0] === q);
    els.qnote.textContent = (prefix || '') + (row ? row[2] : '');
  };
  setNote(currentQuality);
  if (restored && restored.appliedQuality && restored.appliedQuality === currentQuality) {
    setNote(currentQuality, `${cap(currentQuality)} quality applied — `);
    els.qnote.dataset.ok = '1';
    setTimeout(() => { if (els) { setNote(currentQuality); delete els.qnote.dataset.ok; } }, 7000);
  }
  for (const input of root.querySelectorAll('input[name="fm-quality"]')) {
    on(input, 'change', () => {
      const q = input.value;
      setNote(q);
      if (q === currentQuality) return;
      applyQuality(q, ctx);
    });
  }

  // ---- choices ----------------------------------------------------------------------------
  const wasPaused = world.time.paused;
  const seedNow = () => clampSeed(parseInt(els.seedInput.value, 10));
  const choose = (mode, landing = null) => {
    if (!root || !['choose', 'land'].includes(root.dataset.phase)) return;
    const seed = seedNow();
    const cityName = els.nameInput.value.trim().slice(0, 28) || suggestName(seed);
    world.time.paused = wasPaused;
    enterLoading(mode, { name: cityName, seed, landing });
    watchCoreProgress(events);
    const choice = { mode, seed, cityName, quality: currentQuality };
    if (landing) choice.landing = { x: landing.x, z: landing.z, name: landing.name };
    if (resolveChoice) { const r = resolveChoice; resolveChoice = null; r(choice); }
  };
  on(els.demoBtn, 'click', () => choose('demo'));

  // ---- saved towns --------------------------------------------------------------------------
  const start = () => { root.dataset.phase = 'choose'; (els.lastBtn.hidden ? els.newBtn : els.lastBtn).focus({ preventScroll: true }); };
  const shelf = createShelf(root, {
    towns: ctx.towns || { list: [] },
    onOpen: (saved) => {
      if (!root || !['choose', 'towns'].includes(root.dataset.phase)) return;
      world.time.paused = wasPaused;
      enterLoading('open', saved.info);
      watchCoreProgress(events);
      if (resolveChoice) { const r = resolveChoice; resolveChoice = null; r({ mode: 'open', saved }); }
    },
    onBack: () => { goOn(); start(); },
    onMore: () => { if (root) goOn(); },
  });
  const browse = (excuse) => { root.dataset.phase = 'towns'; root.scrollTop = 0; shelf.show(excuse); };
  /** The town played last goes first. */
  const goOn = () => {
    const { last } = shelf;
    els.lastBtn.hidden = !last;
    root.dataset.last = last ? '1' : '';
    if (!last) return;
    els.lastBtn.querySelector('img').src = last.picture || '/assets/menu/crest.svg';
    els.lastBtn.querySelector('b').textContent = `Continue ${last.name}`;
    els.lastBtn.querySelector('span span').textContent = lineOf(last);
  };
  goOn();
  on(els.lastBtn, 'click', async () => { await shelf.open(shelf.last); if (root && root.dataset.phase === 'choose') browse(`${shelf.last.name} cannot be read any more. The browser may have cleared it.`); });
  on($('#fm-shelf'), 'click', () => browse());
  if (why) browse(why);

  // a new town first asks where to land; without a chart to pick from the game finds a place itself
  const landing = createLanding(root, { onLand: (place) => choose('new', place), onBack: () => { root.dataset.phase = 'choose'; els.newBtn.focus({ preventScroll: true }); } });
  let opening = false;
  on(els.form, 'submit', async (e) => {
    e.preventDefault();
    if (opening || root.dataset.phase !== 'choose') return;
    opening = true;
    const seed = seedNow();
    if (!chart || chart.seed !== seed) await refreshChart(seed);
    opening = false;
    if (!root) return;
    if (!chart || chart.seed !== seed || !chart.source.land) { choose('new'); return; }
    root.dataset.phase = 'land';
    root.scrollTop = 0;
    landing.show(chart.source);
  });

  // ---- keyboard -----------------------------------------------------------------------------
  on(document, 'keydown', (e) => {
    if (!root) return;
    const back = { land: '#fm-back', towns: '#fm-towns-back' }[root.dataset.phase];
    if (e.key === 'Escape' && back) { root.querySelector(back).click(); return; }
    if (e.key !== 'Tab' || !(back || root.dataset.phase === 'choose')) return;
    const f = focusables();
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  world.time.paused = true;
  setTimeout(() => { if (root && root.dataset.phase === 'choose') start(); }, 80);

  return new Promise((resolve) => { resolveChoice = resolve; });
}

/** Mirrors the core loading bar into the panel. Safe to call before or after the choice. */
export function setProgress(fraction, text) {
  if (Number.isFinite(fraction)) {
    progress.target = Math.max(progress.target, Math.min(1, Math.max(0, fraction)));
    progress.stamp = performance.now();
  }
  if (text) progress.text = String(text);
  paintProgress();
}

/** Tear the screen down (fade, then remove). Core may call this; the menu also calls it itself. */
export function hide() {
  if (!root || disposed) return;
  disposed = true;
  const el = root;
  el.dataset.hidden = '1';
  el.setAttribute('aria-hidden', 'true');
  for (const fn of cleanups) { try { fn(); } catch (e) { /* teardown must not throw */ } }
  cleanups = [];
  for (const o of observers) { try { o.disconnect(); } catch (e) { /* idem */ } }
  observers = [];
  clearInterval(progress.timer);
  progress.timer = 0;
  root = null;
  els = null;
  chart = null;
  setTimeout(() => {
    el.remove();
    const canvas = document.getElementById('game');
    if (canvas && document.activeElement === document.body) canvas.focus({ preventScroll: true });
  }, 620);
}

// ------------------------------------------------------------------------------------- internals

async function refreshChart(seed) {
  const request = ++chartRequest;
  const source = await makeHeightSource(seed);
  if (!els || request !== chartRequest) return;
  chart = { seed, source };
  paintRelief(els.seedmap, source, { grid: 168, land: source.land });
}

function applyQuality(q, ctx) {
  // Rebuild preset-specific geometry and shadow resources after a quality change.
  writeStore({
    seed: clampSeed(parseInt(els.seedInput.value, 10)),
    cityName: els.nameInput.value.trim(),
    appliedQuality: q,
  });
  root.dataset.phase = 'applying';
  els.applyTxt.textContent = `Applying ${cap(q)} quality…`;
  const url = new URL(window.location.href);
  url.searchParams.set('quality', q);
  setTimeout(() => window.location.replace(url.toString()), 380);
}

function enterLoading(mode, town) {
  const { name: cityName, seed, landing } = town;
  root.dataset.phase = 'loading';
  root.dataset.mode = mode;
  els.loadName.textContent = cityName;
  els.loadMeta.textContent = mode === 'open' ? lineOf(town) : mode === 'demo' ? `Demo port · seed ${seed}` : `${landing ? landing.name : 'Empty map'} · seed ${seed}`;
  progress = { target: 0.03, shown: 0, text: mode === 'demo' ? 'Waking the port' : 'Shaping the land', stamp: performance.now(), timer: 0 };
  paintProgress();
  progress.timer = setInterval(tickProgress, 180);
  if (document.activeElement && root.contains(document.activeElement)) document.activeElement.blur();
}

function tickProgress() {
  if (!root) return;
  const idle = (performance.now() - progress.stamp) / 1000;
  const creep = Math.min(0.09, idle * 0.018);
  const goal = Math.min(0.99, progress.target + creep);
  progress.shown += (goal - progress.shown) * 0.22;
  paintProgress();
}

function paintProgress() {
  if (!els || !els.bar) return;
  const shown = Math.max(progress.shown, Math.min(progress.target, 0.995));
  progress.shown = shown;
  els.bar.style.width = `${(shown * 100).toFixed(1)}%`;
  els.status.textContent = progress.text;
  els.pct.textContent = `${Math.round(shown * 100)}%`;
}

/**
 * Core does not call setProgress — it writes into the #loading bar in
 * index.html. Mirror that read-only so the wait after the choice is never a blank screen.
 */
function watchCoreProgress(events) {
  const bar = document.getElementById('loading-bar');
  const status = document.getElementById('loading-status');
  const read = () => {
    const w = bar ? parseFloat(bar.style.width) : NaN;
    setProgress(Number.isFinite(w) ? w / 100 : undefined, status ? prettify(status.textContent) : undefined);
  };
  if (bar && window.MutationObserver) {
    const o = new MutationObserver(read);
    o.observe(bar, { attributes: true, attributeFilter: ['style'] });
    observers.push(o);
  }
  if (status && window.MutationObserver) {
    const o = new MutationObserver(read);
    o.observe(status, { childList: true, characterData: true, subtree: true });
    observers.push(o);
  }
  read();

  const finish = () => { setProgress(1, 'Ready'); setTimeout(hide, 420); };
  if (events && events.on) {
    events.on('game:ready', finish);
    if (events.off) cleanups.push(() => events.off('game:ready', finish));
  }
  // last resort: never leave a player stuck behind the overlay
  const bail = setTimeout(() => { if (root) hide(); }, 120000);
  cleanups.push(() => clearTimeout(bail));
}

function prettify(text) {
  if (!text) return undefined;
  const t = String(text).trim();
  if (!t || t === 'Ready') return t || undefined;
  return /[.…!?]$/.test(t) ? t : `${t}…`;
}

function focusables() {
  if (!root) return [];
  return Array.from(root.querySelectorAll('button, input, [href], select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter((el) => !el.disabled && el.offsetParent !== null);
}

function on(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  cleanups.push(() => target.removeEventListener(type, fn, opts));
}

function clampSeed(v) {
  const n = Number.isFinite(v) ? Math.abs(Math.round(v)) : 1337;
  return n % 1000000;
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function readStore() {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(STORE_KEY);
    return JSON.parse(raw);
  } catch (e) { return null; }
}
function writeStore(obj) {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify(obj)); } catch (e) { /* private mode */ }
}

// ------------------------------------------------------------------------------------------ view

function markup(seed, suggested, cityName, quality) {
  const q = QUALITIES.map(([id, label]) => `
        <input type="radio" name="fm-quality" id="fm-q-${id}" value="${id}"${id === quality ? ' checked' : ''}>
        <label for="fm-q-${id}">${label}</label>`).join('');

  return `

  <div class="fm-stage" role="dialog" aria-modal="true" aria-labelledby="fm-title">
    <header class="fm-brand">
      <img src="/assets/menu/crest.svg" alt="" width="80" height="80">
      <h1 id="fm-title">Pirate <span>Cities</span></h1>
      <div class="fm-era">Mediterranean Sea <b>✦</b> 1680</div>
    </header>

    <form id="fm-form" class="fm-choose" novalidate>
      <button class="fm-last" id="fm-last" type="button" hidden><img src="/assets/menu/crest.svg" alt="" width="104" height="58"><span><b></b><span></span></span></button>
      <div class="fm-chart">
        <div class="fm-fields">
          <label for="fm-name">City name</label>
          <input id="fm-name" type="text" maxlength="28" autocomplete="off" spellcheck="false"
                 placeholder="${escapeAttr(suggested)}" value="${escapeAttr(cityName)}">
          <label for="fm-seed">Map seed</label>
          <div class="fm-seedrow">
            <input id="fm-seed" type="number" inputmode="numeric" min="0" max="999999"
                   step="1" autocomplete="off" value="${seed}">
            <button id="fm-reroll" type="button" title="Roll a new map seed" aria-label="Roll a new map seed">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6"/></svg>
            </button>
          </div>
        </div>
        <canvas id="fm-seedmap" width="156" height="156" aria-label="Map preview"></canvas>
      </div>
      <button class="fm-choice" id="fm-new" type="submit">
        <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="5" r="3"/><path d="M16 8v20M10 11h12M4 20q12 16 24 0M4 24v-5l5 1m14 0 5-1v5"/></svg>
        Found a city
      </button>
      <div class="fm-pair">
        <button class="fm-choice" id="fm-demo" type="button">
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 21h26l-5 6H8zM15 21V3l7 2-7 2M12 7 5 18h7zM19 9l8 9h-8z"/></svg>
          Demo port
        </button>
        <button class="fm-choice" id="fm-shelf" type="button">
          <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 13V9q0-4 4-4h16q4 0 4 4v4M4 13h24v13H4zM13 13v5h6v-5M16 15v1"/></svg>
          Your towns
        </button>
      </div>
      <fieldset class="fm-quality">
        <legend>Graphics quality</legend>
        <div class="fm-seg">${q}</div>
        <p id="fm-qnote"></p>
      </fieldset>
    </form>
    ${LANDING_MARKUP}
    ${SHELF_MARKUP}
    <div class="fm-load">
      <div class="fm-era">Making landfall</div>
      <h2 id="fm-load-name"></h2>
      <div id="fm-load-meta"></div>
      <div class="fm-bar"><i id="fm-bar"></i></div>
      <div class="fm-status" role="status" aria-live="polite">
        <span id="fm-status-text">Preparing</span><span id="fm-pct">0%</span>
      </div>
      <dl>
        <dt>W A S D</dt><dd>Pan the map</dd>
        <dt>Right-drag</dt><dd>Rotate and tilt</dd>
        <dt>Wheel</dt><dd>Zoom</dd>
        <dt>1 – 7</dt><dd>Choose a tool</dd>
        <dt>Esc</dt><dd>Cancel the tool</dd>
      </dl>
      <p>Lay your first road, then zone the land beside it to give settlers a place to build.</p>
    </div>
    <div id="fm-apply-txt" role="status"></div>
  </div>`;
}

function escapeAttr(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
