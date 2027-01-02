# Super Stuffed Adventures

A family-built, single-player JRPG starring Baba Bunny, Bee-Bee, and Green Dragon. The kids who know these toys best are helping design the game. See the [planning guide](PLANNING.md) and [feature checklist](FEATURES.md).

**Story draft: The Island of Lotus Eaters.** The ship has a hole. Bee-Bee and Green Dragon go for planks and nails while Baba Bunny gets to work. When they don't come back, Baba finds an island full of happy people watching endless shows and playing endless games. Can he get his friends to put down their Lotus Screens? [V1.md](V1.md) has the walkthrough, story decisions and feature checklist.

The draft takes its premise from the Lotus Eaters in Book 9 of Homer's *Odyssey*. Screen time takes the place of the lotus. Everything runs locally, including the pretend screens.

## Play it

Use Node.js 24 and npm on Ubuntu. A clean checkout needs no private art packs, credentials, or backend.

```sh
git clone https://github.com/aronfoster/super-stuffed-adventures.git
cd super-stuffed-adventures
npm ci
npm run dev
```

Open the local URL that Vite prints and choose **New Game**. To play from the beginning without replacing an older save, use a fresh browser profile. **Continue** keeps your progress, so it can skip new scenes added before your checkpoint.

- **Walk:** Tap a tile. Baba walks in eight directions and finds a route around obstacles. Tap a person, sign, or chest to walk over and use it. On a desktop, press two arrow keys together to walk diagonally.
- **Choose a route:** In **Settings › Tap to walk**, **Prefer roads** (the default) can take a longer path to reduce danger. **Shortest route** chooses the least walking distance regardless of danger. Both use the same encounter rules.
- **Watch for battles:** After meeting Nori, look for the swords. More swords mean a battle is closer. One arrow means danger grows at half speed on a road, two mean full speed off road. Roads can still lead to battles. A pause sign means you're safe here. See the examples in Settings.
- **Read:** Tap **Next** to continue a conversation. While exploring, the goal bar at the bottom shows the place and the next goal. Baba's HP, MP, and the **Menu** button are at the top.
- **Playground:** Open the chest across the north bridge for Legos. The three signs in the meadow mark broken equipment. Tap each sign and choose **Repair**. Each fix saves immediately. Each sign disappears as the equipment is repaired.
- **Battle:** Pick a command, then tap a target if asked. The strip at the top shows the turn order. Watch for a shield and a gold **Defend** button when an enemy winds up a big hit. Defend halves incoming damage until Baba's next turn. The outline shows who is guarding.
- **Menu:** Use **Menu**, or Escape on a desktop. **Party** shows how everyone is doing. Tap Baba for his stats, skills, and gear, and tap any number to see the math. **Items** holds supplies, spare gear, and treasures. **Adventure** shows the goal and journal. **System** has Save, Load, Settings, and the title screen. Menu also works during battle, for looking only.
- **Recovery:** Use a Sm Healing Potion for HP, a Small Mana Potion for MP, or a Small Elixir for both. Healing skills also work between battles: open Baba's Status and tap the skill. A Phoenix Feather works automatically if Baba is knocked out. Look for supplies in **Items** or at Pip's shop.
- **If Baba loses:** In practice, including screen encounters in the cove, village and meadow, Baba carries on with 1 HP and no rewards. Items used stay spent. After a normal defeat, choose **Try again** or **Go somewhere safe**. Either choice restores items used in that fight, refills HP and MP, and gives Baba a little experience.

| Command | Purpose |
| --- | --- |
| `npm run check` | Type-check the app and compare the asset register with the files on disk |
| `npm test` | Run the rules, data, save, and storage tests without a browser. These include whole-story playthroughs |
| `npm run build` | Run the checks and tests, then produce the static site, credits, and offline worker in `dist/` |
| `npm run test:browser` | After building, run the Playwright suite in a touch-enabled browser |
| `npm run dev:menu` | Open the development-only menu preview with a sample party |
| `npm run dev:battle` | Open the development-only battle lab for manual testing |
| `npm run dev:editor` | Open the development-only [room editor](#edit-rooms-and-dialogue) |
| `npm run preview` | Serve the last production build on localhost |

The development server leaves the service worker off, so edits show up immediately.

### Browser testing

Add Playwright coverage in `tests/browser/` for every new player-facing feature, along with `npm test` coverage for new rules behavior. In a clean checkout, run `npm ci`, `npm run build` (which runs `npm test`), then `npm run test:browser`. Browser tests use installed Chrome (or set `CHROME_PATH` to a Chrome or Chromium executable) and run against local servers in fresh browser contexts with isolated storage. Use `PWDEBUG=1 npm run test:browser` to step through taps in the Playwright Inspector. `npm test` and `npm run build` need no browser.

To diagnose a play session, append `#debug` to the game URL, enable **Verbose** in the Chrome DevTools Console, and reproduce the issue. Look for `[ssa] action` and `[ssa] beat` entries. Remove `#debug` to stop logging. Logs stay in the console; nothing is uploaded.

### Edit rooms and dialogue

Run `npm run dev:editor` to paint tiles, place objects and edit dialogue without touching JSON. It opens `/tools/editor.html` in your browser. Chrome or Edge on a computer can save straight into the game.

1. Choose a **Room**, then **Tiles**, **Objects** or **Dialogue**. **New room** makes one from a tileset and size you pick. It can add a way in from a room you choose, with an exit back. Add people, things and decorations to it in **Objects**.
2. Choose **Playtest** to try unsaved changes in the real game. Baba starts in the current room, just after the opening story. Playtest saves are thrown away. **Back to editor** returns to your work.
3. Choose **Save**. The first time, pick this checkout, its `src/data` folder, or another folder and allow changes. Only `maps.json` and `story.json` are written, and unchanged lines stay as they were. Picking a plain folder without `maps.json` and `story.json` asks before creating a complete pair there; folders with only one file or unrelated JSON are refused so nothing is overwritten by mistake.
4. Look at the checks in the bottom corner, then run `npm test` before sharing.

- **Save As & backups:** Use **Files › Save As…** any time (even with no unsaved changes) to choose a new destination folder; the active folder is shown in the footer. Save and Save As use the files as they were when you pressed the button. Later edits stay unsaved. Before replacing existing files, the editor writes a verified backup of both previous files into `.ssa-backups/` inside that folder (gitignored). It keeps the latest 10 complete backups, including any kept after a failed write. To restore a backup, use **Files › Open JSON files…** to load `maps.json` and `story.json` from a snapshot inside `.ssa-backups/` (one undoable step that keeps your active folder), then choose **Save** in your project folder. Do not open a `.ssa-backups/` snapshot with **Files › Open game folder…**, as that switches the active save folder to the archive.

- **Brush sizes** from 1×1 to 7×7 are beside the paint tools. One drag is one undo step.
- **Room settings** changes the tileset, the terrain outside the room and the size. Each change shows at once and is one undo step.
- **Decorations** are in **Objects** too, grouped by category. They never block the way by themselves. If a standing one is on open ground, the editor warns you, and `npm test` and `npm run build` fail until you select it and choose **Block ground under it**. That makes the ground solid without changing how it looks. It refuses if that would cut off open ground, an exit, a person or a chest. If you then move or delete the decoration, paint over the old spot in **Tiles** to open it again. Adding the first decoration to an older room turns its automatic pictures, such as a rug, into decorations you can edit.
- **Undo** covers every edit, including New room and Open JSON files. Ctrl+Z, Ctrl+Shift+Z and Ctrl+S work too.
- **If either file changed outside the editor,** Save stops and names the changed files, even on the first Save to a different checkout. You can keep editing, download your version or load the changed files. Loading writes nothing. The next Save checks the combined maps and story again.
- **Open game folder** switches folders and loads changed files. It asks first if that would replace your edits. Loading changed files from a folder clears earlier undo history. Edits to other files stay in place, and one Undo brings back any edits the load replaced.
- **Unsaved work** is kept in this browser and comes back when you reopen the editor. Use one editor tab at a time.
- **In other browsers,** Save becomes **Download**. Put the downloaded files in `src/data`. **Files › Open JSON files** brings them back into any editor as one undoable change.
- **Every room needs a way in.** You can paint and playtest a room without one, but `npm test` and `npm run build` fail until something leads there. Save warns you first. Choose the room, then **Connect room**, to add a pair of exits.
- **Check the way back, too.** A one-way exit needs a free tile to land on. The editor warns if a room can be entered but has no route back to the starting room. Add an exit in **Objects**.
- **Not in the editor yet:** deleting rooms, conditions, battles and the opening scene.

**Tilesets** are general categories: Beach, Village, Interior, Meadow and Ruins. A tileset sets the tiles you can paint with, the mood (dusk in Ruins) and whether the room is indoors. Borders between kinds of ground are drawn for you, and one-off pictures such as rugs are placed as decorations. See [Building a room from shared parts](TILES.md).

- `maps.json` stores the choice as `tileset`: `beach`, `village`, `interior`, `meadow` or `ruins`. [The first names](TILES.md#older-rooms-and-saves) still work. Rooms without one are matched by the tiles in their `legend`.
- Each kind of tile has one letter in every set, such as `w` for water and `p` for path. A room that already uses another letter keeps it, as Driftwood Cove does with `~` for water. If an imported tile has taken a letter, the new tile gets a free one.
- Switching never repaints anything. Tiles the new set lacks keep their letter, look and walking rules, and stay in the palette while the room uses them. Hand-made tiles always stay. If you paint nothing in between, switching back leaves nothing to save. The exception is a room stored under a first name, such as `lotus_village`: it keeps its new key, and the order of its `legend` can change. Its tiles and how it plays stay the same.
- `outside` is `water`, `grass`, `sand`, `darkness` or `floor`. Leave it out for the usual: darkness indoors, water elsewhere.

**Room size** can be up to 250 tiles on a side and 16,384 tiles in total, such as 128 by 128. The game draws a whole room as one picture, and this keeps it near 17 MB and under 4,096 pixels a side for tablets. Resizing adds or removes space at the right and bottom, so nothing moves. If moving an edge would turn an automatic exit arrow, the editor saves its current direction. Choose **Auto** in **Objects** to follow the new edges. Outdoor rooms need at least 21 by 13 tiles. The checks note a room that is too small, such as The Boathouse moved outdoors. Resizing asks before removing painted tiles and refuses to cut off an object or a place where people arrive.

The editor is excluded from the production build. Its code is in [`tools/editor/`](tools/editor/): `main.mjs` is the shell, `document.mjs` holds the data, undo and checks, and `tilesets.mjs` lists the tilesets. `tiles.mjs` draws the map for the Tiles and Objects tabs, `objects.mjs` is the Objects panel, and `dialogue.mjs` is the Dialogue tab.

### Manual battle testing

Run `npm run dev:battle`, choose an encounter, then choose **Start battle**. You can set the level, equip gear, adjust HP and MP, and add a consumable. The form shows available skills and full HP and MP for that setup. For a direct link, append `/tools/battle.html?encounter=practice_sparring&hp=1&mp=2&item=sun_berry_tart#debug` to the dev server's origin. Omit `hp` and `mp` to start at full strength. For a geared boss fight, use `/tools/battle.html?encounter=boss_great_lotus&level=4&gear.hat=star_bonnet&gear.tool=sunbeam_bell_staff&gear.charm=patchwork_charm#debug`.

**Restart** repeats the same setup; **Change setup** returns to the form. Every run starts with fresh, isolated in-memory storage for saves and settings. The lab is development-only and is excluded from the production build.

### Manual menu testing

Run `npm run dev:menu` to play the real engine and menu with one to three sample heroes, six stats, and Gem and Ribbon slots. Use it for the [walkthroughs](PLANNING.md#try-the-decisions). Choose the party size, the world, field or battle, and whether there is any spare gear. **Reset demo** starts over. Saves and settings stay in memory until the page reloads. Gem and Ribbon effects are text only, because their rules are undecided. The sample numbers belong to [`tools/menu-data.mjs`](tools/menu-data.mjs), not the game, and the production build leaves the page out.

## Speech, saves, and offline play

- **No speech in this version.** By owner decision, V1 uses on-screen text only. Narration for beginning readers remains a goal for a later version. **Text size**, **Movement** and **Tap to walk** can be changed under Settings.
- **One save on this device.** The game saves automatically when you travel, before battles, and after important moments. It also saves when the app is hidden while Baba is exploring and standing still. For now, manual saves are available only during exploration: Menu › System › **Save now**. There is no saving during battle. **Continue** from the pre-battle checkpoint starts the fight over. The browser keeps an older save as a backup. If a story scene can't resume after an update, **Continue** can use a working backup. There are no accounts, cloud copies, or export. Clearing the site's data, uninstalling the app, or switching browsers or devices loses the game. Private browsing may block saving. The game shows a message when that happens.
- **If another tab saves while you're playing.** This tab's next save is blocked. Choose **Reload save** to pick up the saved progress and leave this tab's unsaved progress behind. If there's no save you can load, the game offers **Go to title** instead. **Keep playing** lets you carry on without saving. You can check again for a save to reload with **Save now**.
- **If the game asks you to update.** Your save is from a newer version. Update the game to continue.
- **Starting over.** **New Game** asks before it replaces the saved game.
- **Offline.** Only the production build works offline. Run `npm run build` and `npm run preview`, open the preview once while online, and wait for the service worker to activate. Then reload with DevTools set to Offline. When testing a new build, close every tab of the old preview and reopen it online so the update takes effect.
- For Android installation tests, use a dedicated HTTPS origin with the build at its root. The intended home is on `foster.cool`. This repository has no deployment workflow.

## How the game is put together

The engine, UI, and map renderer can run a different game with its own data, art, and storage. The rules can be tested without a screen.

| Path | Contents |
| --- | --- |
| [`src/data/`](src/data/) | Portable Lotus content as plain JSON: maps as rows of tile letters with a legend, people and chests, items and shops, heroes and skills, enemies and encounters, quests, and scripted scenes |
| [`src/engine/`](src/engine/) | Rules, routing, battles, quests, save formats, and data validation. No browser or Phaser code |
| [`src/map/`](src/map/) | Phaser rendering, camera, and map tap handling; the renderer gets game-specific drawing from a `GameArt` adapter |
| [`src/ui/`](src/ui/) | Screens, menus, battle controls, settings, and the storage interface |
| [`src/art/lotus/`](src/art/lotus/) | Authored Lotus art adapter: title and map art, atlas frames, portraits, battle sprites, and backdrops |

To run another game, call `launch` from [`src/launch.ts`](src/launch.ts) on a page with `#world`, `#ui`, and `#notices`. Pass `data` (`GameData`), `art` (`GameArt`), `storageKeys`, and a `storage` function. An optional `state` starts directly in play. [`src/main.ts`](src/main.ts) supplies the Lotus data and art, uses browser storage, and registers the production service worker. The [independence test](tests/browser/independence.test.mjs) builds and plays a separate game without Lotus content.

Data refers to art by descriptive keys. Gear slots are data too: define slot IDs and display labels in `slots` (see [`src/data/items.json`](src/data/items.json)) and reference the IDs from equipment items. The rules validate those IDs and the menu reads the slots and labels from the game data. Optional fields add plural slot names (`slotPlurals`), a Magic stat, effect text for gear, and item pictures (`asset`, drawn by `GameArt.getItemIcon`). The Lotus game has five stats and three slots. Menu previews run the same rules as the real action on a copy of the game state (`Game.preview`).

A save is a small JSON file with a format version. It holds the game state, such as position, bag, gear, coins, levels, quest stages, story flags, and opened chests, and it refers to game content by ID. Loading can drop removed items from the bag or gear. If a pending story scene no longer works with the current game data, the checkpoint is rejected so the game can try the backup. This build writes format 3 with diagonal facing and accumulated danger. Format 1 and 2 saves load with zero danger. Earlier builds require an update to open new saves. The pre-battle autosave stores the checkpoint rather than the fight in progress. `npm test` checks that every reference in the data resolves and that the story can be finished.

### Replacing art

- **Tiles and scenery** use [four PNG sheets](LOTUS-ART.md#map-art). The renderer selects ground and edge frames from the map legend, and draws each room's [decorations](TILES.md#decorations). The 16 px movement grid is independent of the art.
- **Lotus Screens placeholders:** The [PNG gallery and key guide](LOTUS-ART.md) covers the cast, screen enemies, repair pairs, effects and scene art. The story flags switch the pictures as the crew fixes the playground and ship and the islanders put down their screens.
- **Gear** has no graphics in V1. It changes stats only.
- Before adding or replacing any file, follow [ASSETS.md](ASSETS.md), add a record to the [asset register](assets/manifest.json), and run `npm run check`.

## Credits

- **Story:** An original retelling, inspired by the Lotus Eaters in Book 9 of Homer's *Odyssey*.
- **Art** includes provisional AI-assisted project illustrations for the maps, characters, props, battles and story. See [ASSETS.md](ASSETS.md) and the [asset register](assets/manifest.json) for sources and terms. The build writes credits to `dist/credits.txt`.

## Design direction

The menu and every other player-facing screen follow the approved Fine gold design. See [the decisions and walkthroughs](PLANNING.md#party-combat-and-equipment). Open [SSA-Fine-Gold.html](docs/SSA-Fine-Gold.html) directly in a browser to try it offline. This standalone example is the visual reference, separate from the game's own menu.

- **Touch first.** Android tablets are the target, with desktop browsers for development. The look draws on late 16-bit pixel art. The resolution and artwork are provisional.
- **Play before fluent reading.** Spoken guidance with visible text is still the goal. It is deferred from V1 by owner decision.
- **Single player first.** Game state is independent of Phaser and input devices. That leaves room for future multiplayer without accounts or a server now.
- **Design with the kids.** Use the [character sprite notes](SPRITES.md) to compare sketches at tablet size and ask which details make each toy recognizable. Keep the reference photos and playtest notes private.

The game retells stories from Western literature, mythology, fables, and similar sources. Play is turn-based on tile maps with tap-to-walk movement, beginning with one playable character.

The V1 preview lets us try the screen-time retelling with Baba Bunny as the hero. The Boathouse, battles and items retain their original internal IDs for save and battle lab compatibility. For example, `sun_berry_tart` selects the Small Elixir. [`resumeStory`](src/data/resume.ts) maps the two previous drafts' quest stages to the current story before the engine checks pending dialogue and rewards.

## Contributing and licensing

Read [AGENTS.md](AGENTS.md) before making changes. The [MIT license](LICENSE) covers the software and associated technical documentation. Creative files have individual terms in the [asset register](assets/manifest.json). See [ASSETS.md](ASSETS.md) before adding art, writing, fonts, music, sound effects, or voices.
