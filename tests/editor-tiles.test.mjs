import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyCells, arrivals, blocksWalking, commitCells, createStroke, entitiesAt, entityKind, extendStroke,
  findTravel, floodCells, groupByFootprint, legendEntries, lineCells, mapSize, mount,
  previewTiles, tileInfo, tileLabel,
} from '../tools/editor/tiles.mjs'

// Synthetic rooms only: fictional IDs, no game content.
function world() {
  return {
    roomId: 'alpha',
    maps: {
      alpha: {
        name: 'Alpha Test Room',
        tiles: ['~~~~~~', '~..,,~', '~.pp,~', '~~~~~~'],
        legend: {
          '~': { asset: 'tile.water', solid: true },
          '.': { asset: 'tile.sand' },
          ',': { asset: 'tile.grass' },
          p: { asset: 'tile.path', rate: 0.5 },
        },
        wild: [{ encounters: ['test_fight'] }],
        entities: [
          { id: 'exit_alpha_east', x: 5, y: 1, w: 1, h: 2, solid: false, touch: [{ steps: [{ t: 'travel', to: { map: 'beta', x: 0, y: 1, dir: 'right' } }] }] },
          { id: 'npc_tester', name: 'Tester', x: 2, y: 1, asset: 'npc.tester', use: [{ steps: [{ t: 'say', text: 'Hi' }] }] },
          { id: 'sign_broken', x: 3, y: 2, asset: 'prop.sign', when: { notFlags: ['fixed'] } },
          { id: 'sign_fixed', x: 3, y: 2, asset: 'prop.sign', when: { flags: ['fixed'] } },
          { id: 'chest_test', x: 1, y: 2, asset: 'chest.closed', chest: { gold: 3 } },
        ],
      },
      beta: {
        name: 'Beta Test Room',
        tiles: ['..', '..'],
        legend: { '.': { asset: 'tile.sand' } },
        entities: [{
          id: 'exit_beta_west', x: 0, y: 0, touch: [{
            steps: [{ t: 'choice', options: [{ text: 'Go', steps: [{ t: 'travel', to: { map: 'alpha', x: 4, y: 1, dir: 'left' } }] }] }],
          }],
        }],
      },
    },
    story: { scenes: { scene_test: [{ t: 'travel', to: { map: 'alpha', x: 1, y: 1 } }] } },
  }
}

function fakeApi(data) {
  const edits = []
  return {
    edits,
    get: () => data,
    edit(label, fn) { edits.push(label); fn({ maps: data.maps, story: data.story }) },
    selectRoom() {},
    message() {},
  }
}

test('the module exposes the tab contract', () => {
  assert.equal(typeof mount, 'function')
})

test('legend entries describe labels, solid tiles, roads and usage', () => {
  const map = world().maps.alpha
  assert.deepEqual(mapSize(map), { width: 6, height: 4 })
  const entries = legendEntries(map)
  assert.deepEqual(entries.map(e => e.char), ['~', '.', ',', 'p'])
  assert.deepEqual(entries.map(e => e.label), ['Water', 'Sand', 'Grass', 'Path'])
  assert.deepEqual(entries.map(e => e.count), [16, 3, 3, 2])
  assert.equal(entries[0].solid, true)
  assert.equal(entries[0].road, false)
  assert.equal(entries[3].road, true)
  assert.equal(entries[3].rate, 0.5)
  assert.equal(tileInfo(map, 'Z').known, false)
  assert.equal(tileLabel('tile.water.ripple'), 'Water ripple')
})

test('drag lines are continuous without diagonal gaps', () => {
  const cells = lineCells(0, 0, 3, 2)
  assert.deepEqual(cells[0], [0, 0])
  assert.deepEqual(cells.at(-1), [3, 2])
  assert.equal(cells.length, 3 + 2 + 1)
  for (let i = 1; i < cells.length; i++) {
    const [[ax, ay], [bx, by]] = [cells[i - 1], cells[i]]
    assert.equal(Math.abs(ax - bx) + Math.abs(ay - by), 1)
  }
  assert.deepEqual(lineCells(2, 2, 2, 2), [[2, 2]])
})

test('one stroke is one edit that changes only tile rows', () => {
  const data = world()
  const before = structuredClone(data)
  const api = fakeApi(data)
  const map = data.maps.alpha
  const rows = map.tiles
  const stroke = createStroke(',')
  extendStroke(stroke, mapSize(map), -2, 1) // starts outside the room
  extendStroke(stroke, mapSize(map), 3, 1)
  extendStroke(stroke, mapSize(map), 3, 2)
  assert.deepEqual(previewTiles(map.tiles, stroke.cells.values())[1], ',,,,,~')
  assert.deepEqual(map.tiles, before.maps.alpha.tiles, 'preview leaves live data alone')

  const n = commitCells(api, 'alpha', stroke.cells.values(), k => `Paint ${k}`)
  assert.equal(n, 4)
  assert.deepEqual(api.edits, ['Paint 4'])
  assert.equal(map.tiles, rows, 'rows array is patched in place')
  assert.deepEqual(map.tiles, ['~~~~~~', ',,,,,~', '~.p,,~', '~~~~~~'])
  const { tiles: _a, ...rest } = map
  const { tiles: _b, ...restBefore } = before.maps.alpha
  assert.deepEqual(rest, restBefore)
  assert.deepEqual(data.maps.beta, before.maps.beta)
  assert.deepEqual(data.story, before.story)

  assert.equal(commitCells(api, 'alpha', stroke.cells.values(), 'Again'), 0)
  assert.equal(api.edits.length, 1, 'no edit when nothing changes')
})

test('fill covers the connected region only', () => {
  const data = world()
  const api = fakeApi(data)
  const region = floodCells(data.maps.alpha.tiles, 1, 1)
  assert.deepEqual(region.map(c => c.join()).sort(), ['1,1', '1,2', '2,1'])
  assert.deepEqual(floodCells(data.maps.alpha.tiles, 9, 9), [])
  assert.equal(commitCells(api, 'alpha', region.map(([x, y]) => [x, y, 'p']), 'Fill'), 3)
  assert.deepEqual(data.maps.alpha.tiles, ['~~~~~~', '~pp,,~', '~ppp,~', '~~~~~~'])
  assert.equal(api.edits.length, 1)
})

test('applyCells ignores cells outside rows and invalid letters', () => {
  const map = world().maps.alpha
  assert.equal(applyCells(map, [[99, 0, '.'], [0, 99, '.'], [0, 0, '..'], [0, 0, '~']]), 0)
  assert.equal(applyCells(map, [[0, 0, '.']]), 1)
  assert.equal(map.tiles[0], '.~~~~~')
})

test('entities, entrances and arrivals are found for inspection', () => {
  const data = world()
  const map = data.maps.alpha
  assert.deepEqual(entitiesAt(map, 5, 2).map(e => e.id), ['exit_alpha_east'])
  assert.deepEqual(entitiesAt(map, 3, 2).map(e => e.id), ['sign_broken', 'sign_fixed'])
  assert.deepEqual(map.entities.map(entityKind), ['exit', 'person', 'prop', 'prop', 'chest'])
  assert.equal(blocksWalking(map.entities[0]), false)
  assert.equal(blocksWalking(map.entities[1]), true)
  assert.equal(groupByFootprint(map.entities).length, 4)
  assert.deepEqual(findTravel(data.maps.beta.entities[0]), [{ map: 'alpha', x: 4, y: 1, dir: 'left' }])
  const list = arrivals(data.maps, data.story, 'alpha')
  assert.deepEqual(list.map(a => [a.fromMap, a.fromId, a.x, a.y]), [['beta', 'exit_beta_west', 4, 1], [null, 'scene_test', 1, 1]])
})
