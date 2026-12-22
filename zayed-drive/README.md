# Zayed Drive

Free-roam driving in a **1:1 scale Sheikh Zayed City, Egypt**. No missions, no timers: pick a spot and drive, in third person or from the cockpit.

**Phase 1 (this version):** Allegria, Al Rabwa, Al Nozha Street and the central districts down to Arkan, Americana Plaza and Hyper One. About 32 km², 10,400 road segments and 16,900 buildings.

## Play

```bash
npm start          # Node 18+, nothing to install
```

Open <http://localhost:8080>. It also runs on any static host (GitHub Pages, Vercel, Netlify): there is no build step. For hosting, `npm run pack` writes a `dist/` folder with the map bundled into fewer files. Opening `index.html` by double-clicking will not work, because browsers block map loading from `file://`.

| Key | Action | Key | Action |
|---|---|---|---|
| W A S D / arrows | Drive, brake, reverse | M | City map, tap to travel |
| Space | Handbrake | T | Time of day |
| C | Third person / cockpit / bonnet | X | Driver aids on or off |
| Mouse drag | Look around | Q / E, G | Manual shift, back to auto |
| B | Look behind | R / N | Back to road / mute |

Gamepads and touch screens work too.

## What is real and what is not

| Real | Estimated or invented |
|---|---|
| Road layout, one-way streets, street names (Arabic and English) | Road widths and lane counts (typical for each road class) |
| Building footprints and positions | Building heights, colours and facades (almost no height data exists for Zayed) |
| Hills (smoothed satellite elevation) | Trees, lamps, parked cars, shopfront styling |
| Compounds, parks, orchards, golf course, monorail route, gates | The car: the **Saqr V12** is an original design, not a licensed model |

## Change things

See [AGENTS.md](AGENTS.md). It is written for people and for AI models. Common jobs:

- **Add a car:** copy `src/vehicle/cars/saqr-v12.js`, list it in `src/vehicle/cars/index.js`.
- **Add more of Zayed:** add an outline to `tools/zones.json`, then `npm run map:fetch && npm run map:build`.
- **Fix a landmark:** edit `tools/landmarks.json`, then `npm run map:build`.
- **Check your work:** `npm test`.

## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), via [Overture Maps Foundation](https://overturemaps.org), with building footprints from Microsoft and Google Open Buildings. Elevation from [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). Files in `data/` are a derived database under the ODbL: keep this credit if you share the game. Rendering by [three.js](https://threejs.org) (MIT, in `vendor/`).

Place names are used only to label real locations. This project is not affiliated with any business or developer shown.
