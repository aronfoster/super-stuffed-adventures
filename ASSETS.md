# Creative assets and credits

The [MIT license](LICENSE) covers the software and technical documentation. Consult the [asset register](assets/manifest.json) for each creative file's terms. The starter heart icon is explicitly MIT-licensed. The project uses provisional PNGs for characters and illustrated scenes. The map also draws terrain details and water in code. The story is an original retelling of the ancient Lotus Eaters episode in Book 9 of Homer's *Odyssey*. No modern translation, other third-party text, commercial art pack, family reference image or recording is included.

This policy grants no blanket license to future artwork, writing, characters, fonts, music, sound effects or voices. Rights remain with the respective holders except as specified in each grant. Missing or unclear terms mean the file stays out of this public project.

## Review before importing

1. **Keep originals private.** Store purchases, license receipts, editable originals, photos and recordings outside the checkout, for example in a sibling directory called `super-stuffed-assets/`. Never put them in a public branch or CI artifact. Ignore rules are only a backup.
2. **Check both uses.** Verify that the terms permit distributing the individual file in a public Git repository and shipping it in a browser game with downloadable offline copies. Check engine restrictions, changes, attribution and any redistribution conditions. Permission to include an asset in a finished game alone is insufficient for this repository.
3. **Document the source.** Check the exact pack and license version. For adaptations, check the specific translation, illustrations and recording separately. For generated assets, record the tool, applicable terms and any third-party inputs without exposing private references.
4. **Prepare an export.** Use a descriptive, non-identifying filename. Strip author, location and other private metadata. Review the exported file visually or by ear. Put only the reviewed output under `assets/files/`. Vite publishes every file there at the site root.
5. **Add one record per export** in `assets/manifest.json`. Use a public source link or a short original-work description. Keep receipts and private identifiers out of the register.

| Field | Meaning |
| --- | --- |
| `path` | Exact path relative to `assets/files/`, with forward slashes |
| `creator` | Public credit name of the creator or rights holder |
| `source` | Original work, pack and version, or public source URL. Note alterations here |
| `license` | SPDX identifier where available, otherwise the exact named terms and version |
| `evidence` | Public license URL or repository path to the applicable terms |
| `credit` | Required wording or an explicit statement that attribution is optional |

Run `npm run check` to catch missing fields, duplicate records, missing files and unlisted exports. The check cannot establish permission or detect sensitive content. Review those manually.

## What ships

The provisional Lotus Island environment atlas is a compact CC0-1.0 export assembled from selected Kenney and Shade pixel tiles. CC0 permits modified files to be redistributed in this public repository and served as part of the offline game, without required attribution. The build credits the creators, and [`src/art/lotus/lotusEnvironment.ts`](src/art/lotus/lotusEnvironment.ts) maps game keys to the atlas frames.

The build copies the register into `dist/credits.txt` alongside the software license and dependency notices. Check the result with `npm run build`. If terms require a separate license file, visible in-game acknowledgment or other conditions, satisfy those before including the asset. Use a self-made substitute while any permission is unresolved.

## Lotus Screens exports

The [art guide](LOTUS-ART.md) covers the provisional Lotus Screens exports. These project illustrations were created with OpenAI image generation using project character descriptions, then cropped, resized, palette-reduced and stripped of metadata. Only the public game exports belong here. The console and toy bricks are unbranded. No commercial sprite packs were used.

The [OpenAI Services Agreement](https://openai.com/policies/services-agreement/) effective January 1, 2026, section 4.1, covers rights in generated output. These exports are included for this public repository and its downloadable offline game. The project reserves any other rights it holds in the art. The software MIT license and the environment tiles’ CC0 dedication do not extend to these exports.
