# Building a room from shared parts

This is the tile plan for Lotus rooms (SSA-26, SSA-27, SSA-15). It is a first pass and the art is provisional.

A room is made of three layers. Pick the layer by what the thing does.

| Layer | Use it for | Changes walking? |
| --- | --- | --- |
| **Terrain** (tiles) | Ground, water, cliffs, walls, trees, counters | Yes |
| **Decorations** (the room's `decor` list) | One-off pictures such as a rug, well, arch or building front | No |
| **Entities** (people, props, chests, exits) | Anything Baba can tap or travel through, anything that blocks by itself, and anything that changes with the story | Yes, where it says so |

## Tilesets

A tileset is a general category, not a place. Rooms keep their own names.

| Tileset | Key | Look | Tiles to paint | First used by |
| --- | --- | --- | --- | --- |
| Beach | `beach` | Surf and pier | water, sand, grass, path, dock, cliff, tree, palm, rock, flowers | Driftwood Cove |
| Village | `village` | Shops and gardens | grass, path, water, bridge, cliff, tree, palm, flowers, roof, wall, door, counter | Honeyblossom Village |
| Interior | `interior` | Planks and furnishings | wall, floor, counter, door | The Boathouse |
| Meadow | `meadow` | Brook and clover | grass, clover, path, water, bridge, cliff, tree, rock, flowers | Breezeclover Meadow |
| Ruins | `ruins` | Dusk crags, marble and petals | grass, marble, petals, water, bridge, cliff, tree, flowers | Signal Hill |

Terrain and borders are shared, so a fix to one shows up in every room that uses it. Any room can use any decoration, whatever its tileset. Ruins is drawn at dusk.

## Make a room

1. Run `npm run dev:editor` and choose **New room**. Pick a tileset and a size. Add a way in from another room.
2. Plan the exits and the routes between them first.
3. In **Tiles**, paint the ground. Borders appear on their own. Then add walls, trees and counters.
4. In **Objects**, place decorations and block the ground under standing ones, then people, props, chests and exits.
5. **Playtest.** Walk to every exit and back. Check that nothing you can see as solid can be walked through, and the reverse.
6. Save, then run `npm test`.

**Room settings** switches the tileset at any time. It never repaints: painted tiles, decorations and entities stay where they are.

## Smart borders

Paint the ground you want. Do not pick edge or corner tiles.

- Borders are drawn where two kinds of ground meet: shores, riverbanks, piers, paths, clover, marble, petals, cliffs and walls. Not every pair has one.
- Straight runs, corners where two sides meet, and diagonal contacts are handled. Where two different borders meet at a corner, both sides are drawn with no corner piece.
- Trees and flowers stand on grass, so they get its borders. Palms and rocks stand on sand if they touch any, otherwise on grass.
- For a curve, step the shape by one or two tiles at a time.
- Borders are only pictures. The tile decides whether Baba can walk there.

## Decorations

A decoration is one picture with a box measured in tiles, counted from the room's top left:

```json
"decor": [
  { "id": "reading_room_rug", "asset": "decor.rug", "x": 3, "y": 4, "w": 8, "h": 3 }
]
```

Each `id` must be unique across the whole game, among decorations and entities. Decorations are drawn in list order, above the ground and below Baba and the entities.

A decoration never blocks by itself, so anything standing needs solid tiles along its bottom row. In **Objects**, select it and choose **Block ground under it**. The editor swaps the open tiles there for solid ones that look the same, in one undo step. `npm test` and the build fail until this is done. Flat things, such as rugs and moss, go on open ground.

Blocked ground stays when its decoration is moved or deleted. Turn on **Solid** in **Tiles** to see it, and paint over it to open it again.

Some recipes to reuse:

- **Rug:** paint `floor`, then place `decor.rug` or `decor.rug_round` on it.
- **Building front:** paint a rectangle of `roof` over `wall` with a `door` at the bottom center, then place `decor.boathouse` over the same box.
- **Market stall or workbench:** paint three `counter` tiles and place `decor.stall` or `decor.workbench` over them. Counters with nothing on them draw as plain counters.
- **Garden bed or fence:** line up the `left`, `middle` and `right` pieces, and choose **Block ground under it** for each. Repeat the middle for a longer run.
- **Ruined arch:** **Block ground under it** blocks the two sides and leaves the middle open. Also make the tiles behind the arch solid. Baba is drawn in front of decorations, so the arch is a place to step into, not walk under.

The part names are listed in [`kits.ts`](src/art/lotus/kits.ts), and [LOTUS-ART.md](LOTUS-ART.md) describes the art.

## Older rooms and saves

- The first tileset names still load and draw as their new category: `harbor_cove` is Beach, `lotus_village` is Village, `teahouse_interior` is Interior, `sunlit_meadow` is Meadow and `lotus_grove` is Ruins. Opening a file does not rewrite them. Choosing a tileset writes the new key.
- Room IDs do not change. `harbor_cove` is still the ID of Driftwood Cove.
- A room without `tileset` is matched from the tiles it lists.
- A room **without** a `decor` list still gets the rugs, building fronts, stalls, benches and wall fittings worked out from its tiles. A room **with** a list, even an empty one, shows only what is listed.
- Custom tile letters stay, such as `~` for water in Driftwood Cove.
- If an update makes a saved position solid, the save opens on the nearest open tile in that room.

## Extend the shared parts

Add to the shared library before making a copy for one room.

| To add | Change |
| --- | --- |
| A decoration | Draw it on `lotus-decor.png` without moving existing frames. Add it to `decorArt` in [`kits.ts`](src/art/lotus/kits.ts). |
| A border between two grounds | Add the pair to the border table in `kits.ts`. A new look also needs a new row at the end of `edgeRows` and of `lotus-edges.png`. |
| A kind of ground | Add its texture and drawing rule in [`lotusEnvironment.ts`](src/art/lotus/lotusEnvironment.ts), its borders in `kits.ts` and its tile in [`tilesets.mjs`](tools/editor/tilesets.mjs). |
| A tileset | Add the category in `kits.ts` and its tile list in `tilesets.mjs`. |

Use original art or art already cleared for public use, and follow [ASSETS.md](ASSETS.md). A change to a shared part can affect several rooms, so look at all of them. Try a new part in a second, different layout. Keep those trial layouts in test data, out of the game.

## Not in this first pass

- Walking behind trees and roofs.
- Room size changes to the five existing places, new rooms or new story.
- Wider footprints for the playground equipment.
- Corner art for every mix of three grounds.
