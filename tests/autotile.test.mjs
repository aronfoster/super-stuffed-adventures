import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveEdges } from '../src/map/autotile.ts'

/** Pieces for the middle of a 3x3 picture. Each other letter that differs from the middle has its own edge. */
function around(...rows) {
  const self = rows[1][1]
  return resolveEdges((dx, dy) => rows[1 + dy][1 + dx] === self ? null : rows[1 + dy][1 + dx])
    .map(({ shape, turn, edge, trimStart, trimEnd }) => `${shape} ${turn} ${edge}${trimStart ? ' <' : ''}${trimEnd ? ' >' : ''}`)
}

test('open ground needs no border, and each straight side needs one', () => {
  assert.deepEqual(around('...', '...', '...'), [])
  assert.deepEqual(around('~~~', '...', '...'), ['side 0 ~'])
  assert.deepEqual(around('..~', '..~', '..~'), ['side 1 ~'])
  assert.deepEqual(around('...', '...', '~~~'), ['side 2 ~'])
  assert.deepEqual(around('~..', '~..', '~..'), ['side 3 ~'])
})

test('a diagonal touch gets an inner corner in each direction', () => {
  assert.deepEqual(around('~..', '...', '...'), ['inner 0 ~'])
  assert.deepEqual(around('..~', '...', '...'), ['inner 1 ~'])
  assert.deepEqual(around('...', '...', '..~'), ['inner 2 ~'])
  assert.deepEqual(around('...', '...', '~..'), ['inner 3 ~'])
  assert.deepEqual(around('~.~', '...', '~.~'), ['inner 0 ~', 'inner 1 ~', 'inner 2 ~', 'inner 3 ~'])
})

test('an outer corner joins two sides, which stop short of it', () => {
  assert.deepEqual(around('~~~', '~..', '~..'), ['side 0 ~ <', 'side 3 ~ >', 'outer 0 ~'])
  assert.deepEqual(around('~~~', '..~', '..~'), ['side 0 ~ >', 'side 1 ~ <', 'outer 1 ~'])
  assert.deepEqual(around('~~~', '~.~', '~~~'), [
    'side 0 ~ < >', 'side 1 ~ < >', 'side 2 ~ < >', 'side 3 ~ < >', 'outer 0 ~', 'outer 1 ~', 'outer 2 ~', 'outer 3 ~',
  ])
})

test('one tile of a curved path has both an outer and an inner corner', () => {
  // The path comes from the east and leaves to the south.
  assert.deepEqual(around(',,,', ',pp', ',p,'), ['side 0 , <', 'inner 2 ,', 'side 3 , >', 'outer 0 ,'])
})

test('where three kinds of ground meet, different edges keep their full sides', () => {
  assert.deepEqual(around('~~~', ',..', ',..'), ['side 0 ~', 'side 3 ,'])
})
