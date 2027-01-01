import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { sprite } from '../src/art/lotus/characters.ts'
import { findProblems } from '../tools/editor/document.mjs'
import {
  addExit, addObject, autoArrow, deleteBlocks, objectKind, objectsAt, placeObjects, setArrow, setDestination, setSolid, SPRITES, travels, tryChange, versionsOf,
} from '../tools/editor/objects.mjs'

const shipped = Object.fromEntries(['maps', 'story'].map(name => [name, JSON.parse(readFileSync(`src/data/${name}.json`, 'utf8'))]))
const say = text => [{ steps: [{ t: 'say', text }] }]
const exit = (id, x, y, map, to) => ({ id, x, y, w: 1, h: 1, solid: false, touch: [{ steps: [{ t: 'flag', flag: 'zz_left' }, { t: 'travel', to: { map, ...to } }] }] })

/** The shipped game plus two rooms joined to its first one. The story itself may change. */
function files() {
  const { maps, story } = structuredClone(shipped)
  const legend = { ',': { asset: 'tile.grass' }, w: { asset: 'tile.water', solid: true } }
  const yard = {
    name: 'Zz Yard', legend, tiles: ['wwwwwwwwwwww', ...Array(8).fill('w,,,,,,,,,,w'), 'wwwwwwwwwwww'],
    entities: [
      exit('exit_zz_yard_shed', 1, 1, 'zz_shed', { x: 5, y: 5, dir: 'down' }),
      { id: 'zz_swings', name: 'Swings', x: 4, y: 4, w: 3, h: 1, asset: 'prop.swings_broken', when: { notFlags: ['zz_fixed'] }, use: [{ steps: [{ t: 'flag', flag: 'zz_fixed' }] }] },
      { id: 'zz_swings_ready', name: 'Swings', x: 4, y: 4, w: 3, h: 1, asset: 'prop.swings_repaired', when: { flags: ['zz_fixed'] }, use: say('Good as new.') },
      { id: 'zz_sign', name: 'Yard Sign', x: 9, y: 7, asset: 'prop.sign', use: say('Keep off the grass.') },
    ],
  }
  maps.zz_yard = yard
  maps.zz_shed = { name: 'Zz Shed', indoor: true, legend, tiles: Array(8).fill(',,,,,,,,'), entities: [exit('exit_zz_shed_yard', 0, 0, 'zz_yard', { x: 2, y: 1, dir: 'down' })] }
  return { maps, story }
}
const find = (files, room, id) => files.maps[room].entities.find(e => e.id === id)

test('every picture on offer exists, and every shipped object is recognised', () => {
  for (const asset of Object.values(SPRITES).flat()) assert.doesNotThrow(() => sprite(asset), asset)
  for (const map of Object.values(shipped.maps)) {
    for (const e of map.entities) {
      const kind = objectKind(e)
      if (e.id.startsWith('npc_')) assert.equal(kind, 'character', e.id)
      if (e.id.startsWith('exit_')) assert.equal(kind, 'exit', e.id)
      if (e.chest) assert.equal(kind, 'chest', e.id)
      assert.deepEqual(versionsOf(map, e).includes(e), true)
    }
  }
})

test('a tap finds overlapping versions first, then whoever is drawn over the tile', () => {
  const { maps } = files()
  assert.deepEqual(objectsAt(maps.zz_yard, 6, 4).map(e => e.id), ['zz_swings', 'zz_swings_ready'])
  assert.deepEqual(objectsAt(maps.zz_yard, 9, 6).map(e => e.id), ['zz_sign'])
  assert.deepEqual(objectsAt(maps.zz_yard, 2, 7), [])

  // Art this game does not have, as in an imported file, has no overhang but can still be chosen.
  const yard = structuredClone(maps.zz_yard)
  yard.entities.push({ id: 'zz_unknown', name: 'Unknown', x: 2, y: 9, asset: 'prop.from_another_game' })
  assert.deepEqual(objectsAt(yard, 2, 9).map(e => e.id), ['zz_unknown'])
  assert.deepEqual(objectsAt(yard, 2, 8), [])
  assert.deepEqual(objectsAt(yard, 9, 6).map(e => e.id), ['zz_sign'], 'pictures of other objects still work')
})

test('added objects get new permanent IDs and working data', () => {
  const all = files()
  const before = findProblems(all)
  const add = (kind, asset, x, rest) => addObject(all, 'zz_yard', { kind, asset, name: 'Zz Helper', x, y: 7, ...rest })
  const first = add('character', 'pebble', 2, { text: 'Hello!' })
  const second = add('character', 'npc.cap', 4, { text: 'Hi!' })
  const chest = add('chest', 'chest.closed', 6)
  const prop = add('prop', 'prop.sign', 7)
  assert.equal(new Set([first, second, chest, prop]).size, 4)
  assert.deepEqual(find(all, 'zz_yard', first).use, [{ steps: [{ t: 'say', who: 'pebble', text: 'Hello!' }] }])
  assert.deepEqual(find(all, 'zz_yard', second).use, [{ steps: [{ t: 'say', text: 'Hi!' }] }])
  assert.equal(find(all, 'zz_yard', chest).chest.opened, 'chest.open')
  assert.equal(find(all, 'zz_yard', prop).use, undefined)
  assert.deepEqual(findProblems(all), before)

  const json = JSON.stringify(all)
  assert.throws(() => add('prop', 'prop.sign', 9), /Yard Sign is already there/)
  assert.throws(() => add('prop', 'prop.sign', 40), /does not fit/)
  assert.throws(() => add('prop', 'prop.sign', 1.5), /whole numbers/)
  assert.throws(() => add('prop', 'prop.missing', 8), /Choose a picture/)
  assert.throws(() => add('prop', 'prop.sign', 8, { name: '  ' }), /name of 1 to 18/)
  assert.throws(() => add('character', 'pebble', 8, { text: 'x'.repeat(141) }), /up to 140/)
  assert.throws(() => addObject(all, 'zz_yard', { kind: 'prop', asset: 'prop.sign', name: 'Post', x: 2, y: 1 }), /Baba arrives/)
  assert.equal(JSON.stringify(all), json)
})

test('versions move together with their conditions, size and scripts', () => {
  const all = files()
  const [broken, ready] = ['zz_swings', 'zz_swings_ready'].map(id => structuredClone(find(all, 'zz_yard', id)))
  placeObjects(all, 'zz_yard', 'zz_swings', { x: 6, y: 5 })
  assert.deepEqual(find(all, 'zz_yard', 'zz_swings'), { ...broken, x: 6, y: 5 })
  assert.deepEqual(find(all, 'zz_yard', 'zz_swings_ready'), { ...ready, x: 6, y: 5 })
  placeObjects(all, 'zz_yard', 'zz_swings', { x: 2, y: 5 }, false)
  assert.equal(find(all, 'zz_yard', 'zz_swings_ready').x, 6)

  const json = JSON.stringify(all)
  assert.throws(() => placeObjects(all, 'zz_yard', 'zz_swings', { x: 10, y: 5 }), /does not fit/)
  assert.throws(() => placeObjects(all, 'zz_yard', 'zz_swings', { x: 7, y: 7 }), /Yard Sign is already there/)
  assert.throws(() => placeObjects(all, 'zz_yard', 'zz_swings', { x: 2, y: NaN }), /whole numbers/)
  assert.throws(() => placeObjects(all, 'zz_yard', 'exit_zz_yard_shed', { x: 0, y: 0 }), /ground that Baba can walk on/)
  assert.equal(JSON.stringify(all), json)
  all.maps.zz_yard.tiles[5] = 'w,,,,?,,,,,w'
  assert.throws(() => placeObjects(all, 'zz_yard', 'exit_zz_yard_shed', { x: 5, y: 5 }), /ground that Baba can walk on/)
})

test('a new exit works both ways, and only its travel step changes later', () => {
  const all = files()
  const before = findProblems(all)
  const id = addExit(all, 'zz_yard', { to: 'zz_shed', back: true, x: 9, y: 4 })
  assert.match(id, /^exit_/)
  const back = all.maps.zz_shed.entities.at(-1)
  assert.equal(travels(back.touch)[0].map, 'zz_yard')
  assert.deepEqual(findProblems(all), before)
  assert.throws(() => addExit(all, 'zz_yard', { to: 'zz_yard', x: 3, y: 7 }), /another room/)
  assert.throws(() => addExit(all, 'zz_yard', { to: 'zz_shed', x: 2, y: 1 }), /Baba arrives/)

  setDestination(all, 'zz_yard', 'exit_zz_yard_shed', { x: 3, y: 2, dir: '' })
  assert.deepEqual(find(all, 'zz_yard', 'exit_zz_yard_shed').touch[0].steps,
    [{ t: 'flag', flag: 'zz_left' }, { t: 'travel', to: { map: 'zz_shed', x: 3, y: 2 } }])
  assert.throws(() => setDestination(all, 'zz_yard', 'exit_zz_yard_shed', { x: 99 }), /cannot stand there/)
})

test('a one-way exit can arrive in a tight room, and two-way exits still need a return door', () => {
  const all = files()
  const legend = all.maps.zz_shed.legend
  all.maps.zz_nook = {
    name: 'Zz Nook', indoor: true, legend,
    tiles: ['wwwwwwww', 'wwwwwwww', 'wwwwwwww', 'www,wwww', 'wwwwwwww', 'wwwwwwww', 'wwwwwwww', 'wwwwwwww'],
    entities: [],
  }
  const paint = (x, y, char) => {
    const row = all.maps.zz_yard.tiles[y]
    all.maps.zz_yard.tiles[y] = row.slice(0, x) + char + row.slice(x + 1)
  }
  for (const [x, y] of [[8, 4], [10, 4], [9, 3], [9, 5]]) paint(x, y, 'w')

  const json = JSON.stringify(all)
  assert.throws(() => addExit(all, 'zz_yard', { to: 'zz_nook', back: true, x: 3, y: 7 }), /no free ground to arrive/)
  assert.throws(() => addExit(all, 'zz_yard', { to: 'zz_shed', back: true, x: 9, y: 4 }), /open ground beside it/)
  assert.equal(JSON.stringify(all), json)

  const id = addExit(all, 'zz_yard', { to: 'zz_nook', back: false, x: 9, y: 4 })
  const to = travels(find(all, 'zz_yard', id).touch)[0]
  assert.deepEqual([to.map, to.x, to.y], ['zz_nook', 3, 3])
  assert.ok(['up', 'down', 'left', 'right'].includes(to.dir))
  assert.equal(all.maps.zz_nook.entities.length, 0)
  assert.throws(() => addExit(all, 'zz_yard', { to: 'zz_nook', back: false, x: 0, y: 0 }), /ground that Baba can walk on/)

  setDestination(all, 'zz_yard', 'exit_zz_yard_shed', { map: 'zz_nook' })
  assert.deepEqual(travels(find(all, 'zz_yard', 'exit_zz_yard_shed').touch)[0], { map: 'zz_nook', x: 3, y: 3, dir: to.dir })
  setDestination(all, 'zz_yard', 'exit_zz_yard_shed', { map: 'zz_shed', x: 4, y: 4, dir: 'left' })
  assert.deepEqual(travels(find(all, 'zz_yard', 'exit_zz_yard_shed').touch)[0], { map: 'zz_shed', x: 4, y: 4, dir: 'left' })
  all.maps.zz_nook.entities.push({ id: 'zz_trigger', x: 3, y: 3, solid: false })
  assert.throws(() => addExit(all, 'zz_yard', { to: 'zz_nook', back: false, x: 3, y: 7 }), /no free ground to arrive/)
  assert.throws(() => setDestination(all, 'zz_yard', 'exit_zz_yard_shed', { map: 'zz_nook', x: 3, y: 3 }), /cannot stand there/)
  all.maps.zz_nook.entities.pop()
  all.maps.zz_nook.tiles[3] = 'wwwwwwww'
  assert.throws(() => setDestination(all, 'zz_yard', 'exit_zz_yard_shed', { map: 'zz_nook' }), /no free ground to arrive/)
})

test('an exit arrow is separate from its destination, and Auto removes it', () => {
  const all = files()
  const way = find(all, 'zz_yard', 'exit_zz_yard_shed')
  const original = structuredClone(way)
  setArrow(way, 'left')
  assert.deepEqual(way, { ...original, arrow: 'left' })
  setArrow(way, 'auto')
  assert.deepEqual(way, original)
  assert.deepEqual([[0, 4], [11, 4], [5, 9], [5, 0]].map(([x, y]) => autoArrow(all.maps.zz_yard, { x, y })), ['left', 'right', 'down', 'up'])
})

test('blocking is stored only when it differs from the usual', () => {
  const all = files()
  const sign = find(all, 'zz_yard', 'zz_sign')
  const original = structuredClone(sign)
  setSolid(all, 'zz_yard', 'zz_sign', false)
  assert.equal(sign.solid, false)
  setSolid(all, 'zz_yard', 'zz_sign', true)
  assert.deepEqual(sign, original)
})

test('objects the story needs cannot be deleted, and others can', () => {
  const all = files()
  assert.deepEqual(deleteBlocks(all, 'zz_yard', 'zz_sign'), [])
  assert.deepEqual(deleteBlocks(all, 'zz_yard', 'zz_swings_ready'), [])
  assert.match(deleteBlocks(all, 'zz_yard', 'zz_swings').join(), /Zz Fixed/)

  const start = JSON.parse(readFileSync('src/data/world.json', 'utf8')).start.at.map
  all.maps[start].entities.push(exit('exit_zz_in', 0, 0, 'zz_yard', { x: 5, y: 6 }))
  assert.match(deleteBlocks(all, start, 'exit_zz_in').join(), /only way into Zz Yard/)

  // Quest goals and the only source of something a goal asks for, whatever the story is today.
  const goals = Object.values(shipped.story.quests).flatMap(quest => quest.stages.map(stage => stage.goal))
  const rooms = Object.entries(shipped.maps)
  for (const { entity } of goals.filter(goal => goal.entity)) {
    const [room] = rooms.find(([, map]) => map.entities.some(e => e.id === entity))
    assert.match(deleteBlocks(shipped, room, entity).join(), /quest needs it/, entity)
  }
  for (const map of Object.values(all.maps)) for (const e of map.entities) if (e.chest) e.chest.items = {}
  const { items, shops } = JSON.parse(readFileSync('src/data/items.json', 'utf8'))
  const elsewhere = JSON.stringify([all, shops])
  const item = Object.keys(items).find(id => !elsewhere.includes(`"${id}"`))
  all.story.quests.zz = { name: 'Zz', description: 'Zz', stages: [{ text: 'Find it', goal: { kind: 'find', item } }] }
  const id = addObject(all, 'zz_yard', { kind: 'chest', asset: 'chest.closed', name: 'Last Chest', x: 3, y: 7 })
  find(all, 'zz_yard', id).chest.items = { [item]: 1 }
  assert.match(tryChange(all, copy => { find(copy, 'zz_yard', id).chest.items = {} }).join(), /nothing else gives it/)
})
