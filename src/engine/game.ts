import type { Action, ActionPreview, Card, Dir, GameData, GameEvent, GameState, GameView, Goal, Id, MenuAction, Place, Route, RoutePreference, SaveFile, Step } from './types.ts';
import { addItem, addXp, canStep, clampHero, covers, distanceTo, encounterDue, hasDirectTravel, heroSkills, heroStats, holds, isFieldSkill, isSlot, isSolid, present, restore, sellPrice, stepCost, stepDirection, tappable, terrainRate, touchSteps, wildZone, wornItem } from './rules.ts';
import { heroCommand, lessonXp, must, Rejected, runTurns, startBattle } from './battle.ts';
import type { Context } from './battle.ts';
import { findRoute } from './route.ts';
import { toSave } from './save.ts';
import { buildView, heroView, modeOf } from './view.ts';

const WAITING = new Set<Step['t']>(['say', 'choice', 'pause', 'card', 'shop', 'battle']);

export function newGame(data: GameData, seed = Math.floor(Math.random() * 2 ** 32)): GameState {
  const { at, party, gold, items = {}, steps = [] } = data.start;
  const place = { dir: 'down' as Dir, ...at };
  const s: GameState = {
    at: place, safe: { ...place }, gold, bag: { ...items }, flags: [], opened: [], quests: {},
    party: party.map((id) => ({ id, xp: 0, level: 1, hp: 0, mp: 0, gear: {} })),
    queue: structuredClone(steps), backdrop: null, danger: 0, seed, battle: null, checkpoint: null,
  };
  restore(data, s);
  return s;
}

export class Game {
  readonly data: GameData;
  #state: GameState;
  #random?: () => number;

  /** `random` replaces the seeded dice, for tests. */
  constructor(data: GameData, options: { state?: GameState; random?: () => number } = {}) {
    this.data = data;
    this.#random = options.random;
    this.#state = structuredClone(options.state ?? newGame(data));
    settle(this.#context());
  }

  get state(): Readonly<GameState> { return this.#state; }

  view(): GameView { return buildView(this.data, this.#state); }

  route(x: number, y: number, preference: RoutePreference = 'roads'): Route | null {
    return modeOf(this.#state) === 'explore' ? findRoute(this.data, this.#state, x, y, preference) : null;
  }

  save(savedAt = new Date().toISOString()): SaveFile { return toSave(this.#state, savedAt); }

  /** Non-mutating menu preview using live battle resources when in combat; shares logic with `dispatch`. */
  preview(action: MenuAction): ActionPreview {
    const s = this.#state;
    const findHero = (state: GameState, id: Id) => {
      const hero = state.party.find((h) => h.id === id);
      if (!hero) throw new Error(`Unknown hero "${id}".`);
      return hero;
    };
    findHero(s, action.hero);
    if (action.t === 'useSkill') findHero(s, action.target);

    const subjectId = action.t === 'useSkill' ? action.target : action.hero;
    const casterId = action.t === 'useSkill' && action.target !== action.hero ? action.hero : null;
    const draft = structuredClone(s);
    if (draft.battle && !draft.battle.results) {
      for (const f of draft.battle.fighters) {
        if (f.side !== 'hero') continue;
        const hero = draft.party.find((h) => h.id === f.ref);
        if (hero) Object.assign(hero, { hp: f.hp, mp: f.mp });
      }
    }
    draft.battle = null;

    const before = heroView(this.data, draft, findHero(draft, subjectId));
    const casterBefore = casterId ? heroView(this.data, draft, findHero(draft, casterId)) : undefined;
    try {
      applyMenuAction(this.data, draft, action);
    } catch (error) {
      if (error instanceof Rejected) {
        return {
          before, after: structuredClone(before),
          ...(casterBefore && { caster: { before: casterBefore, after: structuredClone(casterBefore) } }),
          reason: error.message,
        };
      }
      throw error;
    }

    const after = heroView(this.data, draft, findHero(draft, subjectId));
    const casterAfter = casterId ? heroView(this.data, draft, findHero(draft, casterId)) : undefined;
    return {
      before, after,
      ...(casterBefore && casterAfter && { caster: { before: casterBefore, after: casterAfter } }),
      reason: null,
    };
  }

  dispatch(action: Action): GameEvent[] {
    const before = this.#state;
    this.#state = structuredClone(before);
    const c = this.#context();
    try {
      act(c, action);
      settle(c);
      return c.events;
    } catch (error) {
      this.#state = before;
      if (error instanceof Rejected) return [{ t: 'rejected', reason: error.message }];
      throw error;
    }
  }

  #context(): Context {
    const s = this.#state;
    return { data: this.data, s, events: [], random: this.#random ?? (() => roll(s)) };
  }
}

/** Small seeded generator (mulberry32). The seed lives in the save. */
function roll(s: GameState): number {
  s.seed = (s.seed + 0x6d2b79f5) >>> 0;
  let n = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
  n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
  return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
}

function act(c: Context, a: Action) {
  const { data, s } = c;
  const mode = modeOf(s);
  const need = (...modes: string[]) => must(modes.includes(mode), 'Not available right now.');
  const first = s.queue[0];

  switch (a.t) {
    case 'step': need('explore'); return step(c, a.to.x, a.to.y);
    case 'interact': need('explore'); return interact(c, a.id);
    case 'next': need('say', 'pause', 'card'); s.queue.shift(); return;
    case 'choose': {
      need('choice');
      const option = first.t === 'choice' && first.options[a.index];
      must(option, 'Choose one of the answers.');
      s.queue.splice(0, 1, ...option.steps);
      return;
    }
    case 'begin':
      must(s.battle?.phase === 'intro', 'The battle has already begun.');
      return runTurns(c);
    case 'command':
      must(s.battle?.phase === 'command', 'Wait for your turn.');
      return heroCommand(c, a.command);
    case 'closeResults': {
      need('results');
      const { encounter, results } = s.battle!;
      endBattle(c);
      s.queue.splice(0, 1, ...results!.levels.map((card): Step => ({ t: 'card', card })));
      if (results!.won) reachGoal(c, (g) => g.kind === 'battle' && g.encounter === encounter);
      c.events.push({ t: 'autosave', reason: 'progress' });
      return;
    }
    case 'retry':
    case 'returnSafe': {
      need('defeat');
      const lesson = lessonXp(data, s.battle!);
      // Keep the dice moving so that a retry can go differently.
      Object.assign(s, s.checkpoint, { seed: s.seed });
      endBattle(c);
      // Every loss teaches something and everyone is rested, so no battle can stay unwinnable.
      const cards = addXp(data, s, lesson).map((card): Step => ({ t: 'card', card }));
      restore(data, s);
      s.queue.unshift(...cards);
      if (a.t === 'retry') return;
      s.queue = cards;
      s.backdrop = null;
      return travel(c, s.safe);
    }
    case 'useItem':
    case 'useSkill':
    case 'equip':
    case 'unequip':
      need('explore');
      return applyMenuAction(data, s, a);
    case 'buy':
    case 'sell': {
      need('shop');
      const item = data.items[a.item];
      const count = a.count ?? 1;
      must(item && Number.isInteger(count) && count > 0, 'That is not for sale.');
      if (a.t === 'buy') {
        must(first.t === 'shop' && data.shops[first.shop].stock.includes(a.item) && item.price !== undefined, 'That is not for sale.');
        must(s.gold >= item.price * count, 'Not enough money.');
        s.gold -= item.price * count;
        return addItem(s, a.item, count);
      }
      const price = sellPrice(item);
      must(price !== null && (s.bag[a.item] ?? 0) >= count, 'That cannot be sold.');
      s.gold += price * count;
      return addItem(s, a.item, -count);
    }
    case 'closeShop': need('shop'); s.queue.shift(); return;
  }
}

function applyMenuAction(data: GameData, s: GameState, a: MenuAction) {
  switch (a.t) {
    case 'useItem': {
      const hero = s.party.find((h) => h.id === a.hero);
      const use = Object.hasOwn(data.items, a.item) ? data.items[a.item].use : undefined;
      must(hero && use && Object.hasOwn(s.bag, a.item) && s.bag[a.item] > 0, 'That item cannot be used now.');
      const max = heroStats(data, hero);
      must(hero.hp > 0 && ((use.hp && hero.hp < max.hp) || (use.mp && hero.mp < max.mp)), 'That would not help right now.');
      hero.hp += use.hp ?? 0;
      hero.mp += use.mp ?? 0;
      clampHero(data, hero);
      return addItem(s, a.item, -1);
    }
    case 'useSkill': {
      const caster = s.party.find((h) => h.id === a.hero);
      must(caster && Object.hasOwn(data.skills, a.skill) && heroSkills(data, caster).includes(a.skill), 'That skill is not known yet.');
      const skill = data.skills[a.skill];
      must(isFieldSkill(skill), 'That skill cannot be used now.');
      must(caster.hp > 0, 'Not available right now.');
      must(caster.mp >= skill.cost, 'Not enough MP.');
      const target = s.party.find((h) => h.id === a.target);
      must(target && (skill.target === 'ally' || target.id === caster.id), 'Choose a target.');
      const max = heroStats(data, target);
      must(target.hp > 0 && target.hp < max.hp, 'That would not help right now.');
      caster.mp -= skill.cost;
      target.hp = Math.min(max.hp, target.hp + skill.heal!);
      return;
    }
    case 'equip':
    case 'unequip': {
      const hero = s.party.find((h) => h.id === a.hero);
      if (a.t === 'equip') {
        must(Object.hasOwn(data.items, a.item) && Object.hasOwn(s.bag, a.item) && s.bag[a.item] > 0, 'That cannot be worn.');
      }
      const slot = a.t === 'equip' ? data.items[a.item]?.gear?.slot : a.slot;
      must(hero && isSlot(data, slot), 'That cannot be worn.');
      const old = wornItem(data, hero.gear, slot);
      must(old || a.t === 'equip', 'Nothing to take off.');
      if (old) addItem(s, old, 1);
      delete hero.gear[slot];
      if (a.t === 'equip') {
        addItem(s, a.item, -1);
        hero.gear = { ...hero.gear, [slot]: a.item };
      }
      return clampHero(data, hero);
    }
  }
}

function endBattle(c: Context) {
  c.s.battle = null;
  c.s.checkpoint = null;
}

/** A branch or called scene may supply its own fight. Check without running it or changing flags. */
function mayStartBattle(data: GameData, steps: Step[]): boolean {
  const seen = new Set<Id>();
  function check(step: Step): boolean {
    switch (step.t) {
      case 'battle': return true;
      case 'choice': return step.options.some(option => option.steps.some(check));
      case 'if': return step.then.some(check) || !!step.else?.some(check);
      case 'run':
        if (seen.has(step.scene)) return false;
        seen.add(step.scene);
        return data.scenes[step.scene].some(check);
      default: return false;
    }
  }
  return steps.some(check);
}

function step(c: Context, x: number, y: number) {
  const { data, s } = c;
  const map = data.maps[s.at.map];
  must(canStep(map, s, s.at, x, y), 'That way is blocked.');
  const dx = x - s.at.x, dy = y - s.at.y;
  const dir = stepDirection(dx, dy);
  Object.assign(s.at, { x, y, dir });
  c.events.push({ t: 'moved', to: { x, y }, dir });

  for (const e of present(map, s)) {
    if (!covers(e, x, y)) continue;
    const steps = touchSteps(e, s);
    if (steps) s.queue.push(...structuredClone(steps));
  }
  // Charge the exit tile on the departing map. If a battle starts, the checkpoint
  // keeps the crossing queued behind it. Give other scripted touches priority.
  if (s.queue.length && (!hasDirectTravel(s.queue) || mayStartBattle(data, s.queue))) return;
  const zone = wildZone(map, s);
  if (!zone) return;
  const before = s.danger;
  s.danger += stepCost(dx, dy, terrainRate(map, x, y));
  if (encounterDue(before, s.danger, c.random)) {
    // Reset before the checkpoint, so Continue and retries keep the same encounter.
    s.danger = 0;
    s.queue.unshift({ t: 'battle', encounter: zone.encounters[Math.floor(c.random() * zone.encounters.length)] });
  }
}

function interact(c: Context, id: Id) {
  const { data, s } = c;
  const e = present(data.maps[s.at.map], s).find((o) => o.id === id);
  must(e && tappable(e, s) && distanceTo(e, s.at.x, s.at.y) <= 1, 'Too far away.');
  if (!covers(e, s.at.x, s.at.y)) {
    s.at.dir = s.at.x < e.x ? 'right' : s.at.x >= e.x + (e.w ?? 1) ? 'left' : s.at.y < e.y ? 'down' : 'up';
  }
  if (e.chest && !s.opened.includes(id)) {
    s.opened.push(id);
    gain(c, e.chest.items ?? {}, e.chest.gold);
    c.events.push({ t: 'autosave', reason: 'progress' });
  } else {
    s.queue.push(...structuredClone(e.use!.find((b) => holds(b.when, s))!.steps));
  }
  // The line above is chosen first, so it matches the goal the player came with.
  reachGoal(c, (g) => {
    if (g.kind === 'talk') return g.entity === id;
    if (g.kind !== 'deliver' || g.entity !== id || (s.bag[g.item] ?? 0) < (g.count ?? 1)) return false;
    addItem(s, g.item, -(g.count ?? 1));
    return true;
  });
}

function travel(c: Context, to: Place) {
  c.s.at = { dir: c.s.at.dir, ...to };
  c.events.push({ t: 'travelled', to: { ...c.s.at } }, { t: 'autosave', reason: 'travel' });
}

/** Adds rewards and shows a card before the rest of the scene. */
function gain({ s }: Context, items: Record<Id, number>, gold = 0) {
  for (const [id, n] of Object.entries(items)) addItem(s, id, n);
  s.gold += gold;
  s.queue.unshift({ t: 'card', card: { kind: 'found', items, gold } });
}

// ---------------------------------------------------------------- story

/** Runs automatic steps and goals until the player has something to do. */
function settle(c: Context) {
  const { s } = c;
  if (s.battle) return;
  for (;;) {
    reachGoal(c, (g) => stateGoal(s, g));
    const next = s.queue[0];
    if (!next) {
      s.backdrop = null;
      return;
    }
    if (WAITING.has(next.t)) {
      if (next.t === 'battle') startBattle(c, next.encounter);
      return;
    }
    s.queue.shift();
    run(c, next);
  }
}

function run(c: Context, step: Step) {
  const { data, s } = c;
  switch (step.t) {
    case 'backdrop': s.backdrop = step.asset; return;
    case 'flag':
      s.flags = s.flags.filter((f) => f !== step.flag);
      if (!step.off) s.flags.push(step.flag);
      // Optional progress (e.g. a repair) can happen before its quest stage.
      if (step.autosave) c.events.push({ t: 'autosave', reason: 'progress' });
      return;
    case 'give': return gain(c, { [step.item]: step.count ?? 1 });
    case 'take': return addItem(s, step.item, -(step.count ?? 1));
    case 'gold':
      if (step.amount > 0) return gain(c, {}, step.amount);
      s.gold = Math.max(0, s.gold + step.amount);
      return;
    case 'quest':
      if (s.quests[step.id] !== undefined) return;
      s.quests[step.id] = 0;
      s.queue.unshift({ t: 'card', card: { kind: 'quest', quest: step.id, done: false } });
      return;
    case 'travel': return travel(c, step.to);
    case 'rest':
      if (s.gold < (step.cost ?? 0)) {
        s.queue.unshift({ t: 'card', card: { kind: 'note', text: `A rest costs ${step.cost} coins.` } });
        return;
      }
      s.gold -= step.cost ?? 0;
      restore(data, s);
      s.safe = { ...s.at };
      c.events.push({ t: 'autosave', reason: 'progress' });
      return;
    case 'safe': s.safe = { ...s.at }; return;
    case 'if': s.queue.unshift(...(holds(step.when, s) ? step.then : step.else ?? [])); return;
    case 'run': s.queue.unshift(...structuredClone(data.scenes[step.scene])); return;
  }
}

function stateGoal(s: GameState, g: Goal): boolean {
  if (g.kind === 'find') return (s.bag[g.item] ?? 0) >= (g.count ?? 1);
  if (g.kind === 'flag') return s.flags.includes(g.flag);
  if (g.kind !== 'reach' || g.map !== s.at.map) return false;
  return !g.area || covers({ id: '', ...g.area }, s.at.x, s.at.y);
}

/** Moves every quest whose current goal is met on by one stage. Finished quests pay out after the scene. */
function reachGoal(c: Context, met: (goal: Goal) => boolean) {
  const { data, s } = c;
  for (const [id, stage] of Object.entries(s.quests)) {
    if (stage === 'done') continue;
    const def = data.quests[id];
    if (!met(def.stages[stage].goal)) continue;
    c.events.push({ t: 'autosave', reason: 'progress' });
    if (stage + 1 < def.stages.length) {
      s.quests[id] = stage + 1;
      continue;
    }
    s.quests[id] = 'done';
    const { xp = 0, gold = 0, items = {} } = def.reward ?? {};
    s.gold += gold;
    for (const [item, n] of Object.entries(items)) addItem(s, item, n);
    const cards: Card[] = [{ kind: 'quest', quest: id, done: true }, ...addXp(data, s, xp)];
    s.queue.push(...cards.map((card): Step => ({ t: 'card', card })));
  }
}
