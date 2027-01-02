/**
 * Shared contracts. Data and state are plain JSON; nothing here knows about Phaser, the DOM or storage.
 * Coordinates are tile units, origin top-left. A tile is 16px.
 */
export const TILE_SIZE = 16;

export type Id = string;
/** Semantic asset key. The renderer maps keys to files. */
export type AssetKey = string;
export const DIRECTIONS = [
  { dx: 0, dy: 1, dir: 'down' }, { dx: 1, dy: 0, dir: 'right' },
  { dx: 0, dy: -1, dir: 'up' }, { dx: -1, dy: 0, dir: 'left' },
  { dx: 1, dy: 1, dir: 'down-right' }, { dx: 1, dy: -1, dir: 'up-right' },
  { dx: -1, dy: -1, dir: 'up-left' }, { dx: -1, dy: 1, dir: 'down-left' },
] as const;
export type Dir = typeof DIRECTIONS[number]['dir'];
export const ARROW_DIRECTIONS = ['up', 'right', 'down', 'left'] as const;
export type ArrowDir = typeof ARROW_DIRECTIONS[number];
export type RoutePreference = 'roads' | 'shortest';
export interface Point { x: number; y: number }
export interface Place extends Point { map: Id; dir?: Dir }

// ---------------------------------------------------------------- data

export interface GameData {
  version: 1;
  title: string;
  start: { at: Place; party: Id[]; gold: number; items?: Record<Id, number>; steps?: Step[] };
  /** Total experience needed to reach each level. levels[0] is 0 and is level 1. */
  levels: number[];
  /** Everyone who can speak, playable or not. */
  characters: Record<Id, CharacterDef>;
  /** Playable characters. Keys also exist in `characters`. */
  heroes: Record<Id, HeroDef>;
  skills: Record<Id, SkillDef>;
  /** Equipment slot IDs and labels in display order. */
  slots: Record<Slot, string>;
  /** Optional plural labels for equipment slots, keyed by slot ID. */
  slotPlurals?: Record<Slot, string>;
  items: Record<Id, ItemDef>;
  enemies: Record<Id, EnemyDef>;
  encounters: Record<Id, EncounterDef>;
  shops: Record<Id, ShopDef>;
  quests: Record<Id, QuestDef>;
  /** Named step lists, run with { t: 'run', scene }. */
  scenes: Record<Id, Step[]>;
  maps: Record<Id, MapDef>;
  /** Optional field sprite and dialogue portrait substitutions after a story flag. */
  artVariants?: Record<AssetKey, { flag: Id; asset: AssetKey }>;
}

export interface CharacterDef { name: string; portrait?: AssetKey; description?: string }

export interface Stats { hp: number; mp: number; attack: number; magic?: number; defense: number; speed: number }
export type StatName = keyof Stats;

export interface HeroDef {
  asset: AssetKey;
  battleAsset?: AssetKey;
  base: Stats;
  /** Added for each level after the first. */
  growth: Stats;
  skills: { level: number; skill: Id }[];
  /** Damage multiplier by element. Below 1 is a strength, above 1 a weakness. */
  affinities?: Record<string, number>;
  strengths?: string;
  weaknesses?: string;
}

export type Targeting = 'enemy' | 'enemies' | 'self' | 'ally';

export interface SkillDef {
  name: string;
  description: string;
  cost: number;
  /** Seen from the user: an enemy's 'enemy' skill hits a hero. */
  target: Targeting;
  /** Multiplies attack. 1 matches a plain attack. */
  power?: number;
  /** Flat health restored. */
  heal?: number;
  element?: string;
  /** Effect animation key. */
  asset?: AssetKey;
}

export type Slot = string;

export interface ItemUse { hp?: number; mp?: number; revive?: number }

export interface ItemDef {
  name: string;
  description: string;
  /** Optional icon asset key. */
  asset?: AssetKey;
  /** Buying price. Omit for items that cannot be bought. Set only `sell` for sell-only items. */
  price?: number;
  /** Selling price. Defaults to half the price, rounded down. */
  sell?: number;
  /** Single-use effect. `revive` is health on waking; it triggers by itself when a hero is knocked out. */
  use?: ItemUse;
  gear?: { slot: Slot; bonus: Partial<Stats>; effect?: string };
}

export interface EnemyDef {
  name: string;
  asset: AssetKey;
  stats: Stats;
  xp: number;
  gold: number;
  drops?: { item: Id; chance: number }[];
  /** Guard for one turn, then use this attack on each multiple of `every`. */
  chargedAttack?: { every: number; skill: Id };
  /** Matching rules are drawn by weight. With no match the enemy attacks. */
  ai?: EnemyRule[];
}

export interface EnemyRule {
  act: 'attack' | 'defend' | 'skill';
  skill?: Id;
  weight?: number;
  /** All given conditions must hold. Health values are fractions from 0 to 1. */
  when?: { selfHpBelow?: number; targetHpBelow?: number; every?: number };
}

export interface EncounterDef {
  enemies: Id[];
  backdrop?: AssetKey;
  /** Line shown as the battle opens. */
  intro?: string;
  /** Friendly practice: losing simply ends the bout with one health and carries on. */
  practice?: boolean;
}

export interface ShopDef { name: string; stock: Id[] }

export interface QuestDef {
  name: string;
  description: string;
  stages: { text: string; goal: Goal }[];
  reward?: { xp?: number; gold?: number; items?: Record<Id, number> };
}

/** Goals complete by themselves when met. `entity` is an entity id. Deliver also takes the items. */
export type Goal =
  | { kind: 'talk'; entity: Id }
  | { kind: 'deliver'; entity: Id; item: Id; count?: number }
  | { kind: 'find'; item: Id; count?: number }
  | { kind: 'reach'; map: Id; area?: { x: number; y: number; w: number; h: number } }
  | { kind: 'battle'; encounter: Id }
  | { kind: 'flag'; flag: Id };

/** Every given part must hold. */
export interface Condition {
  flags?: Id[];
  notFlags?: Id[];
  /** Holds while the quest is active, optionally at one stage (0-based). */
  quest?: { id: Id; stage?: number };
  questDone?: Id;
  item?: { id: Id; count?: number };
  /** Holding at least this much money. */
  gold?: number;
}

export interface MapDef {
  name: string;
  indoor?: boolean;
  /** Optional visual surround outside the map boundary. */
  outside?: string;
  /** Optional explicit tileset/theme ID for the renderer. */
  tileset?: string;
  /** Equal-length ASCII rows. Each character is a key of `legend`. */
  tiles: string[];
  legend: Record<string, TileDef>;
  /** Pictures on the ground, in paint order. Leave it out and the renderer may choose its own. An empty list shows none. */
  decor?: DecorDef[];
  entities: EntityDef[];
  /** Random battles. The first zone whose condition holds is used. No match means no battles. */
  wild?: WildZone[];
}

export interface TileDef {
  asset: AssetKey;
  solid?: boolean;
  /** Danger per tile length, also used by road-preferring routes. Defaults to 1. */
  rate?: 0.5 | 1;
}

/** Only a picture. Tiles and entities decide where people walk and what they can use. */
export interface DecorDef {
  /** Unique across the whole game, among decorations and entities. */
  id: Id;
  asset: AssetKey;
  /** Box in tiles, from its top left. */
  x: number; y: number; w: number; h: number;
}

export interface WildZone {
  when?: Condition;
  encounters: Id[];
}

export interface EntityDef {
  /** Unique across the whole game. */
  id: Id;
  /** Top-left tile of the footprint. Art is bottom-aligned to the footprint and centered. */
  x: number; y: number;
  w?: number; h?: number;
  name?: string;
  /** Leave out for invisible exits and triggers. */
  asset?: AssetKey;
  /** Defaults to true when there is an asset and no `touch`. */
  solid?: boolean;
  /** Present only while this holds. */
  when?: Condition;
  /** Tap: walk next to it, then run the first matching branch. */
  use?: Branch[];
  /** Walk onto it: run the first matching branch. Exits are a touch with a travel step. */
  touch?: Branch[];
  /** Optional exit arrow direction override. Independent of travel destination/facing. */
  arrow?: ArrowDir;
  /** Tap once to collect. `opened` art shows afterwards. */
  chest?: { items?: Record<Id, number>; gold?: number; opened?: AssetKey };
}

export interface Branch { when?: Condition; steps: Step[] }

/** Story script. Steps marked * wait for the player. */
export type Step =
  | { t: 'say'; who?: Id; text: string }                                  // *
  | { t: 'choice'; text: string; who?: Id; options: { text: string; steps: Step[] }[] } // *
  | { t: 'pause' }                                                        // * dramatic pause
  | { t: 'card'; card: Card }                                             // * usually added by the engine
  | { t: 'shop'; shop: Id }                                               // *
  | { t: 'battle'; encounter: Id }                                        // *
  | { t: 'backdrop'; asset: AssetKey | null }                             // full-screen cutscene art, null clears
  | { t: 'flag'; flag: Id; off?: boolean; autosave?: boolean }
  | { t: 'give'; item: Id; count?: number }
  | { t: 'take'; item: Id; count?: number }
  | { t: 'gold'; amount: number }
  | { t: 'quest'; id: Id }                                                // start
  | { t: 'travel'; to: Place }
  | { t: 'rest'; cost?: number }                                          // full recovery and new safe place
  | { t: 'safe' }                                                         // new safe place only
  | { t: 'if'; when: Condition; then: Step[]; else?: Step[] }
  | { t: 'run'; scene: Id };

/** Short pop-up the player dismisses. */
export type Card =
  | { kind: 'found'; items: Record<Id, number>; gold?: number }
  | { kind: 'level'; hero: Id; level: number; skills: Id[] }
  | { kind: 'quest'; quest: Id; done: boolean }
  | { kind: 'note'; text: string };

// ---------------------------------------------------------------- state

export interface GameState {
  at: Required<Place>;
  safe: Required<Place>;
  party: HeroState[];
  gold: number;
  bag: Record<Id, number>;
  flags: Id[];
  opened: Id[];
  /** Stage index, or 'done'. Missing means not started. */
  quests: Record<Id, number | 'done'>;
  /** Remaining story steps. The first one is what the player sees. */
  queue: Step[];
  backdrop: AssetKey | null;
  /** Terrain-weighted distance since the last random encounter. */
  danger: number;
  seed: number;
  battle: BattleState | null;
  /** State just before the current battle. */
  checkpoint: Omit<GameState, 'battle' | 'checkpoint'> | null;
}

export interface HeroState {
  id: Id;
  xp: number;
  level: number;
  hp: number;
  mp: number;
  gear: Partial<Record<Slot, Id>>;
}

export type BattlePhase = 'intro' | 'command' | 'victory' | 'defeat';

export interface BattleState {
  encounter: Id;
  phase: BattlePhase;
  round: number;
  /** Combatant ids still to act this round, current actor first. */
  order: Id[];
  fighters: Fighter[];
  results: BattleResults | null;
}

/** Hero fighters use the hero id; enemies use "enemyId#1". */
export interface Fighter {
  id: Id;
  ref: Id;
  side: 'hero' | 'enemy';
  hp: number;
  mp: number;
  guarding: boolean;
  turns: number;
}

/** Level cards are shown after the results close. */
export interface BattleResults {
  /** False only after losing a practice bout. */
  won: boolean;
  xp: number;
  gold: number;
  items: Record<Id, number>;
  levels: Extract<Card, { kind: 'level' }>[];
}

export interface SaveFile { format: 'ssa-save'; version: number; savedAt: string; state: unknown }

// ---------------------------------------------------------------- actions and events

export type BattleCommand =
  | { kind: 'attack'; target: Id }
  | { kind: 'skill'; skill: Id; target?: Id }
  | { kind: 'item'; item: Id; target?: Id }
  | { kind: 'defend' };

export type Action =
  | { t: 'step'; to: Point }                 // one adjacent tile, sent when the walk animation arrives
  | { t: 'interact'; id: Id }                // sent after the route ends beside it
  | { t: 'next' }                            // dismiss say, pause or card
  | { t: 'choose'; index: number }
  | { t: 'begin' }                           // battle intro finished
  | { t: 'command'; command: BattleCommand }
  | { t: 'closeResults' }
  | { t: 'retry' }
  | { t: 'returnSafe' }
  | { t: 'useItem'; item: Id; hero: Id }     // outside battle
  | { t: 'useSkill'; hero: Id; skill: Id; target: Id } // outside battle
  | { t: 'equip'; hero: Id; item: Id }
  | { t: 'unequip'; hero: Id; slot: Slot }
  | { t: 'buy'; item: Id; count?: number }
  | { t: 'sell'; item: Id; count?: number }
  | { t: 'closeShop' };

export type GameEvent =
  | { t: 'moved'; to: Point; dir: Dir }
  | { t: 'travelled'; to: Place }
  | { t: 'battle'; encounter: Id }
  | { t: 'beat'; beat: Beat }
  | { t: 'ended'; outcome: 'victory' | 'defeat' }
  | { t: 'autosave'; reason: 'travel' | 'battle' | 'progress' }
  | { t: 'rejected'; reason: string };

/** One battle action, in play order. Animate these, then show the settled view. */
export interface Beat {
  actor: Id;
  /** Turn owner first, then upcoming turns. Automatic revivals belong to the triggering turn. */
  order: Id[];
  /** Replacement order when a hit knocks someone out or brings them back. */
  impactOrder?: Id[];
  /** Actor's MP after this action, before later turns or level gains. Each hit reports its target's mpLeft. */
  actorMp: number;
  /** Guard at this beat, before a later turn can clear it. Automatic revival preserves it. */
  actorGuarding: boolean;
  kind: 'attack' | 'skill' | 'item' | 'defend' | 'revive';
  /** Skill or item id. */
  id?: Id;
  asset?: AssetKey;
  /** Ready-made plain sentence. */
  text: string;
  hits: { target: Id; damage?: number; heal?: number; mp?: number; hp: number; mpLeft: number; ko: boolean }[];
}

export type MenuAction = Extract<Action, { t: 'useItem' | 'useSkill' | 'equip' | 'unequip' }>;

export interface ActionPreview {
  before: HeroView;
  after: HeroView;
  /** Present only when previewing `useSkill` cast on another hero. */
  caster?: { before: HeroView; after: HeroView };
  /** Plain refusal reason if the action would be rejected (ignoring the battle restriction), or null if valid. */
  reason: string | null;
}

/** Walk `steps` one at a time, then interact if `interact` is set. */
export interface Route { steps: Point[]; interact?: Id }

// ---------------------------------------------------------------- view

export type Mode =
  | 'explore' | 'say' | 'choice' | 'pause' | 'card' | 'shop'
  | 'battle' | 'results' | 'defeat';

/** Everything the renderer and menus need, already looked up. Rebuilt after each action. */
export interface GameView {
  mode: Mode;
  danger: { level: 'calm' | 'rising' | 'near'; rate: 0 | 0.5 | 1 } | null;
  map: { id: Id; name: string; indoor: boolean; outside?: string; tileset?: string; width: number; height: number; tiles: string[]; legend: Record<string, TileDef>; decor?: DecorDef[] };
  player: { x: number; y: number; dir: Dir; asset: AssetKey };
  entities: EntityView[];
  backdrop: AssetKey | null;
  say: { name: string; portrait: AssetKey | null; text: string } | null;
  choices: string[];
  card: CardView | null;
  shop: { name: string; stock: ItemView[]; sellable: ItemView[] } | null;
  battle: BattleView | null;
  /** Live fighter hp, mp and skill readiness during combat; settled party values once battle results appear. */
  party: HeroView[];
  slots: Record<Slot, string>;
  slotPlurals: Record<Slot, string>;
  bag: ItemView[];
  gold: number;
  quests: { id: Id; name: string; description: string; goal: string | null; past: string[]; done: boolean }[];
  canSave: boolean;
}

export interface EntityView { id: Id; name: string; asset: AssetKey | null; x: number; y: number; w: number; h: number; solid: boolean; tappable: boolean; arrow?: ArrowDir }
export interface CardView { kind: Card['kind']; title: string; lines: string[] }
export type ItemKind = 'supply' | 'gear' | 'treasure';
export interface ItemView {
  id: Id; name: string; description: string; count: number;
  kind: ItemKind; asset: AssetKey | null; effect: string; use: ItemUse | null;
  buy: number | null; sell: number | null; canBuy: boolean;
  slot: Slot | null; bonus: Partial<Stats>; usable: boolean;
}
export interface SkillView {
  id: Id; name: string; description: string; cost: number; target: Targeting;
  heal: number; field: boolean; ready: boolean;
}
export interface StatContribution { slot: Slot; item: Id; name: string; amount: number }
export interface StatBreakdown { base: number; gear: StatContribution[] }
export type StatBreakdowns = Record<Exclude<StatName, 'magic'>, StatBreakdown> & { magic?: StatBreakdown };
export interface HeroView {
  id: Id; name: string; description: string; asset: AssetKey; battleAsset?: AssetKey; portrait: AssetKey | null;
  level: number; xp: number; nextXp: number | null;
  hp: number; mp: number; stats: Stats; breakdown: StatBreakdowns;
  skills: SkillView[]; gear: Record<Slot, ItemView | null>;
  strengths: string; weaknesses: string;
}
export interface FighterView { id: Id; name: string; side: 'hero' | 'enemy'; asset: AssetKey; hp: number; maxHp: number; mp: number; maxMp: number; guarding: boolean; ko: boolean }
export interface BattleView {
  phase: BattlePhase;
  backdrop: AssetKey | null;
  intro: string;
  fighters: FighterView[];
  /** Fighter ids, current actor first, continuing into the next round. */
  order: Id[];
  /** Hero whose command is awaited. */
  actor: Id | null;
  /** Name of an attack an enemy has readied for its next turn. */
  warning: string | null;
  skills: SkillView[];
  items: ItemView[];
  results: { won: boolean; xp: number; gold: number; items: { name: string; count: number }[]; } | null;
}
