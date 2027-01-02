import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BRUSH_SIZES, applyCells, arrivals, blocksWalking, brushCells, commitCells, createStroke, decorAt, entitiesAt, entityKind, extendStroke,
  findTravel, floodCells, groupByFootprint, legendEntries, lineCells, mapSize, mount,
  previewTiles, swatchTerrainView, terrainView, tileInfo, tileLabel,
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

test('square brush footprints include 1x1, 3x3, 5x5 and wider and clip cleanly at room edges', () => {
  assert.ok(BRUSH_SIZES.includes(1) && BRUSH_SIZES.includes(3) && BRUSH_SIZES.includes(5))
  assert.ok(BRUSH_SIZES.some(n => n > 5))
  assert.deepEqual(brushCells(2, 2, 1), [[2, 2]])
  assert.equal(brushCells(5, 5, 3).length, 9)
  assert.equal(brushCells(5, 5, 5).length, 25)
  assert.equal(brushCells(5, 5, 7).length, 49)

  // Corner clipping on a 6x4 room.
  const corner3 = brushCells(0, 0, 3, { width: 6, height: 4 })
  assert.deepEqual(corner3, [[0, 0], [1, 0], [0, 1], [1, 1]])
  const outsideEdge = brushCells(-1, 1, 3, { width: 6, height: 4 })
  assert.deepEqual(outsideEdge, [[0, 0], [0, 1], [0, 2]])
  const corner5 = brushCells(5, 3, 5, { width: 6, height: 4 })
  assert.equal(corner5.length, 9)
  assert.ok(corner5.every(([x, y]) => x >= 3 && x < 6 && y >= 1 && y < 4))
})

test('wide brush drag clips edges and commits as one undoable edit', () => {
  const data = world()
  const api = fakeApi(data)
  const map = data.maps.alpha
  const stroke = createStroke('p', 3)
  extendStroke(stroke, mapSize(map), 0, 0)
  extendStroke(stroke, mapSize(map), 3, 0)
  assert.equal(stroke.cells.size, 10)
  const n = commitCells(api, 'alpha', stroke.cells.values(), k => `Paint ${k}`)
  assert.equal(n, 10)
  assert.equal(api.edits.length, 1)
  assert.deepEqual(map.tiles, ['ppppp~', 'ppppp~', '~.pp,~', '~~~~~~'])
})

test('128x128 synthetic room paints and fills cleanly in one stroke', () => {
  const width = 128, height = 128
  const map = {
    name: 'Large Synthetic Room',
    tiles: Array.from({ length: height }, () => ','.repeat(width)),
    legend: { ',': { asset: 'tile.grass' }, p: { asset: 'tile.path', rate: 0.5 } },
    entities: [],
  }
  const data = { roomId: 'big', maps: { big: map }, story: { scenes: {} } }
  const api = fakeApi(data)
  assert.deepEqual(mapSize(map), { width: 128, height: 128 })

  const stroke = createStroke('p', 5)
  extendStroke(stroke, { width, height }, 0, 0)
  extendStroke(stroke, { width, height }, 60, 40)
  const n = commitCells(api, 'big', stroke.cells.values(), k => `Paint ${k}`)
  assert.ok(n > 400)
  assert.equal(api.edits.length, 1)
  assert.equal(map.tiles[0][0], 'p')
  assert.equal(map.tiles[40][60], 'p')
  assert.equal(map.tiles[127][127], ',')
  assert.equal(floodCells(map.tiles, 0, 0).length, n)
})

test('legendEntries respects active api.palette order and terrain views forward tileset, outside and decor', () => {
  const decor = [{ id: 'decor_test_rug', asset: 'decor.rug', x: 1, y: 1, w: 3, h: 2 }]
  const map = {
    ...world().maps.alpha,
    tileset: 'ruins',
    outside: 'grass',
    decor,
  }
  const active = legendEntries(map, ['p', ',', 'p', 'missing'])
  assert.deepEqual(active.map(e => e.char), ['p', ','])
  assert.deepEqual(active.map(e => e.count), [2, 3])
  assert.deepEqual(decorAt(map, 2, 2).map(d => d.id), ['decor_test_rug'])
  assert.deepEqual(decorAt(map, 0, 0), [])

  const view = terrainView(map)
  assert.equal(view.tileset, 'ruins')
  assert.equal(view.outside, 'grass')
  assert.equal(view.indoor, false)
  assert.equal(view.decor, decor)

  const mini = swatchTerrainView(map, ',')
  assert.equal(mini.tileset, 'ruins')
  assert.equal(mini.outside, 'grass')
  assert.deepEqual(mini.tiles, [',,,', ',,,', ',,,'])
  assert.deepEqual(mini.decor, [], 'explicit-decor rooms render clean swatches without legacy inference')

  const plain = terrainView(world().maps.alpha)
  assert.equal('tileset' in plain, false)
  assert.equal('outside' in plain, false)
  assert.equal('decor' in plain, false, 'legacy rooms omit decor so legacy inference stays active')
  assert.equal('decor' in swatchTerrainView(world().maps.alpha, ','), false)
})
