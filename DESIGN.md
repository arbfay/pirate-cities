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

Fields, woods and quarries are drawn as areas, the way parks are, on ground that suits them, and have a choice of two uses as well.

| Ground | Serves the town | Earns more |
| --- | --- | --- |
| **River soil**: flat, within reach of fresh water | Food crops, which feed the town | Tobacco, which goes to the curing sheds and abroad |
| **Woods** | Timber for building | Dye-wood for export |
| **Rocky hills** | Stone for churches, the watch, cobbles and the better houses | Copper, where there is a vein of it, which is rare |
| **Shore** | Fishing huts | Warehouses |

- A field's yield depends on the soil under it, so the best farmland is also the easiest place to build houses. Flat ground away from the river yields about a third.
- **Tobacco wears the soil out**, as it did in Virginia, and food crops rest it. The better use of a field therefore changes over time, not only with the needs of the town.
- **Tobacco needs the rest of the town.** Raw leaf fetches a third of its price. The other two thirds take curing sheds, warehouses and the people to work in them.
- **Grain gets dearer the more of it a town buys.** A village can live on imports; a town of three thousand pays double. That is what makes farmland worth keeping when the houses want it.
- **Felled woods grow back slowly, and only if some are left standing.** A crew leaves four trees in ten unless it is told not to, and then lives on what grows: a quarter of what the wood gave at first. A wood that is felled to the last tree is gone.
- **Stone lasts for ever, copper does not.** A quarry gives the same every week. A vein pays better than anything else on the land for thirty weeks, and one map in three has none.
- **What was taken stays taken.** Worn soil, felled trees and dug-out copper belong to the ground, so giving an area up and drawing it again brings nothing back.
- **No sugar.** In 1680 sugar meant plantations worked by enslaved people, and this game should not turn that into a yield to optimise. Tobacco, dye-wood and smoked meat fill its place, and rum arrives by ship.

**The maps changed first.** Woods used to cover 3–4 % of the land, and every town started on the flattest dry spot. Each map is now measured as it is made, so that between 25 and 40 % of its dry land is wooded, and the player chooses where to land. The game looks for up to five places that differ: the best river soil, the thickest woods, the most rock, the widest level ground by the sea, and one far upriver. The figures shown there are the ones the fields will use.

The figures for fields are in [`src/shared/farmCatalog.js`](src/shared/farmCatalog.js), those for woods and quarries in [`src/shared/workCatalog.js`](src/shared/workCatalog.js).

## Timber and stone

The town is built of what the land gives, and has a yard with a stock of both.

- **A town without woods can grow, but slowly.** Ships land some 420 loads a week and are paid for every one. The settlers bring enough for some forty houses.
- **Builders' yards are the workshop for it.** They saw logs and dress stone; without them four loads in ten are lost.
- **Building waits, it does not stop.** A house that is owed timber stands as a frame until it comes, and when six are waiting no new ones start. Public buildings and streets never wait: they buy what the yard lacks, so the player's own click always does something.
- **Prices did not go up.** Public buildings and cobbled streets cost less gold than before by as much as their timber and stone would cost to buy.
- **Everything needs repair**, which keeps a finished town in need of a wood and a quarry. It is also what setbacks will draw on.

Prices, stocks and what everything is made of are in [`src/shared/materials.js`](src/shared/materials.js).

## Crown and pirates

Every good has two buyers.

- **The Crown** pays a steady price, takes a cut and expects order: paid duties, a watch, no black flags in the harbour.
- **Pirates** pay more, now, for goods with no questions asked, and bring trouble: drink, brawls, thieves and the Crown's attention.

Ships call with an offer and leave if nobody takes it. Selling to one side cools the other. Standing with each side opens things the other never offers: a governor's charter and naval protection, or cheap plunder and sailors who settle. Later, standing should also decide who warns you of a raid and who comes to help.

- **Goods wait for a ship.** Half of what is made goes into the warehouses until they are full, and merchants take the rest. The stock is small on purpose: a full warehouse is something to sell to the next captain, not a second treasury.
- **The town takes sides too.** Standing drifts to what the streets deserve: customs houses and the watch pull it towards the Crown, pubs towards the pirates. A deal is a push, and what you build is the slope.
- **Pirates pay more and cost more.** They bring theft and brawls, the Crown sends inspectors after a deal it hears of, and a town that falls out with the Crown altogether ships at three quarters of the price.
- **Every charter is for good.** Six ranks each ask one question with three answers: the Crown's, the pirates' and the town's own. The first question can be answered any way; later ones ask for standing with the side that offers. Signing gives no standing, so a pile of open questions can't be answered one after the other by a town that never dealt with anybody. The town's own answer is always open and pays a fifth less.
- **An offer is one look away.** It hangs over the mast, where the ship is, and says whose, what and how much. A card has the rest, one ship at a time. Only a captain who takes silence for an answer comes to the player by himself.
- **A deal needs a click.** Nothing is bought or sold without the player. A town that ignores every ship lives as it did before, as long as it has a watch and a customs house: without them its standing with the Crown wears away in a month or two, and its exports suffer.

Goods, levels of standing and charters are in [`src/shared/trade.js`](src/shared/trade.js), and the fourteen kinds of offer in [`src/modules/simulation/offers.js`](src/modules/simulation/offers.js).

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

## Saved towns

- **Nobody should have to think of it.** The town saves itself, also when the page is closed. A copy is for daring plans, a file for safety.
- **A town opens as it was left**, the same trees down and the same ship at anchor, and then lives on the way it would have. Closing the game is never a way to roll the dice again: which ship calls next is settled before you leave.
- **Towns stay good.** A town saved today has to open in every later version of the game. The [architecture guide](ARCHITECTURE.md) says what that asks of a change.

## Order of work

| Step | What it brings | State |
| --- | --- | --- |
| 1 | Four zones with two uses each; food from fishing; shipping through warehouses; town sizes a 1680 port could have | **Done** |
| 2 | Maps with real forests, choosing where to land, farms and food | **Done** |
| 3 | Woodcutting, quarries and building materials; workshops that use them | **Done** |
| 4 | Saving and loading, done after step 5, which changed what a saved town contains | **Done** |
| 5 | Ships with offers, the Crown and the pirates, charters | **Done** |
| 6 | Setbacks | Next |

## Open questions

- **Goods in a warehouse, or flows per week?** Flows are simpler to read; stock makes shortages and raids matter. Food is a flow for now: what the fields give beyond the town's needs goes to waste. Timber and stone are a stock since step 3, and goods for the ships since step 5. Current plan: granaries keep food when bad harvests arrive in step 6.
- **Does the balance hold in play?** In simulated towns the mix wins: on the same ground, a mixed town took in ƒ14,200 a week, one of only earning uses ƒ9,100 and one of only serving uses ƒ3,500. Two hectares of each crop raised the mixed town to ƒ15,700; four of only one crop brought less. A town three times the size with neither fishermen nor fields made ƒ34,000, and with twelve hectares of food crops ƒ43,400. Per 100 plots, a hectare of timber or half a hectare of stone was worth about ƒ1,200 and ƒ800 a week while the town was building and little once it had stopped; a hectare of dye-wood or tobacco brought ƒ1,100 a week in the first weeks and ƒ400 to ƒ500 in the long run; a hectare of copper ƒ2,700, until it was gone. An eager beginner on open ground had 46 houses after four days without a wood and 58 with one. With some 1,250 people, a town that ignored every ship took in ƒ12,400 a week, one that dealt only with the Crown ƒ14,300, one that dealt only with pirates ƒ15,600, and one that dealt with both ƒ17,000 (averages of twelve towns, give or take ƒ300). The order was the same at 700 and at 2,900 people, and with all the gold hidden; at 270 people, pirates alone and both came out level. People play differently from simulations, so the numbers will need another look.
