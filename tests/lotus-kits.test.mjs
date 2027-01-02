import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { counterArt, decorArt, edgeBetween, edgeRows, kitKey, kits, legacyDecor, oldKits, SHEETS } from '../src/art/lotus/kits.ts'
import { terrain } from '../src/art/lotus/lotusEnvironment.ts'
import { data } from '../src/data/index.ts'
import { Game } from '../src/engine/index.ts'
import { checkData } from '../src/engine/check.ts'
import { lotusState } from './helpers/lotus.mjs'

const firstRooms = JSON.parse(readFileSync('tests/fixtures/lotus-first-rooms.json', 'utf8'))
const pngSize = name => {
  const file = readFileSync(`assets/files/lotus-${name}.png`)
  return [file.readUInt32BE(16), file.readUInt32BE(20)]
}
const sheets = Object.fromEntries(SHEETS.map(name => [name, name]))

/** Every picture drawn into the room, as [sheet, u, v, w, h, x, y, width, height]. */
function draw(t, map) {
  const calls = []
  const ignore = () => {}
  const ctx = { drawImage: (...args) => calls.push(args), save: ignore, restore: ignore, translate: ignore, rotate: ignore }
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  t.after(() => { delete globalThis.document })
  terrain({ ...map, indoor: !!map.indoor, width: map.tiles[0].length, height: map.tiles.length }, sheets)
  return calls
}
const edgesIn = calls => calls.filter(([sheet]) => sheet === 'edges').map(([, , v]) => edgeRows[v / 8])

test('tilesets are general categories, and the first names still work', () => {
  assert.deepEqual(Object.values(kits).map(kit => kit.name), ['Beach', 'Village', 'Interior', 'Meadow', 'Ruins'])
  for (const key of Object.keys(kits)) assert.equal(kitKey(key), key)
  for (const [old, key] of Object.entries(oldKits)) assert.equal(kitKey(old), key)
  for (const bad of ['bogus', '', 'toString', undefined, null, 3]) assert.equal(kitKey(bad), undefined)
})

test('a room drawn with an old tileset name matches the new one', t => {
  for (const [old, key] of Object.entries(oldKits)) {
    for (const room of Object.values(firstRooms)) assert.deepEqual(draw(t, { ...room, tileset: old }), draw(t, { ...room, tileset: key }))
  }
})

test('every frame is inside its PNG', () => {
  const inside = ([x, y, w, h], sheet, name) => {
    const [width, height] = pngSize(sheet)
    assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height, name)
  }
  for (const [name, { rect, sheet }] of Object.entries(decorArt)) inside(rect, sheet, name)
  for (const x of counterArt.x) inside([x, counterArt.y, 16, 16], 'decor', 'counter')
  inside([0, 0, 80, edgeRows.length * 8], 'edges', 'edges')
})

test('no join gets a border on both sides', () => {
  const grounds = ['water', 'lotus_water', 'deck', 'grass', 'clover', 'sand', 'path', 'cliff', 'marble', 'petals', 'floor', 'wall', 'door', 'roof']
  for (const mood of ['day', 'dusk']) for (const a of grounds) for (const b of grounds) {
    if (a === b) assert.equal(edgeBetween(mood, a, b), null)
    else assert.ok(edgeBetween(mood, a, b) === null || edgeBetween(mood, b, a) === null, `${mood} ${a} ${b}`)
  }
})

test('ground that used to meet in a hard line now has a border', () => {
  for (const [mood, self, neighbor, edge] of [
    ['day', 'clover', 'grass', 'grass_clover'], ['day', 'grass', 'cliff', 'cliff'], ['day', 'floor', 'wall', 'wall'],
    ['dusk', 'marble', 'petals', 'petals'], ['dusk', 'marble', 'grass', 'shade'], ['dusk', 'grass', 'cliff', 'crag'],
  ]) assert.equal(edgeBetween(mood, self, neighbor), edge)
  assert.equal(edgeBetween('day', 'water', ''), null, 'nothing is drawn against open darkness')
})

test('scenery and furniture do not break the ground under them', t => {
  const legend = Object.fromEntries(Object.entries({ ',': 'grass', T: 'tree', f: 'flowers', C: 'counter', r: 'rug', _: 'floor' }).map(([char, name]) => [char, { asset: `tile.${name}` }]))
  assert.deepEqual(edgesIn(draw(t, { tiles: [',T,', 'fCf', ',,,'], legend, outside: 'grass', decor: [] })), [])
  assert.deepEqual(edgesIn(draw(t, { indoor: true, tiles: ['___', 'rC_', '___'], legend, decor: [] })), [])
})

test('a room without a decor list keeps its first pictures, and the same list draws them again', t => {
  const boathouse = legacyDecor(firstRooms.teahouse_interior)
  const named = (list, name) => list.filter(d => d.asset === `decor.${name}`).map(({ x, y, w, h }) => [x, y, w, h])
  assert.deepEqual(named(boathouse, 'rug'), [[3, 4, 8, 3]])
  assert.deepEqual(named(boathouse, 'workbench'), [[2, 1, 3, 2], [9, 1, 3, 2]])
  assert.deepEqual(named(legacyDecor(firstRooms.lotus_village), 'boathouse'), [[5, 3, 7, 4]])
  assert.deepEqual(named(legacyDecor(firstRooms.lotus_village), 'stall'), [[5, 11, 3, 3]])
  for (const [id, room] of Object.entries(firstRooms)) {
    const decor = legacyDecor(room, id)
    assert.equal(new Set(decor.map(d => d.id)).size, decor.length)
    assert.deepEqual(draw(t, room), draw(t, { ...room, decor }), id)
  }
})

test('old pictures get a box the editor accepts wherever the room allows it', () => {
  const room = width => ({ indoor: true, tiles: ['#'.repeat(width), '_'.repeat(width)], legend: { '#': { asset: 'tile.wall' }, _: { asset: 'tile.floor' } } })
  const banner = width => legacyDecor(room(width)).filter(d => d.asset === 'decor.workshop_banner').map(({ x, w }) => [x, w])
  assert.deepEqual([14, 6, 9, 5, 4].map(banner), [[[4, 6]], [[0, 6]], [[0, 9]], [[0, 5]], []])
})

test('an empty decor list draws none of the old pictures, and counters get plain art', t => {
  const room = { ...firstRooms.teahouse_interior, decor: [] }
  const calls = draw(t, room)
  const rects = Object.values(decorArt).map(({ sheet, rect }) => [sheet, ...rect].join())
  assert.ok(!calls.some(call => rects.includes(call.slice(0, 5).join())))
  assert.deepEqual(calls.filter(([sheet]) => sheet === 'decor').map(([, u]) => u), [208, 224, 240, 208, 224, 240])
})

test('a decoration is drawn centered on the bottom of its box, above ground and borders', t => {
  const room = { tiles: Array(5).fill(',,,,,'), legend: { ',': { asset: 'tile.grass' } }, decor: [{ id: 'a', asset: 'decor.barrel', x: 1, y: 1, w: 3, h: 3 }] }
  assert.deepEqual(draw(t, room).at(-1), ['decor', 96, 0, 16, 24, 32, 40, 16, 24])
  assert.throws(() => draw(t, { ...room, decor: [{ ...room.decor[0], asset: 'decor.bogus' }] }), /Missing Lotus decoration: decor.bogus/)
})

test('decorations reach the view and never change walking, tapping or routes', () => {
  const at = { map: 'teahouse_interior', x: 7, y: 9, dir: 'up' }
  const plain = structuredClone(data), dressed = structuredClone(data)
  delete plain.maps[at.map].decor
  dressed.maps[at.map].decor = [{ id: 'test_rug', asset: 'decor.rug', x: 3, y: 4, w: 8, h: 3 }]
  assert.deepEqual(checkData(dressed), [])
  const [a, b] = [plain, dressed].map(data => new Game(data, { state: { ...lotusState(), at } }))
  assert.equal(a.view().map.decor, undefined)
  assert.equal(b.view().map.decor, dressed.maps[at.map].decor)
  assert.deepEqual(a.view().entities, b.view().entities)
  dressed.maps[at.map].tiles.forEach((row, y) => [...row].forEach((_, x) => assert.deepEqual(a.route(x, y), b.route(x, y))))
})

test('data checks catch decorations that share an ID, leave the room or have a bad box', () => {
  const problems = decor => {
    const bad = structuredClone(data)
    bad.maps.harbor_cove.decor = decor
    return checkData(bad).join('\n')
  }
  const rope = { id: 'test_rope', asset: 'decor.rope', x: 1, y: 1, w: 1, h: 1 }
  assert.equal(problems([rope]), '')
  assert.match(problems([rope, rope]), /test_rope: id is used twice/)
  assert.match(problems([{ ...rope, id: 'prop_boat' }]), /prop_boat: id is used twice/)
  assert.match(problems([{ ...rope, x: 25, w: 2 }]), /outside the map/)
  for (const box of [{ x: 1.5 }, { w: 0 }, { h: undefined }]) assert.match(problems([{ ...rope, ...box }]), /invalid box/)
  assert.match(problems([{ ...rope, asset: '' }]), /needs an id and an asset/)
  assert.match(problems({}), /decor must be a list/)
})

test('shipped decorations exist, and anything standing blocks the ground under it', () => {
  for (const [id, map] of Object.entries(data.maps)) for (const d of map.decor ?? []) {
    const art = decorArt[d.asset]
    assert.ok(art, `${id} ${d.id}: ${d.asset}`)
    assert.ok(d.w === art.tiles[0] || art.resize, `${id} ${d.id} keeps its width`)
    assert.ok(d.h === art.tiles[1] || art.resize === 'both', `${id} ${d.id} keeps its height`)
    if (art.flat) continue
    for (let x = d.x; x < d.x + d.w; x++) {
      const tile = map.legend[map.tiles[d.y + d.h - 1][x]]
      if (!art.open?.includes(x - d.x)) assert.ok(tile.solid || tile.asset === 'tile.door', `${id} ${d.id} needs a solid tile at ${x},${d.y + d.h - 1}`)
    }
  }
})
