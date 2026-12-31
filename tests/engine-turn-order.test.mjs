import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ok } from './helpers/actions.mjs';
import { lotusGame } from './helpers/lotus.mjs';

const encounter = 'wild_meadow_duo';
const hopper = 'clover_hopper#1';
const puff = 'petal_puff#1';
const hero = 'baba';
const begin = { t: 'begin' };
const defend = { t: 'command', command: { kind: 'defend' } };
const attack = (target) => ({ t: 'command', command: { kind: 'attack', target } });

test('the fast enemy opens, then follows the slow enemy across the round boundary', () => {
  const game = lotusGame({ encounter });
  const opening = [hopper, hero, puff, hopper, hero, puff];
  assert.deepEqual(game.view().battle.order, opening);
  const [first] = ok(game, begin);
  assert.deepEqual(first.beat.order, opening);
  const choice = opening.slice(1);
  assert.deepEqual(game.view().battle.order, choice);

  const events = ok(game, defend);
  assert.deepEqual(events.map(({ beat }) => beat.actor), [hero, puff, hopper]);
  assert.deepEqual(events.map(({ beat }) => beat.order), [choice, choice.slice(1), opening]);
  assert.equal(game.state.battle.round, 2);
  assert.equal(game.view().battle.actor, hero);
  assert.deepEqual(game.view().battle.order, choice);
});

test('KO removes both slots at impact, and the winning beat has no successor', () => {
  const game = lotusGame({ encounter, level: 4, gear: { tool: 'sunbeam_bell_staff' } });
  ok(game, begin);
  const [strike, reply] = ok(game, attack(hopper));
  assert.deepEqual(strike.beat.order, [hero, hopper, puff, hero, hopper, puff]);
  assert.deepEqual(strike.beat.impactOrder, [hero, puff, hero, puff]);
  assert.deepEqual(reply.beat.order, [puff, hero, puff]);
  assert.deepEqual(game.view().battle.order, [hero, puff, hero, puff]);

  const [last] = ok(game, attack(puff));
  assert.deepEqual(last.beat.order, [hero, puff, hero, puff]);
  assert.deepEqual(last.beat.impactOrder, [hero]);
  assert.equal(game.view().battle.phase, 'victory');
  assert.equal(game.view().battle.actor, null);
  assert.deepEqual(game.view().battle.order, []);
});

test('automatic revival restores the queue on the triggering turn without granting another action', () => {
  const game = lotusGame({ encounter, level: 2, hp: 1, bag: { home_bell: 1 } });
  ok(game, begin);
  const [, hit, revive, next] = ok(game, defend);
  assert.deepEqual(hit.beat.order, [hopper, puff, hero, hopper, puff]);
  assert.deepEqual(hit.beat.impactOrder, [hopper]);
  assert.equal(revive.beat.kind, 'revive');
  assert.equal(revive.beat.actor, hero);
  assert.deepEqual(revive.beat.order, [hopper]);
  assert.deepEqual(revive.beat.impactOrder, hit.beat.order);
  assert.deepEqual(next.beat.order, [puff, hero, hopper, puff]);
  assert.equal(game.view().battle.actor, hero);
});

test('a first-turn loss clears the queue in both practice results and defeat', () => {
  for (const fight of [encounter, 'wild_grove_pair']) {
    const game = lotusGame({ encounter: fight, hp: 1, bag: {} });
    const [hit] = ok(game, begin);
    assert.deepEqual(hit.beat.impactOrder, [hit.beat.actor]);
    assert.equal(game.view().mode, fight === encounter ? 'results' : 'defeat');
    assert.equal(game.view().battle.actor, null);
    assert.deepEqual(game.view().battle.order, []);
  }
});
