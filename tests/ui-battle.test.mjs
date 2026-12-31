import assert from 'node:assert/strict'
import test from 'node:test'
import { beatMeters, hitFloats } from '../src/ui/view-model.ts'
import { lotusGame } from './helpers/lotus.mjs'

/** Baba's turn in the practice battle, with chosen health and magic. */
function battle(hp, mp) {
  const game = lotusGame({ hp, mp, bag: { sun_berry_tart: 1 }, encounter: 'practice_sparring' })
  game.dispatch({ t: 'begin' })
  const act = command => game.dispatch({ t: 'command', command }).filter(event => event.t === 'beat').map(event => event.beat)
  return { game, act }
}
const foe = game => game.view().battle.fighters.find(fighter => fighter.side === 'enemy').id

test('a Small Elixir shows its health and magic on its own beat, before the enemy answers', () => {
  const { act } = battle(1, 2)
  const [elixir, answer] = act({ kind: 'item', item: 'sun_berry_tart', target: 'baba' })
  assert.deepEqual(beatMeters(elixir).get('baba'), { hp: 37, mp: 8 })
  assert.deepEqual(hitFloats(elixir.hits[0]).map(float => float.text), ['+36 HP', '+6 MP'])
  assert.equal(beatMeters(answer).get('baba').mp, 8)
})

test('gains near the maximum show what was really gained', () => {
  const nearly = battle(30, 13).act({ kind: 'item', item: 'sun_berry_tart', target: 'baba' })[0]
  assert.deepEqual(hitFloats(nearly.hits[0]).map(float => float.text), ['+8 HP', '+3 MP'])
  const full = battle(30, 16).act({ kind: 'item', item: 'sun_berry_tart', target: 'baba' })[0]
  assert.deepEqual(hitFloats(full.hits[0]).map(float => float.text), ['+8 HP'])
})

test('a skill shows the magic it cost on its own beat, whoever it is aimed at', () => {
  const calm = battle(20, 16).act({ kind: 'skill', skill: 'cozy_breath' })[0]
  assert.deepEqual(beatMeters(calm).get('baba'), { hp: 36, mp: 12 })
  const { game, act } = battle(20, 3)
  const target = foe(game)
  const thump = act({ kind: 'skill', skill: 'ear_thump', target })[0]
  assert.deepEqual(beatMeters(thump).get('baba'), { mp: 0 })
  assert.equal(beatMeters(thump).get(target).hp, thump.hits[0].hp)
})
