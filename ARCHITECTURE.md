# Pirate Cities: architecture and module contract

A browser-based port builder in **Three.js (r185) + Vite**, plain ES modules (no TypeScript).
Read this before touching code: it says who owns what, and what modules may count on.

## 1. Layout

```
src/main.js, src/core/**                       start-up, Engine, Config, World, Input, CameraController, AssetLoader, History, Save, TownStore, DebugAPI
src/shared/**                                  helpers and the catalogues several modules read (uses, parks, fields, works, prices)
src/modules/<name>/**                          one module each. Modules talk through `world.*.api` and events, never through each other's files
src/demo/**                                    the demo port: site.js finds the place, DemoCity.js lays it out
public/assets/**                               CC0 pictures and models. CREDITS.md lists every one and what it is for; nothing unused stays
tools/**                                       tests (*.test.mjs) and checks in a real browser (shot.mjs, check.mjs, playtest.mjs)
```

Modules (init order): `terrain → environment → roads → zoning → buildings → props → parks → farms → works → traffic → effects → simulation → harbour → tools → saves → ui → rewards → audio`, then `demo` or the saved town.

## 2. Module interface

```js
export const name = 'roads';
export async function init(ctx) { ... }      // may await asset loads; keep under ~3 s
export function update(dt, elapsed) { ... }  // per frame; dt seconds (clamped ≤ 0.1)
export function dispose() { ... }            // optional
```

`ctx` = `{ engine, renderer, scene, camera, world, events, assets, input, cameraController, config, modules, moduleStatus, uiRoot }`.

A module that throws at import/init is isolated (recorded in `window.__game.moduleStatus`) — the rest of the game keeps running. Never leave the file in a syntactically broken state for long; other builders' screenshots share the dev server.

## 3. World, units, conventions

- **Units are metres. +Y up. Ground is the XZ plane. North = −Z. Yaw = rotation about +Y.** Map spans `[-world.half, +world.half]` on X and Z (`world.size` = 2048 by default).
- Zoning grid cell = `world.cellSize` = 8 m (Cities: Skylines grid). `world.toCell(x,z)` / `world.cellCenter(cx,cz)`.
- **Determinism:** all procedural generation uses `makeRng(seed)` from `src/shared/random.js` (`world.rng`, or `world.rng.fork(salt)`), never `Math.random()`. Screenshots must be reproducible for a given `?seed`.
- `world.time.hour` ∈ [0,24). `world.env.nightFactor` ∈ [0,1] (0 day, 1 night) — use it to switch on lights. `world.env.sunDirection` is the direction light *travels* (points down).
- Materials: PBR (`MeshStandardMaterial` / `MeshPhysicalMaterial`), correct `colorSpace` (albedo/emissive sRGB, everything else linear), `RepeatWrapping`, anisotropy = `engine.maxAnisotropy`. No `MeshBasicMaterial` for world geometry except unlit emissive glow.
- **Shadows:** every lit material must be passed through `engine.registerMaterial(mat)` (or `engine.registerObject(obj)`) *before first render* so cascaded shadow maps work. Set `castShadow` / `receiveShadow` explicitly.
  Bias and softness are derived **per cascade** from that cascade's texel footprint, not set globally: `shadow.normalBias` ≈ 1.9 texels, `shadow.bias` a small *world* offset, `shadow.radius` a constant **0.5 m penumbra**. Tune with `engine.setShadowTuning({ penumbra, normalBiasTexels, depthBias, depthBiasPerTexel, maxNormalBias, minRadius, maxRadius })` — all in metres/texels, applied to every cascade. Note r185 maps `PCFShadowMap` to a Vogel-disk PCF (soft, `shadow.radius` widens it); **`PCFSoftShadowMap` is deprecated and silently degrades to one hard tap** — do not set it.
  Never set `scene.overrideMaterial` around a `renderer.render()`: `WebGLShadowMap` picks its depth material from it, so alpha-cut foliage casts solid cards and every cascade is re-rendered. **`Object3D.onBeforeShadow` cannot swap in a cheaper caster in r185** — `WebGLShadowMap.renderObject` reads `objects.update(object)` into a local *before* calling the callback, so a `geometry` swap there is ignored. Use a separate shadow-only mesh instead (`colorWrite:false, depthWrite:false`, sharing the original's `instanceMatrix` for an `InstancedMesh`).
  `shadowTuning.maxNormalBias` is a hard cap in **metres** (0.9). The normal offset is what kills acne, but it also lifts the receiver sample off the ground: above ~1 m nothing car-sized casts a visible shadow in the far cascades, so raise it only with a screenshot to justify it.
- **Layers:** `engine.LAYER_NO_AO` (=1) — put particles/billboards/transparent effects here so the GTAO pre-pass skips them (that pre-pass uses `scene.overrideMaterial`, so it cannot alpha-test; core also sets `material.allowOverride = false` on any mesh whose geometry has no `normal` attribute, which would otherwise write a zero normal and blacken the AO under it). `engine.LAYER_REFLECTED` (=3) — enable on large static geometry (terrain, roads, buildings) so it appears in planar water reflections.
- **Global material hooks:** `engine.addMaterialHook((shader, material) => {...})` patches every lit material (existing + future). Shared uniforms live in `engine.globalUniforms` (`uSunModulation` + `uSunModulationXf` for cloud shadows via `engine.setSunModulation(tex, xf)`, `uFogHeight` via `engine.setFogHeight(y0, H)`, `uWetness`, `uTime`). Only the environment module registers hooks that touch lighting/fog; other modules read the uniforms.
  **A standard material has no `vUv`.** three.js only emits `varying vec2 vUv` for materials that use a UV-sampled map, and `USE_UV` is never defined for `MeshStandardMaterial` by itself — so an `#ifdef USE_UV` block in a hook is dead code that compiles silently and never runs. Sample world space, or set `material.defines.USE_UV = ''` on your own material (defines are part of the program cache key, so that is safe).
  **Ordering is contractual:** for one material the order is (1) the material's own `onBeforeCompile`, (2) the CSM patch, (3) global hooks in registration order. So a hook may rely on a chunk another module replaced wholesale, and a material that declares a uniform itself wins over a hook that would declare the same one — a hook must feature-detect (`if (!shader.fragmentShader.includes('uniform float uWetness'))`) before declaring. Adding or removing a hook bumps `engine._hookVersion`, which is part of every registered material's program cache key, so hooks really reach materials three.js already compiled.
- **Post-processing:** `engine.post` = `{ render, gtao, bloom, smaa, output, renderTarget, sceneDepth(), sceneDepthTexture(), insertAfterRender(pass), insertBeforeOutput(pass), addPass(pass, index), removePass(pass) }`.
  **Use `post.sceneDepthTexture()`.** It is a resolved R32F copy of this frame's scene depth — `texture2D(t, uv).x` returns exactly what the DepthTexture would — and it is correct in EVERY pass regardless of buffer parity, is never another pass's render target (so it can never form a feedback loop), and costs nothing until the first module asks for it. `post.sceneDepth()` (the composer's `readBuffer.depthTexture`) is only valid while no pass has swapped since the RenderPass; `post.depthTexture` is renderTarget1's attachment and is kept for compatibility only. EffectComposer's two buffers own *separate* depth attachments and sharing one is not possible in r185 (`deallocateRenderTarget` disposes it).
  The **GTAO pass does not swap**: the engine composites the AO in place onto the read buffer, so a pass inserted after it still sees valid depth. Its radius is **screen-space** (~17 drawing-buffer pixels — ≈0.8 m of contact occlusion at street level, tens of metres from the air; `thickness` 1.6 m stops anything further away from occluding at all) and it fades out over `engine.aoFade` (a `Vector2` of view depth in metres, default 400 → 1200) because the depth buffer quantises to whole metres past ~1 km.
- **Image-based light (the specular budget):** three drives both halves of the IBL off one number — `WebGLRenderer` overwrites the `envMapIntensity` uniform with `scene.environmentIntensity` for every standard/physical material whose own `envMap` is `null`, so ambient fill and reflections move together *and every `envMapIntensity` a module authors is discarded*. Core splits them: `engine.setEnvironment(tex, intensity)` binds the probe at **full strength** for the specular lobe (`scene.environmentIntensity = max(1, intensity)`) and re-applies the requested `intensity` to the diffuse half only, in the shader (`globalUniforms.uIblDiffuse`). Each material's authored `envMapIntensity` is restored as its own specular gain, capped at `engine.envSpecMax` (2.2). So: **`material.envMapIntensity` works again and means "×sky"**, ambient fill is exactly what environment asked for, and no module needs to divide by `scene.environmentIntensity` any more (`engine.envRequested` is the diffuse level if you need it). A material that sets its OWN `envMap` is left alone.
- `engine.setSkyRadiance(up, horizon, down)` publishes the sky's three radiances as `globalUniforms.uSkyUpRad / uSkyHzRad / uSkyDnRad` for modules that fake a local probe (environment writes them; everyone else reads).
- **Lights:** `engine.registerLight(light, priority)` books a light against the shared `engine.quality.lightBudget` (8/16/32/48 by quality) and warns once if the total is exceeded. Nothing is culled for you. **Never toggle `light.visible` or add/remove lights at runtime** — three re-derives `NUM_POINT_LIGHTS` and recompiles every registered material (measured: 60 → 9.5 fps). Allocate the pool in `init()` and idle unused lights at `intensity = 0`.
- **Quality knobs:** `engine.quality` = `{ name, pixelRatio, shadowMapSize, cascades, shadowDistance, gtao, bloom, smaa, anisotropy, drawDistance, density (vegetation/scatter), propDensity (street furniture only), particles, reflections, textureSize, lightBudget }`.
- If your material has its own `onBeforeCompile`, set `material.customProgramCacheKey = () => 'mymodule-v1'` BEFORE `engine.registerMaterial` so distinct programs stay distinct.
- Custom shaders: `ShaderMaterial` with `lights: true` and the standard `#include <lights_fragment_begin>` chunks is CSM-compatible; pure unlit shaders are fine for sky/effects. Prefer `onBeforeCompile` patches of `MeshStandardMaterial` (e.g. wind sway, splat maps) — `registerMaterial` preserves your `onBeforeCompile`.
- Performance budget @1080p, quality=high, on Apple Silicon, on the densest scene, `?showcase=buildings`: **≥ 50 fps, ≤ 2500 draw calls, ≤ 8 M triangles** as reported by `__game.stats()` — these numbers are ACCUMULATED over all passes of a frame (4 shadow cascades + GTAO pre-pass + water reflection + main pass). Use `InstancedMesh`/`BatchedMesh`, merged geometry, LOD, frustum culling. Scale detail with `engine.quality` (`density`, `drawDistance`, `textureSize`, `particles`).

## 4. World contract (who writes what)

| `world.…` | written by | contents |
|---|---|---|
| `time` | simulation | `hour, minute, day, weekday (0=Mon), month, year, totalDays, speed (step 0-3 → multipliers [0,1,4,8] in simulation.api.speedMultipliers), paused, secondsPerHour` — simulation advances the clock every frame and emits `time:tick`, `sim:tick` once per game minute |
| `terrain` | terrain | `ready, size, waterLevel, getHeight(x,z), getNormal(x,z,out), isWater(x,z), raycast(ray,outVec3)→bool, api:{ heightmap, biome(x,z), flatten(cx,cz,w,d,y)? }` — emit `terrain:ready` |
| `roads` | roads | `version, nodes:Map, segments:Map, api` (see §5) — emit `roads:changed` after every mutation |
| `land` | core | the register of who holds which ground (`src/core/LandRegister.js`, see §5a) |
| `coast` | core | how far any spot is from water a boat can reach (`src/core/Coast.js`): `distance(x,z)`, `isQuay(x,z)` |
| `history` | core | undo and redo (`src/core/History.js`, see §5c) |
| `saves` | core / saves | the town as text and back (`src/core/Save.js`, see §5g); `api:{ now, copy, file, leave, again, state }` keeps it for the player |
| `zones` | zoning | `version, lots:[], api` (see §5) — emit `zones:changed` |
| `buildings` | buildings | `version, list:[], api` (see §5) — emit `building:added / building:removed / building:levelup` |
| `parks` | parks | `version, list, decor, api` (see §5a) — emit `parks:changed { type, entity, version }` |
| `farms` | farms | `version, list, api` (see §5a) — emit `farms:changed { type, entity, version }` |
| `woods`, `quarries` | works | `version, list, api` (see §5a) — emit `woods:changed`, `quarries:changed { type, entity, version }` |
| `landing` | core | where the settlers came ashore, `{ x, z, name }`; null in the demo port (see §5b) |
| `harbour` | harbour | `api:{ boxOf(id), ships(), moorings, jetties }` — the hulls of `economy.trade.ships`, where they lie, and the jetties by the warehouses (see §5f) |
| `props` | props | `api:{ refresh(), placeSet(owner, items), removeSet(owner), find(kind) }` — `placeSet` replaces everything one owner has standing about, at once and without a re-scatter (parks, yards, jetties, decorations; `items`: `{kind, x, z, yaw?, y?, s?}`); it survives `refresh()` |
| `traffic` | traffic | `api:{ setDensity(f) }, vehicles, pedestrians` |
| `services` | simulation | `{ api, list, types, version }` (World seeds `list: []`, `version: 0` so readers never see `undefined`) — `api.place(type,x,z)`, `coverageAt(x,z)`, `setInfoView(view)`; records `{ id, type, name, x, y, z, yaw, w, d, height, radius, capacity, upkeep, workers, state, siteFactor, efficiency, plot:{ poly, front, back, cols, depth, w, d } }`; `api.canPlace(type,x,z,opts)` → `{ ok, reason, site, clears }`; events `service:added`, `service:removed`, `services:changed`. Service buildings are rendered by simulation (visuals.js) |
| `rewards` | rewards | `api:{ calm, show(what, about) }` — makes success visible and heard at one stroke. `rewards/index.js` decides what a moment is worth, `plan.js` lists what flies, `effects/Bursts.js` draws it, `ui/cheer.js` has the coins on their way to the treasury and the banner. See §6a |
| `effects` | effects | `api`: smoke sources, grading and weather switches, and `burst(list)`: particles that fly once and are gone (`effects/Bursts.js` says what one is made of) |
| `audio` | audio | `api: { play(name, score), sounds, muted }`. A dozen lines of synthesis per sound (`sounds.js`: place, road, bulldoze, error, improved, coins, bell, cannon, rank) and silence in between: no music, no background, nothing that runs on. The one event it listens to is `audio:play (name, score)`. A new sound needs something that has just happened to the player's town; pressing a button is not enough. `muted` is the player's and is kept in the browser |
| `economy` | simulation | `money, population, households, jobs, workers, employed, unemployment, income, expenses, net` (all flows are **per game week**, `economy.period === 'week'`), `taxRate, happiness, demand{homes,market,workshops,waterfront}, demandByUse{per use}, uses{per use → built, residents, jobs, taxed, pays}, needs{supplied, fed, fish, crops, builders, cargo}, farms{hands, eaten, leaf, cured, sold}, works{hands, dyewood, ore, sold}, stock{timber, stone}, materials{made, logs, sawn, repairs, building, landed, owed, room, due} (see §5e), trade{standing, store, room, made, ships, deals, charters, …} and perks{one factor or sum per effect} (see §5f), milestone{name, next, nextPopulation, progress}, busy{shop, craft, fishing, wharf}, spirit (see §5d), food, grain, grainPrice, thirst, education, pollution, congestion, landValue, coverage{local service→0..1}, disorder, amenity (what parks give the average resident, 0..1), parkUpkeep, taxes{per zone}, taxMood (what the rates do to happiness), costs{services,parks,farms,works,roads,admin,grain,materials}, port{protectedGold,storage,exposed,theft,excise,duties}, budget, milestone, alerts[]`. `World` pre-seeds `minute/weekday/totalDays` and `employed/unemployment/net/period` so the HUD can bind before the simulation initialises. |
| `env` | environment | sun/sky/fog/weather/wind/nightFactor (also calls `engine.setSun/setHemisphere/setFog/setEnvironment/setExposure`) |
| `tool` | ui / tools | `active` ('select','road','zone','farm','wood','quarry','service','park','decor','bulldoze',…), `options` |
| `selection` | tools | selected entity `{ kind:'building'|'road'|'lot', id }` |

## 5. Public module APIs

**roads.api**
```js
build(points /* [{x,z},…] world coords */, typeId /* 'local'|'avenue'|'path' */, { curve: 'straight'|'bezier' }) → { segments:[id], nodes:[id] }
remove(segmentId)
types                              // { local:{ width:12, lanes:2, speed:11 }, avenue:{ width:24, lanes:4, speed:15 }, path:{ width:3 } }  metres, metres a second
snap(x, z, radius)                 // → { x, z, nodeId?, segmentId?, t? } for tools
nearest(x, z, maxDist)             // → { segment, t, point:{x,y,z}, tangent:{x,z}, distance } | null
sampleEdge(segmentId, t, side /* -1 left | +1 right */) → { x, y, z, nx, nz }   // road edge (sidewalk outer edge), normal pointing away from road
segmentsInRadius(x, z, r)          // → [segment]
clearBeds(segIds?)                 // cut ground back out of the paving, after grading anything beside a street
laneGraph()                        // → { lanes:[{ id, segmentId, dir:+1|-1, points:[{x,y,z}], speed, width }], connections:Map<laneId, laneId[]> } for traffic
```
Segment record: `{ id, a:nodeId, b:nodeId, type, width, length, curve:THREE.Curve, points:[Vector3] (dense samples, y = terrain), lanes:[…] }`. Node: `{ id, x, y, z, segments:[id] }`.

**zones.api**
```js
paint(cells /* [{cx,cz,x?,z?}] */, use /* 'cottage'|'lodging'|'shop'|'trade'|'craft'|'curing'|'fishing'|'wharf' | null (erase), see §5d */, { at })
paintRect(x0, z0, x1, z1, use)
survey(cells, use, { at }) → { cells, refused }   // what that would come to
allows(cell, use)                  // false for a waterfront use on a plot too far from open water
lotsFor(use?)                      // lots: { id, cells:[{cx,cz,x,z}], front:[…], back:[…], poly:[…], area, x, z, w, d, yaw, type, roadSegmentId, frontage:{x,z,nx,nz}, buildingId|null }
plotAt(x, z, cols, depth)          // whole cells on the street front nearest a point, for public buildings → { x, z, w, d, yaw, front, back, poly, y, segmentId } | { reason }
setOverlayVisible(bool)            // coloured zone tiles (tools turn this on while zoning)
```
Zoning creates cells only within 4 cells (32 m) of a road, oriented to the road, and merges them into lots of 2×2 … 4×4 cells. Cells are strung along strips that run on across joins between segments, so a bend or a street drawn in short pieces is one continuous front. `poly` is a lot's true outline (`front` along the kerb, `back` along the rear, matching point for point); `x, z, w, d, yaw` is the largest rectangle inside it, which is what a building may cover. Lots keep their id across a rebuild as long as their kerb posts stay put, and cells under a building win over new ones, so a new street only costs the houses it runs into.

**buildings.api**
```js
spawn(lot, { level, seed, built }) → building   // called by growth; the demo places finished houses with it
remove(id)
fastForward(gameSeconds)                   // instantly grow according to demand
building = { id, lotId, prints:[{ x, z, w, d, yaw }] (each house and shed, for collisions), type, level(1-5), x, y, z, yaw, w, d, height, floors, residents, jobs, state:'construction'|'built', progress }
```

**terrain.api** — `getHeight/getNormal/isWater/raycast` (on `world.terrain`), `api.flattenRect(x0,z0,x1,z1,y,falloff)`, `api.conformPath(points /*[{x,y,z}]*/, width, falloff=6)` (roads call this once per segment — heights interpolated along the polyline, vegetation cleared in the corridor), `api.capPath(points,width)` (only cuts: clears a street's bed where a neighbour's grading rose through it), `api.conformDisc(x,z,r,y,falloff)` (junctions), `api.levelPlot(poly,y,falloff)` (a plot of any shape and angle; spares the street and clears its trees), `api.clearVegetationPolygon(poly)`, `api.clearVegetationRect/Circle`, `api.biome(x,z)`. Terrain must also clear vegetation under `world.services.list` footprints (`services:changed`) and under lots with buildings.
**props.api** — `refresh()` re-scatters street furniture after roads change (props also listen to `roads:changed`).
**traffic.api** — `setDensity(0..2)`, `spawnBurst(n)`.
**simulation.api** — `setSpeed(0-3)`, `setTax(type, rate)`, `tick()`, `stats()`, `household(id, back?)` (who lives in a house, and moving them back in), `landValueAt(x, z)` → 0..1 (the city land-value formula with the watch, church and guild coverage and the smoke found at that point). The simulation also writes `building.landValue` (same scale) every game hour; growth and level-ups use it.
**tools** — activate via `events.emit('tool:select', 'road', { type:'avenue' })`; tools set `world.tool`, draw ghost previews, call the APIs above and emit `tool:changed`, `entity:selected`.
**ui** — renders HUD into `ctx.uiRoot` (its own CSS file), listens to `sim:tick`, `economy:changed`, `time:tick`, `tool:changed`, `entity:selected`, `notification`.


## 5a. Land, plots, parks and fields

Everything that stands on the ground agrees on whose ground it is through `world.land`, a 1 m raster of the map.

```js
land.claim(id, { kind:'service'|'park'|'farm'|'wood'|'quarry', poly | cells, entity })   land.release(id)
land.at(x, z) → claim | null       land.isRoad(x, z)     land.nearRoad(x, z, pad)
land.survey(poly) → { road, water, outside, claims, lo, hi }                 land.onChange(fn)
```

Streets are read from the network and never claimed. Zoning drops cells on a claim; zoned lots are not claims, so they give way to a public building, or any area the player draws, but areas flow round a lot somebody has built on. Public buildings are refused on any claim, streets are refused through public buildings, and a street through an area trims it or cuts it in two. What each kind of area is called, and what it says when it is in the way, is in `src/shared/areaKinds.js`: ask `isArea(kind)` rather than listing kinds.

**What the land is good for** is `world.terrain.api.land` (`src/modules/terrain/Land.js`), all pure functions of the seed:

```js
land.soil(x, z)  land.woods(x, z)  land.stone(x, z)  land.ore(x, z) → 0..1     // as the settlers found it: levelling a plot changes nothing
land.veins() → [{ x, z, r }]                                     // copper: none, one or two on a map
land.survey(x, z) → { dry, room, soil, woods, stone, sea, quay, copper }  // shares of the dry ground within 300 m, metres to the water and to copper
land.landings() → [{ id, name, says, x, z, survey }]             // up to five places worth landing at
landOf(seed)                                                     // the same land without a map: the start screen uses this
terrain.api.setLandChart('land' | 'soil' | 'woods' | 'rock' | 'ore' | null, by)   // ink it into the ground, for a tool or for the Charts view
terrain.api.terrace(bounds, rise, depth, wander)                 // cut benches into a hillside, and keep the mesh fine round them
terrain.api.resizeTrees(bounds, fn(tree, i) → 0..1 | null)       // fell trees, let them grow
```

**Areas.** Parks, fields, woods and quarries are all sets of 1 m samples of the register, found by `src/shared/region.js` and kept by `Areas` in `src/shared/areas.js`: taking ground, joining a neighbour of the same type, giving way to streets, refunds and undo. A new kind of area extends `Areas`, says what it is in `is` (limits, prices, which ground `suits`) and fills in the hooks.

**Worked ground.** Fields, woods and quarries extend `Worked` (`src/shared/worked.js`), which adds a street that has to reach them, a crew, a second use to change to, and one number that belongs to the ground and not to whoever works it: how worn the soil is, how many trees still stand, how much of a vein is left. `is.ground` names it and `is.fresh` is its value on untouched ground. It is remembered in 4 m squares when an area goes (`src/shared/groundMemory.js`), read back when somebody draws there again, and kept level through growing, trimming, cutting in two and undo, so nothing is gained by giving ground up and taking it again. Model tests have to hold that line: `tools/land.test.mjs`, `tools/works.test.mjs`.

Plane geometry goes through `src/shared/plots.js` (`fromLocal`, `rectPoly`, `inRect`, `holds`, `sharedArea`, `buildable`). `yaw` is always THREE's rotation about +Y, so a building's front points along `(sin yaw, cos yaw)`. The tools overlay draws in the XZ plane, where that rotation runs the other way: pass it `-yaw`.

**parks.api** (`src/modules/parks`: `layout.js` lays a park out, `model.js` holds the rules, `ground.js` draws paths and beds, `yards.js` dresses public buildings' plots)

```js
survey(shape, style) → { ok, reason, region, area, cost, joins }    // shape: { a, b } rectangle | { points, r } brush | { x, z } fill the block
create(shape, style, { free, silent, name, seed }) → park | null    restyle(id, style?)   remove(id, { refund })   get(id)   at(x, z)
canDecorate(type, x, z)   decorate(type, x, z, { yaw })   removeDecor(id, { refund })   thingAt(x, z)   clearItem(park, item)
amenityAt(x, z) → 0..1    // adds up to 0.16 to land value and 0.07 to happiness
```

Styles, decorations and prices are in `src/shared/parkCatalog.js`. Layouts are seeded and pure, so a park always comes out the same. `node --test tools/placement.test.mjs` covers all of this without a browser.

**farms.api** (`src/modules/farms`: `model.js` holds the rules, `layout.js` plants the rows, `look.js` draws them)

```js
survey(shape, use) → { ok, reason, region, area, cost, joins, soil, worn, gives, hands, reached }     // shape: { a, b } | { points, r }
create(shape, use, { free, silent })   sow(id, use)   remove(id, { refund })   get(id)   at(x, z)   soilAt(x, z)
yieldOf(field) → 0..1   harvest(use, m², soil, worn)   totals() → per use { fields, area, hands, good }   hour(worked)
```

`use` is `'crops'` or `'tobacco'`; everything that tells them apart is in `src/shared/farmCatalog.js`. The economy asks for `totals()` once a game hour, and tells the fields with `hour(worked)` what share of the hands turned up, which is what makes crops grow and soil wear. How far each field has grown reaches the shaders through one small texture, so growing rebuilds nothing. Wear belongs to the ground, not to the field: a field that is pulled down leaves it there, it rests while the ground lies empty, and the next field sown over it takes it on. `tools/land.test.mjs` covers the land, the landing places and the fields, and `tools/mouse.test.mjs` the drawing itself: clicks, drags, Escape.

**woods.api and quarries.api** (`src/modules/works`: `woods.js` and `quarries.js` hold the rules, `layout.js` places the camp and the gear, `woodlook.js` fells the terrain's own trees, `quarrylook.js` cuts and paints the benches, `tracks.js` lays the cart track to the street)

```js
survey / create / sow / remove / get / at / totals / hour     // as for farms; survey adds thick, stand, gives, lasting (woods) or rock, ore, vein, gives (quarries)
wants(area) → hands it has work for      givesNow(area) → loads or florins a week with a full crew
woods.api.setSpare(id, bool)             // leave four trees in ten, or fell them all
quarries.api.canChange(quarry, use)      // copper only where there is some
```

Uses are `'timber' | 'dyewood'` and `'stone' | 'ore'`, all figures in `src/shared/workCatalog.js`. How thickly a wood is grown is measured again every hour and after every step of undo, because neighbours clear its edges. The trees that fall are the ones nearest the camp first; a tree's `size` (0..1) grows back once a day. `?showcase=works` has two woods and two quarries.

## 5b. Start screen and world modes

The game boots into one of three worlds, chosen by the player before anything is generated:

- **New city** — an empty map built from the player's seed. No roads, no zones, no buildings. The player chooses where to land on a second page (`menu/landing.js`), finds a camp there (`src/shared/camp.js`) and lays the first road with the road tool.
- **Demo port** — `src/demo/DemoCity.js` builds a small working port, 110 to 150 houses and up to a thousand people, one or two of everything (see §7).
- **Saved town** — the map of its seed, on which `world.saves` puts back what people have made of it (see §5g).

`src/modules/menu/index.js` is imported **directly by `src/main.js` before the module loop**, because the
player's seed has to reach the terrain generator. Its `init()` is therefore a no-op. Contract:

```js
showStartScreen(ctx) -> Promise<{ mode:'new'|'demo', seed:number, cityName:string, quality?:string, landing?:{ x, z, name } }
                       | { mode:'open', saved:{ info, text } }>      // one of ctx.towns, or from a file
setProgress(fraction, text)   // optional, mirrors the core loading bar while modules initialise
hide()
```

Core applies the result before initialising modules: it sets `config.seed`, `world.seed`, a fresh
`world.rng`, `world.economy.cityName` and `config.demo`, then emits `game:start` with the choice.
`ctx.startChoice` holds it for anyone who needs it later.

**The screen is skipped whenever the URL pins the world** — any of `?demo=`, `?showcase=` or `?headless=`
present — so every screenshot, showcase and check URL in §7 keeps working unchanged. `?menu=1` forces it on,
`?menu=0` off. Without it a new town starts at the first of the map's landing places, or at `?land=x,z`. Never make the start screen a precondition for a URL that tooling uses.

A page that is loaded again to go on with the same town (another graphics setting) skips the screen too: `TownStore.askFor(id)` before, `asked()` after. A town that cannot be opened leads back to the screen, which says why. It is left as it is.

A module that must behave differently in an empty world reads `world.buildings.list.length === 0` or listens
for `game:start`; it must not assume the demo port exists.

## 5c. Undo and redo
`world.history` undoes what the player builds, paints and pulls down, last thing first, 40 steps deep. The town goes on living between an action and its undo, so an entry holds only the difference that one action made: undoing a street takes back the street, its price, its cuttings and the houses along it, while taxes earned and houses built elsewhere in the meantime stay. Undoing is itself recorded, and that entry is the redo.

- **Tools** wrap every change in `env.act(label, fn)`; anything else a player can click uses `world.history.run(label, fn)`. All that happens while one mouse button is down becomes one step. The label is what the player reads ("Undone: Muddy lane").
- **Modules** that own something the player can change hand in a *keeper* with `world.history.keep(name, { look, diff, put, settle?, after? })`: `look()` notes references before an action, `diff(before)` says what has changed since, `put(diff, entry)` puts it back. `settle()` does at once what the module would leave for the next frame, so that everything an action causes belongs to it. The nine keepers run in the order streets, public buildings, parks, fields, woods, quarries, plots, houses, ground. An entry also remembers the timber and stone it used: undo puts them back in the yard, and redo buys what the yard no longer has.
- Put back the same objects under the same ids. Plots know their streets, and houses their plots, by id.
- Houses shape the ground too, whenever they go up. The ground keeper (`terrain/undo.js`) enters that in the step before, so it is levelled back when the house goes, and leaves the ground alone round a newer house that stays.
- Changes made through the module APIs directly (scripts, the demo port) are not recorded. If streets or public buildings change that way, the history forgets everything rather than undo onto a town it does not know.

## 5d. Zones and their uses

`src/shared/zoneCatalog.js` is the one table of what land can be zoned for: four zones (`homes`, `market`, `workshops`, `waterfront`) with two uses each. The first use of a zone serves the town, the second can earn about twice as much from the same ground. A plot's and a building's `type` is a **use**; `zoneOf(type)` gives its zone. Taxes and demand bars go by zone, everything else by use. Nothing outside the table should compare type ids to find out how big, smoky or profitable a use is: ask for its field.

What the uses do for each other is kept in `economy.needs`, all 0..1 and worked out once a game hour:

| | from | does |
|---|---|---|
| `supplied` | shop workers against population | up to 25 points of happiness |
| `fed` | fishermen against population, at most 0.6 (`fish`), and food crops for the rest (`crops`) | food in every home, and less grain to buy |
| `builders` | builders' yards against population | plots are taken up, built and improved up to 60 % faster (`buildings`); 30 % less upkeep |
| `cargo` | warehouses against trading houses, curing sheds, tobacco fields, dye-wood and copper | the first two and the last two earn 50–100 % of their worth |

Three things keep either use of a zone from being the right answer everywhere:

- **Mood** (`economy.spirit`, 0.55..1): all taxes and duties are paid in proportion. Below 45 % happiness people leave, and few come (`welcome`).
- **Work**: people without it pay a fifth of their tax, and above 12 % unemployment newcomers stay away. Lodgers leave twice as readily as families (`RESTLESS`).
- **Enough is enough** (`economy.busy`): shops, builders, fishermen and warehouses earn 40–100 % of their worth, by how much of what they do the town needs.

`uses[use].worth` is all of that together, and what the menu quotes yields with. `economy.food` counts grain, fish, food crops and cottage gardens; `economy.grain` is the weekly bill for the grain, at `grainPrice` a mouth, which doubles by the time 3,000 people live on it. Tobacco is sold for `leafWorth(cured, cargo)` of its price: a third raw, all of it cured and shipped (`economy.farms`).

Paint belongs to a plot's own cells, not to map squares: at an angle to the map two plots share squares. Pass cells on as you got them (`{cx, cz, x, z}`), and draw previews from `zones.api.survey`, which gives the same answer painting works from.

Painting another use of the **same** zone over a built plot converts it: `ZoneGrid` takes the plot whole if the brush covers half of it or its middle is on it, `buildings` keeps the house and its level and puts it back under scaffolding. Another zone clears the plot as before. `node --test tools/uses.test.mjs` covers the table, the coast, changes of use on the real houses (`tools/houses.mjs`) and the balance: in every zone the town that earns most must have some of both uses. The reasons behind all this, and what comes next, are in [DESIGN.md](DESIGN.md).

## 5e. Timber and stone

`economy.stock` is what lies in the town's yard, in cartloads; `src/modules/simulation/yard.js` moves it once a game hour and `economy.materials` reports the flows per week. Prices, reserves and what everything is made of are in `src/shared/materials.js` (`houseNeeds`, `bill`, `settle`).

- **In**: logs and blocks from woods and quarries, of which builders' yards lose nothing and an axe 40 %; and ships, which fill up the reserve and whatever houses are waiting for, `LANDED` loads a week and more with warehouses. Ships are paid off over the following hours (`costs.materials`).
- **Out**: houses going up or being improved, repairs, and what the player builds. Public buildings and streets take from the stock and buy the rest on the spot, so `cost` in the catalogues is only the florins, and `bill(stock, need)` → `{ use, buy, cost }` says what comes out of the yard and what buying the rest adds.
- **Waiting**: `building.owed` is what a house still needs, or null. It stops at the frame until the yard delivers, and no new house starts while six are waiting.
- `yard.space(m)` is the room left. When it runs out the woodcutters rest and the trees stay.

`node --test tools/works.test.mjs` covers woods, quarries, the yard and what they are worth to a town.

## 5f. Ships, standing and charters

`src/modules/simulation/trade.js` decides who calls and what comes of it, once a game hour and whenever the player answers. Everything it remembers is in `economy.trade`, as plain numbers and words; the list is at the top of the file. It is reached through `world.simulation.api.trade`: `accept(shipId, answerId)`, `dismiss(shipId)`, `answers(ship)`, `sign(charterId)`, `mayNot(charterId)` and, for scripts, `call(side, kind, { anchored, hull })`.

- **Tables**: goods, room, levels of standing, ranks and charters are in `src/shared/trade.js`. The kinds of offer are in `simulation/offers.js`; a new one is a new entry there (odds, terms, words, answers, how each side takes them, what happens), an entry in `ui/cards.js` and a picture.
- **Effects**: charters and levels only ever change `economy.perks`, a flat set of factors (`PLAIN` lists them all). The economy multiplies by them. Nothing outside `trade.js`, `offers.js`, one alert and the cards asks which charter was signed or how high a standing is. A test holds every key to its factor, so a new perk needs a line there.
- **Goods**: `trade.fill(made, hands)` keeps half of what is made until `room` is full and returns what was kept, which the economy then doesn't count as sold. Provisions are the exception: curing sheds pay tax on their work, not on their casks, so what is kept of those is extra. Timber and stone that ships ask for come out of the yard (§5e).
- **Money** goes through `economy.deal(pay)`, which books it under `ships` in the weekly report. Deals can't be undone.
- **Hulls**: the `harbour` module follows `trade.ships`. `harbour/places.js` works on heights alone and has its own test: `soundings` (how much room there is on the water, everywhere), `moorings` (in the river or off the coast, as near to the town as a galleon fits, with a lane left free), `course` (a path down the river and out to sea, round shoals and other ships), `sailing` (where she is on it and which way she points) and `jettySpot`. Jetties never cross a street. A ship takes `SAILING` hours each way, in game time.
- **On screen**: `ui/masts.js` keeps a bubble over every ship in sight, `ui/shipcard.js` shows the card of one, `ui/charters.js` the three answers to a rank's question, and `ui/harbour.js` the panel. What they say is in `ui/cards.js`, words and numbers only: one large figure, one line, and what the rules will do. `hud.harbour.open(at)` is the way to all of them: with a ship, with `'charter'`, or with nothing for the panel. A ship that only wants to trade leaves her message under the bell (`filed`). One that takes silence for an answer (`unasked`) sends it as `urgent`, and her card opens by itself unless the player is busy.
- **Pictures** on the cards are taken inside the game by `tools/cards.mjs` and lie in `public/assets/cards`. Take them again when the look of the game changes.
- **Closed or blockaded**: while `closedFor` or `blockedFor` lasts, ships that are under way turn back when they arrive, and a promise to the Governor also sends off the pirates at anchor.
- **Standing drifts** to `homeOf`, worked out from customs, watch and pub coverage and from disorder.

While weeks go by at once (`economy.quiet`), ships come and go without a word, and `trade:changed` is sent once at the end. `node --test tools/trade.test.mjs tools/harbour.test.mjs tools/cards.test.mjs` covers the offers, the charters, the balance, the places, and that a card promises nothing the rules don't keep.

## 5g. Saved towns
`world.saves` writes the whole town as one JSON text and reads it back (`src/core/Save.js`). A saved town holds the seed of its map and what people have made of it, not the way they got there, so opening one plays nothing back.

- **Modules** that own something hand in a *part* with `world.saves.keep(name, { save, load, finish?, start? })`. `save()` returns, as plain data, whatever the module cannot work out again: ids and their counters, random numbers (`rng.state`), clocks and leftovers included. `load(part)` takes it over in a fresh world of the same seed. Parts are loaded in the order of ORDER, each finding the earlier ones in place, and nobody pays, digs, fells or announces anything on the way. `finish(part)` runs once everything stands: the ground uses it to put back every tree that the streets have cleared a second time. `start(part)` runs when the player sees the town.
- **What can be worked out is worked out**: junctions, plots, what a house looks like, coverage, traffic. But it has to come out the same. A house keeps the outline of the plot it was laid out on, a park its gates, a wood its yard, because more streets may have come since.
- **Long lists** go through `src/shared/pack.js`. The heights, for one, are only those samples that differ from the map.
- **Trees are numbered** in the order they are planted. Another graphics setting plants others (`terrain.api.treeMark` tells), and then the cleared ground decides which are gone.
- **The catalogue of today counts**, for old towns too: what a well reaches or a field costs a week is looked up again, never read from the save. What the player has built is never tidied up, trimmed or cut anew on opening. Houses that no longer find their plot are lost; the player is told how many, and a town that would lose more than one in twenty does not open.
- **The tests** are that a town comes back the same to the last digit and is still the same after some more weeks: `tools/save.test.mjs` with simple stand-ins for houses and trees, `tools/reopen.test.mjs` with the real modules, which `tools/game.mjs` runs without a screen. A module with something new to remember adds it to its part and to the towns in both.

**Old towns must open.** When what a part holds changes its meaning, raise VERSION in `Save.js`, teach UPDATES to turn the old kind into the new (the number itself is seen to), and put a town of the old version next to `tools/saved-town.v1.json`, which is never written anew. A field that was simply added needs a value to fall back on: `takeOver(fresh, saved)` in `src/shared/pack.js` puts a saved table over a fresh one, so that an entry an old town has never heard of keeps its first value. The shape of the maps is part of the bargain: a change to the terrain generator moves the ground under every saved town, so a test holds it still, and a town refuses to open on a map that is not its own.

`src/core/TownStore.js` keeps towns in IndexedDB, and turns them into files and back. The `saves` module decides when: every two minutes if anything has happened, when the page is hidden or closed, and before it is loaded again. That last save has no time to wait for anything. So a town is cut into small pieces and the transaction is committed at once, or the browser drops it with the page.

- **Nothing is saved before the player has done something.** What can be undone tells by itself (`history:changed`). Whatever else a player does, such as a tax, a deal or a charter, has to emit `player:acted`, or a town in which nothing else happens is lost.
- **A town belongs to one page.** The page claims it (Web Locks) *before* it reads it, and waits a moment for one that is just closing, which may save once more. If another window keeps it, the town goes on here as a second one under its own id.
- **Trouble is told**: `state.why` and `state.help` say in words why a town is not being saved and what to do. While the game saves by itself the player hears it once, on the way out every time. A town is only left unsaved if the player says so.
- **A town from a file or a copy** gets a place of its own with its first save, once it has opened.

`node --test tools/autosave.test.mjs` covers this on a stand-in browser (`tools/browser.mjs`), full disk and lost connection included.

## 6. Events

`terrain:ready`, `roads:changed`, `zones:changed`, `building:added`, `building:removed`, `sim:tick` (once per game minute), `economy:changed`, `time:tick` (every frame with `{hour, day}`), `time:set`, `time:speed`, `weather:set`, `town:saved { at, why }`, `tool:select (tool, options)`, `tool:changed`, `entity:selected` — payload `{ kind:'building'|'road'|'lot'|'service'|'park'|'farm'|'wood'|'quarry'|'ship', id, entity }` or `null` on deselect (tools MUST include `entity`), `infoview:changed { view:'land'|'landvalue'|'happiness'|'zoning'|a service id|null, buildings, terrain }` (emitted by ui; buildings and terrain tint accordingly), `notification` `{ kind, title, text, open? }` (`open: 'harbour'` makes the message a way into the panel), `service:added`, `services:changed`, `parks:changed`, `farms:changed`, `trade:changed { ship, trade }` (a ship came, left or was dealt with, or a charter was signed), `trade:deal { ship, pay }` (gold came in from a bargain, or with a charter), `ship:moored { id, side }`, `reward:gold { pay, at }` and `reward:rank { index, name, population }` (what the interface shows of a reward, see §6a), `player:acted` (something that cannot be undone, see §5g), `history:changed { undo, redo, did }` (labels or null; `did` is `'undo'`, `'redo'` or null), `audio:*` (see §4), `assets:progress`, `engine:resize`, `modules:ready`, `game:ready`.
`events.listenerCount(name)` tells you whether anyone handles an event. `events.mute(name|names)` drops an event until the returned fn is called — for scripted world-building only (the demo port runs ten weeks forward and must not emit ten weeks of `notification` toasts); never in steady state.

## 6a. Rewards

- **Three sizes.** Small: a coin over a shop, dust round a finished house, sparkles round an improved one. Medium: a bargain, a pirate's gun. Large: a new rank. A new occasion takes one of these sizes; it does not get a bigger one of its own.
- **Only what the player can see**, and houses one after the other, a few in all. What nobody sees makes no sound either.
- **They tell the truth.** A coin over a shop is ƒ10, more gold is more coins, and a higher rank has more fireworks (`src/shared/salute.js`, which the sound goes by as well). The treasury counts the coins as they land; `economy.money` is right from the start.
- **Nobody gets hurt.** Never more than three bright things in a second, and no flash fills the screen. With `calm` on there are no flashes, no shaking (`cameraController.shake`) and no flying coins, and every message is still there.
- **They cost nothing while nothing happens**, and nothing in the town depends on them: they roll their own dice, and a town that is being built or opened celebrates nothing.

`node --test tools/rewards.test.mjs` covers all of it but the looks. `__game.world.rewards.api.show('rank', { index: 3 })` shows the looks.

## 6b. Showcases

A module may ship `src/modules/<name>/showcase.js`, a scene of its own that runs after start-up when the address has `?showcase=<name>` (the demo port then stays away unless `demo=1`):
```js
export async function showcase(ctx) { /* build the scene with the module's own api, register camera presets */
  window.__game.presets.farms = { target: { x: 0, z: 0 }, distance: 120, yaw: 0.6, pitch: 0.35 };
}
```
There are three: `buildings` (a full grid of every use, and the heaviest scene there is: measure speed on it), `farms` and `works`. Write one when a module is hard to look at in the demo port, and delete it when nobody opens it any more.

## 7. Verification

The dev server runs at **http://127.0.0.1:5180** (`npm run dev`).

```bash
node tools/shot.mjs --out shots/<module>/name.png --preset city,street,aerial --time 13,20.5   # writes PNGs + name.log.json
node tools/check.mjs                                                                              # module status, console errors, perf
node tools/check.mjs --url 'http://127.0.0.1:5180/?demo=1&quality=low' --frames 180 --cpu 4
```
For performance comparisons, use `measuredFps` and `p95FrameMs` from the check script. They measure elapsed time between game frames. The older `fpsEstimate` uses CPU time alone and can miss GPU stalls. Keep the camera, seed, viewport and hardware constant, and record `stats.size` for the internal render resolution. Low caps the 3D scene at 1280 × 720 pixels by area and Medium at 1920 × 1080. The interface uses the full viewport. Omit `--cpu 4` for normal speed. The flag slows the browser CPU during gameplay and leaves the GPU unchanged.

Then **Read the PNG(s)** and inspect the `.log.json` (GPU string, errors, draw calls, fps). URL params: `?seed=…&time=…&cam=…&quality=…&weather=…&demo=0&focus=terrain,environment`. `--eval "__game.setTool('zone')"` runs JS before the shot; `--view '{"target":{"x":..,"z":..},"distance":..,"yaw":..,"pitch":..}'` sets a raw camera. `window.__game` exposes `world, scene, camera, setCamera, setTime, setWeather, setTool, stats(), sceneSummary(), presets`. A preset may carry `time` (`{ target, distance, yaw, pitch, time: 16.2 }`) and `setCamera` applies it; an explicit `--time` still wins. Demo/other code can add presets (`__game.presets.mine = {...}`).
The demo port (`?demo=1`) is the quickest way to see everything at once. `src/demo/site.js` picks a level stretch of coast from the land alone, with soil, woods and rock a lane can reach (`node --test tools/demo.test.mjs`). `DemoCity.js` then lays out streets, all eight uses, the eight public buildings, four kinds of park, fields, woods and a quarry through the same APIs the player's tools use, places finished houses and runs ten weeks forward. At the end three ships are called to anchor, three charters are signed and the fourth is left to choose, so that the harbour has something to show. Its views: `harbour`, `city`, `street`, `closeup`, `skyline`, `aerial`, `top`, `night`, `ship`, `field`, `wood`, `quarry`.

The catalogue in `src/shared/portServices.js` supplies prices, footprints, capacities and units to the simulation and HUD. Seven services have local coverage. Water wells and granaries support settlement, churches reduce departures, and pubs earn excise. A pub's trade ranges from 40% to 100% according to well coverage at its site. Adding or removing a well refreshes the affected trade and pub coverage before the next hourly update. Watch patrols reduce disorder and theft. Customs coverage is weighted by the jobs in the market, workshops and waterfront. The guild trains apprentices over time and raises duties through the economy's skill variable (`education`).

Treasure hides pool storage across the port. Hidden gold stays spendable. Only exposed gold incurs theft losses. The weekly report separates theft, pub excise and customs duties. Run `node --test tools/services.test.mjs` for the service and treasury tests.

Before a change is done: zero console errors, all modules `ok`, frame rate within budget, and pictures of it by day, at night and in rain.

## 8. Assets

Only **CC0** assets: Poly Haven (`node tools/assets/polyhaven.mjs <id> --res 1k --fmt jpg|gltf`), ambientCG (`node tools/assets/ambientcg.mjs Asphalt012 1K JPG`) or made in code. Both tools add a line to `public/assets/CREDITS.md`; move it into the tables there, say what the asset is for, and delete the files the game doesn't load. Keep textures ≤ 2K and models ≤ 2 MB, plain or with `KHR_mesh_quantization` (there is no Draco decoder). Load through `ctx.assets.loadTexture / loadPBR / loadGLTF`. If a set you need is in `public/assets/shared/` already, use that one.

## 9. Quality bar

The bar is a port of 1680 as a storybook would draw it, playful before realistic, and readable from above.

- **Colour has a meaning.** Each use has its own roof colour, in `src/shared/palette.js`, and the menu cards are painted from the same table. Slate is for public buildings. No other part of a house may compete with the roof. Every chart colours the whole house, roof and all, and hides the palette while it is up.
- **Shape says the same thing again**, for whoever cannot tell two of the colours apart: a use differs in outline as well (`buildings/port.js` says how). A new use needs a colour and an outline.
- **Chunky and a little crooked**: steep, sagging roofs with wide eaves, fat chimneys, big windows and doors, full crowns on the trees, people and carts somewhat larger than life. Small things that nobody can see from the usual height are left out.
- **Painted, not photographed.** Surfaces keep the grain of the scans under them, but softly. Never flat plastic, never grime.
- **Light does the rest**: clear sun, turquoise shallows, soft contact shadows, warm windows and lanterns at night. A night is dark blue, not green, and no weather may wash the picture out.
- **Large enough to read.** A card carries a picture, one large figure and few words, and none of them smaller than 18 px. Whatever needs an answer comes to the player as a card, not as a paragraph in a list.
- **Nothing from after 1700.**
