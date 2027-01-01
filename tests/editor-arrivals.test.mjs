import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Game } from '../src/engine/index.ts'
import { canStep } from '../src/engine/rules.ts'
import { DIRECTIONS } from '../src/engine/types.ts'
import { addRoom, createDocument, findNotes, findProblems, gameData, playtestState, readFile } from '../tools/editor/document.mjs'
import { addExit, setDestination, travels } from '../tools/editor/objects.mjs'
import { withTestField } from './helpers/editor.mjs'

const shipped = Object.fromEntries(['maps', 'story'].map(name => [name, readFileSync(`src/data/${name}.json`, 'utf8')]))
const { id: field, texts } = withTestField(shipped)
const size = { width: 24, height: 14, tileset: 'sunlit_meadow', fill: ',' }

function pocket() {
  const files = createDocument(texts).live
  const id = addRoom(files, { name: 'Pocket', ...size, from: field, x: 4, y: 1 })
  const way = addExit(files, field, { x: 7, y: 1, to: id, back: false })
  const set = change => setDestination(files, field, way, change)
  set({ x: 2, y: 2 })
  const room = files.maps[id]
  const paint = (x, y, char) => { room.tiles[y] = room.tiles[y].slice(0, x) + char + room.tiles[y].slice(x + 1) }
  return { files, id, room, paint, set, to: travels(files.maps[field].entities.at(-1).touch)[0] }
}

test('a second entrance can autosave Baba on an isolated tile even when the first has a way home', () => {
  const { files, id, room, paint } = pocket()
  assert.deepEqual(findNotes(files), [])
  for (const [x, y] of [[1, 2], [3, 2], [2, 1], [2, 3]]) paint(x, y, 'T')
  const data = gameData(files)
  const game = new Game(data, { state: playtestState(data, field) })
  const events = game.route(7, 1).steps.flatMap(to => game.dispatch({ t: 'step', to }))
  assert.ok(events.some(e => e.t === 'autosave' && e.reason === 'travel'))
  assert.deepEqual([game.state.at.map, game.state.at.x, game.state.at.y], [id, 2, 2])
  assert.equal(DIRECTIONS.some(({ dx, dy }) => canStep(room, game.state, game.state.at, 2 + dx, 2 + dy)), false)
  assert.deepEqual(findProblems(files), [])
  const notes = findNotes(files)
  assert.equal(notes.length, 1)
  assert.match(notes[0], /map room_pocket: no way back .*column 2, row 2/)
  paint(2, 3, ',')
  assert.deepEqual(findNotes(files), [])
})

test('only reachable areas are noted, once each, and another exit can lead home through a different room', () => {
  const { files, id, paint } = pocket()
  for (let y = 0; y < size.height; y++) paint(5, y, 'T')
  const other = addExit(files, field, { x: 8, y: 3, to: id, back: false })
  setDestination(files, field, other, { x: 3, y: 3 })
  assert.equal(findNotes(files).length, 1, 'two entrances into the same trapped area')
  const annex = addRoom(files, { name: 'Annex', ...size })
  addExit(files, id, { x: 1, y: 2, to: annex, back: true })
  assert.equal(findNotes(files).length, 2, 'cycling through another room does not help')
  const out = addExit(files, annex, { x: 1, y: 1, to: id, back: false })
  setDestination(files, annex, out, { x: 8, y: 2 })
  assert.deepEqual(findNotes(files), [], 'the annex reaches the other side of the wall')
  setDestination(files, annex, out, { x: 2, y: 2 })
  files.maps[field].entities.splice(-2)
  assert.deepEqual(findNotes(files), [], 'the remaining entrance cannot reach the one-way cycle')
})

test('facing may change on an existing passable sign, but new landings need free ground', () => {
  const { room, set, to, paint } = pocket()
  const sign = { id: 'sign', x: 2, y: 2, asset: 'prop.sign', solid: false }
  room.entities.push(sign)
  set({ dir: 'left' })
  assert.equal(to.dir, 'left')
  set({ dir: '' })
  assert.equal(Object.hasOwn(to, 'dir'), false)
  sign.solid = true
  assert.throws(() => set({ dir: 'up' }), /cannot stand/)
  sign.solid = false
  paint(2, 2, 'T')
  assert.throws(() => set({ dir: 'up' }), /cannot stand/)
  paint(2, 2, ',')
  set({ x: 3 })
  assert.throws(() => set({ x: 2 }), /cannot stand/)
  const door = room.entities[0]
  assert.throws(() => set({ x: door.x, y: door.y }), /cannot stand/)
  Object.assign(to, { x: door.x, y: door.y })
  assert.throws(() => set({ dir: 'up' }), /cannot stand/)
  assert.equal(Object.hasOwn(to, 'dir'), false)
})

test('bad branch shapes are refused before a disk load changes either file or undo history', () => {
  const doc = createDocument(texts)
  doc.edit('Rename', ({ maps }) => { maps[field].name = 'Mine' })
  const maps = JSON.parse(texts.maps)
  const exit = maps[field].entities.find(e => e.touch)
  exit.touch = exit.touch[0]
  const broken = { maps: JSON.stringify(maps), story: '{"quests":{},"scenes":{}}' }
  const error = /The data could not be checked.*maps\.json.*touch/
  assert.throws(() => readFile(broken.maps), error)
  assert.throws(() => createDocument(broken), error)
  assert.throws(() => doc.adopt(broken), error)
  assert.deepEqual(doc.base, texts)
  assert.equal(doc.live.maps[field].name, 'Mine')
  assert.deepEqual(doc.live.story, JSON.parse(texts.story))
  assert.equal(doc.canUndo, 'Rename')
  doc.undo()
  assert.deepEqual(doc.dirty(), [])
})

test('guard nested structures used by the editor while leaving bad references editable', () => {
  for (const change of [
    e => { e.use = [null] },
    e => { e.touch[0].steps = {} },
    e => { e.when = { flags: 'flag' } },
    e => { e.asset = 7 },
  ]) {
    const maps = JSON.parse(texts.maps)
    change(maps[field].entities.find(e => e.touch))
    assert.throws(() => readFile(JSON.stringify(maps)), /could not be checked.*maps\.json/)
  }
  for (const step of [null, { t: 'choice', options: {} }, { t: 'choice', options: [{ steps: {} }] }, { t: 'travel', to: null }]) {
    const scenes = { nested: [{ t: 'if', when: {}, then: [], else: [step] }] }
    assert.throws(() => readFile(JSON.stringify({ quests: {}, scenes })), /could not be checked.*story\.json/)
  }
  assert.throws(() => readFile('{"quests":{"quest":{"stages":[{}]}},"scenes":{}}'), /could not be checked.*story\.json/)
  const maps = JSON.parse(texts.maps)
  const exit = maps[field].entities.find(e => e.touch)
  travels(exit.touch)[0].map = 'missing_room'
  const story = JSON.parse(texts.story)
  story.scenes.example = [{ t: 'say', who: 'missing_speaker', text: 'Hi!' }]
  const { live } = createDocument({ maps: JSON.stringify(maps), story: JSON.stringify(story) })
  const problems = findProblems(live)
  assert.ok(problems.some(text => text.includes('missing_room')))
  assert.ok(problems.some(text => text.includes('missing_speaker')))
  assert.doesNotThrow(() => findNotes(live))
})
