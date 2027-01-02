import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Game } from '../src/engine/index.ts'
import { kits, oldKits } from '../src/art/lotus/kits.ts'
import { findRoute } from '../src/engine/route.ts'
import { addRoom, connectRooms, createDocument, exitSpots, findNotes, findProblems, gameData, limits, playtestState, readFile, resizeRoom, standingWalkable } from '../tools/editor/document.mjs'
import { patchJson } from '../tools/editor/json.mjs'
import { legendOf, paletteOf, tilesetOf, tilesets, withOutside, withTileset } from '../tools/editor/tilesets.mjs'
import { withTestField } from './helpers/editor.mjs'

const texts = Object.fromEntries(['maps', 'story'].map(name => [name, readFileSync(`src/data/${name}.json`, 'utf8')]))
const open = () => createDocument(texts)
/** One file as if somebody else had edited it. These tests must outlive changes to the story and rooms. */
const edited = (name, change) => {
  const value = JSON.parse(texts[name])
  change(value)
  return patchJson(texts[name], value)
}
const lines = text => text.split('\n')
/** Lines of `after` that were not in `before`. */
const added = (before, after) => lines(after).filter(line => !lines(before).includes(line))
const roomWith = (files, extra) => addRoom(files, { name: 'Zz Test Room', width: 24, height: 14, tileset: 'meadow', fill: ',', ...extra })

test('saving without changes reproduces both files exactly', () => {
  const doc = open()
  assert.deepEqual(doc.dirty(), [])
  for (const name of ['maps', 'story']) assert.equal(doc.serialize(name).text, texts[name])
})

test('a tile and a line of dialogue each change one line', () => {
  const doc = open()
  doc.edit('Paint', ({ maps }) => { maps.sunlit_meadow.tiles[3] = 'Z' + maps.sunlit_meadow.tiles[3].slice(1) })
  doc.edit('Say', ({ story }) => { story.scenes.dont_wake_the_dragon[3].text = 'A “quiet” roar\nwith \\ two lines' })
  for (const name of ['maps', 'story']) {
    const { text } = doc.serialize(name)
    assert.equal(lines(text).length, lines(texts[name]).length)
    assert.equal(lines(text).filter((line, i) => line !== lines(texts[name])[i]).length, 1)
    assert.deepEqual(JSON.parse(text), doc.live[name])
  }
})

test('changing any one line of dialogue or room name changes one line of the file', () => {
  const fields = []
  const find = value => {
    if (typeof value !== 'object' || value === null) return
    for (const key of ['text', 'name']) if (typeof value[key] === 'string') fields.push([value, key])
    Object.values(value).forEach(find)
  }
  for (const name of ['maps', 'story']) {
    const value = JSON.parse(texts[name])
    const before = lines(texts[name])
    fields.length = 0
    find(value)
    for (const [owner, key] of fields) {
      const old = owner[key]
      owner[key] = 'Changed'
      const after = lines(patchJson(texts[name], value))
      assert.equal(after.length, before.length, old)
      assert.equal(after.filter((line, i) => line !== before[i]).length, 1, old)
      owner[key] = old
    }
  }
})

test('adding, moving and removing steps leaves the other lines alone', () => {
  const edit = change => {
    const story = JSON.parse(texts.story)
    change(story.scenes.dont_wake_the_dragon)
    const text = patchJson(texts.story, story)
    assert.deepEqual(JSON.parse(text), story)
    return text
  }
  const line = { t: 'say', who: 'baba', text: 'Again!' }
  assert.deepEqual(added(texts.story, edit(steps => steps.splice(2, 0, line))),
    ['      { "t": "say", "who": "baba", "text": "Again!" },'])
  assert.deepEqual(added(texts.story, edit(steps => steps.splice(4, 1))), [])
  assert.deepEqual(added(texts.story, edit(steps => steps.splice(1, 0, ...steps.splice(4, 1)))), [])
})

test('patching survives awkward text, type changes and Windows line endings', () => {
  const source = '{\r\n  "a": [1, 2, {"b": "]}\\"," }],\r\n  "c": {}\r\n}\r\n'
  const value = { a: [2, { b: 'x' }, null], c: { d: [] }, e: 'new' }
  const text = patchJson(source, value)
  assert.deepEqual(JSON.parse(text), value)
  assert.ok(!/[^\r]\n/.test(text) && text.endsWith('}\r\n'))
  assert.equal(patchJson(source, JSON.parse(source)), source)
})

test('undo and redo restore data, clear the unsaved mark and survive a failed edit', () => {
  const doc = open()
  const rename = name => doc.edit(name, ({ maps }) => { maps.sunlit_meadow.name = name }, { roomId: 'sunlit_meadow' })
  assert.equal(doc.edit('Nothing', () => {}), false)
  rename('One')
  rename('Two')
  assert.deepEqual(doc.dirty(), ['maps'])
  assert.throws(() => doc.edit('Broken', ({ maps }) => { maps.sunlit_meadow.name = 'Bad'; throw new Error('no') }))
  assert.equal(doc.live.maps.sunlit_meadow.name, 'Two')
  assert.equal(doc.undo().roomId, 'sunlit_meadow')
  assert.equal(doc.live.maps.sunlit_meadow.name, 'One')
  doc.redo()
  assert.equal(doc.live.maps.sunlit_meadow.name, 'Two')
  doc.undo()
  doc.undo()
  assert.deepEqual(doc.dirty(), [])
  assert.equal(doc.undo(), null)
})

test('newer files from disk keep replaced edits one undo away, without reviving old files', () => {
  const doc = open()
  doc.edit('Rename', ({ maps }) => { maps.sunlit_meadow.name = 'Mine' })
  const story = edited('story', ({ quests }) => { quests.lotus_island.name = 'Theirs' })
  doc.adopt({ story })
  assert.deepEqual(doc.dirty(), ['maps'])
  assert.equal(doc.live.maps.sunlit_meadow.name, 'Mine')
  assert.equal(doc.undo(), null, 'older history would have put the old story back')

  doc.adopt({ maps: edited('maps', ({ sunlit_meadow }) => { sunlit_meadow.name = 'Theirs' }) })
  assert.equal(doc.live.maps.sunlit_meadow.name, 'Theirs')
  assert.deepEqual(doc.dirty(), [])
  doc.undo()
  assert.equal(doc.live.maps.sunlit_meadow.name, 'Mine')
  assert.equal(doc.live.story.quests.lotus_island.name, 'Theirs')
  assert.deepEqual(doc.dirty(), ['maps'])
})

test('files are recognised by their contents', () => {
  assert.equal(readFile(texts.maps).name, 'maps')
  assert.equal(readFile(texts.story).name, 'story')
  for (const bad of ['', '[]', '{}', 'null', '{"quests":{}}', '{"a":{"name":"x","tiles":[],"legend":{},"entities":[]}}']) {
    assert.throws(() => readFile(bad))
  }
})

test('the shipped game has no problems, and blocking paths or breaking references are reported', () => {
  const files = open().live
  assert.deepEqual(findProblems(files), [])
  const walled = structuredClone(files)
  const { tiles, entities } = walled.maps.sunlit_meadow
  const dragon = entities.find(e => e.id === 'npc_green_dragon')
  walled.maps.sunlit_meadow.tiles = tiles.map((row, y) => [...row].map((char, x) =>
    Math.max(Math.abs(x - dragon.x), Math.abs(y - dragon.y)) < 2 ? 'T' : char).join(''))
  assert.ok(findProblems(walled).some(text => text.includes('map sunlit_meadow entity npc_green_dragon: nobody can walk to')))
  const broken = structuredClone(files)
  broken.story.scenes.practice.push({ t: 'say', who: 'nobody', text: 'Hi' })
  assert.ok(findProblems(broken).some(text => text.includes('"nobody"')))
  broken.maps.sunlit_meadow.entities[0].use = [null]
  assert.ok(findProblems(broken).some(text => text.startsWith('The data could not be checked')))
})

/** A new room of open grass, joined to the meadow. */
function joinedRoom() {
  const files = open().live
  const { x, y } = exitSpots(files, 'sunlit_meadow')[0]
  roomWith(files, { from: 'sunlit_meadow', x, y })
  const room = files.maps.room_zz_test_room
  const paint = (x, y, char) => { room.tiles[y] = room.tiles[y].slice(0, x) + char + room.tiles[y].slice(x + 1) }
  return { files, room, paint }
}

test('people, chests and signs need an open side, because the engine does not reach round corners', () => {
  const use = [{ steps: [] }]
  for (const extra of [{ use }, { chest: { gold: 1, opened: 'chest.open' } }, { use, w: 2, h: 2 }]) {
    const { files, room, paint } = joinedRoom()
    const { w = 1, h = 1 } = extra
    room.entities.push({ id: 'zz_thing', name: 'Thing', x: 5, y: 5, asset: 'prop.sign', ...extra })
    const blocked = () => findProblems(files).some(text => text.includes('zz_thing: nobody can walk to "Thing"'))
    for (let i = 0; i < w; i++) for (const y of [4, 5 + h]) paint(5 + i, y, 'T')
    for (let i = 0; i < h; i++) for (const x of [4, 5 + w]) paint(x, 5 + i, 'T')
    assert.ok(blocked(), 'only the corners are open')
    paint(5 + w, 4 + h, ',')
    assert.ok(!blocked(), 'the last tile of one side is open')
  }
})

test('a wide exit works from any tile, but the project tests need its first one', () => {
  const { files, room, paint } = joinedRoom()
  const { touch } = room.entities.at(-1)
  room.entities.push({ id: 'exit_zz', x: 3, y: 3, h: 3, solid: false, touch })
  const found = check => check(files).filter(text => text.includes('exit_zz'))
  assert.deepEqual([found(findProblems), found(findNotes)], [[], []])
  paint(3, 3, 'T')
  assert.deepEqual(found(findProblems), [])
  assert.deepEqual(found(findNotes), ['map room_zz_test_room entity exit_zz: this exit still works, but npm test needs its first tile open (column 3, row 3)'])
  paint(3, 4, 'T')
  paint(3, 5, 'T')
  assert.equal(found(findProblems).length, 1, 'standing beside an exit is not enough')
  assert.deepEqual(found(findNotes), [], 'a blocked exit is reported once')
})

test('an exit is somewhere to go, not a way past or a place to stand and talk', () => {
  // A wall with one gap. Everyone arrives on its right.
  const setUp = (at, change) => {
    const { files, room, paint } = joinedRoom()
    const { touch } = structuredClone(room.entities.at(-1))
    for (let y = 0; y < room.tiles.length; y++) if (y !== 5) paint(4, y, 'T')
    const exit = { id: 'exit_zz', x: 4, y: 5, solid: false, touch }
    room.entities.push(exit, { id: 'zz_thing', name: 'Thing', ...at, asset: 'prop.sign', use: [{ steps: [] }] })
    change?.({ files, room, paint, exit })
    const found = findProblems(files).filter(text => text.includes('_zz:') || text.includes('zz_thing:'))
    const data = gameData(files)
    return { found, walks: !!findRoute(data, playtestState(data, 'room_zz_test_room'), at.x, at.y, 'shortest') }
  }
  const problem = 'map room_zz_test_room entity zz_thing: nobody can walk to "Thing" without leaving through an exit'
  const beyond = { x: 1, y: 5 }
  assert.deepEqual(setUp(beyond), { found: [problem], walks: false }, 'past the exit')
  assert.deepEqual(setUp({ x: 3, y: 5 }), { found: [problem], walks: false }, 'beside the exit only')
  assert.deepEqual(setUp(beyond, ({ paint }) => paint(4, 9, ',')), { found: [], walks: true }, 'a second gap')
  assert.deepEqual(setUp(beyond, ({ room, paint, exit }) => {
    // The engine lets a diagonal step pass between two exits.
    paint(4, 6, ',')
    for (let y = 0; y < room.tiles.length; y++) if (y !== 5 && y !== 6) paint(5, y, 'T')
    room.entities.push({ ...exit, id: 'exit_zz_2', x: 5, y: 6 })
  }), { found: [], walks: true }, 'between two exits')

  // Story gates may open, and someone who lands on an exit can walk off either side.
  assert.deepEqual(setUp(beyond, ({ exit }) => { exit.when = { flags: ['met_nori'] } }).found, [])
  assert.deepEqual(setUp(beyond, ({ exit }) => { exit.touch[0].when = { flags: ['met_nori'] } }).found, [])
  assert.deepEqual(setUp(beyond, ({ files, exit }) => {
    const way = files.maps.sunlit_meadow.entities.at(-1)
    files.maps.sunlit_meadow.entities.push({ ...way, id: 'exit_zz_way', touch: [{ steps: [{ t: 'travel', to: { map: 'room_zz_test_room', x: exit.x, y: exit.y } }] }] })
  }).found, [])
})

test('a wide exit whose first tile is reached along the exit itself passes the project tests', () => {
  const { files, room, paint } = joinedRoom()
  room.entities.push({ id: 'exit_zz', x: 3, y: 3, w: 2, solid: false, touch: room.entities.at(-1).touch })
  for (const [x, y] of [[3, 2], [2, 3], [3, 4], [4, 2]]) paint(x, y, 'T')
  assert.deepEqual([...findProblems(files), ...findNotes(files)], [])
})

test('text the project tests would refuse is noted', () => {
  const files = open().live
  assert.deepEqual(findNotes(files), [])
  files.story.scenes.test = [
    { t: 'choice', text: 'x'.repeat(141), options: [{ text: '', steps: [{ t: 'say', text: 'A — B' }] }, { text: 'Fine', steps: [] }] },
  ]
  assert.equal(findNotes(files).length, 3)

  const note = text => {
    files.story.scenes.test = [{ t: 'if', when: {}, then: [{ t: 'card', card: { kind: 'note', text } }] }]
    return findNotes(files)
  }
  assert.deepEqual(note('x'.repeat(140)), [])
  for (const [text, reason] of [['x'.repeat(141), 'limit 140'], ['  ', 'empty'], [undefined, 'empty'], ['Two\nlines', 'one line'], ['A — B', 'long dashes']]) {
    const found = note(text)
    assert.equal(found.length, 1, `${text}`)
    assert.ok(found[0].startsWith('scene test') && found[0].includes(reason), found[0])
  }
  files.story.scenes.test = [{ t: 'card', card: { kind: 'found', items: {}, gold: 1 } }]
  assert.deepEqual(findNotes(files), [], 'only note cards have text')
})

test('a playtest starts on open ground in every room, after the opening', () => {
  const data = gameData(open().live)
  for (const id of Object.keys(data.maps)) {
    const game = new Game(data, { state: playtestState(data, id) })
    assert.equal(game.view().mode, 'explore')
    assert.equal(game.view().map.id, id)
    assert.ok(game.view().quests.length)
    const { x, y } = game.state.at
    assert.ok([[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => game.route(x + dx, y + dy)?.steps.length), `${id} ${x},${y}`)
  }
  data.maps.sunlit_meadow.tiles = data.maps.sunlit_meadow.tiles.map(row => 'T'.repeat(row.length))
  assert.throws(() => playtestState(data, 'sunlit_meadow'), /open ground/)
})

test('a new room is empty, valid, playable and only adds lines', () => {
  const doc = open()
  let id
  doc.edit('New room', files => { id = roomWith(files) })
  assert.equal(id, 'room_zz_test_room')
  assert.deepEqual(doc.live.maps[id].decor, [])
  assert.deepEqual(doc.live.maps[id].entities, [])
  assert.equal(doc.live.maps[id].wild, undefined)
  assert.deepEqual(findProblems(doc.live), [])
  const { text } = doc.serialize('maps')
  assert.ok(text.startsWith(texts.maps.slice(0, texts.maps.lastIndexOf('\n  }'))))
  assert.ok(text.includes(`      "${','.repeat(24)}",\n`))
  assert.equal(createDocument({ ...texts, maps: text }).serialize('maps').text, text)

  doc.edit('Another', files => { assert.equal(roomWith(files), 'room_zz_test_room_2') })
  const data = gameData(doc.live)
  assert.deepEqual(findProblems(doc.live), [])
  assert.deepEqual(findNotes(doc.live), ['map room_zz_test_room: no exit leads here yet. Use Connect room', 'map room_zz_test_room_2: no exit leads here yet. Use Connect room'])
  const game = new Game(data, { state: playtestState(data, 'room_zz_test_room_2') })
  assert.equal(game.view().map.id, 'room_zz_test_room_2')
})

test('new rooms refuse unusable names, sizes, tilesets and ground', () => {
  const doc = open()
  for (const bad of [
    { name: '  ' }, { name: 'x'.repeat(25) }, { width: 20 }, { height: 12 }, { height: limits.side + 1 }, { width: 129, height: 128 }, { width: 22.5 }, { tileset: 'interior', fill: '_', width: 7 }, { width: NaN },
    { fill: 'T' }, { fill: '?' }, { fill: 'm' }, { tileset: 'constructor' }, { tileset: undefined }, { from: 'room_missing', x: 1, y: 1 },
  ]) assert.throws(() => doc.edit('New room', files => roomWith(files, bad)), undefined, JSON.stringify(bad))
  assert.deepEqual(doc.dirty(), [])
  for (const name of ['constructor', '__proto__', '<img src=x>', '海']) assert.match(roomWith(doc.live, { name }), /^room_[a-z0-9_]+$/)
})

/** Walk to a tile with real routes and steps. Returns what happened on the way. */
function walk(game, x, y) {
  const route = game.route(x, y)
  assert.ok(route, `a route to ${x},${y} from ${JSON.stringify(game.state.at)}`)
  return route.steps.flatMap(to => game.dispatch({ t: 'step', to }))
}

test('a new room can be joined to any room with exits that work both ways, as one undo step', () => {
  for (const from of Object.keys(open().live.maps)) {
    const doc = open()
    const spots = exitSpots(doc.live, from)
    if (!spots.length) continue
    const { x, y, back } = spots[Math.floor(spots.length / 2)]
    let id
    doc.edit('New room', files => { id = roomWith(files, { from, x, y }) })
    assert.deepEqual([...findProblems(doc.live), ...findNotes(doc.live)], [])

    const data = gameData(doc.live)
    const game = new Game(data, { state: playtestState(data, from) })
    walk(game, x, y)
    assert.equal(game.state.at.map, id)
    const exit = data.maps[id].entities.find(e => e.touch)
    assert.deepEqual([exit.x, exit.y], [12, 13], 'the door is in the middle of the bottom edge')
    walk(game, exit.x, exit.y)
    assert.deepEqual(game.state.at, { map: from, ...back })

    doc.undo()
    assert.deepEqual(doc.dirty(), [])
  }
})

test('an exit never lands on people, arrivals or the only path', () => {
  const files = open().live
  const spots = Object.fromEntries(Object.keys(files.maps).map(id => [id, exitSpots(files, id)]))
  const free = (roomId, x, y) => spots[roomId].some(spot => spot.x === x && spot.y === y)
  for (const [id, map] of Object.entries(files.maps)) {
    for (const e of map.entities) {
      for (let i = 0; i < (e.w ?? 1); i++) for (let j = 0; j < (e.h ?? 1); j++) assert.ok(!free(id, e.x + i, e.y + j), e.id)
      for (const { to } of (e.touch ?? []).flatMap(branch => branch.steps)) assert.ok(!free(to.map, to.x, to.y), `arrival from ${e.id}`)
    }
  }
  assert.ok(spots.sunlit_meadow.length)
  const { start } = gameData(files)
  assert.ok(!free(start.at.map, start.at.x, start.at.y), 'the start of the game')
  const gate = files.maps.lotus_grove.entities.find(e => e.id === 'prop_vine_arch')
  assert.ok(spots.lotus_grove.every(({ y }) => y > gate.y), 'nothing beyond the locked gate')
  files.maps.corridor = { ...files.maps.sunlit_meadow, tiles: ['TTTTT', ',,,,,', 'TTTTT'], entities: [] }
  assert.deepEqual(exitSpots(files, 'corridor').map(({ x }) => x), [0, 4])
})

test('a painted room can be connected later, but not through another room nobody can reach', () => {
  const files = open().live
  const id = roomWith(files)
  const other = roomWith(files)
  files.maps[id].tiles = files.maps[id].tiles.map((row, y) => y > 9 ? 'T'.repeat(row.length) : row)
  const { x, y } = exitSpots(files, 'sunlit_meadow')[0]
  assert.throws(() => connectRooms(files, { from: other, x: 5, y: 5, to: id }), /already get to/)
  assert.throws(() => connectRooms(files, { from: 'sunlit_meadow', x: 0, y: 0, to: id }), /free tile/)
  connectRooms(files, { from: 'sunlit_meadow', x, y, to: id })
  assert.deepEqual(files.maps[id].entities.map(e => [e.x, e.y]), [[12, 9]])
  assert.deepEqual(findNotes(files), [`map ${other}: no exit leads here yet. Use Connect room`])
  assert.deepEqual(findProblems(files), [])
})

const names = Object.keys(tilesets)
const field = withTestField(texts)

test('shipped rooms offer their selected tiles first, and new rooms get general categories without tile.rug', () => {
  const { maps } = open().live
  assert.deepEqual(names, Object.keys(kits))
  assert.deepEqual(names.map(id => tilesets[id].name), ['Beach', 'Village', 'Interior', 'Meadow', 'Ruins'])
  assert.deepEqual(names.map(id => Object.keys(legendOf(id)).join('')), ['w.,pd^TPRf', ',pw=^TPfA#DC', '#_CD', ',;pw=^TRf', ',m*w=^Tf'])
  assert.equal('r' in legendOf('interior'), false, 'new Interior rooms omit legacy tile.rug')
  for (const id of names) {
    assert.equal(tilesetOf({ legend: legendOf(id), indoor: id === 'interior' }), id)
    const files = open().live
    const room = files.maps[addRoom(files, { name: 'Zz', width: 24, height: 16, tileset: id, fill: Object.entries(legendOf(id)).find(([, tile]) => !tile.solid)[0] })]
    assert.deepEqual([room.tileset, !!room.indoor, room.legend, room.decor], [id, id === 'interior', legendOf(id), []])
  }
  for (const [roomId, map] of Object.entries(maps)) {
    const selected = tilesetOf(map)
    assert.ok(names.includes(selected), roomId)
    const expected = Object.values(legendOf(selected))
    const paletteTiles = paletteOf(map).map(char => map.legend[char])
    assert.deepEqual(paletteTiles.slice(0, expected.length), expected, `${roomId} starts with its category tiles in order`)
  }
  // One letter means one tile in every set, so a room keeps its meaning whichever set it uses.
  const all = new Map()
  for (const id of names) for (const [char, tile] of Object.entries(legendOf(id))) {
    assert.deepEqual(all.get(char) ?? tile, tile)
    all.set(char, tile)
  }
  assert.equal(all.get('w').asset, 'tile.water')
  assert.equal(all.get('p').asset, 'tile.path')
})

test('editing one room cannot change the tiles offered to another', () => {
  const files = open().live
  files.maps.sunlit_meadow.legend[','].solid = true
  delete files.maps.sunlit_meadow.legend.p
  const first = files.maps[roomWith(files)]
  first.legend[','].asset = 'tile.sand'
  assert.deepEqual(files.maps[roomWith(files)].legend, legendOf('meadow'))
})

test('a tileset switch keeps every painted tile, decor and rules, and switching back leaves nothing to save', () => {
  const roomIds = Object.keys(open().live.maps)
  for (const from of roomIds) for (const to of names) {
    const doc = open()
    const before = doc.live.maps[from]
    const original = JSON.parse(texts.maps)[from]
    const rules = map => map.tiles.map(row => [...row].map(char => map.legend[char]))
    doc.edit('There', ({ maps }) => { maps[from] = withTileset(maps[from], to, original) })
    const there = doc.live.maps[from]
    assert.equal(tilesetOf(there), to)
    assert.deepEqual(rules(there), rules(before))
    assert.deepEqual(there.entities, before.entities)
    assert.deepEqual(there.decor, before.decor)
    assert.equal(!!there.indoor, to === 'interior')
    for (const tile of Object.values(legendOf(to))) assert.ok(Object.values(there.legend).some(other => JSON.stringify(other) === JSON.stringify(tile)), `${to} ${tile.asset}`)
    doc.edit('Back', ({ maps }) => { maps[from] = withTileset(maps[from], tilesetOf(original), original) })
    assert.deepEqual(doc.dirty(), [], `${from} to ${to} and back`)
    assert.equal(doc.serialize('maps').text, texts.maps)
  }

  // Switching kits keeps an explicit decor list untouched too.
  const dressed = {
    name: 'Dressed',
    tileset: 'interior',
    indoor: true,
    tiles: ['####', '#__#', '#__#', '####'],
    legend: legendOf('interior'),
    decor: [{ id: 'decor_rug_1', asset: 'decor.rug', x: 1, y: 1, w: 2, h: 2 }],
    entities: [],
  }
  const switched = withTileset(dressed, 'meadow', dressed)
  assert.deepEqual(switched.decor, dressed.decor)
  assert.deepEqual(withTileset(switched, 'interior', dressed), dressed)
})

test('old tileset keys open and validate unchanged, and choosing a tileset writes the new key', () => {
  for (const [oldKey, newKey] of Object.entries(oldKits)) {
    const legacy = JSON.parse(texts.maps)
    legacy.harbor_cove.tileset = oldKey
    const doc = createDocument({ ...texts, maps: JSON.stringify(legacy) })
    assert.deepEqual(findProblems(doc.live), [], oldKey)
    assert.equal(tilesetOf(doc.live.maps.harbor_cove), newKey)
    assert.equal(doc.live.maps.harbor_cove.tileset, oldKey, 'opening never rewrites an old key')
    assert.deepEqual(doc.dirty(), [])
    doc.edit('Choose', ({ maps }) => { maps.harbor_cove = withTileset(maps.harbor_cove, newKey, legacy.harbor_cove) })
    assert.equal(doc.live.maps.harbor_cove.tileset, newKey, 'choosing a tileset writes the new key')
    // Switching away and back also keeps the new key, as the README says. Every tile still means the same.
    const { maps } = doc.live
    const back = withTileset(withTileset(maps.harbor_cove, newKey === 'meadow' ? 'beach' : 'meadow', legacy.harbor_cove), newKey, legacy.harbor_cove)
    assert.equal(back.tileset, newKey)
    assert.deepEqual(back.tiles, legacy.harbor_cove.tiles)
    for (const char of new Set(back.tiles.join(''))) assert.deepEqual(back.legend[char], legacy.harbor_cove.legend[char])
  }
})

test('tiles painted from another set survive the switch back, a save and a reopen', () => {
  const doc = createDocument(field.texts)
  const { id } = field
  const original = structuredClone(doc.live.maps[id])
  doc.edit('Ruins', ({ maps }) => { maps[id] = withTileset(maps[id], 'ruins', original) })
  assert.deepEqual(paletteOf(doc.live.maps[id]).slice(0, 3), [',', 'm', '*'])
  doc.edit('Paint', ({ maps }) => { maps[id].tiles[9] = 'm*' + maps[id].tiles[9].slice(2) })
  doc.edit('Back', ({ maps }) => { maps[id] = withTileset(maps[id], 'meadow', original) })
  const text = doc.serialize('maps').text
  const room = createDocument({ ...texts, maps: text }).live.maps[id]
  assert.deepEqual([room.tiles[9].slice(0, 2), room.legend.m, room.legend['*']], ['m*', { asset: 'tile.marble', rate: 0.5 }, { asset: 'tile.petals' }])
  assert.deepEqual(Object.keys(room.legend).slice(-2), ['m', '*'], 'they follow the room\'s own tiles')
  // Petals alone used to mean dusk, so this room has to say which set it uses.
  assert.equal(tilesetOf(room), 'meadow')
})

test('imported letters and hand-made tiles are kept, whatever they clash with', () => {
  const map = {
    name: 'Import', tiles: ['~w,', 'x~,'], entities: [], wild: [],
    legend: { '~': { asset: 'tile.water', solid: true }, w: { asset: 'tile.sand', rate: 0.5 }, ',': { asset: 'tile.grass' }, x: { asset: 'tile.water' }, m: { asset: 'tile.lava', solid: true }, T: { asset: 'tile.tree', solid: true } },
  }
  const before = structuredClone(map)
  const next = withTileset(map, 'ruins')
  assert.deepEqual(map, before, 'the old room is not changed in place')
  assert.deepEqual(next.tiles, map.tiles)
  for (const char of '~w,xmT') assert.deepEqual(next.legend[char], map.legend[char], char)
  const water = Object.entries(next.legend).filter(([, tile]) => tile.asset === 'tile.water' && tile.solid)
  assert.deepEqual(water.map(([char]) => char), ['~'], 'water keeps the letter it already had')
  const marble = Object.entries(next.legend).find(([, tile]) => tile.asset === 'tile.marble')
  assert.ok(marble[0].length === 1 && !Object.hasOwn(map.legend, marble[0]), 'marble takes a free letter')
  assert.deepEqual(withTileset(next, tilesetOf(map), map), map)
})

test('a tileset, outside or decoration the game cannot draw is reported, and choosing another fixes it', () => {
  const files = open().live
  const original = files.maps.sunlit_meadow = {
    ...files.maps.sunlit_meadow,
    tileset: 'moon',
    outside: 'lava',
    decor: [{ id: 'zz_bad_decor', asset: 'decor.moon_rock', x: 1, y: 1, w: 1, h: 1 }],
  }
  assert.deepEqual(findProblems(files).map(text => /"([^"]+)"/.exec(text)[1]), ['moon', 'lava', 'decor.moon_rock'])
  files.maps.sunlit_meadow = withOutside(withTileset(original, 'meadow', original), 'sand')
  files.maps.sunlit_meadow.decor = [{ id: 'zz_good_decor', asset: 'decor.mushrooms', x: 1, y: 1, w: 1, h: 1 }]
  assert.equal(files.maps.sunlit_meadow.tileset, 'meadow')
  assert.deepEqual(findProblems(files), [])
  assert.deepEqual(names, Object.keys(kits))
})

test('readFile rejects malformed decor, and notes warn when standing decorations sit on walkable ground', () => {
  const bad = JSON.parse(texts.maps)
  bad.sunlit_meadow.decor = [{ id: 'bad', asset: 'decor.rug', x: 1, y: 1, w: 'two', h: 1 }]
  assert.throws(() => readFile(JSON.stringify(bad)), /could not be checked.*decor/)

  const files = open().live
  const id = roomWith(files)
  const { x, y } = exitSpots(files, 'sunlit_meadow')[0]
  connectRooms(files, { from: 'sunlit_meadow', x, y, to: id })
  const room = files.maps[id]
  room.decor = [
    { id: 'zz_flat', asset: 'decor.rug', x: 2, y: 2, w: 8, h: 3 },
    { id: 'zz_barrel', asset: 'decor.barrel', x: 4, y: 4, w: 1, h: 2 },
  ]
  assert.deepEqual(standingWalkable(room, room.decor[0]), [])
  assert.deepEqual(standingWalkable(room, room.decor[1]), [{ x: 4, y: 5 }])
  assert.ok(findNotes(files).some(note => note.includes('zz_barrel') && note.includes('walkable ground')))

  // Painting solid tiles under the standing base clears the note.
  room.tiles[5] = room.tiles[5].slice(0, 4) + 'T' + room.tiles[5].slice(5)
  assert.deepEqual(standingWalkable(room, room.decor[1]), [])
  assert.deepEqual(findNotes(files), [])

  // An arch allows walking through its open middle column while requiring solid pillars on each side.
  room.decor.push({ id: 'zz_arch', asset: 'decor.arch', x: 10, y: 2, w: 3, h: 3 })
  assert.deepEqual(standingWalkable(room, room.decor.at(-1)), [{ x: 10, y: 4 }, { x: 12, y: 4 }])
  room.tiles[4] = room.tiles[4].slice(0, 10) + 'T,T' + room.tiles[4].slice(13)
  assert.deepEqual(standingWalkable(room, room.decor.at(-1)), [])
  assert.deepEqual(findNotes(files), [])
})

test('an enterable room with no way home is noted, including a one-way trap', () => {
  const files = open().live
  assert.deepEqual(findNotes(files), [])
  const id = roomWith(files)
  files.maps.sunlit_meadow.entities.push({
    id: 'exit_zz_one_way', x: 5, y: 5, solid: false,
    touch: [{ steps: [{ t: 'travel', to: { map: id, x: 12, y: 7, dir: 'down' } }] }],
  })
  assert.deepEqual(findProblems(files), [])
  assert.deepEqual(findNotes(files), [`map ${id}: no way back to the starting room. Add an exit in Objects`])
  files.maps[id].entities.push({
    id: 'exit_zz_home', x: 12, y: 13, solid: false,
    touch: [{ steps: [{ t: 'travel', to: { map: 'sunlit_meadow', x: 5, y: 6, dir: 'down' } }] }],
  })
  assert.deepEqual([...findProblems(files), ...findNotes(files)], [])
})

test('a small room moved outdoors, and a game with no indoor room, are noted as the project tests refuse them', () => {
  const start = { name: 'Start', tiles: Array(13).fill(','.repeat(21)), legend: legendOf('meadow'), entities: [] }
  const original = { name: 'Hut', indoor: true, tiles: Array(11).fill('_'.repeat(14)), legend: legendOf('interior'), entities: [] }
  const files = { maps: { harbor_cove: start, teahouse_interior: original }, story: { scenes: {} } }
  connectRooms(files, { from: 'harbor_cove', x: 1, y: 1, to: 'teahouse_interior' })
  assert.deepEqual(findNotes(files), [])
  files.maps.teahouse_interior = withTileset(original, 'meadow', original)
  const small = /^map teahouse_interior: outdoor rooms need at least 21 by 13 tiles, and this is 14 by 11/
  const none = /^No room is indoors/
  const found = () => findNotes(files).map(note => small.test(note) ? 'small' : none.test(note) ? 'none' : note)
  assert.deepEqual(found(), ['none', 'small'])
  resizeRoom(files, 'teahouse_interior', { width: 21, height: 13, fill: ',' })
  assert.deepEqual(found(), ['none'], 'the smallest outdoor size is enough')
  addRoom(files, { name: 'Zz Hut', width: 8, height: 8, tileset: 'interior', fill: '_' })
  assert.deepEqual(found(), ['map room_zz_hut: no exit leads here yet. Use Connect room'], 'a small indoor room is fine')
  files.maps.teahouse_interior = withTileset(files.maps.teahouse_interior, 'interior', original)
  assert.equal(findNotes(files).length, 1)
})

test('terrain outside the room can be chosen and cleared', () => {
  const map = createDocument(field.texts).live.maps[field.id]
  const grass = withOutside(map, 'grass')
  assert.equal(grass.outside, 'grass')
  assert.deepEqual(Object.keys(grass).slice(0, 3), ['name', 'outside', 'tiles'])
  assert.equal(withTileset(grass, 'ruins').outside, 'grass')
  assert.equal(JSON.stringify(withOutside(grass, '')), JSON.stringify(map))
})

test('a room grows and shrinks at the right and bottom without moving or cutting off anything placed', () => {
  const files = createDocument(field.texts).live
  const before = structuredClone(files.maps[field.id])
  const width = before.tiles[0].length, height = before.tiles.length
  const resize = (width, height, fill = ';') => resizeRoom(files, field.id, { width, height, fill })
  resize(128, 128)
  const { tiles, entities } = files.maps[field.id]
  assert.deepEqual([tiles.length, ...new Set(tiles.map(row => row.length))], [128, 128])
  assert.deepEqual(tiles.slice(0, height).map(row => row.slice(0, width)), before.tiles)
  assert.match(tiles[0].slice(width) + tiles.slice(height).join(''), /^;+$/)
  const expected = structuredClone(before)
  expected.entities.find(e => e.id === 'exit_zz_east').arrow = 'right'
  assert.deepEqual(entities, expected.entities)
  assert.deepEqual([...findProblems(files), ...findNotes(files)], [])
  resize(width, height)
  assert.deepEqual(files.maps[field.id], expected)

  for (const [w, h, why] of [[width - 1, height, /cut off exit_zz_east/], [width, height - 1, /cut off Sign/], [20, height, /from 21/], [251, 20, /to 250/], [200, 128, /16,384/], [30.5, 20, /whole/], [NaN, 20, /whole/]]) {
    assert.throws(() => resize(w, h), why, `${w} by ${h}`)
  }
  assert.throws(() => resize(40, 40, '?'), /new space/)
  assert.deepEqual(files.maps[field.id], expected, 'a refusal changes nothing')

  const quiet = roomWith(files)
  const { x, y } = exitSpots(files, 'sunlit_meadow')[0]
  files.maps.sunlit_meadow.entities.push({ id: 'exit_zz', x, y, solid: false, touch: [{ steps: [{ t: 'travel', to: { map: quiet, x: 23, y: 2 } }] }] })
  assert.throws(() => resizeRoom(files, quiet, { width: 22, height: 14, fill: ',' }), /where people arrive/)

  // Shrinking also refuses to cut off a decoration.
  const decorated = roomWith(files)
  files.maps[decorated].decor = [{ id: 'zz_rug', asset: 'decor.rug', x: 16, y: 10, w: 8, h: 3 }]
  const snapshot = structuredClone(files.maps[decorated])
  assert.throws(() => resizeRoom(files, decorated, { width: 23, height: 14, fill: ',' }), /cut off Compass rug/)
  assert.deepEqual(files.maps[decorated], snapshot, 'refusing to cut off a decoration changes nothing')
  resizeRoom(files, decorated, { width: 24, height: 13, fill: ',' })
  assert.equal(files.maps[decorated].tiles.length, 13, 'shrinking that keeps the decoration inside works')
})

test('resizing keeps auto arrows that would otherwise change, and leaves the rest alone', () => {
  const files = open().live
  const id = addRoom(files, { name: 'Zz Arrows', width: 10, height: 10, tileset: 'interior', fill: '_' })
  const room = files.maps[id]
  const exit = (id, x, y, extra = {}) => ({ id, x, y, solid: false, touch: [{ steps: [{ t: 'travel', to: { map: 'teahouse_interior', x: 7, y: 9 } }] }], ...extra })
  room.entities.push(
    exit('exit_zz_right', 9, 4),
    exit('exit_zz_bottom', 4, 9),
    exit('exit_zz_mid', 4, 4),
    exit('exit_zz_left', 0, 4),
    exit('exit_zz_corner', 9, 9),
    exit('exit_zz_fixed', 9, 2, { arrow: 'left' }),
    { id: 'prop_zz', name: 'Crate', x: 9, y: 6, asset: 'prop.sign' },
  )
  const before = structuredClone(room.entities)
  resizeRoom(files, id, { width: 12, height: 10, fill: '_' })
  const afterWidth = Object.fromEntries(room.entities.map(e => [e.id, e]))
  assert.equal(afterWidth.exit_zz_right.arrow, 'right')
  assert.equal(afterWidth.exit_zz_corner.arrow, 'right')
  assert.equal(afterWidth.exit_zz_bottom.arrow, undefined)
  assert.equal(afterWidth.exit_zz_mid.arrow, undefined)
  assert.equal(afterWidth.exit_zz_left.arrow, undefined)
  assert.equal(afterWidth.exit_zz_fixed.arrow, 'left')
  assert.deepEqual(afterWidth.prop_zz, before.find(e => e.id === 'prop_zz'))
  resizeRoom(files, id, { width: 12, height: 12, fill: '_' })
  const afterHeight = Object.fromEntries(room.entities.map(e => [e.id, e]))
  assert.equal(afterHeight.exit_zz_bottom.arrow, 'down')
  assert.equal(afterHeight.exit_zz_right.arrow, 'right')
  assert.equal(afterHeight.exit_zz_mid.arrow, undefined)
  assert.equal(afterHeight.exit_zz_fixed.arrow, 'left')
  const inside = exit('exit_zz_inside', 10, 6)
  room.entities.push(inside)
  resizeRoom(files, id, { width: 11, height: 12, fill: '_' })
  assert.equal(inside.arrow, 'up', 'shrinking onto an interior exit keeps its arrow too')
})

test('every tile that could cut a room in two is refused, and the rest are offered', () => {
  // Compare with removing each tile in turn, on rooms of scattered walls.
  let seed = 7
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  for (let n = 0; n < 30; n++) {
    const files = open().live
    const id = roomWith(files)
    const map = files.maps[id]
    map.tiles = map.tiles.map(row => [...row].map(char => random() < 0.38 ? 'T' : char).join(''))
    const open_ = new Set(map.tiles.flatMap((row, y) => [...row].flatMap((char, x) => char === ',' ? [`${x},${y}`] : [])))
    const around = key => { const [x, y] = key.split(',').map(Number); return [[x, y - 1], [x, y + 1], [x - 1, y], [x + 1, y]].map(String).filter(key => open_.has(key)) }
    const reach = (from, without) => {
      const seen = new Set([from])
      for (const key of seen) for (const next of around(key)) if (next !== without) seen.add(next)
      return seen
    }
    let largest = new Set()
    for (const key of open_) if (!largest.has(key)) { const area = reach(key); if (area.size > largest.size) largest = area }
    const expected = [...largest].filter(key => around(key).length && reach(around(key)[0], key).size === largest.size - 1)
    const spots = exitSpots(files, id)
    assert.deepEqual(spots.map(({ x, y }) => `${x},${y}`).sort(), expected.sort())
    for (const { x, y, back } of spots) assert.ok(around(`${x},${y}`).includes(`${back.x},${back.y}`))
  }
})

test('the largest rooms can be made, joined, checked and written quickly', () => {
  const doc = open()
  const { x, y } = exitSpots(doc.live, 'sunlit_meadow')[0]
  const started = performance.now()
  let id
  doc.edit('New room', files => { id = roomWith(files, { width: 128, height: 128, from: 'sunlit_meadow', x, y }) })
  assert.ok(exitSpots(doc.live, id).length > 16_000)
  assert.deepEqual([...findProblems(doc.live), ...findNotes(doc.live)], [])
  const { text } = doc.serialize('maps')
  assert.deepEqual(JSON.parse(text), doc.live.maps)
  const took = performance.now() - started
  assert.ok(took < 3000, `took ${Math.round(took)} ms`)

  doc.live.maps[id].tiles = Array(200).fill(','.repeat(200))
  assert.ok(findNotes(doc.live).some(note => note.includes('200 by 200 tiles may be too large')))
})
