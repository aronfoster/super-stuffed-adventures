import assert from 'node:assert/strict';
import { test } from 'node:test';
import { data } from '../src/data/index.ts';
import { checkData, Game } from '../src/engine/index.ts';
import { ok } from './helpers/actions.mjs';
import { lotusState } from './helpers/lotus.mjs';

const gear = { hat: 'star_bonnet', tool: 'sunbeam_bell_staff', charm: 'patchwork_charm' };
const defend = { kind: 'defend' };
const chime = { kind: 'skill', skill: 'brave_chime' };
const play = (game, command) => ok(game, { t: 'command', command }).filter(e => e.t === 'beat').map(e => e.beat);

function start(options, roll = 0.5) {
  const game = new Game(data, { state: lotusState(options), random: () => roll });
  ok(game, { t: 'begin' });
  return game;
}

test('solo TVs and Signal Hill enemies get a reply even against a strong opening skill', () => {
  for (const encounter of ['wild_cove_tv', 'wild_village_tv', 'wild_meadow_puff']) {
    const game = start({ encounter, gear: { tool: 'driftwood_wand' } }, 0.999);
    const [, reply] = play(game, { kind: 'skill', skill: 'ear_thump' });
    assert.ok(reply?.hits[0]?.damage > 0, encounter);
  }
  for (const encounter of ['wild_grove_dew', 'wild_grove_vine', 'wild_grove_pair']) {
    const game = start({ encounter, level: 4, gear }, 0.999);
    const [, reply] = play(game, { ...chime, target: game.view().battle.fighters[1].id });
    assert.ok(reply?.hits[0]?.damage > 0, encounter);
  }
});

test('the Gate warns before each Cable Tug and stops charging when out of MP', () => {
  const game = start({ encounter: 'story_clinging_briar', level: 2 });
  for (const mp of [3, 0]) {
    assert.equal(game.view().battle.warning, null);
    assert.equal(play(game, defend)[1].kind, 'defend');
    assert.equal(game.view().battle.warning, 'Cable Tug');
    const [, tug] = play(game, defend);
    assert.equal(tug.id, 'enemy_vine_tug');
    assert.equal(tug.actorMp, mp);
  }
  assert.equal(play(game, defend)[1].kind, 'attack');
  assert.equal(game.view().battle.warning, null);
});

test('even the strongest level-five Chimes leave time for Just One More', () => {
  const game = start({ encounter: 'boss_great_lotus', level: 5, gear }, 0.999);
  assert.equal(play(game, chime)[1].kind, 'attack');
  assert.equal(game.view().battle.warning, null);
  assert.equal(play(game, chime)[1].kind, 'defend');
  assert.equal(game.view().battle.warning, 'Just One More');
  const [strike, reply] = play(game, chime);
  assert.ok(!strike.hits[0].ko);
  assert.equal(reply.id, 'boss_lotus_lullaby');
  assert.equal(game.view().battle.warning, null);
  play(game, chime);
  assert.equal(game.view().battle.results.won, true);
});

test('blocking the warned boss attack saves about a fifth of a geared hero’s health', () => {
  function damage(command) {
    const game = start({ encounter: 'boss_great_lotus', level: 4, gear });
    play(game, chime);
    play(game, chime);
    const [, reply] = play(game, command);
    assert.equal(reply.id, 'boss_lotus_lullaby');
    return reply.hits[0].damage;
  }
  const full = damage(chime);
  assert.ok(full >= 34 && full <= 45);
  assert.ok(Math.abs(2 * damage(defend) - full) <= 1);
});

test('a charged attack needs a warning turn and an affordable damaging enemy-target skill', () => {
  const rules = structuredClone(data);
  rules.skills.ear_thump.power = -1;
  for (const attack of [
    { every: 1, skill: 'enemy_vine_tug' }, { every: 2, skill: 'missing' },
    { every: 2, skill: 'cozy_breath' }, { every: 2, skill: 'ear_thump' },
    { every: 2, skill: 'boss_lotus_lullaby' },
  ]) {
    rules.enemies.clinging_briar.chargedAttack = attack;
    assert.deepEqual(checkData(rules), ['enemy clinging_briar: invalid charged attack']);
  }
});
