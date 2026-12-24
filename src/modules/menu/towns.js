/**
 * The player's saved towns on the start screen: open one, put it in a file, throw it away, or open one from a file.
 *
 *   const shelf = createShelf(host, { towns, onOpen(saved), onBack(), onMore() })     saved: see core/TownStore
 *   `towns` = { list, refused, later }     what there is, or the promise of it if the browser takes its time (`onMore` once it has come)
 *   shelf.show(why)       with what went wrong, if anything did
 *   shelf.last            the town played last, or null
 *   lineOf(info), whenOf(info)     what there is to say about a town
 */
import * as store from '../../core/TownStore.js';

const PIC = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const FILE = `<svg ${PIC}><path d="M12 3v11M7.5 9.5 12 14l4.5-4.5M4 15v5h16v-5"/></svg>`, BIN = `<svg ${PIC}><path d="M4 7h16M9.500 7V4.500h5V7M6.500 7l1 13h9l1-13M10.500 11v5.500M13.500 11v5.500"/></svg>`;

export const SHELF_MARKUP = `
  <section class="fm-towns" aria-labelledby="fm-towns-title">
    <header><h2 id="fm-towns-title">Your towns</h2><p id="fm-towns-say" role="status"></p></header>
    <ul id="fm-towns-list"></ul>
    <div class="fm-land-go">
      <button class="fm-choice" id="fm-towns-back" type="button">Back</button>
      <button class="fm-choice" id="fm-towns-file" type="button">Open a file</button>
    </div>
    <input id="fm-towns-pick" type="file" accept=".json,application/json" hidden>
  </section>`;

export const lineOf = ({ rank, population, date }) => [rank, `${(population || 0).toLocaleString('en-US')} people`, date].filter(Boolean).map((s) => s.replace(/ /g, '\u00a0')).join(' · ');
export function whenOf({ savedAt, copy }) {
  const then = new Date(savedAt), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(savedAt).setHours(0, 0, 0, 0)) / 864e5);
  const day = days <= 0 ? 'today' : days === 1 ? 'yesterday' : then.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(days > 300 ? { year: 'numeric' } : {}) });
  return `${copy ? 'Copy put aside' : 'Saved'} ${day} at ${then.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

export function createShelf(host, { towns: { list: towns, refused = false, later = null }, onOpen, onBack, onMore }) {
  const $ = (id) => host.querySelector('#' + id), list = $('fm-towns-list'), say = $('fm-towns-say'), pick = $('fm-towns-pick');
  const el = (tag, cls, text, more) => Object.assign(document.createElement(tag), { className: cls, textContent: text }, more);
  const button = (cls, text, label, fn, pic) => { const b = el('button', cls, text, { type: 'button', title: label }); if (pic) b.innerHTML = pic; b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  const tell = (text, bad = false) => { say.setAttribute('role', bad ? 'alert' : 'status'); say.textContent = text; say.dataset.bad = bad ? '1' : ''; };
  const usual = () => tell(later ? 'Looking for your towns …' : refused ? 'This browser does not let the game store anything. Save your town to a file before you close the page, and open it from there.'
    : towns.length ? 'They are kept in this browser. A town you care about is safest in a file.' : 'Nothing is saved in this browser yet. Have you got a town in a file?');
  if (later) later.then((then) => { towns = then.list; refused = !!then.refused; later = null; draw(); if (!say.dataset.bad) usual(); onMore(); });

  async function read(info, how) {
    const saved = await how(info.id).catch(() => null);
    if (!saved) tell(`${info.name} cannot be read any more. The browser may have cleared it.`, true);
    return saved;
  }
  async function open(info) { const saved = await read(info, store.open); if (saved) onOpen(saved); }
  async function toFile(info) {
    const saved = await read(info, store.read);
    if (!saved) return;
    const a = el('a', '', '', { href: URL.createObjectURL(store.toFile(saved.info, saved.text)), download: store.fileName(saved.info) });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  async function away(info) {
    list.inert = true;                                              // a second click would hit whatever moves up
    const ready = () => { list.inert = false; (list.querySelector('button') || $('fm-towns-back')).focus(); };
    try {
      if (!info.copy && !(await store.claim(info.id))) { tell(`${info.name} is open in another window. Close it there first.`, true); ready(); return; }
      await store.remove(info.id);
    } catch { tell('The browser would not delete it.', true); ready(); return; }
    towns = towns.filter((t) => t.id !== info.id);
    draw(); usual();
    setTimeout(ready, 300);
  }

  function row(info) {
    const li = el('li', 'fm-town', ''), words = el('div', 'fm-town-say', ''), acts = el('div', 'fm-town-acts', '');
    const pic = info.picture ? el('img', '', '', { src: info.picture, alt: '' }) : el('i', '', '');
    words.append(el('h3', '', info.name), el('p', '', lineOf(info)), el('p', 'fm-town-when', whenOf(info)));
    const usually = () => acts.replaceChildren(
      button('fm-row fm-town-open', 'Open', `Open ${info.name}`, () => open(info)),
      button('fm-row fm-town-pic', '', `Save ${info.name} to a file`, () => toFile(info), FILE),
      button('fm-row fm-town-pic', '', `Delete ${info.name}`, () => {
        acts.replaceChildren(el('span', '', 'For good?'), button('fm-row fm-town-bad', 'Delete', `Delete ${info.name} for good`, () => away(info)), button('fm-row', 'Keep', `Keep ${info.name}`, () => { usually(); acts.lastChild.focus(); }));
        acts.lastChild.focus();
      }, BIN));
    usually();
    li.append(pic, words, acts);
    return li;
  }
  function draw() { list.replaceChildren(...towns.map(row)); }

  $('fm-towns-back').addEventListener('click', onBack);
  $('fm-towns-file').addEventListener('click', () => pick.click());
  pick.addEventListener('change', async () => {
    const [file] = pick.files;
    pick.value = '';
    if (!file) return;
    try { onOpen(await store.fromFile(file)); } catch (err) { tell(err.message, true); }       // kept here once it has opened
  });

  return {
    show(why = null) { draw(); if (why) tell(why, true); else usual(); $('fm-towns-back').focus({ preventScroll: true }); },
    open,
    get last() { return towns.find((t) => !t.copy) || towns[0] || null; },
  };
}
