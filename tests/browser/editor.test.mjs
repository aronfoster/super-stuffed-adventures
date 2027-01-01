import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, test } from 'node:test'
import { createServer } from 'vite'
import { storageKeys } from '../../src/data/index.ts'
import { exitSpots } from '../../tools/editor/document.mjs'
import { patchJson } from '../../tools/editor/json.mjs'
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
async function editor(t, options) {
  // The tests share a server, so each closes only its own browser.
  const { page, origin } = await openPage(t, { httpServer: server.httpServer, close() {} }, options)
  page.setDefaultTimeout(8_000)
  const disk = { ...project }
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
  const write = files => page.evaluate(async files => {
    const root = await navigator.storage.getDirectory()
    for (const [name, text] of Object.entries(files)) {
      const stream = await (await root.getFileHandle(`${name}.json`, { create: true })).createWritable()
      await stream.write(text)
      await stream.close()
    }
  }, files)
  const read = () => page.evaluate(async names => {
    const root = await navigator.storage.getDirectory()
    return Object.fromEntries(await Promise.all(names.map(async name =>
      [name, await (await (await root.getFileHandle(`${name}.json`)).getFile()).text()])))
  }, names)
  const pickWayIn = async ({ x, y }) => {
    await page.getByLabel('Way in from').selectOption('sunlit_meadow')
    await button(`Column ${x}, row ${y}`).tap()
    await page.getByText(`The way in is at column ${x}, row ${y}.`).waitFor()
  }
  const addRoom = async (name, { talker, tile } = {}) => {
    await button('New room').tap()
    await page.getByLabel('Name', { exact: true }).fill(name)
    if (talker) await page.getByLabel('Someone to talk to').selectOption({ label: talker })
    if (tile) await pickWayIn(tile)
    await button('Create room').tap()
    await message(`Created ${name}`)
  }
  await open()
  await write(project)
  return { page, button, message, open, write, read, addRoom, pickWayIn, disk }
}

describe('room editor', { concurrency: true }, () => {
  test('a new room with tiles and dialogue plays unsaved, saves small changes and reopens', async t => {
    const { page, button, message, open, read, addRoom, pickWayIn, disk } = await editor(t)
    assert.equal(await page.locator('#room').inputValue(), 'sunlit_meadow')
    await page.evaluate(key => localStorage.setItem(key, 'family save'), storageKeys.save)
    await addRoom('Zz Test Hill', { talker: 'Pebble' })
    assert.equal(await page.locator('#room').inputValue(), 'room_zz_test_hill')

    // A drag is one stroke and one undo step. A tap paints one tile.
    const canvas = page.locator('[data-tiles-canvas]')
    const middle = (x, y) => canvas.evaluate((canvas, [x, y]) => {
      const { left, top } = canvas.getBoundingClientRect()
      const { originX, originY, cell } = canvas.dataset
      return [left + +originX + (x + 0.5) * cell, top + +originY + (y + 0.5) * cell]
    }, [x, y])
    await page.locator('[data-tiles-swatch="T"]').tap()
    await page.mouse.move(...await middle(2, 2))
    await page.mouse.down()
    await page.mouse.move(...await middle(6, 2), { steps: 3 })
    await page.mouse.up()
    await page.touchscreen.tap(...await middle(8, 4))
    assert.doesNotMatch(await page.locator('#workspace').innerText(), /null|undefined/)
    assert.match(await page.locator('#undo').getAttribute('title'), /^Undo: /)
    await button('Undo').tap()
    await button('Undo').tap()
    assert.equal(await page.locator('#undo').getAttribute('title'), 'Undo: New room')
    await button('Redo').tap()
    await button('Redo').tap()

    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.getByLabel('Dialogue text for line 1').fill('Hold on to your kite!')
    await page.getByRole('tab', { name: 'Tiles' }).tap()
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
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

  test('both tabs use the whole window, and nested dialogue stays readable, at every supported size', async t => {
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

      await page.getByRole('tab', { name: 'Tiles' }).tap()
      const tiles = await page.evaluate(() => ({
        canvas: document.querySelector('[data-tiles-canvas]').clientWidth,
        clipped: [...document.querySelectorAll('#editor button, #editor select')].map(el => el.getBoundingClientRect())
          .filter(r => r.width && (r.left < 0 || r.right > innerWidth)).length,
      }))
      assert.ok(tiles.canvas >= 560, `${size}: map is ${tiles.canvas}px wide`)
      assert.equal(tiles.clipped, 0, `${size}: Tiles controls are clipped`)
    }
  })

  test('changes made elsewhere are never overwritten without a choice', async t => {
    const { page, button, message, write, read, addRoom } = await editor(t)
    const theirStory = edited(project.story, story => { story.quests.lotus_island.name = 'Theirs' })
    await addRoom('First', { tile: wayIn })
    await write({ story: theirStory })
    await button('Save').tap()
    await message('Saved maps.json.')
    assert.equal((await read()).story, theirStory, 'an untouched file keeps the newer contents')

    const theirMaps = renamed('Theirs')
    await write({ maps: theirMaps })
    await addRoom('Second', { tile: otherWay })
    await button('Save').tap()
    await button('Keep editing').tap()
    assert.equal((await read()).maps, theirMaps)
    assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json')

    await button('Save').tap()
    await button('Load newer file').tap()
    await message('Undo brings your version back.')
    assert.ok((await page.locator('#room option').allTextContents()).includes('Theirs'))
    assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
    await button('Undo').tap()
    assert.ok((await page.locator('#room option').allTextContents()).includes('Second'))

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
})
