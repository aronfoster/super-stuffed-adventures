import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { data } from '../src/data/index.ts'
import { Game } from '../src/engine/index.ts'
import { loadSave, toSave } from '../src/engine/save.ts'
import { canStep, covers, isSolid, tileAt, walkable } from '../src/engine/rules.ts'
import { lotusState } from './helpers/lotus.mjs'

// The five rooms as they were before they were redone. People may have saved on any open tile.
const firstRooms = JSON.parse(readFileSync('tests/fixtures/lotus-first-rooms.json', 'utf8'))
const openTiles = room => room.tiles.flatMap((row, y) => [...row].flatMap((char, x) => room.legend[char].solid ? [] : [[x, y]]))
const exitsOf = map => map.entities.filter(e => e.touch)

/** Every tile joined on foot to an exit. */
function wayOut(map, state) {
  const seen = new Set()
  const queue = []
  const visit = (x, y) => {
    if (seen.has(`${x},${y}`)) return
    seen.add(`${x},${y}`)
    queue.push({ x, y })
  }
  for (const e of exitsOf(map)) for (let y = e.y; y < e.y + (e.h ?? 1); y++) for (let x = e.x; x < e.x + (e.w ?? 1); x++) {
    if (walkable(map, state, x, y)) visit(x, y)
  }
  for (const from of queue) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (canStep(map, state, from, from.x + dx, from.y + dy)) visit(from.x + dx, from.y + dy)
  }
  return seen
}

const stages = [
  [],
  ['met_nori', 'learned_truth', 'bee_rescued', 'gym_fixed', 'trampoline_fixed', 'swings_fixed', 'playground_ready', 'grove_opened'],
  ['met_nori', 'learned_truth', 'bee_rescued', 'grove_opened', 'briar_cleared'],
  ['met_nori', 'learned_truth', 'bee_rescued', 'grove_opened', 'briar_cleared', 'lotus_defeated', 'sailed_home'],
]

test('a save on every old tile opens in the same room, on open ground, on the same side of each gate', () => {
  assert.equal(Object.values(firstRooms).flatMap(openTiles).length, 1493)
  for (const flags of stages) for (const [id, room] of Object.entries(firstRooms)) {
    const state = { ...lotusState(), flags }
    const map = data.maps[id]
    const before = wayOut({ ...map, ...room }, state), after = wayOut(map, state)
    for (const [x, y] of openTiles(room)) {
      const where = `${id} ${x},${y} with ${flags.length} flags`
      const at = { map: id, x, y, dir: 'down' }
      const loaded = loadSave(toSave({ ...state, at, safe: at }, ''), data)
      const spot = loaded.at
      assert.deepEqual(loaded.safe, spot, where)
      assert.equal(spot.map, id, where)
      assert.ok(!tileAt(map, spot.x, spot.y).solid, where)
      // An open tile is kept exactly. Only a blocked one moves, and then never onto an exit or into something solid.
      if (!tileAt(map, x, y).solid) assert.deepEqual(spot, at, where)
      else assert.ok(!map.entities.some(e => (e.touch || isSolid(e)) && covers(e, spot.x, spot.y)), where)
      // Nobody could stand where something solid is at this point in the story.
      if (!walkable({ ...map, ...room }, state, x, y)) continue
      assert.equal(after.has(`${spot.x},${spot.y}`), before.has(`${x},${y}`), `${where}: same way out`)
    }
  }
})

test('every open tile can be walked to once the gates are open, and the pond chest needs its bridge', () => {
  const state = { ...lotusState(), flags: stages[2] }
  for (const id of Object.keys(firstRooms)) {
    const map = data.maps[id], reached = wayOut(map, state)
    assert.deepEqual(openTiles(map).filter(([x, y]) => walkable(map, state, x, y) && !reached.has(`${x},${y}`)), [], id)
  }
  const village = structuredClone(data.maps.lotus_village)
  const chest = village.entities.find(e => e.id === 'chest_village_pond')
  assert.ok(wayOut(village, state).has(`${chest.x},${chest.y + 1}`))
  Object.values(village.legend).find(tile => tile.asset === 'tile.bridge').solid = true
  assert.ok(!wayOut(village, state).has(`${chest.x},${chest.y + 1}`))
})

test('a blocked save moves to the nearest open tile, clear of exits and people', () => {
  const changed = structuredClone(data)
  const cove = changed.maps.harbor_cove
  const wall = (x, y) => { cove.tiles[y] = cove.tiles[y].slice(0, x) + '^' + cove.tiles[y].slice(x + 1) }
  const load = (x, y) => loadSave(toSave({ ...lotusState(), at: { map: 'harbor_cove', x, y, dir: 'left' } }, ''), changed).at
  wall(12, 8)
  assert.deepEqual(load(12, 8), { map: 'harbor_cove', x: 12, y: 7, dir: 'left' })
  // The exit is above and Pebble is beside these two. Both are skipped.
  wall(12, 1)
  assert.deepEqual(load(12, 1), { map: 'harbor_cove', x: 11, y: 1, dir: 'left' })
  wall(13, 9)
  wall(13, 8)
  assert.notDeepEqual(load(13, 9), { map: 'harbor_cove', x: 14, y: 9, dir: 'left' })
  new Game(changed, { state: { ...lotusState(), at: load(13, 9) } }).view()
  // With nowhere to stand at all, the start of the game still works.
  cove.tiles = cove.tiles.map(row => '^'.repeat(row.length))
  const state = { ...lotusState(), at: { map: 'harbor_cove', x: 4, y: 4, dir: 'up' }, safe: { map: 'lotus_village', x: 13, y: 18, dir: 'up' } }
  assert.deepEqual(loadSave(toSave(state, ''), changed).at, state.safe)
})
