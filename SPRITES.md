# Character sprites from a first sketch to a walk cycle

**SSA-3 · Provisional art notes.** Start with one still of Baba Bunny, Bee-Bee and Green Dragon together. The first decision is whether the toys are recognizable at tablet size. Leave the pixel dimensions, poses and movement open until that review.

## First image · local work

Inspect the private references locally. Draw an original late-SNES JRPG scene or use the local Krita and ComfyUI workflow to explore shapes. Keep each character on a separate layer so the chosen pose can be revised or exported without redrawing the party. A rough illustration is enough for this review.

| Character | What should survive a reduction in size |
| --- | --- |
| Baba Bunny | A seated body with wide, drooping ears. Check the span of the ears against the body. |
| Bee-Bee | A brown head, eyes set on the sides and three pairs of legs. Check the far legs in profile. |
| Green Dragon | A long, low silhouette with a relaxed, floppy pose. Leave room for the tail. |

Show the group on a simple background at the intended play size. Ask which toy is which without labels. If a face or silhouette gets lost, try another scale in the same scene at the same zoom. Check how much of the path around the party remains visible. Use a nearest-neighbor enlargement to inspect pixels afterward.

**For the handoff**, keep the layered study and review notes private. Once the owner picks a direction, prepare one clean, full-body Baba Bunny pose on transparency. Record the view, visible width and height, and two or three features to preserve. A finished sprite sheet is unnecessary.

## One-character PixelLab trial

Keep photos, working files and private references local and outside the checkout. For a hosted trial, use only an original, metadata-free export explicitly cleared for that service. If none is cleared, continue locally. Confirm cost with the owner before spending credits or subscribing. PixelLab is optional and stays outside the game and build.

1. **Choose the input.** For an illustration, try *Create from concept + style* in [Create 8-directional sprite](https://www.pixellab.ai/docs/tools/create-8-rotations-pro). An optional, separately cleared pixel-art sample can guide the style. If the pose is already a good pixel sprite, use *Rotate character* instead.
2. **Compare one pose first.** Try a low top-down view. Judge the front view against the local version in the same scene. Compare the ear span, eye spacing and stance. Reject a polished result if it turns the toy into a generic rabbit.
3. **Save the approved front view.** Record its canvas, ground contact point, palette and outline treatment. Try 12–15 visible colors per character, hard transparency and no smoothing. Choose the frame around the silhouette with space for motion. A wide character may need a wider frame at the same game scale.
4. **Review the turns.** Start with front, side and back. Mirror the side only if markings and lighting still read correctly. Keep four directions for the first test even if the tool returns eight. Fix isolated defects in a pixel editor before generating more views.

Reuse the approved rendering style for Bee-Bee and Green Dragon. Give each its own proportions and movement. If a body preset loses legs or changes the dragon's posture, keep the local drawing and edit that view directly.

## Motion and export

- Try a single side-view loop with [Animate with text](https://www.pixellab.ai/docs/tools/animate-with-text-pro) or draw key poses locally. Start by selecting four poses for a walk. Check body weight, foot contact and ear movement at playback speed, including the last-to-first transition. Try a longer loop if the motion feels stiff.
- Let an agent assemble a preview, compare each frame with the saved palette, and flag partial transparency, clipped edges or inconsistent frame sizes. Check the loop by eye for sliding feet, unintended vertical jumps and flickering faces. Repair the affected pixels before expanding to other directions, idles or actions.
- Review the result in motion against light and dark terrain at tablet size. Record which version worked, what needed correction and whether PixelLab saved time over local editing. Keep the separate local automation comparison under SSA-5.
- Follow [ASSETS.md](ASSETS.md) before committing any export. Verify rights for public source distribution and offline play, document the tool and terms, strip metadata and register each approved file. Run `npm ci` and `npm run build` in a clean checkout and check the credits.

For a worked example of planning poses and reusing walk frames, see [SLYNYRD's top-down character tutorial](https://www.slynyrd.com/blog/2019/10/21/pixelblog-22-top-down-character-sprites).
