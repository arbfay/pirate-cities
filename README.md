# Pirate Cities

Build a Mediterranean port in 1680. Choose where to land, lay muddy lanes and cobbled market streets, and decide what every plot and field is for: feeding and supplying the town, or filling the treasury. Then see who comes to buy: the Crown, or the pirates. Riders, coaches and cargo carts follow the roads you build.

![The demo port seen from the water in Pirate Cities](assets/pirate-harbour.jpg)

## Play locally

Use Node.js 24, npm and a desktop browser with WebGL2.

```sh
git clone https://github.com/arbfay/pirate-cities.git
cd pirate-cities
npm ci
npm run dev
```

Open [Pirate Cities](http://127.0.0.1:5180/) and choose **Found a city** for a map of your own or **Demo port** to look round a small town that is already up and running.

With the development server running, these links skip the menu.

- [Explore the harbour](http://127.0.0.1:5180/?demo=1&seed=831337&cam=harbour&time=16) on the map shown above.
- [Start on empty land](http://127.0.0.1:5180/?demo=0&seed=831337&quality=low) with lower graphics settings for less powerful computers.

## Choose where to land

The land decides what your town can live on, and no two maps are alike. From a quarter to nearly half of every map is wooded, rich soil follows the river, and the hills are rock.

**Found a city** opens a chart of the map with a flag on each place worth landing at: river meadows, a timber shore, a stony point, an open strand, a landing far upriver. Pick a flag to see how much rich soil, wood, rock and level ground lies within 300 m, or click any other spot on the chart. Two maps in three have copper in the hills; it shows as a green patch. Your settlers pitch camp there, and the Home key brings you back to it.

![The chart of a new map, with flags on the places to land](assets/landing.jpg)

## Build your first neighbourhood

1. Press **1**, then drag to lay a street, or click where it starts and where it ends. Press **G** to snap road points to the grid.
2. Press **2**, pick Cottages and paint along the street. Leave space for shops and workshops so new arrivals can find work and bread. Plots follow the street round its bends, and houses fill them back to the garden fence. Let the clock run while buildings go up.
3. Press **4** to dig a well and build a granary near the homes. They snap to the street with a yard of their own, and any house they would replace shows in red before you click. Press **7** to check which households they reach.
4. Place a pub near the well. Select it to check the kitchen's water supply, then hover over the treasury to see how much excise the port earns each week.
5. People have to eat. Press **3** and drag out a field of food crops beside a street, where the ground shows greenest.
6. Everything is built of timber and stone. What you brought ashore is enough for some forty houses, so draw a timber wood in the Land menu before it runs low. The top left corner shows what is left.
7. Press **5** and click the empty middle of a block to turn it into a park. Homes nearby gain value and their people cheer up.

![A Dockside Pub with the eight port services open in the build menu](assets/port-services.jpg)

## What to do with a plot

There are four zones, and each offers two uses. One serves the town. The other can earn about twice as much from the same ground, as long as the town is looked after. The best town has some of both.

| Zone | Serves the town | Earns more |
| --- | --- | --- |
| **Homes** | **Cottages** house settled families, who lift the mood of the whole town and grow a third of their food. | **Lodging houses** bring three times the hands, along with drink and trouble. Without work, lodgers pay next to nothing and leave. |
| **Market** | **Shops and taverns** keep people supplied, ten for every worker, and a supplied town is a happy one. | **Trading houses** pay the best taxes and duties. |
| **Workshops** | **Builders’ yards** put up and improve houses up to 60 % faster, saw your logs, dress your stone, and keep everything in repair for up to 30 % less. | **Curing sheds** give plenty of jobs and money, but the smoke bothers the neighbours. |
| **Waterfront** | **Fishing huts** feed up to 60 % of the town, who then need no grain from abroad. | **Warehouses** ship what trading houses and curing sheds make. Without them, those earn half; with nothing to ship, warehouses stand idle. |

Mood is money: a happy town pays its taxes in full, a miserable one little more than half, and then people start to leave. Once the town has enough of something, more of it earns little.

The bar under each card in the menu shows how much the town wants it right now. Hover over a card for the jobs, the tax and the effect so far. The waterfront needs the sea or a river within 60 m; ground that is too far away shows in red under the brush.

Every use has a roof and a shape of its own, so you can read the town from above:

| | Roof | Look for |
| --- | --- | --- |
| **Cottages** | Straw yellow | Small, mostly round thatch |
| **Lodging houses** | Red | Tall timber-framed rows |
| **Shops and taverns** | Sea green | Striped awnings |
| **Trading houses** | Blue | A crow’s nest or a lookout on top |
| **Builders’ yards** | Ochre | Low sheds with a very tall chimney |
| **Curing sheds** | Dark brown | A smoking vent all along the ridge |
| **Fishing huts** | Lilac | An upturned boat for a roof |
| **Warehouses** | Purple | Big barns with a hoist in the gable |

Public buildings have slate roofs.

Changed your mind? Click a house with the other use in hand, or select it and use **Change to**. The house stays and is rebuilt inside.

![The zoning menu over the demo port, with a roof colour for every use](assets/zones.jpg)

## Fields

Press **3** for the Land menu and pick a crop. The ground shows its soil: the greener, the richer. Click to sow an ordinary field, drag a rectangle square to the street, or hold **Shift** and paint any shape. The label under the cursor says what the field will give before you pay for it.

Fields have two uses, like the zones.

| Crop | What it does |
| --- | --- |
| **Food crops** | Feed the town: on rich soil, a field of 100 × 100 m feeds about 350 people, who need no grain from abroad. |
| **Tobacco** | Earns money. It fetches a third of its price raw, and all of it once curing sheds have dried it and warehouses can ship it. |

- **Soil** decides the harvest. The best of it lies flat along the river, which is also the easiest place to build houses.
- **Tobacco wears the soil out** in about eleven weeks, down to a quarter of the harvest. Six weeks of food crops rest it, and so does leaving the ground empty. The wear stays in the ground, so pulling a field down and sowing it again does not freshen it. Changing the crop costs little: select a field, use **Change to**, and swap your fields round every six to eight weeks.
- **A street has to reach the field**, or nobody can work it. A new crop takes five days to grow with a full crew, longer with fewer hands.
- Grain from abroad gets dearer the more of it a town buys, so a large town without fields or fishermen pays for it.

A new street trims a field or cuts it in two, and more of the same crop next door makes it larger. **Charts** (press **7**) has a map of the land with its soil, woods and rock.

![A tobacco field beside a lane, with its own panel open](assets/fields.jpg)

## Woods and quarries

The Land menu has two more groups. Draw them like a field, on wooded ground or on rock, and again each has two uses.

| | Serves the town | Sells abroad |
| --- | --- | --- |
| **Woods** | **Timber**, which houses, granaries and boardwalks are made of. | **Dye-wood**, which the dyers of Europe pay well for. |
| **Hills** | **Stone** for churches, the watch, cobbled streets and the better houses. A quarry never runs out. | **Copper** pays better than anything else the land gives, but it is rare, and a vein is gone after thirty weeks. |

- **Your woodcutters leave four trees in ten standing**, and those seed new ones. A wood gives most in its first weeks and about a quarter of that ever after. Select it and choose **Fell all** to take every tree: that gives more for a few weeks, and then nothing grows back, ever.
- **A cart has to reach it.** Woods can lie 45 m from a street, quarries 70 m.
- **Dye-wood and copper** fetch half their price until warehouses can ship them.
- Changing between the two costs little. What has been felled or dug stays gone, whoever works there next.

![A woodcutters’ camp among the palms, with the wood's own panel open](assets/woods.jpg)

## Timber and stone

The two figures under your town's name are the loads of timber and stone in the yard. You land with 320 and 80.

- **An ordinary house takes seven to eleven loads of timber**, and stone as well from the third level up. Public buildings and cobbled streets take more stone, and the build menu says how much. If the yard is short, a public building or a street buys the rest at once, and a house waits with its frame up until the next cart comes in.
- **Ships bring what is missing** at ƒ10 a load of timber and ƒ14 a load of stone, but only some 420 loads a week, more with warehouses. A town that wants to grow faster needs woods of its own.
- **Builders’ yards saw it.** Without them four loads in ten are lost to the axe.
- **The damp eats wood.** Every building uses up a little timber and stone each week for repairs.
- The yard holds 600 loads, and five more for every builder. When it is full, the axes rest and the trees stay.

Open the treasury (**T**) to see where it all comes from and goes to.

![A stone quarry cut into the hill in benches, with its own panel open](assets/quarry.jpg)

## Ships, the Crown and the pirates

Once some thirty people live in your town, ships begin to call. Each one drops anchor as near as the water allows, up the river too, with an offer, and leaves after two or three days, or one day if the captain is in no mood to wait. Jetties go up by themselves as you build warehouses, and busy warehouses bring more ships.

![Offers over the masts of three ships, and the card of a navy captain who wants to buy provisions](assets/harbour.jpg)

**What they want is written over their masts:** whose ship it is, the goods, and the gold you would get or pay. The ring runs out as her stay does. Click it, or the ship, and her card shows the price next to the usual one, who will like the deal and who won't, and the answers. You can go on building meanwhile: nothing is bought or sold unless you say so. Only an inspector and pirates who want tribute open their card by themselves, because they take silence for an answer.

Press **8** for the harbour. It takes you to the ships if they are out of sight, and shows what both sides think of you, what waits in the warehouses and the charters you have signed.

**Everything has two buyers.** Half of the provisions, tobacco, dye-wood and copper you make goes into the warehouses until they are full. Passing merchants take the rest at the usual price.

| | The Crown | The pirates |
| --- | --- | --- |
| **Pays** | About 40 % more than the merchants | About 80 % more |
| **Also brings** | Settlers, cheap grain, rewards for turning pirates away | Plunder at half price, sailors who want to settle, gold for shore leave or for hiding a chest |
| **Trouble** | Hears of your deals with pirates, and sends an inspector with a fine | Brawls and theft while they are ashore, and tribute if they have no respect for you |

- **A deal with one side cools the other.** Standing with each runs from 0 to 100. High standing brings better prices and protection. Let the Crown's fall below 12 and the navy keeps merchants away from you.
- **The town itself takes sides.** Standing slowly drifts to the small mark under each bar. Customs houses and the watch move it for the Crown, pubs for the pirates.
- **Turning a ship away** costs a little standing with her side and pleases the other.
- **An inspector wants an answer.** Pay the fine, or lose a good deal of standing. A town the Crown already dislikes also gets a frigate across its harbour mouth for four days.

**Charters.** At 40, 120, 300, 700, 1,500 and 3,000 people your town reaches a new rank and faces a question, such as "Who may trade here?". Three cards answer it: one from the Crown, one from the pirates and one of the town's own. The clock waits while you choose. You sign one, for good. It brings gold at once and a lasting advantage, and the later ones need good standing with the side that offers them. There is no hurry: a question stays open until you decide. But a charter doesn't make its side like you any better, so good standing has to come from your deals and your streets.

![Three cards that answer a new rank's question, each with a picture, its gold and what it changes](assets/charters.jpg)

![Fireworks over the port and a banner with its new rank](assets/new-rank.jpg)

**When things go well, you can see it.**

- A deal throws up coins at the ship, and they fly to your treasury.
- Shops and trading houses toss a coin for every ƒ10 they bring in, so a busy market glitters.
- Houses sparkle when they are improved.
- A new rank gets three guns and fireworks, more of them the higher the rank.

## Running the port

| Service | What changes in the city |
| --- | --- |
| Water Well | Fresh water attracts settlers and lets nearby pubs run their kitchens. |
| Granary | A steady grain supply helps families settle and reduces departures during shortages. The grain comes from abroad and costs money every week; fields, fishing huts and cottage gardens save it. |
| Dockside Pub | Patrons lift local spirits and pay excise. A pub beyond well range trades at 40% capacity. |
| Church | Full parish coverage halves departures during hardship. |
| Town Watch | Patrols calm pub crowds, reduce theft and raise nearby land values. |
| Treasure Hide | Each hide protects up to ƒ200,000 anywhere in the port. You can still spend the gold. |
| Customs House | Collects duties on whatever is made, sold or shipped within reach. Trading houses owe the most. |
| Navigators’ Guild | Trains apprentices over time, increasing customs revenue and demand for trading houses. |

## Parks and squares

Choose a Palm Grove, Market Square, Physic Garden or Shore Battery, then lay it out in one of three ways.

- **Click** leftover ground to fill it, right up to the streets, plots and water round it.
- **Drag** a rectangle, square to the nearest street.
- Hold **Shift** and paint any shape. **[** and **]** change the brush.

A park keeps its ground. Houses grow round it, a new street trims it or cuts it in two, and laying out more of the same style next door makes it larger. Select a park to shuffle its layout for free or change its style.

The same menu has palms, benches, lanterns, stalls, cannon and ten other things to stand in a park, or anywhere else there is room. Click for one, drag for a row, and right-click to take one away.

![A Physic Garden beside the cottages, with the Parks menu open](assets/parks.jpg)

**What comes next.** Setbacks: fires, storms and raids. [DESIGN.md](DESIGN.md) has the plan and the reasons.

## Your towns

The game saves your town by itself, every two minutes and whenever you close or leave the page. **Continue** on the start screen takes you back to where you were, down to the ship at anchor. Changing the graphics quality keeps your town too.

![The list of saved towns on the start screen](assets/saved-towns.jpg)

**Settings** (press **O**) has the rest.

- **Keep a copy** puts the town as it is now aside, before you try something daring. Going on from a copy leaves the copy as it was.
- **Save to a file** lets you keep a town somewhere safe, move it to another computer or give it to a friend. **Your towns** on the start screen opens it again.
- **Start screen** saves your town and goes back to the start screen, where **Your towns** lists them all.
- **Calm effects** leaves out the flashes, the shaking and the flying coins. It is on from the start if your computer asks for less motion.
- **Sounds** turns off the few there are. The game has no music and no background noise: you only hear something when something happens, such as a ship dropping anchor, a deal paid or a new rank.

Towns are kept in your browser, so clearing its data clears them too, and some browsers do that by themselves if you stay away for a while. Save a town you care about to a file. You cannot undo what you did before a town was closed.

## Controls

| Action | Input |
| --- | --- |
| Pan / orbit / zoom | WASD or arrow keys / right-drag / mouse wheel |
| Back to where you landed | Home |
| Roads / zoning / land | 1 / 2 / 3 |
| Services / parks / demolish / charts | 4 / 5 / 6 / 7 |
| Harbour: ships, standing and warehouses | 8 or B |
| What a ship wants | Click her, or the bubble over her mast |
| Place a service off the street, at any angle | Shift, then comma or period to turn it |
| Turn a decoration before placing it | Comma or period |
| Brush size for zones, parks, fields, woods and quarries | [ and ] |
| Undo / redo | Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y (⌘ on a Mac), or the arrows beside the menu |
| Cycle options / cancel | Tab / Esc |
| Pause or resume / change speed | Space / + or − |
| Toggle grid / hide interface | G / H |
| Treasury and taxes | T, or click the money |
| Settings / notifications / shortcuts | O / N / F1 |
| Save now | Ctrl+S (⌘S on a Mac) |

## Development

Pirate Cities uses Three.js and Vite. The [architecture guide](ARCHITECTURE.md) describes how the [simulation](src/modules/simulation), [interface](src/modules/ui) and other modules share the world. The [zone catalogue](src/shared/zoneCatalog.js) holds everything that tells the uses of land apart, the [service catalogue](src/shared/portServices.js) defines prices, upkeep, capacities and coverage radii, and the [park](src/shared/parkCatalog.js), [field](src/shared/farmCatalog.js) and [works](src/shared/workCatalog.js) catalogues do the same for parks, decorations, crops, woods and quarries. What everything is built of is in [materials.js](src/shared/materials.js), and goods, standing and charters are in [trade.js](src/shared/trade.js).

```sh
node --test tools/*.test.mjs
npm run build
npm run preview
```

The production build goes into `dist/`. Open the [local preview](http://127.0.0.1:5174/) to try it.

For a browser smoke test, leave `npm run dev` running and run `npm run check` in a second terminal. It launches Chrome or Chromium, checks for errors and reports rendering statistics. Set `CHROME_PATH` if the browser is installed in a nonstandard location.

## Credits and licence

Pirate Cities grew out of [Fable Cities](https://github.com/rawprogress/fable-cities) by [raw](https://github.com/rawprogress). The [original project prompt](PROMPT.md) documents its beginnings.

Source code is distributed under the [MIT licence](LICENSE). See the [asset credits](public/assets/CREDITS.md) and [third-party notices](THIRD-PARTY-NOTICES.md) for bundled resources and libraries.
