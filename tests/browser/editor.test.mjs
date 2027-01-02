import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import { createServer } from 'vite'
import { storageKeys } from '../../src/data/index.ts'
import { exitSpots } from '../../tools/editor/document.mjs'
import { patchJson } from '../../tools/editor/json.mjs'
import { withTestField } from '../helpers/editor.mjs'
import { openPage } from './game.mjs'

const names = ['maps', 'story']
const readShipped = () => Object.fromEntries(names.map(name => [name, readFileSync(`src/data/${name}.json`, 'utf8')]))
const shipped = readShipped()

/** A file as if somebody else had edited it. The tests must outlive changes to the story and rooms. */
function edited(text, change) {
  const value = JSON.parse(text)
  change(value)
  return patchJson(text, value)
}
const renamed = name => edited(project.maps, maps => { maps.sunlit_meadow.name = name })

// The pretend checkout: the shipped files plus a sign with a question on it.
const shippedFiles = { maps: JSON.parse(shipped.maps), story: JSON.parse(shipped.story) }
const [corner, ...rest] = exitSpots(shippedFiles, 'sunlit_meadow')
const gate = (when, text, answer) => ({ ...(when && { when }), steps: [{ t: 'choice', text, options: [{ text: 'Push', steps: [{ t: 'say', text: answer }] }, { text: 'Wait', steps: [] }] }] })
const project = {
  story: edited(shipped.story, ({ scenes }) => {
    scenes.zz_test = [{ t: 'say', who: 'baba', text: 'Row, row.' }]
    const say = { t: 'say', who: 'baba', text: 'A line of ordinary length, tucked inside two choices and a condition.' }
    const check = { t: 'if', when: { flags: ['met_nori'] }, then: [say], else: [say] }
    const choice = steps => ({ t: 'choice', text: 'Which way now?', options: [{ text: 'Over the bridge', steps }, { text: 'Stay', steps: [] }] })
    scenes.zz_nested = [choice([choice([check])])]
  }),
  maps: edited(shipped.maps, maps => maps.sunlit_meadow.entities.push({
    id: 'test_sign', name: 'Test Sign', x: corner.x, y: corner.y, asset: 'prop.sign',
    use: [{ steps: [{ t: 'choice', text: 'Turn the sign?', options: [
      { text: 'Turn it', steps: [{ t: 'say', who: 'baba', text: 'It squeaks.' }, { t: 'pause' }] },
      { text: 'Leave it', steps: [] },
    ] }] }],
  }, {
    id: 'test_gate', name: 'Test Gate', x: rest.at(-1).x, y: rest.at(-1).y, asset: 'prop.sign',
    use: [gate({ flags: ['met_nori'] }, 'Push the gate?', 'It opens wide.'), gate(undefined, 'Try the gate?', 'It is stuck.')],
  })),
}
const ways = exitSpots({ ...shippedFiles, maps: JSON.parse(project.maps) }, 'sunlit_meadow')
const [wayIn, otherWay] = [ways[Math.floor(ways.length / 3)], ways[Math.floor(ways.length * 2 / 3)]]
const field = withTestField(project)

let server
before(async () => {
  server = await createServer({
    configFile: 'tools/editor/vite.config.mjs', cacheDir: 'node_modules/.vite-editor-test',
    server: { port: 0, open: false, watch: null },
  })
  await server.listen()
})
after(() => server?.close())

/**
 * Open the editor on a pretend checkout. `disk` is what the dev server serves. The folder picker
 * returns real file handles in the browser's private storage, so no test can write to src/data.
 */
async function editor(t, { initial = project, ...options } = {}) {
  // The tests share a server, so each closes only its own browser.
  const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} }, options)
  page.setDefaultTimeout(8_000)
  const disk = { ...initial }
  await page.route(/\/src\/data\/(maps|story)\.json$/, route =>
    route.fulfill({ contentType: 'application/json', body: disk[/(\w+)\.json$/.exec(route.request().url())[1]] }))
  await page.addInitScript(() => { window.showDirectoryPicker = () => navigator.storage.getDirectory() })
  page.on('dialog', dialog => dialog.accept())

  const button = name => page.getByRole('button', { name, exact: true })
  const message = text => page.locator('#message').filter({ hasText: text }).waitFor()
  const open = async () => {
    await page.goto(`${origin}/tools/editor.html`)
    await page.locator('[role=tab][aria-selected=true]').waitFor()
  }
  const write = (files, folder) => page.evaluate(async ({ files, folder }) => {
    const root = await navigator.storage.getDirectory()
    const dir = folder ? await root.getDirectoryHandle(folder, { create: true }) : root
    for (const [name, text] of Object.entries(files)) {
      const stream = await (await dir.getFileHandle(`${name}.json`, { create: true })).createWritable()
      await stream.write(text)
      await stream.close()
    }
  }, { files, folder })
  const read = folder => page.evaluate(async ({ names, folder }) => {
    const root = await navigator.storage.getDirectory()
    const dir = folder ? await root.getDirectoryHandle(folder) : root
    return Object.fromEntries(await Promise.all(names.map(async name =>
      [name, await (await (await dir.getFileHandle(`${name}.json`)).getFile()).text()])))
  }, { names, folder })
  const pickWayIn = async ({ x, y }) => {
    await page.getByLabel('Way in from').selectOption('sunlit_meadow')
    const map = page.locator('#spots canvas')
    const cell = Number(await map.getAttribute('data-cell'))
    await map.tap({ position: { x: (x + .5) * cell, y: (y + .5) * cell } })
    await page.getByText(`The way in is at column ${x}, row ${y}.`).waitFor()
  }
  const addRoom = async (name, { tile, tileset, width, height } = {}) => {
    await button('New room').tap()
    await page.getByLabel('Name', { exact: true }).fill(name)
    const dialog = page.locator('#room-dialog')
    if (tileset) await dialog.getByLabel('Tileset').selectOption({ label: tileset })
    if (width) await dialog.getByLabel('Tiles wide').fill(String(width))
    if (height) await dialog.getByLabel('Tiles high').fill(String(height))
    if (tile) await pickWayIn(tile)
    await button('Create room').tap()
    await message(`Created ${name}`)
  }
  const tab = async name => {
    await page.getByRole('tab', { name }).tap()
    await page.locator(`[role=tab][aria-selected=true]:text-is("${name}")`).waitFor()
  }
  /** The middle of a map tile on screen, in either tab that shows the map. */
  const middle = (x, y) => page.locator('[data-tiles-canvas]').evaluate(async (canvas, [x, y]) => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    const { left, top } = canvas.getBoundingClientRect()
    const { originX, originY, cell } = canvas.dataset
    return [left + +originX + (x + 0.5) * cell, top + +originY + (y + 0.5) * cell]
  }, [x, y])
  const tapMap = async (x, y) => page.touchscreen.tap(...await middle(x, y))
  /** Average colour of the middle of a tile, to tell whether the map was really drawn. */
  const colour = async (x, y) => {
    const [left, top] = await middle(x, y)
    return page.locator('[data-tiles-canvas]').evaluate((canvas, [left, top]) => {
      const box = canvas.getBoundingClientRect()
      const ratio = canvas.width / box.width
      const { data } = canvas.getContext('2d').getImageData(Math.round((left - box.left) * ratio) - 2, Math.round((top - box.top) * ratio) - 2, 4, 4)
      return [0, 1, 2].map(i => data.filter((_, at) => at % 4 === i).reduce((sum, value) => sum + value, 0) >> 4)
    }, [left, top])
  }
  const addCharacter = async (x, y, { name, says }) => {
    await page.locator('[data-add=character]').tap()
    const panel = page.locator('.ssa-objects')
    await panel.getByLabel('Name', { exact: true }).fill(name)
    await panel.getByLabel('Says').fill(says)
    await tapMap(x, y)
    await page.getByRole('heading', { name, exact: true }).waitFor()
  }
  const settings = async change => {
    await button('Room settings').tap()
    await change(page.locator('#settings'))
    if (await page.locator('#settings').isVisible()) await page.keyboard.press('Escape')
  }
  await open()
  await write(initial)
  return { page, button, message, open, write, read, addRoom, pickWayIn, disk, tab, middle, tapMap, colour, addCharacter, settings }
}

describe('room editor', { concurrency: 1 }, () => {
  test('a new room with tiles and dialogue plays unsaved, saves small changes and reopens', async t => {
    const { page, button, message, open, read, addRoom, pickWayIn, disk, tab, middle, tapMap, addCharacter } = await editor(t)
    assert.equal(await page.locator('#room').inputValue(), 'sunlit_meadow')
    await page.evaluate(key => localStorage.setItem(key, 'family save'), storageKeys.save)
    await addRoom('Zz Test Hill', { tileset: 'Meadow' })
    assert.equal(await page.locator('#room').inputValue(), 'room_zz_test_hill')

    // A drag is one stroke and one undo step. A tap paints one tile.
    await page.locator('[data-tiles-swatch="T"]').tap()
    await page.mouse.move(...await middle(2, 2))
    await page.mouse.down()
    await page.mouse.move(...await middle(6, 2), { steps: 3 })
    await page.mouse.up()
    await tapMap(8, 4)
    assert.doesNotMatch(await page.locator('#workspace').innerText(), /null|undefined/)
    assert.match(await page.locator('#undo').getAttribute('title'), /^Undo: /)
    await button('Undo').tap()
    await button('Undo').tap()
    assert.equal(await page.locator('#undo').getAttribute('title'), 'Undo: New room')
    await button('Redo').tap()
    await button('Redo').tap()

    // Somebody to talk to goes in with Objects, and their words open in Dialogue.
    await tab('Objects')
    await addCharacter(12, 7, { name: 'Pebble', says: 'Hello!' })
    await button('Edit dialogue').tap()
    assert.equal(await page.locator('[role=tab][aria-selected=true]').innerText(), 'Dialogue')
    assert.equal(await page.getByLabel('Dialogue text for line 1').inputValue(), 'Hello!')
    await page.getByLabel('Dialogue text for line 1').fill('Hold on to your kite!')
    await tab('Tiles')
    await tab('Dialogue')
    assert.equal(await page.getByLabel('Dialogue text for line 1').inputValue(), 'Hold on to your kite!')

    await button('Playtest').tap()
    const game = page.frameLocator('iframe')
    await game.getByRole('button', { name: 'Menu' }).waitFor()
    assert.match(await game.locator('#ui').innerText(), /Zz Test Hill/)
    await page.touchscreen.tap(702, 350) // Pebble, just above Baba in the middle of the room
    await game.getByText('Hold on to your kite!').waitFor()
    await button('Restart').tap()
    await game.getByRole('button', { name: 'Menu' }).waitFor()
    await button('Back to editor').tap()
    assert.equal(await page.locator('iframe').count(), 0)
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storageKeys.save), 'family save')
    assert.equal(await page.getByLabel('Dialogue text for line 1').inputValue(), 'Hold on to your kite!')
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')

    // Nothing leads here yet, which the project's own tests refuse.
    await button('Save').tap()
    await page.getByText('map room_zz_test_hill: no exit leads here yet').waitFor()
    await button('Keep editing').tap()
    assert.deepEqual(await read(), project)
    await button('Connect room').tap()
    await page.getByRole('dialog').getByRole('button', { name: 'Connect room' }).tap()
    await page.getByText('Pick a tile for the way in.').waitFor()
    await pickWayIn(wayIn)
    await page.getByRole('dialog').getByRole('button', { name: 'Connect room' }).tap()
    await message('Connected Zz Test Hill.')
    assert.ok(await button('Connect room').isHidden())
    await button('Undo').tap()
    assert.ok(await button('Connect room').isVisible())
    await button('Redo').tap()

    await button('Save').tap()
    await message('Saved maps.json.')
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    const saved = await read()
    assert.equal(saved.story, project.story)
    const maps = JSON.parse(saved.maps)
    const { room_zz_test_hill: room, ...others } = maps
    const exit = others.sunlit_meadow.entities.pop()
    assert.deepEqual(others, JSON.parse(project.maps))
    assert.deepEqual([exit.x, exit.y, exit.touch[0].steps[0].to.map], [wayIn.x, wayIn.y, 'room_zz_test_hill'])
    assert.equal(room.entities.at(-1).touch[0].steps[0].to.map, 'sunlit_meadow')
    assert.equal(room.tiles[2], ',,TTTTT'.padEnd(24, ','))
    assert.equal(room.tiles[4], ',,,,,,,,T'.padEnd(24, ','))
    assert.equal(room.tiles.join('').replaceAll(',', ''), 'TTTTTT')
    assert.equal(room.entities[0].use[0].steps[0].text, 'Hold on to your kite!')
    const before = new Set(project.maps.split('\n'))
    const kept = saved.maps.split('\n').filter(line => before.has(line))
    assert.ok(kept.length >= project.maps.split('\n').length - 2, 'existing rooms keep their exact lines')

    Object.assign(disk, saved)
    await open()
    await page.locator('#room').selectOption({ label: 'Zz Test Hill' })
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    assert.equal(await page.getByLabel('Dialogue text for line 1').inputValue(), 'Hold on to your kite!')
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    assert.deepEqual(readShipped(), shipped, 'the real files are untouched')
  })

  test('painting works again after every change of tab, in the same room', async t => {
    const { page, message, tab, tapMap, colour, addRoom, read } = await editor(t)
    await addRoom('Zz Tabs', { tile: wayIn, tileset: 'Meadow' })
    let x = 2
    for (const away of ['Dialogue', 'Objects', 'Dialogue']) {
      await tab(away)
      await tab('Tiles')
      assert.equal(await page.locator('#room option:checked').innerText(), 'Zz Tabs')
      assert.equal(await page.locator('[data-tiles-root]').count(), 1)
      const grass = await colour(x, 3)
      assert.ok(grass[1] > grass[0] && grass[1] > grass[2], `grass is drawn after ${away}: ${grass}`)
      await page.locator('[data-tiles-swatch="w"]').tap()
      await tapMap(x, 3)
      await page.locator('#undo[title^="Undo: "]:not([title="Undo: New room"])').waitFor()
      const water = await colour(x, 3)
      assert.ok(water[2] > water[0] && water[2] > grass[2], `water is drawn after ${away}: ${water}`)
      x += 2
    }
    await page.keyboard.press('Control+s')
    await message('Saved maps.json.')
    assert.equal(JSON.parse((await read()).maps).room_zz_tabs.tiles[3], ',,w,w,w'.padEnd(24, ','))
  })

  test('a connected room gains a character, and both survive a save and reopen', async t => {
    const { page, button, message, open, read, disk, tab, addRoom, addCharacter } = await editor(t)
    await addRoom('Zz Friends', { tile: wayIn, tileset: 'Beach' })
    await tab('Objects')
    await addCharacter(9, 5, { name: 'Captain Zz', says: 'Ahoy there!' })
    await button('Save').tap()
    await message('Saved maps.json.')
    Object.assign(disk, await read())
    await open()
    const maps = JSON.parse(disk.maps)
    const room = maps.room_zz_friends
    const person = room.entities.find(e => e.name === 'Captain Zz')
    assert.equal(room.tileset, 'beach')
    assert.deepEqual([person.x, person.y, person.use[0].steps[0].text], [9, 5, 'Ahoy there!'])
    for (const [id, map] of Object.entries(JSON.parse(project.maps))) assert.deepEqual(maps[id].entities.slice(0, map.entities.length), map.entities)

    // Each tab goes back to the object that was open.
    await page.locator('#room').selectOption({ label: 'Zz Friends' })
    await tab('Objects')
    await page.locator(`[data-object="${person.id}"]`).tap()
    await button('Edit dialogue').tap()
    assert.equal(await page.getByLabel('Dialogue text for line 1').inputValue(), 'Ahoy there!')
    await tab('Objects')
    await page.getByRole('heading', { name: 'Captain Zz', exact: true }).waitFor()
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
  })

  test('a room switches tileset and back with nothing left to save, keeps decor, and supports old keys', async t => {
    const { page, button, message, read, tab, tapMap, colour, settings } = await editor(t, { initial: field.texts })
    await page.locator('#room').selectOption(field.id)
    const swatch = char => page.locator(`[data-tiles-swatch="${char}"]`)
    const use = label => settings(panel => panel.getByLabel('Tileset').selectOption({ label }))
    const x = 4, y = 4 // Grass with nothing on it.
    await swatch(';').waitFor()
    assert.equal(await swatch('m').count(), 0)
    const day = await colour(x, y)
    await use('Ruins')
    await message('Use Ruins tiles.')
    await swatch('m').waitFor()
    await swatch(';').waitFor() // Clover is still in the room, so it can still be painted.
    const night = await colour(x, y)
    assert.ok(day[0] + day[1] > night[0] + night[1] + 40, `the mood changes: ${day} to ${night}`)
    await use('Meadow')
    await swatch('m').waitFor({ state: 'detached' })
    assert.deepEqual(await colour(x, y), day)
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')

    await use('Ruins')
    await swatch('m').tap()
    await tapMap(x, y)
    await settings(panel => panel.getByLabel('Outside the room').selectOption({ label: 'Grass' }))
    await use('Meadow')
    await tab('Objects')
    await page.locator('[data-add=decor]').tap()
    await page.locator('[data-decor="decor.mushrooms"]').tap()
    await tapMap(6, 6)
    await message('Added Mushrooms at column 6, row 6.')
    await use('Beach')
    await use('Meadow')
    await tab('Tiles')
    await swatch('m').waitFor()
    await button('Save').tap()
    await message('Saved maps.json.')
    const before = JSON.parse(field.texts.maps)[field.id]
    const room = JSON.parse((await read()).maps)[field.id]
    before.tiles[y] = before.tiles[y].slice(0, x) + 'm' + before.tiles[y].slice(x + 1)
    assert.equal(room.decor.length, 1)
    assert.equal(room.decor[0].asset, 'decor.mushrooms')
    const { decor: _, ...withoutDecor } = room
    assert.deepEqual(withoutDecor, { ...before, outside: 'grass', legend: { ...before.legend, m: { asset: 'tile.marble', rate: 0.5 } } })

    // Shrinking refuses to cut off a decoration.
    await settings(async panel => {
      await panel.getByLabel('Tiles wide').fill('23')
      await button('Change size').tap()
      await panel.getByText('cut off exit_zz_east').waitFor()
    })

    // Opening a room with an old tileset key selects the general category without marking unsaved.
    const oldKeyMaps = edited(await read().then(r => r.maps), maps => { maps[field.id].tileset = 'harbor_cove' })
    await page.locator('#file-input').setInputFiles({ name: 'maps.json', mimeType: 'application/json', buffer: Buffer.from(oldKeyMaps) })
    await message('Opened.')
    await settings(async panel => {
      assert.equal(await panel.getByLabel('Tileset').inputValue(), 'beach')
    })
  })

  test('new room offers general categories, Interior omits rug tile, and resize refuses to cut off a decoration', async t => {
    const { page, button, message, addRoom, tab, tapMap, settings } = await editor(t)
    await button('New room').tap()
    const options = await page.locator('#room-dialog select[name="tileset"] option').allTextContents()
    assert.deepEqual(options, ['Beach', 'Village', 'Interior', 'Meadow', 'Ruins'])
    await button('Cancel').tap()

    await addRoom('Zz Cabin', { tileset: 'Interior', width: 12, height: 10 })
    assert.equal(await page.locator('[data-tiles-swatch="r"]').count(), 0, 'new Interior room omits legacy rug tile')
    await tab('Objects')
    await page.locator('[data-add=decor]').tap()
    await page.locator('[data-decor="decor.rug"]').tap()
    await tapMap(3, 6)
    await message('Added Compass rug at column 3, row 6.')

    await settings(async panel => {
      await panel.getByLabel('Tiles wide').fill('10')
      await panel.getByLabel('Tiles high').fill('10')
      await button('Change size').tap()
      await panel.getByText('cut off Compass rug').waitFor()
    })
  })

  test('the largest rooms can be made, connected and painted, and a room grows without moving anything', async t => {
    const { page, button, message, read, addRoom, tab, tapMap, settings } = await editor(t, { initial: field.texts })
    await button('New room').tap()
    await page.getByLabel('Name', { exact: true }).fill('Zz Too Big')
    assert.equal(await page.getByLabel('Someone to talk to').count(), 0)
    await page.locator('#room-dialog').getByLabel('Tiles wide').fill('200')
    await page.locator('#room-dialog').getByLabel('Tiles high').fill('200')
    await button('Create room').tap()
    await page.getByText('A room can have up to 16,384').waitFor()
    await button('Cancel').tap()

    await addRoom('Zz Plains', { width: 128, height: 128, tile: wayIn, tileset: 'Meadow' })
    await page.locator('[data-tiles-swatch="T"]').tap()
    const started = Date.now()
    await tapMap(64, 64)
    await page.locator('#undo[title^="Undo: "]:not([title="Undo: New room"])').waitFor()
    await tab('Dialogue')
    await tab('Tiles')
    assert.ok(Date.now() - started < 4000, `painting and changing tabs took ${Date.now() - started} ms`)

    // Its own way-in map scrolls, and the numbers reach any tile.
    await button('New room').tap()
    await page.getByLabel('Name', { exact: true }).fill('Zz Far Corner')
    await page.getByLabel('Way in from').selectOption({ label: 'Zz Plains' })
    await page.getByLabel('Way in column').fill('120')
    await page.getByLabel('Way in row').fill('118')
    await page.getByLabel('Way in row').blur()
    await page.getByText('The way in is at column 120, row 118.').waitFor()
    await button('Create room').tap()
    await message('Created Zz Far Corner')

    await page.locator('#room').selectOption(field.id)
    await settings(async panel => {
      await panel.getByLabel('Tiles wide').fill('5')
      await panel.getByLabel('Tiles high').fill('20')
      await button('Change size').tap()
      await panel.getByText('Width must be').waitFor()
      await panel.getByLabel('Tiles wide').fill('60')
      await panel.getByLabel('Tiles high').fill('40')
      await button('Change size').tap()
      await message('Resize to 60 by 40.')
      await panel.getByLabel('Tiles wide').fill('50')
      await button('Change size').tap()
      await button('Keep the size').tap()
    })
    await button('Save').tap()
    await message('Saved maps.json.')
    const before = JSON.parse(field.texts.maps)[field.id]
    const { [field.id]: after, room_zz_plains: plains } = JSON.parse((await read()).maps)
    assert.deepEqual([after.tiles.length, after.tiles[0].length], [40, 60])
    assert.deepEqual(after.tiles.slice(0, before.tiles.length).map(row => row.slice(0, before.tiles[0].length)), before.tiles)
    before.entities.find(e => e.id === 'exit_zz_east').arrow = 'right'
    assert.deepEqual(after.entities, before.entities)
    assert.equal(plains.tiles.join('').indexOf('T'), 64 * 128 + 64)
  })

  test('a nested answer is edited in place, undone in one step and saved as one changed line', async t => {
    const { page, button, message, read } = await editor(t)
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.locator('[data-dialogue-entry="entity:sunlit_meadow:test_sign"]').tap()
    const answer = page.locator('input[data-dialogue-field="option-text"]').first()
    const line = page.getByLabel('Dialogue text for line 1')
    await answer.fill('')
    await answer.pressSequentially('Spin it')
    await page.locator('#saved').filter({ hasText: 'Unsaved: maps.json' }).waitFor()
    await button('Undo').tap()
    assert.equal(await answer.inputValue(), 'Turn it')
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    await button('Redo').tap()
    assert.equal(await answer.inputValue(), 'Spin it')
    await button('Undo').tap()

    await line.fill('It spins!')
    await page.keyboard.press('Control+s')
    await message('Saved maps.json.')
    const before = project.maps.split('\n')
    const after = (await read()).maps.split('\n')
    assert.equal(after.length, before.length)
    const changed = after.flatMap((text, i) => text === before[i] ? [] : [[before[i], text]])
    assert.deepEqual(changed.map(([old, text]) => old.replace('It squeaks.', 'It spins!') === text), [true])
  })

  test('preview answers stay in their own branch, and the list follows typing without moving anything', async t => {
    const { page, button } = await editor(t)
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    const entry = page.locator('[data-dialogue-entry="entity:sunlit_meadow:test_gate"]')
    await entry.tap()
    const preview = page.locator('[data-dialogue-preview]')
    const prompts = page.getByLabel('Choice prompt for step 1')
    for (const [branch, prompt, answer] of [[1, 'Try the gate?', 'It is stuck.'], [0, 'Push the gate?', 'It opens wide.']]) {
      await prompts.nth(branch).focus()
      await preview.getByText(prompt).waitFor()
      await preview.getByRole('button', { name: 'Push', exact: true }).tap()
      assert.match(await preview.innerText(), new RegExp(answer))
    }

    // Type in the middle of the text with both panes scrolled.
    await prompts.first().focus()
    await page.evaluate(() => {
      document.activeElement.setSelectionRange(5, 5)
      document.querySelector('.dlg-nav-scroll').scrollTop = 90
      document.querySelector('.dlg-editor').scrollTop = 40
    })
    const place = () => page.evaluate(() => [
      document.activeElement.getAttribute('aria-label'), document.activeElement.selectionStart,
      document.querySelector('.dlg-nav-scroll').scrollTop, document.querySelector('.dlg-editor').scrollTop,
    ])
    assert.deepEqual(await place(), ['Choice prompt for step 1', 5, 90, 40])
    await page.keyboard.type('down ')
    assert.match(await entry.innerText(), /Push down the gate\?/)
    assert.deepEqual(await place(), ['Choice prompt for step 1', 10, 90, 40])
    await button('Undo').tap()
    assert.match(await entry.innerText(), /Push the gate\?/)
    assert.equal(await prompts.first().inputValue(), 'Push the gate?')
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes', 'typing is one undo step')
  })

  test('a shared scene gains a line, and search opens dialogue in another room', async t => {
    const { page, button, message, read } = await editor(t, { viewport: { width: 800, height: 1280 } })
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    const search = page.locator('input[data-dialogue-search]')
    await search.fill('Row, row.')
    await page.locator('[data-dialogue-entry="scene:zz_test"]').tap()
    await page.locator('[data-dialogue-action="add-line"]').last().tap()
    await page.getByLabel('Dialogue text for line 2').fill('Your boat!')
    await page.keyboard.press('Control+s')
    await message('Saved story.json.')
    const { story, maps } = await read()
    assert.equal(maps, project.maps)
    assert.deepEqual(JSON.parse(story).scenes.zz_test.map(step => step.text), ['Row, row.', 'Your boat!'])

    await search.fill('npc_nori')
    await page.locator('[data-dialogue-entry="entity:teahouse_interior:npc_nori"]').tap()
    await page.waitForFunction(() => document.querySelector('#room').value === 'teahouse_interior')
    assert.ok(await button('Undo').isEnabled())
  })

  test('every tab uses the whole window, and nested dialogue stays readable, at every supported size', async t => {
    const { page } = await editor(t)
    for (const [width, height, editorWidth] of [[1440, 900, 700], [1280, 800, 600], [800, 1280, 500], [600, 960, 560]]) {
      const size = `${width}x${height}`
      await page.setViewportSize({ width, height })
      await page.getByRole('tab', { name: 'Dialogue' }).tap()
      await page.locator('input[data-dialogue-search]').fill('zz_nested')
      await page.locator('[data-dialogue-entry="scene:zz_nested"]').tap()
      const seen = await page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect().toJSON()
        const editor = document.querySelector('.dlg-editor')
        const { left, right } = editor.getBoundingClientRect()
        const inEditor = [...editor.querySelectorAll('button, input, select, textarea')].map(el => el.getBoundingClientRect())
        return {
          nav: box('.dlg-nav'), editor: box('.dlg-editor'), preview: box('.dlg-preview-pane'), workspace: box('#workspace'),
          scrolls: editor.scrollWidth > editor.clientWidth || document.documentElement.scrollWidth > innerWidth,
          clipped: inEditor.filter(r => r.left < left || r.right > right).length,
          narrowest: Math.min(...[...editor.querySelectorAll('textarea')].map(el => el.clientWidth)),
          areas: editor.querySelectorAll('textarea').length,
        }
      })
      const { nav, editor: pane, preview, workspace } = seen
      assert.equal(seen.areas, 4, size)
      assert.ok(pane.width >= editorWidth, `${size}: editor is ${pane.width}px wide`)
      assert.ok(seen.narrowest >= 320, `${size}: deepest text box is ${seen.narrowest}px wide`)
      assert.ok(pane.height >= 200, `${size}: editor is ${pane.height}px high`)
      assert.equal(seen.scrolls, false, `${size}: nothing scrolls sideways`)
      assert.equal(seen.clipped, 0, `${size}: controls are clipped`)
      assert.ok(Math.abs(Math.max(pane.right, preview.right) - workspace.right) <= 1, `${size}: blank space on the right`)
      assert.ok(Math.abs(Math.max(pane.bottom, nav.bottom) - workspace.bottom) <= 1, `${size}: blank space below`)
      // The preview sits beside the editor, or directly above it.
      assert.ok(Math.abs(pane.right - preview.left) <= 1 || Math.abs(preview.bottom - pane.top) <= 1, `${size}: preview is detached`)

      for (const name of ['Tiles', 'Objects']) {
        await page.getByRole('tab', { name }).tap()
        const map = await page.evaluate(() => ({
          canvas: document.querySelector('[data-tiles-canvas]').clientWidth,
          clipped: [...document.querySelectorAll('#editor button, #editor select')].map(el => el.getBoundingClientRect())
            .filter(r => r.width && (r.left < 0 || r.right > innerWidth)).length,
        }))
        assert.ok(map.canvas >= 560, `${size}: map is ${map.canvas}px wide in ${name}`)
        assert.equal(map.clipped, 0, `${size}: ${name} controls are clipped`)
      }
    }
  })

  test('Files and Room settings fit the screen without anchor positioning', async t => {
    const { page, button } = await editor(t, { viewport: { width: 600, height: 480 } })
    await page.evaluate(() => {
      const sheet = [...document.styleSheets].find(sheet => sheet.href?.endsWith('/editor.css'))
      const anchors = [...sheet.cssRules].findIndex(rule => rule.conditionText?.includes('position-area'))
      sheet.deleteRule(anchors)
    })
    for (const [name, selector] of [['Files', '#file-menu'], ['Room settings', '#settings']]) {
      await button(name).tap()
      const box = await page.locator(selector).boundingBox()
      assert.ok(box.x > 0 && box.x + box.width < 600 && box.y > 0 && box.y + box.height < 480, name)
      assert.equal(await page.locator(selector).evaluate(node => getComputedStyle(node).overflowY), 'auto')
      await page.keyboard.press('Escape')
    }
  })

  test('Save warns when a new room has a way in but no way back', async t => {
    const { page, button, addRoom, tapMap, tab, read } = await editor(t)
    await addRoom('Zz Nook')
    await page.locator('#room').selectOption('sunlit_meadow')
    await tab('Objects')
    await button('+ Exit').tap()
    await page.getByLabel('Leads to').selectOption('room_zz_nook')
    await page.getByLabel('Add an exit back too').uncheck()
    await tapMap(wayIn.x, wayIn.y)
    await button('Save').tap()
    await page.getByRole('dialog').getByText('map room_zz_nook: no way back').waitFor()
    await button('Keep editing').tap()
    assert.deepEqual(await read(), project)
  })

  test('a bench in a new room is made ready to build without touching JSON', async t => {
    const { page, button, message, addRoom, tapMap, tab, read } = await editor(t)
    await addRoom('Zz Garden', { tile: wayIn, tileset: 'Village' })
    await tab('Objects')
    await button('+ Decoration').tap()
    await page.locator('[data-decor="decor.bench"]').tap()
    await tapMap(9, 5)
    await message('Added Bench at column 9, row 5.')
    const block = button('Block ground under it')
    await block.waitFor()

    // Save says what is wrong and how to fix it.
    await button('Save').tap()
    await page.getByRole('dialog').getByText(/Bench stands on walkable ground.*the build fail until it is blocked.*Block ground under it/).waitFor()
    await button('Keep editing').tap()
    assert.deepEqual(await read(), project)

    await block.tap()
    await message('Baba can no longer walk through Bench.')
    assert.ok(await block.isHidden())
    assert.equal(await page.locator('#undo').getAttribute('title'), 'Undo: Block ground')
    await button('Undo').tap()
    await block.waitFor()
    await button('Redo').tap()
    await block.waitFor({ state: 'hidden' })

    await button('Save').tap()
    await message('Saved maps.json.')
    const room = JSON.parse((await read()).maps).room_zz_garden
    assert.deepEqual([...room.tiles[5].slice(8, 12)].map(char => [room.legend[char].asset, !!room.legend[char].solid]),
      [false, true, true, false].map(solid => ['tile.grass', solid]))
  })

  test('changes made elsewhere are never overwritten without a choice', async t => {
    const { page, button, message, write, read, addRoom } = await editor(t)
    const theirStory = edited(project.story, story => { story.quests.lotus_island.name = 'Theirs' })
    await addRoom('First', { tile: wayIn })
    await write({ story: theirStory })
    await button('Save').tap()
    await page.getByRole('heading', { name: 'The file changed on disk' }).waitFor()
    await page.getByRole('dialog').getByText('story.json').waitFor()
    await button('Keep editing').tap()
    assert.deepEqual(await read(), { maps: project.maps, story: theirStory })
    assert.ok(await page.locator('#destination').isHidden())
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')
    await button('Save').tap()
    await button('Load newer file').tap()
    await message('Your unsaved maps.json changes are still here.')
    assert.deepEqual(await read(), { maps: project.maps, story: theirStory })
    await button('Save').tap()
    await message('Saved maps.json.')
    assert.equal((await read()).story, theirStory, 'an untouched file keeps the newer contents')

    const theirMaps = renamed('Theirs')
    await write({ maps: theirMaps, story: project.story })
    await addRoom('Second', { tile: otherWay })
    await button('Save').tap()
    await page.getByRole('dialog').getByText('maps.json and story.json').waitFor()
    const [download] = await Promise.all([page.waitForEvent('download'), button('Download my version').tap()])
    assert.equal(download.suggestedFilename(), 'maps.json')
    assert.equal(JSON.parse(readFileSync(await download.path(), 'utf8')).room_second.name, 'Second')
    assert.deepEqual(await read(), { maps: theirMaps, story: project.story })
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')

    await button('Save').tap()
    await button('Load newer files').tap()
    await message('Undo brings your version back.')
    assert.match(await page.locator('#message').innerText(), /Loaded maps.json and story.json/)
    assert.ok((await page.locator('#room option').allTextContents()).includes('Theirs'))
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    await button('Undo').tap()
    assert.ok((await page.locator('#room option').allTextContents()).includes('Second'))
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json', 'Undo keeps the newer story')

    await write({ maps: '{ half a file' })
    await button('Save').tap()
    await button('Load newer file').tap()
    await message('not valid JSON')
    assert.equal((await read()).maps, '{ half a file')
    assert.ok((await page.locator('#room option').allTextContents()).includes('Second'))
  })

  test('unsaved work survives a reload, and asks first if the files have changed', async t => {
    const { page, button, message, open, addRoom, disk } = await editor(t, { viewport: { width: 800, height: 1280 } })
    await addRoom('Draft Room')
    await open()
    await message('Your unsaved work is back.')
    assert.equal(await page.locator('#room option:checked').innerText(), 'Draft Room')
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')

    disk.maps = renamed('Theirs')
    await page.goto('about:blank')
    const reopened = open()
    await button('Use the newer files').tap()
    await reopened
    assert.ok((await page.locator('#room option').allTextContents()).includes('Theirs'))
    await button('Redo').tap()
    assert.ok((await page.locator('#room option').allTextContents()).includes('Draft Room'))
    for (;;) {
      await button('Undo').tap()
      if (await button('Undo').isDisabled()) break
    }
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    await page.waitForFunction(() => localStorage.length === 0)
  })

  test('files can be opened and downloaded, and their contents are never treated as HTML', async t => {
    const { page, button, message } = await editor(t)
    const openFiles = files => page.locator('#file-input').setInputFiles(files.map(([name, text]) =>
      ({ name, mimeType: 'application/json', buffer: Buffer.from(text) })))
    await openFiles([['notes.json', '{"hello":1}']])
    await message('notes.json: This is not a maps.json or story.json')
    await openFiles([['maps.json', edited(project.maps, maps => maps.sunlit_meadow.entities.at(-1).use.push(null))]])
    await message('The data could not be checked')
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')

    const markup = '<img src=x onerror=alert(1)>'
    const maps = JSON.parse(project.maps)
    maps.sunlit_meadow.name = markup
    maps.sunlit_meadow.entities.at(-1).name = markup
    maps.sunlit_meadow.entities.at(-1).use[0].steps.unshift({ t: 'say', who: markup, text: markup })
    const alerts = []
    page.on('dialog', dialog => alerts.push(dialog.message()))
    await openFiles([['anything.json', JSON.stringify(maps)]])
    await message('Opened.')
    assert.equal(await page.locator('#room option:checked').innerText(), markup)
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.locator('#checks.problems').tap()
    await page.getByRole('dialog').getByText(markup).first().waitFor()
    await button('Close').tap()
    assert.equal(await page.locator('#editor img[src=x], dialog img').count(), 0)
    assert.deepEqual(alerts, [])

    await button('Files').tap()
    const [file] = await Promise.all([page.waitForEvent('download'), button('Download maps.json').tap()])
    assert.equal(file.suggestedFilename(), 'maps.json')
    const text = readFileSync(await file.path(), 'utf8')
    assert.deepEqual(JSON.parse(text), maps)
    assert.ok(Math.abs(text.split('\n').length - project.maps.split('\n').length) <= 1, 'formatting comes from the open file')
    await button('Undo').tap()
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
  })

  test('Save and Save As support plain folders, show destination, refuse partial or foreign folders and keep Open separate', async t => {
    const { page, button, message, addRoom, read } = await editor(t)

    // Prepare isolated OPFS subdirectories and a controllable directory picker.
    await page.evaluate(async ({ maps, story, otherMaps }) => {
      const root = await navigator.storage.getDirectory()
      const put = async (dir, fileName, text) => {
        const stream = await (await dir.getFileHandle(fileName, { create: true })).createWritable()
        await stream.write(text)
        await stream.close()
      }
      const plain = await root.getDirectoryHandle('plain-new', { create: true })
      await put(plain, 'notes.txt', 'keep me')
      const partial = await root.getDirectoryHandle('partial-dir', { create: true })
      await put(partial, 'maps.json', maps)
      const foreign = await root.getDirectoryHandle('foreign-dir', { create: true })
      await put(foreign, 'maps.json', '{"unrelated":1}')
      await put(foreign, 'story.json', story)
      const other = await root.getDirectoryHandle('other-game', { create: true })
      await put(other, 'maps.json', otherMaps)
      await put(other, 'story.json', story)

      window.__pickTarget = null
      window.showDirectoryPicker = async () => {
        if (window.__pickTarget === 'CANCEL') {
          const error = new Error('cancelled')
          error.name = 'AbortError'
          throw error
        }
        return (await navigator.storage.getDirectory()).getDirectoryHandle(window.__pickTarget)
      }
    }, { maps: project.maps, story: project.story, otherMaps: renamed('Other Copy') })

    const setPick = name => page.evaluate(target => { window.__pickTarget = target }, name)
    const listSubdir = name => page.evaluate(async target => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(target)
      const out = []
      for await (const [entry] of dir.entries()) out.push(entry)
      return out.sort()
    }, name)

    // Open game folder stays separate: refuses plain, partial and foreign folders.
    assert.ok(await page.locator('#destination').isHidden())
    for (const [folderName, expected] of [
      ['plain-new', 'no maps.json and story.json'],
      ['partial-dir', 'without story.json'],
      ['foreign-dir', 'not a maps.json or story.json'],
    ]) {
      await setPick(folderName)
      await button('Files').tap()
      await button('Open game folder…').tap()
      await message(expected)
      assert.ok(await page.locator('#destination').isHidden())
    }
    assert.deepEqual(await listSubdir('plain-new'), ['notes.txt'])
    assert.deepEqual(await listSubdir('partial-dir'), ['maps.json'])

    // Save As works even when clean: cancelling leaves destination unset and folder untouched.
    await setPick('plain-new')
    await button('Files').tap()
    await button('Save As…').tap()
    await page.getByRole('heading', { name: 'Create files in plain-new?' }).waitFor()
    await button('Cancel').tap()
    await message('Cancelled.')
    assert.ok(await page.locator('#destination').isHidden())
    assert.deepEqual(await listSubdir('plain-new'), ['notes.txt'])

    // Confirming creates a complete pair in the plain folder with no backup and shows destination.
    await button('Files').tap()
    await button('Save As…').tap()
    await button('Create files').tap()
    await message('Saved maps.json and story.json.')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: plain-new')
    assert.deepEqual(await listSubdir('plain-new'), ['maps.json', 'notes.txt', 'story.json'])
    assert.deepEqual(await read('plain-new'), project)

    // Save As to the same up-to-date folder is a no-op with no backup created.
    await button('Files').tap()
    await button('Save As…').tap()
    await message('Already up to date in plain-new.')
    assert.deepEqual(await listSubdir('plain-new'), ['maps.json', 'notes.txt', 'story.json'])

    // Edit, then Save As to an existing folder with different data: never adopts silently, backs up first, keeps undo.
    await addRoom('Zz Export', { tile: wayIn })
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')

    await setPick('CANCEL')
    await button('Files').tap()
    await button('Save As…').tap()
    await message('Cancelled.')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: plain-new')
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')

    await setPick('other-game')
    await button('Files').tap()
    await button('Save As…').tap()
    await page.getByRole('heading', { name: 'Replace files in other-game?' }).waitFor()
    await button('Cancel').tap()
    await message('Cancelled.')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: plain-new')
    assert.equal(JSON.parse((await read('other-game')).maps).sunlit_meadow.name, 'Other Copy')

    await button('Files').tap()
    await button('Save As…').tap()
    await button('Replace files').tap()
    await message('Saved maps.json.')
    assert.match(await page.locator('#message').innerText(), /\.ssa-backups\//)
    assert.equal(await page.locator('#destination').innerText(), 'Folder: other-game')
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    assert.ok(await button('Undo').isEnabled(), 'Save As preserves undo history')

    const otherEntries = await listSubdir('other-game')
    assert.deepEqual(otherEntries, ['.ssa-backups', 'maps.json', 'story.json'])
    const backupSnapshot = await page.evaluate(async () => {
      const other = await (await navigator.storage.getDirectory()).getDirectoryHandle('other-game')
      const backups = await other.getDirectoryHandle('.ssa-backups')
      const snaps = []
      for await (const [name, handle] of backups.entries()) {
        const maps = await (await (await handle.getFileHandle('maps.json')).getFile()).text()
        const story = await (await (await handle.getFileHandle('story.json')).getFile()).text()
        snaps.push({ name, maps, story })
      }
      return snaps
    })
    assert.equal(backupSnapshot.length, 1)
    assert.equal(JSON.parse(backupSnapshot[0].maps).sunlit_meadow.name, 'Other Copy')
    assert.equal(backupSnapshot[0].story, project.story)

    // Undo still works after Save As.
    await button('Undo').tap()
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')

    // Partial and foreign folders are also refused by Save As without changing active destination.
    for (const [folderName, expected] of [['partial-dir', 'without story.json'], ['foreign-dir', 'not a maps.json or story.json']]) {
      await setPick(folderName)
      await button('Files').tap()
      await button('Save As…').tap()
      await message(expected)
      assert.equal(await page.locator('#destination').innerText(), 'Folder: other-game')
    }

    // Aborted Open (clash -> Keep editing) leaves active destination in place.
    await setPick('plain-new')
    await button('Files').tap()
    await button('Open game folder…').tap()
    await button('Keep editing').tap()
    assert.equal(await page.locator('#destination').innerText(), 'Folder: other-game')
  })

  test('Save As followed by edits and reload preserves side-copy base, detects external edits and never writes silently to the project', async t => {
    const { page, button, message, open, read, addRoom, tapMap } = await editor(t)
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      await root.getDirectoryHandle('side-copy', { create: true })
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('side-copy')
    })

    // Add a room, Save As to side-copy, then edit again in that room and reload (served project unchanged).
    await addRoom('Side Room', { tile: wayIn, tileset: 'Meadow' })
    await button('Files').tap()
    await button('Save As…').tap()
    await button('Create files').tap()
    await message('Saved maps.json and story.json.')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: side-copy')

    await page.locator('[data-tiles-swatch="T"]').tap()
    await tapMap(2, 2)
    await page.locator('#saved').filter({ hasText: 'Unsaved: maps.json' }).waitFor()
    await page.waitForTimeout(400)

    // Reload: NO false stale dialog against served project; recovered draft keeps Side Room and explicit label.
    await open()
    await message('Your unsaved work is back (last folder: side-copy).')
    assert.equal(await page.locator('#destination').innerText(), 'Not connected (draft from side-copy)')
    assert.equal(await page.locator('#room option:checked').innerText(), 'Side Room')

    // Undo to clean keeps disconnected destination label in place; Redo and reload still preserve side-copy.
    await button('Undo').tap()
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    assert.equal(await page.locator('#destination').innerText(), 'Not connected (draft from side-copy)')
    await button('Redo').tap()
    await page.locator('#saved').filter({ hasText: 'Unsaved: maps.json' }).waitFor()
    await page.waitForTimeout(400)
    await open()
    await message('Your unsaved work is back (last folder: side-copy).')
    assert.equal(await page.locator('#destination').innerText(), 'Not connected (draft from side-copy)')

    // Clicking Save and picking a different folder (project root) reuses Save As flow; cancelling leaves project untouched.
    await button('Save').tap()
    await page.getByRole('heading', { name: 'Replace files in chosen folder?' }).waitFor()
    await button('Cancel').tap()
    await message('Cancelled.')
    assert.deepEqual(await read(), project, 'project files were not silently overwritten')
    assert.equal(await page.locator('#destination').innerText(), 'Not connected (draft from side-copy)')

    // Reconnecting to unchanged side-copy saves cleanly with NO false conflict.
    await page.evaluate(() => {
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('side-copy')
    })
    await button('Save').tap()
    await page.getByRole('heading', { name: 'Save recovered draft to side-copy?' }).waitFor()
    await button('Save to side-copy').tap()
    await message('Saved maps.json.')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: side-copy')
    assert.deepEqual(await read(), project, 'project root is still untouched')

    // Edit ONLY story on top of the saved side-copy map, reload: Side Room persists (no mixing with served project).
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.locator('input[data-dialogue-search]').fill('Row, row.')
    await page.locator('[data-dialogue-entry="scene:zz_test"]').tap()
    await page.getByLabel('Dialogue text for line 1').fill('Side story line.')
    await page.locator('#saved').filter({ hasText: 'Unsaved: story.json' }).waitFor()
    await page.waitForTimeout(400)

    await open()
    await message('Your unsaved work is back (last folder: side-copy).')
    assert.ok((await page.locator('#room option').allTextContents()).includes('Side Room'), 'side-copy saved map persists')
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: story.json')

    // Even if only the clean counterpart (maps) changed on same-label side-copy, reconnect shows a conflict and never silently adopts.
    await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('side-copy')
      const maps = JSON.parse(await (await (await dir.getFileHandle('maps.json')).getFile()).text())
      maps.room_side_room.name = 'External Rename'
      const stream = await (await dir.getFileHandle('maps.json')).createWritable()
      await stream.write(JSON.stringify(maps, null, 2))
      await stream.close()
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('side-copy')
    })
    await button('Save').tap()
    await page.getByRole('heading', { name: 'side-copy does not match your saved draft' }).waitFor()
    await button('Keep editing').tap()
    assert.ok((await page.locator('#room option').allTextContents()).includes('Side Room'), 'clean counterpart was not silently adopted')
    assert.deepEqual(await read(), project, 'project root remains untouched')
  })

  test('first Save can create a complete pair in a plain folder, backups keep ten generations, restore works and backup errors fail closed', async t => {
    const { page, button, message } = await editor(t)
    await page.evaluate(async ({ maps, story }) => {
      const root = await navigator.storage.getDirectory()
      await root.getDirectoryHandle('fresh-folder', { create: true })
      const blocked = await root.getDirectoryHandle('blocked-backup', { create: true })
      for (const [fileName, text] of [['maps.json', maps], ['story.json', story], ['.ssa-backups', 'not a folder']]) {
        const stream = await (await blocked.getFileHandle(fileName, { create: true })).createWritable()
        await stream.write(text)
        await stream.close()
      }
      window.__pickTarget = 'fresh-folder'
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(window.__pickTarget)
    }, project)

    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.locator('[data-dialogue-entry="entity:sunlit_meadow:test_sign"]').tap()
    const line = page.getByLabel('Dialogue text for line 1')

    // First Save into a plain folder asks before creating both files and creates no backup yet.
    await line.fill('Draft 0')
    await button('Save').tap()
    await page.getByRole('heading', { name: 'Create files in fresh-folder?' }).waitFor()
    await button('Create files').tap()
    await message('Saved maps.json and story.json.')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: fresh-folder')

    // Perform 12 consecutive saves; add an unrelated note inside .ssa-backups/ after the first backup.
    for (let i = 1; i <= 12; i++) {
      await line.fill(`Revision ${i}`)
      await page.locator('#saved').filter({ hasText: 'Unsaved: maps.json' }).waitFor()
      await page.keyboard.press('Control+s')
      await page.locator('#saved').filter({ hasText: 'No unsaved changes' }).waitFor()
      if (i === 1) {
        await page.evaluate(async () => {
          const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('fresh-folder')
          const backups = await dir.getDirectoryHandle('.ssa-backups')
          const stream = await (await backups.getFileHandle('keep.txt', { create: true })).createWritable()
          await stream.write('do not touch')
          await stream.close()
        })
      }
    }

    // Saving again when clean is a no-op and adds no backup.
    await button('Save').tap()
    await message('Everything is saved.')

    const archive = await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('fresh-folder')
      const rootNames = []
      for await (const [name] of dir.entries()) rootNames.push(name)
      const backups = await dir.getDirectoryHandle('.ssa-backups')
      const entries = []
      for await (const [name] of backups.entries()) entries.push(name)
      entries.sort()
      const snaps = entries.filter(name => name.startsWith('ssa-'))
      const oldest = await backups.getDirectoryHandle(snaps[0])
      const maps = await (await (await oldest.getFileHandle('maps.json')).getFile()).text()
      const story = await (await (await oldest.getFileHandle('story.json')).getFile()).text()
      return { rootNames: rootNames.sort(), entries, snaps, oldestFiles: { maps, story } }
    })
    assert.deepEqual(archive.rootNames, ['.ssa-backups', 'maps.json', 'story.json'])
    assert.ok(archive.entries.includes('keep.txt'), 'arbitrary files in .ssa-backups/ are preserved')
    assert.equal(archive.snaps.length, 10, 'only the latest 10 successful snapshots are kept')

    // Restore the oldest remaining snapshot via Files > Open JSON files… as one undoable edit.
    await page.locator('#file-input').setInputFiles([
      { name: 'maps.json', mimeType: 'application/json', buffer: Buffer.from(archive.oldestFiles.maps) },
      { name: 'story.json', mimeType: 'application/json', buffer: Buffer.from(archive.oldestFiles.story) },
    ])
    await message('Opened.')
    assert.equal(await line.inputValue(), 'Revision 2')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: fresh-folder')
    await button('Undo').tap()
    assert.equal(await line.inputValue(), 'Revision 12')

    // Fail closed if backup cannot be created (e.g. .ssa-backups is a file): destination stays untouched.
    await page.evaluate(() => { window.__pickTarget = 'blocked-backup' })
    await button('Files').tap()
    await button('Save As…').tap()
    await button('Replace files').tap()
    await message('Nothing was overwritten.')
    assert.equal(await page.locator('#destination').innerText(), 'Folder: fresh-folder')
    const blockedMaps = await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('blocked-backup')
      return (await (await dir.getFileHandle('maps.json')).getFile()).text()
    })
    assert.equal(blockedMaps, project.maps)
  })

  for (const first of [false, true]) test(`${first ? 'first Save to another checkout' : 'Save'} asks before loading unedited maps and checks them before writing the story`, async t => {
    const { page, button, message, open, write, read, tab } = await editor(t)
    const folder = first ? 'other-checkout' : undefined
    const brokenMaps = edited(project.maps, maps => {
      const travel = maps.sunlit_meadow.entities.flatMap(entity => entity.touch ?? []).flatMap(branch => branch.steps ?? []).find(step => step.t === 'travel')
      travel.to.map = 'missing_room'
    })
    if (first) {
      await write(project, folder)
      await page.evaluate(name => {
        window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(name)
      }, folder)
    } else {
      await button('Files').tap()
      await button('Open game folder…').tap()
      await message('Opened chosen folder.')
    }

    await tab('Dialogue')
    await page.locator('input[data-dialogue-search]').fill('zz_test')
    await page.locator('[data-dialogue-entry="scene:zz_test"]').tap()
    const line = page.getByLabel('Dialogue text for line 1')
    await line.fill('Local story edit.')
    await page.locator('#saved').filter({ hasText: 'Unsaved: story.json' }).waitFor()
    const undoTitle = await page.locator('#undo').getAttribute('title')
    await write({ maps: brokenMaps }, folder)
    const external = { maps: brokenMaps, story: project.story }

    await button('Save').tap()
    await page.getByRole('heading', { name: 'The file changed on disk' }).waitFor()
    await page.getByRole('dialog').getByText('maps.json').waitFor()
    await page.getByRole('dialog').getByText('clears earlier undo history').waitFor()
    await button('Keep editing').tap()
    assert.equal(await line.inputValue(), 'Local story edit.')
    assert.equal(await page.locator('#undo').getAttribute('title'), undoTitle)
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: story.json')
    assert.equal(await page.locator('#destination').isHidden(), first)
    assert.deepEqual(await read(folder), external)

    if (first) {
      await button('Save').tap()
      await button('Load newer file').waitFor()
      await write({ maps: renamed('Changed again') }, folder)
      await button('Load newer file').tap()
      await message('Nothing was loaded or saved.')
      assert.ok(await page.locator('#destination').isHidden())
      assert.equal(await page.locator('#undo').getAttribute('title'), undoTitle)
      await write({ maps: brokenMaps }, folder)
    }

    await button('Save').tap()
    await button('Load newer file').tap()
    await message('Your unsaved story.json changes are still here.')
    assert.match(await page.locator('#message').innerText(), /Loaded maps.json .*Earlier undo history was cleared/)
    assert.equal(await line.inputValue(), 'Local story edit.')
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: story.json')
    assert.equal(await button('Undo').isDisabled(), true)
    assert.deepEqual(await read(folder), external)

    if (first) {
      assert.equal(await page.locator('#destination').innerText(), 'Folder: other-checkout')
      assert.deepEqual(await read(), project, 'project root stays untouched')
      await open()
      await message('Your unsaved work is back (last folder: other-checkout).')
      assert.equal(await page.locator('#destination').innerText(), 'Not connected (draft from other-checkout)')
    }
    await button('Save').tap()
    await page.getByRole('dialog').getByText('no maps entry "missing_room"').waitFor()
    await button('Keep editing').tap()
    assert.deepEqual(await read(folder), external, 'invalid pair is not written')
  })

  test('download fallback stays available when the browser has no directory picker', async t => {
    const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} })
    page.setDefaultTimeout(8_000)
    await page.route(/\/src\/data\/(maps|story)\.json$/, route =>
      route.fulfill({ contentType: 'application/json', body: project[/(\w+)\.json$/.exec(route.request().url())[1]] }))
    await page.addInitScript(() => { delete window.showDirectoryPicker })
    await page.goto(`${origin}/tools/editor.html`)
    await page.locator('[role=tab][aria-selected=true]').waitFor()

    assert.equal(await page.locator('#save').innerText(), 'Download')
    assert.ok(await page.locator('#destination').isHidden())
    await page.getByRole('button', { name: 'Files', exact: true }).tap()
    assert.ok(await page.locator('#save-as').isHidden())
    assert.ok(await page.locator('#open-folder').isHidden())
    await page.keyboard.press('Escape')

    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.locator('[data-dialogue-entry="entity:sunlit_meadow:test_sign"]').tap()
    await page.getByLabel('Dialogue text for line 1').fill('Downloaded edit')
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download', exact: true }).tap(),
    ])
    assert.equal(file.suggestedFilename(), 'maps.json')
    assert.match(readFileSync(await file.path(), 'utf8'), /Downloaded edit/)
  })
})
