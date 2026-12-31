# Super Stuffed Adventures

A family-built, single-player JRPG starring Baba Bunny, Bee-Bee, and Green Dragon. The kids who know these toys best are helping design the game.

**Planning the game:** Start with the [planning review guide](PLANNING.md) for decisions and open choices, then sort ideas for each version in the [feature checklist](FEATURES.md).

**Current build** — a pixel-art title screen that runs in a browser and reloads offline. It exercises Phaser, TypeScript, and the production PWA build. There is no playable adventure or narration yet.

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
| `npm run build` | Run checks and produce the static site, credits and offline worker in `dist/` |
| `npm run preview` | Serve the last production build on localhost |

To test offline use, run the build and preview commands. Open the preview, wait for the service worker to activate, then switch the browser to Offline in DevTools and reload. The title should still render. Try both tablet orientations. When testing an updated build, close all tabs for the old preview and reopen it online.

For Android installation tests, use a dedicated HTTPS origin with the build at its root. The intended home is on `foster.cool`. This repository has no deployment workflow.

## Design direction

- **Touch first.** Target Android tablets, with desktop browsers for development. Explore the look of late 16-bit pixel art. The preview's resolution and artwork are provisional.
- **Play before fluent reading.** Include spoken guidance for menus, prompts and other essential text as well as dialogue. Keep text visible and plan for replay and offline listening.
- **Single player first.** Keep game state independent of Phaser and input devices. That leaves room for future multiplayer without requiring accounts or a server now.
- **Design with the kids.** Use the [character sprite notes](SPRITES.md) to compare sketches at tablet size and ask which details make each toy recognizable. Keep the reference photos and playtest notes private.

The game will retell stories from Western literature, mythology, fables and similar sources. Play is turn-based on tile maps with tap-to-walk movement, beginning with one playable character. The first story, the starting character and the remaining mechanics are open. See [PLANNING.md](PLANNING.md) and [FEATURES.md](FEATURES.md).

## Contributing and licensing

Read [AGENTS.md](AGENTS.md) before making changes. The [MIT license](LICENSE) covers the software and associated technical documentation. Creative files have individual terms in the [asset register](assets/manifest.json). See [ASSETS.md](ASSETS.md) before adding art, writing, fonts, music, sound effects or voices.
