# Super Stuffed Adventures

A family-built, single-player JRPG starring Baba Bunny, Bee-Bee, and Green Dragon. The kids who know these toys best are helping design the game.

**Current build** — a pixel-art title screen and one short, provisional quest, *Starlight Bridge*. It runs in a browser, speaks its prompts where the device has a suitable voice, and can be replayed offline after a first online visit to the production build. The heart and star are stand-ins, and the story, art and mechanics can all change.

## Play Starlight Bridge

A little star is lost. Meet it, find the pink and blue patches, mend the bridge, and take the star home.

- **Start** with the big play button on the title screen. Then tap a place or thing on the map to walk there. A mouse works too.
- **Look for clues.** A glow and a bouncing arrow mark what to tap next. The words on screen say what to do, and a row of pictures shows each finished step.
- **Hear it again** with the speaker button on the title screen, during the quest or at the end. During the quest it also flashes the next goal.
- **Play again** from the ending. Progress is not saved, so replaying, reloading or closing the page starts a new quest.

Speech uses only an English voice that the browser reports as installed on the device. There are no recordings, and the game never chooses an online voice. Without a suitable voice, the words, glow and arrows still guide the whole quest.

## Run locally

Use Node.js 24 and npm on Ubuntu. A clean checkout needs no private art packs, credentials, or backend.

```sh
git clone https://github.com/aronfoster/super-stuffed-adventures.git
cd super-stuffed-adventures
npm ci
npm run dev
```

Open the local URL Vite prints. The development server leaves the service worker off so edits show up immediately.

| Command | Purpose |
| --- | --- |
| `npm run check` | Type-check the app and compare the asset inventory with the files on disk |
| `npm test` | Test the quest rules, walking routes and spoken-prompt handling (with a fake voice engine) |
| `npm run build` | Run checks and tests, then produce the static site, credits and offline worker in `dist/` |
| `npm run preview` | Serve the last production build on localhost |

To test offline use, run the build and preview commands. Open the preview, wait for the service worker to activate, then switch the browser to Offline in DevTools and reload. The title should render and the quest should play through to the end. Try both tablet orientations. Offline speech still needs an installed English voice. When testing an updated build, close all tabs for the old preview and reopen it online.

**Still to check on a physical Android tablet:** touch, spoken prompts, both orientations, installation and offline play. Browser emulation cannot confirm these.

For Android installation tests, use a dedicated HTTPS origin with the build at its root. The intended home is on `foster.cool`. This repository has no deployment workflow.

## Design direction

- **Touch first.** Target Android tablets, with desktop browsers for development. Explore the look of late 16-bit pixel art. The preview's resolution and artwork are provisional.
- **Play before fluent reading.** Include spoken guidance for menus, prompts and other essential text as well as dialogue. Keep text visible and plan for replay and offline listening.
- **Single player first.** Keep game state independent of Phaser and input devices. That leaves room for future multiplayer without requiring accounts or a server now.
- **Design with the kids.** Use the [character sprite notes](SPRITES.md) to compare sketches at tablet size and ask which details make each toy recognizable. Keep the reference photos and playtest notes private.

Retelling classic Western literature is one direction under consideration. The first story, character roles and mechanics are open.

## Contributing and licensing

Read [AGENTS.md](AGENTS.md) before making changes. The [MIT license](LICENSE) covers the software and associated technical documentation. Creative files have individual terms in the [asset register](assets/manifest.json). See [ASSETS.md](ASSETS.md) before adding art, writing, fonts, music, sound effects or voices.
