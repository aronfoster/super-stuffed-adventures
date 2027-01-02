import type { Condition, EntityDef, GameData, Id, Place, Step } from './types.ts';
import { covers, isArrowDir, isSlot, isSolid, tileAt } from './rules.ts';

/** Finds broken references in game data. An empty list means it is ready to play. */
export function checkData(data: GameData): string[] {
  const problems: string[] = [];
  const wanted = new Map<Id, string>();
  const set = new Set<Id>();
  const entities = new Map<Id, EntityDef>();
  const pictures = new Set<Id>();

  const ref = (table: keyof GameData, id: Id | undefined, where: string) => {
    if (id === undefined || !Object.hasOwn(data[table] as object, id)) problems.push(`${where}: no ${table} entry "${id}"`);
  };
  const refs = (table: keyof GameData, ids: Id[], where: string) => ids.forEach((id) => ref(table, id, where));

  const place = (to: Place, where: string) => {
    const map = data.maps[to.map];
    if (!map) return ref('maps', to.map, where);
    const tile = tileAt(map, to.x, to.y);
    // Entities that come and go are allowed to stand here at other times.
    const blocked = map.entities.some((e) => !e.when && isSolid(e) && covers(e, to.x, to.y));
    if (!tile || tile.solid || blocked) problems.push(`${where}: ${to.map} ${to.x},${to.y} is not walkable`);
  };
  const condition = (when: Condition | undefined, where: string) => {
    if (!when) return;
    for (const f of [...(when.flags ?? []), ...(when.notFlags ?? [])]) wanted.set(f, where);
    if (when.item) ref('items', when.item.id, where);
    if (when.questDone !== undefined) ref('quests', when.questDone, where);
    if (when.quest) {
      ref('quests', when.quest.id, where);
      if ((when.quest.stage ?? 0) >= (data.quests[when.quest.id]?.stages.length ?? Infinity)) problems.push(`${where}: no such quest stage`);
    }
  };
  const steps = (list: Step[], where: string) => list.forEach((step, i) => {
    const here = `${where} step ${i}`;
    switch (step.t) {
      case 'say': if (step.who !== undefined) ref('characters', step.who, here); return;
      case 'choice':
        if (step.who !== undefined) ref('characters', step.who, here);
        if (!step.options.length) problems.push(`${here}: no options`);
        step.options.forEach((o, n) => steps(o.steps, `${here} option ${n}`));
        return;
      case 'shop': return ref('shops', step.shop, here);
      case 'battle': return ref('encounters', step.encounter, here);
      case 'flag': if (!step.off) set.add(step.flag); return;
      case 'give': case 'take': return ref('items', step.item, here);
      case 'quest': return ref('quests', step.id, here);
      case 'travel': return place(step.to, here);
      case 'if': condition(step.when, here); steps(step.then, here); steps(step.else ?? [], here); return;
      case 'run': return ref('scenes', step.scene, here);
      case 'card':
        if (step.card.kind === 'found') refs('items', Object.keys(step.card.items), here);
        if (step.card.kind === 'quest') ref('quests', step.card.quest, here);
        if (step.card.kind === 'level') { ref('heroes', step.card.hero, here); refs('skills', step.card.skills, here); }
        return;
      case 'pause': case 'backdrop': case 'gold': case 'rest': case 'safe': return;
      default: problems.push(`${here}: unknown step "${(step as { t: unknown }).t}"`);
    }
  });

  if (data.levels[0] !== 0 || data.levels.some((n, i) => i > 0 && n <= data.levels[i - 1])) problems.push('levels: must start at 0 and rise');
  if (!data.start.party.length) problems.push('start: empty party');
  refs('heroes', data.start.party, 'start');
  refs('items', Object.keys(data.start.items ?? {}), 'start');
  place(data.start.at, 'start');
  steps(data.start.steps ?? [], 'start');
  for (const [id, scene] of Object.entries(data.scenes)) steps(scene, `scene ${id}`);
  for (const [id, hero] of Object.entries(data.heroes)) {
    ref('characters', id, `hero ${id}`);
    refs('skills', hero.skills.map((k) => k.skill), `hero ${id}`);
  }
  const hasSlots = !!data.slots && typeof data.slots === 'object' && !Array.isArray(data.slots);
  if (!hasSlots) {
    problems.push('slots: expected a mapping of equipment slot IDs to labels');
  } else {
    for (const slot of Object.keys(data.slots)) {
      if (!isSlot(data, slot)) problems.push(`slots: invalid ID or label for "${slot}"`);
    }
  }
  if (data.slotPlurals !== undefined) {
    if (!data.slotPlurals || typeof data.slotPlurals !== 'object' || Array.isArray(data.slotPlurals)) {
      problems.push('slotPlurals: expected a mapping of equipment slot IDs to labels');
    } else if (hasSlots) {
      for (const slot of Object.keys(data.slotPlurals)) {
        const label = data.slotPlurals[slot];
        if (!isSlot(data, slot) || typeof label !== 'string' || label.trim() === '') {
          problems.push(`slotPlurals: invalid slot or label for "${slot}"`);
        }
      }
    }
  }
  for (const [id, item] of Object.entries(data.items)) {
    if (item.asset !== undefined && typeof item.asset !== 'string') problems.push(`item ${id}: asset must be a string`);
    if (item.gear) {
      if (hasSlots && !isSlot(data, item.gear.slot)) problems.push(`item ${id}: invalid slot "${item.gear.slot}"`);
      if (item.gear.effect !== undefined && typeof item.gear.effect !== 'string') problems.push(`item ${id}: gear effect must be a string`);
    }
  }
  for (const [id, enemy] of Object.entries(data.enemies)) {
    refs('items', (enemy.drops ?? []).map((d) => d.item), `enemy ${id}`);
    if (enemy.chargedAttack) {
      const { every, skill } = enemy.chargedAttack;
      const move = data.skills[skill];
      if (!Number.isInteger(every) || every < 2 || move?.target !== 'enemy' || (move.power ?? 0) <= 0 || move.cost > enemy.stats.mp) {
        problems.push(`enemy ${id}: invalid charged attack`);
      }
    }
    for (const rule of enemy.ai ?? []) if (rule.act === 'skill') ref('skills', rule.skill, `enemy ${id}`);
  }
  for (const [id, { enemies }] of Object.entries(data.encounters)) {
    if (!enemies.length) problems.push(`encounter ${id}: no enemies`);
    refs('enemies', enemies, `encounter ${id}`);
  }
  for (const [id, shop] of Object.entries(data.shops)) {
    refs('items', shop.stock, `shop ${id}`);
    for (const item of shop.stock) if (data.items[item]?.price === undefined) problems.push(`shop ${id}: "${item}" has no price`);
  }

  for (const [id, map] of Object.entries(data.maps)) {
    if (map.outside !== undefined && (typeof map.outside !== 'string' || map.outside === '' || map.outside.trim() !== map.outside)) {
      problems.push(`map ${id}: invalid outside`);
    }
    if (map.tileset !== undefined && (typeof map.tileset !== 'string' || map.tileset === '' || map.tileset.trim() !== map.tileset)) {
      problems.push(`map ${id}: invalid tileset`);
    }
    const width = map.tiles[0]?.length;
    map.tiles.forEach((row, y) => {
      if (row.length !== width) problems.push(`map ${id} row ${y}: ${row.length} wide, expected ${width}`);
      for (const char of new Set(row)) if (!Object.hasOwn(map.legend, char)) problems.push(`map ${id} row ${y}: "${char}" is not in the legend`);
    });
    for (const [key, tile] of Object.entries(map.legend)) {
      if (tile.rate !== undefined && tile.rate !== 0.5 && tile.rate !== 1) problems.push(`map ${id} tile "${key}": invalid encounter rate`);
    }
    for (const zone of map.wild ?? []) {
      condition(zone.when, `map ${id} wild`);
      refs('encounters', zone.encounters, `map ${id} wild`);
      if (!zone.encounters.length) problems.push(`map ${id} wild: no encounters`);
    }
    for (const e of map.entities) {
      const where = `map ${id} entity ${e.id}`;
      if (entities.has(e.id)) problems.push(`${where}: id is used twice`);
      entities.set(e.id, e);
      if (!tileAt(map, e.x, e.y) || !tileAt(map, e.x + (e.w ?? 1) - 1, e.y + (e.h ?? 1) - 1)) problems.push(`${where}: outside the map`);
      if (e.arrow !== undefined && !isArrowDir(e.arrow)) problems.push(`${where}: invalid arrow "${String(e.arrow)}"`);
      condition(e.when, where);
      refs('items', Object.keys(e.chest?.items ?? {}), where);
      for (const branch of [...(e.use ?? []), ...(e.touch ?? [])]) {
        condition(branch.when, where);
        steps(branch.steps, where);
      }
    }
  }

  for (const [id, map] of Object.entries(data.maps)) {
    if (map.decor === undefined) continue;
    if (!Array.isArray(map.decor)) { problems.push(`map ${id}: decor must be a list`); continue; }
    for (const d of map.decor) {
      const where = `map ${id} decor ${d.id}`;
      if (typeof d.id !== 'string' || !d.id || typeof d.asset !== 'string' || !d.asset) problems.push(`${where}: needs an id and an asset`);
      if (entities.has(d.id) || pictures.has(d.id)) problems.push(`${where}: id is used twice`);
      pictures.add(d.id);
      if (![d.x, d.y, d.w, d.h].every(Number.isInteger) || d.w < 1 || d.h < 1) problems.push(`${where}: invalid box`);
      else if (!tileAt(map, d.x, d.y) || !tileAt(map, d.x + d.w - 1, d.y + d.h - 1)) problems.push(`${where}: outside the map`);
    }
  }

  for (const [id, quest] of Object.entries(data.quests)) {
    refs('items', Object.keys(quest.reward?.items ?? {}), `quest ${id}`);
    if (!quest.stages.length) problems.push(`quest ${id}: no stages`);
    quest.stages.forEach(({ goal }, i) => {
      const where = `quest ${id} stage ${i}`;
      if (goal.kind === 'deliver' || goal.kind === 'find') ref('items', goal.item, where);
      if ((goal.kind === 'talk' || goal.kind === 'deliver') && !entities.get(goal.entity)?.use) problems.push(`${where}: nobody to talk to called "${goal.entity}"`);
      if (goal.kind === 'reach') ref('maps', goal.map, where);
      if (goal.kind === 'battle') ref('encounters', goal.encounter, where);
      if (goal.kind === 'flag') wanted.set(goal.flag, where);
    });
  }
  for (const [flag, where] of wanted) if (!set.has(flag)) problems.push(`${where}: nothing ever sets flag "${flag}"`);
  return problems;
}

/** True when leftover story steps from a save still fit the current game data. */
export function stepsFit(data: GameData, list: Step[]): boolean {
  const probe: GameData = { ...data, scenes: { ...data.scenes, ' saved': list } };
  return !checkData(probe).some((p) => p.startsWith('scene  saved'));
}
