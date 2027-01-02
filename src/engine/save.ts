import { DIRECTIONS, type Dir, type GameData, type GameState, type HeroState, type Id, type MapDef, type Place, type SaveFile, type Slot, type Step } from './types.ts';
import { clampHero, covers, isSolid, LAST_ENCOUNTER, levelFor, tileAt, wornItem } from './rules.ts';
import { stepsFit } from './check.ts';

export const SAVE_VERSION = 3;

/** A newer save needs an update, so callers must protect it from replacement. */
export class NewerSaveError extends Error {
  constructor() {
    super('This save cannot be read (made by a newer version of the game).');
    this.name = 'NewerSaveError';
  }
}

type Json = Record<string, unknown>;
/** migrations[n] turns the state of a version n save into version n + 1. */
export type Migrations = Record<number, (state: Json) => Json>;
const MIGRATIONS: Migrations = {
  1: (state) => state, // All four original directions are still valid.
  2: (state) => ({ ...state, danger: 0 }), // A map-local grace period had no cumulative distance.
};

/** During a battle this saves the moment before it began. */
export function toSave(s: GameState, savedAt: string): SaveFile {
  const state = s.battle ? { ...s.checkpoint, battle: null, checkpoint: null } : s;
  return { format: 'ssa-save', version: SAVE_VERSION, savedAt, state: structuredClone(state) };
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

function need(ok: unknown, part: string): asserts ok {
  if (!ok) throw new Error(`This save cannot be read (${part}).`);
}

/**
 * The closest open ground to a tile that an update has blocked. Nothing may stand there at any point in the story,
 * and it can't be an exit, so loading never travels.
 */
function nearestOpen(map: MapDef, x: number, y: number) {
  let best: { x: number; y: number; far: number } | undefined;
  map.tiles.forEach((row, v) => [...row].forEach((_, u) => {
    const far = (u - x) ** 2 + (v - y) ** 2;
    if ((best && best.far <= far) || tileAt(map, u, v).solid) return;
    if (!map.entities.some((e) => (isSolid(e) || e.touch) && covers(e, u, v))) best = { x: u, y: v, far };
  }));
  return best;
}

/**
 * Upgrades and checks a parsed save. Obsolete inventory and gear can be dropped,
 * but skipping pending story steps could strand the player. Reject that checkpoint.
 */
export function loadSave(file: unknown, data: GameData, migrations = MIGRATIONS, resumeStory?: (state: GameState) => void): GameState {
  need(isObject(file) && file.format === 'ssa-save' && typeof file.version === 'number' && Number.isInteger(file.version), 'format');
  if (file.version > SAVE_VERSION) throw new NewerSaveError();
  need(file.version >= 0 && isObject(file.state), 'format');
  let raw: Json = structuredClone(file.state);
  for (let v = file.version; v < SAVE_VERSION; v++) {
    const migrate = migrations[v] ?? MIGRATIONS[v];
    need(migrate, `version ${v}`);
    raw = migrate(raw);
  }

  const strings = (v: unknown, part: string): Id[] => {
    need(Array.isArray(v) && v.every((x) => typeof x === 'string'), part);
    return [...new Set(v as Id[])];
  };
  const place = (v: unknown, part: string): Required<Place> | null => {
    need(isObject(v) && typeof v.map === 'string' && isCount(v.x) && isCount(v.y), part);
    need(DIRECTIONS.some(({ dir }) => dir === v.dir), part);
    const map = Object.hasOwn(data.maps, v.map) ? data.maps[v.map] : undefined;
    const tile = map && tileAt(map, v.x, v.y);
    const spot = tile?.solid ? nearestOpen(map!, v.x, v.y) : tile && { x: v.x, y: v.y };
    return spot ? { map: v.map, x: spot.x, y: spot.y, dir: v.dir as Dir } : null;
  };

  need(isCount(raw.gold) && isCount(raw.seed), 'numbers');
  need(typeof raw.danger === 'number' && raw.danger >= 0 && raw.danger < LAST_ENCOUNTER, 'danger');
  need(isObject(raw.bag) && Object.values(raw.bag).every(isCount), 'bag');
  need(isObject(raw.quests), 'quests');
  need(raw.backdrop === null || typeof raw.backdrop === 'string', 'backdrop');
  need(Array.isArray(raw.queue) && raw.queue.every(isObject), 'story');
  need(Array.isArray(raw.party) && raw.party.length > 0, 'party');

  const bag = Object.fromEntries(Object.entries(raw.bag as Record<Id, number>)
    .filter(([id, n]) => n > 0 && Object.hasOwn(data.items, id)));

  const quests: GameState['quests'] = {};
  for (const [id, stage] of Object.entries(raw.quests)) {
    need(stage === 'done' || isCount(stage), 'quests');
    if (!Object.hasOwn(data.quests, id)) continue;
    quests[id] = stage === 'done' ? stage : Math.min(stage, data.quests[id].stages.length - 1);
  }

  const party = raw.party.map((h: unknown): HeroState => {
    need(isObject(h) && typeof h.id === 'string' && Object.hasOwn(data.heroes, h.id), 'party');
    need(isCount(h.xp) && isCount(h.hp) && isCount(h.mp) && isObject(h.gear), 'party');
    const entries: [Slot, Id][] = [];
    for (const slot of Object.keys(h.gear)) {
      const id = wornItem(data, h.gear, slot);
      if (id !== undefined) entries.push([slot, id]);
    }
    const gear = Object.fromEntries(entries);
    const hero: HeroState = { id: h.id, xp: h.xp, level: levelFor(data, h.xp), hp: Math.max(1, h.hp), mp: h.mp, gear };
    clampHero(data, hero);
    return hero;
  });

  const queue = raw.queue as unknown as Step[];
  const start = { dir: 'down' as Dir, ...data.start.at };
  const safe = place(raw.safe, 'safe place') ?? start;
  const state: GameState = {
    at: place(raw.at, 'location') ?? { ...safe }, safe, party, bag, quests, queue,
    gold: raw.gold, danger: raw.danger, seed: raw.seed, backdrop: queue.length ? raw.backdrop : null,
    flags: strings(raw.flags, 'flags'), opened: strings(raw.opened, 'opened'), battle: null, checkpoint: null,
  };
  // Old checkpoints can still be displaying a reward that has since changed.
  // Translate story progress before checking the resulting steps against today's data.
  let fits;
  try {
    resumeStory?.(state);
    fits = stepsFit(data, state.queue);
  } catch {
    fits = false;
  }
  need(fits, 'story');
  return state;
}
