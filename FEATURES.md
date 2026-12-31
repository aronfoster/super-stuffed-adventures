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

- Stories retell Western literature, mythology, fables and similar sources. The first story is open.
- Play is turn-based, with no real-time mechanics.
- Maps are built from tiles, and the player taps to walk. *Final Fantasy VI* is a style reference for maps.
- The game begins with one playable character.

**Project goals and requirements**

- The goal is a touch-first, single-player web app that installs on Android tablets and can be played offline.
- A beginning reader must be able to play alone, including offline. Essential text is spoken, stays visible and can be heard again. This applies to any dialogue, menus, objectives, items, actions, abilities, tutorials and hints the game includes.
- The project currently has no accounts, ads or tracking.

## Maps and walking

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MAP01 | Unsorted | Layered maps, so characters can pass behind trees and under roofs | |
| MAP02 | Unsorted | Walkable and blocked terrain, such as paths, water and cliffs | |
| MAP03 | Unsorted | Solid objects and characters that block the way | |
| MAP04 | Unsorted | Camera that follows the character | |
| MAP05 | Unsorted | Automatic route around obstacles after a tap | |
| MAP06 | Unsorted | Travel from one map to another at edges, stairs and paths | |
| MAP07 | Unsorted | Buildings you can enter, with their own indoor maps | |
| MAP08 | Unsorted | Map screen that shows where you are and places you have found | |

[Back to sections](#jump-to-a-section)

## Things in the world

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| WLD01 | Unsorted | Tap objects to look at or use them | |
| WLD02 | Unsorted | Treasure chests to open | |
| WLD03 | Unsorted | Townsfolk and other characters to meet | |
| WLD04 | Unsorted | Small idle animations for characters standing still | |
| WLD05 | Unsorted | Townsfolk who walk around | |
| WLD06 | Unsorted | Doors that open and close | |
| WLD07 | Unsorted | Switches and levers that change something nearby | |
| WLD08 | Unsorted | Keys that open matching locks | |
| WLD09 | Unsorted | Gates that block an area until something is done | |
| WLD10 | Unsorted | Hidden rooms and items | |
| WLD11 | Unsorted | Secret passages and shortcuts between places | |
| WLD12 | Unsorted | World changes that last, such as a repaired bridge staying repaired | |
| WLD13 | Unsorted | Enemies visible on the map before a battle (related: [WLD17](#things-in-the-world)) | |
| WLD14 | Unsorted | Random battles while walking | |
| WLD15 | Unsorted | Safe places where no battles happen | |
| WLD16 | Unsorted | Checkpoints to return to | |
| WLD17 | Unsorted | Enemies that roam the map, moving only when you take a turn (related: [WLD13](#things-in-the-world)) | |

[Back to sections](#jump-to-a-section)

## Characters and companions

Companion rows apply only if more characters join later.

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| CHR01 | Unsorted | Name and short description for each playable character | |
| CHR02 | Unsorted | Individual stats, such as strength and speed | |
| CHR03 | Unsorted | Health points | |
| CHR04 | Unsorted | A resource spent on abilities, such as magic points | |
| CHR05 | Unsorted | Unique skills for each character | |
| CHR06 | Unsorted | Combat strengths and weaknesses for each character | |
| CHR07 | Unsorted | Each character grows in their own way (related: [GRO02](#growth-and-rewards)) | |
| CHR08 | Unsorted | Abilities used on the map, such as flying over a gap | |
| CHR09 | Unsorted | Companions who join during the story | |
| CHR10 | Unsorted | Choose which companions are in the active group (related: [CHR09](#characters-and-companions)) | |
| CHR11 | Unsorted | Choose who leads on the map (related: [CHR09](#characters-and-companions)) | |
| CHR12 | Unsorted | Companions walk behind the leader (related: [CHR09](#characters-and-companions)) | |
| CHR13 | Unsorted | Different dialogue depending on who is speaking or present | |
| CHR14 | Unsorted | Companions react to places, events and choices (related: [CHR09](#characters-and-companions)) | |

[Back to sections](#jump-to-a-section)

## Battle flow

These rows apply if the story includes battles. Options for what an encounter could mean are in [PLANNING.md](PLANNING.md#flavor).

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| BAT01 | Unsorted | Battles start from touching an enemy, reaching a spot or a story event | |
| BAT02 | Unsorted | Transition from the map into battle | |
| BAT03 | Unsorted | Battle positions, such as sides or front and back rows | |
| BAT04 | Unsorted | Visible turn order | |
| BAT05 | Unsorted | Choose a command from a menu each turn | |
| BAT06 | Unsorted | Tap to choose a target | |
| BAT07 | Unsorted | Each action plays out with a clear animation and result | |
| BAT08 | Unsorted | Enemies take their own turns | |
| BAT09 | Unsorted | Victory moment | |
| BAT10 | Unsorted | Defeat scene | |
| BAT11 | Unsorted | Results screen with experience and other rewards | |
| BAT12 | Unsorted | Return to the same place on the map after battle | |
| BAT13 | Unsorted | Encounters where you fight and defeat an opponent | |
| BAT14 | Unsorted | Encounters where you calm a distressed creature | |
| BAT15 | Unsorted | Encounters where you remove corruption from a creature or place | |

[Back to sections](#jump-to-a-section)

## Battle actions and effects

These rows apply if the story includes battles.

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| ACT01 | Unsorted | Attack | |
| ACT02 | Unsorted | Defend to reduce harm until the next turn | |
| ACT03 | Unsorted | Special abilities | |
| ACT04 | Unsorted | Use items during battle (related: [ITM01](#items-and-gear)) | |
| ACT05 | Unsorted | Help or protect a companion (related: [CHR09](#characters-and-companions)) | |
| ACT06 | Unsorted | Escape from battle | |
| ACT07 | Unsorted | Damage that lowers health (related: [CHR03](#characters-and-companions)) | |
| ACT08 | Unsorted | Healing during battle | |
| ACT09 | Unsorted | Abilities cost something to use (related: [CHR04](#characters-and-companions)) | |
| ACT10 | Unsorted | Weaknesses that make some actions work better | |
| ACT11 | Unsorted | Resistances that make some actions work less well | |
| ACT12 | Unsorted | Temporary boosts, such as extra strength | |
| ACT13 | Unsorted | Temporary setbacks, such as lowered defense | |
| ACT14 | Unsorted | Lasting conditions, such as asleep or poisoned | |
| ACT15 | Unsorted | Characters can be knocked out | |
| ACT16 | Unsorted | Knocked-out characters can be revived (related: [ACT15](#battle-actions-and-effects)) | |
| ACT17 | Unsorted | Enemies choose actions that suit the situation | |
| ACT18 | Unsorted | Boss battles with their own special rules | |
| ACT19 | Unsorted | Combined moves with a companion (related: [CHR09](#characters-and-companions)) | |
| ACT20 | Unsorted | Show what an enemy plans to do next | |
| ACT21 | Unsorted | Explain what each action did and why | |

[Back to sections](#jump-to-a-section)

## Growth and rewards

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| GRO01 | Unsorted | Experience points | |
| GRO02 | Unsorted | Character levels | |
| GRO03 | Unsorted | Stats rise with each level (related: [CHR02](#characters-and-companions)) | |
| GRO04 | Unsorted | New skills learned over time | |
| GRO05 | Unsorted | New map abilities unlocked over time (related: [CHR08](#characters-and-companions)) | |
| GRO06 | Unsorted | Gear that can be upgraded | |
| GRO07 | Unsorted | Rewards for exploring | |
| GRO08 | Unsorted | Experience and growth from finishing quests | |
| GRO09 | Unsorted | Level-up screen with a small celebration | |
| GRO10 | Unsorted | Plain explanation of what improved at each level | |
| GRO11 | Unsorted | Small numbers that are easy to count and compare | |

[Back to sections](#jump-to-a-section)

## Items and gear

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| ITM01 | Unsorted | Collect items and carry them in a bag | |
| ITM02 | Unsorted | Single-use items | |
| ITM03 | Unsorted | Healing items | |
| ITM04 | Unsorted | Special story items that cannot be lost or sold | |
| ITM05 | Unsorted | Gear to wear or hold, such as hats and shields | |
| ITM06 | Unsorted | Accessories with small bonuses | |
| ITM07 | Unsorted | Equipment slots, such as one hat and one tool | |
| ITM08 | Unsorted | Put gear on and take it off | |
| ITM09 | Unsorted | Compare gear before changing it | |
| ITM10 | Unsorted | Carry several of the same item, with a count | |
| ITM11 | Unsorted | Item descriptions | |
| ITM12 | Unsorted | Use items outside battle (related: [ACT04](#battle-actions-and-effects)) | |
| ITM13 | Unsorted | Treasures collected for fun or to complete a set | |
| ITM14 | Unsorted | Item categories in the bag | |

[Back to sections](#jump-to-a-section)

## Shops and rest

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SHP01 | Unsorted | Money or another currency | |
| SHP02 | Unsorted | Shopkeepers with their own personality | |
| SHP03 | Unsorted | Buy items | |
| SHP04 | Unsorted | Sell items | |
| SHP05 | Unsorted | Clear signs of what you can afford | |
| SHP06 | Unsorted | Preview what an item does before buying | |
| SHP07 | Unsorted | Inns or other places to rest and recover | |
| SHP08 | Unsorted | Free recovery that is always available somewhere | |

[Back to sections](#jump-to-a-section)

## Dialogue and story scenes

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| STO01 | Unsorted | Dialogue boxes | |
| STO02 | Unsorted | Show who is speaking | |
| STO03 | Unsorted | Character portraits beside dialogue | |
| STO04 | Unsorted | Conversations with several speakers | |
| STO05 | Unsorted | Dialogue choices | |
| STO06 | Unsorted | Lines that change with what has happened | |
| STO07 | Unsorted | The game remembers key story events | |
| STO08 | Unsorted | Townsfolk remember what you did or said | |
| STO09 | Unsorted | Characters move on their own during scenes | |
| STO10 | Unsorted | Camera moves during scenes | |
| STO11 | Unsorted | Story cutscenes | |
| STO12 | Unsorted | Scene transitions, such as fades | |
| STO13 | Unsorted | Dramatic pauses that wait for a tap | |
| STO14 | Unsorted | Replay a whole conversation after it ends | |
| STO15 | Unsorted | Opening scene | |
| STO16 | Unsorted | Ending scene | |
| STO17 | Unsorted | Credits after the ending | |

[Back to sections](#jump-to-a-section)

## Quests and goals

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| QST01 | Unsorted | Main story quests | |
| QST02 | Unsorted | Optional side quests | |
| QST03 | Unsorted | Quests with several stages | |
| QST04 | Unsorted | Goal type: talk to someone | |
| QST05 | Unsorted | Goal type: deliver something | |
| QST06 | Unsorted | Goal type: find something | |
| QST07 | Unsorted | Goal type: reach a place | |
| QST08 | Unsorted | Goal type: complete an encounter | |
| QST09 | Unsorted | Goal type: solve a puzzle | |
| QST10 | Unsorted | Quests that open after earlier events | |
| QST11 | Unsorted | Items or money for finishing quests | |
| QST12 | Unsorted | Quest journal | |
| QST13 | Unsorted | Current goal always easy to find | |
| QST14 | Unsorted | Quest hints | |
| QST15 | Unsorted | List of completed quests | |
| QST16 | Unsorted | Spoken "What were we doing?" recap | |

[Back to sections](#jump-to-a-section)

## Puzzles

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| PUZ01 | Unsorted | Puzzles built into the surroundings, such as redirecting a stream | |
| PUZ02 | Unsorted | Push objects into place | |
| PUZ03 | Unsorted | Pressure plates | |
| PUZ04 | Unsorted | Switch puzzles (related: [WLD07](#things-in-the-world)) | |
| PUZ05 | Unsorted | Locks opened by working out a clue | |
| PUZ06 | Unsorted | Search a scene for something | |
| PUZ07 | Unsorted | Matching puzzles | |
| PUZ08 | Unsorted | Repeat or work out a sequence | |
| PUZ09 | Unsorted | Puzzles solved with a companion (related: [CHR09](#characters-and-companions)) | |
| PUZ10 | Unsorted | Paths that open with a particular ability (related: [CHR08](#characters-and-companions)) | |
| PUZ11 | Unsorted | Optional puzzles that lead to treasure | |
| PUZ12 | Unsorted | Reset a puzzle at any time | |
| PUZ13 | Unsorted | Hints that become more direct each time you ask | |

[Back to sections](#jump-to-a-section)

## Menus and screens

### Title screen

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MNU01 | Unsorted | New game | |
| MNU02 | Unsorted | Continue from the latest save | |
| MNU03 | Unsorted | Load a chosen save | |
| MNU04 | Unsorted | Settings from the title screen | |
| MNU05 | Unsorted | Credits from the title screen | |

### Pause menu

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MNU06 | Unsorted | Group page (related: [CHR10](#characters-and-companions)) | |
| MNU07 | Unsorted | Character details page | |
| MNU08 | Unsorted | Abilities page | |
| MNU09 | Unsorted | Bag page (related: [ITM01](#items-and-gear)) | |
| MNU10 | Unsorted | Equipment page (related: [ITM08](#items-and-gear)) | |
| MNU11 | Unsorted | Shop page (related: [SHP03](#shops-and-rest)) | |
| MNU12 | Unsorted | Journal page (related: [QST12](#quests-and-goals)) | |
| MNU13 | Unsorted | Map page (related: [MAP08](#maps-and-walking)) | |
| MNU14 | Unsorted | Save page (related: [SAV04](#saves-and-profiles)) | |
| MNU15 | Unsorted | Settings page | |
| MNU16 | Unsorted | Return to title screen | |

### Getting around

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| MNU17 | Unsorted | Same menu layout and movement on every screen | |
| MNU18 | Unsorted | Clear back and cancel buttons | |
| MNU19 | Unsorted | Large touch targets | |
| MNU20 | Unsorted | Ask before important or permanent actions | |
| MNU21 | Unsorted | Short on-screen notifications | |
| MNU22 | Unsorted | "You found..." messages for new items | |
| MNU23 | Unsorted | Pause and resume at any time | |
| MNU24 | Unsorted | Layouts for both portrait and landscape | |

[Back to sections](#jump-to-a-section)

## Voice, music and sound

Speech for essential text and a way to repeat it are [already settled](#already-settled). Every voice, tune and effect needs license checks under [ASSETS.md](ASSETS.md).

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| AUD01 | Unsorted | Adjustable speech speed | |
| AUD02 | Unsorted | Separate volume controls for speech, music and effects | |
| AUD03 | Unsorted | Music for each location | |
| AUD04 | Unsorted | Battle music | |
| AUD05 | Unsorted | Sound effects | |
| AUD06 | Unsorted | Short reaction sounds for characters | |
| AUD07 | Unsorted | Visual cues that match important sounds | |
| AUD08 | Unsorted | Narration generated on our own computer and packed into the game (check the voice's license) | |
| AUD09 | Unsorted | Narration spoken by voices installed on the tablet (check which work offline and their terms) | |

[Back to sections](#jump-to-a-section)

## Learning and comfort

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| HLP01 | Unsorted | Playable introduction that teaches the basics | |
| HLP02 | Unsorted | Teach one new thing at a time | |
| HLP03 | Unsorted | Help that fits the current screen or situation | |
| HLP04 | Unsorted | Replay any tutorial | |
| HLP05 | Unsorted | Markers that point to the current objective | |
| HLP06 | Unsorted | Choose how many hints appear | |
| HLP07 | Unsorted | Reduced motion setting | |
| HLP08 | Unsorted | Adjustable text size | |
| HLP09 | Unsorted | Icons beside words | |
| HLP10 | Unsorted | Meaning shown with shapes or labels as well as color | |
| HLP11 | Unsorted | Offer help when the player seems stuck | |
| HLP12 | Unsorted | Way to get free if the character is trapped or lost | |

[Back to sections](#jump-to-a-section)

## Saves and profiles

### Saving

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SAV01 | Unsorted | Several save slots | |
| SAV02 | Unsorted | Separate player profiles on a shared tablet | |
| SAV03 | Unsorted | Automatic saves | |
| SAV04 | Unsorted | Save whenever you choose | |
| SAV05 | Unsorted | Automatic save before each battle | |
| SAV06 | Unsorted | After defeat, resume from a recent point | |
| SAV17 | Unsorted | Save progress on the tablet, without needing a connection | |

### What a save remembers

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SAV07 | Unsorted | Location | |
| SAV08 | Unsorted | Bag, gear and money | |
| SAV09 | Unsorted | Levels, skills and other growth | |
| SAV10 | Unsorted | Changes to the world | |
| SAV11 | Unsorted | Quest progress | |
| SAV12 | Unsorted | Opened chests | |

### Keeping saves safe

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| SAV13 | Unsorted | Convert older saves so they keep working after game updates (related: [SAV18](#saves-and-profiles)) | |
| SAV14 | Unsorted | Export a save to a file | |
| SAV15 | Unsorted | Import a save from a file (related: [SAV14](#saves-and-profiles)) | |
| SAV16 | Unsorted | Protection against deleting a save by accident | |
| SAV18 | Unsorted | Mark each save with a format version (related: [SAV13](#saves-and-profiles)) | |

[Back to sections](#jump-to-a-section)

## Tablet app

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| TAB01 | Unsorted | Clear sign that everything is downloaded and ready for offline play | |
| TAB02 | Unsorted | Fullscreen play with the Android bars hidden | |
| TAB03 | Unsorted | Keep your place when the tablet rotates | |
| TAB04 | Unsorted | Pick up where you left off after Android closes the game | |
| TAB05 | Unsorted | Pause cleanly for calls, alarms and switching apps | |
| TAB06 | Unsorted | Safe updates that wait for a good moment and keep saves | |
| TAB07 | Unsorted | Smooth performance on the family's actual tablet | |
| TAB08 | Unsorted | Low battery use | |
| TAB09 | Unsorted | Low memory use | |
| TAB10 | Unsorted | Small download and storage size | |

[Back to sections](#jump-to-a-section)

## Tools for making the game

### Creating content

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| DEV01 | Unsorted | Map editor (Tiled is a candidate) | |
| DEV02 | Unsorted | Character data files | |
| DEV03 | Unsorted | Enemy data files | |
| DEV04 | Unsorted | Skill data files | |
| DEV05 | Unsorted | Item data files | |
| DEV06 | Unsorted | Simple format for writing dialogue | |
| DEV07 | Unsorted | Simple format for writing quests | |
| DEV08 | Unsorted | Simple scripts for story events | |
| DEV09 | Unsorted | Tool or format for setting up battles | |
| DEV10 | Unsorted | Tables of what chests and enemies give | |
| DEV11 | Unsorted | Manager for art and sound files | |
| DEV12 | Unsorted | Share animations between characters | |
| DEV13 | Unsorted | Repeatable steps for preparing audio | |

### Checking and testing

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| DEV14 | Unsorted | Check for mistakes in game content | |
| DEV15 | Unsorted | Check for broken links between maps, quests and dialogue | |
| DEV16 | Unsorted | Check for missing narration | |
| DEV17 | Unsorted | Hidden debug menu for jumping around while testing | |
| DEV18 | Unsorted | Battle simulator for testing balance | |
| DEV19 | Unsorted | Save inspector | |
| DEV20 | Unsorted | Automated tests | |

[Back to sections](#jump-to-a-section)

## Bigger ideas

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| BIG01 | Unsorted | Randomly generated places or quests | |
| BIG02 | Unsorted | Crafting | |
| BIG03 | Unsorted | Skill trees | |
| BIG04 | Unsorted | Character classes or changeable jobs | |
| BIG05 | Unsorted | Day and night cycle | |
| BIG06 | Unsorted | Weather that changes during play | |
| BIG07 | Unsorted | Story with many branching paths | |
| BIG08 | Unsorted | Multiple endings (related: [STO16](#dialogue-and-story-scenes)) | |
| BIG09 | Unsorted | New Game Plus: start again and keep some progress | |
| BIG10 | Unsorted | Achievements | |
| BIG11 | Unsorted | Support for player-made additions (mods) | |

### Needs a change to the project's scope

These fall outside the current single-player project, which has no accounts. A pick here records interest only. Changing the scope is a separate decision for the owner.

| ID | Pick | Idea | Notes |
| --- | --- | --- | --- |
| BIG12 | Unsorted | Multiplayer | |
| BIG13 | Unsorted | Player accounts | |
| BIG14 | Unsorted | Cloud saves | |

[Back to sections](#jump-to-a-section)
