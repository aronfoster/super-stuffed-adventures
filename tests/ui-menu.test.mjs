import assert from 'node:assert/strict'
import test from 'node:test'
import { data as lotus } from '../src/data/index.ts'
import { checkData } from '../src/engine/check.ts'
import { Game } from '../src/engine/index.ts'
import { bonusText, comparedStats, condition, isLow, itemCategories, signed, statsOf } from '../src/ui/view-model.ts'
import { data as sample, sampleState } from '../tools/menu-data.mjs'
import { lotusGame } from './helpers/lotus.mjs'

test('changes carry a direction and a size', () => {
  assert.deepEqual([3, -4, 0].map(signed), ['↑ +3', '↓ −4', 'No change'])
  assert.equal(bonusText({ speed: -1, mp: 4, attack: 8, hp: 0 }), 'Attack +8, Speed −1, Max MP +4')
})

test('conditions name each resource that is running low', () => {
  const stats = { hp: 32, mp: 16, attack: 1, defense: 1, speed: 1 }
  assert.deepEqual([[32, 16], [7, 16], [32, 4], [8, 0], [0, 16]].map(([hp, mp]) => condition({ hp, mp, stats }).text),
    ['Ready', 'Low HP', 'Low MP', 'Low HP & MP', 'Knocked out'])
  assert.equal(isLow(0, 0), false, 'a hero without MP is never short of it')
  assert.equal(condition({ hp: 32, mp: 0, stats: { ...stats, mp: 0 } }).text, 'Ready')
  assert.deepEqual([0, 24, 25, 26, 30].map(value => isLow(value, 100)), [true, true, true, false, false])
  assert.equal(condition({ hp: 9, mp: 5, stats }).text, 'Ready', 'one point above each quarter')
})

test('the game keeps five stats and three gear categories', () => {
  const view = lotusGame().view()
  assert.deepEqual(statsOf(view.party[0].stats), ['hp', 'mp', 'attack', 'defense', 'speed'])
  assert.deepEqual(itemCategories(view).map(({ label }) => label), ['Supplies', 'Hats', 'Tools', 'Charms', 'Treasures'])
  assert.deepEqual(Object.keys(lotus.slots), ['hat', 'tool', 'charm'])
})

test('the menu preview is valid data for one to three heroes', () => {
  assert.deepEqual(checkData(sample), [])
  for (const size of [1, 2, 3]) {
    const view = new Game(sample, { state: sampleState({ size }) }).view()
    assert.equal(view.party.length, size)
    assert.deepEqual(statsOf(view.party[0].stats), ['hp', 'mp', 'attack', 'magic', 'defense', 'speed'])
    assert.deepEqual(itemCategories(view).map(({ label }) => label), ['Supplies', 'Gems', 'Ribbons', 'Treasures'])
    const fire = view.bag.find(item => item.id === 'fire_gem')
    assert.deepEqual(comparedStats(view.party[0].stats, view.party[0].gear.gem, fire), ['attack', 'mp'])
  }
})
