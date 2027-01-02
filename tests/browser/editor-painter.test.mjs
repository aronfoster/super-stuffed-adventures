import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { createServer } from 'vite'
import { openPage } from './game.mjs'

const shipped = Object.fromEntries(['maps', 'story'].map(name => [name, readFileSync(`src/data/${name}.json`, 'utf8')]))

let server
let cacheDir

before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'ssa-editor-painter-vite-'))
  server = await createServer({
    configFile: 'tools/editor/vite.config.mjs',
    cacheDir,
    server: { port: 0, open: false, watch: null },
  })
  await server.listen()
})

after(async () => {
  await server?.close()
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true })
})

/** Wait for two animation frames so canvas layout and rendering finish. */
async function waitPaint(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

/**
 * Sample rendered map pixels inside the room rectangle to prove actual art content is visible.
 * The sample covers 6x4 tiles, and the room is fitted to the window, so its size in pixels varies with
 * the fonts that wrap the toolbar. `painted` is the opaque share of it, and 0 if nothing could be sampled.
 */
async function sampleMapCanvas(canvas) {
  return canvas.evaluate(el => {
    const rect = el.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const ox = Number(el.dataset.originX), oy = Number(el.dataset.originY), cell = Number(el.dataset.cell)
    const sx = Math.max(0, Math.round((ox + cell) * dpr))
    const sy = Math.max(0, Math.round((oy + cell) * dpr))
    const sw = Math.max(0, Math.min(el.width - sx, Math.round(cell * 6 * dpr)))
    const sh = Math.max(0, Math.min(el.height - sy, Math.round(cell * 4 * dpr)))
    const ctx = el.getContext('2d')
    const data = sw && sh ? ctx.getImageData(sx, sy, sw, sh).data : []
    const colors = new Set()
    let opaque = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0) opaque++
      colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`)
    }
    return {
      width: el.width,
      height: el.height,
      rect: { width: Math.round(rect.width), height: Math.round(rect.height) },
      cell,
      sample: `${sw}x${sh}`,
      painted: data.length ? opaque / (sw * sh) : 0,
      uniqueColors: colors.size,
      patch: Array.from(data.slice(0, 64)),
    }
  })
}

async function cellPoint(canvas, x, y) {
  return canvas.evaluate((el, [cx, cy]) => {
    const { left, top } = el.getBoundingClientRect()
    const ox = Number(el.dataset.originX), oy = Number(el.dataset.originY), cell = Number(el.dataset.cell)
    return [left + ox + (cx + 0.5) * cell, top + oy + (cy + 0.5) * cell]
  }, [x, y])
}

async function openHarness(t, options) {
  const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} }, options)
  page.setDefaultTimeout(10_000)
  await page.route('**/__painter-harness__', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <link rel="stylesheet" href="/tools/editor/editor.css">
    <link rel="stylesheet" href="/tools/editor/tiles.css">
    <link rel="stylesheet" href="/tools/editor/objects.css">
  </head>
  <body style="margin:0;height:100vh;display:grid;">
    <div id="host" style="height:100vh;min-height:0;display:grid;"></div>
  </body>
</html>`,
  }))
  await page.goto(`${origin}/__painter-harness__`)
  return { page, origin }
}

describe('painter remount, brush sizes, tilesets and objects mode', { concurrency: 1 }, () => {
  test('repeat Tiles -> Dialogue -> Tiles remounts keep real pixels and responsive painting after edits and room switches', async t => {
    const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} })
    page.setDefaultTimeout(10_000)
    const maps = JSON.parse(shipped.maps)
    maps.zz_alpha = {
      name: 'Zz Alpha',
      tiles: Array.from({ length: 12 }, () => ','.repeat(14)),
      legend: { ',': { asset: 'tile.grass' }, p: { asset: 'tile.path', rate: 0.5 }, T: { asset: 'tile.tree', solid: true } },
      entities: [
        { id: 'zz_sign_a', name: 'Alpha Sign', x: 10, y: 8, asset: 'prop.sign', use: [{ steps: [{ t: 'say', text: 'Alpha hello.' }] }] },
      ],
    }
    maps.zz_beta = {
      name: 'Zz Beta',
      indoor: true,
      tiles: Array.from({ length: 10 }, () => '.'.repeat(12)),
      legend: { '.': { asset: 'tile.floor' }, '#': { asset: 'tile.wall', solid: true }, r: { asset: 'tile.rug' } },
      entities: [
        { id: 'zz_sign_b', name: 'Beta Sign', x: 8, y: 6, asset: 'prop.sign', use: [{ steps: [{ t: 'say', text: 'Beta hello.' }] }] },
      ],
    }
    const fixture = { maps: JSON.stringify(maps), story: shipped.story }
    await page.route(/\/src\/data\/(maps|story)\.json$/, route =>
      route.fulfill({ contentType: 'application/json', body: fixture[/(\w+)\.json$/.exec(route.request().url())[1]] }))
    await page.goto(`${origin}/tools/editor.html`)
    await page.locator('[data-tiles-canvas]').waitFor()
    await page.locator('#room').selectOption('zz_alpha')
    await page.locator('[data-tiles-status]').filter({ hasNotText: 'Loading game art' }).waitFor()
    await waitPaint(page)

    const canvas = page.locator('[data-tiles-canvas]')
    const initial = await sampleMapCanvas(canvas)
    assert.ok(initial.rect.width >= 500 && initial.rect.height >= 300)
    assert.ok(initial.uniqueColors > 15, `initial canvas should show rich tile art, got ${initial.uniqueColors}`)

    // Paint a tile before switching tabs.
    await page.locator('[data-tiles-swatch="T"]').tap()
    await page.mouse.click(...await cellPoint(canvas, 4, 5))
    await waitPaint(page)
    assert.match(await page.locator('#undo').getAttribute('title'), /^Undo: Paint/)

    // Repeat remount across Dialogue (including edits and room switch) and assert pixel content + responsive painting.
    for (let round = 0; round < 3; round++) {
      await page.getByRole('tab', { name: 'Dialogue' }).tap()
      await page.locator('[data-dialogue-root]').waitFor()
      if (round === 0) {
        await page.locator('.dlg-editor textarea').first().fill('Synthetic round edit')
      } else if (round === 1) {
        await page.locator('#room').selectOption('zz_beta')
      } else {
        await page.locator('#room').selectOption('zz_alpha')
      }

      await page.getByRole('tab', { name: 'Tiles' }).tap()
      await canvas.waitFor()
      await waitPaint(page)

      const sample = await sampleMapCanvas(canvas)
      assert.ok(sample.rect.width >= 500 && sample.rect.height >= 300, `round ${round}: collapsed canvas`)
      assert.ok(sample.painted > 0.99 && sample.uniqueColors > 12,
        `round ${round}: blank/flat canvas (${sample.uniqueColors} colors, ${sample.painted} of ${sample.sample} px painted)`)

      // Responsive painting after remount: one tap -> one undoable edit (no duplicate handlers).
      const beforeUndo = await page.locator('#undo').getAttribute('title')
      const targetChar = round === 1 ? 'r' : 'p'
      await page.locator(`[data-tiles-swatch="${targetChar}"]`).tap()
      const [px, py] = await cellPoint(canvas, 2 + round, 3)
      await page.mouse.click(px, py)
      await waitPaint(page)
      const afterUndo = await page.locator('#undo').getAttribute('title')
      assert.match(afterUndo, /^Undo: Paint/, `round ${round}: painting did not commit after remount`)
      await page.getByRole('button', { name: 'Undo', exact: true }).tap()
      await waitPaint(page)
      assert.equal(await page.locator('#undo').getAttribute('title'), beforeUndo, `round ${round}: single tap created duplicate edits`)
    }
  })

  test('square brush sizes preview footprint, clip edges, commit one undo per stroke and stay responsive on 128x128', async t => {
    const { page } = await openHarness(t)
    await page.evaluate(async () => {
      const { mount } = await import('/tools/editor/tiles.mjs')
      const makeRoom = (w, h) => ({
        name: `Synthetic ${w}x${h}`,
        tiles: Array.from({ length: h }, () => ','.repeat(w)),
        legend: {
          ',': { asset: 'tile.grass' },
          p: { asset: 'tile.path', rate: 0.5 },
          T: { asset: 'tile.tree', solid: true },
        },
        entities: [],
      })
      window.__state = {
        roomId: 'small',
        maps: { small: makeRoom(10, 8), big: makeRoom(128, 128) },
        story: { scenes: {} },
      }
      window.__edits = []
      window.__api = {
        get: () => window.__state,
        edit(label, fn) { window.__edits.push(label); fn({ maps: window.__state.maps, story: window.__state.story }) },
        selectRoom(id) { window.__state.roomId = id; window.__tab.refresh() },
        message() {},
      }
      window.__tab = mount(document.getElementById('host'), window.__api)
    })
    await page.locator('[data-tiles-status]').filter({ hasNotText: 'Loading game art' }).waitFor()
    await waitPaint(page)

    const canvas = page.locator('[data-tiles-canvas]')
    for (const n of ['1', '3', '5', '7']) {
      assert.ok(await page.locator(`[data-tiles-brush-size="${n}"]`).isVisible(), `brush size ${n}x${n} should be visible`)
    }

    // Select 3x3 brush and paint with Path ('p') starting at corner (0, 0) and dragging to (3, 0).
    await page.locator('[data-tiles-swatch="p"]').click()
    await page.locator('[data-tiles-brush-size="3"]').click()
    assert.equal(await page.locator('[data-tiles-brush-size="3"]').getAttribute('aria-pressed'), 'true')

    // Hovering updates the canvas with the 3x3 brush footprint preview (including neighbor tile (3, 3)).
    const readCell = (tx, ty) => canvas.evaluate((el, [x, y]) => {
      const dpr = window.devicePixelRatio || 1
      const ox = Number(el.dataset.originX), oy = Number(el.dataset.originY), cell = Number(el.dataset.cell)
      const sx = Math.round((ox + x * cell) * dpr), sy = Math.round((oy + y * cell) * dpr)
      const sz = Math.max(4, Math.round(cell * dpr))
      return Array.from(el.getContext('2d').getImageData(sx, sy, sz, sz).data)
    }, [tx, ty])
    const neighborBefore = await readCell(3, 3)
    const startPt = await cellPoint(canvas, 0, 0)
    const endPt = await cellPoint(canvas, 3, 0)
    await page.mouse.move(...await cellPoint(canvas, 4, 4))
    await waitPaint(page)
    const neighborDuring = await readCell(3, 3)
    assert.notDeepEqual(neighborBefore, neighborDuring, 'hovering at (4,4) with 3x3 brush should preview at neighbor (3,3)')

    // Drag across top-left edge: clipped at row 0 and col 0, committed as one undo step.
    await page.mouse.move(...startPt)
    await page.mouse.down()
    await page.mouse.move(...endPt, { steps: 5 })
    await page.mouse.up()
    await waitPaint(page)

    const smallResult = await page.evaluate(() => ({
      edits: window.__edits.slice(),
      row0: window.__state.maps.small.tiles[0],
      row1: window.__state.maps.small.tiles[1],
      row2: window.__state.maps.small.tiles[2],
    }))
    assert.equal(smallResult.edits.length, 1, 'entire drag stroke should be one undo step')
    assert.equal(smallResult.row0, 'ppppp,,,,,')
    assert.equal(smallResult.row1, 'ppppp,,,,,')
    assert.equal(smallResult.row2, ',,,,,,,,,,')

    // Switch to 128x128 room and drag a 5x5 brush across 20 pointer steps smoothly.
    await page.evaluate(() => window.__api.selectRoom('big'))
    await waitPaint(page)
    await page.locator('[data-tiles-brush-size="5"]').click()
    const t0 = Date.now()
    const a = await cellPoint(canvas, 10, 10)
    const b = await cellPoint(canvas, 90, 60)
    await page.mouse.move(...a)
    await page.mouse.down()
    await page.mouse.move(...b, { steps: 20 })
    await page.mouse.up()
    await waitPaint(page)
    const elapsed = Date.now() - t0

    const bigResult = await page.evaluate(() => {
      const tiles = window.__state.maps.big.tiles
      const painted = tiles.join('').split('').filter(c => c === 'p').length
      return { edits: window.__edits.length, painted, atStart: tiles[10][10], atEnd: tiles[60][90] }
    })
    assert.equal(bigResult.edits, 2, '128x128 drag should be one undo step')
    assert.ok(bigResult.painted > 400, `expected wide 5x5 swath on 128x128, got ${bigResult.painted}`)
    assert.equal(bigResult.atStart, 'p')
    assert.equal(bigResult.atEnd, 'p')
    assert.ok(elapsed < 4000, `128x128 20-step drag took ${elapsed}ms`)
    const bigSample = await sampleMapCanvas(canvas)
    assert.ok(bigSample.uniqueColors > 5)
    await page.evaluate(() => window.__tab.destroy())
  })

  test('api.palette filters swatches, tileset/outside refresh on same room ID, and exits share arrow direction', async t => {
    const { page } = await openHarness(t)
    await page.evaluate(async () => {
      const { mount } = await import('/tools/editor/tiles.mjs')
      window.__palette = [',', 'p']
      window.__state = {
        roomId: 'garden',
        maps: {
          garden: {
            name: 'Synthetic Garden',
            tileset: 'sunlit_meadow',
            outside: 'water',
            tiles: [',,,,,,,,', ',,,,,,,,', ',,,,,,,,', ',,,,,,,,', ',,,,,,,,', ',,,,,,,,'],
            legend: {
              ',': { asset: 'tile.grass' },
              p: { asset: 'tile.path', rate: 0.5 },
              w: { asset: 'tile.water', solid: true },
            },
            entities: [
              { id: 'exit_garden', x: 3, y: 2, w: 1, h: 1, solid: false, arrow: 'left', touch: [{ steps: [{ t: 'travel', to: { map: 'garden', x: 1, y: 1 } }] }] },
            ],
          },
        },
        story: { scenes: {} },
      }
      window.__tab = mount(document.getElementById('host'), {
        get: () => window.__state,
        palette: () => window.__palette,
        edit(_, fn) { fn({ maps: window.__state.maps, story: window.__state.story }) },
        selectRoom() {},
        message() {},
      })
    })
    await page.locator('[data-tiles-status]').filter({ hasNotText: 'Loading game art' }).waitFor()
    await waitPaint(page)

    const swatches = () => page.locator('[data-tiles-swatch]').evaluateAll(els => els.map(e => e.dataset.tilesSwatch))
    assert.deepEqual(await swatches(), [',', 'p'], 'swatches should match api.palette()')

    const canvas = page.locator('[data-tiles-canvas]')
    const sampleTile = (tx, ty) => canvas.evaluate((el, [x, y]) => {
      const dpr = window.devicePixelRatio || 1
      const ox = Number(el.dataset.originX), oy = Number(el.dataset.originY), cell = Number(el.dataset.cell)
      const sx = Math.round((ox + x * cell) * dpr), sy = Math.round((oy + y * cell) * dpr)
      const sz = Math.max(4, Math.round(cell * dpr))
      return Array.from(el.getContext('2d').getImageData(sx, sy, sz, sz).data)
    }, [tx, ty])

    const dayGrass = await sampleTile(1, 1)
    const arrowLeft = await sampleTile(3, 2)

    // Switch tileset, outside, palette and exit arrow on the SAME room ID and call refresh().
    await page.evaluate(() => {
      window.__palette = ['w', ',']
      const map = window.__state.maps.garden
      map.tileset = 'lotus_grove'
      map.outside = 'darkness'
      map.entities[0].arrow = 'right'
      window.__tab.refresh()
    })
    await waitPaint(page)

    assert.deepEqual(await swatches(), ['w', ','], 'swatches should update when api.palette() changes on same room ID')
    const duskGrass = await sampleTile(1, 1)
    const arrowRight = await sampleTile(3, 2)
    assert.notDeepEqual(dayGrass, duskGrass, 'tileset change on same room ID should repaint terrain with dusk palette')
    assert.notDeepEqual(arrowLeft, arrowRight, 'exit arrow override should rotate the rendered exit arrow')

    // Resizing the SAME room ID and removing the picked letter from palette refits and updates active swatch.
    const zoomBeforeResize = Number(await canvas.getAttribute('data-zoom'))
    await page.locator('[data-tiles-swatch="w"]').click()
    await page.evaluate(() => {
      window.__palette = [',', 'p']
      const map = window.__state.maps.garden
      map.tiles = Array.from({ length: 64 }, () => ','.repeat(64))
      window.__tab.refresh()
    })
    await waitPaint(page)
    const zoomAfterResize = Number(await canvas.getAttribute('data-zoom'))
    assert.ok(zoomAfterResize < zoomBeforeResize, `resizing same room to 64x64 should refit (${zoomBeforeResize} -> ${zoomAfterResize})`)
    assert.equal(await page.locator('[data-tiles-swatch][aria-checked="true"]').getAttribute('data-tiles-swatch'), ',')
    await page.evaluate(() => window.__tab.destroy())
  })

  test('Inspect offers Edit object and Objects mode shares canvas with pick routing, selection outline and portrait usability', async t => {
    const { page } = await openHarness(t, { viewport: { width: 800, height: 1280 } })
    await page.evaluate(async () => {
      const { mount } = await import('/tools/editor/tiles.mjs')
      window.__shownObjects = []
      window.__state = {
        roomId: 'yard',
        maps: {
          yard: {
            name: 'Synthetic Yard',
            tiles: ['wwwwwwwwww', 'w,,,,,,,,w', 'w,,,,,,,,w', 'w,,,,,,,,w', 'w,,,,,,,,w', 'w,,,,,,,,w', 'wwwwwwwwww'],
            legend: { ',': { asset: 'tile.grass' }, w: { asset: 'tile.water', solid: true } },
            entities: [
              { id: 'sign_a', name: 'North Sign', x: 2, y: 2, asset: 'prop.sign', use: [{ steps: [{ t: 'say', text: 'North.' }] }] },
              { id: 'sign_b', name: 'East Sign', x: 7, y: 3, asset: 'prop.sign', use: [{ steps: [{ t: 'say', text: 'East.' }] }] },
            ],
          },
        },
        story: { scenes: {}, quests: {} },
      }
      window.__api = {
        get: () => window.__state,
        edit(_, fn) { fn({ maps: window.__state.maps, story: window.__state.story }) },
        selectRoom() {},
        message() {},
        showObjects(id) { window.__shownObjects.push(id) },
        showDialogue() {},
      }
      window.__tab = mount(document.getElementById('host'), window.__api)
    })
    await page.locator('[data-tiles-status]').filter({ hasNotText: 'Loading game art' }).waitFor()
    await waitPaint(page)

    // Inspect an entity in Tiles mode and click Edit object.
    const canvas = page.locator('[data-tiles-canvas]')
    await page.locator('[data-tiles-tool="inspect"]').tap()
    await page.touchscreen.tap(...await cellPoint(canvas, 2, 2))
    await page.locator('[data-tiles-edit-object="sign_a"]').tap()
    assert.deepEqual(await page.evaluate(() => window.__shownObjects), ['sign_a'])

    // Remount same canvas in Objects mode with initial entityId.
    await page.evaluate(async () => {
      window.__tab.destroy()
      const { mount } = await import('/tools/editor/tiles.mjs')
      window.__tab = mount(document.getElementById('host'), window.__api, { objects: true, entityId: 'sign_a' })
    })
    await waitPaint(page)

    const panel = page.locator('.ssa-objects')
    await panel.locator('header h2').filter({ hasText: 'North Sign' }).waitFor()
    assert.equal(await page.locator('[data-tiles-tool]').count(), 0, 'paint tools should not appear in Objects mode')
    assert.equal(await page.locator('[data-tiles-brush-size]').count(), 0, 'brush sizes should not appear in Objects mode')
    assert.ok(await page.locator('[data-tiles-zoom="in"]').isVisible(), 'zoom controls should stay visible')
    assert.ok(await page.locator('[data-tiles-layer="grid"]').isVisible(), 'layer controls should stay visible')

    // Portrait usability check (800x1280) and landscape usability check (1280x800).
    const panelBox = await panel.boundingBox()
    const canvasBox = await canvas.boundingBox()
    assert.ok(panelBox.width >= 280 && panelBox.height >= 280, `portrait panel too small: ${panelBox.width}x${panelBox.height}`)
    assert.ok(canvasBox.width >= 280 && canvasBox.height >= 160, `portrait canvas too small: ${canvasBox.width}x${canvasBox.height}`)
    assert.equal(await panel.evaluate(el => el.scrollWidth > el.clientWidth), false)

    await page.setViewportSize({ width: 1280, height: 800 })
    await waitPaint(page)
    const landPanel = await panel.boundingBox()
    const landCanvas = await canvas.boundingBox()
    assert.ok(landPanel.width >= 300 && landPanel.height >= 500, `landscape panel too small: ${landPanel.width}x${landPanel.height}`)
    assert.ok(landCanvas.width >= 600 && landCanvas.height >= 400, `landscape canvas too small: ${landCanvas.width}x${landCanvas.height}`)

    // Tapping map routes to pick(), updates selection outline, and does NOT paint tiles.
    const readCell = (tx, ty) => canvas.evaluate((el, [x, y]) => {
      const dpr = window.devicePixelRatio || 1
      const ox = Number(el.dataset.originX), oy = Number(el.dataset.originY), cell = Number(el.dataset.cell)
      const sx = Math.round((ox + x * cell) * dpr), sy = Math.round((oy + y * cell) * dpr)
      const sz = Math.max(4, Math.round(cell * dpr))
      return Array.from(el.getContext('2d').getImageData(sx, sy, sz, sz).data)
    }, [tx, ty])
    const eastBeforeSelect = await readCell(7, 3)
    const tilesBefore = await page.evaluate(() => window.__state.maps.yard.tiles.slice())
    await page.touchscreen.tap(...await cellPoint(canvas, 7, 3))
    await panel.locator('header h2').filter({ hasText: 'East Sign' }).waitFor()
    await waitPaint(page)
    const eastAfterSelect = await readCell(7, 3)
    assert.notDeepEqual(eastBeforeSelect, eastAfterSelect, 'selecting an object should draw its selected outline on the map')
    assert.deepEqual(await page.evaluate(() => window.__state.maps.yard.tiles), tilesBefore, 'tapping in Objects mode must not paint tiles')

    // Moving an object via Move on map triggers redraw() and updates rendered pixels.
    const destBeforeMove = await readCell(4, 4)
    await panel.getByRole('button', { name: 'Move on map', exact: true }).tap()
    await page.touchscreen.tap(...await cellPoint(canvas, 4, 4))
    await waitPaint(page)
    const moved = await page.evaluate(() => window.__state.maps.yard.entities.find(e => e.id === 'sign_b'))
    assert.deepEqual([moved.x, moved.y], [4, 4])
    const destAfterMove = await readCell(4, 4)
    assert.notDeepEqual(destBeforeMove, destAfterMove, 'redraw() after moving an object should repaint the map')
    await page.evaluate(() => window.__tab.destroy())
  })

  test('412x915 portrait editor keeps usable painted canvas and working brush before and after Dialogue -> Tiles', async t => {
    const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} }, { viewport: { width: 412, height: 915 } })
    page.setDefaultTimeout(10_000)
    const maps = JSON.parse(shipped.maps)
    maps.zz_phone = {
      name: 'Zz Phone',
      tiles: Array.from({ length: 12 }, () => ','.repeat(14)),
      legend: { ',': { asset: 'tile.grass' }, p: { asset: 'tile.path', rate: 0.5 }, T: { asset: 'tile.tree', solid: true } },
      entities: [
        { id: 'zz_phone_sign', name: 'Phone Sign', x: 10, y: 8, asset: 'prop.sign', use: [{ steps: [{ t: 'say', text: 'Phone test.' }] }] },
      ],
    }
    maps.harbor_cove.entities.push({
      id: 'exit_cove_zz_phone', x: 1, y: 1, w: 1, h: 1, solid: false,
      touch: [{ steps: [{ t: 'travel', to: { map: 'zz_phone', x: 2, y: 2, dir: 'down' } }] }],
    })
    const fixture = { maps: JSON.stringify(maps), story: shipped.story }
    await page.route(/\/src\/data\/(maps|story)\.json$/, route =>
      route.fulfill({ contentType: 'application/json', body: fixture[/(\w+)\.json$/.exec(route.request().url())[1]] }))
    await page.goto(`${origin}/tools/editor.html`)
    await page.locator('[data-tiles-canvas]').waitFor()
    await page.locator('[data-tiles-status]').filter({ hasNotText: 'Loading game art' }).waitFor()
    await waitPaint(page)

    const canvas = page.locator('[data-tiles-canvas]')
    const checkUsableCanvas = async label => {
      const sample = await sampleMapCanvas(canvas)
      assert.ok(sample.height >= 100 && sample.rect.height >= 100,
        `${label}: canvas height collapsed (${sample.rect.width}x${sample.rect.height}, bitmap ${sample.width}x${sample.height})`)
      assert.ok(sample.painted > 0.99 && sample.uniqueColors > 12,
        `${label}: canvas missing painted art (${sample.uniqueColors} colors, ${sample.painted} of ${sample.sample} px painted)`)
      // A tap in a test can scroll to parts that a person cannot, so check that nothing is cut off.
      const cut = await page.locator('.st-body').evaluate(el => el.scrollHeight - el.clientHeight)
      assert.ok(cut <= 1, `${label}: ${cut}px of the map and palette cannot be reached`)
      const [hx, hy] = await cellPoint(canvas, 5, 5)
      const hitTag = await page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y)
        return el ? `${el.tagName}.${el.className}` : 'none'
      }, [hx, hy])
      assert.equal(hitTag, 'CANVAS.st-canvas', `${label}: canvas obscured at (${Math.round(hx)},${Math.round(hy)}) by ${hitTag}`)
    }

    // Initial open on 412x915 must already show a real, unobscured painted canvas (not collapsed to 1px).
    await checkUsableCanvas('initial 412x915')

    await page.locator('#room').selectOption('zz_phone')
    await waitPaint(page)
    await checkUsableCanvas('synthetic room 412x915')

    // Go to Dialogue and back to Tiles; canvas must remain usable and brush painting must work.
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.locator('[data-dialogue-root]').waitFor()
    await page.getByRole('tab', { name: 'Tiles' }).tap()
    await canvas.waitFor()
    await waitPaint(page)
    await checkUsableCanvas('after Dialogue -> Tiles 412x915')

    await page.locator('[data-tiles-brush-size="3"]').tap()
    await page.locator('[data-tiles-swatch="p"]').tap()
    const [px, py] = await cellPoint(canvas, 5, 5)
    await page.touchscreen.tap(px, py)
    await waitPaint(page)
    assert.match(await page.locator('#undo').getAttribute('title'), /^Undo: Paint 9 tiles/)
  })

  test('a lifted finger leaves no brush preview over what Undo brings back, and a mouse keeps its own', async t => {
    const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} })
    page.setDefaultTimeout(10_000)
    const maps = JSON.parse(shipped.maps)
    maps.zz_touch = { name: 'Zz Touch', tiles: Array(14).fill(','.repeat(24)), legend: { ',': { asset: 'tile.grass' }, w: { asset: 'tile.water', solid: true } }, entities: [] }
    const fixture = { maps: JSON.stringify(maps), story: shipped.story }
    await page.route(/\/src\/data\/(maps|story)\.json$/, route =>
      route.fulfill({ contentType: 'application/json', body: fixture[/(\w+)\.json$/.exec(route.request().url())[1]] }))
    await page.goto(`${origin}/tools/editor.html`)
    await page.locator('[data-tiles-status]').filter({ hasNotText: 'Loading game art' }).waitFor()
    await page.locator('#room').selectOption('zz_touch')
    await page.locator('[data-tiles-swatch="w"]').tap()
    await page.locator('[data-tiles-brush-size="3"]').tap()
    await waitPaint(page)
    const canvas = page.locator('[data-tiles-canvas]')
    /** Every pixel of the 5x5 tiles around (8, 6). */
    const around = async () => {
      await waitPaint(page)
      return canvas.evaluate(el => {
        const ratio = el.width / el.clientWidth
        const { originX, originY, cell } = el.dataset
        return el.getContext('2d').getImageData((+originX + 6 * cell) * ratio, (+originY + 4 * cell) * ratio, 5 * cell * ratio, 5 * cell * ratio).data.join()
      })
    }
    const undo = page.getByRole('button', { name: 'Undo', exact: true })
    const grass = await around()
    await page.touchscreen.tap(...await cellPoint(canvas, 8, 6))
    assert.match(await undo.getAttribute('title'), /^Undo: Paint 9 tiles/)
    assert.ok(await around() !== grass, 'the tap painted')
    await undo.tap()
    assert.ok(await around() === grass, 'Undo shows the grass again, with no preview on it')

    await page.mouse.move(...await cellPoint(canvas, 8, 6))
    assert.ok(await around() !== grass, 'a mouse shows a preview')
    await page.mouse.down()
    await page.mouse.up()
    await page.keyboard.press('Control+z')
    assert.ok(await undo.isDisabled())
    assert.ok(await around() !== grass, 'the preview stays under a resting mouse')
    await page.mouse.move(2, 2)
    assert.ok(await around() === grass)
  })

  test('painting terrain previews borders automatically and decorations render and open in Objects', async t => {
    const { page } = await openHarness(t)
    await page.evaluate(async () => {
      const { mount } = await import('/tools/editor/tiles.mjs')
      window.__shownObjects = []
      window.__state = {
        roomId: 'meadow_room',
        maps: {
          meadow_room: {
            name: 'Synthetic Borders',
            tileset: 'meadow',
            tiles: Array.from({ length: 8 }, () => ','.repeat(10)),
            legend: {
              ',': { asset: 'tile.grass' },
              p: { asset: 'tile.path', rate: 0.5 },
              w: { asset: 'tile.water', solid: true },
            },
            decor: [{ id: 'decor_sample_rug', asset: 'decor.rug', x: 6, y: 1, w: 3, h: 2 }],
            entities: [],
          },
        },
        story: { scenes: {} },
      }
      window.__api = {
        get: () => window.__state,
        edit(_, fn) { fn({ maps: window.__state.maps, story: window.__state.story }) },
        selectRoom() {},
        message() {},
        showObjects(id) { window.__shownObjects.push(id) },
      }
      window.__tab = mount(document.getElementById('host'), window.__api)
    })
    await page.locator('[data-tiles-status]').filter({ hasNotText: 'Loading game art' }).waitFor()
    await waitPaint(page)

    const canvas = page.locator('[data-tiles-canvas]')
    const readCell = (tx, ty) => canvas.evaluate((el, [x, y]) => {
      const dpr = window.devicePixelRatio || 1
      const ox = Number(el.dataset.originX), oy = Number(el.dataset.originY), cell = Number(el.dataset.cell)
      const sx = Math.round((ox + x * cell) * dpr), sy = Math.round((oy + y * cell) * dpr)
      const sz = Math.max(4, Math.round(cell * dpr))
      return Array.from(el.getContext('2d').getImageData(sx, sy, sz, sz).data)
    }, [tx, ty])

    // Paint a 2-tile path stroke: live drag previews terrain + borders, and extending downward updates (2,3)'s south border.
    const beforePath = await readCell(2, 3)
    await page.locator('[data-tiles-swatch="p"]').click()
    await page.mouse.move(...await cellPoint(canvas, 2, 3))
    await page.mouse.down()
    await page.mouse.move(...await cellPoint(canvas, 3, 3), { steps: 2 })
    await waitPaint(page)
    const duringDrag = await readCell(2, 3)
    assert.notDeepEqual(duringDrag, beforePath, 'live brush stroke previews painted terrain and borders')
    await page.mouse.up()
    await page.mouse.move(...await cellPoint(canvas, 0, 0))
    await waitPaint(page)

    // Extending the path downward removes the south border on (2,3), proving borders update automatically.
    const twoTilePath = await readCell(2, 3)
    await page.mouse.click(...await cellPoint(canvas, 2, 4))
    await page.mouse.move(...await cellPoint(canvas, 0, 0))
    await waitPaint(page)
    const threeTilePath = await readCell(2, 3)
    assert.notDeepEqual(threeTilePath, twoTilePath, 'border on (2,3) updates automatically when neighbor (2,4) becomes path')

    // Inspecting a decoration opens its card and routes Edit decoration to Objects.
    await page.locator('[data-tiles-tool="inspect"]').click()
    await page.mouse.click(...await cellPoint(canvas, 7, 2))
    await page.locator('[data-tiles-edit-decor="decor_sample_rug"]').click()
    assert.deepEqual(await page.evaluate(() => window.__shownObjects), ['decor_sample_rug'])
    await page.evaluate(() => window.__tab.destroy())
  })
})
