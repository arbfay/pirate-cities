#!/usr/bin/env node
/**
 * Takes the pictures on the cards (public/assets/cards) inside the game: the goods on a beach with the ship that wants them
 * behind, the town's own houses, its people. Run it again when the look of the game changes.
 *
 *   npx vite --port 5180 &  node tools/cards.mjs                 all of them (a quarter of an hour without a graphics card)
 *                           node tools/cards.mjs tribute 5-free  only these
 */
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const OUT = fileURLToPath(new URL('../public/assets/cards/', import.meta.url)), only = process.argv.slice(2), wait = +(process.env.WAIT || 9000);
const chrome = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(existsSync);
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, protocolTimeout: 900000, args: ['--no-sandbox', '--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars'] });
const page = await browser.newPage();
await page.setViewport({ width: 760, height: 392 });
page.on('pageerror', (e) => console.error(e.message));
await page.goto((process.env.URL || 'http://127.0.0.1:5180/') + '?perfguard=0&menu=0&demo=1&quality=high&time=17', { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__game && window.__game.ready === true', { timeout: 900000, polling: 300 });
await page.mouse.move(3, 3);
mkdirSync(OUT, { recursive: true });

/** Everything below runs in the page: `SHOTS[name]()` sets one scene. */
const names = await page.evaluate(() => {
  const g = window.__game, w = g.world, T = w.terrain, cc = g.cameraController, port = w.harbour.api;
  g.setSpeed(0);
  document.getElementById('ui-root').style.display = 'none';
  // the game's camera aims at the ground; for a portrait it aims a little higher
  const follow = cc.updateCameraTransform.bind(cc);
  let lift = 0;
  cc.updateCameraTransform = (...a) => { const { y } = cc.target; cc.target.y = y + lift; follow(...a); cc.target.y = y; };
  const view = (hour, x, z, distance, yaw, pitch, up = 0) => { lift = up; g.setTime(hour); cc.setView({ target: { x, z }, distance, yaw, pitch }, true); };
  const preset = (hour, name) => { lift = 0; g.setTime(hour); g.setCamera(name, true); };

  w.simulation.api.trade.call('crown', null, { anchored: true, hull: 'galleon' });
  const ship = (side) => port.ships().find((s) => s.ship.side === side && s.ship.hull === 'galleon');
  const hullOf = (s) => { let hull = null; g.scene.traverse((o) => { if (o.userData.setSails && Math.hypot(o.position.x - s.x, o.position.z - s.z) < 0.5) hull = o; }); return hull; };
  const hulls = { crown: hullOf(ship('crown')), pirates: hullOf(ship('pirates')) };
  /** Only the great ship of one side, or both. */
  const cast = (side = null) => { for (const s of ['crown', 'pirates']) hulls[s].visible = !side || s === side; };

  // a clear bit of sand by the middle jetty, with the ships behind it
  const jetty = port.jetties[1];
  let sand = null;
  for (let r = 14; r < 70 && !sand; r += 3) for (let a = 0; a < 6.28 && !sand; a += 0.2) {
    const x = jetty.x + Math.cos(a) * r, z = jetty.z + Math.sin(a) * r, h = T.getHeight(x, z) - T.waterLevel;
    if (h > 0.7 && h < 1.6 && !w.land.at(x, z) && !w.land.nearRoad(x, z, 4)) sand = { x, z };
  }
  /** Things on the beach: [kind, right to left, away from the camera, yaw, size]. */
  const beach = (side, hour, things) => () => {
    cast(side);
    w.props.api.placeSet('cards', things.map(([kind, dx, dz, yaw = 0, s = 1.3]) => ({ kind, x: sand.x + 2.9 + dx, z: sand.z + dz, yaw, s })));
    view(hour, sand.x + 3.5, sand.z + 2.6, 12.5, Math.PI + 0.14, 0.10, 3.0);
  };
  /** Can a camera there see it, or is there a roof in between? */
  const seen = (x, z, distance, yaw, pitch, up) => {
    for (const b of [...w.buildings.list, ...w.services.list]) {
      const reach = Math.hypot(b.w, b.d) / 2 + 1.5;
      if (Math.hypot(b.x - x, b.z - z) < 1) continue;
      for (let t = 0.15; t <= 1.12; t += 0.04) { const far = distance * t; if (Math.hypot(x + Math.sin(yaw) * far - b.x, z + Math.cos(yaw) * far - b.z) < reach && b.height * 1.1 > up + Math.sin(pitch) * far) return false; }
    }
    return true;
  };
  /** A public building from its street side, turned and raised as asked, or as little further as shows it whole. */
  const house = (id, hour, distance, turn, pitch, up) => () => {
    cast();
    const s = w.services.list.find((q) => q.id === id);
    for (const higher of [0, 0.1, 0.2, 0.3, 0.45]) for (const more of [0, 0.15, -0.15, 0.3, -0.3, 0.45, -0.45, 0.6, -0.6, 0.8, -0.8, 1, -1, 1.2, -1.2]) {
      if (seen(s.x, s.z, distance, s.yaw + turn + more, pitch + higher, up)) { view(hour, s.x, s.z, distance, s.yaw + turn + more, pitch + higher, up); return; }
    }
    throw new Error(`${id} cannot be seen from anywhere`);
  };
  const atSea = (side, hour, distance, turn, up) => () => { cast(side); const s = ship(side); view(hour, s.x, s.z, distance, s.yaw + turn, 0.1, up); };

  const goods = {
    provisions: [['barrel', 0.2, 2.4], ['barrel', 1.6, 2.7, 1], ['barrel', 0.9, 3.9, 2], ['crate_a', -1.7, 2.6, 0.3, 1.4], ['crate_b', -2.9, 3.9, 1.2], ['sacks', 2.9, 1.5, 0.6, 1.4], ['basket', -0.7, 1.2, 0, 1.4], ['barrel', 3.4, 3.9, 2]],
    tobacco: [['drying_shed', 3.6, 5.6, 0.1, 0.9], ['barrel', -0.4, 2.3, 0, 1.7], ['barrel', 1.4, 2.0, 1, 1.7], ['barrel', -2.4, 3.2, 2, 1.7], ['basket', 2.9, 1.2, 0, 1.6], ['handcart', -4.0, 4.4, 1.2, 1.2]],
    dyewood: [['dye_pile', -0.9, 2.2, 0.25, 1.25], ['dye_pile', 2.6, 3.4, -0.3, 1.15], ['barrel', -3.4, 2.8], ['barrel', -4.3, 3.9, 1], ['rope_coil', -2.3, 0.9, 0, 1.4], ['chest', 1.5, 1.1, 2.9]],
    copper: [['rock_small', 0.2, 2.2, 0, 3.4], ['rock_small', 1.5, 2.6, 1, 3.0], ['rock_small', 0.9, 1.5, 2, 2.6], ['rock_small', -0.9, 2.9, 3, 3.2], ['rock_small', 2.4, 1.7, 4, 2.4], ['handcart', -3.4, 3.2, 1.0, 1.4], ['crate_b', 3.8, 3.2, 0.4, 1.4], ['barrel', 4.8, 2.6]],
    timber: [['log_pile', 1.8, 3.6, 1.5, 0.95], ['timber_stack', -2.6, 3.0, 1.35, 1.1], ['barrel', 4.9, 1.9], ['rope_coil', -0.2, 0.9, 0, 1.4]],
    stone: [['block_stack', 0.6, 3.0, 0.3, 1.25], ['block_stack', 3.9, 3.6, -0.4, 1.1], ['handcart', -3.0, 2.6, 0.9, 1.3], ['rope_coil', 1.6, 0.6, 0, 1.4], ['crate_a', -4.4, 4.0, 0.4]],
  };
  const S = window.SHOTS = {};
  // ore is a rock of another colour
  let rock = null;
  g.scene.traverse((o) => { if (o.name === 'props/rock_small') rock = o.material.color; });
  const plain = rock.getHex(), dye = (good) => rock.set(good === 'copper' ? 0xff8a4c : plain);
  for (const [good, things] of Object.entries(goods)) for (const [side, hour] of [['crown', 14], ['pirates', 16.6]]) { const set = beach(side, hour, things); S[`${good}-${side}`] = () => { dye(good); set(); }; }
  Object.assign(S, {
    // ---- the other offers
    grain: beach('crown', 11, [['sacks', 0, 2.2, 0.3, 1.5], ['sacks', 1.8, 2.6, 1.4, 1.5], ['sacks', 0.9, 3.8, 2.2, 1.6], ['sacks', -1.8, 3.0, 0.8, 1.5], ['sacks', 3.4, 3.4, 2.6, 1.5], ['handcart', -4.0, 3.4, 1.2, 1.4], ['basket', -0.8, 1.0, 0, 1.6], ['basket', 2.6, 1.1, 0, 1.5]]),
    settlers() {
      const all = w.traffic.api.getPedestrians(), company = (q) => all.filter((o) => Math.hypot(o.x - q.x, o.z - q.z) < 5).length;
      let shot = null, skip = 9;             // the first nine are less of a family
      // those with the most company, coming towards the camera
      const inTown = (o) => w.services.list.some((s) => Math.hypot(o.x - s.x, o.z - s.z) < 45);
      for (const o of all.filter(inTown).sort((a, b) => company(b) - company(a))) for (const more of [0.35, -0.35, 0, 0.6, -0.6]) if (!shot && seen(o.x, o.z, 13, o.yaw + more, 0.14, 1)) { if (skip-- > 0) break; shot = [o, o.yaw + more]; }
      const [o, yaw] = shot;
      cast(); view(10.5, o.x, o.z, 8, yaw, 0.12, 1.5);
    },
    closed: atSea('crown', 9.5, 82, -0.9, 14),
    inspection: house('svc-1', 9.5, 44, 0.5, 0.14, 6),
    pardon: atSea('crown', 18.2, 74, 0.55, 13),
    leave: house('svc-2', 20.7, 34, 0.45, 0.15, 4),
    chest: house('svc-11', 18.4, 30, 0.5, 0.2, 3),
    deserters: beach('pirates', 18, [['rowboat', 0.4, 2.6, 1.1, 1.3], ['sacks', 3.0, 1.6, 0.6, 1.2], ['barrel', 3.9, 3.0], ['torch', -2.6, 2.2, 0, 1.3], ['chest', -3.6, 3.0, 2.6]]),
    tribute: atSea('pirates', 18.6, 60, 0.75, 12),
    // ---- charters, by rank and by whom they lean to
    '0-crown': beach('crown', 9.5, [['timber_stack', 1.8, 3.2, 1.35, 1.1], ['block_stack', -2.0, 3.0, 0.3, 1.1], ['handcart', 4.8, 3.2, 1.0, 1.3], ['crate_a', -0.2, 1.2, 0.3], ['rope_coil', 3.0, 0.9, 0, 1.4]]),
    '0-free': house('svc-4', 9.5, 40, 0.6, 0.18, 4),
    '0-pirates': beach('pirates', 18, [['chest', 0.2, 1.8, 2.9, 1.7], ['black_flag', 2.2, 3.0, 0, 1.2], ['barrel', -1.8, 2.6], ['barrel', -2.9, 3.4, 1], ['cannon', 4.0, 2.6, 0.4, 1.3], ['shot', 2.6, 1.2, 0, 1.4], ['torch', -4.4, 2.6, 0, 1.3]]),
    '1-crown': house('svc-10', 10, 42, 0.5, 0.16, 5),
    '1-free'() { cast(); preset(16.5, 'field'); cc.setView({ target: { x: cc.target.x, z: cc.target.z }, distance: cc.distance * 0.5, yaw: cc.yaw, pitch: 0.26 }, true); },
    '1-pirates': house('svc-3', 21, 34, -0.5, 0.16, 4),
    '2-crown': house('svc-1', 16.5, 50, -0.55, 0.16, 6),
    '2-free'() { const q = w.parks.list.find((o) => o.style === 'market'); cast(); view(11, q.x, q.z, 40, 0.5, 0.22, 3); },
    '2-pirates'() { cast(); const s = ship('pirates'); view(15.5, s.x + 24, s.z - 10, 150, Math.PI + 0.9, 0.16, 10); },
    '3-crown': house('svc-7', 17, 46, 0.5, 0.14, 6),
    '3-free': house('svc-6', 10, 52, 0.55, 0.16, 7),
    '3-pirates': house('svc-2', 20.2, 44, -0.5, 0.2, 4),
    '4-crown'() { cast('crown'); const j = port.jetties[0]; view(10, j.x, j.z, 70, j.yaw + 0.8, 0.16, 7); },
    '4-free': house('svc-9', 11, 46, 0.5, 0.16, 6),
    '4-pirates': beach('pirates', 15.5, [['chest', -0.2, 1.7, 2.9, 1.5], ['chest', 1.7, 2.4, 2.4, 1.5], ['crate_a', 3.4, 2.6, 0.3, 1.5], ['crate_b', -2.2, 2.6, 1.2, 1.5], ['barrel', 0.8, 3.8], ['barrel', -3.8, 3.4, 1], ['anchor', 4.8, 1.8, 2, 1.2], ['sacks', 2.8, 4.4, 0.6, 1.3]]),
    '5-crown': house('svc-8', 18, 48, 0.5, 0.12, 8),
    '5-free': () => { cast(); preset(17, 'skyline'); },
    '5-pirates': () => { cast(); preset(18.5, 'harbour'); },
  });
  return Object.keys(S);
});
for (const name of names) {
  if (only.length && !only.includes(name)) continue;
  await page.evaluate((n) => window.SHOTS[n](), name);
  await new Promise((r) => setTimeout(r, wait));
  await page.screenshot({ path: `${OUT}${name}.webp`, type: 'webp', quality: 74 });
  console.log(name);
}
await browser.close();
