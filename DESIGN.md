# Design: land, trade and trouble

Where the game is going and why. [ARCHITECTURE.md](ARCHITECTURE.md) describes the code as it stands; this file describes the game we are building towards, one pull request at a time. The table at the end says which parts exist.

## The problem

The game used to run in a straight line. Every map asked for the same town, demand bars said what to paint next, and population climbed through a fixed list of milestones. Two things caused most of it:

- **The land did not matter.** Woods, hills, rivers and shore were scenery. Nothing was grown, felled, dug or caught.
- **The zones did not differ.** Six zones came from a modern city: two densities of housing, two of shops, industry and offices. An office was a commercial tower with another colour.

## Principles

1. **The map decides what you can live on.** Two seeds should not lead to the same town.
2. **Every choice gives something up.** The same ground can serve the town or fill the treasury, not both. The player decides which is needed most, and the answer changes as the town grows.
3. **Money comes from trade.** Head counts and taxes carry a village. A port gets rich on what it ships.
4. **Trouble comes from what you built.** A setback should have a cause the player can see on the map and could have planned for.
5. **Numbers a port of 1680 could have.** Port Royal, the largest pirate port of its day, had about 6,500 people. A grown town here has a few thousand, not a hundred thousand.

## How the town makes a living

```
 land                 workshops              waterfront            ships
 food ──────────────► the town eats it
 timber, stone ─────► builders' yards ─────► the town is built of it
 fish, meat, tobacco ► curing sheds ───────► warehouses ─────────► the Crown, or pirates
```

The land yields something, workshops improve it, the town uses what it needs, and ships buy the rest.

## Zones

Four zones, each with a choice of two uses. The first use serves the town; the second can earn roughly twice as much from the same ground, in a town that is looked after.

| Zone | Serves the town | Earns more |
| --- | --- | --- |
| **Homes** | **Cottages.** Few people to a plot, but settled families: they lift the mood of the whole town, grow a third of their food, pay a fair tax each and stay when times are hard. | **Lodging houses.** Three times the hands on the same plot. Lodgers pay little, drink a lot and make trouble. Without work they pay next to nothing, and leave. |
| **Market** | **Shops and taverns.** Each worker keeps ten townspeople supplied. A town without shops is unhappy. | **Trading houses.** Few jobs, but the best taxes and duties in town. They want skilled crews and warehouses to ship through. |
| **Workshops** | **Builders' yards.** Plots are built on and houses improved as much as 60 % faster, and upkeep costs up to 30 % less. | **Curing sheds.** Many jobs and good money from export, if warehouses can move the casks. The smoke bothers the neighbours. |
| **Waterfront** | **Fishing huts.** Each fisherman feeds twelve people, who then need no grain from abroad. | **Warehouses.** Trading houses and curing sheds earn half their worth until warehouses can ship their goods. With nothing to ship, warehouses stand idle. |

- **The best town has some of both.** Three rules see to it. Mood is money: a miserable town pays little more than half its taxes, and people leave. No work, no newcomers: homes alone do not make a town. Enough is enough: shops, builders, fishermen and warehouses earn by how much the town needs them. A test holds us to it.
- **Waterfront** can only be painted where a plot comes within 60 m of the sea or of a river that reaches it.
- **Changing your mind is cheap.** One click with the other use changes a plot and keeps the house. It stands empty under scaffolding while it is rebuilt inside, and undo brings the old use back.
- **Offices are gone.** What they stood for, merchants and counting houses, is the trading house.

The figures live in one table, [`src/shared/zoneCatalog.js`](src/shared/zoneCatalog.js). The menu, the economy and the tests all read them from there.

## Land

Farms, woodcutting and quarries are drawn as areas, the way parks are, on ground that suits them. They have a choice of two uses as well.

| Ground | Serves the town | Earns more |
| --- | --- | --- |
| **River soil**: flat, within reach of fresh water | Food crops, which feed the town | Tobacco, which goes to the curing sheds and abroad |
| **Woods** | Timber for building | Dye-wood for export |
| **Rocky hills** | Stone for forts, churches and repairs | A mine where there is ore, which is rare |
| **Shore** | Fishing huts (in the game now) | Warehouses (in the game now) |

- A field's yield depends on the soil under it, so the best farmland is also the easiest place to build houses.
- Felled woods grow back slowly, and only if some are left standing.
- **No sugar.** In 1680 sugar meant plantations worked by enslaved people, and this game should not turn that into a yield to optimise. Tobacco, dye-wood and smoked meat fill its place, and rum arrives by ship.

**The maps have to change first.** On five seeds, woods cover 3–4 % of the land, rock 4–16 %, and flat ground near a river 15–18 %. Around the starting place, flat river ground ranges from none to 38 %. Maps need real forests, and the player should choose where to land instead of being put on the flattest dry spot.

## Crown and pirates

Every good has two buyers.

- **The Crown** pays a steady price, takes a cut and expects order: paid duties, a watch, no black flags in the harbour.
- **Pirates** pay more, now, for goods with no questions asked, and bring trouble: drink, brawls, thieves and the Crown's attention.

Ships call with an offer and leave if nobody takes it. Selling to one side cools the other. Standing with each side opens things the other never offers: a governor's charter and naval protection, or cheap plunder, defectors and a warning before a raid. Sitting in the middle is possible, but neither side will come to your help.

Milestones become a choice of charters that lean one way or the other, in place of a fixed list.

## Setbacks

Each one breaks a link in the chain, has a cause on the map, and can be prepared for. Rebuilding takes timber and stone, not only gold.

| Setback | What it hits | What decides how bad it is |
| --- | --- | --- |
| **Fire** | Packed wooden streets, first near forges and curing sheds | Gaps between houses, wells within reach, stone in place of planks |
| **Hurricane** | The waterfront and anything low by the shore | How much stands within reach of the sea, granaries inland |
| **Raid** | Warehouses, the market and gold outside a hide | Batteries and the watch, and who your friends are |
| **Fever** | Crowded lodging houses far from a well | Clean water, a church, room to breathe |
| **Bad harvest** | Food | More than one source: farms, fishermen, full granaries |

A setback should cost a week or two, never a town, and the first year is quiet.

## Order of work

| Step | What it brings | State |
| --- | --- | --- |
| 1 | Four zones with two uses each; food from fishing; shipping through warehouses; town sizes a 1680 port could have | **Done** |
| 2 | Maps with real forests, choosing where to land, farms and food | Next |
| 3 | Woodcutting, quarries and building materials; workshops that use them | |
| 4 | Saving and loading. It waits until here because steps 1–3 change what a saved town contains | |
| 5 | Ships with offers, the Crown and the pirates, charters | |
| 6 | Setbacks | |

## Open questions

- **Goods in a warehouse, or flows per week?** Flows are simpler to read; stock makes shortages and raids matter. Current plan: stock for food, timber and stone, flows for the rest.
- **How visible should a yield be?** At the least, a map view of the soil, the woods and the stone. Perhaps also the figure under the brush while drawing a field.
- **Does the balance hold in play?** In simulated towns the mix wins: on the same ground, a mixed town took in ƒ14,500 a week, one of only earning uses ƒ9,400 and one of only serving uses ƒ6,600. People play differently from simulations, so the numbers will need another look.
