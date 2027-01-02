# Feature review workbook

Sort the ideas below one at a time or in batches. Everything starts as **Unsorted**. V1 and V2 are sorting labels with no dates attached.

Story candidates, decisions and possible build phases are in [PLANNING.md](PLANNING.md). Difficulty and world structure are [set aside there](PLANNING.md#set-aside-for-now) for now.

## How to use this

Work through one section at a time, in any order. Either:

- **Edit this file.** Change the word in the Pick column and add anything useful under Notes.
- **Reply with IDs.** For example: `MAP01: V1`, `WLD14: Never, too interruptive`, or `all of SHP: Later`.

| Pick | Meaning |
| --- | --- |
| Unsorted | Still to be reviewed |
| V1 | Include in the first version |
| V2 | Include in the second version |
| Later | Wanted, after V2 |
| Maybe | Reviewed and still undecided |
| Never | Leave it out |

"Related" points to another idea worth looking at alongside this one. Each row still gets its own pick. IDs are permanent. A new idea takes the next free number in its section, and a dropped idea keeps its row marked Never.

## Jump to a section

- [Maps and walking](#maps-and-walking) (MAP): terrain, camera, moving between places
- [Things in the world](#things-in-the-world) (WLD): objects, townsfolk, doors, enemies on the map
- [Characters and companions](#characters-and-companions) (CHR): stats, abilities, joining and leading a group
- [Battle flow](#battle-flow) (BAT): how a battle starts, runs and ends
- [Battle actions and effects](#battle-actions-and-effects) (ACT): attacks, items, conditions, enemy behavior
- [Growth and rewards](#growth-and-rewards) (GRO): experience, levels, new skills
- [Items and gear](#items-and-gear) (ITM): collecting, using, equipping, comparing
- [Shops and rest](#shops-and-rest) (SHP): money, buying, selling, recovering
- [Dialogue and story scenes](#dialogue-and-story-scenes) (STO): conversations, choices, scripted scenes
- [Quests and goals](#quests-and-goals) (QST): main story, side quests, journal, recap
- [Puzzles](#puzzles) (PUZ): puzzle types, resets, hints
- [Menus and screens](#menus-and-screens) (MNU): title screen, pause menu, buttons, messages
- [Voice, music and sound](#voice-music-and-sound) (AUD): narration options, volume, music, effects
- [Learning and comfort](#learning-and-comfort) (HLP): tutorials, hints, accessibility, getting unstuck
- [Saves and profiles](#saves-and-profiles) (SAV): save slots, autosave, backups
- [Tablet app](#tablet-app) (TAB): offline status, interruptions, updates, performance
- [Tools for making the game](#tools-for-making-the-game) (DEV): editors, checks and testing behind the scenes
- [Bigger ideas](#bigger-ideas) (BIG): large additions, including online play

## Already settled

These come from [PLANNING.md](PLANNING.md) and need no pick here.

**Decisions**

- Adventures draw on Western history, mythology, literature and fables. The first preview is The Island of Lotus Eaters.
- Play is turn-based, with no real-time mechanics.
- Maps are built from tiles, and the player taps to walk. *Final Fantasy VI* is a style reference for maps.
- The game begins with one playable character. Plan for up to three active heroes.
- [Party, combat and equipment](PLANNING.md#party-combat-and-equipment) records the six stats, Gem and Ribbon slots, field skills and menu decisions. V1 uses the new menu with its own five stats and three slots. The picks below still describe their original release scopes.

**Project goals and requirements**

- The goal is a touch-first, single-player web app that installs on Android tablets and can be played offline.
- A beginning reader must be able to play alone, including offline. Essential text is spoken, stays visible and can be heard again. This applies to any dialogue, menus, objectives, items, actions, abilities, tutorials and hints the game includes.
- The project currently has no accounts, ads or tracking.

## Maps and walking

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MAP01 | V2 | Layered maps, so characters can pass behind trees and under roofs | |
| MAP02 | V1 | Walkable and blocked terrain, such as paths, water and cliffs | |
| MAP03 | V2 | Solid objects and characters that block the way | |
| MAP04 | V1 | Camera that follows the character | |
| MAP05 | V1 | Automatic eight-direction route around obstacles after a tap | Keep both sides of each diagonal clear. Choose **Prefer roads** or **Shortest route** in Settings. |
| MAP06 | V1 | Travel from one map to another at edges, stairs and paths | |
| MAP07 | V1 | Buildings you can enter, with their own indoor maps | |
| MAP08 | V2 | Map screen that shows where you are and places you have found | |
| MAP09 | V2 | Paint the floor by terrain class and generate borders where classes meet | Place houses, shops, people and other sprites separately. Changing a shoreline or path should update its edges and corners automatically. A provisional first pass was started early (SSA-15): borders follow the painted tiles. See [TILES.md](TILES.md). |

[Back to sections](#jump-to-a-section)

## Things in the world

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| WLD01 | V1 | Tap objects to look at or use them | |
| WLD02 | V1 | Treasure chests to open | |
| WLD03 | V1 | Townsfolk and other characters to meet | |
| WLD04 | V2 | Small idle animations for characters standing still | |
| WLD05 | Maybe | Townsfolk who walk around | |
| WLD06 | Maybe | Doors that open and close | |
| WLD07 | Maybe | Switches and levers that change something nearby | |
| WLD08 | Maybe | Keys that open matching locks | |
| WLD09 | Maybe | Gates that block an area until something is done | |
| WLD10 | Maybe | Hidden rooms and items | |
| WLD11 | Maybe | Secret passages and shortcuts between places | |
| WLD12 | Maybe | World changes that last, such as a repaired bridge staying repaired | |
| WLD13 | Maybe | Enemies visible on the map before a battle (related: [WLD17](#things-in-the-world)) | |
| WLD14 | V1 | Random battles while walking | Roads build danger at half speed. Show rising danger across adventures while keeping the exact battle step uncertain. |
| WLD15 | Maybe | Safe places where no battles happen | |
| WLD16 | V2 | Checkpoints to return to | |
| WLD17 | Maybe | Enemies that roam the map, moving only when you take a turn (related: [WLD13](#things-in-the-world)) | |

[Back to sections](#jump-to-a-section)

## Characters and companions

Companion rows apply only if more characters join later.

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| CHR01 | V1 | Name and short description for each playable character | |
| CHR02 | V1 | Individual stats | V1 has HP, MP, Attack, Defense and Speed. The [six-stat design](PLANNING.md#six-character-stats) adds Magic as magical attack power. |
| CHR03 | V1 | Health points | |
| CHR04 | V1 | Spend MP on abilities | The menu keeps MP separate from the Magic stat, which V1 doesn't have. |
| CHR05 | V1 | Unique skills for each character | |
| CHR06 | V1 | Combat strengths and weaknesses for each character | |
| CHR07 | Maybe | Each character grows in their own way (related: [GRO02](#growth-and-rewards)) | |
| CHR08 | Maybe | Abilities used on the map, such as flying over a gap | |
| CHR09 | Maybe | Companions who join during the story | |
| CHR10 | Maybe | Choose which companions are in the active group (related: [CHR09](#characters-and-companions)) | |
| CHR11 | Maybe | Choose who leads on the map (related: [CHR09](#characters-and-companions)) | |
| CHR12 | Maybe | Companions walk behind the leader (related: [CHR09](#characters-and-companions)) | |
| CHR13 | Maybe | Different dialogue depending on who is speaking or present | |
| CHR14 | Maybe | Companions react to places, events and choices (related: [CHR09](#characters-and-companions)) | |

[Back to sections](#jump-to-a-section)

## Battle flow

These rows apply if the story includes battles. Options for what an encounter could mean are in [PLANNING.md](PLANNING.md#flavor).

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| BAT01 | V1 | Battles start from touching an enemy, reaching a spot or a story event | |
| BAT02 | V2 | Transition from the map into battle | |
| BAT03 | Maybe | Battle positions, such as sides or front and back rows | |
| BAT04 | V1 | Visible turn order | |
| BAT05 | V1 | Choose a command from a menu each turn | |
| BAT06 | V1 | Tap to choose a target | |
| BAT07 | V1 | Each action plays out with a clear animation and result | |
| BAT08 | V1 | Enemies take their own turns | |
| BAT09 | V1 | Victory moment | |
| BAT10 | Unsorted | Defeat scene | What? |
| BAT11 | V1 | Results screen with experience and other rewards | |
| BAT12 | V1 | Return to the same place on the map after battle | |
| BAT13 | V1 | Encounters where you fight and defeat an opponent | |
| BAT14 | Maybe | Encounters where you calm a distressed creature | |
| BAT15 | Never | Encounters where you remove corruption from a creature or place | |

[Back to sections](#jump-to-a-section)

## Battle actions and effects

These rows apply if the story includes battles.

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| ACT01 | V1 | Attack | |
| ACT02 | V1 | Defend to reduce harm until the next turn | |
| ACT03 | V1 | Special abilities | |
| ACT04 | V1 | Use items during battle (related: [ITM01](#items-and-gear)) | |
| ACT05 | Later | Help or protect a companion (related: [CHR09](#characters-and-companions)) | |
| ACT06 | V2 | Escape from battle | |
| ACT07 | V1 | Damage that lowers health (related: [CHR03](#characters-and-companions)) | |
| ACT08 | V1 | Healing during battle | |
| ACT09 | V1 | Abilities cost something to use (related: [CHR04](#characters-and-companions)) | |
| ACT10 | V2 | Weaknesses that make some actions work better | |
| ACT11 | V2 | Resistances that make some actions work less well | |
| ACT12 | V2 | Temporary boosts, such as extra strength | |
| ACT13 | V2 | Temporary setbacks, such as lowered defense | |
| ACT14 | V2 | Lasting conditions, such as asleep or poisoned | |
| ACT15 | V1 | Characters can be knocked out | |
| ACT16 | V1 | Knocked-out characters can be revived (related: [ACT15](#battle-actions-and-effects)) | |
| ACT17 | V1 | Enemies choose actions that suit the situation | Provisional: a shield and a highlighted Defend button warn of charged attacks at the Gate and summit. |
| ACT18 | Maybe | Boss battles with their own special rules | |
| ACT19 | Maybe | Combined moves with a companion (related: [CHR09](#characters-and-companions)) | |
| ACT20 | Maybe | Show what an enemy plans to do next | |
| ACT21 | Maybe | Explain what each action did and why | |

[Back to sections](#jump-to-a-section)

## Growth and rewards

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| GRO01 | V1 | Experience points | |
| GRO02 | V1 | Character levels | |
| GRO03 | V1 | Stats rise with each level (related: [CHR02](#characters-and-companions)) | |
| GRO04 | V1 | New skills learned over time | |
| GRO05 | Maybe | New map abilities unlocked over time (related: [CHR08](#characters-and-companions)) | |
| GRO06 | Maybe | Gear that can be upgraded | |
| GRO07 | V2 | Rewards for exploring | |
| GRO08 | V1 | Experience and growth from finishing quests | |
| GRO09 | V1 | Level-up screen with a small celebration | |
| GRO10 | V2 | Plain explanation of what improved at each level | |
| GRO11 | Maybe | Small numbers that are easy to count and compare | |

[Back to sections](#jump-to-a-section)

## Items and gear

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| ITM01 | What | Collect items and carry them in a bag | No inventory management |
| ITM02 | V1 | Single-use items | |
| ITM03 | V1 | Healing items | |
| ITM04 | V2 | Special story items that cannot be lost or sold | |
| ITM05 | V1 | Gear to wear or hold, such as hats and shields | No graphics in V1 |
| ITM06 | V1 | Accessories with small bonuses | |
| ITM07 | V1 | Equipment slots | V1 uses Hat, Tool and Charm. See [equipment choices](PLANNING.md#equipment-choices) for the two-slot design. |
| ITM08 | V1 | Put gear on and take it off | The [shared comparison](PLANNING.md#equipment-choices) previews taking off either piece, including any MP loss. |
| ITM09 | V2 | Compare gear before changing it | Compare numbers and effects in one picker shared by both slots. |
| ITM10 | V1 | Carry several of the same item, with a count | |
| ITM11 | V1 | Item descriptions | |
| ITM12 | V1 | Use items outside battle (related: [ACT04](#battle-actions-and-effects)) | |
| ITM13 | Later | Treasures collected for fun or to complete a set | |
| ITM14 | V2 | Item categories in the bag | |

[Back to sections](#jump-to-a-section)

## Shops and rest

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SHP01 | V1 | Money or another currency | Show the party’s coin total prominently in the [new menu](PLANNING.md#menu-navigation). Placement is open. |
| SHP02 | V2 | Shopkeepers with their own personality | |
| SHP03 | V1 | Buy items | |
| SHP04 | V1 | Sell items | |
| SHP05 | V2 | Clear signs of what you can afford | |
| SHP06 | V2 | Preview what an item does before buying | |
| SHP07 | V1 | Inns or other places to rest and recover | |
| SHP08 | Maybe | Free recovery that is always available somewhere | |

[Back to sections](#jump-to-a-section)

## Dialogue and story scenes

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| STO01 | V1 | Dialogue boxes | |
| STO02 | V1 | Show who is speaking | |
| STO03 | V1 | Character portraits beside dialogue | |
| STO04 | Maybe | Conversations with several speakers | |
| STO05 | V2 | Dialogue choices | |
| STO06 | V2 | Lines that change with what has happened | |
| STO07 | V1 | The game remembers key story events | |
| STO08 | V2 | Townsfolk remember what you did or said | |
| STO09 | Later | Characters move on their own during scenes | |
| STO10 | Later | Camera moves during scenes | |
| STO11 | V1 | Story cutscenes | |
| STO12 | V2 | Scene transitions, such as fades | |
| STO13 | V1 | Dramatic pauses that wait for a tap | |
| STO14 | V2 | Replay a whole conversation after it ends | |
| STO15 | V2 | Opening scene | |
| STO16 | V2 | Ending scene | |
| STO17 | V2 | Credits after the ending | |

[Back to sections](#jump-to-a-section)

## Quests and goals

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| QST01 | V1 | Main story quests | |
| QST02 | V2 | Optional side quests | |
| QST03 | V1 | Quests with several stages | |
| QST04 | V1 | Goal type: talk to someone | |
| QST05 | V1 | Goal type: deliver something | |
| QST06 | V1 | Goal type: find something | |
| QST07 | V1 | Goal type: reach a place | |
| QST08 | V1 | Goal type: complete an encounter | |
| QST09 | V2 | Goal type: solve a puzzle | |
| QST10 | V2 | Quests that open after earlier events | |
| QST11 | V1 | Items or money for finishing quests | |
| QST12 | V2 | Quest journal | |
| QST13 | V2 | Current goal always easy to find | |
| QST14 | V2 | Quest hints | |
| QST15 | V2 | List of completed quests | |
| QST16 | V2 | Spoken "What were we doing?" recap | |

[Back to sections](#jump-to-a-section)

## Puzzles

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| PUZ01 | V2 | Puzzles built into the surroundings, such as redirecting a stream | |
| PUZ02 | Maybe | Push objects into place | |
| PUZ03 | Maybe | Pressure plates | |
| PUZ04 | Maybe | Switch puzzles (related: [WLD07](#things-in-the-world)) | |
| PUZ05 | Maybe | Locks opened by working out a clue | |
| PUZ06 | Maybe | Search a scene for something | |
| PUZ07 | Maybe | Matching puzzles | |
| PUZ08 | Maybe | Repeat or work out a sequence | |
| PUZ09 | Maybe | Puzzles solved with a companion (related: [CHR09](#characters-and-companions)) | |
| PUZ10 | Maybe | Paths that open with a particular ability (related: [CHR08](#characters-and-companions)) | |
| PUZ11 | Maybe | Optional puzzles that lead to treasure | |
| PUZ12 | Maybe | Reset a puzzle at any time | |
| PUZ13 | Maybe | Hints that become more direct each time you ask | |

[Back to sections](#jump-to-a-section)

## Menus and screens

### Title screen

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MNU01 | V1 | New game | |
| MNU02 | V1 | Continue from the latest save | |
| MNU03 | V2 | Load a chosen save | |
| MNU04 | V1 | Settings from the title screen | |
| MNU05 | V2 | Credits from the title screen | |

### Pause menu

The [approved menu](PLANNING.md#menu-navigation) uses Party, Items, Adventure and System with the [Fine gold style](PLANNING.md#fine-gold-menu-style) in both orientations. During battle, Menu is for inspection only. Battle commands remain separate.

The ideas below keep their original names. Group is now Party, and Bag is Items with Treasures as a category. Equipment opens from Status or Items instead of its own page. Status and Items both lead to the [same equipment comparison](PLANNING.md#equipment-choices).

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MNU06 | V1 | Group page (related: [CHR10](#characters-and-companions)) | |
| MNU07 | V1 | Character details page | |
| MNU08 | V2 | Abilities page | |
| MNU09 | V1 | Bag page (related: [ITM01](#items-and-gear)) | |
| MNU10 | V1 | Equipment page (related: [ITM08](#items-and-gear)) | |
| MNU11 | Maybe | Shop page (related: [SHP03](#shops-and-rest)) | |
| MNU12 | V2 | Journal page (related: [QST12](#quests-and-goals)) | |
| MNU13 | V2 | Map page (related: [MAP08](#maps-and-walking)) | |
| MNU14 | V1 | Save page (related: [SAV04](#saves-and-profiles)) | |
| MNU15 | V1 | Settings page | |
| MNU16 | V11 | Return to title screen | |

### Getting around

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MNU17 | V1 | Same menu layout and movement on every screen | |
| MNU18 | V1 | Clear back and cancel buttons | |
| MNU19 | V1 | Large touch targets | |
| MNU20 | Maybe | Ask before important or permanent actions | |
| MNU21 | Maybe | Short on-screen notifications | |
| MNU22 | V1 | "You found..." messages for new items | |
| MNU23 | V2 | Pause and resume at any time | |
| MNU24 | Maybe | Layouts for both portrait and landscape | The [menu](PLANNING.md#menu-navigation) supports both by design. The game-wide pick is unchanged. |
| MNU25 | V2 | Controller and mouse support | |
| MNU26 | V2 | Hold a game-wide UI/UX revision session | Walk through a full adventure together, from title to recovery and Continue. Revisit touch controls, visual cues, reading and replaying speech, and tablet layouts. Record decisions and prioritize changes. |

[Back to sections](#jump-to-a-section)

## Voice, music and sound

Speech for essential text and a way to repeat it are [already settled](#already-settled). Every voice, tune and effect needs license checks under [ASSETS.md](ASSETS.md).

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| AUD01 | V2 | Adjustable speech speed | |
| AUD02 | V2 | Separate volume controls for speech, music and effects | |
| AUD03 | V2 | Music for each location | |
| AUD04 | V2 | Battle music | |
| AUD05 | V2 | Sound effects | |
| AUD06 | V2 | Short reaction sounds for characters | |
| AUD07 | V2 | Visual cues that match important sounds | |
| AUD08 | V2 | Narration generated on our own computer and packed into the game (check the voice's license) | elevenlabs |
| AUD09 | Maybe | Narration spoken by voices installed on the tablet (check which work offline and their terms) | |

[Back to sections](#jump-to-a-section)

## Learning and comfort

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| HLP01 | Maybe | Playable introduction that teaches the basics | |
| HLP02 | Maybe | Teach one new thing at a time | |
| HLP03 | Maybe | Help that fits the current screen or situation | |
| HLP04 | Maybe | Replay any tutorial | |
| HLP05 | Maybe | Markers that point to the current objective | |
| HLP06 | Maybe | Choose how many hints appear | |
| HLP07 | Maybe | Reduced motion setting | |
| HLP08 | Maybe | Adjustable text size | |
| HLP09 | Maybe | Icons beside words | |
| HLP10 | Maybe | Meaning shown with shapes or labels as well as color | |
| HLP11 | Maybe | Offer help when the player seems stuck | |
| HLP12 | Maybe | Way to get free if the character is trapped or lost | |

[Back to sections](#jump-to-a-section)

## Saves and profiles

### Saving

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SAV01 | V2 | Several save slots | |
| SAV02 | Maybe | Separate player profiles on a shared tablet | |
| SAV03 | V1 | Automatic saves | |
| SAV04 | V1 | Manual saves | Locked: no saving during battle. Currently, manual saves are available only during exploration. |
| SAV05 | V1 | Automatic save before each battle | **Continue** from this checkpoint starts the fight over. |
| SAV06 | V1 | Carry on after losing friendly practice; retry or return to safety after a normal defeat | The owner approved the current practice behavior, including friendly meadow fights: Baba carries on with 1 HP. |
| SAV17 | V1 | Save progress on the tablet, without needing a connection | |

### What a save remembers

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SAV07 | V1 | Location | |
| SAV08 | V1 | Bag, gear and money | |
| SAV09 | V1 | Levels, skills and other growth | |
| SAV10 | V1 | Changes to the world | |
| SAV11 | V1 | Quest progress | |
| SAV12 | V1 | Opened chests | |

### Keeping saves safe

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SAV13 | V1 | Convert older saves so they keep working after game updates (related: [SAV18](#saves-and-profiles)) | |
| SAV14 | V2 | Export a save to a file | |
| SAV15 | V2 | Import a save from a file (related: [SAV14](#saves-and-profiles)) | |
| SAV16 | V2 | Protection against deleting a save by accident | |
| SAV18 | V1 | Mark each save with a format version (related: [SAV13](#saves-and-profiles)) | |

[Back to sections](#jump-to-a-section)

## Tablet app

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| TAB01 | Maybe | Clear sign that everything is downloaded and ready for offline play | |
| TAB02 | Maybe | Fullscreen play with the Android bars hidden | |
| TAB03 | Maybe | Keep your place when the tablet rotates | |
| TAB04 | Maybe | Pick up where you left off after Android closes the game | |
| TAB05 | Maybe | Pause cleanly for calls, alarms and switching apps | |
| TAB06 | Maybe | Safe updates that wait for a good moment and keep saves | |
| TAB07 | Maybe | Smooth performance on the family's actual tablet | |
| TAB08 | Maybe | Low battery use | |
| TAB09 | Maybe | Low memory use | |
| TAB10 | Maybe | Small download and storage size | |

[Back to sections](#jump-to-a-section)

## Tools for making the game

### Creating content

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| DEV01 | Maybe | Map editor (Tiled is a candidate) | |
| DEV02 | Maybe | Character data files | |
| DEV03 | Maybe | Enemy data files | |
| DEV04 | Maybe | Skill data files | |
| DEV05 | Maybe | Item data files | |
| DEV06 | Maybe | Simple format for writing dialogue | |
| DEV07 | Maybe | Simple format for writing quests | |
| DEV08 | Maybe | Simple scripts for story events | |
| DEV09 | Maybe | Tool or format for setting up battles | |
| DEV10 | Maybe | Tables of what chests and enemies give | |
| DEV11 | Maybe | Manager for art and sound files | |
| DEV12 | Maybe | Share animations between characters | |
| DEV13 | Maybe | Repeatable steps for preparing audio | |
Human note: I want clear separation between game engine and game data. Game data must be small and portable.

### Checking and testing

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| DEV14 | V2 | Check for mistakes in game content | |
| DEV15 | V2 | Check for broken links between maps, quests and dialogue | |
| DEV16 | V2 | Check for missing narration | |
| DEV17 | V2 | Hidden debug menu for jumping around while testing | |
| DEV18 | V2 | Battle simulator for testing balance | |
| DEV19 | V2 | Save inspector | |
| DEV20 | V1 | Automated tests | |

[Back to sections](#jump-to-a-section)

## Bigger ideas

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| BIG01 | V2 | Randomly generated places or quests | |
| BIG02 | Later | Crafting | |
| BIG03 | V2 | Skill trees | |
| BIG04 | V2 | Character classes or changeable jobs | |
| BIG05 | Maybe | Day and night cycle | |
| BIG06 | Maybe | Weather that changes during play | |
| BIG07 | Maybe | Story with many branching paths | |
| BIG08 | Maybe | Multiple endings (related: [STO16](#dialogue-and-story-scenes)) | |
| BIG09 | Maybe | New Game Plus: start again and keep some progress | |
| BIG10 | Maybe | Achievements | |
| BIG11 | Maybe | Support for player-made additions (mods) | |

### Needs a change to the project's scope

These fall outside the current single-player project, which has no accounts. A pick here records interest only. Changing the scope is a separate decision for the owner.

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| BIG12 | Maybe | Multiplayer | |
| BIG13 | Maybe | Player accounts | |
| BIG14 | Maybe | Cloud saves | |

[Back to sections](#jump-to-a-section)
