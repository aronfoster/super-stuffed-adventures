import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { sprite } from '../src/art/lotus/characters.ts'
import { decorArt, legacyDecor } from '../src/art/lotus/kits.ts'
import { addRoom, connectRooms, createDocument, exitSpots, findNotes, findProblems, standingWalkable } from '../tools/editor/document.mjs'
import { groundOf, tilesets, withTileset } from '../tools/editor/tilesets.mjs'
import {
  addDecor, addExit, addObject, autoArrow, blockGround, decorAt, decorGroups, decorLabel, deleteBlocks, leavesBlocked, moveDecorOrder, objectKind, objectsAt, placeDecor, placeObjects, removeDecor, setArrow, setDecorAsset, setDestination, setSolid, SPRITES, travels, tryChange, versionsOf,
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

test('decorations can be added, overlap entities, move, resize per art rules, reorder and delete', () => {
  const all = files()
  all.maps.zz_yard.decor = []
  const groups = decorGroups(all.maps.zz_yard)
  assert.equal(groups[0].id, 'meadow', 'current room kit appears first')
  assert.equal(new Set(groups.flatMap(g => g.assets)).size, Object.keys(decorArt).length, 'every decoration is offered')

  // A rug can sit directly under entities and arrivals without blocking anything.
  const rugId = addDecor(all, 'zz_yard', { asset: 'decor.rug', x: 2, y: 4 })
  assert.match(rugId, /^decor_zz_yard_rug/)
  const rug = all.maps.zz_yard.decor.find(d => d.id === rugId)
  assert.deepEqual(rug, { id: rugId, asset: 'decor.rug', x: 2, y: 4, w: 8, h: 3 })
  assert.equal(decorLabel(rug), 'Compass rug')
  assert.deepEqual(findProblems(all), [])

  // Resize rules: 'both' allows width & height, 'width' allows width only, absent keeps fixed size.
  placeDecor(all, 'zz_yard', rugId, { x: 1, y: 2, w: 5, h: 2 })
  assert.deepEqual([rug.x, rug.y, rug.w, rug.h], [1, 2, 5, 2])
  const benchId = addDecor(all, 'zz_yard', { asset: 'decor.workbench', x: 2, y: 2 })
  placeDecor(all, 'zz_yard', benchId, { w: 5 })
  assert.equal(all.maps.zz_yard.decor.find(d => d.id === benchId).w, 5)
  assert.throws(() => placeDecor(all, 'zz_yard', benchId, { h: 3 }), /height stays 2/)
  const barrelId = addDecor(all, 'zz_yard', { asset: 'decor.barrel', x: 2, y: 2 })
  assert.throws(() => placeDecor(all, 'zz_yard', barrelId, { w: 2 }), /keeps its 1 by 2 size/)
  assert.throws(() => placeDecor(all, 'zz_yard', barrelId, { x: 99 }), /does not fit/)
  assert.throws(() => addDecor(all, 'zz_yard', { asset: 'decor.bogus', x: 1, y: 1 }), /Choose a decoration/)

  // Front-first hit testing and draw-order changes.
  assert.deepEqual(decorAt(all.maps.zz_yard, 2, 3).map(d => d.id), [barrelId, benchId, rugId])
  assert.equal(moveDecorOrder(all, 'zz_yard', barrelId, -1), true)
  assert.deepEqual(decorAt(all.maps.zz_yard, 2, 3).map(d => d.id), [benchId, barrelId, rugId])

  // Changing picture snaps to the new natural size and checks bounds.
  setDecorAsset(all, 'zz_yard', barrelId, 'decor.towel')
  assert.deepEqual(all.maps.zz_yard.decor.find(d => d.id === barrelId), { id: barrelId, asset: 'decor.towel', x: 2, y: 2, w: 1, h: 2 })
  placeDecor(all, 'zz_yard', barrelId, { x: 11, y: 8 })
  assert.throws(() => setDecorAsset(all, 'zz_yard', barrelId, 'decor.rug'), /does not fit/)

  removeDecor(all, 'zz_yard', barrelId)
  assert.equal(all.maps.zz_yard.decor.some(d => d.id === barrelId), false)
  assert.deepEqual(findProblems(all), [])
})

test('adding the first decoration to a legacy room preserves its automatic decorations', () => {
  const all = structuredClone(shipped)
  // The Boathouse as first made, with its rug painted in tiles.
  const { tiles, legend } = JSON.parse(readFileSync('tests/fixtures/lotus-first-rooms.json', 'utf8')).teahouse_interior
  Object.assign(all.maps.teahouse_interior, { tiles, legend })
  delete all.maps.teahouse_interior.decor
  const expectedLegacy = legacyDecor(all.maps.teahouse_interior, 'teahouse_interior')
  assert.ok(expectedLegacy.length > 0)

  // A refused placement must not materialize map.decor.
  assert.throws(() => addDecor(all, 'teahouse_interior', { asset: 'decor.mat', x: 99, y: 1 }), /does not fit/)
  assert.equal(all.maps.teahouse_interior.decor, undefined)

  const id = addDecor(all, 'teahouse_interior', { asset: 'decor.mat', x: 5, y: 7 })
  assert.equal(all.maps.teahouse_interior.decor.length, expectedLegacy.length + 1)
  assert.equal(all.maps.teahouse_interior.decor.some(d => d.asset === 'decor.rug'), true)
  assert.equal(all.maps.teahouse_interior.decor.at(-1).id, id)
  assert.deepEqual(findProblems(all), [])
})

test('an old picture with an unusual box can still be moved, but not resized', () => {
  const all = structuredClone(shipped)
  all.maps.teahouse_interior.decor = [{ id: 'old_banner', asset: 'decor.workshop_banner', x: 0, y: 0, w: 9, h: 1 }]
  placeDecor(all, 'teahouse_interior', 'old_banner', { x: 2 })
  assert.equal(all.maps.teahouse_interior.decor[0].x, 2)
  assert.throws(() => placeDecor(all, 'teahouse_interior', 'old_banner', { w: 8 }), /keeps its 6 by 1 size/)
})

/** A connected new room, made only with what the editor offers. */
function newRoom(files, tileset) {
  const id = addRoom(files, { name: `ZZ ${tileset}`, width: 24, height: 16, tileset, fill: groundOf(tileset) })
  const { x, y } = exitSpots(files, 'sunlit_meadow')[0]
  connectRooms(files, { from: 'sunlit_meadow', x, y, to: id })
  return id
}
const checks = files => [...findProblems(files), ...findNotes(files)]

test('every standing decoration can be made ready to build in every kind of new room', () => {
  for (const tileset of Object.keys(tilesets)) {
    const files = structuredClone(shipped)
    const room = newRoom(files, tileset)
    assert.deepEqual(checks(files), [], tileset)
    const before = structuredClone(files)
    for (const [asset, art] of Object.entries(decorArt)) {
      // The ground differs between tilesets and the decorations do not, so one set tries them all.
      if (art.flat || (tileset !== 'village' && !['decor.bench', 'decor.arch'].includes(asset))) continue
      Object.assign(files, structuredClone(before))
      const id = addDecor(files, room, { asset, x: 3, y: 3 })
      const notes = checks(files)
      assert.equal(notes.length, 1, `${tileset} ${asset}`)
      assert.match(notes[0], /npm test and the build fail until it is blocked.*Block ground under it/)
      blockGround(files, room, id)
      assert.deepEqual(checks(files), [], `${tileset} ${asset}`)
      // Only the base changes, and only whether it blocks.
      const map = files.maps[room], old = before.maps[room]
      map.tiles.forEach((row, y) => [...row].forEach((char, x) => {
        const base = y === 3 + art.tiles[1] - 1 && x >= 3 && x < 3 + art.tiles[0] && !art.open?.includes(x - 3)
        assert.equal(map.legend[char].asset, old.legend[old.tiles[y][x]].asset)
        assert.equal(!!map.legend[char].solid, base, `${tileset} ${asset} ${x},${y}`)
      }))
    }
  }
})

test('blocked ground reuses a solid letter, and otherwise takes a free one that is not in use', () => {
  const files = structuredClone(shipped)
  const village = files.maps.lotus_village
  const letters = Object.keys(village.legend)
  blockGround(files, 'lotus_village', addDecor(files, 'lotus_village', { asset: 'decor.crate', x: 8, y: 14 }))
  assert.equal(village.tiles[14][8], 'G')
  assert.deepEqual(Object.keys(village.legend), letters)

  // An imported room with its own letters, where G already means something else.
  const room = newRoom(files, 'village')
  const map = files.maps[room]
  map.legend = { ...map.legend, G: { asset: 'tile.water', solid: true }, '~': { asset: 'tile.sand', rate: 0.5, label: 'mine' } }
  map.tiles[5] = map.tiles[5].slice(0, 3) + '~' + map.tiles[5].slice(4)
  const bench = addDecor(files, room, { asset: 'decor.bench', x: 3, y: 5 })
  blockGround(files, room, bench)
  const [sand, grass] = map.tiles[5].slice(3, 5)
  assert.deepEqual(map.legend[sand], { asset: 'tile.sand', label: 'mine', solid: true })
  assert.deepEqual(map.legend[grass], { asset: 'tile.grass', solid: true })
  assert.deepEqual(map.legend.G, { asset: 'tile.water', solid: true })
  assert.deepEqual(map.legend['~'], { asset: 'tile.sand', rate: 0.5, label: 'mine' })
  assert.equal(new Set(['G', 'S', sand, grass]).size, 3, 'sand gets S, grass gets a spare')
  // Other tilesets keep the blocked ground.
  const switched = withTileset(withTileset(map, 'ruins'), 'village')
  assert.deepEqual(switched.tiles, map.tiles)
  assert.deepEqual([switched.legend[sand], switched.legend[grass]], [map.legend[sand], map.legend[grass]])
})

test('blocking ground works in an old room, and refuses to seal anything off', () => {
  const files = structuredClone(shipped)
  const old = JSON.parse(readFileSync('tests/fixtures/lotus-first-rooms.json', 'utf8')).lotus_village
  Object.assign(files.maps.lotus_village, old, { tileset: 'lotus_village' })
  delete files.maps.lotus_village.decor
  const crate = addDecor(files, 'lotus_village', { asset: 'decor.crate', x: 8, y: 14 })
  blockGround(files, 'lotus_village', crate)
  assert.deepEqual(standingWalkable(files.maps.lotus_village, files.maps.lotus_village.decor.find(d => d.id === crate)), [])
  assert.equal(files.maps.lotus_village.tileset, 'lotus_village')

  // Two benches that share a tile can each be finished in turn.
  const shared = structuredClone(shipped)
  const benches = [8, 9].map(x => addDecor(shared, 'lotus_village', { asset: 'decor.bench', x, y: 14 }))
  for (const bench of benches) blockGround(shared, 'lotus_village', bench)
  assert.deepEqual(checks(shared), [])

  // The pond chest is only reached by its two-tile bridge.
  const now = structuredClone(shipped)
  const [first, second] = [20, 21].map(x => addDecor(now, 'lotus_village', { asset: 'decor.crate', x, y: 6 }))
  blockGround(now, 'lotus_village', first)
  assert.throws(() => blockGround(now, 'lotus_village', second), /cause a problem.*nobody can walk to/)
})

test('blocking ground never seals off open ground, and leaves islands and story gates as they are', () => {
  const block = (files, room, spot) => blockGround(files, room, addDecor(files, room, { asset: 'decor.crate', ...spot }))
  // Honeyblossom Village, between the barrel and the lamp: nothing but open ground would be cut off.
  const files = structuredClone(shipped)
  assert.throws(() => block(files, 'lotus_village', { x: 4, y: 4 }), /would cut off the open ground at column \d+, row \d+/)
  // Signal Hill is split by its gate until late in the story. Both sides can still be built on.
  for (const y of [5, 17]) block(files, 'lotus_grove', { x: 10, y })

  const fresh = structuredClone(shipped)
  const room = newRoom(fresh, 'village')
  const { tiles } = fresh.maps[room]
  const paint = (x, y, text) => { tiles[y] = tiles[y].slice(0, x) + text + tiles[y].slice(x + text.length) }
  // An island that was there before does not get in the way, on it or off it.
  for (const [i, row] of ['wwwww', 'w,,,w', 'wwwww'].entries()) paint(8, 7 + i, row)
  block(fresh, room, { x: 9, y: 8 })
  block(fresh, room, { x: 4, y: 11 })
  // A nook whose only way in is one tile wide.
  for (const [i, row] of ['www', 'w,w', 'w,w'].entries()) paint(16, 7 + i, row)
  assert.throws(() => block(fresh, room, { x: 17, y: 9 }), /cut off the open ground at column 17, row 8/)
  block(fresh, room, { x: 17, y: 8 })
})

test('blocking ground is one undo step, and moving away tells when it is left behind', () => {
  const doc = createDocument(Object.fromEntries(Object.entries(shipped).map(([name, value]) => [name, JSON.stringify(value)])))
  let room, id
  doc.edit('New room', files => { room = newRoom(files, 'village'); id = addDecor(files, room, { asset: 'decor.bench', x: 4, y: 4 }) })
  const before = structuredClone(doc.live)
  doc.edit('Block ground', files => blockGround(files, room, id))
  const map = () => doc.live.maps[room]
  const bench = { ...map().decor[0] }
  assert.equal(leavesBlocked(map(), bench), false)
  assert.equal(leavesBlocked(map(), bench, true), true)
  doc.undo()
  assert.deepEqual(doc.live, before)
  doc.redo()
  doc.edit('Move decoration', files => placeDecor(files, room, id, { x: 10 }))
  assert.equal(leavesBlocked(map(), bench), true)
  assert.equal(findNotes(doc.live).length, 1, 'the new place needs blocking too')
})
