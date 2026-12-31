import assert from 'node:assert/strict'
import test from 'node:test'
import { pickTile } from '../src/map/picking.ts'
import { createHitMask } from '../src/art/lotus/world.ts'

// Supply one painted pixel relative to the sprite's feet; use the actual art placement.
function dot(t, dx, dy) {
  const ctx = {
    fillRect() {}, drawImage() {},
    getImageData(x, y, width, height) {
      const data = new Uint8ClampedArray(width * height * 4)
      data[((height + dy) * width + width / 2 + dx) * 4 + 3] = 255
      return { width, height, data }
    },
  }
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  t.after(() => { delete globalThis.document })
  return createHitMask({})
}

const person = { x: 4, y: 5, w: 1, h: 1, asset: 'pebble', tappable: true }

test('a head tap follows the drawn bob, while clear pixels still select the path behind', t => {
  const hitMask = dot(t, 0, -20)
  const tap = (x, y, frame) => pickTile([person], x, y, e => hitMask(e, frame))
  assert.deepEqual(tap(72.5, 76.5, 0), { x: 4, y: 5 })
  assert.deepEqual(tap(73, 76, 0), { x: 4, y: 4 })
  assert.deepEqual(tap(72, 76, 1), { x: 4, y: 4 })
  assert.deepEqual(tap(72, 75, 1), { x: 4, y: 5 })
})

test('the sail stays still even on an animated frame', t => {
  const hitMask = dot(t, 4, -21)
  const boat = { ...person, asset: 'prop.boat', w: 2 }
  assert.deepEqual(pickTile([boat], 84, 75, e => hitMask(e, 1)), { x: 4, y: 5 })
})

test('wide sprites use the footprint center and bottom', t => {
  const hitMask = dot(t, -6, -35)
  const boss = { ...person, asset: 'great_lotus', w: 2, h: 2 }
  assert.deepEqual(pickTile([boss], 74, 77, e => hitMask(e, 0)), { x: 4, y: 5 })
})

test('direct entity and exit taps win over an overhang; inactive sprites never redirect', () => {
  const unexpected = () => assert.fail('no mask should be queried')
  const above = { ...person, y: 4, asset: 'chest.closed' }
  const exit = { ...above, x: 3, w: 2, tappable: false, asset: null }
  for (const neighbor of [above, exit])
    assert.deepEqual(pickTile([neighbor, person], 72, 76, unexpected), { x: 4, y: 4 })
  assert.deepEqual(pickTile([{ ...person, tappable: false }], 72, 76, unexpected), { x: 4, y: 4 })
})

test('art chooses the mask position; overlapping opaque pixels select the last sprite drawn', () => {
  const front = { ...person, x: 5, asset: 'prop.moving' }
  const hit = { x: 70, y: 67, mask: { width: 1, height: 1, data: [0, 0, 0, 255] } }
  assert.deepEqual(pickTile([person, front], 70, 67, () => hit), { x: 5, y: 5 })
  assert.deepEqual(pickTile([person, front], 70, 67, e => e === front ? undefined : hit), { x: 4, y: 5 })
})
