import { ARROW_DIRECTIONS, DIRECTIONS, type ArrowDir, type Point } from './types.ts';
import type { Card, Condition, EntityDef, GameData, GameState, HeroState, Id, ItemDef, MapDef, Slot, StatName, Stats, Step, WildZone } from './types.ts';

const STAT_NAMES: StatName[] = ['hp', 'mp', 'attack', 'defense', 'speed'];

export function holds(when: Condition | undefined, s: GameState): boolean {
  if (!when) return true;
  const { flags = [], notFlags = [], quest, questDone, item, gold = 0 } = when;
  const stage = quest && s.quests[quest.id];
  return flags.every((f) => s.flags.includes(f))
    && !notFlags.some((f) => s.flags.includes(f))
    && (!quest || (typeof stage === 'number' && (quest.stage === undefined || quest.stage === stage)))
    && (!questDone || s.quests[questDone] === 'done')
    && (!item || (s.bag[item.id] ?? 0) >= (item.count ?? 1))
    && s.gold >= gold;
}

export function isSlot(data: GameData, slot: unknown): slot is Slot {
  return typeof slot === 'string' && slot.trim() !== '' && Object.hasOwn(data.slots, slot)
    && typeof data.slots[slot] === 'string' && data.slots[slot].trim() !== '';
}

/** Only count an item in its own, still-declared slot. */
export function wornItem(data: GameData, gear: Record<string, unknown>, slot: Slot): Id | undefined {
  if (!isSlot(data, slot) || !Object.hasOwn(gear, slot)) return;
  const id = gear[slot];
  if (typeof id === 'string' && Object.hasOwn(data.items, id) && data.items[id].gear?.slot === slot) return id;
}

/** Level growth plus gear. `hp` and `mp` are the maximums. */
export function heroStats(data: GameData, hero: HeroState): Stats {
  const def = data.heroes[hero.id];
  const total = { ...def.base };
  for (const name of STAT_NAMES) total[name] += def.growth[name] * (hero.level - 1);
  for (const slot of Object.keys(hero.gear)) {
    const id = wornItem(data, hero.gear, slot);
    if (id === undefined) continue;
    const bonus = data.items[id].gear!.bonus;
    for (const name of STAT_NAMES) total[name] += bonus[name] ?? 0;
  }
  return total;
}

export function clampHero(data: GameData, hero: HeroState) {
  const max = heroStats(data, hero);
  hero.hp = Math.min(hero.hp, max.hp);
  hero.mp = Math.min(hero.mp, max.mp);
}

export function restore(data: GameData, s: GameState) {
  for (const hero of s.party) ({ hp: hero.hp, mp: hero.mp } = heroStats(data, hero));
}

export const heroSkills = (data: GameData, hero: HeroState): Id[] =>
  data.heroes[hero.id].skills.filter((k) => k.level <= hero.level).map((k) => k.skill);

export const levelFor = (data: GameData, xp: number) => Math.max(1, data.levels.filter((need) => xp >= need).length);

export function addXp(data: GameData, s: GameState, xp: number): Extract<Card, { kind: 'level' }>[] {
  const cards: Extract<Card, { kind: 'level' }>[] = [];
  for (const hero of s.party) {
    hero.xp += xp;
    while (hero.level < levelFor(data, hero.xp)) {
      hero.level++;
      const def = data.heroes[hero.id];
      hero.hp += def.growth.hp;
      hero.mp += def.growth.mp;
      cards.push({
        kind: 'level', hero: hero.id, level: hero.level,
        skills: def.skills.filter((k) => k.level === hero.level).map((k) => k.skill),
      });
    }
  }
  return cards;
}

export function addItem(s: GameState, id: Id, count: number) {
  const left = (s.bag[id] ?? 0) + count;
  if (left > 0) s.bag[id] = left;
  else delete s.bag[id];
}

export const sellPrice = (item: ItemDef) =>
  item.price === undefined ? null : item.sell ?? Math.floor(item.price / 2);

export function isArrowDir(value: unknown): value is ArrowDir {
  return typeof value === 'string' && (ARROW_DIRECTIONS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------- map

export const isSolid = (e: EntityDef) => e.solid ?? (!!e.asset && !e.touch);

export const covers = (e: EntityDef, x: number, y: number) =>
  x >= e.x && y >= e.y && x < e.x + (e.w ?? 1) && y < e.y + (e.h ?? 1);

export const present = (map: MapDef, s: GameState) => map.entities.filter((e) => holds(e.when, s));

export const touchSteps = (e: EntityDef, s: GameState) => e.touch?.find((b) => holds(b.when, s))?.steps;

export const hasDirectTravel = (steps: Step[] | undefined) => steps?.some((step) => step.t === 'travel') ?? false;

export const tileAt = (map: MapDef, x: number, y: number) => map.legend[map.tiles[y]?.[x]];

export const terrainRate = (map: MapDef, x: number, y: number) => tileAt(map, x, y).rate ?? 1;

export const stepCost = (dx: number, dy: number, rate: number) => (dx && dy ? Math.SQRT2 : 1) * rate;

export function walkable(map: MapDef, s: GameState, x: number, y: number): boolean {
  const tile = tileAt(map, x, y);
  return !!tile && !tile.solid && !map.entities.some((e) => isSolid(e) && covers(e, x, y) && holds(e.when, s));
}

/** Both sides of a diagonal must be clear, including solid characters and props. */
export function canStep(map: MapDef, s: GameState, from: Point, x: number, y: number): boolean {
  return Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) === 1 && walkable(map, s, x, y)
    && (x === from.x || y === from.y || (walkable(map, s, x, from.y) && walkable(map, s, from.x, y)));
}

export const stepDirection = (dx: number, dy: number) => DIRECTIONS.find((d) => d.dx === dx && d.dy === dy)!.dir;

export const tappable = (e: EntityDef, s: GameState) =>
  (!!e.chest && !s.opened.includes(e.id)) || !!e.use?.some((b) => holds(b.when, s));

/** Shortest eight-way distance to a footprint in open ground. */
export function distanceTo(e: Point & { w?: number; h?: number }, x: number, y: number): number {
  const dx = Math.max(e.x - x, 0, x - (e.x + (e.w ?? 1) - 1));
  const dy = Math.max(e.y - y, 0, y - (e.y + (e.h ?? 1) - 1));
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
}

export const wildZone = (map: MapDef, s: GameState): WildZone | undefined => map.wild?.find((z) => holds(z.when, s));

export const FIRST_ENCOUNTER = 32;
export const LAST_ENCOUNTER = 48;

/** Each remaining whole unit is equally likely. Crossing two in a diagonal gets both checks. */
export function encounterDue(before: number, after: number, random: () => number): boolean {
  for (let unit = Math.max(FIRST_ENCOUNTER, Math.floor(before) + 1); unit <= after; unit++) {
    if (unit >= LAST_ENCOUNTER || random() < 1 / (LAST_ENCOUNTER + 1 - unit)) return true;
  }
  return false;
}
