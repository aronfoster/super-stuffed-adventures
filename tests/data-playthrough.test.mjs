import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, checkData, loadSave } from '../src/engine/index.ts'
import { data } from '../src/data/index.ts'
import { resumeStory } from '../src/data/resume.ts'
import { lotusState } from './helpers/lotus.mjs'

function drainStory(game, choices = []) {
  let guard = 0
  while (guard++ < 200) {
    const v = game.view()
    if (v.mode === 'say' || v.mode === 'pause' || v.mode === 'card') {
      game.dispatch({ t: 'next' })
    } else if (v.mode === 'choice') {
      const idx = choices.length ? choices.shift() : 0
      game.dispatch({ t: 'choose', index: idx })
    } else {
      break
    }
  }
  assert.ok(guard < 200, 'story drained without infinite loop')
}

function walkTo(game, x, y, onWild = fightToWin) {
  for (let attempt = 0; attempt < 10; attempt++) {
    drainStory(game)
    if (game.view().mode === 'battle') {
      onWild(game)
      drainStory(game)
    }
    const startMap = game.view().map.id
    const route = game.route(x, y)
    assert.ok(route, `route exists to (${x},${y}) on ${startMap} from (${game.view().player.x},${game.view().player.y})`)
    let interrupted = false
    for (const step of route.steps) {
      const evs = game.dispatch({ t: 'step', to: step })
      if (evs.some(e => e.t === 'travelled')) return evs
      if (game.view().mode === 'battle') {
        onWild(game)
        drainStory(game)
        if (game.state.at.map !== startMap) return evs
        interrupted = true
        break
      }
      if (game.view().mode !== 'explore') {
        interrupted = true
        break
      }
    }
    if (!interrupted) {
      if (route.interact) return game.dispatch({ t: 'interact', id: route.interact })
      return []
    }
  }
  assert.fail(`could not reach (${x},${y}) on ${game.view().map.id}`)
}

function fightToWin(game) {
  let turns = 0
  while (turns++ < 80) {
    const v = game.view()
    if (v.mode === 'results') {
      game.dispatch({ t: 'closeResults' })
      drainStory(game)
      return
    }
    if (v.mode === 'defeat') {
      assert.fail(`hero was defeated in ${v.battle?.intro}`)
    }
    if (v.mode !== 'battle') return
    const b = v.battle
    if (b.phase === 'intro') {
      game.dispatch({ t: 'begin' })
      continue
    }
    const hero = b.fighters.find(f => f.side === 'hero')
    const enemies = b.fighters.filter(f => f.side === 'enemy' && !f.ko)
    const healSkill = b.skills.find(s => (s.id === 'homeward_heart' || s.id === 'cozy_breath') && s.ready)
    const healItem = b.items.find(i => i.id === 'sun_berry_tart' || i.id === 'clover_cookie')
    const aoeSkill = enemies.length > 1 && b.skills.find(s => s.id === 'burrow_bounce' && s.ready)
    const bigSkill = b.skills.find(s => (s.id === 'brave_chime' || s.id === 'ear_thump') && s.ready)

    if (hero.hp < hero.maxHp * 0.48 && healSkill) {
      game.dispatch({ t: 'command', command: { kind: 'skill', skill: healSkill.id } })
    } else if (hero.hp < hero.maxHp * 0.42 && healItem) {
      game.dispatch({ t: 'command', command: { kind: 'item', item: healItem.id } })
    } else if (aoeSkill) {
      game.dispatch({ t: 'command', command: { kind: 'skill', skill: aoeSkill.id } })
    } else if (bigSkill) {
      game.dispatch({ t: 'command', command: { kind: 'skill', skill: bigSkill.id, target: enemies[0].id } })
    } else {
      game.dispatch({ t: 'command', command: { kind: 'attack', target: enemies[0].id } })
    }
  }
  assert.fail('battle did not finish within 80 turns')
}

test('engine checkData reports zero problems', () => {
  assert.deepEqual(checkData(data), [])
})

test('flags before travel still count the road exit and Continue finishes the crossing exactly once', () => {
  const variant = structuredClone(data)
  const villageExit = variant.maps.lotus_village.entities.find(e => e.id === 'exit_village_west').touch[0].steps
  const meadow = variant.maps.sunlit_meadow
  const meadowExit = meadow.entities.find(e => e.id === 'exit_meadow_east').touch[0].steps
  // Make the landing tile grass so its rate differs from the road exit.
  meadow.tiles[10] = meadow.tiles[10].slice(0, 26) + ',' + meadow.tiles[10].slice(27)
  villageExit.unshift({ t: 'flag', flag: 'left_village' })
  variant.scenes.mark_departure = [{ t: 'flag', flag: 'left_meadow' }]
  meadowExit.unshift({ t: 'if', when: { flags: ['left_village'] }, then: [{ t: 'run', scene: 'mark_departure' }] })
  meadowExit.push({ t: 'safe' })
  assert.deepEqual(checkData(variant), [])

  const state = lotusState()
  state.at = { map: 'lotus_village', x: 1, y: 10, dir: 'left' }
  state.flags.push('met_nori')
  state.danger = 47
  const walking = new Game(variant, { state, random: () => 0.999 })
  walking.dispatch({ t: 'step', to: { x: 0, y: 10 } })
  assert.equal(walking.state.at.map, 'sunlit_meadow')
  assert.ok(walking.state.flags.includes('left_village'))
  assert.equal(walking.state.danger, 47.5)
  walking.dispatch({ t: 'step', to: { x: 27, y: 10 } })
  assert.equal(walking.state.at.map, 'sunlit_meadow')
  assert.ok(!walking.state.flags.includes('left_meadow'))
  assert.ok(meadow.wild[0].encounters.includes(walking.state.battle.encounter))
  const saved = loadSave(walking.save(), variant)
  assert.deepEqual(saved.queue.slice(1), meadowExit)
  const continued = new Game(variant, { state: saved, random: () => 0.5 })
  assert.equal(continued.state.battle.encounter, walking.state.battle.encounter)
  fightToWin(continued)
  assert.deepEqual(continued.state.at, { map: 'lotus_village', x: 1, y: 10, dir: 'right' })
  assert.deepEqual(continued.state.safe, continued.state.at)
  assert.ok(continued.state.flags.includes('left_meadow'))
  assert.equal(continued.state.danger, 0)
  assert.equal(continued.view().mode, 'explore')
})

test('a scripted fight on an exit takes priority over a wild encounter', () => {
  const variant = structuredClone(data)
  const meadowExit = variant.maps.sunlit_meadow.entities.find(e => e.id === 'exit_meadow_east').touch[0].steps
  const encounter = 'practice_sparring'
  variant.scenes.ambush = [{ t: 'if', when: { flags: ['left_meadow'] }, then: [{ t: 'battle', encounter }] }]
  meadowExit.unshift({ t: 'flag', flag: 'left_meadow' }, { t: 'run', scene: 'ambush' })
  assert.deepEqual(checkData(variant), [])
  const scripted = new Game(variant, {
    state: { ...lotusState(), flags: ['met_nori'], at: { map: 'sunlit_meadow', x: 26, y: 10, dir: 'right' }, danger: 47.5 },
    random: () => 0.999,
  })
  const events = scripted.dispatch({ t: 'step', to: { x: 27, y: 10 } })
  assert.deepEqual(events.filter(e => e.t === 'battle'), [{ t: 'battle', encounter }])
  assert.ok(scripted.state.flags.includes('left_meadow'))
  assert.deepEqual(scripted.state.queue, [{ t: 'battle', encounter }, ...meadowExit.slice(2)])
  assert.equal(scripted.state.danger, 47.5)
})

test('even the early-repair route with the latest possible rolls meets an enemy before the Gate', () => {
  const game = new Game(data, { random: () => 0.999 })
  let battles = 0
  // Finish every optional errand before encounters unlock, then follow the road-preferring route.
  for (const [x, y] of [
    [12, 0], [0, 10], [16, 5], [16, 10], [16, 14], [5, 2], [27, 10],
    [8, 6], [6, 2], [7, 10], [22, 13], [0, 10], [22, 4], [27, 10], [22, 13], [0, 10], [22, 4],
  ]) {
    walkTo(game, x, y, g => {
      assert.match(g.state.battle.encounter, /^wild_/)
      battles++
      fightToWin(g)
    })
    drainStory(game)
  }
  assert.ok(game.state.flags.includes('grove_opened'))
  assert.ok(battles > 0)
})

test('early Legos and all six repair orders survive reloads before, during and after Bee-Bee’s rescue', () => {
  const repairs = [[5, 'gym_fixed'], [10, 'trampoline_fixed'], [14, 'swings_fixed']]
  for (const first of repairs) for (const second of repairs.filter(r => r !== first)) {
    const order = [first, second, repairs.find(r => r !== first && r !== second)]
    for (const before of [0, 1, 2, 3]) {
      const random = () => 0.5
      let game = new Game(data, { random })
      function visit(x, y) {
        walkTo(game, x, y)
        drainStory(game)
      }
      function repair([y, flag]) {
        walkTo(game, 16, y)
        assert.deepEqual(game.view().choices, ['Repair', 'Maybe later'])
        drainStory(game, [1])
        assert.ok(!game.state.flags.includes(flag))
        walkTo(game, 16, y)
        const events = game.dispatch({ t: 'choose', index: 0 })
        assert.ok(events.some(e => e.t === 'autosave'))
        game = new Game(data, { state: loadSave(game.save(), data), random })
        assert.ok(game.state.flags.includes(flag))
        drainStory(game)
        walkTo(game, 16, y)
        assert.equal(game.view().mode, 'say', 'fixed equipment cannot be repaired twice')
        drainStory(game)
      }
      visit(12, 0)
      visit(0, 10)
      visit(5, 2)
      assert.equal(game.state.bag.legos, 1)
      for (const spot of order.slice(0, before)) repair(spot)
      visit(22, 4)
      assert.ok(!game.state.flags.includes('grove_opened'))
      visit(27, 10)
      visit(8, 6)
      visit(6, 2)
      visit(7, 10)
      visit(22, 13)
      visit(0, 10)
      visit(22, 4)
      assert.equal(game.state.quests.lotus_island, 6, 'finding Legos early skips the search')
      assert.equal(game.view().entities.find(e => e.id === 'chest_legos').tappable, false)
      assert.equal(game.state.bag.legos, 1, 'cannot collect twice')
      visit(27, 10)
      visit(22, 13)
      assert.equal(game.state.bag.legos, undefined)
      assert.equal(game.state.quests.lotus_island, before === 3 ? 8 : 7)
      visit(13, 0)
      assert.ok(game.view().entities.some(e => e.name === 'Locked Gate'))
      visit(11, 21)
      visit(0, 10)
      for (const spot of order.slice(before)) {
        visit(22, 4)
        assert.ok(!game.state.flags.includes('grove_opened'))
        repair(spot)
      }
      assert.equal(game.state.quests.lotus_island, 8)
      visit(22, 4)
      assert.ok(game.state.flags.includes('grove_opened'))
      assert.equal(game.state.quests.lotus_island, 9)
      visit(22, 4)
      assert.equal(game.state.bag.patchwork_charm, 1)
    }
  }
})

test('old draft saves keep the collected item, battles and ending at the right checkpoints', () => {
  for (const [old, next, collected] of [[5, 5], [6, 5], [6, 6, true], [7, 9], [8, 10], [9, 11], ['done', 'done']]) {
    const game = new Game(data)
    drainStory(game)
    const file = game.save()
    file.state.quests.lotus_island = old
    file.state.flags = ['intro_done', 'learned_truth']
    if (collected) {
      file.state.flags.push('got_star')
      file.state.bag.patchwork_star = 1
      file.state.queue = [{ t: 'card', card: { kind: 'found', items: { patchwork_star: 1 }, gold: 0 } }]
    }
    if (old === 8) file.state.queue = [{ t: 'battle', encounter: 'boss_great_lotus' }, { t: 'say', text: 'Old script' }]
    const state = loadSave(file, data, undefined, resumeStory)
    resumeStory(state)
    assert.equal(state.quests.lotus_island, next)
    assert.equal(state.bag.legos, collected ? 1 : undefined)
    if (collected) assert.deepEqual(new Game(data, { state }).view().card.lines, ['Box of Legos'])
    assert.equal(state.flags.includes('grove_opened'), old >= 7 || old === 'done')
    if (old === 8) {
      assert.equal(new Game(data, { state }).view().mode, 'battle')
      assert.equal(state.queue[1].flag, 'lotus_defeated')
      assert.equal(state.queue[2].scene, 'scene_grove_resolution')
    }
    if (old === 'done') assert.ok(state.flags.includes('sailed_home'))
  }
})

test('full playable walkthrough from Driftwood Cove to Sail Home ending', () => {
  const game = new Game(data, { random: () => 0.5 })

  // Opening cutscene starts main quest
  assert.equal(game.view().mode, 'say')
  assert.equal(game.view().backdrop, 'backdrop.opening')
  drainStory(game)
  assert.equal(game.view().mode, 'explore')
  assert.equal(game.view().map.id, 'harbor_cove')
  assert.equal(game.state.quests.lotus_island, 0)

  // Open Driftwood Cove chests and equip Driftwood Stick
  walkTo(game, 20, 4)
  drainStory(game)
  walkTo(game, 4, 7)
  drainStory(game)
  assert.ok((game.state.bag.driftwood_wand ?? 0) >= 1)
  assert.ok((game.state.bag.home_bell ?? 0) >= 1)
  game.dispatch({ t: 'equip', hero: 'baba', item: 'driftwood_wand' })

  // Travel north to Honeyblossom Village (Stage 0 -> Stage 1)
  walkTo(game, 12, 0)
  assert.equal(game.view().map.id, 'lotus_village')
  assert.equal(game.state.quests.lotus_island, 1)

  // Enter the Boathouse (Stage 1 -> Stage 2)
  walkTo(game, 8, 6)
  assert.equal(game.view().map.id, 'teahouse_interior')
  assert.equal(game.view().map.indoor, true)
  assert.equal(game.state.quests.lotus_island, 2)

  // Talk to Nori (Stage 2 -> Stage 3), open welcome basket, rest on couch
  walkTo(game, 6, 2)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 3)
  walkTo(game, 11, 8)
  drainStory(game)
  walkTo(game, 11, 5)
  drainStory(game, [0]) // curl up and rest (free)

  // Exit Boathouse back to village
  walkTo(game, 7, 10)
  assert.equal(game.view().map.id, 'lotus_village')

  // Shop at Pip's stall: sell Sea Glass, buy a Sailor's Cap, equip it
  walkTo(game, 6, 14)
  drainStory(game)
  assert.equal(game.view().mode, 'shop')
  const goldBeforeSell = game.state.gold
  game.dispatch({ t: 'sell', item: 'pearl_pebble', count: 1 })
  assert.equal(game.state.gold, goldBeforeSell + 15)
  game.dispatch({ t: 'buy', item: 'straw_sunhat', count: 1 })
  game.dispatch({ t: 'closeShop' })
  assert.equal(game.view().mode, 'explore')
  game.dispatch({ t: 'equip', hero: 'baba', item: 'straw_sunhat' })

  // Try Toby's friendly practice spar
  walkTo(game, 3, 8)
  drainStory(game, [0])
  assert.equal(game.view().mode, 'battle')
  fightToWin(game)
  drainStory(game)

  // Check on Bee-Bee in the east garden (Stage 3 -> Stage 4)
  walkTo(game, 22, 13)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 4)

  // Open lily island chest across the bridge
  walkTo(game, 21, 3)
  drainStory(game)

  // Walk west to Breezeclover Meadow
  walkTo(game, 0, 10)
  assert.equal(game.view().map.id, 'sunlit_meadow')

  // Talk to Green Dragon (Stage 4 -> Stage 5, learned_truth set)
  walkTo(game, 22, 4)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 5)
  assert.ok(game.state.flags.includes('learned_truth'))

  // Find the Legos, then visit the optional clover chest.
  walkTo(game, 5, 2)
  drainStory(game)
  assert.equal(game.state.bag.legos, 1)
  assert.equal(game.view().bag.find(i => i.id === 'legos').sell, null)
  assert.equal(game.state.quests.lotus_island, 6)
  walkTo(game, 4, 16)
  drainStory(game)
  game.dispatch({ t: 'equip', hero: 'baba', item: 'clover_ribbon' })

  // Deliver the Legos to Bee-Bee.
  walkTo(game, 27, 10)
  assert.equal(game.view().map.id, 'lotus_village')
  assert.equal(game.state.quests.lotus_island, 6)
  walkTo(game, 22, 13)
  assert.equal(game.state.bag.legos, undefined)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 7)
  assert.equal(game.state.bag.patchwork_charm, 1)
  assert.ok(game.state.flags.includes('bee_rescued'))
  assert.ok(!game.state.flags.includes('grove_opened'))
  assert.ok(!game.view().entities.some(e => e.name === 'Bee-Bee'))
  walkTo(game, 0, 10)
  assert.ok(game.view().entities.some(e => e.id === 'npc_beebee_meadow'))
  walkTo(game, 20, 4)
  assert.equal(game.view().say.name, 'Bee-Bee')
  drainStory(game)
  walkTo(game, 22, 4)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 7, 'Bee-Bee alone cannot rescue Green Dragon')
  for (const y of [5, 10, 14]) {
    walkTo(game, 16, y)
    assert.equal(game.view().mode, 'choice')
    drainStory(game, [0])
  }
  assert.equal(game.state.quests.lotus_island, 8)
  assert.ok(!game.state.flags.includes('grove_opened'))
  walkTo(game, 22, 4)
  drainStory(game)
  assert.ok(game.state.flags.includes('grove_opened'))
  assert.equal(game.state.quests.lotus_island, 9)
  assert.ok(game.view().entities.some(e => e.asset === 'green_dragon'))
  walkTo(game, 27, 10)
  game.dispatch({ t: 'equip', hero: 'baba', item: 'patchwork_charm' })

  // Buy a Spare Oar before heading north
  walkTo(game, 6, 14)
  drainStory(game)
  if (game.state.gold >= 36) {
    game.dispatch({ t: 'buy', item: 'coral_paddle', count: 1 })
    game.dispatch({ t: 'closeShop' })
    game.dispatch({ t: 'equip', hero: 'baba', item: 'coral_paddle' })
  } else {
    game.dispatch({ t: 'closeShop' })
  }

  // Enter Signal Hill
  walkTo(game, 13, 0)
  assert.equal(game.view().map.id, 'lotus_grove')

  // The Autoplay Gate blocks the big screen
  assert.equal(game.route(11, 4), null, 'boss cannot be reached while briar blocks bridge')

  // Put down the screen and battle the gate (Stage 9 -> Stage 10)
  walkTo(game, 11, 13)
  drainStory(game, [0])
  assert.ok(!game.state.flags.includes('watched_race'))
  assert.equal(game.view().mode, 'battle')
  assert.equal(game.state.battle?.encounter, 'story_clinging_briar')
  fightToWin(game)
  drainStory(game)
  assert.ok(game.state.flags.includes('lotus_refused'))
  assert.ok(game.state.flags.includes('briar_cleared'))
  assert.equal(game.state.quests.lotus_island, 10)

  // Collect gear on Signal Hill
  walkTo(game, 3, 7)
  drainStory(game)
  walkTo(game, 20, 7)
  drainStory(game)
  game.dispatch({ t: 'equip', hero: 'baba', item: 'star_bonnet' })
  game.dispatch({ t: 'equip', hero: 'baba', item: 'sunbeam_bell_staff' })

  // Heal up before boss if needed
  const heroBeforeBoss = game.view().party[0]
  if (heroBeforeBoss.hp < heroBeforeBoss.stats.hp && game.state.bag.clover_cookie) {
    game.dispatch({ t: 'useItem', item: 'clover_cookie', hero: 'baba' })
  }

  // Confront and defeat the big screen (Stage 10 -> Stage 11)
  walkTo(game, 11, 4)
  drainStory(game)
  assert.equal(game.view().mode, 'battle')
  assert.equal(game.state.battle?.encounter, 'boss_great_lotus')
  fightToWin(game)
  drainStory(game)
  assert.ok(game.state.flags.includes('lotus_defeated'))
  assert.ok(game.view().entities.some(e => e.name === 'Dark Screen'))
  assert.ok(!game.view().entities.some(e => e.name === 'Giant Lotus Screen'))
  assert.equal(game.state.quests.lotus_island, 11)

  // Save/load round-trip check
  const saveFile = game.save('2026-12-31T09:00:00.000Z')
  const restored = new Game(data, { state: loadSave(saveFile, data), random: () => 0.5 })
  assert.equal(restored.view().map.id, 'lotus_grove')
  assert.equal(restored.state.quests.lotus_island, 11)

  // Victory walk back to Driftwood Cove and sail home with Bee-Bee & Green Dragon!
  walkTo(restored, 11, 21)
  assert.equal(restored.view().map.id, 'lotus_village')
  walkTo(restored, 13, 19)
  assert.equal(restored.view().map.id, 'harbor_cove')

  const coveIds = new Set(restored.view().entities.map(e => e.id))
  assert.ok(coveIds.has('npc_beebee_cove'), 'Bee-Bee waits at the dock after victory')
  assert.ok(coveIds.has('npc_dragon_cove'), 'Green Dragon waits at the dock after victory')

  walkTo(restored, 12, 14)
  drainStory(restored)
  assert.ok(restored.state.flags.includes('sailed_home'))
  assert.equal(restored.state.quests.lotus_island, 'done')
  const gold = restored.state.gold
  walkTo(restored, 12, 14)
  assert.equal(restored.view().mode, 'choice')
  drainStory(restored, [0])
  assert.equal(restored.state.gold, gold, 'rereading the book does not repeat the reward')
})

test('Phoenix Feather triggers automatically on KO in battle', () => {
  const game = new Game(data, { random: () => 0.5 })
  drainStory(game)
  // Start with a home_bell and low HP in a boss fight
  const custom = structuredClone(game.state)
  custom.bag.home_bell = 1
  custom.party[0].hp = 1
  custom.at = { map: 'lotus_grove', x: 11, y: 5, dir: 'up' }
  custom.flags.push('grove_opened', 'lotus_refused', 'briar_cleared')
  const g = new Game(data, { state: custom, random: () => 0.5 })

  g.dispatch({ t: 'interact', id: 'prop_lotus_heart' })
  drainStory(g)
  assert.equal(g.view().mode, 'battle')
  const evs = g.dispatch({ t: 'begin' })
  // Boss is faster than Lv1 Baba, so it strikes first and triggers home_bell.
  const reviveBeat = evs.find(e => e.t === 'beat' && e.beat.kind === 'revive')
  assert.ok(reviveBeat, 'Phoenix Feather automatically revived solo Baba')
  assert.equal(reviveBeat.beat.id, 'home_bell')
  assert.equal(g.state.bag.home_bell ?? 0, 0)
  assert.ok(g.view().battle.fighters.find(f => f.id === 'baba').hp > 0)
})

test('watching one race is remembered, but Baba can still put the screen down and cross', () => {
  const game = new Game(data, { random: () => 0.5 })
  drainStory(game)
  const custom = structuredClone(game.state)
  custom.at = { map: 'lotus_grove', x: 11, y: 14, dir: 'up' }
  custom.flags.push('grove_opened')
  const g = new Game(data, { state: custom, random: () => 0.5 })

  g.dispatch({ t: 'interact', id: 'prop_clinging_briar' })
  drainStory(g, [1])
  assert.ok(g.state.flags.includes('watched_race'))
  assert.equal(g.state.flags.includes('lotus_refused'), false)
  assert.equal(g.view().mode, 'explore')
  assert.equal(g.view().backdrop, null)

  g.dispatch({ t: 'interact', id: 'prop_clinging_briar' })
  drainStory(g, [0])
  assert.ok(g.state.flags.includes('lotus_refused'))
  assert.equal(g.view().mode, 'battle')
  assert.equal(g.state.battle?.encounter, 'story_clinging_briar')
})

test('screens interrupt outdoor walks only while broadcasting; the Boathouse is safe', () => {
  const base = new Game(data)
  drainStory(base)
  function step(map, x, y, flags) {
    const state = { ...base.state, flags, danger: 31, at: { map, x: x - 1, y, dir: 'right' } }
    const game = new Game(data, { state, random: () => 0.01 })
    game.dispatch({ t: 'step', to: { x, y } })
    assert.equal(game.state.at.x, x)
    return game.view().mode
  }
  for (const [map, x, y, flag] of [
    ['harbor_cove', 8, 3, 'met_nori'], ['lotus_village', 5, 8, 'met_nori'],
    ['sunlit_meadow', 13, 2, 'met_nori'], ['lotus_grove', 11, 11, 'lotus_refused'],
  ]) {
    assert.equal(step(map, x, y, []), 'explore', map)
    assert.equal(step(map, x, y, [flag]), 'battle', map)
    assert.equal(step(map, x, y, [flag, 'lotus_defeated']), 'explore', map)
  }
  assert.equal(step('teahouse_interior', 6, 5, ['met_nori']), 'explore')
  assert.equal(step('lotus_village', 12, 9, ['met_nori']), 'explore')
})
