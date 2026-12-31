import assert from 'node:assert/strict'
import test from 'node:test'
import { pickTile } from '../src/map/picking.ts'

// A single painted pixel relative to the sprite's feet; everything else is clear.
function dot(dx, dy) {
  const data = new Uint8ClampedArray(48 * 48 * 4)
  data[((47 + dy) * 48 + 24 + dx) * 4 + 3] = 255
  return { width: 48, height: 48, data }
}

const person = { x: 4, y: 5, w: 1, h: 1, asset: 'pebble', tappable: true }

test('a head tap follows the drawn bob, while clear pixels still select the path behind', () => {
  const mask = dot(0, -20)
  const tap = (x, y, frame) => pickTile([person], x, y, frame, () => mask)
  assert.deepEqual(tap(72.5, 76.5, 0), { x: 4, y: 5 })
  assert.deepEqual(tap(73, 76, 0), { x: 4, y: 4 })
  assert.deepEqual(tap(72, 76, 1), { x: 4, y: 4 })
  assert.deepEqual(tap(72, 75, 1), { x: 4, y: 5 })
})

test('wide sprites use the footprint center and bottom; the sail stays still', () => {
  const boat = { ...person, asset: 'prop.boat', w: 2 }
  const boss = { ...person, asset: 'great_lotus', w: 2, h: 2 }
  assert.deepEqual(pickTile([boat], 84, 75, 1, () => dot(4, -21)), { x: 4, y: 5 })
  assert.deepEqual(pickTile([boss], 74, 77, 0, () => dot(-6, -35)), { x: 4, y: 5 })
})

test('direct entity and exit taps win over an overhang; inactive sprites never redirect', () => {
  const mask = dot(0, -20)
  const above = { ...person, y: 4, asset: 'chest.closed' }
  const exit = { ...above, x: 3, w: 2, tappable: false, asset: null }
  for (const neighbor of [above, exit])
    assert.deepEqual(pickTile([neighbor, person], 72, 76, 0, () => mask), { x: 4, y: 4 })
  assert.deepEqual(pickTile([{ ...person, tappable: false }], 72, 76, 0, () => mask), { x: 4, y: 4 })
})
