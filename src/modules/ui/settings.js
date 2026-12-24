import { h, svg, setText, setClass, fmtClock } from './dom.js';
import { icon } from './icons.js';
import { WEATHERS, QUALITIES } from './catalog.js';
import { dayPhase } from './topbar.js';
import { attach as attachPerfguard } from '../perfguard/index.js';

/** Settings dropdown: saving the town, time of day, weather, graphics quality, post effects, interface. */
export function createSettings(hud) {
  const { world, events, ctx, tooltip } = hud;
  const engine = ctx.engine;
  let perf = null;
  try { perf = attachPerfguard(ctx); } catch (err) { console.warn('[ui] perfguard unavailable', err); }

  // ---- the town ----
  const keep = () => world.saves && world.saves.api, savedLabel = h('b', ''), savedHint = h('div.fc-set-hint'), townRow = h('div.fc-set-row.fc-set-wrap');
  for (const [ic, label, desc, act] of [
    ['check', 'Save now', 'The town saves itself every two minutes, and whenever you look away from the page.', () => keep().now()],
    ['copy', 'Keep a copy', 'Puts the town as it is now aside. Whatever happens next, you can go back to it from the start screen.', () => keep().copy()],
    ['save', 'Save to a file', 'To keep it safe, move it to another computer or give it to somebody. The start screen opens it again.', () => keep().file()],
    ['ship', 'Start screen', 'Saves the town and goes back to the start screen. There you find all your towns, and can start another.', () => keep().leave()],
  ]) {
    const b = h('button.fc-btn', { onClick: async () => { b.disabled = true; try { await act(); } finally { b.disabled = false; if (document.activeElement === document.body) b.focus(); refresh(); } } }, svg(icon(ic)), label);
    tooltip.attach(b, { icon: ic, title: label, desc });
    townRow.appendChild(b);
  }
  const leaveRow = h('div.fc-set-row', h('button.fc-btn.danger', { onClick: () => keep().leave({ anyway: true }) }, svg(icon('ship')), 'Leave without saving'));
  const townSection = h('div.fc-set-section', h('div.fc-set-label', 'Your town', savedLabel), townRow, savedHint, leaveRow);
  function ago(at) {
    const min = Math.floor((Date.now() - at) / 60000), [n, one, many] = min < 60 ? [min, 'a minute', 'minutes'] : min < 2880 ? [Math.floor(min / 60), 'an hour', 'hours'] : [Math.floor(min / 1440), 'a day', 'days'];
    return n < 1 ? 'just now' : `${n === 1 ? one : `${n} ${many}`} ago`;
  }
  function refreshTown() {
    const s = keep() && keep().state;
    if (!s) { townSection.style.display = 'none'; return; }
    setText(savedLabel, s.busy ? 'Saving …' : s.at ? `${s.why ? 'Last saved' : 'Saved'} ${ago(s.at)}` : 'Not saved yet');
    leaveRow.style.display = s.stuck ? '' : 'none';
    setText(savedHint, s.why ? `${s.why} ${s.help}` : 'Towns are kept in this browser. Clearing its data clears them too.');
    setClass(savedHint, 'is-bad', !!s.why);
  }

  // ---- time of day ----
  const timeLabel = h('b', fmtClock(world.time.hour));
  const range = h('input', { type: 'range', min: '0', max: '23.99', step: '0.05', value: String(world.time.hour), 'aria-label': 'Time of day' });
  let dragging = false;
  range.addEventListener('input', () => { dragging = true; hud.setTime(parseFloat(range.value)); });
  range.addEventListener('change', () => { dragging = false; });
  const timePresets = h('div.fc-set-row');
  for (const [label, hour, ic] of [['Dawn', 6.4, 'sun'], ['Noon', 13, 'sun'], ['Golden', 18.6, 'sun'], ['Night', 22, 'moon']]) {
    const b = h('button.fc-btn', { onClick: () => hud.setTime(hour) }, svg(icon(ic)), label);
    tooltip.attach(b, { icon: 'clock', title: `${label} · ${fmtClock(hour)}`, desc: 'Jump the clock. The simulation keeps running.' });
    timePresets.appendChild(b);
  }
  const timeSection = h('div.fc-set-section',
    h('div.fc-set-label', 'Time of day', timeLabel),
    h('div.fc-slider', h('div.track'), range),
    h('div.fc-slider-ticks', h('span', '00'), h('span', '06'), h('span', '12'), h('span', '18'), h('span', '24')),
    timePresets,
  );

  // ---- weather ----
  const weatherSeg = h('div.fc-seg.icons', { role: 'group', 'aria-label': 'Weather' });
  const weatherBtns = {};
  for (const w of WEATHERS) {
    const b = h('button', { onClick: () => hud.setWeather(w) }, svg(icon(w)), w);
    weatherBtns[w] = b;
    weatherSeg.appendChild(b);
  }
  const weatherSection = h('div.fc-set-section', h('div.fc-set-label', 'Weather'), weatherSeg);

  // ---- graphics ----
  const qualitySeg = h('div.fc-seg', { role: 'group', 'aria-label': 'Graphics quality' });
  const qualityBtns = {};
  for (const q of QUALITIES) {
    const b = h('button', { onClick: () => setQuality(q) }, q);
    tooltip.attach(b, { icon: 'sparkle', title: `${q[0].toUpperCase() + q.slice(1)} quality`, desc: 'Shadow resolution, draw distance, detail density and post effects. The game loads again and goes on with your town.' });
    qualityBtns[q] = b;
    qualitySeg.appendChild(b);
  }
  async function setQuality(q) {
    if (q === engine.quality.name) return;
    const url = new URL(window.location.href);
    url.searchParams.set('quality', q);
    if (!keep()) window.location.assign(url.toString());
    else if (await keep().again(url.toString())) hud.toasts.push({ kind: 'info', title: `Switching to ${q} quality`, text: 'The town opens again in a moment.', life: 2500, quiet: true });
    // without a save it stays as it is, and has said so: a prettier view is not worth a town
  }
  const toggles = h('div.fc-toggles');
  const toggleDefs = [
    ['SSAO', () => !!(engine.post && engine.post.gtao && engine.post.gtao.enabled), (v) => { if (engine.post && engine.post.gtao) engine.post.gtao.enabled = v; }],
    ['Bloom', () => !!(engine.post && engine.post.bloom && engine.post.bloom.enabled), (v) => { if (engine.post && engine.post.bloom) engine.post.bloom.enabled = v; }],
    ['Anti-aliasing', () => !!(engine.post && engine.post.smaa && engine.post.smaa.enabled), (v) => { if (engine.post && engine.post.smaa) engine.post.smaa.enabled = v; }],
    ['Post-processing', () => engine.postEnabled !== false, (v) => { engine.postEnabled = v; }],
  ];
  const toggleEls = [];
  for (const [label, get, set] of toggleDefs) {
    const b = h('button.fc-toggle', { role: 'switch' }, h('span', label), h('span.sw'));
    b.addEventListener('click', () => { set(!get()); refreshToggles(); });
    toggleEls.push([b, get]);
    toggles.appendChild(b);
  }
  const graphicsSection = h('div.fc-set-section', h('div.fc-set-label', 'Graphics'), qualitySeg, h('div.fc-set-hint', 'Another quality loads the game again and goes on where you were. Effects toggle instantly.'), toggles);

  // ---- performance (perfguard: hardware detection + the runtime frame-time guard) ----
  // A visitor on unknown hardware needs to see WHY the game picked a preset, and be able to
  // take the wheel back. Everything here reads `window.__game.perf`.
  const perfHw = h('div.fc-set-hint');
  const perfState = h('div.fc-set-hint');
  const autoToggle = h('button.fc-toggle', { role: 'switch' }, h('span', 'Auto quality'), h('span.sw'));
  autoToggle.addEventListener('click', () => { if (perf) { perf.setAuto(!perf.auto); refreshPerf(); } });
  tooltip.attach(autoToggle, {
    icon: 'sparkle', title: 'Auto quality',
    desc: 'Picks a preset from your GPU at startup, then lowers it (at most twice) if the game cannot hold 45 fps. Never raises it, never picks Ultra.',
  });
  const recommendBtn = h('button.fc-btn', { onClick: () => perf && setQuality(perf.recommendation.name) }, svg(icon('sparkle')), 'Use recommended');
  const performanceSection = h('div.fc-set-section',
    h('div.fc-set-label', 'Performance'), perfHw,
    h('div.fc-toggles', autoToggle), perfState,
    h('div.fc-set-row', recommendBtn),
  );
  function refreshPerf() {
    if (!perf) { performanceSection.style.display = 'none'; return; }
    setText(perfHw, `${perf.describe()} — recommended: ${perf.recommendation.name}`);
    setClass(autoToggle, 'is-on', perf.auto);
    const g = perf.guard;
    const built = perf.baseQuality;
    const bits = [];
    if (perf.quality !== built) bits.push(`running ${perf.quality} (world built at ${built})`);
    if (g.steps) bits.push(`lowered ${g.steps}\u00d7 automatically`);
    if (!perf.enabled) bits.push('auto disabled by URL');
    else if (perf.auto && !g.steps) bits.push(`watching for a sustained drop below ${g.targetFps} fps`);
    setText(perfState, bits.join(' · '));
    setClass(recommendBtn, 'is-on', perf.recommendation.name === engine.quality.name);
  }

  // ---- interface ----
  const uiToggles = h('div.fc-toggles');
  const tipsToggle = h('button.fc-toggle.is-on', { role: 'switch' }, h('span', 'Tooltips'), h('span.sw'));
  tipsToggle.addEventListener('click', () => { const on = !tipsToggle.classList.contains('is-on'); setClass(tipsToggle, 'is-on', on); tooltip.setEnabled(on); });
  const hudToggle = h('button.fc-toggle', { role: 'switch' }, h('span', 'Cinematic mode'), h('span.sw'));
  hudToggle.addEventListener('click', () => hud.setHudVisible(false));
  tooltip.attach(hudToggle, { icon: 'eyeOff', title: 'Cinematic mode', key: 'H', desc: 'Hides every panel for clean screenshots. Press H to bring the HUD back.' });
  const sound = () => world.audio && world.audio.api, soundToggle = h('button.fc-toggle', { role: 'switch' }, h('span', 'Sounds'), h('span.sw'));
  soundToggle.addEventListener('click', () => { const s = sound(); if (!s) return; s.muted = !s.muted; refreshToggles(); s.play('coins'); });
  toggleEls.push([soundToggle, () => !!sound() && !sound().muted]);
  tooltip.attach(soundToggle, { icon: 'bell', title: 'Sounds', desc: 'A few short ones: something is built, a ship arrives, a bargain is struck, a house is improved, the town reaches a new rank.' });
  const rewards = () => world.rewards && world.rewards.api, calmToggle = h('button.fc-toggle', { role: 'switch' }, h('span', 'Calm effects'), h('span.sw'));
  calmToggle.addEventListener('click', () => { const r = rewards(); if (r) r.calm = !r.calm; refreshToggles(); });
  toggleEls.push([calmToggle, () => !!rewards() && rewards().calm]);
  tooltip.attach(calmToggle, { icon: 'sparkle', title: 'Calm effects', desc: 'No flashes, no shaking, and no coins flying across the screen when something goes well. The messages stay.' });
  uiToggles.append(soundToggle, calmToggle, tipsToggle, hudToggle);
  const camRow = h('div.fc-set-row');
  for (const [label, preset] of [['City', 'city'], ['Street', 'street'], ['Skyline', 'skyline'], ['Aerial', 'aerial']]) {
    const b = h('button.fc-btn', { onClick: () => { const p = window.__game && window.__game.presets && window.__game.presets[preset]; if (p) ctx.cameraController.setView(p, false); } }, svg(icon('camera')), label);
    camRow.appendChild(b);
  }
  const interfaceSection = h('div.fc-set-section', h('div.fc-set-label', 'Interface'), uiToggles, h('div.fc-set-label', { style: { marginTop: '4px' } }, 'Camera'), camRow);

  const closeBtn = h('button.fc-info-close', { 'aria-label': 'Close settings', onClick: () => close() }, svg(icon('close')));
  const el = h('div.fc-panel.fc-settings', { role: 'dialog', 'aria-label': 'Settings' },
    h('div.fc-set-head', svg(icon('settings')), h('h3', 'Settings'), closeBtn),
    townSection, timeSection, weatherSection, graphicsSection, performanceSection, interfaceSection,
  );
  hud.root.appendChild(el);

  function refreshToggles() { for (const [b, get] of toggleEls) setClass(b, 'is-on', !!get()); }
  function refresh() {
    refreshTown();
    if (!dragging) range.value = String(((world.time.hour % 24) + 24) % 24);
    setText(timeLabel, `${fmtClock(world.time.hour)} · ${dayPhase(world.time.hour)}`);
    for (const w of WEATHERS) setClass(weatherBtns[w], 'is-on', world.env.weather === w);
    for (const q of QUALITIES) setClass(qualityBtns[q], 'is-on', engine.quality.name === q);
    refreshToggles();
    refreshPerf();
  }
  function open() { tooltip.hide(); if (hud.treasury && hud.treasury.isOpen) hud.treasury.close(); if (hud.harbour && hud.harbour.isOpen) hud.harbour.close(); el.classList.add('is-open'); hud.root.classList.add('settings-open'); hud.top.settingsBtn.classList.add('is-on'); refresh(); }
  function close() { el.classList.remove('is-open'); hud.root.classList.remove('settings-open'); hud.top.settingsBtn.classList.remove('is-on'); }
  function toggle() { el.classList.contains('is-open') ? close() : open(); }

  events.on('weather:set', refresh);
  refresh();
  return { el, open, close, toggle, refresh, get isOpen() { return el.classList.contains('is-open'); } };
}
