# Lotus Screens art guide

**SSA-8 · Provisional PNGs for the SSA-12 story.** Party, enemy, prop and NPC keys go in `asset`. Use the same character key for `portrait`. Changing a sprite does not change dialogue, collision, inventory or quest state.

The screens story keeps the original IDs for saved games and the battle lab. [Sprite aliases](src/art/lotus/characters.ts) match these IDs to the new art. The [world data](src/data/world.json) lists optional `artVariants` for field sprites and dialogue portraits. When a flag is set, the view substitutes the matching picture without changing the saved entity or its interactions.

| Story event | Visible change |
| --- | --- |
| Pick up the Legos | The chest with bricks opens. |
| Deliver the Legos | Bee-Bee leaves his tablet in the village and appears in the meadow without it. |
| Fix a piece of equipment | Its sign disappears and the repaired frame replaces the broken one. The three repairs are independent. |
| Open the route to Signal Hill | Green Dragon puts down his tablet. |
| Defeat the Giant Lotus Screen | Villagers put down their screens and the spare tablet goes dark. |
| Sail home | The ship at the dock stays repaired during exploration. |

## Story and battles

| Opening | Temptation | Ending |
| --- | --- | --- |
| ![Baba beside a wreck](assets/files/lotus-opening.png) | ![A tablet on the couch](assets/files/lotus-temptation.png) | ![Friends sailing home](assets/files/lotus-ending.png) |
| `backdrop.opening` | `backdrop.temptation` | `backdrop.ending` |

Story panels are 512×288. Use a `backdrop` step to show one and set its asset to `null` to return to the map. The earlier keys `backdrop.arrival`, `backdrop.dream_nest` and `backdrop.sail_home` also work.

| Cove | Playground | Grove | Boathouse |
| --- | --- | --- | --- |
| ![Beach](assets/files/lotus-cove.png) | ![Playground](assets/files/lotus-meadow.png) | ![Twilight grove](assets/files/lotus-grove.png) | ![Workshop](assets/files/lotus-boathouse.png) |
| `backdrop.cove` | `backdrop.meadow` | `backdrop.grove` | `backdrop.boathouse` |

Battle backgrounds and the [title](assets/files/lotus-title.png) are 384×216. Battles crop to fill the screen. Story illustrations fit above the dialogue.

## Cast and combat

![Party](assets/files/lotus-party.png)
![Enemies](assets/files/lotus-enemies.png)

- **Party** uses `baba`, `beebee` and `green_dragon`. The first two rows show field poses and the tablet. Row three contains portraits and a cheer. Row four holds Baba's idle, attack, hurt and down poses. Only Baba is playable.
- **Walking** passes `up`, `down`, `left`, `right`, `up-left`, `up-right`, `down-left` or `down-right` to `drawSprite`. The provisional field sheet uses the corresponding side view for each diagonal until dedicated frames are available.
- **Enemies** run left to right as `television`, `gaming_system`, `video_tablet` and `interactive_ad`. Rows show idle, attack and hurt. Small enemies fade out on the hurt frame.
- **Boss** uses `lotus_screen`. Its four frames follow Baba's battle order. Use `prop.screen_off` for the powered-down screen on the map.

![Lotus Screen](assets/files/lotus-boss.png)

![Effects](assets/files/lotus-effects.png)

Effects run left to right as `fx.spark` (also hit and thump), `fx.wind`, `fx.heal` and `fx.glitch` (also petal and vine).

## Map art

The map still uses 16×16 cells. Edit the tile letters and legend in [maps.json](src/data/maps.json) to change the layout. Swap the PNG frames in place to change the look. [The map adapter](src/art/lotus/lotusEnvironment.ts) lists the swatches and fixture rectangles.

| Ground | Transitions | Scenery | Buildings and details |
| --- | --- | --- | --- |
| ![Terrain swatches](assets/files/lotus-environment.png) | ![Edges and corners](assets/files/lotus-edges.png) | ![Island scenery](assets/files/lotus-scenery.png) | ![Village and workshop](assets/files/lotus-village.png) |
| 256×256 | 72×48 | 128×128 | 128×160 |

- **Ground** uses 64×64 swatches. Each continues over four tiles in each direction. The encounter zones include the cove and village grass, meadow clover and Signal Hill petals. Maps with `tile.petals` in the legend use twilight water, cliffs and foliage.
- **Transitions** have one row each for surf, grassy path, riverbank, marble, pier and sand on a path. Each row holds four 16×8 north edges and one 8×8 northwest corner. The renderer rotates them to fit neighboring tiles.
- **Scenery** uses 32×32 cells. The last row includes `chest.closed`, `chest.open` and `prop.sign`. Their field sprites share the same tap handling as the cast.
- **Buildings and details** include the boathouse facade, workshop, rug, benches, dock posts, exit arrow, water animation and shadow. For the facade, place a rectangular roof over same-width walls with the door centered in the bottom row. The current footprint is seven tiles wide by four high. Use a three-tile counter for a stall outside or a bench inside. The rug fits a rectangle of rug tiles.

## Island

![Repair pairs and props](assets/files/lotus-props.png)

| Column 1 | Column 2 | Column 3 | Column 4 |
| --- | --- | --- | --- |
| `prop.ship_damaged` | `prop.ship_repaired` | `prop.boathouse` | `prop.oars` |
| `prop.jungle_gym_broken` | `prop.jungle_gym_repaired` | `prop.trampoline_broken` | `prop.trampoline_repaired` |
| `prop.swings_broken` | `prop.swings_repaired` | `prop.couch` | `prop.stall` |
| `prop.brick_red` | `prop.brick_blue` | `prop.brick_yellow` | `prop.workbench` |
| `chest.bricks` | `beebee_screen` | `green_dragon_screen` | `prop.tablet_off` |

The loose `prop.tablet` is in the party sheet. Place art at the bottom center of an entity's footprint. The ship, play equipment and stall span three tiles, the boathouse four. Sprites can extend past the collision footprint. Taps on opaque pixels also select the prop. Use separate entity IDs with complementary conditions for a repair. This example uses a wider footprint than the current meadow.

```json
[
  { "id": "swings_before", "x": 4, "y": 5, "w": 3, "asset": "prop.swings_broken", "when": { "notFlags": ["fixed_swings"] } },
  { "id": "swings_after", "x": 4, "y": 5, "w": 3, "asset": "prop.swings_repaired", "when": { "flags": ["fixed_swings"] } }
]
```

![Villagers](assets/files/lotus-villagers.png)
![Field sprites](assets/files/lotus-field.png)

| With screen | Without screen |
| --- | --- |
| `npc.babysitter_screen` | `npc.babysitter` |
| `npc.red_screen` | `npc.red` |
| `npc.lilac_screen` | `npc.lilac` |
| `npc.cap_screen` | `npc.cap` |
| `npc.shopkeeper_screen` | `npc.shopkeeper` |
| `npc.sailor_screen` | `npc.sailor` |

## Replacing a frame

Keep the transparent PNGs in [assets/files](assets/files/). The character, prop and effect sheets have four columns of square cells. Boss cells are 96 px, field cells 32 px and the rest 64 px. For terrain and buildings, use the layouts under [Map art](#map-art). Keep the feet at the bottom center. Update the matching small field copy for the first two party rows and all three villager rows. Baba's side view mirrors for left. Check both poses at map size.

For a layout change, update [sprite lookups](src/art/lotus/characters.ts), [backdrops](src/art/lotus/scenery.ts) or [effects](src/art/lotus/effects.css). Follow [the asset policy](ASSETS.md) and update the register. Run `npm run build` and `npm run test:browser`. The build includes the PNG bytes in the offline cache version.
