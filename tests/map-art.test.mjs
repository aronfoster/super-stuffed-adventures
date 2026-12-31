import assert from 'node:assert/strict'
import test from 'node:test'
import { drawBaba } from '../src/art/lotus/characters.ts'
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
  drawActors(p, { player, party: [{ id: heroId }], map: { width: 0, height: 0 }, entities: [] }, 3, 0, 'atlas')
  return p.calls
}

test('the walking asset selects the animated bunny independently of the hero ID', () => {
  const expected = surface()
  expected.oval('#47355866', 32, 46, 9, 2)
  drawBaba(expected, 32, 48, 'right', 3)
  assert.deepEqual(walking('baba', 'someone_else'), expected.calls)
})

test('a different walking asset replaces the bunny even for the original hero ID', () => {
  const calls = walking('npc.villager', 'baba')
  assert.deepEqual(calls.at(-1), ['drawImage', 'atlas', 32, 48, 16, 16, 24, 32, 16, 16])
  assert.deepEqual(walking('npc.villager', 'other'), calls)
})
