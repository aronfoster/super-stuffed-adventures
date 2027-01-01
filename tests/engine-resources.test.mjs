import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data } from '../src/data/index.ts';
import { Game } from '../src/engine/index.ts';
import { ok, refused } from './helpers/actions.mjs';
import { lotusGame, lotusState } from './helpers/lotus.mjs';

const bag = { sun_berry_tart: 1 };
const elixir = { t: 'command', command: { kind: 'item', item: 'sun_berry_tart', target: 'baba' } };
const fieldElixir = { t: 'useItem', item: 'sun_berry_tart', hero: 'baba' };
const cozy = { t: 'command', command: { kind: 'skill', skill: 'cozy_breath', target: 'baba' } };
const cozyReady = (game) => game.view().battle.skills.find((s) => s.id === 'cozy_breath').ready;

function battle(options) {
  const game = lotusGame({ encounter: 'practice_sparring', ...options });
  ok(game, { t: 'begin' });
  assert.equal(game.view().battle.actor, 'baba');
  return game;
}

function checkFighter(game, hp, mp) {
  assert.partialDeepStrictEqual(game.state.battle.fighters[0], { id: 'baba', hp, mp });
  assert.partialDeepStrictEqual(game.view().battle.fighters[0], { id: 'baba', hp, mp });
}

for (const [hp, mp, heal, gain] of [
  [1, 2, 36, 6],
  [38, 2, 0, 6],
  [1, 16, 36, 0],
  [36, 15, 2, 1],
]) {
  test(`Small Elixir at ${hp} HP, ${mp} MP restores ${heal} HP and ${gain} MP in battle and in the field`, () => {
    const game = battle({ hp, mp, bag });
    const [item, enemy] = ok(game, elixir);
    assert.equal(item.beat.actorMp, mp + gain);
    assert.partialDeepStrictEqual(item.beat.hits[0], { target: 'baba', heal, mp: gain, hp: hp + heal, mpLeft: mp + gain });
    const reply = enemy.beat.hits[0];
    assert.equal(reply.mpLeft, mp + gain);
    checkFighter(game, hp + heal - reply.damage, mp + gain);
    assert.deepEqual(game.state.bag, {});

    const field = lotusGame({ hp, mp, bag });
    ok(field, fieldElixir);
    assert.partialDeepStrictEqual(field.state.party[0], { hp: hp + heal, mp: mp + gain });
    assert.partialDeepStrictEqual(field.view().party[0], { hp: hp + heal, mp: mp + gain });
    assert.deepEqual(field.state.bag, {});
  });
}

test('a full hero refuses the Small Elixir without consuming it or a turn', () => {
  refused(battle({ bag }), elixir);
  refused(lotusGame({ bag }), fieldElixir);
});

test('a full hero refuses pure healing without spending magic, a turn or a roll', () => {
  const state = lotusState({ encounter: 'practice_sparring', level: 4 });
  const game = new Game(data, { state, random: () => assert.fail('A refused heal must not roll') });
  ok(game, { t: 'begin' });
  refused(game, cozy);
  refused(game, { t: 'command', command: { kind: 'skill', skill: 'homeward_heart' } });
});

test('healing checks the actual targets and still allows damage at full health', () => {
  const rules = structuredClone(data);
  Object.assign(rules.skills.cozy_breath, { target: 'enemies', power: 0 });
  rules.skills.burrow_bounce.heal = 16;
  const game = new Game(rules, { state: lotusState({ encounter: 'wild_meadow_duo', level: 2, hp: 30 }) });
  ok(game, { t: 'begin' });
  refused(game, cozy); // Only the caster is hurt.
  ok(game, { t: 'command', command: { kind: 'attack', target: 'clover_hopper#1' } });
  const [heal] = ok(game, cozy);
  assert.deepEqual(heal.beat.hits.map((hit) => hit.hp), [18, 24]);
  const [mixed] = ok(game, { t: 'command', command: { kind: 'skill', skill: 'burrow_bounce' } });
  assert.ok(mixed.beat.hits.every((hit) => hit.damage > 0));
});

test('Defend lasts through automatic revival and the second foe, until the next command', () => {
  const game = battle({ encounter: 'wild_meadow_duo', level: 2, hp: 1, item: 'home_bell' });
  const events = ok(game, { t: 'command', command: { kind: 'defend' } });
  assert.deepEqual(events.map(({ beat }) => [beat.kind, beat.actor, beat.actorGuarding]), [
    ['defend', 'baba', true], ['attack', 'clover_hopper#1', false],
    ['revive', 'baba', true], ['attack', 'petal_puff#1', false],
  ]);
  assert.equal(events[3].beat.hits[0].damage, 2);
  assert.equal(game.view().battle.fighters[0].guarding, false);
});

test('Small Elixir enables Cozy Breath; its cost survives the enemy reply, next turns and victory', () => {
  const game = battle({ hp: 1, mp: 2, bag });
  assert.equal(cozyReady(game), false);
  refused(game, cozy);
  ok(game, elixir);
  refused(game, elixir);
  assert.equal(cozyReady(game), true);
  const [skill, enemy] = ok(game, cozy);
  assert.equal(skill.beat.actorMp, 4);
  assert.partialDeepStrictEqual(skill.beat.hits[0], { heal: 6, hp: 38, mpLeft: 4 });
  assert.equal(enemy.beat.hits[0].mpLeft, 4);
  checkFighter(game, 33, 4);
  assert.equal(cozyReady(game), true);
  assert.equal(game.save().state.party[0].mp, 2, 'mid-battle saves use the checkpoint');

  const attack = { t: 'command', command: { kind: 'attack', target: 'petal_puff#1' } };
  assert.equal(ok(game, attack)[0].beat.actorMp, 4);
  ok(game, attack);
  assert.equal(game.view().battle.results.won, true);
  assert.equal(game.view().party[0].mp, 4);
  ok(game, { t: 'closeResults' });
  assert.equal(game.save().state.party[0].mp, 4);
});

test('Cozy Breath spends the last 4 MP once; retry after defeat restores full MP', () => {
  const game = battle({ encounter: 'wild_grove_vine', hp: 1, mp: 4 });
  assert.equal(cozyReady(game), true);
  const [skill] = ok(game, cozy);
  assert.equal(skill.beat.actorMp, 0);
  assert.partialDeepStrictEqual(skill.beat.hits[0], { heal: 16, hp: 17, mpLeft: 0 });
  checkFighter(game, 3, 0);
  assert.equal(cozyReady(game), false);
  refused(game, cozy);
  const [, enemy] = ok(game, { t: 'command', command: { kind: 'attack', target: 'sweetvine_snare#1' } });
  assert.equal(enemy.beat.actorMp, 9);
  assert.equal(game.view().mode, 'defeat');
  checkFighter(game, 0, 0);
  ok(game, { t: 'retry' });
  checkFighter(game, 38, 16);
});

test('practice defeat still shows the knockout until results close', () => {
  const game = battle({ hp: 1, mp: 4 });
  ok(game, { t: 'command', command: { kind: 'defend' } });
  const view = game.view();
  assert.equal(view.battle.results.won, false);
  assert.partialDeepStrictEqual(view.battle.fighters[0], { hp: 0, mp: 4, ko: true });
  assert.equal(view.party[0].hp, 1);
});

test('the winning Ear Thump reports caster MP separately from target MP and level growth', () => {
  const game = battle({ encounter: 'wild_village_ad', mp: 6 });
  const thump = { t: 'command', command: { kind: 'skill', skill: 'ear_thump', target: 'drowsy_dew#1' } };
  assert.equal(ok(game, thump)[0].beat.actorMp, 3);
  assert.equal(cozyReady(game), false);
  refused(game, cozy);
  const [last] = ok(game, thump);
  assert.equal(last.beat.actorMp, 0);
  assert.equal(last.beat.hits[0].mpLeft, 12);
  const results = game.view();
  assert.equal(results.battle.results.won, true);
  const settled = { level: 2, hp: 38, mp: 3, stats: { hp: 47, mp: 19 } };
  assert.partialDeepStrictEqual(results.party[0], settled);
  assert.partialDeepStrictEqual(results.battle.fighters[0], { hp: 38, maxHp: 47, mp: 3, maxMp: 19 });
  assert.partialDeepStrictEqual(game.state.battle.fighters[0], { hp: 29, mp: 0 });
  ok(game, { t: 'closeResults' });
  assert.partialDeepStrictEqual(game.view().party[0], settled);
  ok(game, { t: 'next' }); // Dismiss the level card.
  assert.equal(game.view().mode, 'explore');
  assert.partialDeepStrictEqual(game.view().party[0], settled);
});
