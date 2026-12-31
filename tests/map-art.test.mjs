import assert from 'node:assert/strict'
import test from 'node:test'
import { drawSprite, sprite } from '../src/art/lotus/characters.ts'
import { drawActors } from '../src/art/lotus/world.ts'

// Record the field drawing commands without Phaser or a browser.
function surface() {
  const calls = []
  const record = name => (...args) => calls.push([name, ...args])
  return {
    calls, box: record('box'), oval: record('oval'),
    ctx: {
      drawImage: record('drawImage'), save: record('save'), restore: record('restore'),
      translate: record('translate'), scale: record('scale'),
    },
  }
}

function walking(asset, heroId) {
  const p = surface()
  const player = { x: 1.5, y: 2, dir: 'right', asset }
  drawActors(p, { player, party: [{ id: heroId }], map: { width: 0, height: 0 }, entities: [] }, 3, 0, 'atlas', { field: 'field' })
  return p.calls
}

test('the walking asset selects the animated bunny independently of the hero ID', () => {
  const expected = surface()
  expected.oval('#47355866', 32, 46, 9, 2)
  drawSprite(expected, { field: 'field' }, 'baba', 32, 48, 'right', 3)
  assert.deepEqual(walking('baba', 'someone_else'), expected.calls)
})

test('a different walking asset replaces the bunny even for the original hero ID', () => {
  const calls = walking('npc.villager', 'baba')
  assert.deepEqual(calls.at(-1), ['drawImage', 'atlas', 32, 48, 16, 16, 24, 32, 16, 16])
  assert.deepEqual(walking('npc.villager', 'other'), calls)
})

test('Baba walks in profile and faces left by mirroring the right-facing frame', () => {
  const p = surface()
  drawSprite(p, { field: 'field' }, 'baba', 10, 16, 'left', 1)
  assert.deepEqual(p.calls, [
    ['save'], ['translate', 10, 15], ['scale', -1, 1],
    ['drawImage', 'field', 64, 0, 32, 32, -16, -32, 32, 32], ['restore'],
  ])
})

test('repairs and putting down a screen switch frames without moving the feet', () => {
  function pair(a, b) {
    const [sheet, frame, size] = sprite(a)
    const [other, next, height] = sprite(b)
    assert.equal(sheet, other)
    assert.equal(size, height)
    assert.notEqual(frame, next)
  }
  pair('prop.ship_damaged', 'prop.ship_repaired')
  for (const object of ['jungle_gym', 'trampoline', 'swings'])
    pair('prop.' + object + '_broken', 'prop.' + object + '_repaired')
  for (const npc of ['babysitter', 'red', 'lilac', 'cap', 'shopkeeper', 'sailor'])
    pair('npc.' + npc + '_screen', 'npc.' + npc)
})
