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

- **Story:** The game retells Western literature, mythology, fables and similar sources. The first story is open.
- **Play:** Play is turn-based, with no real-time mechanics.
- **Maps:** Maps are built from tiles, and the player taps to walk. *Final Fantasy VI* is a style reference for maps only.
- **Start:** The game begins with one playable character, still to be chosen. A later party is an option.
- **Saving (SAV04, locked):** No saving during battle. The pre-battle autosave (SAV05) stays; **Continue** from it starts the fight over.
- **Friendly practice losses (SAV06):** In friendly bouts, including meadow fights, Baba carries on with 1 HP. Normal defeats offer a retry or a return to safety.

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

The first character starts alone. If a party forms later, three active characters was an early suggestion.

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
