import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkData, Game, loadSave, newGame } from '../src/engine/index.ts';
import { data, storageKeys } from '../src/data/index.ts';
import { createStore } from '../src/ui/storage.ts';
import { ok } from './helpers/actions.mjs';

/** Plays the shipped story the way a tablet player would: taps, answers and battle commands only. */
class Player {
  constructor(seed, { reload = false, plain = false } = {}) {
    this.game = new Game(data, { state: newGame(data, seed) });
    this.reload = reload;
    this.plain = plain;
    this.losses = 0;
    this.throwFight = false;
    this.settle();
  }

  do(action) {
    const events = ok(this.game, action);
    // Screens wake after Nori introduces them, and go quiet when the boss falls.
    const ambush = action.t === 'step' && events.find((e) => e.t === 'battle');
    assert.ok(!ambush || (has(this, 'met_nori') && !has(this, 'lotus_defeated')), `${ambush?.encounter} interrupts the peaceful island`);
    // Closing the app at any autosave must leave a game that carries on.
    const autosave = events.some((e) => e.t === 'autosave');
    if (autosave) this.autosaves?.push(this.game.save());
    if (this.reload && autosave) {
      const state = loadSave(JSON.parse(JSON.stringify(this.game.save())), data);
      if (!this.game.state.battle) this.game = new Game(data, { state });
      else assert.equal(new Game(data, { state }).view().battle.phase, 'intro');
    }
    return events;
  }

  settle(answer = 0) {
    for (let i = 0; i < 2000; i++) {
      const view = this.game.view();
      switch (view.mode) {
        case 'explore': return;
        case 'choice': this.do({ t: 'choose', index: answer }); break;
        case 'shop': this.do({ t: 'closeShop' }); break;
        case 'battle': this.do(view.battle.phase === 'intro' ? { t: 'begin' } : { t: 'command', command: this.command(view) }); break;
        case 'results': this.do({ t: 'closeResults' }); break;
        case 'defeat': this.losses++; this.do({ t: 'returnSafe' }); break;
        default: this.do({ t: 'next' });
      }
    }
    assert.fail('The scene or battle never ended');
  }

  /** Simple tactics: heal when low, otherwise hit the first opponent. */
  command({ battle }) {
    if (this.throwFight) return { kind: 'defend' };
    const me = battle.fighters.find((f) => f.id === battle.actor);
    const foe = battle.fighters.find((f) => f.side === 'enemy' && !f.ko);
    if (this.plain) return { kind: 'attack', target: foe.id };
    if (me.hp < me.maxHp * 0.4) {
      const heal = battle.skills.findLast((k) => k.ready && k.target === 'self');
      if (heal) return { kind: 'skill', skill: heal.id };
      const snack = battle.items.find((i) => data.items[i.id].use.hp);
      if (snack) return { kind: 'item', item: snack.id };
    }
    const move = battle.skills.findLast((k) => k.ready && k.target === 'enemy' && me.mp - k.cost >= 4);
    return move ? { kind: 'skill', skill: move.id, target: foe.id } : { kind: 'attack', target: foe.id };
  }

  /** Walks to a tile or thing, tapping again after each battle. False if a loss sent Baba elsewhere. */
  tap(x, y, answer) {
    const { map } = this.game.state.at;
    for (let i = 0; i < 500; i++) {
      const route = this.game.route(x, y);
      assert.ok(route, `no route to ${map} ${x},${y} from ${JSON.stringify(this.game.state.at)}`);
      if (route.steps.length) {
        this.do({ t: 'step', to: route.steps[0] });
        const done = !route.interact && route.steps.length === 1;
        this.settle(answer);
        if (this.game.state.at.map !== map) return done;
        if (done) return true;
      } else {
        if (route.interact) this.do({ t: 'interact', id: route.interact });
        this.settle(answer);
        return true;
      }
    }
    assert.fail(`never reached ${map} ${x},${y}`);
  }

  find(id) { return data.maps[this.game.state.at.map].entities.find((e) => e.id === id); }

  /** Follows exits to a map, then taps the thing named. */
  visit(map, id, answer) {
    for (let i = 0; i < 40; i++) {
      const here = this.game.state.at.map;
      if (here === map) {
        const e = id && this.find(id);
        if (!e || this.tap(e.x, e.y, answer)) return;
        continue;
      }
      const exit = data.maps[here].entities.find((e) => e.touch && nextMap(here, map) === exitTo(e));
      this.tap(exit.x, exit.y);
    }
    assert.fail(`never reached ${map}`);
  }

  wear() {
    if (this.plain) return;
    for (const item of this.game.view().bag) {
      const old = item.slot && this.game.view().party[0].gear[item.slot];
      if (item.slot && (item.buy ?? 99) > (old ? old.buy ?? 99 : 0)) this.do({ t: 'equip', hero: 'baba', item: item.id });
    }
  }
}

const exitTo = (e) => e.touch[0].steps.find((s) => s.t === 'travel').to.map;
function nextMap(from, to) {
  const queue = data.maps[from].entities.filter((e) => e.touch).map((e) => [exitTo(e), exitTo(e)]);
  const seen = new Set([from]);
  for (const [map, first] of queue) {
    if (map === to) return first;
    if (seen.has(map)) continue;
    seen.add(map);
    queue.push(...data.maps[map].entities.filter((e) => e.touch).map((e) => [exitTo(e), first]));
  }
  assert.fail(`no way from ${from} to ${to}`);
}

const has = (p, flag) => p.game.state.flags.includes(flag);

function findFriends(p) {
  p.visit('harbor_cove', 'chest_cove_driftwood');
  p.visit('teahouse_interior', 'npc_nori');
  p.visit('lotus_village', 'npc_beebee');
  p.visit('sunlit_meadow', 'npc_green_dragon');
  assert.ok(has(p, 'learned_truth'));
  p.visit('sunlit_meadow', 'chest_legos');
  assert.equal(p.game.state.bag.legos, 1);
}

function rescueDragon(p) {
  for (const spot of ['jungle_gym', 'trampoline', 'swings']) p.visit('sunlit_meadow', spot);
  p.visit('sunlit_meadow', 'npc_green_dragon');
  assert.ok(has(p, 'grove_opened'));
}

function toTheBridge(p, answer = 0) {
  findFriends(p);
  p.visit('lotus_village', 'npc_beebee');
  assert.ok(has(p, 'bee_rescued'));
  rescueDragon(p);
  p.wear();
  p.visit('teahouse_interior', 'prop_rest_cushion');
  p.visit('lotus_grove', 'prop_clinging_briar', answer);
}

/** Rest and try again until the flag is set, as a persistent player would. */
function keepTrying(p, flag, id, limit = p.plain ? 40 : 12) {
  for (let i = 0; i < limit && !has(p, flag); i++) {
    p.visit('teahouse_interior', 'prop_rest_cushion');
    p.visit('lotus_grove', id);
  }
  assert.ok(has(p, flag), `${flag} after ${limit} tries at level ${p.game.view().party[0].level}`);
}

function finish(p) {
  keepTrying(p, 'briar_cleared', 'prop_clinging_briar');
  p.visit('lotus_grove', 'chest_grove_wand');
  p.visit('lotus_grove', 'chest_grove_bonnet');
  p.wear();
  keepTrying(p, 'lotus_defeated', 'prop_lotus_heart');
  p.visit('harbor_cove', 'prop_boat');
  assert.ok(has(p, 'sailed_home'));
  assert.equal(p.game.state.quests.lotus_island, 'done');
}

test('the shipped story data has no broken references', () => assert.deepEqual(checkData(data), []));

test('renaming the charm while Bee-Bee joins Green Dragon recovers the previous autosave and reaches the gate', () => {
  const p = new Player(1);
  findFriends(p);
  p.autosaves = [];
  p.visit('lotus_village', 'npc_beebee');
  // The final checkpoint is after the gift. Check recovery mid-conversation.
  const [backup, current] = p.autosaves.slice(-3);
  assert.equal(backup.state.quests.lotus_island, 6);
  assert.equal(backup.state.at.map, 'lotus_village');
  assert.equal(current.state.quests.lotus_island, 7);
  assert.equal(backup.state.bag.legos, 1);
  assert.equal(current.state.bag.legos, undefined);
  assert.ok(current.state.queue.some((step) => step.flag === 'bee_rescued'));

  // Rename both the item definition and the reward in the updated story.
  const updated = JSON.parse(JSON.stringify(data).replaceAll('"patchwork_charm"', '"renamed_charm"'));
  assert.deepEqual(checkData(updated), []);
  assert.throws(() => loadSave(current, updated), /story/);
  const slots = new Map([
    [storageKeys.save, JSON.stringify(current)],
    [storageKeys.save + '.backup', JSON.stringify(backup)],
  ]);
  const store = createStore(() => ({ getItem: (key) => slots.get(key) ?? null }), storageKeys);
  const loaded = store.load((text) => loadSave(JSON.parse(text), updated));
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.recovered, true);
  p.game = new Game(updated, { state: loaded.value });
  p.settle(); // A battle on the way to Bee-Bee can leave a level-up card in the backup.
  p.visit('lotus_village', 'npc_beebee');
  assert.equal(p.game.state.bag.renamed_charm, 1);
  assert.ok(has(p, 'bee_rescued'));
  rescueDragon(p);
  p.visit('lotus_grove', 'prop_clinging_briar');
  assert.ok(p.autosaves.some((file) => file.state.queue[0]?.encounter === 'story_clinging_briar'));
});

test('the whole story can be finished, reopening the save at every autosave', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const p = new Player(seed, { reload: true });
    toTheBridge(p, seed % 2);
    finish(p);
    if (process.env.BALANCE) console.log(seed, 'losses', p.losses, 'level', p.game.view().party[0].level);
  }
});

test('a child who only taps Attack and never wears gear still gets home', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const p = new Player(seed, { plain: true });
    toTheBridge(p);
    finish(p);
    assert.ok(p.losses <= 2, `seed ${seed}: ${p.losses} losses is too hard for a beginner`);
    if (process.env.BALANCE) console.log(seed, 'plain losses', p.losses, 'level', p.game.view().party[0].level);
  }
});

test('Baba can stay a little longer as often as wanted, and only refusing moves the story on', () => {
  const p = new Player(3, { reload: true });
  toTheBridge(p, 1);
  for (let i = 0; i < 2; i++) {
    assert.ok(!has(p, 'lotus_refused') && !has(p, 'briar_cleared'), 'staying must not count as refusing');
    assert.equal(p.game.view().mode, 'explore');
    assert.equal(p.game.view().backdrop, null);
    assert.equal(p.losses, 0);
    p.visit('lotus_grove', 'prop_clinging_briar', 1);
  }
  p.visit('lotus_grove', 'prop_clinging_briar', 0);
  assert.ok(has(p, 'lotus_refused'));
  finish(p);
});

test('losing to the briar and the boss on purpose still leads home', () => {
  const p = new Player(7);
  p.throwFight = true;
  toTheBridge(p);
  assert.ok(has(p, 'lotus_refused') && !has(p, 'briar_cleared'));
  assert.equal(p.game.state.at.map, 'teahouse_interior');
  p.throwFight = false;
  keepTrying(p, 'briar_cleared', 'prop_clinging_briar');

  const losses = p.losses;
  p.game = new Game(data, { state: { ...p.game.state, at: { map: 'lotus_grove', x: 11, y: 5, dir: 'up' } } });
  p.throwFight = true;
  p.visit('lotus_grove', 'prop_lotus_heart');
  assert.ok(p.losses > losses && !has(p, 'lotus_defeated'));
  const { hp, stats } = p.game.view().party[0];
  assert.equal(hp, stats.hp);
  p.throwFight = false;
  finish(p);
});
