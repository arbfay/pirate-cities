# Asset credits

Every texture and model here is CC0 (public domain), from [ambientCG](https://ambientcg.com) and
[Poly Haven](https://polyhaven.com). No attribution is required; this list says where each one comes from and what it is
for. Everything else in the game (houses, trees, carts, people, props, the few sounds) is made in code.

## Textures: `shared/<folder>/`

1K JPG, tileable, normals in the OpenGL convention (Y up). ambientCG sets are `color`, `normal`, `roughness` and `ao`;
Poly Haven sets are `color`, `normal` and `arm` (red = ambient occlusion, green = roughness, blue = metalness).

The `color` of seven sets is not the original: it has been softened to an even half grey with little contrast, so that it
takes any paint (`src/shared/palette.js`). They are `coral_stone_wall`, `damaged_plaster`, `old_planks_02`, `reed_roof_03`,
`roof_09`, `roof_slates_02` and `weathered_brown_planks`.

| Folder | Used for | Source |
|---|---|---|
| `Bark012` | tree trunks | [ambientCG Bark012](https://ambientcg.com/view?id=Bark012) |
| `Bark014` | pine trunks | [ambientCG Bark014](https://ambientcg.com/view?id=Bark014) |
| `brown_mud_dry` | dirt lanes, yards, field paths | [Poly Haven Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry) |
| `cobblestone_floor_04` | cobbled streets | [Poly Haven Cobblestone Floor 04](https://polyhaven.com/a/cobblestone_floor_04) |
| `cobblestone_large_01` | yards and public courts | [Poly Haven Cobblestone Large 01](https://polyhaven.com/a/cobblestone_large_01) |
| `coral_stone_wall` | ground floors, chimneys | [Poly Haven Coral Stone Wall](https://polyhaven.com/a/coral_stone_wall) |
| `damaged_plaster` | limewashed upper storeys | [Poly Haven Damaged Plaster](https://polyhaven.com/a/damaged_plaster) |
| `forest_floor` | ground: under the trees | [ambientCG Ground038](https://ambientcg.com/view?id=Ground038) |
| `Grass003` | ground: dry grass | [ambientCG Grass003](https://ambientcg.com/view?id=Grass003) |
| `Grass004` | ground: grass, parks and yards | [ambientCG Grass004](https://ambientcg.com/view?id=Grass004) |
| `Ground033` | ground: sand | [ambientCG Ground033](https://ambientcg.com/view?id=Ground033) |
| `Ground048` | ground: bare earth, quarry floors | [ambientCG Ground048](https://ambientcg.com/view?id=Ground048) |
| `Ground054` | ground: mud | [ambientCG Ground054](https://ambientcg.com/view?id=Ground054) |
| `old_planks_02` | boardwalks, jetties, loose timber | [Poly Haven Old Planks 02](https://polyhaven.com/a/old_planks_02) |
| `reed_roof_03` | thatch | [Poly Haven Reed Roof 03](https://polyhaven.com/a/reed_roof_03) |
| `Rock030` | ground: rock, quarry faces | [ambientCG Rock030](https://ambientcg.com/view?id=Rock030) |
| `Rock035` | ground: rock, second kind | [ambientCG Rock035](https://ambientcg.com/view?id=Rock035) |
| `roof_09` | clay-tile roofs | [Poly Haven Roof 09](https://polyhaven.com/a/roof_09) |
| `roof_slates_02` | shingle roofs | [Poly Haven Roof Slates 02](https://polyhaven.com/a/roof_slates_02) |
| `weathered_brown_planks` | plank walls | [Poly Haven Weathered Brown Planks](https://polyhaven.com/a/weathered_brown_planks) |

## Pictures on the cards: `cards/*.webp`

Taken inside the game by `tools/cards.mjs`: its own port, ships and people, with the assets listed on this page.

## Models: `shared/models/<folder>/<folder>.glb`

Reduced from the originals (fewer triangles, smaller textures, quantised attributes): read them through
`src/shared/bakeModel.js`, which widens the attributes and merges the primitives. The ships are hulls only; masts and
sails come from `src/modules/harbour/rig.js`.

| Folder | Used for | Source |
|---|---|---|
| `cannon_01` | guns | [Poly Haven Cannon 01](https://polyhaven.com/a/cannon_01) |
| `dutch_ship_large_01` | galleon hull | [Poly Haven Dutch Ship Large 01](https://polyhaven.com/a/dutch_ship_large_01) |
| `ship_pinnace` | pinnace hull | [Poly Haven Ship Pinnace](https://polyhaven.com/a/ship_pinnace) |
| `treasure_chest` | chests | [Poly Haven Treasure Chest](https://polyhaven.com/a/treasure_chest) |
| `wicker_basket_02` | market and fish baskets | [Poly Haven Wicker Basket 02](https://polyhaven.com/a/wicker_basket_02) |
| `wine_barrel_01` | casks | [Poly Haven Wine Barrel 01](https://polyhaven.com/a/wine_barrel_01) |
| `wooden_bucket_02` | buckets | [Poly Haven Wooden Bucket 02](https://polyhaven.com/a/wooden_bucket_02) |
| `wooden_crate_01` | crates | [Poly Haven Wooden Crate 01](https://polyhaven.com/a/wooden_crate_01) |
| `wooden_crate_02` | crates, second kind | [Poly Haven Wooden Crate 02](https://polyhaven.com/a/wooden_crate_02) |
| `wooden_lantern_01` | lanterns | [Poly Haven Wooden Lantern 01](https://polyhaven.com/a/wooden_lantern_01) |

## Added by the fetch tools

`tools/assets/ambientcg.mjs` and `tools/assets/polyhaven.mjs` append a line here for each asset they download. Move it
into the tables above, and delete the files the game doesn't load.
