# Working on Super Stuffed Adventures

Read [README.md](README.md) and [ASSETS.md](ASSETS.md) first. These instructions apply throughout this public repository.

## Track work

Use YouTrack project `SSA` for tasks and decisions. Check for an existing issue before creating one. Reference the issue key in pull requests and record results and open questions on the issue. Keep private links and local details out of public discussion.

## Keep the creative decisions open

- The current goal is a single-player, touch-first Phaser and TypeScript PWA for Android tablets. Keep the public build self-contained and usable offline.
- The family is co-designing the game. Start with Baba Bunny, Bee-Bee and Green Dragon. See [SPRITES.md](SPRITES.md) for the provisional art workflow. Leave the story, character roles, visual designs and game mechanics open until the owner chooses them. Label experiments as provisional.
- Treat spoken access as a requirement for independent play. For each new screen, identify what a beginning reader must understand, how to hear it again, and what still works offline. Keep visible text alongside speech. Flag missing narration explicitly.

## Protect private material

- Keep machine-specific notes and personal paths outside the checkout. For work with private originals, capture `git config --local --path --get ssa.assetWorkspace` without printing its value. If configured, read `AGENTS.md` in that directory. If unavailable, use original placeholders. The game and CI must work without this setting.
- Keep family names, ages, photos, recordings, personal histories, purchase records and private links out of the checkout, issues, PRs, logs, test fixtures and screenshots. Use fictional names or anonymous test data. Review filenames and metadata too.
- Use only cleared public exports. Keep source packs and reference material outside the repository. Do not upload them to external services or commit them, even temporarily.
- Before adding any creative file, check its terms and update the asset register. An unresolved asset can be replaced with an original placeholder. Do not make clean builds depend on local files.
- Ask the owner before introducing data collection, external services, paid tools or changes to licensing or publication scope.

## PixelLab on chatgpt.com only

This section applies only to ChatGPT running on `chatgpt.com`. Skip it on `claude.com`, in all CLIs (including Codex CLI), and in other clients.

- Use the private PixelLab MCP plugin for pixel art generation, animation and asset management. Check existing project assets in PixelLab before generating replacements.
- Get the owner's explicit approval for the cost before spending any generation credits. Follow [SPRITES.md](SPRITES.md) for input clearance and [ASSETS.md](ASSETS.md) for public exports.

## Implementation

- Keep the first version local and single-player. Represent durable state with serializable data. Keep the engine, UI and map renderer reusable with different game data, gear slots and art. Keep rules independent of Phaser, browser storage and input. Defer networking.
- Use npm and keep the lockfile in sync. Keep tools runnable on Ubuntu. Put project source in `src/`, build utilities in `tools/` and approved creative exports in `assets/files/`.
- The production build caches the whole preview. Check the download size and update behavior before adding substantial audio or graphics. Keep the worker scoped to this project's origin and cache names.
- Keep changes focused. Add rules tests for new rules behavior and Playwright coverage for every new player-facing feature. Record consequential decisions in the relevant documentation.

## Verification and handoff

1. Read the task, relevant discussions and current branch changes before editing. Preserve owner decisions and unrelated work.
2. For code or asset changes, run `npm ci` in a clean checkout, then `npm run build` (which runs the rules tests) and `npm run test:browser`. For UI or PWA changes, test the built preview online and offline in both orientations. Distinguish browser emulation from physical tablet tests.
3. Review the diff and staged file list for private material, missing credits and accidental generated output. Describe what changed, what was tested and what remains uncertain.
4. Use a topic branch and PR. Check CI on the proposed commit. Obtain explicit owner approval before merging or deploying. Do not change hosting or the separate genealogy service as part of routine game development.
