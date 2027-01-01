import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { createServer } from 'vite'
import { openPage } from './game.mjs'

const shippedFiles = {
  maps: JSON.parse(readFileSync('src/data/maps.json', 'utf8')),
  story: JSON.parse(readFileSync('src/data/story.json', 'utf8')),
}

let server
let cacheDir

before(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'ssa-editor-rendering-vite-'))
  server = await createServer({
    configFile: 'tools/editor/vite.config.mjs',
    cacheDir,
    server: { port: 0, open: false, watch: null },
    plugins: [{
      name: 'render-test-host',
      configureServer(srv) {
        srv.middlewares.use('/__render-host__', (_req, res) => {
          res.setHeader('content-type', 'text/html; charset=utf-8')
          res.end('<!doctype html><html><head><link rel="icon" href="/heart.svg"></head><body style="margin:0"><div id="world" style="width:640px;height:400px"></div></body></html>')
        })
      },
    }],
  })
  await server.listen()
})

after(async () => {
  await server?.close()
  if (cacheDir) await rm(cacheDir, { recursive: true, force: true })
})

/** Sample the RGB average of a small box on a canvas. */
async function sampleRgb(canvas, x, y, w = 8, h = 8) {
  return canvas.evaluate((el, [sx, sy, sw, sh]) => {
    const ctx = el.getContext('2d')
    const { data } = ctx.getImageData(sx, sy, sw, sh)
    let r = 0, g = 0, b = 0
    const n = data.length / 4
    for (let i = 0; i < data.length; i += 4) {
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
    }
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
  }, [x, y, w, h])
}

/** Snapshot raw pixel bytes of a canvas rectangle for exact visual diffing. */
async function readPatch(canvas, x, y, w, h) {
  return canvas.evaluate((el, [sx, sy, sw, sh]) =>
    Array.from(el.getContext('2d').getImageData(sx, sy, sw, sh).data), [x, y, w, h])
}

function rgbDistance(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

function makeRoom(overrides = {}) {
  return {
    name: 'Render Test',
    tiles: [
      ',,,,,,,,',
      ',,,,,,,,',
      ',,,,,,,,',
      ',,,,,,,,',
      ',,,,,,,,',
      ',,,,,,,,',
    ],
    legend: {
      ',': { asset: 'tile.grass' },
    },
    entities: [
      {
        id: 'exit_render_test',
        x: 3,
        y: 0,
        w: 1,
        h: 1,
        solid: false,
        touch: [{ steps: [{ t: 'travel', to: { map: 'harbor_cove', x: 12, y: 8, dir: 'down' } }] }],
      },
    ],
    ...overrides,
  }
}

async function openPlaytest(page, origin, room) {
  const files = {
    maps: { ...structuredClone(shippedFiles.maps), room_render_test: room },
    story: structuredClone(shippedFiles.story),
  }
  await page.evaluate(({ files, origin }) => {
    document.body.innerHTML = ''
    document.body.style.margin = '0'
    const frame = document.createElement('iframe')
    frame.style.cssText = 'width:100vw;height:100vh;border:0;display:block;'
    frame.playtest = { files, roomId: 'room_render_test' }
    frame.src = `${origin}/tools/editor/playtest.html`
    document.body.append(frame)
  }, { files, origin })
  const frame = page.frameLocator('iframe')
  await frame.getByRole('button', { name: 'Menu' }).waitFor()
  const canvas = frame.locator('#world canvas')
  await canvas.waitFor()
  // Wait for two animation frames so Phaser has painted the map onto the viewport canvas.
  await canvas.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  return { frame, canvas }
}

describe('editor rendering in playtest and map renderer', () => {
  test('playtest renders distinct map.outside surrounds, explicit map.tileset dusk, and entity.arrow overrides', async t => {
    const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} })
    page.setDefaultTimeout(10_000)
    await page.goto(`${origin}/__render-host__`)

    // 1. Verify off-map camera corner (4, 4) renders distinct visual surrounds for every named outside choice.
    const corners = {}
    const defaultCanvas = (await openPlaytest(page, origin, makeRoom())).canvas
    const defaultCorner = await sampleRgb(defaultCanvas, 4, 4, 16, 16)
    for (const outside of ['water', 'grass', 'sand', 'darkness', 'floor']) {
      const { canvas } = await openPlaytest(page, origin, makeRoom({ outside }))
      corners[outside] = await sampleRgb(canvas, 4, 4, 16, 16)
    }

    // Omitted outdoor outside matches explicit 'water'.
    assert.deepEqual(defaultCorner, corners.water)
    // Every pair of distinct surrounds produces visibly distinct off-map pixels.
    const names = Object.keys(corners)
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const a = names[i], b = names[j]
        assert.ok(rgbDistance(corners[a], corners[b]) > 15,
          `expected ${a} ${JSON.stringify(corners[a])} and ${b} ${JSON.stringify(corners[b])} to differ`)
      }
    }
    // Darkness is dark; water is bluer than grass; grass is greener than sand.
    assert.ok(corners.darkness[0] + corners.darkness[1] + corners.darkness[2] < 160, `darkness ${JSON.stringify(corners.darkness)}`)
    assert.ok(corners.water[2] > corners.water[0], `water is blue-leaning ${JSON.stringify(corners.water)}`)
    assert.ok(corners.grass[1] > corners.grass[0] && corners.grass[1] > corners.grass[2], `grass is green ${JSON.stringify(corners.grass)}`)

    // 2. Verify explicit map.tileset controls dusk independently of tile.petals in legend.
    const { canvas: groveCanvas } = await openPlaytest(page, origin, makeRoom({
      tileset: 'lotus_grove',
      outside: 'grass',
    }))
    const groveOutside = await sampleRgb(groveCanvas, 4, 4, 16, 16)
    // lotus_grove dusk uses shade (darker/cooler) instead of daytime grass.
    assert.ok(rgbDistance(groveOutside, corners.grass) > 20,
      `lotus_grove grass surround ${JSON.stringify(groveOutside)} should differ from day grass ${JSON.stringify(corners.grass)}`)

    const { canvas: meadowPetalsCanvas } = await openPlaytest(page, origin, makeRoom({
      tileset: 'sunlit_meadow',
      outside: 'grass',
      legend: { ',': { asset: 'tile.grass' }, '*': { asset: 'tile.petals' } },
    }))
    const meadowPetalsOutside = await sampleRgb(meadowPetalsCanvas, 4, 4, 16, 16)
    assert.deepEqual(meadowPetalsOutside, corners.grass,
      'explicit sunlit_meadow stays daytime even when tile.petals is in legend')

    // 3. Verify entity.arrow overrides the rendered exit arrow rotation in real Phaser canvas.
    // On an 8x6 map centered in 1280x800 (scale=4 -> 320x200 viewport), map top-left is at (96, 52)
    // so tile (3, 0) spans [144..160, 52..68]. Sample the 16x16 exit tile for each arrow direction.
    const arrowPatches = {}
    for (const arrow of ['up', 'right', 'down', 'left']) {
      const room = makeRoom({ outside: 'darkness' })
      room.entities[0].arrow = arrow
      const { canvas } = await openPlaytest(page, origin, room)
      const [originX, originY] = await canvas.evaluate(el => [
        Math.round((el.width - 8 * 16) / 2),
        Math.round((el.height - 6 * 16) / 2),
      ])
      arrowPatches[arrow] = await readPatch(canvas, originX + 3 * 16, originY, 16, 16)
    }
    assert.notDeepEqual(arrowPatches.up, arrowPatches.down)
    assert.notDeepEqual(arrowPatches.up, arrowPatches.right)
    assert.notDeepEqual(arrowPatches.up, arrowPatches.left)
    assert.notDeepEqual(arrowPatches.left, arrowPatches.right)
  })

  test('map renderer cache rebuilds static terrain when outside or tileset changes on the same map ID', async t => {
    const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} })
    page.setDefaultTimeout(10_000)
    await page.goto(`${origin}/__render-host__`)

    const result = await page.evaluate(async () => {
      const [{ createMapRenderer }, { lotusArt }] = await Promise.all([
        import('/src/map/index.ts'),
        import('/src/art/lotus/index.ts'),
      ])
      const world = document.getElementById('world')
      const renderer = await createMapRenderer(world, { reducedMotion: true, art: lotusArt })
      const waitPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const cornerRgb = () => {
        const ctx = world.querySelector('canvas').getContext('2d')
        const { data } = ctx.getImageData(4, 4, 16, 16)
        let r = 0, g = 0, b = 0
        for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2] }
        const n = data.length / 4
        return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
      }
      const tiles = ['cccc', 'cccc', 'cccc', 'cccc']
      const legend = { c: { asset: 'tile.grass' } }
      const baseView = (extra = {}) => ({
        mode: 'explore',
        danger: null,
        map: { id: 'same_room', name: 'Same', indoor: false, width: 4, height: 4, tiles, legend, ...extra },
        player: { x: 1, y: 1, dir: 'down', asset: 'baba' },
        entities: [],
        backdrop: null, say: null, choices: [], card: null, shop: null, battle: null,
        party: [], slots: {}, bag: [], gold: 0, quests: [], canSave: true,
      })

      renderer.showMap(baseView({ outside: 'water' }))
      await waitPaint()
      const waterRgb = cornerRgb()

      renderer.showMap(baseView({ outside: 'darkness' }))
      await waitPaint()
      const darkRgb = cornerRgb()

      renderer.showMap(baseView({ outside: 'grass', tileset: 'sunlit_meadow' }))
      await waitPaint()
      const dayGrassRgb = cornerRgb()

      renderer.showMap(baseView({ outside: 'grass', tileset: 'lotus_grove' }))
      await waitPaint()
      const duskGrassRgb = cornerRgb()

      renderer.destroy()
      return { waterRgb, darkRgb, dayGrassRgb, duskGrassRgb }
    })

    assert.ok(rgbDistance(result.waterRgb, result.darkRgb) > 30,
      `water ${JSON.stringify(result.waterRgb)} -> darkness ${JSON.stringify(result.darkRgb)}`)
    assert.ok(rgbDistance(result.dayGrassRgb, result.duskGrassRgb) > 20,
      `day grass ${JSON.stringify(result.dayGrassRgb)} -> dusk grass ${JSON.stringify(result.duskGrassRgb)}`)
  })
})
