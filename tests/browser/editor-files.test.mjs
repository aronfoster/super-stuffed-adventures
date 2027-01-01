import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createServer } from 'vite'
import { withTestField } from '../helpers/editor.mjs'
import { openPage } from './game.mjs'

const maps = readFileSync('src/data/maps.json', 'utf8')
const story = JSON.parse(readFileSync('src/data/story.json', 'utf8'))
story.scenes.zz_save = [{ t: 'say', text: 'Before the save.' }]
const { id, texts: project } = withTestField({ maps, story: JSON.stringify(story) })
const draftKey = 'ssa-room-editor.draft'

/** Two independent folders in the browser's private filesystem. */
async function editor(t) {
  const server = await createServer({
    configFile: 'tools/editor/vite.config.mjs', cacheDir: 'node_modules/.vite-editor-files-test',
    server: { port: 0, open: false, watch: null },
  })
  await server.listen()
  const { page, origin } = await openPage(t, server)
  page.setDefaultTimeout(8_000)
  page.on('dialog', dialog => dialog.accept())
  await page.route(/\/src\/data\/(maps|story)\.json$/, route =>
    route.fulfill({ contentType: 'application/json', body: project[/(\w+)\.json$/.exec(route.request().url())[1]] }))
  await page.addInitScript(() => {
    window.pick = 'first'
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(window.pick)
  })
  await page.goto(`${origin}/tools/editor.html`)
  const button = name => page.getByRole('button', { name, exact: true })
  const message = text => page.locator('#message').filter({ hasText: text }).waitFor()
  const write = (name, files) => page.evaluate(async ({ name, files }) => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true })
    for (const [key, text] of Object.entries(files)) {
      const stream = await (await dir.getFileHandle(`${key}.json`, { create: true })).createWritable()
      await stream.write(text)
      await stream.close()
    }
  }, { name, files })
  const read = name => page.evaluate(async name => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name)
    const file = async key => (await (await dir.getFileHandle(`${key}.json`)).getFile()).text()
    return { maps: await file('maps'), story: await file('story') }
  }, name)
  const setting = async (name, value) => {
    await button('Room settings').tap()
    await page.locator('#settings').getByLabel(name).selectOption(value)
    await page.keyboard.press('Escape')
  }
  const editStory = async text => {
    await page.getByRole('tab', { name: 'Dialogue' }).tap()
    await page.locator('input[data-dialogue-search]').fill('zz_save')
    await page.locator('[data-dialogue-entry="scene:zz_save"]').tap()
    await page.getByLabel('Dialogue text for line 1').fill(text)
  }
  await write('first', project)
  await button('Files').tap()
  await button('Open game folder…').tap()
  await message('Opened first.')
  await page.locator('#room').selectOption(id)
  return { page, button, message, write, read, setting, editStory }
}

test('Save As writes the checked pair and keeps edits made during folder comparison and backup in the draft', async t => {
  const { page, button, message, write, read, setting, editStory } = await editor(t)
  await write('copy', project)
  await setting('Outside the room', 'grass')
  await page.evaluate(() => {
    window.pick = 'copy'
    const proto = FileSystemDirectoryHandle.prototype
    const same = proto.isSameEntry
    const directory = proto.getDirectoryHandle
    proto.isSameEntry = async function (other) {
      await new Promise(resolve => { window.resumeComparison = resolve })
      return same.call(this, other)
    }
    proto.getDirectoryHandle = async function (name, options) {
      if (name === '.ssa-backups') await new Promise(resolve => { window.resumeBackup = resolve })
      return directory.call(this, name, options)
    }
  })
  await button('Files').tap()
  await button('Save As…').tap()
  await page.waitForFunction(() => !!window.resumeComparison)
  await editStory('During comparison.')
  await page.evaluate(() => window.resumeComparison())
  await button('Replace files').tap()
  await page.waitForFunction(() => !!window.resumeBackup)
  await setting('Outside the room', 'sand')
  await page.evaluate(() => window.resumeBackup())
  await message('Saved maps.json.')
  await message('Edits made during the save are still unsaved.')
  const copy = await read('copy')
  assert.deepEqual(await read('first'), project)
  assert.equal(JSON.parse(copy.maps)[id].outside, 'grass')
  assert.equal(copy.story, project.story)
  assert.equal(await page.locator('#saved').innerText(), 'Unsaved: maps.json and story.json')
  const draft = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), draftKey)
  assert.equal(draft.destination, 'copy')
  assert.deepEqual(draft.base, copy)
  assert.equal(draft.live.maps[id].outside, 'sand')
  assert.equal(draft.live.story.scenes.zz_save[0].text, 'During comparison.')

  await page.reload()
  await message('Your unsaved work is back (last folder: copy).')
  await page.evaluate(() => { window.pick = 'copy' })
  await button('Save').tap()
  await button('Save to copy').tap()
  await message('Saved maps.json and story.json.')
  const saved = await read('copy')
  assert.deepEqual(JSON.parse(saved.maps), draft.live.maps)
  assert.deepEqual(JSON.parse(saved.story), draft.live.story)
})

test('an unusable external file cannot replace the open pair, undo history or draft, or break the next startup', async t => {
  const { page, button, message, write, read, editStory } = await editor(t)
  await editStory('Keep my draft.')
  const undo = await button('Undo').getAttribute('title')
  await page.waitForFunction(key => !!localStorage.getItem(key), draftKey)
  const draft = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), draftKey)
  const malformed = JSON.parse(project.maps)
  const exit = malformed[id].entities.find(e => e.touch)
  exit.touch = exit.touch[0]
  await write('first', { maps: JSON.stringify(malformed) })
  await button('Save').tap()
  await button('Load newer file').tap()
  await message('The data could not be checked')
  assert.equal(await button('Undo').getAttribute('title'), undo)
  assert.equal(await page.getByLabel('Dialogue text for line 1').inputValue(), 'Keep my draft.')
  assert.equal(await page.locator('#saved').innerText(), 'Unsaved: story.json')
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), draftKey), draft)
  assert.equal((await read('first')).story, project.story)

  draft.live.maps = malformed
  await page.addInitScript(({ key, draft }) => localStorage.setItem(key, JSON.stringify(draft)), { key: draftKey, draft })
  await page.reload()
  await message('Unsaved work from last time could not be read.')
  await page.locator('[role=tab][aria-selected=true]').waitFor()
  assert.equal(await page.locator('#saved').innerText(), 'No unsaved changes')
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')))
  assert.deepEqual(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), draftKey), draft)
  await editStory('A new edit.')
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.live.story.scenes.zz_save[0].text === 'A new edit.', draftKey)
})

test('an imported unused tile that takes a saved letter survives switching sets and saving', async t => {
  const { page, button, message, read, setting } = await editor(t)
  const imported = JSON.parse(project.maps)
  const room = imported[id]
  room.tiles = room.tiles.map(row => row.replaceAll(';', 'c'))
  room.legend.c = room.legend[';']
  room.legend[';'] = { asset: 'tile.grass', solid: true }
  await page.locator('#file-input').setInputFiles({ name: 'maps.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) })
  await message('Opened. Save keeps it')
  await setting('Tileset', 'lotus_grove')
  await setting('Tileset', 'sunlit_meadow')
  await button('Save').tap()
  await message('Saved maps.json.')
  assert.deepEqual(JSON.parse((await read('first')).maps), imported)
})
