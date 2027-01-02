import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import { createServer } from 'vite'
import { patchJson } from '../../tools/editor/json.mjs'
import { openPage } from './game.mjs'

const shipped = Object.fromEntries(['maps', 'story'].map(name => [name, readFileSync(`src/data/${name}.json`, 'utf8')]))

// A plain yard joined to the meadow, so the test outlives changes to the story's own rooms.
const maps = JSON.parse(shipped.maps)
const legend = { ',': { asset: 'tile.grass' }, w: { asset: 'tile.water', solid: true } }
maps.zz_yard = {
  name: 'Zz Yard', legend, tiles: ['w'.repeat(24), ...Array(14).fill(`w${','.repeat(22)}w`), 'w'.repeat(24)],
  entities: [
    { id: 'exit_zz_yard', x: 11, y: 14, w: 2, h: 1, solid: false, touch: [{ steps: [{ t: 'travel', to: { map: 'sunlit_meadow', x: 13, y: 9, dir: 'up' } }] }] },
    { id: 'zz_swings', name: 'Old Swings', x: 4, y: 4, w: 3, h: 1, asset: 'prop.swings_broken', when: { notFlags: ['met_nori'] }, use: [{ steps: [{ t: 'say', text: 'They creak.' }] }] },
    { id: 'zz_swings_ready', name: 'New Swings', x: 4, y: 4, w: 3, h: 1, asset: 'prop.swings_repaired', when: { flags: ['met_nori'] }, use: [{ steps: [{ t: 'say', text: 'They swing.' }] }] },
    { id: 'zz_sign', name: 'Yard Sign', x: 18, y: 4, asset: 'prop.sign', use: [{ steps: [{ t: 'say', text: 'Yard.' }] }] },
  ],
}
maps.sunlit_meadow.entities.push({ id: 'exit_zz_meadow', x: 13, y: 8, w: 1, h: 1, solid: false, touch: [{ steps: [{ t: 'travel', to: { map: 'zz_yard', x: 11, y: 11, dir: 'up' } }] }] })
const disk = { ...shipped, maps: patchJson(shipped.maps, maps) }

let server
before(async () => {
  server = await createServer({
    configFile: 'tools/editor/vite.config.mjs', cacheDir: 'node_modules/.vite-editor-objects-test',
    server: { port: 0, open: false, watch: null },
  })
  await server.listen()
})
after(() => server?.close())

async function objects(t, options) {
  const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} }, options)
  page.setDefaultTimeout(8_000)
  await page.route(/\/src\/data\/(maps|story)\.json$/, route =>
    route.fulfill({ contentType: 'application/json', body: disk[/(\w+)\.json$/.exec(route.request().url())[1]] }))
  page.on('dialog', dialog => dialog.accept())
  await page.goto(`${origin}/tools/editor.html`)
  await page.locator('[role=tab][aria-selected=true]').waitFor()
  await page.locator('#room').selectOption('zz_yard')
  await page.getByRole('tab', { name: 'Objects' }).tap()

  const panel = page.locator('.ssa-objects')
  const button = name => panel.getByRole('button', { name, exact: true })
  const label = name => panel.getByLabel(name, { exact: true })
  const choice = name => panel.getByRole('combobox', { name, exact: true })
  const message = text => page.locator('#message').filter({ hasText: text }).waitFor()
  const title = text => panel.locator('header h2').filter({ hasText: text }).waitFor()
  const error = text => panel.locator('.so-error').filter({ hasText: text }).waitFor()
  const tap = async (x, y) => {
    const point = await page.locator('[data-tiles-canvas]').evaluate(async (canvas, [x, y]) => {
      // The map draws on the next frame after a room change, so let it settle before measuring.
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
      const { left, top } = canvas.getBoundingClientRect()
      const { originX, originY, cell } = canvas.dataset
      return [left + +originX + (x + 0.5) * cell, top + +originY + (y + 0.5) * cell]
    }, [x, y])
    await page.touchscreen.tap(...point)
  }
  /** The unsaved data, as the editor keeps it. */
  const room = async (id = 'zz_yard') => {
    await page.locator('#saved.dirty').waitFor()
    await page.waitForTimeout(400)
    return page.evaluate(id => JSON.parse(localStorage.getItem('ssa-room-editor.draft')).live.maps[id].entities, id)
  }
  const commitNumber = async (name, value) => {
    await label(name).fill(String(value))
    await label(name).press('Tab')
  }
  return { page, panel, button, label, choice, message, title, error, tap, room, commitNumber }
}

describe('objects', { concurrency: 1 }, () => {
  test('add somebody, edit, move and hear them in the real game', async t => {
    const { page, panel, button, label, message, title, error, tap, room, commitNumber } = await objects(t)
    await button('+ Character').tap()
    await panel.locator('[data-sprite=toby]').tap()
    assert.equal(await label('Name').inputValue(), 'Toby')
    await label('Name').fill('Zz Captain')
    await label('Says').fill('Ahoy!')
    await tap(18, 4)
    await error('Yard Sign is already there.')
    await tap(8, 8)
    await message('Added Zz Captain at column 8, row 8.')
    await title('Zz Captain')
    const [added] = (await room()).filter(e => e.name === 'Zz Captain')
    assert.deepEqual(added, { id: added.id, name: 'Zz Captain', x: 8, y: 8, asset: 'toby', use: [{ steps: [{ t: 'say', who: 'toby', text: 'Ahoy!' }] }] })

    // Typing and then tapping a button must do both.
    await label('Name').fill('Zz Skipper')
    await button('Move on map').tap()
    await tap(11, 10)
    await message('Moved Zz Skipper to column 11, row 10.')
    await commitNumber('Column', 99)
    await error('That does not fit.')
    assert.equal(await label('Column').inputValue(), '11')
    await panel.getByText('Change picture').tap()
    await panel.locator('[data-sprite=pebble]').tap()
    const moved = (await room()).find(e => e.id === added.id)
    assert.deepEqual([moved.name, moved.x, moved.y, moved.asset], ['Zz Skipper', 11, 10, 'pebble'])

    await button('Edit dialogue').tap()
    await page.getByLabel('Dialogue text for line 1').fill('Ahoy from the yard!')
    await page.getByRole('tab', { name: 'Objects' }).tap()
    await title('Zz Skipper')
    await panel.getByText('Ahoy from the yard!').waitFor()

    await page.getByRole('button', { name: 'Playtest', exact: true }).tap()
    const game = page.frameLocator('iframe')
    await game.getByRole('button', { name: 'Menu' }).waitFor()
    await page.waitForTimeout(500)
    await page.keyboard.press('ArrowUp') // Baba arrives just below, so face them.
    await page.touchscreen.tap(...await page.locator('iframe').evaluate(frame => {
      const { left, top, width, height } = frame.getBoundingClientRect()
      return [left + width / 2, top + height / 2 - 60]
    }))
    await game.getByText('Ahoy from the yard!').waitFor()
    await page.getByRole('button', { name: 'Back to editor' }).tap()
    await title('Zz Skipper')
  })

  test('versions in one place are chosen in turn, move together and delete with care', async t => {
    const { page, panel, button, title, message, tap, room } = await objects(t)
    await tap(5, 4)
    await title('Old Swings')
    await tap(5, 4)
    await title('New Swings')
    await tap(2, 12)
    await button('+ Prop').waitFor()
    await panel.locator('[data-object=zz_swings]').tap()
    await button('Move on map').tap()
    await tap(6, 8)
    await message('Moved Old Swings')
    const at = async () => (await room()).filter(e => e.id.startsWith('zz_swings')).map(e => [e.x, e.y, e.w])
    assert.deepEqual(await at(), [[6, 8, 3], [6, 8, 3]])
    await button('Move on map').tap()
    await page.keyboard.press('Escape')
    await button('Move on map').waitFor()

    await button('Delete…').tap()
    await panel.getByText('The other version stays.').waitFor()
    await button('Keep it').tap()
    await button('Delete…').tap()
    await button('Delete').tap()
    await message('Deleted Old Swings. Undo brings it back.')
    assert.equal((await at()).length, 1)
    await page.getByRole('button', { name: 'Undo', exact: true }).tap()
    await panel.locator('[data-object=zz_swings]').tap()
    await title('Old Swings')

    await button('← All objects').tap()
    await panel.locator('[data-object=exit_zz_yard]').tap()
    await button('Delete…').tap()
    await panel.getByText('It is the only way out of Zz Yard.').waitFor()
    assert.equal(await button('Delete').count(), 0)
  })

  test('exits lead both ways, and the arrow changes nothing else', async t => {
    const { page, panel, button, label, choice, title, message, tap, room, commitNumber } = await objects(t)
    await button('+ Exit').tap()
    await choice('Leads to').selectOption('sunlit_meadow')
    await tap(3, 11)
    await message('Added Exit to')
    const added = (await room()).at(-1)
    assert.match(added.id, /^exit_/)
    assert.ok((await room('sunlit_meadow')).at(-1).touch[0].steps[0].to.map === 'zz_yard')

    for (const [name, arrow] of [['Left', 'left'], ['Down', 'down'], ['Up', 'up'], ['Right', 'right']]) {
      await button(name).tap()
      assert.deepEqual((await room()).at(-1), { ...added, arrow })
    }
    const row = panel.locator(`[data-object=${added.id}]`)
    await button('← All objects').tap()
    assert.match(await row.innerText(), /→/)
    await row.tap()
    await button('Auto').tap()
    await button('← All objects').tap()
    assert.match(await row.innerText(), /↑/)
    await row.tap()
    assert.deepEqual((await room()).at(-1), added)

    // Each number is checked on its own, so go by way of open ground.
    await commitNumber('Arrive at row', 9)
    await commitNumber('Arrive at column', 13)
    await choice('Baba faces').selectOption('left')
    assert.deepEqual((await room()).at(-1).touch[0].steps[0].to, { map: 'sunlit_meadow', x: 13, y: 9, dir: 'left' })

    await button('Choose arrival on map').tap()
    await page.getByText('Tap where Baba should arrive.').waitFor()
    assert.equal(await page.locator('#room').inputValue(), 'sunlit_meadow')
    await tap(13, 10)
    await message('Baba now arrives in')
    assert.equal(await page.locator('#room').inputValue(), 'zz_yard')
    await title('Exit to')
    assert.equal(await label('Arrive at row').inputValue(), '10')
  })

  test('a rejected facing change shows the direction still in the file', async t => {
    const { page, panel, choice, message, error } = await objects(t)
    const imported = structuredClone(maps)
    const to = imported.zz_yard.entities.find(e => e.id === 'exit_zz_yard').touch[0].steps[0].to
    to.x = -1
    await page.locator('#file-input').setInputFiles({ name: 'maps.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) })
    await message('Opened.')
    await panel.locator('[data-object=exit_zz_yard]').tap()
    await choice('Baba faces').selectOption('left')
    await error('Baba cannot stand there')
    assert.equal(await choice('Baba faces').inputValue(), to.dir)
  })

  test('the panel fits a tablet held upright', async t => {
    const { page, panel, button, title, tap } = await objects(t, { viewport: { width: 800, height: 1280 } })
    await tap(18, 4)
    await title('Yard Sign')
    const { width, height } = await panel.boundingBox()
    assert.ok(width >= 280 && height >= 280, `${width}x${height}`)
    assert.equal(await panel.evaluate(node => node.scrollWidth > node.clientWidth), false)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    for (const size of await panel.getByRole('button').evaluateAll(list => list.map(node => node.getBoundingClientRect().height))) assert.ok(size >= 44)
    await button('← All objects').tap()
    await button('+ Chest').waitFor()
  })

  test('on a phone the panel scrolls to its last control, clear of the footer', async t => {
    const { page, panel, button, title } = await objects(t, { viewport: { width: 412, height: 915 } })
    await panel.locator('[data-object=zz_sign]').tap()
    await title('Yard Sign')
    const seen = await panel.evaluate(node => {
      node.scrollTop = node.scrollHeight
      const box = target => target.getBoundingClientRect()
      const last = box([...node.querySelectorAll('button')].at(-1))
      const map = box(document.querySelector('[data-tiles-canvas]'))
      return {
        last: last.bottom, panel: box(node).bottom, footer: box(document.querySelector('#editor > footer')).top,
        height: box(node).height, map: map.height, onTop: document.elementFromPoint(last.left + last.width / 2, last.top + last.height / 2)?.textContent,
      }
    })
    assert.ok(seen.panel <= seen.footer + 1 && seen.last <= seen.footer, JSON.stringify(seen))
    assert.ok(seen.height >= 120 && seen.map >= 100, JSON.stringify(seen))
    assert.equal(seen.onTop, 'Delete…')
    await button('Delete…').tap()
    await panel.getByText('Delete Yard Sign?').waitFor()
    await button('Delete').tap()
    await page.locator('#message').filter({ hasText: 'Deleted Yard Sign.' }).waitFor()
  })

  test('decorations can be added over entities, resized, reordered, deleted, undone and warn on walkable ground', async t => {
    const { page, panel, button, label, message, title, error, tap, commitNumber } = await objects(t)
    const decorOf = async (id = 'zz_yard') => {
      await page.locator('#saved.dirty').waitFor()
      await page.waitForTimeout(400)
      return page.evaluate(id => JSON.parse(localStorage.getItem('ssa-room-editor.draft')).live.maps[id].decor, id)
    }

    // Place a Compass rug overlapping Yard Sign (18, 4) — decorations never block entities.
    await button('+ Decoration').tap()
    await panel.locator('[data-decor="decor.rug"]').tap()
    await tap(14, 3)
    await message('Added Compass rug at column 14, row 3.')
    await title('Compass rug')
    let list = await decorOf()
    assert.equal(list.length, 1)
    assert.deepEqual([list[0].asset, list[0].x, list[0].y, list[0].w, list[0].h], ['decor.rug', 14, 3, 8, 3])

    // Resize the rug (resize: 'both') and move it on the map.
    await commitNumber('Tiles wide', 6)
    await commitNumber('Tiles high', 2)
    await button('Move on map').tap()
    await tap(10, 5)
    await message('Moved Compass rug to column 10, row 5.')
    list = await decorOf()
    assert.deepEqual([list[0].x, list[0].y, list[0].w, list[0].h], [10, 5, 6, 2])

    // Place a standing decoration on walkable grass -> panel warns about walkable ground and fixed size.
    await button('← All objects').tap()
    await button('+ Decoration').tap()
    await panel.locator('[data-decor="decor.barrel"]').tap()
    await tap(12, 5)
    await message('Added Barrel at column 12, row 5.')
    await title('Barrel')
    await panel.locator('.so-warn').filter({ hasText: 'Walkable ground under this standing decoration' }).waitFor()
    // Typing a new place updates the warning. Blocked ground stays behind, and the editor says so.
    await button('Block ground under it').tap()
    await message('Baba can no longer walk through Barrel.')
    await commitNumber('Row', 6)
    await message('The ground where it stood still blocks Baba.')
    await button('Block ground under it').waitFor()
    await commitNumber('Row', 5)
    await button('Block ground under it').waitFor({ state: 'hidden' })
    assert.equal(await label('Tiles wide').count(), 0, 'fixed-size decoration does not offer width input')
    await commitNumber('Column', 99)
    await error('That does not fit.')

    // Reorder draw order and delete with undo/redo.
    await button('Send backward').tap()
    list = await decorOf()
    assert.equal(list[0].asset, 'decor.barrel')
    await button('Delete…').tap()
    await panel.getByText('Delete Barrel?').waitFor()
    await panel.getByText('Paint over it in Tiles to open it.').waitFor()
    await button('Delete').tap()
    await message('Deleted Barrel. Undo brings it back.')
    assert.equal((await decorOf()).length, 1)
    await page.getByRole('button', { name: 'Undo', exact: true }).tap()
    assert.equal((await decorOf()).length, 2)
    await page.getByRole('button', { name: 'Redo', exact: true }).tap()
    assert.equal((await decorOf()).length, 1)
  })
})
