import type { BattleState, BattleView, Card, CardView, GameData, GameState, GameView, HeroState, HeroView, Id, ItemKind, ItemView, Mode, SkillView } from './types.ts';
import { FIRST_ENCOUNTER, heroBreakdown, heroSkills, isFieldSkill, isSlot, isSolid, present, sellPrice, statsFromBreakdown, tappable, terrainRate, wildZone, wornItem } from './rules.ts';
import { chargedSkill, fighterName, fighterStats, turnOrder } from './battle.ts';

export function modeOf(s: GameState): Mode {
  if (s.battle) return s.battle.results ? 'results' : s.battle.phase === 'defeat' ? 'defeat' : 'battle';
  const first = s.queue[0]?.t;
  return first === 'say' || first === 'choice' || first === 'pause' || first === 'card' || first === 'shop' ? first : 'explore';
}

function itemView(data: GameData, s: GameState, id: Id): ItemView {
  const item = data.items[id];
  const buy = item.price ?? null;
  const slot = isSlot(data, item.gear?.slot) ? item.gear!.slot : null;
  const kind: ItemKind = item.use ? 'supply' : slot !== null ? 'gear' : 'treasure';
  return {
    id, name: item.name, description: item.description, count: s.bag[id] ?? 0,
    kind, asset: item.asset ?? null, effect: slot !== null ? item.gear?.effect ?? '' : '', use: item.use ? { ...item.use } : null,
    buy, sell: sellPrice(item), canBuy: buy !== null && s.gold >= buy,
    slot, bonus: item.gear?.bonus ?? {}, usable: !!(item.use?.hp || item.use?.mp),
  };
}

const skillView = (data: GameData, id: Id, mp: number): SkillView => {
  const skill = data.skills[id];
  return {
    id, name: skill.name, description: skill.description, cost: skill.cost, target: skill.target,
    heal: skill.heal ?? 0, field: isFieldSkill(skill), ready: mp >= skill.cost,
  };
};

export function heroView(data: GameData, s: GameState, h: HeroState): HeroView {
  const def = data.heroes[h.id];
  const character = data.characters[h.id];
  const fighter = s.battle && !s.battle.results
    ? s.battle.fighters.find((f) => f.side === 'hero' && f.ref === h.id)
    : undefined;
  const hp = fighter ? fighter.hp : h.hp;
  const mp = fighter ? fighter.mp : h.mp;
  const breakdown = heroBreakdown(data, h);
  const gear = Object.fromEntries(Object.keys(data.slots).map((slot) => {
    const id = wornItem(data, h.gear, slot);
    return [slot, id === undefined ? null : itemView(data, s, id)];
  }));
  return {
    id: h.id, name: character.name, description: character.description ?? '', portrait: character.portrait ?? null,
    asset: def.asset, battleAsset: def.battleAsset, level: h.level, xp: h.xp, nextXp: data.levels[h.level] ?? null, hp, mp,
    stats: statsFromBreakdown(breakdown), breakdown, skills: heroSkills(data, h).map((id) => skillView(data, id, mp)),
    gear,
    strengths: def.strengths ?? '', weaknesses: def.weaknesses ?? '',
  };
}

function cardView(data: GameData, card: Card): CardView {
  const items = (list: Record<Id, number>) =>
    Object.entries(list).map(([id, n]) => data.items[id].name + (n > 1 ? ` x${n}` : ''));
  const coins = (n = 0) => (n ? [`${n} ${n === 1 ? 'coin' : 'coins'}`] : []);
  const { kind } = card;
  if (kind === 'found') return { kind, title: 'You found...', lines: [...items(card.items), ...coins(card.gold)] };
  if (kind === 'note') return { kind, title: '', lines: [card.text] };
  if (kind === 'level') {
    return {
      kind, title: `Level ${card.level}!`,
      lines: [`${data.characters[card.hero].name} grew stronger!`, ...card.skills.map((id) => `New skill: ${data.skills[id].name}`)],
    };
  }
  const quest = data.quests[card.quest];
  const reward = quest.reward ?? {};
  return card.done
    ? { kind, title: 'Quest complete!', lines: [quest.name, ...(reward.xp ? [`${reward.xp} experience`] : []), ...items(reward.items ?? {}), ...coins(reward.gold)] }
    : { kind, title: 'New quest', lines: [quest.name, quest.description] };
}

function battleView(data: GameData, s: GameState, b: BattleState): BattleView {
  const encounter = data.encounters[b.encounter];
  const first = b.phase === 'command' ? b.fighters.find((f) => f.id === b.order[0]) : undefined;
  const hero = first && s.party.find((h) => h.id === first.ref);
  const incoming = first && b.fighters.filter(f => f.side === 'enemy' && f.hp > 0 && f.guarding)
    .map(f => chargedSkill(data, f, f.turns + 1)).find(Boolean);
  return {
    phase: b.phase, backdrop: encounter.backdrop ?? null, intro: encounter.intro ?? '',
    fighters: b.fighters.map((f) => {
      const max = fighterStats(data, s, f);
      const def = data.heroes[f.ref];
      // Level gains are on the party; the fighter still holds the values from the last beat.
      const { hp, mp } = b.results?.won && f.side === 'hero' && f.hp > 0
        ? s.party.find((h) => h.id === f.ref)!
        : f;
      return {
        id: f.id, name: fighterName(data, b, f), side: f.side,
        asset: f.side === 'enemy' ? data.enemies[f.ref].asset : def.battleAsset ?? def.asset,
        hp, maxHp: max.hp, mp, maxMp: max.mp, guarding: f.guarding, ko: f.hp <= 0,
      };
    }),
    order: turnOrder(data, s),
    actor: first?.id ?? null,
    warning: incoming ? data.skills[incoming].name : null,
    skills: hero ? heroSkills(data, hero).map((id) => skillView(data, id, first.mp)) : [],
    items: Object.keys(s.bag).filter((id) => data.items[id].use).map((id) => itemView(data, s, id)),
    results: b.results && {
      won: b.results.won, xp: b.results.xp, gold: b.results.gold,
      items: Object.entries(b.results.items).map(([id, count]) => ({ name: data.items[id].name, count })),
    },
  };
}

function dangerView(data: GameData, s: GameState): GameView['danger'] {
  const map = data.maps[s.at.map];
  const active = wildZone(map, s);
  if (!active && !Object.values(data.maps).some(other => wildZone(other, s))) return null;
  return {
    level: s.danger >= FIRST_ENCOUNTER - 8 ? 'near' : s.danger >= FIRST_ENCOUNTER / 2 ? 'rising' : 'calm',
    rate: active ? terrainRate(map, s.at.x, s.at.y) : 0,
  };
}

export function buildView(data: GameData, s: GameState): GameView {
  const map = data.maps[s.at.map];
  const mode = modeOf(s);
  const first = s.battle ? undefined : s.queue[0];
  const who = first?.t === 'say' || first?.t === 'choice' ? first.who : undefined;
  const picture = (key?: string) => {
    if (!key) return null;
    const variant = data.artVariants?.[key];
    return variant && s.flags.includes(variant.flag) ? variant.asset : key;
  };
  const speaker = who === undefined ? undefined : data.characters[who];
  const bag = Object.keys(s.bag).map((id) => itemView(data, s, id));

  const party = s.party.map((h) => heroView(data, s, h));
  const slotPlurals = Object.fromEntries(Object.keys(data.slots).map((slot) => {
    const plural = data.slotPlurals && Object.hasOwn(data.slotPlurals, slot) ? data.slotPlurals[slot] : undefined;
    return [slot, typeof plural === 'string' && plural.trim() !== '' ? plural : data.slots[slot]];
  }));

  return {
    mode, danger: dangerView(data, s), party, slots: { ...data.slots }, slotPlurals, bag, gold: s.gold, backdrop: s.backdrop, canSave: mode === 'explore',
    map: {
      id: s.at.map, name: map.name, indoor: !!map.indoor,
      ...(map.outside !== undefined && { outside: map.outside }),
      ...(map.tileset !== undefined && { tileset: map.tileset }),
      ...(map.decor !== undefined && { decor: map.decor }),
      width: map.tiles[0].length, height: map.tiles.length, tiles: map.tiles, legend: map.legend,
    },
    player: { x: s.at.x, y: s.at.y, dir: s.at.dir, asset: data.heroes[s.party[0].id].asset },
    entities: present(map, s).map((e) => ({
      id: e.id, name: e.name ?? '', x: e.x, y: e.y, w: e.w ?? 1, h: e.h ?? 1, solid: isSolid(e), tappable: tappable(e, s),
      asset: (s.opened.includes(e.id) && e.chest?.opened) || picture(e.asset),
      ...(e.arrow !== undefined && { arrow: e.arrow }),
    })),
    say: first?.t === 'say' || first?.t === 'choice' ? { name: speaker?.name ?? '', portrait: picture(speaker?.portrait), text: first.text } : null,
    choices: first?.t === 'choice' ? first.options.map((o) => o.text) : [],
    card: first?.t === 'card' ? cardView(data, first.card) : null,
    shop: first?.t === 'shop'
      ? { name: data.shops[first.shop].name, stock: data.shops[first.shop].stock.map((id) => itemView(data, s, id)), sellable: bag.filter((i) => i.sell !== null) }
      : null,
    battle: s.battle && battleView(data, s, s.battle),
    quests: Object.entries(s.quests).map(([id, stage]) => {
      const def = data.quests[id];
      const done = stage === 'done';
      return {
        id, name: def.name, description: def.description,
        goal: done ? null : def.stages[stage].text,
        past: (done ? def.stages : def.stages.slice(0, stage)).map((entry) => entry.text),
        done,
      };
    }),
  };
}
