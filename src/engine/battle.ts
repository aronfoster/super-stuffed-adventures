import type { BattleCommand, BattleState, Beat, EnemyRule, Fighter, GameData, GameEvent, GameState, Id, SkillDef, Stats } from './types.ts';
import { addItem, addXp, heroSkills, heroStats } from './rules.ts';

/** Shared by every rule that changes state. */
export interface Context {
  data: GameData;
  s: GameState;
  events: GameEvent[];
  random: () => number;
}

/** Thrown for input that is not allowed right now. The game turns it into a 'rejected' event. */
export class Rejected extends Error {}
export function must(ok: unknown, reason: string): asserts ok {
  if (!ok) throw new Rejected(reason);
}

const heroOf = (c: Context, f: Fighter) => c.s.party.find((h) => h.id === f.ref)!;
export const fighterStats = (data: GameData, s: GameState, f: Fighter): Stats =>
  f.side === 'enemy' ? data.enemies[f.ref].stats : heroStats(data, s.party.find((h) => h.id === f.ref)!);

export function fighterName(data: GameData, battle: BattleState, f: Fighter): string {
  if (f.side === 'hero') return data.characters[f.ref].name;
  const twins = battle.fighters.filter((o) => o.ref === f.ref);
  return data.enemies[f.ref].name + (twins.length > 1 ? ` ${twins.indexOf(f) + 1}` : '');
}

const alive = (b: BattleState, side: Fighter['side']) => b.fighters.filter((f) => f.side === side && f.hp > 0);
const remaining = (b: BattleState) => b.order.filter((id) => b.fighters.some((f) => f.id === id && f.hp > 0));

/** Fastest first. Heroes win ties. */
export function roundOrder(data: GameData, s: GameState, b: BattleState): Id[] {
  return b.fighters.filter((f) => f.hp > 0)
    .sort((a, z) => fighterStats(data, s, z).speed - fighterStats(data, s, a).speed)
    .map((f) => f.id);
}

/** The rest of this round and the next, at the instant shown. */
export function turnOrder(data: GameData, s: GameState): Id[] {
  const b = s.battle;
  if (!b || b.phase === 'victory' || b.phase === 'defeat') return [];
  const standing = remaining(b);
  if (standing[0] !== b.order[0]) return []; // A self-KO doesn't start the next turn.
  // The finishing action is still playing, but there is no next turn unless someone revives.
  if (!alive(b, 'enemy').length || !alive(b, 'hero').length) return standing.slice(0, 1);
  return [...standing, ...roundOrder(data, s, b)];
}

export function startBattle(c: Context, encounter: Id) {
  const { data, s } = c;
  const { battle: _b, checkpoint: _c, ...before } = s;
  s.checkpoint = structuredClone(before);
  const counts: Record<Id, number> = {};
  const blank = { guarding: false, turns: 0 };
  s.battle = {
    encounter, phase: 'intro', round: 1, order: [], results: null,
    fighters: [
      ...s.party.map((h): Fighter => ({ id: h.id, ref: h.id, side: 'hero', hp: h.hp, mp: h.mp, ...blank })),
      ...data.encounters[encounter].enemies.map((ref): Fighter => {
        const n = (counts[ref] = (counts[ref] ?? 0) + 1);
        const { hp, mp } = data.enemies[ref].stats;
        return { id: `${ref}#${n}`, ref, side: 'enemy', hp, mp, ...blank };
      }),
    ],
  };
  s.battle.order = roundOrder(data, s, s.battle);
  c.events.push({ t: 'battle', encounter }, { t: 'autosave', reason: 'battle' });
}

/** Runs enemy turns until a hero must choose or the battle ends. */
export function runTurns(c: Context) {
  const b = c.s.battle!;
  for (;;) {
    if (!alive(b, 'enemy').length) return finish(c, true);
    if (!alive(b, 'hero').length) return finish(c, false);
    b.order = remaining(b);
    if (!b.order.length) {
      b.round++;
      b.order = roundOrder(c.data, c.s, b);
    }
    const actor = b.fighters.find((f) => f.id === b.order[0])!;
    actor.guarding = false;
    actor.turns++;
    if (actor.side === 'hero') {
      b.phase = 'command';
      return;
    }
    enemyTurn(c, actor);
    b.order.shift();
  }
}

export function heroCommand(c: Context, command: BattleCommand) {
  const b = c.s.battle!;
  const actor = b.fighters.find((f) => f.id === b.order[0])!;
  const target = 'target' in command ? b.fighters.find((f) => f.id === command.target) : undefined;
  if (command.kind === 'defend') defend(c, actor);
  else if (command.kind === 'attack') {
    must(target?.side === 'enemy' && target.hp > 0, 'Choose an opponent.');
    strike(c, actor, [target]);
  } else if (command.kind === 'skill') {
    must(heroSkills(c.data, heroOf(c, actor)).includes(command.skill), 'That skill is not known yet.');
    const skill = c.data.skills[command.skill];
    must(actor.mp >= skill.cost, 'Not enough magic.');
    const targets = targetsOf(b, actor, skill, target);
    must(targets.length, 'Choose a target.');
    if (skill.heal && (skill.power ?? 0) <= 0) {
      must(targets.some((f) => f.hp < fighterStats(c.data, c.s, f).hp), 'That would not help right now.');
    }
    useSkill(c, actor, command.skill, targets);
  } else {
    const use = c.data.items[command.item]?.use;
    must(use && c.s.bag[command.item], 'That item cannot be used now.');
    const who = target ?? actor;
    const max = fighterStats(c.data, c.s, who);
    must(who.side === 'hero' && (who.hp > 0
      ? (use.hp && who.hp < max.hp) || (use.mp && who.mp < max.mp)
      : use.revive), 'That would not help right now.');
    addItem(c.s, command.item, -1);
    const order = turnOrder(c.data, c.s);
    const reviving = who.hp === 0;
    const heal = Math.min(max.hp - who.hp, who.hp > 0 ? use.hp ?? 0 : use.revive!);
    const mp = who.hp > 0 ? Math.min(max.mp - who.mp, use.mp ?? 0) : 0;
    who.hp += heal;
    who.mp += mp;
    const names = [fighterName(c.data, b, actor), c.data.items[command.item].name];
    beat(c, actor, {
      kind: 'item', id: command.item, text: `${names[0]} used ${names[1]}.`, hits: [hit(who, { heal, mp })],
      order, ...(reviving && { impactOrder: turnOrder(c.data, c.s) }),
    });
  }
  b.order.shift();
  runTurns(c);
}

function targetsOf(b: BattleState, actor: Fighter, skill: SkillDef, chosen?: Fighter): Fighter[] {
  const foes = alive(b, actor.side === 'hero' ? 'enemy' : 'hero');
  if (skill.target === 'self') return [actor];
  if (skill.target === 'enemies') return foes;
  const pool = skill.target === 'ally' ? alive(b, actor.side) : foes;
  if (chosen) return pool.filter((f) => f === chosen);
  return skill.target === 'ally' ? [actor] : pool.length === 1 ? pool : [];
}

/** Previewing a charge never rolls the dice or spends MP. */
export function chargedSkill(data: GameData, enemy: Fighter, turn: number): Id | undefined {
  const attack = data.enemies[enemy.ref].chargedAttack;
  if (attack && turn % attack.every === 0 && enemy.mp >= data.skills[attack.skill].cost) return attack.skill;
}

function enemyTurn(c: Context, actor: Fighter) {
  const b = c.s.battle!;
  const heroes = alive(b, 'hero');
  const victim = heroes[Math.floor(c.random() * heroes.length)];
  const skillId = chargedSkill(c.data, actor, actor.turns);
  if (skillId) return useSkill(c, actor, skillId, [victim]);
  if (chargedSkill(c.data, actor, actor.turns + 1)) return defend(c, actor);

  const share = (f: Fighter) => f.hp / fighterStats(c.data, c.s, f).hp;
  const fits = ({ act, skill, when = {} }: EnemyRule) =>
    (act !== 'skill' || actor.mp >= c.data.skills[skill!].cost)
    && (when.selfHpBelow === undefined || share(actor) < when.selfHpBelow)
    && (when.targetHpBelow === undefined || share(victim) < when.targetHpBelow)
    && (when.every === undefined || actor.turns % when.every === 0);
  const rules = (c.data.enemies[actor.ref].ai ?? []).filter(fits);
  let roll = c.random() * rules.reduce((sum, r) => sum + (r.weight ?? 1), 0);
  const rule = rules.find((r) => (roll -= r.weight ?? 1) < 0);

  if (rule?.act === 'defend') return defend(c, actor);
  if (rule?.act !== 'skill') return strike(c, actor, [victim]);
  const skill = c.data.skills[rule.skill!];
  const mostHurt = alive(b, 'enemy').sort((a, z) => share(a) - share(z))[0];
  useSkill(c, actor, rule.skill!, targetsOf(b, actor, skill, skill.target === 'ally' ? mostHurt : victim));
}

const hit = (f: Fighter, change: { damage?: number; heal?: number; mp?: number }): Beat['hits'][number] =>
  ({ target: f.id, ...change, hp: f.hp, mpLeft: f.mp, ko: f.hp <= 0 });

function beat(c: Context, actor: Fighter, action: Omit<Beat, 'actor' | 'actorMp' | 'actorGuarding'>) {
  c.events.push({ t: 'beat', beat: { actor: actor.id, actorMp: actor.mp, actorGuarding: actor.guarding, ...action } });
}

function defend(c: Context, actor: Fighter) {
  actor.guarding = true;
  beat(c, actor, { kind: 'defend', text: `${fighterName(c.data, c.s.battle!, actor)} is ready to block.`, hits: [], order: turnOrder(c.data, c.s) });
}

function useSkill(c: Context, actor: Fighter, id: Id, targets: Fighter[]) {
  actor.mp -= c.data.skills[id].cost;
  strike(c, actor, targets, id);
}

function strike(c: Context, actor: Fighter, targets: Fighter[], skillId?: Id) {
  const b = c.s.battle!;
  const skill = skillId === undefined ? undefined : c.data.skills[skillId];
  const power = skill ? skill.power ?? 0 : 1;
  const name = fighterName(c.data, b, actor);
  const order = turnOrder(c.data, c.s);
  const hits = targets.map((target) => {
    let heal = 0;
    let damage = 0;
    if (skill?.heal) {
      heal = Math.min(skill.heal, fighterStats(c.data, c.s, target).hp - target.hp);
      target.hp += heal;
    }
    if (power > 0) {
      const affinity = target.side === 'hero' ? c.data.heroes[target.ref].affinities?.[skill?.element ?? ''] ?? 1 : 1;
      const raw = fighterStats(c.data, c.s, actor).attack * power - fighterStats(c.data, c.s, target).defense / 2;
      const swing = 0.9 + 0.2 * c.random();
      damage = Math.max(1, Math.round(raw * affinity * swing * (target.guarding ? 0.5 : 1)));
      target.hp = Math.max(0, target.hp - damage);
    }
    return hit(target, { ...(damage && { damage }), ...(heal && { heal }) });
  });
  beat(c, actor, {
    kind: skill ? 'skill' : 'attack', hits,
    order, ...(hits.some((h) => h.ko) && { impactOrder: turnOrder(c.data, c.s) }),
    ...(skill && { id: skillId, asset: skill.asset }),
    text: skill ? `${name} used ${skill.name}.` : `${name} attacked ${fighterName(c.data, b, targets[0])}.`,
  });
  for (const target of targets) if (target.side === 'hero' && target.hp <= 0) wake(c, target);
}

/** A revive item saves a hero by itself, so it also works when adventuring alone. */
function wake(c: Context, hero: Fighter) {
  const id = Object.keys(c.s.bag).find((item) => c.data.items[item].use?.revive);
  if (!id) return;
  const item = c.data.items[id];
  addItem(c.s, id, -1);
  const order = turnOrder(c.data, c.s);
  hero.hp = Math.min(item.use!.revive!, fighterStats(c.data, c.s, hero).hp);
  beat(c, hero, {
    kind: 'revive', id, hits: [hit(hero, { heal: hero.hp })],
    order, impactOrder: turnOrder(c.data, c.s),
    text: `${item.name} helped ${fighterName(c.data, c.s.battle!, hero)} back up!`,
  });
}

/** Experience kept after a loss: up to half the prize, by how close it was. */
export function lessonXp(data: GameData, b: BattleState): number {
  const foes = b.fighters.filter((f) => f.side === 'enemy');
  const prize = foes.reduce((sum, f) => sum + data.enemies[f.ref].xp * (1 - f.hp / data.enemies[f.ref].stats.hp), 0);
  return Math.max(1, Math.round(prize / 2));
}

function finish(c: Context, won: boolean) {
  const { data, s } = c;
  const b = s.battle!;
  c.events.push({ t: 'ended', outcome: won ? 'victory' : 'defeat' });
  b.phase = won ? 'victory' : 'defeat';
  if (!won && !data.encounters[b.encounter].practice) return;

  for (const f of b.fighters) if (f.side === 'hero') Object.assign(heroOf(c, f), { hp: Math.max(1, f.hp), mp: f.mp });
  b.results = { won, xp: 0, gold: 0, items: {}, levels: [] };
  if (!won) return;
  for (const f of b.fighters) {
    if (f.side !== 'enemy') continue;
    const enemy = data.enemies[f.ref];
    b.results.xp += enemy.xp;
    b.results.gold += enemy.gold;
    for (const drop of enemy.drops ?? []) {
      if (c.random() < drop.chance) b.results.items[drop.item] = (b.results.items[drop.item] ?? 0) + 1;
    }
  }
  s.gold += b.results.gold;
  for (const [id, n] of Object.entries(b.results.items)) addItem(s, id, n);
  b.results.levels = addXp(data, s, b.results.xp);
}
