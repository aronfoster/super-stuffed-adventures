import assert from 'node:assert/strict'
import test from 'node:test'
import {
  LOTUS_OUTSIDES,
  isLotusOutside,
  isLotusTileset,
  terrain,
} from '../src/art/lotus/lotusEnvironment.ts'
import { drawActors, exitArrowDir, exitArrowTurn } from '../src/art/lotus/world.ts'
import { data, maps } from '../src/data/index.ts'
import { ARROW_DIRECTIONS, Game, checkData, isArrowDir, newGame } from '../src/engine/index.ts'
import { data as shapesData } from './fixtures/shapes/game.ts'

// Ground swatch top-left pixel coordinates on the 256x256 environment sheet (4 columns of 64x64).
const SWATCH = {
  grass: [0, 0],
  sand: [128, 0],
  water: [0, 64],
  night: [128, 64],
  shade: [192, 64],
  floor: [0, 128],
  cliff: [0, 192],
  crag: [64, 192],
}
const SURROUND = [50, 42, 12, 8]
const WAVE = [0, 146, 14, 6]
const SPARKLE = [16, 146, 10, 10]
const ARROW = [112, 49, 16, 15]

const SHEETS = {
  environment: [256, 256],
  edges: [80, 120],
  scenery: [128, 128],
  village: [128, 160],
  props: [256, 320],
  field: [128, 160],
  decor: [256, 176],
}

function surface(width = 320, height = 240) {
  const calls = []
  const record = name => (...args) => calls.push([name, ...args])
  const canvas = { width, height }
  return {
    calls,
    canvas,
    ctx: {
      drawImage: record('drawImage'),
      save: record('save'),
      restore: record('restore'),
      translate: record('translate'),
      scale: record('scale'),
      rotate: record('rotate'),
    },
  }
}

function swatchOf(u, v) {
  return [Math.floor(u / 64) * 64, Math.floor(v / 64) * 64]
}

function renderTerrain(t, map, { x = -80, y = -80, width = 320, height = 240, frames = [0] } = {}) {
  const layer = surface(map.width * 16 + 32, map.height * 16 + 32)
  const layerCanvas = { width: 0, height: 0, getContext: () => layer.ctx }
  globalThis.document = { createElement: () => layerCanvas }
  t.after(() => { delete globalThis.document })
  const draw = terrain(map, SHEETS)
  const frameCalls = frames.map(frame => {
    const view = surface(width, height)
    draw(view, x, y, frame)
    return view.calls.map(call => call.map(arg => arg === layerCanvas ? 'layer' : arg))
  })
  return { layerCalls: layer.calls, frameCalls }
}

function smallMap(overrides = {}) {
  return {
    id: 'test_room',
    name: 'Test Room',
    indoor: false,
    width: 4,
    height: 4,
    tiles: [
      ',,,,',
      ',,,w',
      ',^,,',
      ',,,,',
    ],
    legend: {
      ',': { asset: 'tile.grass' },
      'w': { asset: 'tile.water', solid: true },
      '^': { asset: 'tile.cliff', solid: true },
    },
    ...overrides,
  }
}

function cloneLotus() {
  return structuredClone(data)
}

test('engine preserves default views without new keys and projects outside, tileset, and arrow when set', () => {
  const edited = cloneLotus()
  const cove = edited.maps.harbor_cove
  delete cove.outside
  delete cove.tileset
  for (const entity of cove.entities) delete entity.arrow
  const baseline = new Game(edited, { state: newGame(edited, 1) }).view()
  assert.equal('outside' in baseline.map, false)
  assert.equal('tileset' in baseline.map, false)
  for (const entity of baseline.entities) assert.equal('arrow' in entity, false)

  cove.outside = 'sand'
  cove.tileset = 'lotus_grove'
  cove.entities.find(e => e.id === 'exit_cove_north').arrow = 'left'
  assert.deepEqual(checkData(edited), [])

  const view = new Game(edited, { state: newGame(edited, 1) }).view()
  assert.equal(view.map.outside, 'sand')
  assert.equal(view.map.tileset, 'lotus_grove')
  assert.equal(view.entities.find(e => e.id === 'exit_cove_north')?.arrow, 'left')
  assert.equal('arrow' in view.entities.find(e => e.id === 'prop_boat'), false)
})

test('entity.arrow is independent from travel destination/facing and outside/tileset leave movement intact', () => {
  const edited = cloneLotus()
  edited.maps.harbor_cove.outside = 'grass'
  edited.maps.harbor_cove.tileset = 'lotus_grove'
  const exit = edited.maps.harbor_cove.entities.find(e => e.id === 'exit_cove_north')
  // Walk up, show a left arrow, and arrive facing right.
  exit.arrow = 'left'
  exit.touch = [{ steps: [{ t: 'travel', to: { map: 'lotus_village', x: 13, y: 18, dir: 'right' } }] }]

  const state = newGame(edited, 1)
  state.queue = []
  state.at = { map: 'harbor_cove', x: 11, y: 1, dir: 'up' }
  const game = new Game(edited, { state })
  assert.equal(game.view().entities.find(e => e.id === 'exit_cove_north')?.arrow, 'left')

  // Off-map tiles remain unwalkable even with grass outside; stepping into the exit uses travel facing.
  const blocked = game.dispatch({ t: 'step', to: { x: 11, y: -1 } })
  assert.equal(blocked[0]?.t, 'rejected')

  const events = game.dispatch({ t: 'step', to: { x: 11, y: 0 } })
  assert.ok(events.some(e => e.t === 'travelled' && e.to.map === 'lotus_village'))
  const after = game.view()
  assert.equal(after.map.id, 'lotus_village')
  assert.deepEqual([after.player.x, after.player.y, after.player.dir], [13, 18, 'right'])
})

test('checkData validates outside, tileset, and arrow while keeping engine generic for non-Lotus games', () => {
  const shapes = structuredClone(shapesData)
  shapes.maps.room.outside = 'void_grid'
  shapes.maps.room.tileset = 'custom_theme'
  shapes.maps.room.entities[0].arrow = 'right'
  assert.deepEqual(checkData(shapes), [])

  const badOutside = structuredClone(shapesData)
  badOutside.maps.room.outside = '  '
  assert.ok(checkData(badOutside).some(p => p.includes('invalid outside')))

  const paddedOutside = structuredClone(shapesData)
  paddedOutside.maps.room.outside = ' grass'
  assert.ok(checkData(paddedOutside).some(p => p.includes('invalid outside')))

  const badTileset = structuredClone(shapesData)
  badTileset.maps.room.tileset = ''
  assert.ok(checkData(badTileset).some(p => p.includes('invalid tileset')))

  const badArrow = structuredClone(shapesData)
  badArrow.maps.room.entities[0].arrow = 'up-left'
  assert.ok(checkData(badArrow).some(p => p.includes('invalid arrow')))

  assert.deepEqual(ARROW_DIRECTIONS, ['up', 'right', 'down', 'left'])
  for (const dir of ARROW_DIRECTIONS) assert.equal(isArrowDir(dir), true)
  assert.equal(isArrowDir('up-right'), false)
  assert.equal(isArrowDir(null), false)
})

test('omitted map.outside matches exact original outdoor (water) and indoor (darkness) rendering', t => {
  const outdoor = smallMap()
  const outdoorDefault = renderTerrain(t, outdoor, { frames: [0, 1, 21] })
  const outdoorWater = renderTerrain(t, smallMap({ outside: 'water' }), { frames: [0, 1, 21] })
  assert.deepEqual(outdoorDefault, outdoorWater)

  const indoor = smallMap({
    indoor: true,
    tiles: ['####', '#__#', '#__#', '####'],
    legend: { '#': { asset: 'tile.wall', solid: true }, '_': { asset: 'tile.floor' } },
  })
  const indoorDefault = renderTerrain(t, indoor, { frames: [0, 1] })
  const indoorDark = renderTerrain(t, { ...indoor, outside: 'darkness' }, { frames: [0, 1] })
  assert.deepEqual(indoorDefault, indoorDark)
})

test('map.outside covers padded rim and all off-map camera area with named Lotus textures and wave rules', t => {
  assert.deepEqual(LOTUS_OUTSIDES, ['water', 'grass', 'sand', 'darkness', 'floor'])
  for (const name of LOTUS_OUTSIDES) assert.equal(isLotusOutside(name), true)
  assert.equal(isLotusOutside('lava'), false)

  const frames = Array.from({ length: 43 }, (_, i) => i)

  for (const outside of LOTUS_OUTSIDES) {
    const map = smallMap({ outside })
    const { layerCalls, frameCalls } = renderTerrain(t, map, { x: -80, y: -80, width: 320, height: 240, frames })

    // Every drawImage call stays strictly inside sheet bounds.
    for (const call of [...layerCalls, ...frameCalls[0]]) {
      if (call[0] !== 'drawImage') continue
      const [, sheet, sx, sy, sw, sh] = call
      if (!Array.isArray(sheet)) continue
      assert.ok(sx >= 0 && sy >= 0 && sw > 0 && sh > 0 && sx + sw <= sheet[0] && sy + sh <= sheet[1], outside)
    }

    // Check off-map viewport fill covers the full camera rect (-80..240, -80..160).
    const firstFrame = frameCalls[0]
    if (outside === 'darkness') {
      const surroundCalls = firstFrame.filter(c => c[0] === 'drawImage' && c[1] === SHEETS.village &&
        c[2] === SURROUND[0] && c[3] === SURROUND[1] && c[4] === SURROUND[2] && c[5] === SURROUND[3])
      assert.equal(surroundCalls.length, 1)
      assert.deepEqual(surroundCalls[0].slice(6), [-80, -80, 320, 240])
      // Padded rim tiles are left transparent on the layer so surround shows without seams.
      const rimEnvCalls = layerCalls.filter(c => c[0] === 'drawImage' && c[1] === SHEETS.environment &&
        (c[6] < 0 || c[7] < 0 || c[6] >= map.width * 16 || c[7] >= map.height * 16))
      assert.equal(rimEnvCalls.length, 0)
    } else {
      const expectedSwatch = SWATCH[outside]
      const bgCalls = firstFrame.filter(c => c[0] === 'drawImage' && c[1] === SHEETS.environment && c[4] === 64 && c[5] === 64)
      assert.ok(bgCalls.length >= 20, `${outside} tiles full off-map camera viewport`)
      for (const call of bgCalls) assert.deepEqual(swatchOf(call[2], call[3]), expectedSwatch, outside)
      const minX = Math.min(...bgCalls.map(c => c[6]))
      const maxX = Math.max(...bgCalls.map(c => c[6] + c[8]))
      const minY = Math.min(...bgCalls.map(c => c[7]))
      const maxY = Math.max(...bgCalls.map(c => c[7] + c[9]))
      assert.ok(minX <= -80 && maxX >= 240 && minY <= -80 && maxY >= 160, `${outside} covers entire camera viewport`)

      // Padded rim tiles on layer use the same named swatch.
      const rimEnvCalls = layerCalls.filter(c => c[0] === 'drawImage' && c[1] === SHEETS.environment &&
        (c[6] < 0 || c[7] < 0 || c[6] >= map.width * 16 || c[7] >= map.height * 16))
      assert.equal(rimEnvCalls.length, (map.width + 2) * (map.height + 2) - map.width * map.height)
      for (const call of rimEnvCalls) assert.deepEqual(swatchOf(call[2], call[3]), expectedSwatch, outside)
    }

    // Collect every animated wave/sparkle destination across a full 43-frame cycle.
    const animCoords = []
    for (const calls of frameCalls) {
      for (const c of calls) {
        if (c[0] !== 'drawImage' || c[1] !== SHEETS.village) continue
        const isWave = c[2] === WAVE[0] && c[3] === WAVE[1]
        const isSparkle = c[2] === SPARKLE[0] && c[3] === SPARKLE[1]
        if (isWave || isSparkle) animCoords.push([c[6], c[7]])
      }
    }
    const rimAnims = animCoords.filter(([dx, dy]) => dx < 0 || dy < 0 || dx >= map.width * 16 || dy >= map.height * 16)
    const inMapAnims = animCoords.filter(([dx, dy]) => dx >= 48 && dx < 64 && dy >= 16 && dy < 32)
    assert.ok(inMapAnims.length > 0, `${outside}: in-map water tile still animates`)
    if (outside === 'water') {
      assert.ok(rimAnims.length > 0, 'water outside preserves rim wave animation')
    } else {
      assert.equal(rimAnims.length, 0, `${outside} outside has no rim water animation`)
    }
  }

  assert.throws(() => renderTerrain(t, smallMap({ outside: 'lava' })), /Missing Lotus outside: lava/)
})

test('waves and sparkles never paint over a decoration', t => {
  const frames = Array.from({ length: 43 }, (_, i) => i)
  const pond = decor => smallMap({ tiles: ['wwww', 'wwww', 'wwww', 'wwww'], decor })
  const moving = map => renderTerrain(t, map, { frames }).frameCalls.flat()
    .filter(c => c[0] === 'drawImage' && c[1] === SHEETS.village && [WAVE, SPARKLE].some(([x, y]) => c[2] === x && c[3] === y))
    .map(c => c.slice(6, 10))
  const inside = ([x, y, w, h], [left, top, right, bottom]) => x < right && x + w > left && y < bottom && y + h > top
  // The barrel's picture is taller than one tile, so it reaches above its bottom row.
  for (const [asset, w, h, box] of [['decor.reeds', 1, 2, [16, 16, 32, 48]], ['decor.seaweed', 1, 1, [16, 16, 32, 32]], ['decor.barrel', 1, 2, [16, 24, 32, 48]], ['decor.arch', 3, 3, [16, 16, 64, 64]]]) {
    const covered = c => inside(c, box)
    assert.ok(moving(pond([])).some(covered), asset)
    const left = moving(pond([{ id: 'd', asset, x: 1, y: 1, w, h }]))
    assert.ok(!left.some(covered), asset)
    assert.ok(left.length, 'open water still moves')
  }
})

test('map.tileset controls Lotus dusk palette explicitly and preserves tile.petals legacy fallback', t => {
  for (const id of ['harbor_cove', 'lotus_village', 'teahouse_interior', 'sunlit_meadow', 'lotus_grove', 'beach', 'village', 'interior', 'meadow', 'ruins']) assert.equal(isLotusTileset(id), true)
  assert.equal(isLotusTileset('unknown_zone'), false)

  const envAt = (calls, tx, ty) => {
    const hit = calls.find(c => c[0] === 'drawImage' && c[1] === SHEETS.environment && c[6] === tx * 16 && c[7] === ty * 16)
    assert.ok(hit, `expected ground draw at ${tx},${ty}`)
    return swatchOf(hit[2], hit[3])
  }

  // Legacy fallback: without tileset, presence of tile.petals switches to dusk.
  const legacyDay = renderTerrain(t, smallMap())
  assert.deepEqual(envAt(legacyDay.layerCalls, 0, 0), SWATCH.grass)
  assert.deepEqual(envAt(legacyDay.layerCalls, 3, 1), SWATCH.water)
  assert.deepEqual(envAt(legacyDay.layerCalls, 1, 2), SWATCH.cliff)

  const withPetals = smallMap({
    legend: {
      ',': { asset: 'tile.grass' },
      'w': { asset: 'tile.water', solid: true },
      '^': { asset: 'tile.cliff', solid: true },
      '*': { asset: 'tile.petals' },
    },
  })
  const legacyDusk = renderTerrain(t, withPetals)
  assert.deepEqual(envAt(legacyDusk.layerCalls, 0, 0), SWATCH.shade)
  assert.deepEqual(envAt(legacyDusk.layerCalls, 3, 1), SWATCH.night)
  assert.deepEqual(envAt(legacyDusk.layerCalls, 1, 2), SWATCH.crag)

  // Explicit tileset 'ruins', or its first name 'lotus_grove', activates dusk even without tile.petals, including grass/water surrounds.
  const groveNoPetals = renderTerrain(t, smallMap({ tileset: 'ruins', outside: 'grass' }))
  assert.deepEqual(envAt(groveNoPetals.layerCalls, 0, 0), SWATCH.shade)
  assert.deepEqual(envAt(groveNoPetals.layerCalls, 3, 1), SWATCH.night)
  assert.deepEqual(envAt(groveNoPetals.layerCalls, 1, 2), SWATCH.crag)
  assert.deepEqual(envAt(groveNoPetals.layerCalls, -1, 0), SWATCH.shade)

  const groveWater = renderTerrain(t, smallMap({ tileset: 'lotus_grove', outside: 'water' }))
  assert.deepEqual(envAt(groveWater.layerCalls, -1, 0), SWATCH.night)

  // The other 4 explicit tilesets stay daytime even if tile.petals is in the legend.
  for (const id of ['harbor_cove', 'lotus_village', 'teahouse_interior', 'sunlit_meadow', 'beach', 'village', 'interior', 'meadow']) {
    const day = renderTerrain(t, { ...withPetals, tileset: id })
    assert.deepEqual(envAt(day.layerCalls, 0, 0), SWATCH.grass, id)
    assert.deepEqual(envAt(day.layerCalls, 3, 1), SWATCH.water, id)
    assert.deepEqual(envAt(day.layerCalls, 1, 2), SWATCH.cliff, id)
  }

  // Render every shipped map with its authored settings.
  for (const map of Object.values(maps)) {
    const viewMap = { ...map, indoor: !!map.indoor, width: map.tiles[0].length, height: map.tiles.length }
    const rendered = renderTerrain(t, viewMap)
    assert.ok(rendered.layerCalls.length > 0, map.name)
  }

  assert.throws(() => renderTerrain(t, smallMap({ tileset: 'bogus_set' })), /Missing Lotus tileset: bogus_set/)
})

test('exitArrowDir and exitArrowTurn match inferred defaults and explicit overrides in drawActors', () => {
  const size = { width: 10, height: 8 }
  // Inferred edge directions (with omitted w/h defaulting to 1).
  assert.equal(exitArrowDir({ x: 0, y: 3 }, size), 'left')
  assert.equal(exitArrowTurn({ x: 0, y: 3 }, size), -1)
  assert.equal(exitArrowDir({ x: 9, y: 3 }, size), 'right')
  assert.equal(exitArrowTurn({ x: 9, y: 3 }, size), 1)
  assert.equal(exitArrowDir({ x: 4, y: 7 }, size), 'down')
  assert.equal(exitArrowTurn({ x: 4, y: 7 }, size), 2)
  assert.equal(exitArrowDir({ x: 4, y: 0 }, size), 'up')
  assert.equal(exitArrowTurn({ x: 4, y: 0 }, size), 0)
  assert.equal(exitArrowDir({ x: 4, y: 4 }, size), 'up')
  assert.equal(exitArrowTurn({ x: 4, y: 4 }, size), 0)

  // Multi-tile edge footprints.
  assert.equal(exitArrowTurn({ x: 8, y: 2, w: 2, h: 1 }, size), 1)
  assert.equal(exitArrowTurn({ x: 3, y: 6, w: 2, h: 2 }, size), 2)

  // Explicit arrow overrides beat edge inference regardless of position.
  for (const [arrow, expectedTurn] of [['up', 0], ['right', 1], ['down', 2], ['left', -1]]) {
    assert.equal(exitArrowDir({ x: 0, y: 3, w: 1, h: 1, arrow }, size), arrow)
    assert.equal(exitArrowTurn({ x: 0, y: 3, w: 1, h: 1, arrow }, size), expectedTurn)
    assert.equal(exitArrowDir({ x: 4, y: 4, w: 1, h: 1, arrow }, size), arrow)
    assert.equal(exitArrowTurn({ x: 4, y: 4, w: 1, h: 1, arrow }, size), expectedTurn)
  }

  // drawActors applies exact rotation from exitArrowTurn for both inferred and overridden exits.
  const arrowAngle = entity => {
    const p = surface()
    drawActors(p, {
      map: { ...smallMap(), width: 10, height: 8 },
      player: { x: 5, y: 5, dir: 'down', asset: 'baba' },
      entities: [{ id: 'exit_test', name: '', asset: null, w: 1, h: 1, solid: false, tappable: false, ...entity }],
    }, 0, 0, SHEETS)
    const arrowIdx = p.calls.findIndex(c => c[0] === 'drawImage' && c[1] === SHEETS.village &&
      c[2] === ARROW[0] && c[3] === ARROW[1])
    assert.ok(arrowIdx > 0, 'arrow fixture drawn')
    const rotate = p.calls.slice(0, arrowIdx).findLast(c => c[0] === 'rotate')
    return rotate?.[1]
  }

  assert.equal(arrowAngle({ x: 0, y: 3 }), -Math.PI / 2)
  assert.equal(arrowAngle({ x: 0, y: 3, arrow: 'down' }), Math.PI)
  assert.equal(arrowAngle({ x: 4, y: 4, arrow: 'right' }), Math.PI / 2)
  assert.equal(arrowAngle({ x: 4, y: 7, arrow: 'up' }), 0)
  assert.equal(arrowAngle({ x: 9, y: 3, arrow: 'left' }), -Math.PI / 2)
})
