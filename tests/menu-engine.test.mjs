import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data as lotus } from '../src/data/index.ts';
import { checkData, Game, loadSave, newGame, SAVE_VERSION } from '../src/engine/index.ts';
import { ok, refused } from './helpers/actions.mjs';
import { lotusGame } from './helpers/lotus.mjs';

const s5 = (hp, mp, attack, defense, speed) => ({ hp, mp, attack, defense, speed });
const s6 = (hp, mp, attack, magic, defense, speed) => ({ hp, mp, attack, magic, defense, speed });

function rejectReason(game, action) {
  const before = structuredClone(game.state);
  const events = game.dispatch(action);
  assert.deepEqual(events.map((e) => e.t), ['rejected']);
  assert.deepEqual(game.state, before);
  return events[0].reason;
}

/** 2-slot Gem/Ribbon world with 1-3 heroes, distinct Magic power, gear effects, field heals and treasures. */
function fineGoldWorld(party = ['baba', 'bee', 'dragon']) {
  return {
    version: 1,
    title: 'Fine Gold Test',
    levels: [0, 30, 70, 120],
    start: {
      at: { map: 'meadow', x: 1, y: 1 },
      party,
      gold: 1248,
      items: {
        healing_potion: 3,
        mana_potion: 2,
        phoenix: 1,
        fire_gem: 1,
        ember_gem: 1,
        cloud_ribbon: 1,
        sea_glass: 3,
      },
    },
    characters: {
      baba: { name: 'Baba Bunny', portrait: 'baba' },
      bee: { name: 'Bee-Bee', portrait: 'bee' },
      dragon: { name: 'Green Dragon', portrait: 'dragon' },
    },
    heroes: {
      baba: {
        asset: 'baba',
        base: s6(40, 18, 13, 9, 6, 8),
        growth: s6(8, 2, 3, 2, 2, 2),
        skills: [
          { level: 1, skill: 'ear_thump' },
          { level: 1, skill: 'cozy_breath' },
          { level: 4, skill: 'homeward_heart' },
        ],
      },
      bee: {
        asset: 'bee',
        base: s6(24, 10, 16, 8, 3, 15),
        growth: s6(4, 2, 3, 2, 1, 2),
        skills: [
          { level: 1, skill: 'quick_sting' },
          { level: 1, skill: 'honey_drop' },
        ],
      },
      dragon: {
        asset: 'dragon',
        base: s6(34, 24, 10, 18, 6, 7),
        growth: s6(5, 3, 1, 3, 1, 1),
        skills: [
          { level: 1, skill: 'spark' },
          { level: 1, skill: 'mixed_bloom' },
          { level: 1, skill: 'enemy_mend' },
        ],
      },
    },
    skills: {
      ear_thump: { name: 'Ear Thump', description: 'Physical hit.', cost: 3, target: 'enemy', power: 1.45 },
      cozy_breath: { name: 'Cozy Breath', description: 'Heals self for 16 HP.', cost: 4, target: 'self', heal: 16 },
      homeward_heart: { name: 'Homeward Heart', description: 'Heals self for 34 HP.', cost: 7, target: 'self', heal: 34 },
      quick_sting: { name: 'Quick Sting', description: 'Fast physical hit.', cost: 2, target: 'enemy', power: 1.2 },
      honey_drop: { name: 'Honey Drop', description: 'Give a friend 12 HP.', cost: 4, target: 'ally', heal: 12 },
      spark: { name: 'Spark', description: 'Magic burst.', cost: 3, target: 'enemy', power: 1.3 },
      mixed_bloom: { name: 'Mixed Bloom', description: 'Damages and heals.', cost: 4, target: 'ally', power: 1, heal: 10 },
      enemy_mend: { name: 'Enemy Mend', description: 'Enemy-targeted heal.', cost: 2, target: 'enemies', heal: 10 },
    },
    slots: { gem: 'Gem', ribbon: 'Ribbon' },
    slotPlurals: { gem: 'Gems', ribbon: 'Ribbons' },
    items: {
      healing_potion: { name: 'Healing Potion', description: 'Restores 18 HP.', asset: 'bottle', price: 10, use: { hp: 18 } },
      mana_potion: { name: 'Mana Potion', description: 'Restores 10 MP.', asset: 'mana', price: 14, use: { mp: 10 } },
      phoenix: { name: 'Phoenix Feather', description: 'Auto-revives on KO.', price: 30, use: { revive: 24 } },
      tide_gem: {
        name: 'Tide Gem', description: 'A tiny wave laps inside.', asset: 'gem.tide', price: 30,
        gear: { slot: 'gem', bonus: { attack: 2, mp: 6 }, effect: 'Basic hits restore 1 MP.' },
      },
      fire_gem: {
        name: 'Fire Gem', description: 'A little flame dances inside.', asset: 'gem.fire', price: 32,
        gear: { slot: 'gem', bonus: { attack: 5, mp: 2, magic: 3 }, effect: 'Basic hits burn foes.' },
      },
      ember_gem: {
        name: 'Ember Gem', description: 'Warm coal.', price: 30,
        gear: { slot: 'gem', bonus: { attack: 7, mp: 0 }, effect: '' },
      },
      star_ribbon: {
        name: 'Star Ribbon', description: 'Silver stitches trace the stars.', price: 24,
        gear: { slot: 'ribbon', bonus: { defense: 5 }, effect: '' },
      },
      cloud_ribbon: {
        name: 'Cloud Ribbon', description: 'Soft as a cloud.', price: 26,
        gear: { slot: 'ribbon', bonus: { defense: 3 }, effect: 'Blocks sleep.' },
      },
      sea_glass: { name: 'Sea Glass', description: 'Pip buys these.', asset: 'glass', sell: 15 },
      keepsake: { name: 'Keepsake', description: 'Not for sale.' },
    },
    enemies: {
      puff: { name: 'Puff', asset: 'puff', stats: s5(30, 8, 10, 4, 5), xp: 10, gold: 5 },
      titan: { name: 'Titan', asset: 'titan', stats: s5(100, 10, 90, 2, 20), xp: 40, gold: 20 },
    },
    encounters: {
      bout: { enemies: ['puff'], intro: 'A Puff appears!' },
      tough: { enemies: ['titan'], intro: 'A Titan looms!' },
    },
    shops: { stall: { name: 'Stall', stock: ['healing_potion'] } },
    quests: {
      fix_ship: {
        name: 'Fix Ship',
        description: 'Patch the hull.',
        stages: [
          { text: 'Find Sea Glass', goal: { kind: 'find', item: 'sea_glass', count: 4 } },
          { text: 'Win a bout', goal: { kind: 'battle', encounter: 'bout' } },
          { text: 'Set the flag', goal: { kind: 'flag', flag: 'done' } },
        ],
      },
    },
    scenes: {
      finish: [{ t: 'flag', flag: 'done' }],
    },
    maps: {
      meadow: {
        name: 'Meadow',
        legend: { '.': { asset: 'grass' }, '#': { asset: 'wall', solid: true } },
        tiles: ['#####', '#...#', '#...#', '#####'],
        entities: [
          { id: 'fighter', x: 2, y: 1, asset: 'puff', use: [{ steps: [{ t: 'battle', encounter: 'bout' }] }] },
          { id: 'boss', x: 1, y: 2, asset: 'titan', use: [{ steps: [{ t: 'battle', encounter: 'tough' }] }] },
        ],
      },
    },
  };
}

function makeFineGold(change = () => {}, options = {}) {
  const data = fineGoldWorld(options.party);
  const state = newGame(data, 1);
  // Level 3 equipped baseline similar to PLANNING.md walkthroughs.
  for (const h of state.party) {
    h.xp = 78;
    h.level = 3;
  }
  const baba = state.party.find((h) => h.id === 'baba');
  if (baba) {
    baba.gear = { gem: 'tide_gem', ribbon: 'star_ribbon' };
    baba.hp = 42;
    baba.mp = 19;
  }
  const bee = state.party.find((h) => h.id === 'bee');
  if (bee) {
    bee.hp = 7;
    bee.mp = 13;
  }
  const dragon = state.party.find((h) => h.id === 'dragon');
  if (dragon) {
    dragon.hp = 39;
    dragon.mp = 8;
  }
  change(state, data);
  return new Game(data, { state, random: options.random ?? (() => 0.5) });
}

test('V1 Lotus data keeps 5 stats (no magic), 3 slots with plural fallback, rich ItemView/SkillView and breakdowns', () => {
  assert.deepEqual(checkData(lotus), []);
  const game = lotusGame({
    level: 4,
    gear: { hat: 'star_bonnet', tool: 'sunbeam_bell_staff', charm: 'patchwork_charm' },
    bag: { clover_cookie: 2, home_bell: 1, pearl_pebble: 3, legos: 1, driftwood_wand: 1 },
  });
  const view = game.view();
  assert.deepEqual(view.slots, { hat: 'Hat', tool: 'Tool', charm: 'Charm' });
  assert.deepEqual(view.slotPlurals, lotus.slotPlurals ?? lotus.slots);

  // Omitting slotPlurals falls back to the declared slot labels.
  const withoutPlurals = structuredClone(lotus);
  delete withoutPlurals.slotPlurals;
  assert.deepEqual(checkData(withoutPlurals), []);
  assert.deepEqual(new Game(withoutPlurals).view().slotPlurals, { hat: 'Hat', tool: 'Tool', charm: 'Charm' });

  const baba = view.party[0];
  assert.equal('magic' in baba.stats, false, 'omitted magic must never appear on V1 stats');
  assert.equal('magic' in baba.breakdown, false, 'omitted magic must never appear on V1 breakdown');
  for (const stat of ['hp', 'mp', 'attack', 'defense', 'speed']) {
    const part = baba.breakdown[stat];
    const sum = part.base + part.gear.reduce((acc, entry) => acc + entry.amount, 0);
    assert.equal(sum, baba.stats[stat], `${stat} breakdown sums to total`);
  }
  assert.deepEqual(baba.breakdown.hp.gear, [
    { slot: 'hat', item: 'star_bonnet', name: "Captain's Hat", amount: 8 },
    { slot: 'charm', item: 'patchwork_charm', name: 'Lego Heart', amount: 10 },
  ]);
  assert.deepEqual(baba.breakdown.mp.gear, [
    { slot: 'hat', item: 'star_bonnet', name: "Captain's Hat", amount: 3 },
    { slot: 'tool', item: 'sunbeam_bell_staff', name: 'The Lost Remote', amount: 4 },
  ]);
  assert.deepEqual(baba.breakdown.speed.gear, []);

  const byId = Object.fromEntries(view.bag.map((item) => [item.id, item]));
  assert.partialDeepStrictEqual(byId.clover_cookie, { kind: 'supply', usable: true, use: { hp: 18 }, asset: null, effect: '' });
  assert.partialDeepStrictEqual(byId.home_bell, { kind: 'supply', usable: false, use: { revive: 24 }, asset: null, effect: '' });
  assert.partialDeepStrictEqual(byId.driftwood_wand, { kind: 'gear', slot: 'tool', usable: false, use: null, effect: '' });
  assert.partialDeepStrictEqual(byId.pearl_pebble, { kind: 'treasure', count: 3, sell: 15, buy: 20, use: null, slot: null });
  assert.partialDeepStrictEqual(byId.legos, { kind: 'treasure', count: 1, sell: null, buy: null, use: null, slot: null });

  const skills = Object.fromEntries(baba.skills.map((skill) => [skill.id, skill]));
  assert.partialDeepStrictEqual(skills.cozy_breath, { heal: 16, field: true, ready: true });
  assert.partialDeepStrictEqual(skills.homeward_heart, { heal: 34, field: true, ready: true });
  assert.partialDeepStrictEqual(skills.ear_thump, { heal: 0, field: false, ready: true });
  assert.partialDeepStrictEqual(skills.burrow_bounce, { heal: 0, field: false, ready: true });
  assert.partialDeepStrictEqual(skills.brave_chime, { heal: 0, field: false, ready: true });
});

test('distinct Magic stat, growth/gear gating, non-zero breakdown filtering, and unchanged combat formula', () => {
  const game = makeFineGold();
  const view = game.view();
  assert.deepEqual(view.slotPlurals, { gem: 'Gems', ribbon: 'Ribbons' });
  const baba = view.party[0];
  // Level 3: base(40,18,13,9,6,8) + 2*growth(8,2,3,2,2,2) = (56,22,19,13,10,12)
  // Plus Tide Gem (+2 atk, +6 mp) and Star Ribbon (+5 def)
  assert.deepEqual(baba.stats, { hp: 56, mp: 28, attack: 21, magic: 13, defense: 15, speed: 12 });
  assert.deepEqual(baba.breakdown.attack, {
    base: 19,
    gear: [{ slot: 'gem', item: 'tide_gem', name: 'Tide Gem', amount: 2 }],
  });
  assert.deepEqual(baba.breakdown.mp, {
    base: 22,
    gear: [{ slot: 'gem', item: 'tide_gem', name: 'Tide Gem', amount: 6 }],
  });
  assert.deepEqual(baba.breakdown.magic, { base: 13, gear: [] });
  assert.equal(baba.gear.gem.effect, 'Basic hits restore 1 MP.');
  assert.equal(baba.gear.ribbon.effect, '');

  // Equipping Fire Gem adds +3 magic (distinct from MP and Attack).
  const swap = game.preview({ t: 'equip', hero: 'baba', item: 'fire_gem' });
  assert.equal(swap.reason, null);
  assert.equal(swap.after.stats.attack, 24);
  assert.equal(swap.after.stats.mp, 24);
  assert.equal(swap.after.stats.magic, 16);
  assert.deepEqual(swap.after.breakdown.magic, {
    base: 13,
    gear: [{ slot: 'gem', item: 'fire_gem', name: 'Fire Gem', amount: 3 }],
  });

  // Equipping Ember Gem (mp: 0 bonus) omits zero gear contribution from breakdown.
  const ember = game.preview({ t: 'equip', hero: 'baba', item: 'ember_gem' });
  assert.equal(ember.reason, null);
  assert.deepEqual(ember.after.breakdown.attack.gear, [{ slot: 'gem', item: 'ember_gem', name: 'Ember Gem', amount: 7 }]);
  assert.deepEqual(ember.after.breakdown.mp.gear, []);

  // When a hero omits base.magic, growth.magic and gear.bonus.magic never create magic in stats or breakdown.
  const noMagic = makeFineGold((s, d) => {
    delete d.heroes.baba.base.magic;
    d.heroes.baba.growth.magic = 5;
    s.party[0].gear.gem = 'fire_gem';
  });
  const noMagicHero = noMagic.view().party[0];
  assert.equal('magic' in noMagicHero.stats, false);
  assert.equal('magic' in noMagicHero.breakdown, false);

  // Combat damage formula remains Attack vs Defense even when Magic is huge.
  const highMagic = makeFineGold((s, d) => {
    d.heroes.baba.base.magic = 999;
    s.party = [s.party[0]];
    s.party[0].hp = 56;
    s.party[0].mp = 28;
  }, { party: ['baba'] });
  const lowMagic = makeFineGold((s, d) => {
    d.heroes.baba.base.magic = 1;
    s.party = [s.party[0]];
    s.party[0].hp = 56;
    s.party[0].mp = 28;
  }, { party: ['baba'] });
  for (const g of [highMagic, lowMagic]) {
    ok(g, { t: 'interact', id: 'fighter' });
    ok(g, { t: 'begin' });
  }
  const [highBeat] = ok(highMagic, { t: 'command', command: { kind: 'skill', skill: 'ear_thump', target: 'puff#1' } });
  const [lowBeat] = ok(lowMagic, { t: 'command', command: { kind: 'skill', skill: 'ear_thump', target: 'puff#1' } });
  assert.equal(highBeat.beat.hits[0].damage, lowBeat.beat.hits[0].damage);
});

test('checkData validates slotPlurals, item.asset, and item.gear.effect', () => {
  assert.deepEqual(checkData(fineGoldWorld()), []);

  // Partial slotPlurals is valid and falls back to singular labels for omitted slots.
  const partial = fineGoldWorld();
  partial.slotPlurals = { gem: 'Gems' };
  assert.deepEqual(checkData(partial), []);
  assert.deepEqual(new Game(partial).view().slotPlurals, { gem: 'Gems', ribbon: 'Ribbon' });

  // Invalid slotPlurals keys/values are caught.
  const badKey = fineGoldWorld();
  badKey.slotPlurals = { nonexistent: 'Oops', gem: '   ' };
  const keyProblems = checkData(badKey).join('\n');
  assert.match(keyProblems, /slotPlurals: invalid slot or label for "nonexistent"/);
  assert.match(keyProblems, /slotPlurals: invalid slot or label for "gem"/);

  const badPluralsType = fineGoldWorld();
  badPluralsType.slotPlurals = ['Gems'];
  assert.match(checkData(badPluralsType).join('\n'), /slotPlurals:/);

  // Invalid item.asset and item.gear.effect types are caught.
  const badItem = fineGoldWorld();
  badItem.items.sea_glass.asset = 42;
  badItem.items.tide_gem.gear.effect = 123;
  const itemProblems = checkData(badItem).join('\n');
  assert.match(itemProblems, /item sea_glass: asset must be a string/);
  assert.match(itemProblems, /item tide_gem: gear effect must be a string/);
});

test('quest views expose completed stages in past and all stages when done', () => {
  const game = makeFineGold((s) => { s.quests.fix_ship = 0; });
  assert.deepEqual(game.view().quests[0], {
    id: 'fix_ship', name: 'Fix Ship', description: 'Patch the hull.',
    goal: 'Find Sea Glass', past: [], done: false,
  });

  const mid = makeFineGold((s) => { s.quests.fix_ship = 2; });
  assert.deepEqual(mid.view().quests[0], {
    id: 'fix_ship', name: 'Fix Ship', description: 'Patch the hull.',
    goal: 'Set the flag', past: ['Find Sea Glass', 'Win a bout'], done: false,
  });

  const done = makeFineGold((s) => { s.quests.fix_ship = 'done'; });
  assert.deepEqual(done.view().quests[0], {
    id: 'fix_ship', name: 'Fix Ship', description: 'Patch the hull.',
    goal: null, past: ['Find Sea Glass', 'Win a bout', 'Set the flag'], done: true,
  });
});

test('treasures report count/sell value without buy price; supply preview caps recovery and matches dispatch', () => {
  const game = makeFineGold();
  const seaGlass = game.view().bag.find((item) => item.id === 'sea_glass');
  assert.partialDeepStrictEqual(seaGlass, {
    kind: 'treasure', asset: 'glass', count: 3, buy: null, sell: 15, canBuy: false, usable: false, use: null,
  });
  const keepsake = game.view().bag.find((item) => item.id === 'keepsake');
  assert.equal(keepsake, undefined);

  // Walkthrough 1: Green Dragon 39/44 HP -> +5 capped; Bee-Bee 7/32 HP -> +18.
  const dragonPrev = game.preview({ t: 'useItem', item: 'healing_potion', hero: 'dragon' });
  assert.equal(dragonPrev.reason, null);
  assert.equal(dragonPrev.before.hp, 39);
  assert.equal(dragonPrev.after.hp, 44);
  assert.equal('caster' in dragonPrev, false);

  const beePrev = game.preview({ t: 'useItem', item: 'healing_potion', hero: 'bee' });
  assert.equal(beePrev.reason, null);
  assert.equal(beePrev.before.hp, 7);
  assert.equal(beePrev.after.hp, 25);
  assert.equal(game.state.bag.healing_potion, 3, 'preview never mutates bag');
  assert.equal(game.state.party[1].hp, 7, 'preview never mutates hero');

  ok(game, { t: 'useItem', item: 'healing_potion', hero: 'bee' });
  assert.deepEqual(game.view().party[1], beePrev.after);
  assert.equal(game.state.bag.healing_potion, 2);

  // Refusals: full hero, revive-only item, missing/unknown item, prototype key.
  const fullGame = makeFineGold((s) => { s.party[1].hp = 32; });
  for (const action of [
    { t: 'useItem', item: 'healing_potion', hero: 'bee' },
    { t: 'useItem', item: 'phoenix', hero: 'bee' },
    { t: 'useItem', item: 'nonexistent', hero: 'bee' },
    { t: 'useItem', item: '__proto__', hero: 'bee' },
  ]) {
    const prev = fullGame.preview(action);
    assert.ok(prev.reason);
    assert.deepEqual(prev.after, prev.before);
    assert.equal(rejectReason(fullGame, action), prev.reason);
  }
  assert.throws(() => fullGame.preview({ t: 'useItem', item: 'healing_potion', hero: 'ghost' }), /Unknown hero/);
});

test('equipment preview with empty slot, MP/HP capping, no refill on re-equip, and multi-hero spare ownership', () => {
  // Walkthrough 4: fill Baba MP to 28/28, unequip Tide Gem with 0 spare gems -> 22/22, re-equip -> 22/28.
  const game = makeFineGold((s) => {
    s.party[0].mp = 28;
    delete s.bag.fire_gem;
    delete s.bag.ember_gem;
  });
  const unequipPrev = game.preview({ t: 'unequip', hero: 'baba', slot: 'gem' });
  assert.equal(unequipPrev.reason, null);
  assert.equal(unequipPrev.before.stats.attack, 21);
  assert.equal(unequipPrev.after.stats.attack, 19);
  assert.equal(unequipPrev.before.stats.mp, 28);
  assert.equal(unequipPrev.after.stats.mp, 22);
  assert.equal(unequipPrev.before.mp, 28);
  assert.equal(unequipPrev.after.mp, 22);
  assert.equal(unequipPrev.after.gear.gem, null);
  assert.deepEqual(unequipPrev.after.breakdown.attack.gear, []);

  ok(game, { t: 'unequip', hero: 'baba', slot: 'gem' });
  assert.deepEqual(game.view().party[0], unequipPrev.after);
  assert.equal(game.state.bag.tide_gem, 1);

  // Unequipping an already empty slot refuses identically in preview and dispatch.
  const emptyPrev = game.preview({ t: 'unequip', hero: 'baba', slot: 'gem' });
  assert.equal(emptyPrev.reason, 'Nothing to take off.');
  assert.deepEqual(emptyPrev.after, emptyPrev.before);
  assert.equal(rejectReason(game, { t: 'unequip', hero: 'baba', slot: 'gem' }), emptyPrev.reason);

  // Re-equipping Tide Gem raises max MP to 28 without refilling current MP (stays 22).
  ok(game, { t: 'equip', hero: 'baba', item: 'tide_gem' });
  assert.equal(game.view().party[0].stats.mp, 28);
  assert.equal(game.view().party[0].mp, 22);
  assert.equal(game.state.bag.tide_gem, undefined, 'equipped item is not a spare');

  // Two heroes can never share one copy of an item; total copies are conserved across swaps.
  const multi = makeFineGold();
  const countCopies = (id) =>
    (multi.state.bag[id] ?? 0) + multi.state.party.reduce((n, h) => n + Object.values(h.gear).filter((g) => g === id).length, 0);
  assert.equal(countCopies('tide_gem'), 1);
  assert.equal(countCopies('fire_gem'), 1);
  // Bee-Bee cannot equip Tide Gem while Baba is wearing the only copy.
  const stealPrev = multi.preview({ t: 'equip', hero: 'bee', item: 'tide_gem' });
  assert.equal(stealPrev.reason, 'That cannot be worn.');
  assert.deepEqual(stealPrev.after, stealPrev.before);
  assert.equal(rejectReason(multi, { t: 'equip', hero: 'bee', item: 'tide_gem' }), stealPrev.reason);

  // Baba equips Fire Gem -> Tide Gem returns to spares; Bee-Bee equips Tide Gem -> 0 spares of either.
  ok(multi, { t: 'equip', hero: 'baba', item: 'fire_gem' });
  assert.equal(countCopies('tide_gem'), 1);
  assert.equal(countCopies('fire_gem'), 1);
  assert.equal(multi.state.bag.tide_gem, 1);
  assert.equal(multi.state.bag.fire_gem, undefined);
  ok(multi, { t: 'equip', hero: 'bee', item: 'tide_gem' });
  assert.equal(multi.state.bag.tide_gem, undefined);
  assert.equal(countCopies('tide_gem'), 1);
  refused(multi, { t: 'equip', hero: 'dragon', item: 'tide_gem' });
  refused(multi, { t: 'equip', hero: 'dragon', item: 'fire_gem' });

  // HP cap and no refill on HP-boosting gear (Lotus V1 Captain's Hat +8 HP).
  const hpCap = lotusGame({ level: 1, hp: 46, gear: { hat: 'star_bonnet' } });
  assert.equal(hpCap.view().party[0].stats.hp, 46);
  const hatOff = hpCap.preview({ t: 'unequip', hero: 'baba', slot: 'hat' });
  assert.equal(hatOff.after.stats.hp, 38);
  assert.equal(hatOff.after.hp, 38);
  ok(hpCap, { t: 'unequip', hero: 'baba', slot: 'hat' });
  assert.equal(hpCap.view().party[0].hp, 38);
  ok(hpCap, { t: 'equip', hero: 'baba', item: 'star_bonnet' });
  assert.equal(hpCap.view().party[0].stats.hp, 46);
  assert.equal(hpCap.view().party[0].hp, 38, 're-equipping HP gear never refills current HP');

  // Invalid gear inputs and unknown hero.
  for (const action of [
    { t: 'equip', hero: 'baba', item: 'healing_potion' },
    { t: 'equip', hero: 'baba', item: '__proto__' },
    { t: 'unequip', hero: 'baba', slot: 'bad_slot' },
    { t: 'unequip', hero: 'baba', slot: '__proto__' },
  ]) {
    const prev = multi.preview(action);
    assert.ok(prev.reason);
    assert.deepEqual(prev.after, prev.before);
    assert.equal(rejectReason(multi, action), prev.reason);
  }
  assert.throws(() => multi.preview({ t: 'equip', hero: 'ghost', item: 'cloud_ribbon' }), /Unknown hero/);
  assert.throws(() => multi.preview({ t: 'unequip', hero: 'ghost', slot: 'gem' }), /Unknown hero/);
});

test('eligible field healing skills (Cozy Breath and ally heals) work with caps, costs, and strict guards', () => {
  // V1 Baba Cozy Breath in exploration: heals 16 HP capped at max, spends 4 MP.
  const v1 = lotusGame({ hp: 20, mp: 10 });
  const cozyPrev = v1.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' });
  assert.equal(cozyPrev.reason, null);
  assert.equal('caster' in cozyPrev, false, 'self-cast omits caster');
  assert.equal(cozyPrev.before.hp, 20);
  assert.equal(cozyPrev.after.hp, 36);
  assert.equal(cozyPrev.before.mp, 10);
  assert.equal(cozyPrev.after.mp, 6);
  ok(v1, { t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' });
  assert.deepEqual(v1.view().party[0], cozyPrev.after);

  // Second cast caps at 38 HP (+2 actual) and spends 4 MP -> 2 MP, making cozy_breath no longer ready.
  const capPrev = v1.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' });
  assert.equal(capPrev.reason, null);
  assert.equal(capPrev.after.hp, 38);
  assert.equal(capPrev.after.mp, 2);
  assert.equal(capPrev.after.skills.find((s) => s.id === 'cozy_breath').ready, false);
  ok(v1, { t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' });
  assert.deepEqual(v1.view().party[0], capPrev.after);

  // Multi-hero ally heal: Bee-Bee casts Honey Drop (+12 HP, 4 MP) on Baba -> caster returned separately.
  const fg = makeFineGold();
  const allyPrev = fg.preview({ t: 'useSkill', hero: 'bee', skill: 'honey_drop', target: 'baba' });
  assert.equal(allyPrev.reason, null);
  assert.equal(allyPrev.before.id, 'baba');
  assert.equal(allyPrev.before.hp, 42);
  assert.equal(allyPrev.after.hp, 54);
  assert.equal(allyPrev.after.mp, 19);
  assert.equal(allyPrev.caster.before.id, 'bee');
  assert.equal(allyPrev.caster.before.mp, 13);
  assert.equal(allyPrev.caster.after.mp, 9);
  assert.equal(allyPrev.caster.after.hp, 7);
  ok(fg, { t: 'useSkill', hero: 'bee', skill: 'honey_drop', target: 'baba' });
  assert.deepEqual(fg.view().party[0], allyPrev.after);
  assert.deepEqual(fg.view().party[1], allyPrev.caster.after);

  // Ally heal cast on self omits caster.
  const selfAlly = fg.preview({ t: 'useSkill', hero: 'bee', skill: 'honey_drop', target: 'bee' });
  assert.equal(selfAlly.reason, null);
  assert.equal('caster' in selfAlly, false);
  assert.equal(selfAlly.after.hp, 19);
  assert.equal(selfAlly.after.mp, 5);

  // Invalid field skill actions: self skill on another hero, non-field skills, unlearned skill, low MP, full HP.
  const checks = [
    [{ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'bee' }, 'Choose a target.'],
    [{ t: 'useSkill', hero: 'baba', skill: 'ear_thump', target: 'baba' }, 'That skill cannot be used now.'],
    [{ t: 'useSkill', hero: 'dragon', skill: 'mixed_bloom', target: 'bee' }, 'That skill cannot be used now.'],
    [{ t: 'useSkill', hero: 'dragon', skill: 'enemy_mend', target: 'dragon' }, 'That skill cannot be used now.'],
    [{ t: 'useSkill', hero: 'baba', skill: 'homeward_heart', target: 'baba' }, 'That skill is not known yet.'],
    [{ t: 'useSkill', hero: 'baba', skill: '__proto__', target: 'baba' }, 'That skill is not known yet.'],
  ];
  for (const [action, expected] of checks) {
    const prev = fg.preview(action);
    assert.equal(prev.reason, expected);
    assert.deepEqual(prev.after, prev.before);
    if (action.hero !== action.target) assert.deepEqual(prev.caster.after, prev.caster.before);
    assert.equal(rejectReason(fg, action), expected);
  }

  // Full HP target and insufficient MP do not spend MP.
  const full = lotusGame({ hp: 38, mp: 16 });
  const fullPrev = full.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' });
  assert.equal(fullPrev.reason, 'That would not help right now.');
  assert.deepEqual(fullPrev.after, fullPrev.before);
  assert.equal(rejectReason(full, { t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' }), fullPrev.reason);
  assert.equal(full.state.party[0].mp, 16);

  const lowMp = lotusGame({ hp: 10, mp: 3 });
  const mpPrev = lowMp.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' });
  assert.equal(mpPrev.reason, 'Not enough MP.');
  assert.deepEqual(mpPrev.after, mpPrev.before);
  assert.equal(rejectReason(lowMp, { t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' }), mpPrev.reason);

  // Unknown hero / target throws in preview, rejects cleanly in dispatch.
  assert.throws(() => fg.preview({ t: 'useSkill', hero: 'ghost', skill: 'cozy_breath', target: 'baba' }), /Unknown hero/);
  assert.throws(() => fg.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'ghost' }), /Unknown hero/);
  refused(fg, { t: 'useSkill', hero: 'ghost', skill: 'cozy_breath', target: 'baba' });
  refused(fg, { t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'ghost' });
});

test('battle keeps live party values, supports read-only non-mutating preview without rolling, and blocks dispatch', () => {
  let rolls = 0;
  const game = makeFineGold((s) => {
    s.party[0].hp = 56;
    s.party[0].mp = 28;
  }, { party: ['baba'], random: () => { rolls++; return 0.5; } });

  ok(game, { t: 'interact', id: 'fighter' });
  ok(game, { t: 'begin' });
  // Baba spends 3 MP on Ear Thump and takes damage from Puff's reply.
  ok(game, { t: 'command', command: { kind: 'skill', skill: 'ear_thump', target: 'puff#1' } });
  const view = game.view();
  assert.equal(view.mode, 'battle');
  const fighter = view.battle.fighters[0];
  assert.ok(fighter.hp < 56, 'hero took battle damage');
  assert.equal(fighter.mp, 25);
  assert.equal(view.party[0].hp, fighter.hp, 'party view reflects live battle HP');
  assert.equal(view.party[0].mp, fighter.mp, 'party view reflects live battle MP');
  assert.equal(game.save().state.party[0].hp, 56, 'saved checkpoint stays pre-battle');
  assert.equal(game.save().state.party[0].mp, 28, 'saved checkpoint stays pre-battle');

  const snapshot = structuredClone(game.state);
  const rollsBefore = rolls;

  // Preview works in battle using LIVE battle HP/MP without mutating, rolling dice, or autosaving.
  const potionPrev = game.preview({ t: 'useItem', item: 'healing_potion', hero: 'baba' });
  assert.equal(potionPrev.reason, null);
  assert.equal(potionPrev.before.hp, fighter.hp);
  assert.equal(potionPrev.after.hp, Math.min(56, fighter.hp + 18));

  const cozyPrev = game.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' });
  assert.equal(cozyPrev.reason, null);
  assert.equal(cozyPrev.before.mp, 25);
  assert.equal(cozyPrev.after.mp, 21);
  assert.equal(cozyPrev.after.hp, Math.min(56, fighter.hp + 16));

  const gemOffPrev = game.preview({ t: 'unequip', hero: 'baba', slot: 'gem' });
  assert.equal(gemOffPrev.reason, null);
  assert.equal(gemOffPrev.before.mp, 25);
  assert.equal(gemOffPrev.after.mp, 22, 'live battle MP clamps on gear preview');
  assert.equal(gemOffPrev.after.stats.mp, 22);

  const gemSwapPrev = game.preview({ t: 'equip', hero: 'baba', item: 'fire_gem' });
  assert.equal(gemSwapPrev.reason, null);
  assert.equal(gemSwapPrev.before.mp, 25);
  assert.equal(gemSwapPrev.after.mp, 24, 'live battle MP clamps to Fire Gem max 24');

  assert.equal(rolls, rollsBefore, 'previews never roll dice');
  assert.deepEqual(game.state, snapshot, 'previews never mutate state');

  // Real dispatch of all menu actions is strictly rejected during battle.
  for (const action of [
    { t: 'useItem', item: 'healing_potion', hero: 'baba' },
    { t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' },
    { t: 'equip', hero: 'baba', item: 'fire_gem' },
    { t: 'unequip', hero: 'baba', slot: 'gem' },
  ]) {
    assert.equal(rejectReason(game, action), 'Not available right now.');
  }
  assert.deepEqual(game.state, snapshot, 'rejected battle menu actions leave state untouched');

  // On defeat, view().party shows live 0 HP and previews refuse healing a knocked-out hero.
  const loss = makeFineGold((s) => {
    delete s.bag.phoenix;
    s.party[0].hp = 10;
    s.party[0].mp = 10;
  }, { party: ['baba'] });
  ok(loss, { t: 'interact', id: 'boss' });
  ok(loss, { t: 'begin' });
  assert.equal(loss.view().mode, 'defeat');
  assert.equal(loss.view().party[0].hp, 0);
  assert.equal(loss.preview({ t: 'useItem', item: 'healing_potion', hero: 'baba' }).reason, 'That would not help right now.');
  assert.equal(loss.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' }).reason, 'Not available right now.');
  refused(loss, { t: 'useItem', item: 'healing_potion', hero: 'baba' });

  // Live battle MP updates view().party[0].skills[].ready and preview affordability (distinct from checkpoint MP).
  const lowBattleMp = makeFineGold((s) => {
    s.party[0].hp = 56;
    s.party[0].mp = 6;
  }, { party: ['baba'] });
  ok(lowBattleMp, { t: 'interact', id: 'fighter' });
  ok(lowBattleMp, { t: 'begin' });
  assert.equal(lowBattleMp.view().party[0].skills.find((s) => s.id === 'cozy_breath').ready, true);
  ok(lowBattleMp, { t: 'command', command: { kind: 'skill', skill: 'ear_thump', target: 'puff#1' } });
  assert.equal(lowBattleMp.view().party[0].mp, 3);
  assert.equal(lowBattleMp.view().party[0].skills.find((s) => s.id === 'cozy_breath').ready, false);
  assert.equal(
    lowBattleMp.preview({ t: 'useSkill', hero: 'baba', skill: 'cozy_breath', target: 'baba' }).reason,
    'Not enough MP.',
  );
  // Winning settles live resources onto party in results mode.
  ok(lowBattleMp, { t: 'command', command: { kind: 'attack', target: 'puff#1' } });
  assert.equal(lowBattleMp.view().mode, 'results');
  assert.equal(lowBattleMp.view().party[0].mp, 3);
  assert.equal(lowBattleMp.view().party[0].hp, lowBattleMp.view().battle.fighters[0].hp);
});

test('1-3 hero parties and SAVE_VERSION 3 round-trip stay compatible with existing save format', () => {
  assert.equal(SAVE_VERSION, 3);
  for (const count of [1, 2, 3]) {
    const party = ['baba', 'bee', 'dragon'].slice(0, count);
    const data = fineGoldWorld(party);
    assert.deepEqual(checkData(data), []);
    const game = makeFineGold(() => {}, { party });
    assert.equal(game.view().party.length, count);
    const save = game.save('2026-01-01T00:00:00.000Z');
    assert.equal(save.version, 3);
    const loaded = new Game(data, { state: loadSave(save, data) });
    assert.equal(loaded.view().party.length, count);
    assert.deepEqual(loaded.view().party[0].stats, game.view().party[0].stats);
    assert.deepEqual(loaded.view().party[0].breakdown, game.view().party[0].breakdown);
  }
});
