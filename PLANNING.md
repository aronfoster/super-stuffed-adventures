# Planning review guide

**Skip to:** [Decisions](#confirmed-decisions) | [Stories](#story-sources-to-choose-from) | [Features](FEATURES.md#jump-to-a-section) | [Size estimates (optional)](#size-of-a-complete-game)

What is decided, what needs a choice, and earlier ideas worth keeping. Listing an idea does not schedule it for any version.

**How to review:** Choose a few stories or features, in any order. Change the Pick column, or reply with IDs such as `SRC07: Maybe`. Leave the rest `Unsorted`.

| Pick | Meaning |
| --- | --- |
| `Unsorted` | Awaiting review |
| `V1` | Work on it for the first version |
| `V2` | Work on it for the second version |
| `Later` | Wanted at some point after V2 |
| `Maybe` | Keep considering it |
| `Never` | Leave it out of the game |

## Confirmed decisions

- **Story:** Play the adventure straight. Draw on Western history, mythology, literature and fables. The Island of Lotus Eaters is the first preview. The heroes need no explanation for being alive.
- **Play:** Play is turn-based, with no real-time mechanics.
- **Maps:** Maps are built from tiles, and the player taps to walk. *Final Fantasy VI* is a style reference for maps only.
- **Start:** Begin with one playable character (Baba Bunny in the preview). Support up to three active heroes.
- **Saving (SAV04, locked):** No saving during battle. The pre-battle autosave (SAV05) stays; **Continue** from it starts the fight over.
- **Friendly practice losses (SAV06):** In friendly bouts, including meadow fights, Baba carries on with 1 HP. Normal defeats offer a retry or a return to safety.

## Party, combat and equipment

**Approved direction (SSA-17 and SSA-18). The menu is in the game (SSA-25).** The player should be able to spot a friend in trouble, decide what would help and get back to the adventure. A child learning to read can follow the portraits and meters. A child learning arithmetic can check every number behind a decision. Both use the same menu.

[**Try the Fine gold menu**](docs/SSA-Fine-Gold.html) · Download the raw HTML or open the file from a checkout in a browser. It works offline. Try the [walkthroughs](#try-the-decisions) in both orientations. Use the decisions here for behavior and the example for visual hierarchy and interaction. The sample content, dimensions and code are illustrative.

[V1](V1.md) uses this menu with one playable hero, five stats, three equipment slots and its existing saves. Its damaging skills use Attack. The menu also supports six stats, one Gem and one Ribbon slot, and up to three heroes. Try those with `npm run dev:menu`, which plays the walkthroughs below on the real engine. The Magic stat and Gem and Ribbon effects have no battle rules yet. Moving the game to them needs the separate decisions listed under [open questions](#open-menu-questions).

### Six character stats

| Stat | What the player needs to know |
| --- | --- |
| HP | Health left and maximum health |
| MP | Magic points left to spend on skills and the maximum available |
| Attack | Strength of physical attacks |
| Magic | Strength of magical attacks |
| Defense | Protection against both physical and magical damage |
| Speed | Determines turn order |

Separate power from cost so spending MP doesn't weaken the next spell. A physical skill can cost MP and still use Attack. One Defense keeps protection easy to compare. Allow healing and applicable utility skills in the field so the party can prepare between encounters.

### Menu navigation

Keep **Menu** visible and in reach during play, including battles with multiple enemies and up to three active heroes. Opening it always shows Party. Closing it returns to play.

**During battle, Menu is for information only.** Players can inspect the party, read skill and item effects, compare stats and check their progress. They cannot use items, cast skills, equip or remove gear, save, load, change settings or leave the fight through Menu. Closing it returns to the same turn. This keeps looking up a number safe and leaves combat actions to the battle commands.

**Show the party’s coin total prominently.** Players should see what they can afford as soon as Menu opens. The example pairs a coin icon with a labeled balance beside Menu across all four tabs. That keeps the total separate from individual hero stats and leaves room for the roster. The exact presentation and placement are open.

In portrait and landscape, keep these four tabs across the top in this order. Highlight the active one. A tap goes straight to that tab’s starting screen, even from Status or an equipment comparison. This lets a player who spots low HP reach a potion without retracing their steps. Back or Escape dismisses the explanation or goes up one level. From a tab’s starting screen it closes the menu.

| Tab | What the player can do while exploring |
| --- | --- |
| Party | Check everyone at once. Tap a hero for Status, skills and equipment. |
| Items | Choose Supplies, Gems, Ribbons or Treasures. Use a supply, compare spare gear for a hero or inspect a treasure. |
| Adventure | Find the current goal and route. Open the journal to review progress. |
| System | Save, load or change settings. |

For a supply, show the count, let the player select a hero and preview the **actual** recovery before confirming use. Cap recovery at the maximum. Disable use if none remain or the item would have no effect. On use, update the count and the hero everywhere.

Treasures are an item category. Show their count and description under **Items → Treasures**. For example, Sea Glass can show how much a shopkeeper pays for one piece. The coin balance counts money already held.

### Party and status

- **Roster.** Show all active heroes together, from one to three. Each row has a portrait, name, level, condition, current and maximum HP and MP with meters, and the Gem and Ribbon slots. Keep low resources easy to spot. The whole row, including the gear, opens Status. One large touch target avoids competing actions in a small space.
- **Status.** Switch heroes here without returning to Party. Show level, experience, HP and MP, a scannable vertical list of all six stats, both equipped slots with bonuses and effects, and skills with MP costs. Tap a skill to see its effect and how many uses the remaining MP allows. Giving one hero the space keeps six numbers per hero from crowding the roster.
- **Numbers first, math on request.** Always show numeric values. For changes, show before and after, the signed difference and a green up or red down indicator. A player can see both direction and magnitude without relying on color. A tap or click on a stat in Status or a comparison explains what it does and shows the arithmetic, including the base value and equipment contributions. No long press or separate difficulty mode is needed.
- **Independent play.** Keep essential words visible and let a beginning reader hear them again offline. Include names, low HP or MP warnings, stat explanations, the coin balance, item counts, skill and item effects, which actions are available in battle and what a gear change will do. Neither V1 nor this example includes narration.

### Equipment choices

Give each hero **one Gem slot** for Attack and maximum MP bonuses and **one Ribbon slot** for Defense. Both types of gear can have special abilities. These two slots fit the stuffed heroes and leave room for meaningful tradeoffs without managing weapons, armor or individual body parts.

Use one comparison screen for both slots. There is no Equipment tab. Players can start with either question.

| Starting question | Path into the comparison |
| --- | --- |
| What could improve this hero? | Party → hero → Gem or Ribbon on Status. Show spares of that type. |
| Who could use this spare? | Items → Gems or Ribbons → spare → hero. Open the same picker with that spare selected. |

Show both slots on Status, including empty ones. Open the inventory only when needed. Let the filtered list scroll independently so a long inventory never pushes the comparison away. Keep the equipped and proposed items, bonuses, special effects and resulting stat changes visible together. Give flavor text its own space so players can tell what the item actually does.

**Either piece can come off without a replacement.** Let players preview an empty slot in the same comparison, even when they have no spare. Show the lost bonuses and effects. Compare the next item against the hero’s stats with zero contribution from that slot. If removing or replacing a Gem would reduce current MP, show the loss before confirmation.

Only **Equip** or **Take off** commits the change. Return the old item to inventory, remove any newly equipped copy from spares, update the stats and cap current MP at the new maximum. An equipped copy never counts as a spare. After confirming, canceling or going back, return to the same hero on Status or the same category and list position in Items. Leaving by any route, including switching tabs or closing Menu, discards an unconfirmed change.

### Fine gold menu style

Play the adventure straight. The heroes live in their world. A player should recognize the same menu in a myth or a historical adventure. Avoid framing the experience as reading a book or tying the controls to the Lotus Eaters setting.

- **Keep the player oriented.** Dim the current world behind the menu and leave the camera in place. Closing Menu reveals the same scene.
- **Frame the information.** Use deep navy panels with clipped corners, a dark outline, a fine beveled gold edge, cream text and muted blue meter outlines. Leave space for the heroes and numbers. Omit decorative stars, flags, ribbon banners and jeweled trim.
- **Fit the art.** Design around Baba Bunny’s existing look and walk cycle. Keep the long ears and silhouette recognizable at tablet size. The example uses the public game's provisional party sprites. It doesn't set a new character design or require animated portraits.
- **Mark the active tab.** Use the Dusk selector on all four tabs. The selected label is warm gold above a fine underline with a centered gold diamond. Other tabs are subdued.
- **Keep text legible.** Use Fraunces Bold for headings, hero names and main tabs, and Nunito for body text, controls and aligned numerals. Reflow the content for portrait and landscape while keeping the same actions.

For visual calibration, the 1280 × 800 example uses navy `#182966` to `#091236`, cream `#FFF6DF` and active gold `#FFDB83`. Its bevel ends 5 px from the outer edge on panels and 4 px on controls. Adjust spacing, scale, contrast and touch targets to suit the device. Preserve the fine edge and the emphasis on heroes and numbers.

**The whole game uses this style (SSA-25).** The player status, danger, goal, dialogue, choices, shop, title buttons, Settings, questions, messages and battle share the menu's frames, buttons, meters and lettering. The shop and title Settings also use its header and panes. While exploring and talking, panels stay small so the world remains visible. Map and battle art, the title lettering, damage numbers and hit effects keep their own look. This changes appearance only.

### Try the decisions

Start each example with **Reset demo**. The numbers below make the behavior easy to check.

1. **Help Bee-Bee.** Spot 7/32 HP in Party. Choose Items → Supplies → Healing Potion. Preview Green Dragon at 39/44 HP. Only 5 of the possible 18 HP would help. Switch to Bee-Bee and confirm 7 → 25 (↑ +18). Check the new HP in Party and the remaining potion count in Items.
2. **Weigh a tradeoff.** Open Baba Bunny → Tide Gem and preview Fire Gem. Attack goes 21 → 24 (↑ +3), maximum MP goes 28 → 24 (↓ −4) and current MP stays at 19. Basic hits trade MP recovery for burning. Tap Attack to compare 19 + 2 with 19 + 5. Cancel and check that Tide Gem is still equipped.
3. **Start with the spare.** Open Items → Gems → Fire Gem → Baba Bunny. Check the same comparison, then Equip. Verify that Tide Gem replaces Fire Gem in Items and only Baba wears Fire Gem. Try a Ribbon, switch tabs during the preview and check that the Ribbon stayed put.
4. **Take off a Gem.** Use a Mana Potion on Baba to reach 28/28 MP. Open Baba’s Tide Gem and select **No Gem**. Preview Attack 21 → 19, maximum MP 28 → 22 and current MP 28 → 22. Confirm **Take off Gem**, find the empty slot and equip Tide Gem again. Baba now has 22/28 MP. The higher maximum does not refill the meter.
5. **Check the party’s money.** Look for the balance on Party. Go to Items → Treasures. The sample shows three pieces of Sea Glass worth 15 coins each at the shop. Inspecting them leaves the balance unchanged.
6. **Look something up in battle.** Switch the review control from Field to Battle. Inspect a skill, compare a Gem and preview a potion. Check that nothing can be applied and System cannot change the game. Close and reopen Menu, then switch back to Field.

**Implementation latitude.** Choose the rendering and input techniques, responsive breakpoints, component structure and data representation within the [project constraints](AGENTS.md). The demo starts with three fully equipped heroes. Check one- and two-hero layouts separately. Its art, maps, gear, effects, values and low-resource thresholds are examples. The Battle option demonstrates menu restrictions. The example omits combat itself, field casting, persistent saves and spoken guidance. The temporary save, context and world selectors, orientation buttons and reset control are for reviewers.

### Open menu questions

- Where does the coin balance read best in each orientation? Check that a large total stays legible without crowding the tabs.
- Where should players return to the title screen during exploration? For now it is under System. It saves and asks for confirmation.

Enemy limits, reserve party rules, growth, skill classifications, damage and healing formulas, item balance and save migration need separate decisions. The menu decision leaves dialogue portraits, battle layout and game-wide orientation support open.

## Existing constraints

- **Platform:** The goal is a touch-first, single-player web app that installs on Android tablets and can be played offline.
- **Independent play:** A beginning reader must be able to play alone. Essential text stays visible, and its spoken prompts can be heard and replayed offline.
- **Current scope:** No accounts, ads or tracking.
- **Privacy:** Family details, photos, recordings and other private material stay out of this repository. See [AGENTS.md](AGENTS.md).

## Story sources to choose from

The sources are unranked. Mark a source `V1` to shortlist it for the first game. The final choice is still open.

| ID | Pick | Source | Notes |
| --- | --- | --- | --- |
| SRC01 | Unsorted | The *Odyssey* | May be too much for the first game |
| SRC02 | Unsorted | A Shakespeare comedy | No particular play chosen |
| SRC03 | Unsorted | King Arthur stories in general | Could draw on any of the legends |
| SRC04 | Unsorted | *Sir Gawain and the Green Knight* | One Arthurian story |
| SRC05 | Unsorted | *Le Morte d'Arthur* | A large Arthurian collection |
| SRC06 | Unsorted | A story from the Bible | No particular story chosen |
| SRC07 | Unsorted | Fables | No particular fable chosen |

Before adapting a source, check the terms of the exact edition or translation, along with any illustrations and recordings. [ASSETS.md](ASSETS.md) explains the review.

## Set aside for now

Difficulty and world structure are outside the current discussion. Earlier suggestions are parked here:

- **Difficulty:** difficulty settings, forgiving play, balancing, stronger opponents, instant retry, no permanent progress loss
- **World structure:** connected authored locations, open world

## Earlier ideas (provisional)

Everything below is kept from early brainstorming. None of it is decided or scheduled.

### Size of a complete game

These were optional estimates for scope:

| Item | Early estimate |
| --- | --- |
| Story | One complete story |
| Play time | 2–4 hours over several sessions |
| Playable characters | 3 eventually |
| Settlements | 2 |
| Exploration areas | 4–6 |
| Dungeons | 2–3 |
| Enemy types | 10–15 |
| Bosses | 3 |
| Abilities | 4–6 per character |
| Side quests | 5–8 |
| Levels | About 10–15 |

The first character starts alone. See the confirmed party size above.

### Flavor

- **Exploration abilities:** For example, Baba Bunny could jump gaps, Bee-Bee could reach switches, and Green Dragon could move obstacles. No roles are assigned.
- **Battles:** An encounter could involve fighting, calming or cleansing.
- **Items:** Things to find could include buttons, ribbons, patches and blankets.
- **Numbers:** Values could stay small, such as 20 to 25 health points.

### Miniature chapter

One idea for a first slice was a 15–25 minute chapter built with placeholders:

1. **Home:** introduction, movement and a conversation
2. **Village:** a shop, villagers, the main quest and one side quest
3. **Forest:** a chest and the first battles, and a companion might join
4. **Small dungeon:** a puzzle and a locked passage
5. **Boss:** a tactical battle
6. **Return to the village:** visible changes, new dialogue, a reward and a conclusion

To illustrate scope, the sketch used three heroes, three ordinary enemy types and one boss. It also touched leveling up, abilities, gear and inventory, a cutscene, saving and loading, speech, sound effects and music.

The map order is open. The sketch would need adapting to start with one character.

### Possible build phases

1. Game state, content definitions and saves
2. Map movement and interactions
3. Turn-based battle engine and simulator
4. Characters, progression, abilities and items
5. Dialogue, quests and event scripts
6. Menus, inventory, gear and shops
7. Narration and access
8. Chapter assembly
9. Playtesting and balance
10. Final art and audio

Phases 1–9 could use stand-in art and audio. Some work could run in parallel once the shared data formats are agreed.
