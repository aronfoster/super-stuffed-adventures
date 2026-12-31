import test from 'node:test'
import assert from 'node:assert/strict'
import { Game, checkData, loadSave } from '../src/engine/index.ts'
import { data } from '../src/data/index.ts'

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

test('full playable walkthrough from Driftwood Cove to Sail Home ending', () => {
  const game = new Game(data, { random: () => 0.5 })

  // Opening cutscene starts main quest
  assert.equal(game.view().mode, 'say')
  assert.equal(game.view().backdrop, 'backdrop.arrival')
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

  // Enter Sunbeam Teahouse indoor map (Stage 1 -> Stage 2)
  walkTo(game, 8, 6)
  assert.equal(game.view().map.id, 'teahouse_interior')
  assert.equal(game.view().map.indoor, true)
  assert.equal(game.state.quests.lotus_island, 2)

  // Talk to Nori (Stage 2 -> Stage 3), open welcome basket, rest on cushion
  walkTo(game, 6, 2)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 3)
  walkTo(game, 11, 8)
  drainStory(game)
  walkTo(game, 11, 5)
  drainStory(game, [0]) // curl up and rest (free)

  // Exit Teahouse back to village
  walkTo(game, 7, 10)
  assert.equal(game.view().map.id, 'lotus_village')

  // Shop at Pippa's Curio Stall: sell sea-pebble, buy Woven Sunhat, equip it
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

  // Open meadow chests and pick up Patchwork Star (Stage 5 -> Stage 6)
  walkTo(game, 5, 2)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 6)
  assert.equal(game.state.bag.patchwork_star, 1)
  walkTo(game, 4, 16)
  drainStory(game)
  game.dispatch({ t: 'equip', hero: 'baba', item: 'clover_ribbon' })

  // Return to Honeyblossom Village and deliver Patchwork Star to Bee-Bee (Stage 6 -> Stage 7)
  walkTo(game, 27, 10)
  assert.equal(game.view().map.id, 'lotus_village')
  walkTo(game, 22, 13)
  drainStory(game)
  assert.equal(game.state.quests.lotus_island, 7)
  assert.equal(game.state.bag.patchwork_star ?? 0, 0)
  assert.equal(game.state.bag.patchwork_charm, 1)
  assert.ok(game.state.flags.includes('grove_opened'))
  game.dispatch({ t: 'equip', hero: 'baba', item: 'patchwork_charm' })

  // Buy Carved Oar Paddle before heading north
  walkTo(game, 6, 14)
  drainStory(game)
  if (game.state.gold >= 36) {
    game.dispatch({ t: 'buy', item: 'coral_paddle', count: 1 })
    game.dispatch({ t: 'closeShop' })
    game.dispatch({ t: 'equip', hero: 'baba', item: 'coral_paddle' })
  } else {
    game.dispatch({ t: 'closeShop' })
  }

  // Enter Heartblossom Grove
  walkTo(game, 13, 0)
  assert.equal(game.view().map.id, 'lotus_grove')

  // Verify Great Lotus Heart is blocked before clearing Clinging Briar
  assert.equal(game.route(11, 4), null, 'boss cannot be reached while briar blocks bridge')

  // Trigger Personal Temptation & Clinging Lotus Briar story encounter (Stage 7 -> Stage 8)
  walkTo(game, 11, 13)
  drainStory(game, [0]) // Option 0: "No! I want my friends and our real home!"
  assert.equal(game.view().mode, 'battle')
  assert.equal(game.state.battle?.encounter, 'story_clinging_briar')
  fightToWin(game)
  drainStory(game)
  assert.ok(game.state.flags.includes('lotus_refused'))
  assert.ok(game.state.flags.includes('briar_cleared'))
  assert.equal(game.state.quests.lotus_island, 8)

  // Collect best sanctuary gear in Heartblossom Grove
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

  // Confront and defeat the Great Lotus Heart (Stage 8 -> Stage 9)
  walkTo(game, 11, 4)
  drainStory(game)
  assert.equal(game.view().mode, 'battle')
  assert.equal(game.state.battle?.encounter, 'boss_great_lotus')
  fightToWin(game)
  drainStory(game)
  assert.ok(game.state.flags.includes('lotus_defeated'))
  assert.equal(game.state.quests.lotus_island, 9)

  // Save/load round-trip check
  const saveFile = game.save('2026-12-31T09:00:00.000Z')
  const restored = new Game(data, { state: loadSave(saveFile, data), random: () => 0.5 })
  assert.equal(restored.view().map.id, 'lotus_grove')
  assert.equal(restored.state.quests.lotus_island, 9)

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
})

test('solo revive Second-Wind Bell triggers automatically on KO in battle', () => {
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
  // Boss is faster (speed 10 > Baba Lv1 speed 7), strikes first and triggers home_bell!
  const reviveBeat = evs.find(e => e.t === 'beat' && e.beat.kind === 'revive')
  assert.ok(reviveBeat, 'Second-Wind Bell automatically revived solo Baba')
  assert.equal(reviveBeat.beat.id, 'home_bell')
  assert.equal(g.state.bag.home_bell ?? 0, 0)
  assert.ok(g.view().battle.fighters.find(f => f.id === 'baba').hp > 0)
})

test('personal temptation gives real agency: staying steps back, refusing moves story on', () => {
  const game = new Game(data, { random: () => 0.5 })
  drainStory(game)
  const custom = structuredClone(game.state)
  custom.at = { map: 'lotus_grove', x: 11, y: 14, dir: 'up' }
  custom.flags.push('grove_opened')
  const g = new Game(data, { state: custom, random: () => 0.5 })

  g.dispatch({ t: 'interact', id: 'prop_clinging_briar' })
  drainStory(g, [1]) // Option 1: stay a little longer
  assert.equal(g.state.flags.includes('lotus_refused'), false)
  assert.equal(g.view().mode, 'explore')
  assert.equal(g.view().backdrop, null)

  g.dispatch({ t: 'interact', id: 'prop_clinging_briar' })
  drainStory(g, [0]) // Option 0: refuse and leave
  assert.ok(g.state.flags.includes('lotus_refused'))
  assert.equal(g.view().mode, 'battle')
  assert.equal(g.state.battle?.encounter, 'story_clinging_briar')
})

test('wild encounters stay quiet on the peaceful island and activate after lotus_refused', () => {
  const base = new Game(data, { random: () => 0.01 })
  drainStory(base)

  // Meadow clover stays peaceful before lotus_refused
  const meadowEarlyState = structuredClone(base.state)
  meadowEarlyState.at = { map: 'sunlit_meadow', x: 12, y: 2, dir: 'right' }
  meadowEarlyState.quiet = 0
  const meadowEarly = new Game(data, { state: meadowEarlyState, random: () => 0.01 })
  meadowEarly.dispatch({ t: 'step', to: { x: 13, y: 2 } })
  assert.equal(meadowEarly.view().mode, 'explore', 'meadow stays peaceful before lotus_refused')

  // Meadow clover triggers friendly sparring after lotus_refused
  const meadowState = structuredClone(meadowEarlyState)
  meadowState.flags.push('lotus_refused')
  const meadowGame = new Game(data, { state: meadowState, random: () => 0.01 })
  meadowGame.dispatch({ t: 'step', to: { x: 13, y: 2 } })
  assert.equal(meadowGame.view().mode, 'battle', 'meadow clover triggers friendly sparring after reveal')
  assert.ok(meadowGame.state.battle.encounter.startsWith('wild_meadow_'))

  // Grove petals stay quiet before lotus_refused
  const groveEarlyState = structuredClone(base.state)
  groveEarlyState.at = { map: 'lotus_grove', x: 10, y: 11, dir: 'right' }
  groveEarlyState.quiet = 0
  groveEarlyState.flags.push('grove_opened', 'briar_cleared')
  const groveEarly = new Game(data, { state: groveEarlyState, random: () => 0.01 })
  groveEarly.dispatch({ t: 'step', to: { x: 11, y: 11 } })
  assert.equal(groveEarly.view().mode, 'explore', 'grove stays peaceful before lotus_refused')

  // Grove petals trigger encounters after lotus_refused
  const groveRevealState = structuredClone(groveEarlyState)
  groveRevealState.flags.push('lotus_refused')
  const groveReveal = new Game(data, { state: groveRevealState, random: () => 0.01 })
  groveReveal.dispatch({ t: 'step', to: { x: 11, y: 11 } })
  assert.equal(groveReveal.view().mode, 'battle', 'grove petals trigger encounters after reveal')
  assert.ok(groveReveal.state.battle.encounter.startsWith('wild_grove_'))

  // Grove petals turn peaceful again after lotus_defeated
  const grovePeaceState = structuredClone(groveRevealState)
  grovePeaceState.flags.push('lotus_defeated')
  const grovePeace = new Game(data, { state: grovePeaceState, random: () => 0.01 })
  grovePeace.dispatch({ t: 'step', to: { x: 11, y: 11 } })
  assert.equal(grovePeace.view().mode, 'explore', 'grove turns peaceful again after victory')
})
