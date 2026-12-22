# Working on Zayed Drive

Browser game: plain ES modules + three.js r170 (vendored). No bundler, no npm dependencies, no image or sound files. Textures are painted on canvases at start-up and audio is synthesised.

## Rules that keep it working

1. **1 unit = 1 metre. x = east, y = up, z = south.** Origin is `origin` in `tools/zones.json`; never move it.
2. **Heading** `a`: forward is `(sin a, cos a)` in `(x, z)`. Positive steer and yaw turn **left**. In car space `+x` is the driver's left, `+z` is forward.
3. **`data/` is generated.** Do not hand-edit it: change `tools/*.json` or `tools/build_map.py` and rebuild (about 80 s).
4. **Terrain triangles must match** in `tri_tiles()` (build_map.py) and `Terrain.height()` (terrain.js), or roads will sink into hills.
5. Roads sit 0.15 m (`KERB`) below everything else. Surface ids are shared by build_map.py, ground.js and materials.js.
6. Building kinds 0-8 are shared by build_map.py and `KIND` in buildings.js.
7. Run `npm test` after any change to physics or map data.

## Where things are

| Path | What it does |
|---|---|
| `src/main.js` | Start-up, menu, HUD, main loop |
| `src/core/config.js` | Quality presets |
| `src/core/input.js`, `camera.js`, `audio.js` | Controls, cameras, synthesised sound |
| `src/vehicle/physics.js` | Tyres, gearbox, suspension, collisions (240 Hz) |
| `src/vehicle/cars/` | One file per car: `spec` (numbers) + `build()` (3D model) |
| `src/world/world.js` | Streams 400 m chunks, gates, signs, monorail, bridges |
| `src/world/ground.js`, `buildings.js`, `props.js` | Turn chunk data into geometry |
| `src/world/textures.js`, `materials.js` | Painted textures and shaders |
| `src/world/sky.js` | Times of day, sun, fog |
| `src/world/roads.js` | "Which street / district / surface is this?" |
| `src/ui/map.js` | Minimap and city map |
| `tools/` | Map pipeline, test, dev server |

## Adding a car

Copy `saqr-v12.js` and register it in `cars/index.js`. `build(paintHex)` must return `{ object, body, cabin, wheels[4]{group,steer,spin}, steering, gauges(), setPaint(), setLights(), firstPerson() }`. `spec` drives the physics; `eye` and `hood` place the cameras. Body shape comes from the `LINES` curves. `?car=<id>` in the URL picks a car; a car-select control in the menu still needs adding once there are two. To use a GLB you have rights to, vendor three's `GLTFLoader` and return the same object. Use original designs or models you are licensed to use.

## Adding an area

Add `{ "name", "outline": [[lon, lat], ...] }` to `zones` in `tools/zones.json` (overlap the existing zone slightly so they join), then:

```bash
pip install -r tools/requirements.txt
npm run map:fetch     # downloads to tools/raw/ (git-ignored)
npm run map:build     # add "-- --only 12" for a quick 1-in-12 preview
npm test
```

## Data formats

- `data/world.json`: roads `[class, width, oneway, en, ar, [x,z,...]]`, districts, landmarks, gates, signs, spawns, bridges, monorail, parking.
- `data/height.bin`: uint16 centimetres on a 25 m grid.
- `data/chunks/X_Z.json`: `buildings [kind, height, seed, footprint, {name, style}?]`, shop `signs`, `walls`, `props`.
- `data/chunks/X_Z.bin`: little-endian. `layerCount`, then per layer `surface, verts, indices` + uint16 cm pairs + indices (uint16 padded to 4 bytes, or uint32 if verts >= 65536); then kerbs and lane paint as counted int32 arrays.

`npm run pack` bundles chunks into `dist/data/pack_*.bin` for hosting; `world.js` reads either form. Test it with `node tools/serve.js dist`.

## Debugging

`window.ZD` exposes the running game: `ZD.place(x, z, heading)`, `ZD.toRoad(x, z)`, `ZD.setTime('night')`. URL options: `?q=low|medium|high&time=night&spawn=1&go`.

## Ideas not done yet

Moving traffic, more cars and a garage, the rest of Zayed (districts 7-10, 16, Beverly Hills, Westown), real building heights, traffic lights, speed humps.
