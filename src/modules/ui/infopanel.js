import { h, svg, setText, clear, fmtInt, fmtPct, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { ROAD_TYPES, SERVICES, useRows, farmRows, workRows } from './catalog.js';
import { WOOD_USES, QUARRY_USES, SPARED, otherWood, otherQuarry } from '../../shared/workCatalog.js';
import { MATERIALS, MATERIAL_IDS } from '../../shared/materials.js';
import { areaOf, isArea } from '../../shared/areaKinds.js';
import { ZONES, USES, isHome, otherUse } from '../../shared/zoneCatalog.js';
import { FARM_USES, RAW_LEAF, otherCrop } from '../../shared/farmCatalog.js';
import { PARK_STYLES, PARK_IDS } from '../../shared/parkCatalog.js';
import { periodOf } from './tooltip.js';
import { thumb } from './thumbs.js';
import { streetName, districtName, buildingName, debugId } from './names.js';

const SERVICE_ORDER = Object.keys(SERVICES).filter(id => SERVICES[id].radius);

/**
 * Selected-entity info panel (left side). `show(selectionOrEntity)`, `hide()`.
 * Accepts `{ kind, id }` (looked up in world), a raw building / segment / lot / service record, or a
 * pre-described view model. Every value shown is read from the record or the live simulation — a field
 * the simulation has not produced yet renders as '—' (or is omitted), never as a plausible sample.
 */
export function createInfoPanel(hud) {
  const { world } = hud;

  const iconEl = h('div.fc-info-icon');
  const kindEl = h('div.fc-info-kind');
  const titleEl = h('div.fc-info-title');
  const subEl = h('div.fc-info-sub');
  const closeBtn = h('button.fc-info-close', { 'aria-label': 'Close', onClick: () => hud.deselect() }, svg(icon('close')));
  const head = h('div.fc-info-head', iconEl, h('div.fc-info-titles', kindEl, titleEl, subEl), closeBtn);
  const levelRow = h('div.fc-level');
  const grid = h('div.fc-info-grid');
  const svcRow = h('div.fc-svc');
  const foot = h('div.fc-info-foot');
  const el = h('div.fc-panel.fc-info', { role: 'dialog', 'aria-label': 'Selection' }, head, levelRow, grid, svcRow, foot);
  (hud.leftStack || hud.root).appendChild(el);
  hud.tooltip.attach(closeBtn, { icon: 'close', title: 'Close', key: 'Esc' });

  let current = null;
  const per = () => periodOf(world);

  function cell(k, v, { icon: ic, cls, small, bar, barColor, span } = {}) {
    return h('div', { class: 'fc-cell' + (span ? ' span2' : '') },
      h('div.fc-cell-k', ic ? svg(icon(ic)) : null, k),
      h('div', { class: 'fc-cell-v' + (cls ? ' ' + cls : '') }, h('span.val', v), small ? h('small', small) : null),
      bar != null ? h('div.fc-bar', { style: barColor ? { '--bar': barColor } : null }, h('i', { style: { width: `${Math.round(Math.max(0, Math.min(1, bar)) * 100)}%` } })) : null,
    );
  }
  const happyCls = (v) => (v >= 0.65 ? 'is-good' : v >= 0.4 ? 'is-warn' : 'is-bad');
  const happyColor = (v) => (v >= 0.65 ? '#6fe08c' : v >= 0.4 ? '#ffc247' : '#ff6b6b');
  const num = (v) => typeof v === 'number' && Number.isFinite(v);

  /** Normalise anything into a view model. */
  function describe(sel) {
    if (!sel) return null;
    if (sel.__view) return sel;
    let kind = sel.kind, ent = sel.entity || null;
    if (!ent) {
      if (kind && sel.id != null && !('type' in sel) && !('cells' in sel)) {
        if (kind === 'building') ent = (world.buildings.list || []).find((b) => b.id === sel.id) || null;
        else if (kind === 'road') ent = world.roads.segments.get(sel.id) || null;
        else if (kind === 'lot') ent = (world.zones.lots || []).find((l) => l.id === sel.id) || null;
        else if (kind === 'service') ent = ((world.services && world.services.list) || []).find((s) => s.id === sel.id) || null;
        else if (isArea(kind)) ent = areaOf(world, kind, sel.id);
        if (!ent) return { __view: true, kind, icon: 'target', title: `${kind[0].toUpperCase() + kind.slice(1)} #${sel.id}`, sub: 'Details unavailable', fields: [] };
      } else {
        ent = sel;
        if (!kind) kind = 'a' in ent && 'b' in ent ? 'road' : 'cells' in ent ? 'lot' : isServiceRecord(ent) ? 'service' : 'lotId' in ent || 'floors' in ent || 'residents' in ent ? 'building' : 'entity';
      }
    }
    if (kind === 'building' && isServiceRecord(ent)) kind = 'service';
    if (kind === 'building') return describeBuilding(ent);
    if (kind === 'service') return describeService(ent);
    if (kind === 'road') return describeRoad(ent);
    if (kind === 'lot') return describeLot(ent);
    if (kind === 'park') return describePark(ent);
    if (kind === 'farm') return describeFarm(ent);
    if (kind === 'wood') return describeWood(ent);
    if (kind === 'quarry') return describeQuarry(ent);
    return { __view: true, kind, icon: 'target', title: ent.name || ent.label || `${kind} #${ent.id ?? ''}`, sub: ent.desc || '', fields: [], entity: ent };
  }
  function isServiceRecord(b) {
    return !!b && (b.kind === 'service' || (num(b.radius) && num(b.capacity) && SERVICES[b.type]));
  }

  /** Service coverage at a point — only when the simulation exposes it. → { id: 0..1 } | null */
  function coverageAt(x, z) {
    const api = world.services && world.services.api;
    if (!api || typeof api.coverageAt !== 'function' || !num(x) || !num(z)) return null;
    try {
      const c = api.coverageAt(x, z);
      if (!c || typeof c !== 'object') return null;
      const out = {};
      for (const id of SERVICE_ORDER) if (num(c[id])) out[id] = c[id];
      return Object.keys(out).length ? out : null;
    } catch { return null; }
  }

  function describeBuilding(b) {
    const type = b.type, use = USES[type];
    const zoneLabel = (use && use.one) || b.typeLabel || b.name || type;
    const level = Math.max(1, Math.min(5, b.level || 1));
    const built = b.state !== 'construction';
    const happiness = num(b.happiness) ? b.happiness : null;
    const isRes = isHome(type), chip = use ? use.color : '#4fc3f7';
    const fields = [];
    const res = b.residents || 0, jobs = b.jobs || 0;
    if (isRes) fields.push({ k: 'Residents', v: fmtInt(res), icon: 'people', small: b.households ? `${fmtInt(b.households)} households` : num(b.capacity) ? `/ ${fmtInt(b.capacity)}` : null, bar: num(b.capacity) && b.capacity > 0 ? res / b.capacity : null, barColor: chip });
    else fields.push({ k: 'Jobs', v: fmtInt(jobs), icon: 'jobs', small: num(b.workers) ? `${fmtInt(b.workers)} filled` : null, bar: jobs && num(b.workers) ? b.workers / jobs : null, barColor: chip });
    if (happiness != null) fields.push({ k: 'Happiness', v: fmtPct(happiness), icon: 'happiness', cls: happyCls(happiness), bar: happiness, barColor: happyColor(happiness) });
    if (isRes && jobs) fields.push({ k: 'Jobs', v: fmtInt(jobs), icon: 'jobs' });
    if (!isRes && res) fields.push({ k: 'Residents', v: fmtInt(res), icon: 'people' });
    const floors = num(b.floors) ? b.floors : num(b.height) ? Math.max(1, Math.round(b.height / 3.2)) : null;
    if (floors != null) fields.push({ k: 'Floors', v: fmtInt(floors), icon: 'tower' });
    if (num(b.height)) fields.push({ k: 'Height', v: `${Math.round(b.height)}`, icon: 'ruler', small: 'm' });
    if (num(b.w) && num(b.d)) fields.push({ k: 'Footprint', v: `${Math.round(b.w)} × ${Math.round(b.d)}`, icon: 'grid', small: 'm' });
    if (num(b.landValue)) fields.push({ k: 'Land value', v: fmtPct(b.landValue), icon: 'landvalue', bar: b.landValue, barColor: '#ffd66b' });
    if (num(b.upkeep)) fields.push({ k: 'Upkeep', v: fmtMoney(-b.upkeep), icon: 'coin', cls: 'is-bad', small: `/ ${per()}` });
    if (num(b.taxes)) fields.push({ k: 'Taxes', v: fmtMoney(b.taxes), icon: 'taxes', cls: 'is-good', small: `/ ${per()}` });
    if (num(b.education)) fields.push({ k: 'Skilled crews', v: fmtPct(b.education), icon: 'guild', bar: b.education, barColor: '#ffa726' });
    const lacks = !built && b.owed && MATERIAL_IDS.find((m) => b.owed[m] > 0);
    if (lacks) fields.push({ k: `Waits for ${MATERIALS[lacks].name.toLowerCase()}`, v: fmtInt(Math.ceil(b.owed[lacks])), icon: MATERIALS[lacks].icon, cls: 'is-bad', small: 'loads' });
    if (!built) fields.push({ k: 'Construction', v: fmtPct(b.progress || 0), icon: 'crane', cls: 'is-warn', bar: b.progress || 0, barColor: '#ffc247', span: true });
    const district = districtName(b.x, b.z);
    return {
      __view: true, kind: 'building', entity: b,
      icon: use ? use.icon : 'tower', thumb: use ? type : null, chip,
      kindLabel: zoneLabel,
      lot: b.lotId != null ? (world.zones.lots || []).find((l) => l.id === b.lotId) || null : null,
      title: buildingName(b, zoneLabel),
      sub: (built ? `Level ${level}` : 'Under construction') + (district ? ` · ${district}` : '') + debugId(b.id != null ? `#${b.id}` : null, b.lotId != null ? `lot ${b.lotId}` : null),
      level, levelProgress: num(b.levelProgress) ? b.levelProgress : null, // no progress bar unless the simulation tracks it
      fields, services: coverageAt(b.x, b.z),
      focus: num(b.x) && num(b.z) ? { x: b.x, z: b.z, size: Math.max(b.w || 20, b.d || 20, b.height || 10) } : null,
    };
  }
  /** City service building (world.services.list record). */
  function describeService(s) {
    const id = s.type;
    const def = SERVICES[id] || {};
    const eff = num(s.efficiency) ? Math.max(0, Math.min(1, s.efficiency)) : null;
    const fields = [];
    if (eff != null) fields.push({ k: 'Efficiency', v: fmtPct(eff), icon: 'efficiency', cls: eff >= 0.85 ? 'is-good' : eff >= 0.6 ? 'is-warn' : 'is-bad', bar: eff, barColor: eff >= 0.85 ? '#6fe08c' : eff >= 0.6 ? '#ffc247' : '#ff6b6b' });
    fields.push({ k: 'Capacity', v: num(s.capacity) ? fmtInt(s.capacity) : '—', icon: id === 'hide' ? 'coin' : 'people', small: def.unit });
    fields.push({ k: 'Workers', v: num(s.workers) ? fmtInt(s.workers) : '—', icon: 'jobs', small: num(s.staff) ? `${fmtInt(s.staff)} present` : null });
    if (id === 'pub') fields.push({ k: 'Kitchen trade', v: fmtPct(s.siteFactor), icon: 'well', small: s.siteFactor < 1 ? 'Needs water' : 'Supplied' });
    if (id === 'hide') {
      const e = world.economy;
      const protectedGold = Math.min(Math.max(0, e.money), e.port?.storage || 0);
      fields.push({ k: 'All hides', v: fmtMoney(protectedGold), icon: 'hide', small: 'secured' });
    }
    if (s.radius) fields.push({ k: 'Range', v: num(s.radius) ? fmtInt(s.radius) : '—', icon: 'target', small: 'm' });
    if (num(s.upkeep)) fields.push({ k: 'Upkeep', v: fmtMoney(-s.upkeep), icon: 'coin', cls: 'is-bad', small: `/ ${per()}` });
    if (num(def.cost)) fields.push({ k: 'Build cost', v: fmtMoney(def.cost), icon: 'coin' });
    if (s.state && s.state !== 'built' && s.state !== 'active') fields.push({ k: 'Status', v: String(s.state), icon: 'crane', cls: 'is-warn', span: true });
    const district = districtName(s.x, s.z);
    return {
      __view: true, kind: 'service', entity: s, icon: def.icon || 'services', thumb: SERVICES[id] ? id : null, chip: def.color || '#4fc3f7', kindLabel: 'Port service',
      title: s.name || def.label || id, sub: `${def.label || id}${district ? ` · ${district}` : ''}${debugId(s.id != null ? `#${s.id}` : null)}`,
      fields, focus: num(s.x) && num(s.z) ? { x: s.x, z: s.z, size: Math.max(s.w || 30, s.d || 30, s.height || 10) } : null,
    };
  }

  function describeRoad(s) {
    const t = ROAD_TYPES[s.type] || {};
    const len = num(s.length) ? s.length : s.points ? polyLength(s.points) : 0;
    const lanes = (s.lanes && s.lanes.length) || t.lanes;
    const speed = s.speed || t.speed;
    const traffic = num(s.traffic) ? Math.max(0, Math.min(1, s.traffic)) : null;
    const fields = [
      { k: 'Length', v: `${Math.round(len)}`, small: 'm', icon: 'ruler' },
      { k: 'Lanes', v: lanes != null ? `${lanes}` : '—', icon: 'traffic', small: speed ? `${speed} km/h` : null },
      { k: 'Width', v: num(s.width) || t.width ? `${Math.round(s.width || t.width)}` : '—', small: 'm', icon: 'avenue' },
    ];
    if (traffic != null) fields.push({ k: 'Traffic', v: fmtPct(traffic), icon: 'traffic', cls: traffic > 0.7 ? 'is-bad' : traffic > 0.4 ? 'is-warn' : 'is-good', bar: traffic, barColor: traffic > 0.7 ? '#ff6b6b' : traffic > 0.4 ? '#ffc247' : '#6fe08c' });
    else if (t.capacity) fields.push({ k: 'Capacity', v: fmtInt(t.capacity), icon: 'traffic', small: 'veh/h' });
    const conn = connections(s);
    if (conn != null) fields.push({ k: 'Junctions', v: `${conn.a} · ${conn.b}`, icon: 'crossroads', small: 'roads per end' });
    if (t.cost) fields.push({ k: 'Build cost', v: fmtMoney(t.cost * len), icon: 'coin', small: `${fmtMoney(t.cost)}/m`, span: conn == null });
    const p = s.points && s.points.length ? s.points[Math.floor(s.points.length / 2)] : null;
    const district = p ? districtName(p.x, p.z) : null;
    return {
      __view: true, kind: 'road', entity: s, icon: t.icon || 'road', thumb: ROAD_TYPES[s.type] ? s.type : null, chip: t.color || '#9fb3c8',
      kindLabel: t.kind || 'Road', title: streetName(s),
      sub: `${t.label || s.type || 'Road'}${district ? ` · ${district}` : ''}${debugId(s.id, s.a != null ? `${s.a} → ${s.b}` : null)}`,
      fields, focus: p ? { x: p.x, z: p.z, size: Math.max(40, len) } : null,
    };
  }
  function connections(s) {
    const nodes = world.roads && world.roads.nodes;
    if (!nodes || typeof nodes.get !== 'function') return null;
    const a = nodes.get(s.a), b = nodes.get(s.b);
    if (!a || !b || !Array.isArray(a.segments) || !Array.isArray(b.segments)) return null;
    return { a: Math.max(0, a.segments.length - 1), b: Math.max(0, b.segments.length - 1) };
  }
  function polyLength(pts) {
    let l = 0;
    for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    return l;
  }

  function describePark(p) {
    const def = PARK_STYLES[p.style], api = world.parks.api, chip = '#' + def.color.toString(16).padStart(6, '0'), charm = api.amenityAt(p.x, p.z);
    const things = (world.parks.decor || []).filter((d) => d.park === p.id).length, district = districtName(p.x, p.z);
    return {
      __view: true, kind: 'park', entity: p, icon: def.icon, thumb: 'park:' + p.style, chip, kindLabel: 'Park', title: p.name,
      sub: `${def.name}${district ? ` · ${district}` : ''}${debugId(`#${p.id}`)}`,
      fields: [
        { k: 'Size', v: fmtInt(p.area), small: 'm²', icon: 'ruler' },
        { k: 'Charm', v: fmtPct(charm), icon: 'happiness', cls: happyCls(charm), bar: charm, barColor: chip },
        { k: 'Upkeep', v: fmtMoney(-p.upkeep), icon: 'coin', cls: 'is-bad', small: `/ ${per()}` },
        { k: 'Your additions', v: fmtInt(things), icon: 'decor' },
      ],
      focus: { x: p.x, z: p.z, size: Math.max(30, Math.sqrt(p.area)) },
    };
  }

  function describeFarm(f) {
    const def = FARM_USES[f.use], api = world.farms.api, e = world.economy, chip = '#' + def.color.toString(16).padStart(6, '0'), district = districtName(f.x, f.z), hands = Math.round(f.hands * (e.jobFill || 0));
    const y = api.yieldOf(f) / Math.max(1e-6, f.soil), full = api.harvest(f.use, f.area, f.soil), sells = e.farms && e.farms.leaf > 0 ? e.farms.sold / (e.farms.leaf * FARM_USES.tobacco.earns) : RAW_LEAF, now = f.reached ? full * y * (e.jobFill || 0) : 0, crops = f.use === 'crops';
    return {
      __view: true, kind: 'farm', entity: f, icon: def.icon, thumb: 'farm:' + f.use, chip, kindLabel: 'Field', title: f.name,
      sub: `${def.name}${!f.reached ? ' · no street reaches it' : f.ripe < 1 ? ' · growing' : ''}${district ? ` · ${district}` : ''}${debugId(`#${f.id}`)}`,
      fields: [
        crops ? { k: 'Feeds', v: fmtInt(now), small: `of ${fmtInt(full)}`, icon: 'granary', cls: now > full * 0.7 ? 'is-good' : 'is-warn' }
          : { k: 'Sells for', v: fmtMoney(now * sells), small: `of ${fmtMoney(full)}`, icon: 'coin', cls: now * sells > full * 0.6 ? 'is-good' : 'is-warn' },
        { k: 'Size', v: fmtInt(f.area), small: 'm²', icon: 'ruler' },
        { k: 'Soil', v: fmtPct(f.soil), icon: 'garden', bar: f.soil, barColor: '#cfa521', cls: f.soil >= 0.6 ? 'is-good' : f.soil >= 0.4 ? '' : 'is-warn' },
        { k: 'Worn out', v: fmtPct(f.worn), icon: 'refresh', bar: f.worn, barColor: '#c0613a', cls: f.worn >= 0.6 ? 'is-bad' : f.worn >= 0.3 ? 'is-warn' : 'is-good' },
        { k: 'Hands', v: f.reached ? fmtInt(hands) : '0', small: `/ ${fmtInt(f.hands)}`, icon: 'jobs', bar: f.reached ? hands / f.hands : 0, barColor: chip },
        f.ripe < 1 ? { k: 'Grown', v: fmtPct(f.ripe), icon: 'crops', bar: f.ripe, barColor: '#8fd95a' } : { k: 'Upkeep', v: fmtMoney(f.reached ? -f.upkeep : 0), icon: 'coin', cls: 'is-bad', small: `/ ${per()}` },
      ],
      focus: { x: f.x, z: f.z, size: Math.max(40, Math.sqrt(f.area)) },
    };
  }

  /** What a crew brings in now, after sawing or shipping: loads, or florins. */
  function brings(area, api, earns) {
    const e = world.economy, m = e.materials, shipped = 0.5 + 0.5 * ((e.needs && e.needs.cargo) || 0);
    return api.givesNow(area) * (e.jobFill || 0) * (earns ? shipped : 1) * (earns || !m ? 1 : 0.6 + 0.4 * m.sawn);
  }
  const workCrew = (area, api, chip) => { const wants = Math.round(api.wants(area)), hands = Math.round(wants * (world.economy.jobFill || 0)); return { k: 'Hands', v: fmtInt(hands), small: `/ ${fmtInt(wants)}`, icon: 'jobs', bar: wants ? hands / wants : 0, barColor: chip }; };
  const workSub = (area, def, more) => { const district = districtName(area.x, area.z); return `${def.name}${!area.reached ? ' · no street comes near it' : more ? ` · ${more}` : ''}${district ? ` · ${district}` : ''}${debugId(`#${area.id}`)}`; };
  const amount = (v, earns) => (earns ? { v: fmtMoney(v), small: `/ ${per()}`, icon: 'coin' } : { v: fmtInt(v), small: `loads / ${per()}` });

  function describeWood(w) {
    const def = WOOD_USES[w.use], api = world.woods.api, chip = '#' + def.color.toString(16).padStart(6, '0'), earns = w.use === 'dyewood', now = brings(w, api, earns), full = world.economy.stock && !earns && world.economy.materials && world.economy.stock.timber >= world.economy.materials.room;
    return {
      __view: true, kind: 'wood', entity: w, icon: def.icon, thumb: 'wood:' + w.use, chip, kindLabel: 'Woods', title: w.name,
      sub: workSub(w, def, w.stand === 0 ? 'bare' : full ? 'the yard is full' : w.spare && w.stand < SPARED + 0.1 ? 'taking what grows back' : ''),
      fields: [
        { k: earns ? 'Sells for' : 'Brings in', ...amount(now, earns), icon: earns ? 'coin' : 'timber', cls: now > 0 ? 'is-good' : 'is-warn' },
        { k: 'Size', v: fmtInt(w.area), small: 'm²', icon: 'ruler' },
        { k: 'Still standing', v: fmtPct(w.stand), icon: 'grove', bar: w.stand, barColor: '#4f8a3c', cls: w.stand >= 0.6 ? 'is-good' : w.stand >= SPARED * 0.8 ? '' : w.stand >= 0.15 ? 'is-warn' : 'is-bad' },
        { k: 'Will go on giving', ...amount(w.spare ? api.lasting(w.use, w.area, w.thick) : 0, earns), icon: 'refresh', cls: w.spare ? '' : 'is-bad' },
        workCrew(w, api, chip),
        { k: 'Upkeep', v: fmtMoney(w.reached ? -w.upkeep : 0), icon: 'coin', cls: 'is-bad', small: `/ ${per()}` },
      ],
      focus: { x: w.x, z: w.z, size: Math.max(50, Math.sqrt(w.area)) },
    };
  }

  function describeQuarry(q) {
    const def = QUARRY_USES[q.use], api = world.quarries.api, chip = '#' + def.color.toString(16).padStart(6, '0'), earns = q.use === 'ore', now = brings(q, api, earns), quality = earns ? q.ore : q.rock;
    return {
      __view: true, kind: 'quarry', entity: q, icon: def.icon, thumb: 'quarry:' + q.use, chip, kindLabel: 'Quarry', title: q.name,
      sub: workSub(q, def, earns && q.vein === 0 ? 'worked out' : ''),
      fields: [
        { k: earns ? 'Sells for' : 'Brings in', ...amount(now, earns), icon: earns ? 'coin' : 'stone', cls: now > 0 ? 'is-good' : 'is-warn' },
        { k: 'Size', v: fmtInt(q.area), small: 'm²', icon: 'ruler' },
        { k: earns ? 'Copper in the rock' : 'Good rock', v: fmtPct(quality), icon: def.icon, bar: quality, barColor: chip },
        ...(q.ore >= 0.25 ? [{ k: 'Copper left', v: fmtPct(q.vein), icon: 'ore', bar: q.vein, barColor: '#4f9e86', cls: q.vein >= 0.5 ? 'is-good' : q.vein >= 0.2 ? '' : 'is-warn' }] : []),
        workCrew(q, api, chip),
        { k: 'Upkeep', v: fmtMoney(q.reached ? -q.upkeep : 0), icon: 'coin', cls: 'is-bad', small: `/ ${per()}` },
      ],
      focus: { x: q.x, z: q.z, size: Math.max(50, Math.sqrt(q.area)) },
    };
  }

  function describeLot(l) {
    const type = l.type, use = USES[type] || USES.cottage;
    const fields = [
      { k: 'Zone', v: ZONES[use.zone].name, icon: ZONES[use.zone].icon },
      { k: 'Size', v: num(l.w) && num(l.d) ? `${Math.round(l.w)} × ${Math.round(l.d)}` : '—', small: 'm', icon: 'ruler' },
      { k: 'Cells', v: fmtInt(l.cells ? l.cells.length : 0), icon: 'grid' },
      { k: 'Status', v: l.buildingId != null ? 'Occupied' : 'Vacant', icon: 'crane', cls: l.buildingId != null ? 'is-good' : 'is-warn' },
    ];
    const road = l.roadSegmentId != null && world.roads.segments.get(l.roadSegmentId);
    if (road) fields.push({ k: 'Frontage', v: streetName(road), icon: 'road', small: (ROAD_TYPES[road.type] || {}).label || road.type || 'Road', span: true });
    const district = districtName(l.x, l.z);
    return {
      __view: true, kind: 'lot', entity: l, icon: 'zone', thumb: use.id, chip: use.color, kindLabel: 'Zoned plot', lot: l,
      title: use.name,
      sub: `${road ? streetName(road) : 'No road access'}${district ? ` · ${district}` : ''}${debugId(l.id != null ? `lot ${l.id}` : null, l.roadSegmentId != null ? `road ${l.roadSegmentId}` : null)}`,
      fields, services: coverageAt(l.x, l.z), focus: num(l.x) && num(l.z) ? { x: l.x, z: l.z, size: Math.max(l.w || 16, l.d || 16) * 2 } : null,
    };
  }

  function renderServices(cov) {
    clear(svcRow);
    if (!cov) { svcRow.classList.remove('is-on'); return; }
    const ids = SERVICE_ORDER.filter((id) => id in cov);
    const served = ids.filter((id) => cov[id] >= 0.5).length;
    svcRow.appendChild(h('div.fc-svc-head', h('span', 'Services'), h('b', { class: served === ids.length ? 'is-good' : served >= ids.length / 2 ? 'is-warn' : 'is-bad' }, `${served} / ${ids.length} covered`)));
    const chips = h('div.fc-svc-chips');
    for (const id of ids) {
      const def = SERVICES[id];
      const v = cov[id];
      const state = v >= 0.5 ? 'good' : v >= 0.2 ? 'warn' : 'bad';
      const c = h('div', { class: `fc-svc-chip is-${state}`, style: { '--chip': def.color } }, svg(icon(def.icon)), h('i.dot'));
      hud.tooltip.attach(c, () => ({ icon: def.icon, color: def.color, title: def.label, desc: v >= 0.5 ? 'Within range of a working facility.' : v >= 0.2 ? 'Weak coverage — the nearest facility is far or overloaded.' : 'No coverage here. Build one nearby.', rows: [{ k: 'Coverage', v: fmtPct(v), cls: v >= 0.5 ? 'free' : v >= 0.2 ? '' : 'upkeep' }], progress: v }));
      chips.appendChild(c);
    }
    svcRow.appendChild(chips);
    svcRow.classList.add('is-on');
  }

  /** The same ground for the zone's other purpose. */
  function changeUse(lot, use) {
    const paint = () => world.zones.api.paint(lot.cells, use.id);
    if (world.history) world.history.run(`Change to ${use.name.toLowerCase()}`, paint); else paint();
  }

  function render(v) {
    current = v;
    el.style.setProperty('--chip', v.chip || '#4fc3f7');
    const pic = v.thumb ? thumb(v.thumb) : null;
    iconEl.classList.toggle('has-thumb', !!pic);
    iconEl.innerHTML = pic || `<span class="fc-icon">${icon(v.icon || 'target')}</span>`;
    clear(kindEl);
    if (v.chip) kindEl.appendChild(h('i.fc-chip', { style: { '--chip': v.chip } }));
    kindEl.appendChild(h('span.txt', v.kindLabel || v.kind || ''));
    setText(titleEl, v.title || '');
    setText(subEl, v.sub || '');
    clear(levelRow);
    if (v.level != null) {
      const stars = h('div.fc-stars');
      for (let i = 1; i <= 5; i++) stars.appendChild(svg(icon(i <= v.level ? 'star' : 'starOutline'), i <= v.level ? 'is-on' : ''));
      levelRow.append(h('span.fc-level-label', `Level ${v.level}`), stars);
      if (v.levelProgress != null) levelRow.append(h('div.fc-level-progress', h('i', { style: { width: `${Math.round(Math.max(0, Math.min(1, v.levelProgress)) * 100)}%` } })), h('span.fc-level-pct', v.level >= 5 ? 'MAX' : fmtPct(v.levelProgress)));
      else levelRow.append(h('span.fc-level-pct.is-muted', v.level >= 5 ? 'MAX' : 'of 5'));
      levelRow.style.display = '';
    } else levelRow.style.display = 'none';
    clear(grid);
    const fields = v.fields || [];
    const trailing = fields.length % 2 === 1 && !fields[fields.length - 1].span; // odd count → last cell spans the row
    fields.forEach((f, i) => grid.appendChild(cell(f.k, f.v, trailing && i === fields.length - 1 ? { ...f, span: true } : f)));
    grid.style.display = fields.length ? '' : 'none';
    renderServices(v.services || null);
    clear(foot);
    if (v.focus) {
      const b = h('button.fc-btn', { onClick: () => hud.focusOn(v.focus) }, svg(icon('camera')), 'Focus');
      hud.tooltip.attach(b, { icon: 'camera', title: 'Focus camera', desc: 'Fly the camera to this entity.' });
      foot.appendChild(b);
    }
    if (v.kind === 'park') {
      const change = (label, fn) => (world.history ? world.history.run(label, fn) : fn());
      const api = world.parks.api, p = v.entity, act = (label, ic, title, desc, fn, to = foot) => { const b = h('button.fc-btn', { 'aria-label': title, onClick: () => { fn(); refresh(); } }, svg(icon(ic)), label); hud.tooltip.attach(b, { icon: ic, title, desc }); to.appendChild(b); };
      act('Shuffle', 'refresh', 'Another layout', 'Draw the paths, trees and beds again. Free, and your own additions stay.', () => change('Park layout', () => api.restyle(p.id)));
      act('Decorate', 'decor', 'Decorate', 'Stand palms, benches, stalls or cannon in it.', () => hud.selectTool('decor', { type: 'bench' }));
      const styles = h('div.fc-info-change', h('span', 'Change to'));
      foot.appendChild(styles);
      for (const id of PARK_IDS) if (id !== p.style) {
        const d = PARK_STYLES[id], cost = api.changeCost(p, id);
        act(d.name.split(' ').pop(), d.icon, `Make it a ${d.name}`, `${d.description} ${cost ? 'Costs ' + fmtMoney(cost) + '.' : 'Free.'}`, () => change(`${p.name} as a ${d.name.toLowerCase()}`, () => api.restyle(p.id, id)), styles);
      }
    }
    if (v.kind === 'building' || isArea(v.kind) || v.kind === 'road' || v.kind === 'lot' || v.kind === 'service') {
      const b = h('button.fc-btn.danger', { onClick: () => hud.selectTool('bulldoze', { target: { kind: v.kind, id: v.entity && v.entity.id } }) }, svg(icon('bulldoze')), 'Demolish');
      hud.tooltip.attach(b, { icon: 'bulldoze', title: 'Demolish', key: '6', desc: 'Select this for demolition and recover half the cost.' });
      foot.appendChild(b);
    }
    if (v.kind === 'farm') {
      const f = v.entity, next = FARM_USES[otherCrop(f.use)], cost = world.farms.api.changeCost(f, next.id), sow = () => world.farms.api.sow(f.id, next.id);
      const b = h('button.fc-btn', { 'aria-label': `Change to ${next.name}`, onClick: () => { if (world.history) world.history.run(`${f.name}: ${next.name.toLowerCase()}`, sow); else sow(); refresh(); } }, svg(icon(next.icon)), next.name);
      hud.tooltip.attach(b, () => ({ icon: next.icon, title: `Change to ${next.name}`, desc: `${next.description} The new crop takes five days to grow, longer if hands are short. ${cost ? `Costs ${fmtMoney(cost)}.` : 'Free.'}`, rows: farmRows(next.id, world.economy) }));
      foot.appendChild(h('div.fc-info-change', h('span', 'Change to'), b));
    }
    if (v.kind === 'wood' || v.kind === 'quarry') {
      const a = v.entity, wood = v.kind === 'wood', api = wood ? world.woods.api : world.quarries.api, change = (label, fn) => { if (world.history) world.history.run(label, fn); else fn(); refresh(); };
      if (wood) {
        const b = h('button.fc-btn', { 'aria-label': a.spare ? 'Fell everything' : 'Leave some standing', 'aria-pressed': String(!a.spare), onClick: () => change(`${a.name}: ${a.spare ? 'fell it all' : 'leave some'}`, () => api.setSpare(a.id, !a.spare)) }, svg(icon(a.spare ? 'mallet' : 'grove')), a.spare ? 'Fell all' : 'Leave some');
        hud.tooltip.attach(b, () => (a.spare ? { icon: 'mallet', title: 'Fell everything', desc: 'The crew stops when four trees in ten are left, so that the woods grow back. Have them take those too, and it gives more for some weeks and then nothing ever again. The ground is free for fields and houses after that.' }
          : { icon: 'grove', title: 'Leave some standing', desc: 'Stop when four trees in ten are left, and live on what grows back.' }));
        foot.appendChild(b);
      }
      const next = wood ? WOOD_USES[otherWood(a.use)] : QUARRY_USES[otherQuarry(a.use)], cost = api.changeCost(a, next.id);
      if (wood || api.canChange(a, next.id)) {
        const b = h('button.fc-btn', { 'aria-label': `Change to ${next.name}`, onClick: () => change(`${a.name}: ${next.name.toLowerCase()}`, () => api.sow(a.id, next.id)) }, svg(icon(next.icon)), next.name);
        hud.tooltip.attach(b, () => ({ icon: next.icon, title: `Change to ${next.name}`, desc: `${next.description} ${cost ? `Costs ${fmtMoney(cost)}.` : 'Free.'}`, rows: workRows(next.id, world.economy) }));
        foot.appendChild(h('div.fc-info-change', h('span', 'Change to'), b));
      }
    }
    if (v.lot && otherUse(v.lot.type)) {
      const next = USES[otherUse(v.lot.type)], standing = v.kind === 'building';
      const b = h('button.fc-btn', { 'aria-label': `Change to ${next.name}`, onClick: () => { changeUse(v.lot, next); refresh(); } }, svg(icon(next.icon)), next.name);
      hud.tooltip.attach(b, () => ({ icon: next.icon, color: next.color, title: `Change to ${next.name}`, desc: `${next.description}${standing ? ' The house stays, but is empty until it has been rebuilt inside.' : ''}`, rows: useRows(next.id, world.economy) }));
      foot.appendChild(h('div.fc-info-change', h('span', 'Change to'), b));
    }
    foot.style.display = foot.childElementCount ? '' : 'none';
    el.classList.add('is-open');
  }

  function show(sel) {
    const v = describe(sel);
    if (!v) return hide();
    render(v);
  }
  function hide() {
    current = null;
    el.classList.remove('is-open');
  }
  /** Re-read the live entity (called on sim ticks while open). */
  function refresh() {
    if (!current || !current.entity) return;
    const lot = current.kind === 'lot' && world.zones.lots.find((l) => l.id === current.entity.id);     // plots are made anew when a zone is painted
    const v = describe({ kind: current.kind, entity: lot || current.entity });
    if (v) render(v);
  }

  return { el, show, hide, refresh, describe, get isOpen() { return el.classList.contains('is-open'); }, get current() { return current; } };
}
