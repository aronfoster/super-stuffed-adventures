import assert from 'node:assert/strict'
import { test } from 'node:test'
import { interact, newQuest, spots, targets, walk } from '../src/quest.ts'

const all = ['star', 'rose', 'sky', 'bridge', 'home']
const play = (...steps) => steps.reduce(interact, newQuest())
const mended = play('star', 'rose', 'sky', 'bridge')
const leftBank = { x: 173, y: 112 }
const rightBank = { x: 233, y: 112 }
const door = { x: 267, y: 102 }

for (const patches of [['rose', 'sky'], ['sky', 'rose']]) {
  test(`quest can be won collecting ${patches.join(' then ')}`, () => {
    let q = newQuest()
    const expected = [['star'], ['rose', 'sky'], [patches[1]], ['bridge'], ['home']]
    for (const [i, step] of ['star', ...patches, 'bridge', 'home'].entries()) {
      assert.deepEqual(targets(q), expected[i])
      q = interact(q, step)
    }
    assert.deepEqual(q, { met: true, rose: true, sky: true, mended: true, home: true })
    assert.deepEqual(targets(q), [])
  })
}

test('skipped and repeated steps change nothing at every stage', () => {
  const stages = [[], ['star'], ['star', 'rose'], ['star', 'sky'], ['star', 'rose', 'sky'],
    ['star', 'rose', 'sky', 'bridge'], ['star', 'rose', 'sky', 'bridge', 'home']]
  for (const steps of stages) {
    const q = play(...steps)
    for (const t of all.filter(t => !targets(q).includes(t))) {
      assert.deepEqual(interact(q, t), play(...steps), `${t} after ${steps}`)
    }
  }
})

test('interactions do not mutate, and replay starts fresh', () => {
  const q = Object.freeze(newQuest())
  assert.equal(interact(q, 'star').met, true)
  assert.equal(q.met, false)
  play(...all)
  assert.deepEqual(newQuest(), q)
  assert.notEqual(newQuest(), newQuest())
})

test('a quest survives JSON at a midpoint', () => {
  const q = play('star', 'sky')
  const restored = JSON.parse(JSON.stringify(q))
  assert.deepEqual(restored, q)
  assert.deepEqual(targets(restored), ['rose'])
})

test('walking in a meadow goes straight there and clamps to its edges', () => {
  const q = newQuest()
  assert.deepEqual(walk(q, spots.start, spots.rose), [spots.rose])
  assert.deepEqual(walk(q, spots.start, { x: -5, y: 0 }), [{ x: 20, y: 62 }])
  assert.deepEqual(walk(q, spots.start, { x: 100, y: 180 }), [{ x: 100, y: 157 }])
  assert.deepEqual(walk(mended, door, { x: 320, y: 180 }), [{ x: 301, y: 157 }])
  assert.deepEqual(walk(q, spots.start, spots.start), [spots.start])
})

test('the broken bridge cannot be crossed', () => {
  const q = play('star', 'rose', 'sky')
  assert.deepEqual(walk(q, spots.start, spots.bridge), [leftBank])
  assert.deepEqual(walk(q, leftBank, door), [{ x: 173, y: 102 }])
})

test('the mended bridge is crossed bank to bank in both directions', () => {
  assert.deepEqual(walk(mended, spots.sky, door), [leftBank, rightBank, door])
  assert.deepEqual(walk(mended, door, spots.sky), [rightBank, leftBank, spots.sky])
})

test('crossings omit duplicate waypoints at the banks', () => {
  assert.deepEqual(walk(mended, leftBank, door), [rightBank, door])
  assert.deepEqual(walk(mended, spots.sky, rightBank), [leftBank, rightBank])
  assert.deepEqual(walk(mended, leftBank, rightBank), [rightBank])
})

test('river taps stop on the walker\'s side even when mended', () => {
  for (const x of [185, 204, 222]) {
    assert.deepEqual(walk(mended, spots.start, { x, y: 80 }), [{ x: 173, y: 80 }])
    assert.deepEqual(walk(mended, door, { x, y: 80 }), [{ x: 233, y: 80 }])
  }
})

test('walking leaves its inputs and the spots alone', () => {
  const before = structuredClone(spots)
  for (const p of walk(mended, spots.start, door)) p.x = 0
  assert.deepEqual(spots, before)
  assert.deepEqual(walk(mended, spots.start, door), [leftBank, rightBank, door])
})
