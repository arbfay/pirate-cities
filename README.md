# Pirate Cities

Build a Mediterranean port in 1680. Lay muddy lanes and cobbled market streets, make room for homes and workshops, and decide how much of the treasury to spend on the next neighbourhood. Riders, coaches and cargo carts follow the roads you build.

![The demo port seen from the water in Pirate Cities](assets/pirate-harbour.jpg)

## Play locally

Use Node.js 24, npm and a desktop browser with WebGL2.

```sh
git clone https://github.com/arbfay/pirate-cities.git
cd pirate-cities
npm ci
npm run dev
```

Open [Pirate Cities](http://127.0.0.1:5180/) and choose **Found a city** for an empty map or **Explore demo city** to take over a busy port.

With the development server running, these links skip the menu.

- [Explore the harbour](http://127.0.0.1:5180/?demo=1&seed=831337&cam=harbour&time=16) on the map shown above.
- [Start on empty land](http://127.0.0.1:5180/?demo=0&seed=831337&quality=low) with lower graphics settings for less powerful computers.

## Build your first neighbourhood

1. Press **1** and click twice to lay a street. Press **G** to snap road points to the grid.
2. Press **2** and paint residential zones along the street. Leave space for shops and workshops so new arrivals can find jobs. Let the clock run while buildings go up.
3. Press **3** to dig a well and build a granary near the homes. Press **5** to check which households they reach.
4. Place a pub near the well. Select it to check the kitchen's water supply, then hover over the treasury to see how much excise the port earns each week.

![A Dockside Pub with the eight port services open in the build menu](assets/port-services.jpg)

## Running the port

| Service | What changes in the city |
| --- | --- |
| Water Well | Fresh water attracts settlers and lets nearby pubs run their kitchens. |
| Granary | A steady grain supply helps families settle and reduces departures during shortages. |
| Dockside Pub | Patrons lift local spirits and pay excise. A pub beyond well range trades at 40% capacity. |
| Church | Full parish coverage halves departures during hardship. |
| Town Watch | Patrols calm pub crowds, reduce theft and raise nearby land values. |
| Treasure Hide | Each hide protects up to ƒ200,000 anywhere in the port. You can still spend the gold. |
| Customs House | Collects duties on staffed shops and workshops within reach. |
| Navigators’ Guild | Trains apprentices over time, increasing customs revenue and demand for merchant offices. |

**Harbour development is next.** The demo's sailing ships and piers are scenery. Customs revenue currently comes from local jobs. Buildable docks, shipyards and cargo voyages that affect the economy are planned.

## Controls

| Action | Input |
| --- | --- |
| Pan / orbit / zoom | WASD or arrow keys / right-drag / mouse wheel |
| Reset camera | Home |
| Roads / zoning / services | 1 / 2 / 3 |
| Demolish / charts | 4 / 5 |
| Rotate a service before placing it | Comma or period |
| Cycle options / cancel | Tab / Esc |
| Pause or resume / change speed | Space / + or − |
| Toggle grid / hide interface | G / H |
| Settings / notifications / shortcuts | O / N / F1 |

## Development

Pirate Cities uses Three.js and Vite. The [architecture guide](ARCHITECTURE.md) describes how the [simulation](src/modules/simulation), [interface](src/modules/ui) and other modules share the world. The [service catalogue](src/shared/portServices.js) defines prices, upkeep, capacities and coverage radii.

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
