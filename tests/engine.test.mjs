import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkData, Game, loadSave, newGame, SAVE_VERSION } from '../src/engine/index.ts';
import { NewerSaveError } from '../src/engine/save.ts';
import { ok, refused } from './helpers/actions.mjs';

const stats = (hp, mp, attack, defense, speed) => ({ hp, mp, attack, defense, speed });

/** Small invented world: a field with a hut, one friend, a chest, a wild patch and a boss. */
function world() {
  return {
    version: 1, title: 'Test', levels: [0, 10, 30],
    start: { at: { map: 'field', x: 1, y: 1 }, party: ['hero'], gold: 10, items: { bun: 2 } },
    characters: { hero: { name: 'Hero', portrait: 'p.hero' }, pal: { name: 'Pal' } },
    heroes: {
      hero: {
        asset: 'hero', base: stats(20, 5, 6, 4, 5), growth: stats(4, 2, 2, 1, 1), affinities: { sleep: 2, sun: 0.5 },
        skills: [{ level: 1, skill: 'hop' }, { level: 2, skill: 'hug' }],
      },
    },
    skills: {
      hop: { name: 'Hop', description: '', cost: 2, target: 'enemy', power: 2 },
      hug: { name: 'Hug', description: '', cost: 3, target: 'self', heal: 10 },
      yawn: { name: 'Yawn', description: '', cost: 1, target: 'enemy', power: 1, element: 'sleep' },
      glow: { name: 'Glow', description: '', cost: 1, target: 'enemy', power: 1, element: 'sun' },
      mend: { name: 'Mend', description: '', cost: 1, target: 'self', heal: 5 },
    },
    slots: { head: 'Headwear' },
    items: {
      bun: { name: 'Bun', description: '', price: 4, use: { hp: 8 } },
      bell: { name: 'Bell', description: '', price: 9, use: { revive: 7 } },
      cap: { name: 'Cap', description: '', price: 6, gear: { slot: 'head', bonus: { hp: 5, defense: 2 } } },
      crown: { name: 'Crown', description: '', gear: { slot: 'head', bonus: { attack: 1 } } },
      shell: { name: 'Shell', description: '' },
    },
    enemies: {
      crab: { name: 'Crab', asset: 'crab', stats: stats(5, 0, 5, 0, 1), xp: 12, gold: 3, drops: [{ item: 'bun', chance: 0.5 }] },
      boss: {
        name: 'Boss', asset: 'boss', stats: stats(40, 4, 60, 0, 9), xp: 30, gold: 5,
        ai: [{ act: 'skill', skill: 'mend', when: { selfHpBelow: 0.5 } }, { act: 'defend', when: { every: 3 } }],
      },
    },
    encounters: {
      crabs: { enemies: ['crab', 'crab'] }, spar: { enemies: ['boss'], practice: true }, boss: { enemies: ['boss'], intro: 'Rustle!' },
    },
    shops: { stall: { name: 'Stall', stock: ['bun', 'cap'] } },
    quests: {
      home: {
        name: 'Home', description: 'Go home.', reward: { xp: 10, gold: 7, items: { cap: 1 } },
        stages: [
          { text: 'Find a shell', goal: { kind: 'find', item: 'shell' } },
          { text: 'Bring it to Pal', goal: { kind: 'deliver', entity: 'pal', item: 'shell' } },
          { text: 'Go to the hut', goal: { kind: 'reach', map: 'hut' } },
          { text: 'Beat the boss', goal: { kind: 'battle', encounter: 'boss' } },
        ],
      },
    },
    scenes: { hello: [{ t: 'say', who: 'pal', text: 'Hi' }, { t: 'pause' }, { t: 'flag', flag: 'met' }, { t: 'quest', id: 'home' }] },
    maps: {
      field: {
        name: 'Field',
        legend: { '.': { asset: 'grass' }, '#': { asset: 'rock', solid: true }, w: { asset: 'tall' } },
        tiles: ['#########', '#.......#', '#..##.w.#', '#...#.w.#', '#########'],
        entities: [
          {
            id: 'pal', x: 3, y: 3, asset: 'pal', name: 'Pal',
            use: [
              { when: { notFlags: ['met'] }, steps: [{ t: 'run', scene: 'hello' }] },
              { when: { quest: { id: 'home', stage: 1 }, item: { id: 'shell' } }, steps: [{ t: 'say', who: 'pal', text: 'Thanks' }] },
              { steps: [{ t: 'choice', text: 'Stay?', options: [{ text: 'Stay', steps: [] }, { text: 'Leave', steps: [{ t: 'battle', encounter: 'boss' }, { t: 'flag', flag: 'won' }] }] }] },
            ],
          },
          { id: 'box', x: 1, y: 3, asset: 'box', chest: { items: { shell: 1 }, gold: 2, opened: 'box.open' } },
          { id: 'door', x: 7, y: 1, touch: [{ steps: [{ t: 'travel', to: { map: 'hut', x: 1, y: 1, dir: 'up' } }] }] },
          { id: 'coach', x: 5, y: 3, asset: 'coach', use: [{ steps: [{ t: 'battle', encounter: 'spar' }, { t: 'say', text: 'Good try' }] }] },
        ],
        wild: [{ when: { flags: ['met'] }, encounters: ['crabs'] }],
      },
      hut: {
        name: 'Hut', indoor: true, legend: { '.': { asset: 'floor' } }, tiles: ['...', '...'],
        entities: [
          { id: 'bed', x: 0, y: 0, asset: 'bed', use: [{ steps: [{ t: 'rest', cost: 5 }] }] },
          { id: 'shopkeeper', x: 2, y: 0, asset: 'pal', use: [{ steps: [{ t: 'shop', shop: 'stall' }] }] },
        ],
      },
    },
  };
}

const make = (change = () => {}, random = () => 0.5) => {
  const data = world();
  const state = newGame(data, 1);
  change(state, data);
  return new Game(data, { state, random });
};
const go = (game, x, y) => {
  const route = game.route(x, y);
  assert.ok(route, `route to ${x},${y}`);
  for (const to of route.steps) ok(game, { t: 'step', to });
  if (route.interact) ok(game, { t: 'interact', id: route.interact });
};
const fightOn = (game, command = { kind: 'attack', target: 'boss#1' }) => {
  ok(game, { t: 'begin' });
  for (let i = 0; i < 50 && game.view().mode === 'battle'; i++) ok(game, { t: 'command', command });
};
const facingBoss = (change = () => {}, random) => {
  const game = make((s, data) => { s.at.x = 2; s.at.y = 3; s.flags = ['met']; change(s, data); }, random);
  go(game, 3, 3);
  ok(game, { t: 'choose', index: 1 });
  return game;
};

test('a story can checkpoint a flag immediately, without autosaving unrelated flags', () => {
  const game = make(s => {
    s.queue = [
      { t: 'say', text: 'Begin' }, { t: 'flag', flag: 'seen' },
      { t: 'say', text: 'Again' }, { t: 'flag', flag: 'fixed', autosave: true },
      { t: 'say', text: 'Finished' },
    ];
  });
  assert.deepEqual(ok(game, { t: 'next' }), []);
  assert.deepEqual(ok(game, { t: 'next' }), [{ t: 'autosave', reason: 'progress' }]);
  const state = loadSave(game.save(), game.data);
  assert.deepEqual(state.flags, ['seen', 'fixed']);
  assert.equal(state.queue[0].text, 'Finished');
});

test('sample world has no broken references, and mistakes are found', () => {
  assert.deepEqual(checkData(world()), []);
  const data = world();
  data.maps.field.tiles[1] = '#..?....#x';
  data.scenes.hello.push({ t: 'give', item: 'nope' });
  data.maps.hut.entities[0].id = 'pal';
  data.maps.field.wild[0].when.flags = ['typo'];
  data.maps.field.legend['.'].rate = 0;
  const text = checkData(data).join('\n');
  for (const part of ['not in the legend', '10 wide', '"nope"', 'used twice', '"typo"', 'invalid encounter rate']) assert.ok(text.includes(part), part);
});

test('routes go around walls, stop beside things and avoid exits on the way', () => {
  const game = make();
  assert.equal(game.route(0, 0), null);
  const route = game.route(3, 3);
  assert.equal(route.interact, 'pal');
  assert.deepEqual(route.steps.at(-1), { x: 2, y: 3 });
  assert.equal(game.route(7, 3).steps.some((p) => p.x === 7 && p.y === 1), false);
  assert.deepEqual(game.route(7, 1).steps.at(-1), { x: 7, y: 1 });
  refused(game, { t: 'step', to: { x: 1, y: 0 } });
  refused(game, { t: 'step', to: { x: 3, y: 1 } });
  refused(game, { t: 'interact', id: 'pal' });
});

test('all eight steps agree on facing in the route, move event, view and save', () => {
  for (const [dx, dy, dir] of [
    [-1, -1, 'up-left'], [0, -1, 'up'], [1, -1, 'up-right'], [-1, 0, 'left'],
    [1, 0, 'right'], [-1, 1, 'down-left'], [0, 1, 'down'], [1, 1, 'down-right'],
  ]) {
    const game = make((s, data) => {
      data.maps.field.tiles = ['.....', '.....', '.....', '.....', '.....'];
      data.maps.field.entities = [];
      s.at.x = s.at.y = 2;
    });
    const to = { x: 2 + dx, y: 2 + dy };
    assert.deepEqual(game.route(2 + 2 * dx, 2 + 2 * dy).steps, [to, { x: 2 + 2 * dx, y: 2 + 2 * dy }]);
    assert.deepEqual(ok(game, { t: 'step', to }), [{ t: 'moved', to, dir }]);
    assert.equal(game.view().player.dir, dir);
    assert.equal(loadSave(game.save(), game.data).at.dir, dir);
  }
});

test('a diagonal cannot clip even one solid side or interact across a corner', () => {
  const wall = make(s => { s.at.x = 3; });
  const to = { x: 2, y: 2 };
  refused(wall, { t: 'step', to });
  assert.deepEqual(wall.route(2, 2).steps, [{ x: 2, y: 1 }, to]);
  const box = make(s => { s.at.y = 2; });
  refused(box, { t: 'step', to: { x: 2, y: 3 } });
  assert.deepEqual(box.route(2, 3).steps, [to, { x: 2, y: 3 }]);
  ok(box, { t: 'step', to });
  refused(box, { t: 'interact', id: 'pal' });
  assert.deepEqual(box.route(3, 3), { steps: [{ x: 2, y: 3 }], interact: 'pal' });
});

test('routing minimizes distance even when that takes more steps', () => {
  const game = make((s, data) => {
    data.maps.field.tiles = ['#.....', '..#.#.', '...#..', '......'];
    data.maps.field.entities = [];
    s.at.x = 0;
  });
  // The lower path takes six steps, but three are diagonal (3 + 3√2 > 7).
  assert.deepEqual(game.route(5, 1).steps, [
    { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 },
    { x: 4, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 },
  ]);
});

test('road routing chooses the cheaper detour, shortest goes straight, and both pay actual terrain rates', () => {
  for (const preference of ['roads', 'shortest']) {
    const game = make((s, data) => {
      s.at.x = 0;
      s.flags = ['met'];
      data.maps.field.legend.r = { asset: 'track', rate: 0.5 };
      data.maps.field.tiles = ['rrrrrrr', '.......'];
      data.maps.field.entities = [];
    });
    const route = game.route(6, 1, preference);
    const roads = preference === 'roads';
    assert.deepEqual(route.steps.map(p => p.y), roads ? [0, 0, 0, 0, 0, 1] : [1, 1, 1, 1, 1, 1]);
    assert.equal(game.state.danger, 0);
    for (const to of route.steps) ok(game, { t: 'step', to });
    assert.ok(Math.abs(game.state.danger - (roads ? 2 + 1.5 * Math.SQRT2 : 6)) < 1e-10);
    assert.equal(loadSave(game.save(), game.data).danger, game.state.danger);
  }
});

test('a quest runs through find, deliver, reach and battle, then pays out', () => {
  const game = make();
  go(game, 3, 3);
  assert.deepEqual(game.view().say, { name: 'Pal', portrait: null, text: 'Hi' });
  refused(game, { t: 'step', to: { x: 1, y: 3 } });
  ok(game, { t: 'next' });
  assert.equal(game.view().mode, 'pause');
  ok(game, { t: 'next' });
  assert.equal(game.view().card.title, 'New quest');
  ok(game, { t: 'next' });

  go(game, 1, 3);
  assert.deepEqual(game.view().card.lines, ['Shell', '2 coins']);
  ok(game, { t: 'next' });
  const box = game.view().entities.find((e) => e.id === 'box');
  assert.deepEqual([box.asset, box.tappable], ['box.open', false]);

  go(game, 3, 3);
  assert.equal(game.view().say.text, 'Thanks');
  assert.equal(game.state.bag.shell, undefined);
  assert.equal(game.view().quests[0].goal, 'Go to the hut');
  ok(game, { t: 'next' });
  go(game, 7, 1);
  assert.equal(game.state.at.map, 'hut');
  assert.equal(game.view().quests[0].goal, 'Beat the boss');
});

test('winning returns to the same spot, levels up and finishes the scene', () => {
  const game = facingBoss((s, d) => { s.quests.home = 3; d.enemies.boss.stats.attack = 4; });
  const place = { ...game.state.at };
  fightOn(game);
  assert.equal(game.view().mode, 'results');
  assert.equal(game.view().battle.results.won, true);
  ok(game, { t: 'closeResults' });
  const titles = [];
  while (game.view().mode === 'card') { titles.push(game.view().card.title); ok(game, { t: 'next' }); }
  assert.deepEqual(titles, ['Level 2!', 'Level 3!', 'Quest complete!']);
  assert.deepEqual(game.state.at, place);
  assert.ok(game.state.flags.includes('won'));
  assert.equal(game.state.quests.home, 'done');
  assert.equal(game.state.gold, 10 + 5 + 7);
  assert.equal(game.view().party[0].stats.attack, 10);
});

test('losing to the boss alone can always be recovered', () => {
  const game = facingBoss((s) => { s.party[0].hp = 1; s.party[0].mp = 0; });
  const saved = JSON.parse(JSON.stringify(game.save()));
  ok(game, { t: 'begin' });
  assert.equal(game.view().mode, 'defeat');
  refused(game, { t: 'next' });

  ok(game, { t: 'retry' });
  assert.equal(game.view().battle.phase, 'intro');
  assert.equal(game.view().party[0].hp, 20, 'a retry starts rested');
  assert.equal(game.view().party[0].xp, 1, 'a loss still teaches a little');
  ok(game, { t: 'begin' });
  ok(game, { t: 'returnSafe' });
  assert.equal(game.view().mode, 'explore');
  assert.deepEqual([game.state.at.x, game.state.at.y], [1, 1]);
  assert.equal(game.state.flags.includes('won'), false);
  go(game, 3, 3);
  assert.equal(game.view().mode, 'choice', 'the boss can be challenged again');

  // The save made as the battle began opens, and leads to the same two ways out.
  const again = new Game(world(), { state: loadSave(saved, world()), random: () => 0.5 });
  assert.equal(again.view().battle.phase, 'intro');
  ok(again, { t: 'begin' });
  ok(again, { t: 'returnSafe' });
  assert.equal(again.view().mode, 'explore');
  assert.equal(again.view().party[0].hp, 20);
});

test('a close loss can level up before the retry', () => {
  const game = facingBoss((s, d) => { d.enemies.boss.stats.speed = 1; d.enemies.boss.xp = 200; });
  ok(game, { t: 'begin' });
  ok(game, { t: 'command', command: { kind: 'attack', target: 'boss#1' } });
  ok(game, { t: 'retry' });
  assert.equal(game.view().card.title, 'Level 2!');
  ok(game, { t: 'next' });
  assert.equal(game.view().battle.phase, 'intro');
  assert.equal(game.view().party[0].hp, 24);
});

test('items used in a lost battle come back, and saves never hold a fight in progress', () => {
  const game = facingBoss((s) => { s.bag.bell = 1; });
  const events = ok(game, { t: 'begin' });
  const revive = events.find((e) => e.t === 'beat' && e.beat.kind === 'revive');
  assert.equal(revive.beat.hits[0].hp, 7);
  assert.equal(revive.beat.actorMp, 5);
  assert.equal(game.view().battle.phase, 'command');
  assert.equal(game.state.bag.bell, undefined);
  assert.equal(game.save().state.bag.bell, 1);
  assert.equal(game.save().state.battle, null);
  ok(game, { t: 'command', command: { kind: 'defend' } });
  assert.equal(game.view().mode, 'defeat');
  ok(game, { t: 'returnSafe' });
  assert.equal(game.state.bag.bell, 1);
});

test('losing practice is harmless', () => {
  const game = make((s) => { s.at.x = 5; s.at.y = 2; s.danger = 27; s.flags = ['met']; });
  go(game, 5, 3);
  fightOn(game);
  assert.equal(game.view().mode, 'results');
  assert.equal(game.view().battle.results.won, false);
  ok(game, { t: 'closeResults' });
  assert.equal(game.view().say.text, 'Good try');
  assert.equal(game.view().party[0].hp, 1);
  assert.equal(game.state.danger, 27);
});

test('danger only grows after the story enables encounters; a diagonal can cross two checks', () => {
  const calm = make((s) => { s.at.x = 5; });
  go(calm, 6, 2);
  go(calm, 6, 3);
  assert.equal(calm.view().danger, null);
  assert.equal(calm.state.danger, 0);

  const rolls = [0.99, 0.01, 0.5];
  const game = make((s) => { s.at.x = 5; s.flags = ['met']; s.danger = 31.75; }, () => rolls.shift());
  go(game, 6, 2);
  assert.equal(rolls.length, 0);
  assert.deepEqual(game.view().battle.fighters.map((f) => f.name), ['Hero', 'Crab 1', 'Crab 2']);
  assert.equal(game.save().state.danger, 0);
});

test('road-only walking still triggers battles, with an uncertain step and a warning before the first chance', () => {
  for (const [roll, steps] of [[0, 64], [0.999, 96]]) {
    const game = make((s, data) => { s.flags = ['met']; data.maps.field.legend['.'].rate = 0.5; }, () => roll);
    for (let i = 0; i < steps; i++) {
      const level = i < 32 ? 'calm' : i < 48 ? 'rising' : 'near';
      assert.deepEqual(game.view().danger, { level, rate: 0.5 });
      ok(game, { t: 'step', to: { x: i % 2 ? 1 : 2, y: 1 } });
    }
    assert.equal(game.state.battle.encounter, 'crabs');
    assert.equal(game.state.danger, 0);
  }
});

test('danger carries through travel, safe walking, rest and Continue', () => {
  const game = make(s => { s.at.x = 6; s.flags = ['met']; s.danger = 30.5; });
  go(game, 7, 1);
  assert.equal(game.state.at.map, 'hut');
  assert.deepEqual(game.view().danger, { level: 'near', rate: 0 });
  go(game, 0, 0);
  assert.equal(game.state.gold, 5);
  assert.equal(loadSave(game.save(), game.data).danger, 31.5);
});

test('battle turns, targets, skills, items and guarding', () => {
  const game = make((s) => { s.at.x = 6; s.at.y = 2; s.flags = ['met']; s.danger = 47; s.party[0].hp = 12; }, () => 0.5);
  ok(game, { t: 'step', to: { x: 6, y: 3 } });
  refused(game, { t: 'command', command: { kind: 'defend' } });
  ok(game, { t: 'begin' });
  assert.deepEqual(game.view().battle.order.slice(0, 3), ['hero', 'crab#1', 'crab#2']);
  refused(game, { t: 'command', command: { kind: 'attack', target: 'hero' } });
  refused(game, { t: 'command', command: { kind: 'skill', skill: 'hug' } });

  const hurt = (events) => events.flatMap((e) => (e.t === 'beat' ? e.beat.hits : [])).filter((h) => h.target === 'hero' && h.damage);
  const guarded = ok(game, { t: 'command', command: { kind: 'defend' } });
  assert.equal(guarded[0].beat.actorMp, 5);
  assert.deepEqual(hurt(guarded).map((h) => h.damage), [2, 2]);
  const open = ok(game, { t: 'command', command: { kind: 'item', item: 'bun' } });
  assert.equal(open[0].beat.hits[0].heal, 8);
  assert.deepEqual(hurt(open).map((h) => h.damage), [3, 3]);
  ok(game, { t: 'command', command: { kind: 'skill', skill: 'hop', target: 'crab#2' } });
  assert.equal(game.view().battle.fighters[2].ko, true);
  assert.equal(game.view().battle.fighters[0].mp, 3);
  ok(game, { t: 'command', command: { kind: 'attack', target: 'crab#1' } });
  assert.deepEqual(game.view().battle.results.xp, 24);
});

test('hero strengths and weaknesses change damage; enemies suit actions to the moment', () => {
  const damage = (skill) => {
    const game = facingBoss((s, d) => { Object.assign(d.enemies.boss, { ai: [{ act: 'skill', skill }] }); d.enemies.boss.stats.attack = 6; });
    return ok(game, { t: 'begin' }).find((e) => e.t === 'beat').beat.hits[0].damage;
  };
  assert.deepEqual([damage('yawn'), damage('glow')], [8, 2]);

  const game = facingBoss((s, d) => { d.enemies.boss.stats.attack = 4; d.enemies.boss.stats.hp = 11; });
  const kinds = (events) => events.filter((e) => e.t === 'beat' && e.beat.actor === 'boss#1').map((e) => e.beat.kind);
  assert.deepEqual(kinds(ok(game, { t: 'begin' })), ['attack']);
  assert.deepEqual(kinds(ok(game, { t: 'command', command: { kind: 'attack', target: 'boss#1' } })), ['skill']);
});

test('gear, items, shop and rest', () => {
  const game = make((s) => { s.at = { map: 'hut', x: 1, y: 0, dir: 'down' }; s.gold = 20; s.bag.crown = 1; s.party[0].hp = 5; });
  refused(game, { t: 'buy', item: 'cap' });
  go(game, 2, 0);
  ok(game, { t: 'buy', item: 'cap' });
  refused(game, { t: 'buy', item: 'bell' });
  refused(game, { t: 'buy', item: 'bun', count: -1 });
  refused(game, { t: 'buy', item: 'bun', count: 9 });
  refused(game, { t: 'sell', item: 'crown' });
  ok(game, { t: 'sell', item: 'bun' });
  assert.equal(game.state.gold, 16);
  ok(game, { t: 'closeShop' });

  ok(game, { t: 'equip', hero: 'hero', item: 'cap' });
  assert.equal(game.view().party[0].stats.hp, 25);
  ok(game, { t: 'equip', hero: 'hero', item: 'crown' });
  assert.deepEqual([game.state.bag.cap, game.state.bag.crown], [1, undefined]);
  ok(game, { t: 'unequip', hero: 'hero', slot: 'head' });
  refused(game, { t: 'unequip', hero: 'hero', slot: 'head' });

  ok(game, { t: 'useItem', item: 'bun', hero: 'hero' });
  assert.equal(game.state.party[0].hp, 13);
  refused(game, { t: 'useItem', item: 'bun', hero: 'hero' });
  go(game, 0, 0);
  assert.deepEqual([game.state.party[0].hp, game.state.gold, game.state.safe.map], [20, 11, 'hut']);
});

test('a different game can equip its own gear, reload, and win a battle with the bonus', () => {
  const data = {
    version: 1, title: 'Circuit Run', levels: [0],
    start: { at: { map: 'grid', x: 0, y: 0 }, party: ['rover'], gold: 0 },
    characters: { rover: { name: 'Rover' } },
    heroes: { rover: { asset: 'bot', base: stats(4, 2, 1, 0, 3), growth: stats(0, 0, 0, 0, 0), skills: [{ level: 1, skill: 'zap' }] } },
    skills: { zap: { name: 'Zap', description: '', cost: 2, target: 'enemy', power: 2 } },
    slots: { socket: 'Power port', bay: 'Drive bay' },
    items: { coil: { name: 'Coil', description: '', gear: { slot: 'socket', bonus: { attack: 3 } } } },
    enemies: { glitch: { name: 'Glitch', asset: 'static', stats: stats(8, 0, 9, 0, 1), xp: 1, gold: 2 } },
    encounters: { reboot: { enemies: ['glitch'] } },
    maps: {
      grid: {
        name: 'Grid', tiles: ['+++'], legend: { '+': { asset: 'wire' } },
        entities: [
          { id: 'cache', x: 0, y: 0, chest: { items: { coil: 1 } } },
          { id: 'node', x: 2, y: 0, touch: [{ steps: [{ t: 'battle', encounter: 'reboot' }] }] },
        ],
      },
    },
    shops: {}, quests: {}, scenes: {},
  };
  assert.deepEqual(checkData(data), []);
  const game = new Game(data);
  assert.deepEqual(Object.entries(game.view().slots), [['socket', 'Power port'], ['bay', 'Drive bay']]);
  assert.deepEqual(game.view().party[0].gear, { socket: null, bay: null });
  go(game, 0, 0);
  ok(game, { t: 'next' });
  ok(game, { t: 'equip', hero: 'rover', item: 'coil' });
  const save = JSON.parse(JSON.stringify(game.save()));
  assert.deepEqual(save.state.party[0].gear, { socket: 'coil' });
  const resumed = new Game(data, { state: loadSave(save, data), random: () => 0.5 });
  assert.deepEqual(resumed.state, game.state);
  assert.equal(resumed.view().party[0].gear.socket.name, 'Coil');
  go(resumed, 2, 0);
  ok(resumed, { t: 'begin' });
  assert.equal(resumed.view().battle.actor, 'rover');
  const [hit] = ok(resumed, { t: 'command', command: { kind: 'skill', skill: 'zap', target: 'glitch#1' } });
  assert.equal(hit.beat.hits[0].damage, 8);
  assert.equal(resumed.view().battle.results.won, true);
  ok(resumed, { t: 'closeResults' });
  assert.equal(resumed.view().gold, 2);
  ok(resumed, { t: 'unequip', hero: 'rover', slot: 'socket' });
  assert.equal(resumed.view().party[0].stats.attack, 1);
  assert.deepEqual(resumed.state.bag, { coil: 1 });
});

test('invalid, removed and inherited slots cannot supply gear or bonuses', () => {
  for (const slots of [undefined, [], { head: '' }, { head: 1 }]) {
    assert.match(checkData({ ...world(), slots }).join('\n'), /slots:/);
  }
  for (const slot of ['missing', 'inherited', 'toString', '__proto__']) {
    const data = world();
    Object.setPrototypeOf(data.slots, { inherited: 'Hidden' });
    data.items.cap.gear.slot = slot;
    assert.match(checkData(data).join('\n'), /item cap: invalid slot/);
    const state = newGame(data);
    state.bag.cap = 1;
    state.party[0].gear = { [slot]: 'cap', head: 'cap' };
    const game = new Game(data, { state });
    assert.deepEqual(game.view().slots, { head: 'Headwear' });
    assert.equal(game.view().bag.find((item) => item.id === 'cap').slot, null);
    assert.equal(game.view().party[0].stats.hp, 20);
    assert.deepEqual(game.view().party[0].gear, { head: null });
    refused(game, { t: 'equip', hero: 'hero', item: 'cap' });
    refused(game, { t: 'unequip', hero: 'hero', slot });
    assert.deepEqual(loadSave(game.save(), data).party[0].gear, {});
  }
});

test('a declared slot with a prototype name starts empty and round-trips as an own key', () => {
  const data = world();
  data.slots = { ...data.slots, ['__proto__']: 'Extra' };
  data.items.crown.gear.slot = '__proto__';
  data.start.items.crown = 1;
  assert.deepEqual(checkData(data), []);
  const game = new Game(data);
  assert.equal(game.view().party[0].gear.__proto__, null);
  refused(game, { t: 'unequip', hero: 'hero', slot: '__proto__' });
  ok(game, { t: 'equip', hero: 'hero', item: 'crown' });
  const loaded = loadSave(JSON.parse(JSON.stringify(game.save())), data);
  assert.deepEqual(loaded.party[0].gear, { ['__proto__']: 'crown' });
  assert.deepEqual(loaded.bag, { bun: 2 });
});

test('saves round-trip, convert old versions, survive removed content and refuse damage', () => {
  const game = make();
  go(game, 3, 3);
  const file = JSON.parse(JSON.stringify(game.save('2026-01-01T00:00:00.000Z')));
  assert.deepEqual(loadSave(file, world()), game.state);
  for (const version of [1, 2]) {
    const old = { ...file.state, quiet: 4 };
    delete old.danger;
    assert.deepEqual(loadSave({ ...file, version, state: old }, world()), game.state);
  }
  assert.throws(() => loadSave({ ...file, state: { ...file.state, at: { ...file.state.at, dir: 'sideways' } } }, world()), /location/);

  const { gold, ...old } = file.state;
  const converted = loadSave({ ...file, version: 0, state: { ...old, coins: gold } }, world(), { 0: ({ coins, ...s }) => ({ ...s, gold: coins }) });
  assert.equal(converted.gold, 10);

  const changed = structuredClone(file);
  Object.assign(changed.state, { at: { map: 'gone', x: 1, y: 1, dir: 'up' }, bag: { gone: 1, bun: 1 }, quests: { gone: 1 } });
  const repaired = new Game(world(), { state: loadSave(changed, world()) });
  assert.deepEqual(repaired.state.queue, file.state.queue);
  assert.deepEqual([repaired.state.at.map, repaired.state.bag, repaired.state.quests], ['field', { bun: 1 }, {}]);

  changed.state.queue = [{ t: 'run', scene: 'gone' }];
  assert.throws(() => loadSave(changed, world()), /story/);

  for (const bad of [null, {}, { ...file, version: 0 }, ...[
    { gold: -1 }, { danger: -1 }, { danger: 48 }, { danger: '2' }, { bag: { bun: 'x' } }, { party: [] }, { at: null }, { queue: [{ t: 'choice', text: '' }] }, { flags: 'met' },
  ].map((part) => ({ ...file, state: { ...file.state, ...part } }))]) {
    assert.throws(() => loadSave(bad, world()), /cannot be read/);
  }
});

test('a newer save is recognized before reading its state and distinguished from corruption', () => {
  const newer = { format: 'ssa-save', version: SAVE_VERSION + 1 };
  assert.throws(() => loadSave(newer, world()), NewerSaveError);
  assert.throws(() => loadSave({ ...make().save(), ...newer }, world()), NewerSaveError);
  for (const bad of [
    { ...newer, format: 'other' }, { ...newer, version: '99' },
    { ...newer, version: SAVE_VERSION + 0.5 }, { ...newer, version: SAVE_VERSION },
  ]) {
    assert.throws(() => loadSave(bad, world()), (e) => e instanceof Error && !(e instanceof NewerSaveError));
  }
});

test('seeded dice repeat from the same save', () => {
  const play = () => {
    const data = world();
    const state = newGame(data, 42);
    Object.assign(state, { flags: ['met'], danger: 47, at: { map: 'field', x: 6, y: 2, dir: 'down' } });
    const game = new Game(data, { state });
    ok(game, { t: 'step', to: { x: 6, y: 3 } });
    ok(game, { t: 'begin' });
    return JSON.stringify(ok(game, { t: 'command', command: { kind: 'defend' } }));
  };
  assert.equal(play(), play());
});
