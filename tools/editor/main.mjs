import {
  addRoom, connectedRooms, connectRooms, createDocument, exitSpots, findNotes, findProblems, gameData, nameLimit, names, limits, openTiles, playtestState, readFile, resizeRoom, sizes,
} from './document.mjs'
import { groundOf, legendOf, paletteOf, tilesetOf, tilesets, withOutside, withTileset } from './tilesets.mjs'
import { LOTUS_OUTSIDES } from '../../src/art/lotus/lotusEnvironment.ts'
import { backupDirName, canWriteFolders, download, inspectFolder, pickFolder, planDraftReconnect, readDraft } from './files.mjs'

const $ = selector => document.querySelector(selector)
const workspace = $('#workspace')
const roomSelect = $('#room')
const draftKey = 'ssa-room-editor.draft'
const fileList = list => list.map(name => `${name}.json`).join(' and ')

let doc
let roomId = 'sunlit_meadow'
let tab = 'tiles'
let lastEntity // Going between Objects and Dialogue stays on the same object.
let mounted
let modules
let folder
let draftDestination = null // Remembered label only (no persisted handle) after reloading a draft.
let busy = false
let keepDrafts = false
let typing
let problems = []
let notes = []

// ---------------------------------------------------------------- messages and dialogs

function message(text, error = false) {
  const line = $('#message')
  line.textContent = text
  line.classList.toggle('error', error)
}

/** Everything shown comes from files, so build it as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

/** Resolves to the chosen value, or null for Escape. `actions` maps values to labels. The last is primary. */
function ask(title, content, actions) {
  const { promise, resolve } = Promise.withResolvers()
  const dialog = el('dialog')
  const close = value => { dialog.close(); resolve(value) }
  const buttons = Object.entries(actions).map(([value, label]) => el('button', { type: 'button', textContent: label, onclick: () => close(value) }))
  buttons.at(-1).className = 'primary'
  const heading = el('h2', { id: 'ask-title', textContent: title })
  dialog.setAttribute('aria-labelledby', heading.id)
  dialog.append(el('div', { className: 'stack' }, heading, ...content(close), el('div', { className: 'choices' }, ...buttons)))
  dialog.addEventListener('close', () => { dialog.remove(); resolve(null) })
  document.body.append(dialog)
  dialog.showModal()
  buttons.at(-1).focus()
  return promise
}
const paragraphs = (...lines) => () => lines.map(textContent => el('p', { textContent }))

// ---------------------------------------------------------------- tabs

/** Fields may commit when they lose focus. Do that before reading or replacing the data. */
function flush() {
  const field = document.activeElement
  if (!workspace.contains(field)) return
  field.blur()
  if (field.isConnected) field.focus({ preventScroll: true })
}

function refresh() {
  typing = null
  if (!Object.hasOwn(doc.live.maps, roomId)) {
    roomId = Object.hasOwn(doc.live.maps, 'sunlit_meadow') ? 'sunlit_meadow' : Object.keys(doc.live.maps)[0]
  }
  update()
  try {
    mounted?.refresh()
  } catch (error) {
    broken(error)
  }
}

function broken(error) {
  console.error(error)
  message(`The ${tab} tab had a problem: ${error.message} Your changes are still here.`, true)
}

const api = {
  get: () => ({ maps: doc.live.maps, story: doc.live.story, roomId }),
  edit(label, fn) {
    // Typing in one field is one undo step until there is a pause.
    const field = document.activeElement
    const text = field?.matches('textarea, input:not([type]), input[type=text], input[type=search]') ? field : null
    const merge = !!text && typing?.field === text && typing.label === label && Date.now() - typing.time < 1000
    try {
      if (!doc.edit(label, fn, { roomId, merge })) return
    } catch (error) {
      message(`That change did not work: ${error.message}`, true)
      throw error
    }
    typing = text && { field: text, label, time: Date.now() }
    update()
  },
  message: text => message(text),
  selectRoom(id) {
    if (id === roomId || !Object.hasOwn(doc.live.maps, id)) return
    roomId = id
    refresh()
  },
  palette: () => paletteOf(doc.live.maps[roomId]),
  showObjects: entityId => showTab('objects', entityId),
  showDialogue(entityId) {
    showTab('dialogue', entityId)
    const entity = findEntity(entityId)
    if (!entity?.use && !entity?.touch) message(`${entity?.name || entityId} has nothing to say yet.`)
  },
}

const findEntity = id => doc.live.maps[roomId].entities.find(e => e.id === id)

function showTab(name, entityId) {
  if (entityId) lastEntity = entityId
  else if (name !== 'tiles' && lastEntity && findEntity(lastEntity)) entityId = lastEntity
  flush()
  try {
    mounted?.destroy()
  } catch (error) {
    console.error(error)
  }
  mounted = null
  typing = null
  tab = name
  for (const button of document.querySelectorAll('[data-tab]')) button.setAttribute('aria-selected', button.dataset.tab === name)
  workspace.setAttribute('aria-labelledby', `tab-${name}`)
  const root = el('div')
  workspace.replaceChildren(root)
  try {
    if (modules[name] instanceof Error) throw modules[name]
    mounted = name === 'tiles' ? modules.tiles.mount(root, api) : modules[name].mount(root, api, { objects: name === 'objects', entityId })
  } catch (error) {
    broken(error)
  }
}

// ---------------------------------------------------------------- status

let checkTimer
let draftTimer

function update() {
  const { maps } = doc.live
  const rooms = Object.entries(maps).map(([id, map]) => [id, map.name])
  if (roomSelect.dataset.rooms !== JSON.stringify(rooms)) {
    roomSelect.replaceChildren(...rooms.map(([value, textContent]) => el('option', { value, textContent })))
    roomSelect.dataset.rooms = JSON.stringify(rooms)
  }
  roomSelect.value = roomId
  for (const [id, label, verb] of [['undo', doc.canUndo, 'Undo'], ['redo', doc.canRedo, 'Redo']]) {
    $(`#${id}`).disabled = !label || busy
    $(`#${id}`).title = label ? `${verb}: ${label}` : ''
  }
  if (settings.matches(':popover-open')) showSettings()
  $('#connect-room').hidden = connectedRooms(maps).has(roomId)
  const dirty = doc.dirty()
  $('#saved').textContent = dirty.length ? `Unsaved: ${fileList(dirty)}` : 'No unsaved changes'
  $('#saved').classList.toggle('dirty', dirty.length > 0)
  const dest = $('#destination')
  if (folder) {
    dest.hidden = false
    dest.textContent = `Folder: ${folder.label}`
    dest.title = `Saving to ${folder.label}`
  } else if (draftDestination) {
    dest.hidden = false
    dest.textContent = `Not connected (draft from ${draftDestination})`
    dest.title = `No folder is connected after reload. Draft was last targeting ${draftDestination}.`
  } else {
    dest.hidden = true
    dest.textContent = ''
    dest.title = ''
  }
  $('#save').disabled = busy
  $('#save').title = folder ? `Save to ${folder.label}` : ''
  $('#save-as').disabled = busy
  $('#open-folder').disabled = busy
  clearTimeout(checkTimer)
  checkTimer = setTimeout(check, 200)
  clearTimeout(draftTimer)
  draftTimer = setTimeout(storeDraft, 300)
}

function check() {
  problems = findProblems(doc.live)
  try {
    notes = findNotes(doc.live)
  } catch {
    notes = [] // The problem list already says the data cannot be checked.
  }
  const button = $('#checks')
  const count = (list, word) => `${list.length} ${word}${list.length === 1 ? '' : 's'}`
  button.textContent = problems.length ? count(problems, 'problem') : notes.length ? count(notes, 'note') : 'No problems found'
  button.disabled = !problems.length && !notes.length
  button.classList.toggle('problems', problems.length > 0)
}

const issueList = (list, close) => el('ul', {}, ...list.slice(0, 50).map(text => {
  const id = /^map (\S+)/.exec(text)?.[1]
  const item = el('li', {}, el('span', { textContent: text }))
  if (id && Object.hasOwn(doc.live.maps, id)) {
    item.append(el('button', { type: 'button', textContent: 'Show room', onclick() { close(null); api.selectRoom(id) } }))
  }
  return item
}))

const issues = close => [[problems, 'These can break the game:'], [notes, 'You can playtest these, but the project will not build until they are fixed:']]
  .flatMap(([list, text]) => list.length ? [el('p', { textContent: text }), issueList(list, close)] : [])

function showChecks() {
  check()
  ask('Checks', issues, { close: 'Close' })
}

// ---------------------------------------------------------------- unsaved work

function storeDraft() {
  if (!keepDrafts) return
  try {
    if (!doc.dirty().length) return localStorage.removeItem(draftKey)
    const destination = folder?.label ?? draftDestination ?? null
    localStorage.setItem(draftKey, JSON.stringify({ base: doc.base, live: doc.live, roomId, ...(destination && { destination }) }))
  } catch {
    keepDrafts = false
    message('This browser cannot keep a copy of unsaved work. Save or download often.', true)
  }
}

/** One tab keeps drafts. A second would overwrite them. */
function claimDrafts() {
  if (!navigator.locks) return Promise.resolve(true)
  return new Promise(resolve => {
    navigator.locks.request(draftKey, { signal: AbortSignal.timeout(1000) }, () => {
      resolve(true)
      return new Promise(() => {}) // Held until the page closes.
    }).catch(() => resolve(false))
  })
}

async function restoreDraft() {
  let restored
  try {
    const raw = localStorage.getItem(draftKey)
    if (!raw) return
    restored = readDraft(doc, JSON.parse(raw))
  } catch (error) {
    console.warn('Unreadable draft', error)
    return message('Unsaved work from last time could not be read.', true)
  }
  if (!restored) return
  doc = restored.doc
  if (restored.stale.length) {
    const choice = await ask('Use your unsaved work?', paragraphs(
      `You have unsaved work from last time, but ${fileList(restored.stale)} changed since then.`,
      'Saving your work would replace those newer changes.',
    ), { draft: 'Use my unsaved work', files: 'Use the newer files' })
    if (choice !== 'draft') {
      doc.undo()
      return message('Using the newer files. Redo brings your unsaved work back.')
    }
  }
  draftDestination = restored.destination
  if (restored.roomId) roomId = restored.roomId
  message(restored.destination
    ? `Your unsaved work is back (last folder: ${restored.destination}). No folder is connected yet — Save will ask where to save. Undo returns to the saved files.`
    : 'Your unsaved work is back. Undo returns to the saved files.')
}

// ---------------------------------------------------------------- files

function downloadFiles(list) {
  for (const name of list) download(name, doc.serialize(name).text)
  message(`Downloaded ${fileList(list)}. To keep the changes, put the download in the game's src/data folder.`)
}

/**
 * Bring in anything that changed on disk for a project folder.
 * Returns 'ok' (ready to continue), 'loaded' (user loaded newer files), or 'cancelled'.
 */
async function reconcile(targetFolder) {
  const disk = await targetFolder.read()
  const changed = names.filter(name => disk[name] !== doc.base[name])
  if (!changed.length) return 'ok'
  const next = Object.fromEntries(changed.map(name => [name, disk[name]]))
  const clash = changed.filter(name => doc.dirty().includes(name))
  if (!clash.length) {
    doc.adopt(next)
    refresh()
    return 'ok'
  }
  const choice = await ask('The file changed on disk', paragraphs(
    `Something else changed ${fileList(clash)} after you opened it. Nothing has been saved.`,
    'Load the newer file to continue from it. Undo then brings your version back.',
  ), { cancel: 'Keep editing', download: 'Download my version', load: 'Load newer file' })
  if (choice === 'download') downloadFiles(clash)
  if (choice === 'load') {
    doc.adopt(next)
    refresh()
    message(`Loaded the newer ${fileList(changed)}. Undo brings your version back.`)
    return 'loaded'
  }
  return 'cancelled'
}

/** Run one file operation at a time and report how it ended. */
async function withFiles(run) {
  flush()
  if (busy) return
  busy = true
  update()
  try {
    await run()
  } catch (error) {
    if (error.name === 'AbortError') message('Cancelled. Your changes are still here.')
    else {
      console.warn(error)
      message(`${error.message} Your changes are still here.`, true)
    }
  } finally {
    busy = false
    update()
  }
}

async function confirmReadyToSave() {
  check()
  if (!problems.length && !notes.length) return true
  const choice = await ask('This is not ready for the project', close => [
    ...issues(close), el('p', { textContent: 'Your work is kept in this browser while you finish it.' }),
  ], { save: 'Save anyway', cancel: 'Keep editing' })
  return choice === 'save'
}

function describeRejectedTarget(target, { allowPlain = false } = {}) {
  if (target.status === 'partial') {
    return `${target.label} has ${target.present}.json without ${target.missing}.json. Choose a complete game data folder or a different empty folder so nothing is overwritten by mistake.`
  }
  if (target.status === 'foreign' || target.status === 'invalid') {
    return `${target.label}: ${target.reason} Nothing was opened or overwritten.`
  }
  if (!allowPlain && target.status === 'plain') {
    return 'That folder has no maps.json and story.json. Choose the game folder or its src/data folder, or use Files › Save As… to save a new copy.'
  }
  return null
}

function setFolder(next) {
  folder = next
  draftDestination = null
}

async function createInPlainFolder(target) {
  const otherNote = target.hasOtherFiles
    ? 'Other files already in that folder will be left alone.'
    : 'Both files will be created there.'
  const choice = await ask(`Create files in ${target.label}?`, paragraphs(
    `${target.label} does not have maps.json and story.json yet. Saving here creates a complete maps.json and story.json copy of your current work.`,
    otherNote,
  ), { cancel: 'Cancel', create: 'Create files' })
  if (choice !== 'create') {
    message('Cancelled. Your changes are still here.')
    return
  }
  await target.folder.allow()
  const serialized = Object.fromEntries(names.map(name => [name, doc.serialize(name)]))
  const texts = Object.fromEntries(names.map(name => [name, serialized[name].text]))
  const result = await target.folder.saveNewPair(texts)
  if (!result.ok) {
    if (result.written.length) {
      const reason = result.stale
        ? `${result.failed}.json appeared on disk before it could be written`
        : result.error.message
      message(`Only ${fileList(result.written)} was written to ${target.label}; ${result.failed}.json could not be saved (${reason}). Your active folder did not change and your work is still here.`, true)
      return
    }
    if (result.stale) {
      message(`${fileList(result.stale)} appeared in ${target.label} before saving. Nothing was written, and your work is still here.`, true)
      return
    }
    message(`Could not save ${result.failed}.json to ${target.label}: ${result.error.message} Your work is still here.`, true)
    return
  }
  setFolder(result.folder)
  for (const name of names) doc.markSaved(name, serialized[name])
  storeDraft()
  message(`Saved ${fileList(result.written)}. Folder: ${folder.label}.`)
}

async function saveToExistingFolder(targetFolder, toWrite, { expected, isProjectSave, switchFolder = false }) {
  const serialized = Object.fromEntries(names.map(name => [name, doc.serialize(name)]))
  const payload = Object.fromEntries(toWrite.map(name => [name, serialized[name].text]))
  const result = await targetFolder.saveExisting(payload, expected)

  if (result.ok) {
    if (switchFolder) setFolder(targetFolder)
    for (const name of switchFolder ? names : result.written) doc.markSaved(name, serialized[name])
    storeDraft()
    const folderNote = switchFolder ? ` Folder: ${targetFolder.label}.` : ''
    const backupNote = result.backup ? ` Backup saved in ${backupDirName}/.` : ''
    const pruneNote = result.pruneError ? ' Old backups could not be pruned.' : ''
    message(`Saved ${fileList(result.written)}.${folderNote}${backupNote}${pruneNote}`)
    return true
  }

  if (result.written.length) {
    const backupNote = result.backup ? ` Previous files were backed up in ${backupDirName}/${result.backup}.` : ''
    if (isProjectSave) {
      if (!folder) setFolder(targetFolder)
      for (const name of result.written) doc.markSaved(name, serialized[name])
      storeDraft()
    }
    const why = result.stale
      ? `${result.failed}.json changed on disk before it could be written`
      : result.error.message
    const lead = isProjectSave
      ? `Saved ${fileList(result.written)}, but ${result.failed}.json could not be saved: ${why}.`
      : `Only ${fileList(result.written)} was written to ${targetFolder.label}; ${result.failed}.json could not be saved: ${why}. Your active folder did not change.`
    message(`${lead}${backupNote} Your unsaved changes are still here.`, true)
    return false
  }

  if (result.stale) {
    if (isProjectSave) {
      const status = await reconcile(targetFolder)
      if (status !== 'cancelled' && !folder) setFolder(targetFolder)
      if (status === 'ok') {
        message(`${fileList(result.stale)} changed on disk during save and has been loaded. Review and click Save again.`)
      }
    } else {
      message(`${fileList(result.stale)} changed in ${targetFolder.label} before saving. Nothing was overwritten, and your changes are still here.`, true)
    }
    return false
  }

  const backupNote = result.backup ? ` Previous files were backed up in ${backupDirName}/${result.backup}.` : ''
  message(`Could not save ${result.failed}.json: ${result.error.message}${backupNote} Your changes are still here.`, true)
  return false
}

async function saveAsToExisting(target) {
  await target.folder.allow()
  const disk = await target.folder.read()
  const serialized = Object.fromEntries(names.map(name => [name, doc.serialize(name)]))
  const toWrite = names.filter(name => disk[name] !== serialized[name].text)
  if (!toWrite.length) {
    setFolder(target.folder)
    for (const name of names) doc.markSaved(name, serialized[name])
    storeDraft()
    return message(`Already up to date in ${folder.label}. No files changed.`)
  }

  const sameAsCurrent = !!folder && await folder.isSame(target.folder)
  if (sameAsCurrent && names.every(name => disk[name] === doc.base[name])) {
    await saveToExistingFolder(target.folder, toWrite, { expected: doc.base, isProjectSave: true })
    return
  }

  const fromNote = draftDestination && target.label !== draftDestination
    ? `This recovered draft was last saved in ${draftDestination}, not ${target.label}. `
    : ''
  const choice = await ask(`Replace files in ${target.label}?`, paragraphs(
    `${fromNote}${target.label} already has maps.json and story.json. Saving here replaces ${fileList(toWrite)} with your current editor files.`,
    `A backup of both previous files will be saved in ${backupDirName}/.`,
  ), { cancel: 'Cancel', replace: 'Replace files' })
  if (choice !== 'replace') return message('Cancelled. Your changes are still here.')

  await saveToExistingFolder(target.folder, toWrite, { expected: disk, isProjectSave: false, switchFolder: true })
}

async function saveRecoveredDraft(target) {
  await target.folder.allow()
  const disk = await target.folder.read()
  const plan = planDraftReconnect(disk, doc.base, { targetLabel: target.label, draftDestination })
  if (plan.action === 'save-as') {
    await saveAsToExisting(target)
    return
  }
  if (plan.action === 'conflict') {
    const choice = await ask(`${target.label} does not match your saved draft`, paragraphs(
      `${fileList(plan.changed)} in ${target.label} differs from the files this draft was based on. Nothing has been saved.`,
      `Load the files from ${target.label}, or cancel and use Files › Save As… to replace them.`,
    ), { cancel: 'Keep editing', download: 'Download my version', load: 'Load folder files' })
    if (choice === 'download') downloadFiles(doc.dirty().length ? doc.dirty() : plan.changed)
    if (choice === 'load') {
      doc.adopt(Object.fromEntries(plan.changed.map(name => [name, disk[name]])))
      setFolder(target.folder)
      refresh()
      const tail = doc.canUndo
        ? 'Undo brings your version back.'
        : doc.dirty().length ? `Your unsaved ${fileList(doc.dirty())} changes are still here.` : ''
      message(`Loaded ${fileList(plan.changed)} from ${folder.label}.${tail ? ` ${tail}` : ''}`)
    }
    return
  }

  const dirty = doc.dirty()
  const choice = await ask(`Save recovered draft to ${target.label}?`, paragraphs(
    `Reconnect to ${target.label} and save ${fileList(dirty)}? No folder was kept after reload.`,
    `A backup of both previous files will be saved in ${backupDirName}/.`,
  ), { cancel: 'Cancel', save: `Save to ${target.label}` })
  if (choice !== 'save') return message('Cancelled. Your changes are still here.')
  await saveToExistingFolder(target.folder, dirty, { expected: doc.base, isProjectSave: false, switchFolder: true })
}

const save = () => withFiles(async () => {
  if (!doc.dirty().length) return message('Everything is saved.')
  if (!await confirmReadyToSave()) return
  if (!canWriteFolders) return downloadFiles(doc.dirty())

  if (folder) {
    await folder.allow()
    if (await reconcile(folder) !== 'ok') return
    const dirty = doc.dirty()
    if (!dirty.length) return message('Everything is saved.')
    await saveToExistingFolder(folder, dirty, { expected: doc.base, isProjectSave: true })
    return
  }

  message(draftDestination
    ? `Last folder was ${draftDestination}. Choose where to save maps.json and story.json.`
    : 'Choose where to save maps.json and story.json.')
  const target = await inspectFolder(await pickFolder())
  const rejected = describeRejectedTarget(target, { allowPlain: true })
  if (rejected) throw new Error(rejected)

  if (target.status === 'plain') {
    await createInPlainFolder(target)
    return
  }

  if (draftDestination) {
    await saveRecoveredDraft(target)
    return
  }

  await target.folder.allow()
  const status = await reconcile(target.folder)
  if (status === 'loaded') {
    setFolder(target.folder)
    return
  }
  if (status !== 'ok') return
  const dirty = doc.dirty()
  if (!dirty.length) {
    setFolder(target.folder)
    return message(`Already up to date in ${folder.label}.`)
  }
  await saveToExistingFolder(target.folder, dirty, { expected: doc.base, isProjectSave: true, switchFolder: true })
})

const saveAs = () => withFiles(async () => {
  if (!canWriteFolders) return downloadFiles(names)
  if (!await confirmReadyToSave()) return

  message('Choose a folder to save maps.json and story.json.')
  const target = await inspectFolder(await pickFolder())
  const rejected = describeRejectedTarget(target, { allowPlain: true })
  if (rejected) throw new Error(rejected)

  if (target.status === 'plain') {
    await createInPlainFolder(target)
    return
  }

  await saveAsToExisting(target)
})

const openFolder = () => withFiles(async () => {
  const target = await inspectFolder(await pickFolder())
  const rejected = describeRejectedTarget(target, { allowPlain: false })
  if (rejected) throw new Error(rejected)
  const status = await reconcile(target.folder)
  if (status === 'cancelled') return
  setFolder(target.folder)
  if (status === 'ok') message(doc.dirty().length ? `Opened ${folder.label}. Your unsaved changes are still here.` : `Opened ${folder.label}.`)
})

const openFiles = list => withFiles(async () => {
  const opened = {}
  for (const file of list) {
    if (file.size > 5_000_000) throw new Error(`${file.name} is too large.`)
    let result
    try {
      result = readFile(await file.text())
    } catch (error) {
      throw new Error(`${file.name}: ${error.message}`)
    }
    if (opened[result.name]) throw new Error(`Choose only one ${result.name}.json.`)
    opened[result.name] = result.value
  }
  const fatal = findProblems({ ...doc.live, ...opened }).find(text => text.startsWith('The data could not be checked'))
  if (fatal) throw new Error(fatal)
  const label = `Open ${fileList(Object.keys(opened))}`
  const changed = doc.edit(label, live => Object.assign(live, opened), { roomId })
  refresh()
  message(changed ? 'Opened. Save keeps it, Undo goes back.' : 'That file matches what is already here.')
})

// ---------------------------------------------------------------- room settings

const options = entries => entries.map(([value, textContent]) => el('option', { value, textContent }))
const tilesetOptions = () => options(Object.entries(tilesets).map(([id, { name }]) => [id, name]))
const tileOptions = entries => options(entries.map(([char, tile]) => [char, tile.asset.replace(/^tile\./, '').replaceAll(/[._]/g, ' ')]))

const outsideNames = { water: 'Water', grass: 'Grass', sand: 'Sand', darkness: 'Darkness', floor: 'Wooden floor' }

const settings = $('#settings')
const setting = settings.elements
setting.tileset.replaceChildren(...tilesetOptions())

function showSettings() {
  const map = doc.live.maps[roomId]
  $('#settings-title').textContent = map.name
  setting.tileset.value = tilesetOf(map)
  setting.outside.replaceChildren(...options([['', map.indoor ? 'Usual (darkness)' : 'Usual (water)'], ...LOTUS_OUTSIDES.map(id => [id, outsideNames[id] ?? id])]))
  // A choice from a newer file stays until someone picks another.
  if (map.outside && !LOTUS_OUTSIDES.includes(map.outside)) setting.outside.append(...options([[map.outside, map.outside]]))
  setting.outside.value = map.outside ?? ''
  setting.width.value = map.tiles[0].length
  setting.height.value = map.tiles.length
  setting.width.max = setting.height.max = limits.side
  const fill = setting.fill.value
  const ground = paletteOf(map).map(char => [char, map.legend[char]])
  setting.fill.replaceChildren(...tileOptions(ground))
  setting.fill.value = ground.some(([char]) => char === fill) ? fill : ground.find(([, tile]) => !tile.solid)?.[0] ?? ground[0]?.[0]
  settings.querySelector('.error').textContent = ''
}

/** Change the room behind the open settings. Each choice is one undo step. */
function changeRoom(label, fn) {
  if (!doc.edit(label, fn, { roomId })) return
  refresh()
  message(`${label}. Undo goes back.`)
}

settings.addEventListener('beforetoggle', event => {
  if (event.newState !== 'open') return
  flush()
  showSettings()
})
setting.tileset.onchange = () => {
  const id = setting.tileset.value
  const original = JSON.parse(doc.base.maps)[roomId]
  changeRoom(`Use ${tilesets[id].name} tiles`, ({ maps }) => { maps[roomId] = withTileset(maps[roomId], id, original) })
}
setting.outside.onchange = () => {
  const { value } = setting.outside
  changeRoom('Change outside the room', ({ maps }) => { maps[roomId] = withOutside(maps[roomId], value) })
}
settings.onsubmit = async event => {
  event.preventDefault()
  const size = { width: setting.width.valueAsNumber, height: setting.height.valueAsNumber, fill: setting.fill.value }
  const { tiles } = doc.live.maps[roomId]
  const resize = files => resizeRoom(files, roomId, size)
  try {
    resize(structuredClone(doc.live))
    if (size.width < tiles[0].length || size.height < tiles.length) {
      const choice = await ask('Make this room smaller?', paragraphs(
        `The room goes from ${tiles[0].length} by ${tiles.length} tiles to ${size.width} by ${size.height}. Tiles painted past the new edges are removed.`,
        'Undo brings them back.',
      ), { cancel: 'Keep the size', resize: 'Make it smaller' })
      if (choice !== 'resize') return
    }
    changeRoom(`Resize to ${size.width} by ${size.height}`, resize)
  } catch (error) {
    settings.querySelector('.error').textContent = error.message
  }
}

// ---------------------------------------------------------------- new room

const roomDialog = $('#room-dialog')
const roomForm = $('#room-dialog form')
const fields = roomForm.elements
fields.tileset.replaceChildren(...tilesetOptions())

function showTileset() {
  const id = fields.tileset.value
  const { indoor } = tilesets[id]
  fields.fill.replaceChildren(...tileOptions(openTiles(legendOf(id))))
  fields.fill.value = groundOf(id)
  const least = sizes(indoor)
  for (const name of ['width', 'height']) {
    fields[name].min = least[name]
    fields[name].max = limits.side
  }
  fields.width.value = indoor ? 14 : 24
  fields.height.value = indoor ? 11 : 16
}

/** A small map of the other room, drawn as one picture so that large rooms stay quick. */
let spot
let spots
const spotMap = $('#spots canvas')

function showSpots() {
  const from = fields.from.value
  spot = null
  spots = null
  fields.column.value = fields.row.value = ''
  $('#way-in').hidden = !from
  if (!from) return
  const map = doc.live.maps[from]
  const width = map.tiles[0].length, height = map.tiles.length
  spots = { map, width, height, free: new Map(exitSpots(doc.live, from).map(spot => [`${spot.x},${spot.y}`, spot])) }
  // Show the whole room if it fits. Large rooms scroll, so a tile is never too small to tap.
  spots.cell = Math.max(14, Math.min(32, Math.floor($('#spots').clientWidth / width), Math.floor(innerHeight / 2 / height)))
  fields.column.max = width - 1
  fields.row.max = height - 1
  fields.column.min = fields.row.min = 0
  $('#way-in-text').textContent = spots.free.size
    ? `Pick a tile in ${map.name} that leads to the new place. Pale tiles are free.` : `${map.name} has no free tile for a way in.`
  drawSpots()
  $('#spots').scrollTo((width * spots.cell - $('#spots').clientWidth) / 2, (height * spots.cell - $('#spots').clientHeight) / 2)
}

function drawSpots() {
  const { map, width, height, cell, free } = spots
  const ratio = width * height * cell * cell > 4_000_000 ? 1 : window.devicePixelRatio || 1
  spotMap.width = Math.round(width * cell * ratio)
  spotMap.height = Math.round(height * cell * ratio)
  spotMap.style.width = `${width * cell}px`
  spotMap.style.height = `${height * cell}px`
  spotMap.dataset.cell = cell
  const ctx = spotMap.getContext('2d')
  ctx.scale(ratio, ratio)
  const paint = (x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color
    ctx.fillRect(x * cell, y * cell, w * cell - 1, h * cell - 1)
  }
  ctx.fillStyle = '#c9d8b2'
  ctx.fillRect(0, 0, width * cell, height * cell)
  map.tiles.forEach((row, y) => [...row].forEach((char, x) =>
    paint(x, y, map.legend[char]?.solid ? '#55787c' : free.has(`${x},${y}`) ? '#f7efd2' : '#d9e6c4')))
  for (const e of map.entities) paint(e.x, e.y, '#b98a5a', e.w, e.h)
  if (!spot) return
  paint(spot.back.x, spot.back.y, '#1b7f8c')
  paint(spot.x, spot.y, '#f2b63c')
  ctx.strokeStyle = '#17333b'
  ctx.lineWidth = 3
  ctx.strokeRect(spot.x * cell + 1, spot.y * cell + 1, cell - 3, cell - 3)
}

function pickSpot(x, y) {
  spot = spots.free.get(`${x},${y}`) ?? null
  fields.column.value = x
  fields.row.value = y
  $('#way-in-text').textContent = spot
    ? `The way in is at column ${x}, row ${y}. Baba comes back to the teal tile beside it.`
    : `Column ${x}, row ${y} cannot take a way in. Pale tiles are free.`
  drawSpots()
}

spotMap.onclick = ({ offsetX, offsetY }) => pickSpot(...[offsetX, offsetY].map(at => Math.floor(at / spots.cell)))
fields.column.onchange = fields.row.onchange = () => {
  const x = fields.column.valueAsNumber, y = fields.row.valueAsNumber
  if (Number.isNaN(x) || Number.isNaN(y)) return
  pickSpot(x, y)
  const view = $('#spots')
  view.scrollTo((x + .5) * spots.cell - view.clientWidth / 2, (y + .5) * spots.cell - view.clientHeight / 2)
}

/** Make a new room, or join the current one if nothing leads to it. */
function openRoomDialog(creating) {
  flush()
  const { maps } = doc.live
  roomForm.reset()
  roomForm.querySelector('.error').textContent = ''
  $('#creation').hidden = $('#creation').disabled = !creating
  $('#room-title').textContent = creating ? 'New room' : `Connect ${maps[roomId].name}`
  $('#room-submit').textContent = creating ? 'Create room' : 'Connect room'
  const connected = connectedRooms(maps)
  const rooms = Object.entries(maps).filter(([id]) => connected.has(id)).map(([value, map]) => el('option', { value, textContent: map.name }))
  fields.from.replaceChildren(...creating ? [el('option', { value: '', textContent: 'Nowhere yet (playtest only)' })] : [], ...rooms)
  if (creating) {
    fields.name.maxLength = nameLimit
    fields.tileset.value = tilesetOf(maps[roomId])
    showTileset()
  }
  roomDialog.showModal()
  showSpots()
  fields[creating ? 'name' : 'from'].focus()
}

fields.tileset.onchange = showTileset
fields.from.onchange = showSpots
roomForm.querySelector('[value=cancel]').onclick = () => roomDialog.close()
roomForm.onsubmit = event => {
  event.preventDefault()
  const from = fields.from.value
  const creating = !$('#creation').disabled
  try {
    if (from && !spot) throw new Error('Pick a tile for the way in.')
    let id = roomId
    doc.edit(creating ? 'New room' : 'Connect room', files => {
      if (!creating) return connectRooms(files, { from, x: spot.x, y: spot.y, to: id })
      id = addRoom(files, {
        name: fields.name.value, tileset: fields.tileset.value, fill: fields.fill.value,
        width: fields.width.valueAsNumber, height: fields.height.valueAsNumber, from, x: spot?.x, y: spot?.y,
      })
    }, { roomId })
    roomDialog.close()
    roomId = id
    refresh()
    const { maps } = doc.live
    message(`${creating ? 'Created' : 'Connected'} ${maps[id].name}. ${from
      ? `The way in is from ${maps[from].name}.` : 'Nothing leads here yet. Playtest works, and Connect room adds a way in.'}`)
  } catch (error) {
    roomForm.querySelector('.error').textContent = error.message
  }
}

// ---------------------------------------------------------------- playtest

const player = $('#player')

function startPlaytest() {
  const files = structuredClone(doc.live)
  try {
    playtestState(gameData(files), roomId)
  } catch (error) {
    return message(`This room cannot be played yet. ${error.message}`, true)
  }
  player.querySelector('iframe')?.remove()
  // A new frame gives every run its own renderer and storage. The editor stays as it was.
  const frame = el('iframe', { title: 'Playtest', playtest: { files, roomId } })
  frame.onload = () => frame.contentWindow.focus()
  frame.src = './editor/playtest.html'
  player.querySelector('strong').textContent = `Testing ${files.maps[roomId].name}. Nothing here is saved.`
  player.append(frame)
  player.hidden = false
  $('#editor').inert = true
}

function stopPlaytest() {
  player.querySelector('iframe').remove()
  player.hidden = true
  $('#editor').inert = false
  $('#playtest').focus()
}

// ---------------------------------------------------------------- controls

function travel(direction) {
  flush()
  const entry = doc[direction]()
  if (!entry) return
  if (entry.roomId) roomId = entry.roomId
  refresh()
  message(`${direction === 'undo' ? 'Undid' : 'Redid'}: ${entry.label}`)
}

roomSelect.onchange = () => {
  const id = roomSelect.value
  flush()
  api.selectRoom(id)
}
$('#new-room').onclick = () => openRoomDialog(true)
$('#connect-room').onclick = () => openRoomDialog(false)
$('#undo').onclick = () => travel('undo')
$('#redo').onclick = () => travel('redo')
$('#save').onclick = save
$('#checks').onclick = showChecks
$('#playtest').onclick = () => { flush(); startPlaytest() }
$('#restart').onclick = startPlaytest
$('#leave').onclick = stopPlaytest
for (const button of document.querySelectorAll('[data-tab]')) button.onclick = () => { if (button.dataset.tab !== tab) showTab(button.dataset.tab) }
for (const button of document.querySelectorAll('[data-download]')) {
  button.onclick = () => { flush(); downloadFiles([button.dataset.download]) }
}
$('#save-as').hidden = !canWriteFolders
$('#save-as').onclick = saveAs
$('#open-folder').hidden = !canWriteFolders
$('#open-folder').onclick = openFolder
$('#open-files').onclick = () => $('#file-input').click()
$('#file-input').onchange = event => {
  const list = [...event.target.files]
  event.target.value = ''
  if (list.length) openFiles(list)
}
$('#file-menu').addEventListener('click', event => { if (event.target.matches('button')) $('#file-menu').hidePopover() })
if (!canWriteFolders) $('#save').textContent = 'Download'

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || !doc || !(event.ctrlKey || event.metaKey) || event.altKey || !player.hidden || $('dialog[open]')) return
  const key = event.key.toLowerCase()
  const action = key === 's' ? save : key === 'y' || (key === 'z' && event.shiftKey) ? () => travel('redo') : key === 'z' ? () => travel('undo') : null
  // Text fields keep their own undo.
  if (!action || (key !== 's' && event.target.matches('input, textarea, [contenteditable]'))) return
  event.preventDefault()
  action()
})
addEventListener('beforeunload', event => {
  if (!doc) return
  flush()
  storeDraft()
  if (doc.dirty().length) event.preventDefault()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || !doc) return
  flush()
  storeDraft()
})

// ---------------------------------------------------------------- start

const controls = document.querySelectorAll('#editor > header :is(button, select)')
for (const control of controls) control.disabled = true
try {
  // Fetch the files themselves. Imported data would be a stale copy after the first save.
  const load = async name => {
    const response = await fetch(`/src/data/${name}.json`, { cache: 'no-store' })
    if (!response.ok) throw new Error(`${name}.json could not be loaded.`)
    return [name, await response.text()]
  }
  doc = createDocument(Object.fromEntries(await Promise.all(names.map(load))))
  const loaded = await Promise.allSettled([import('./tiles.mjs'), import('./dialogue.mjs')])
  const [tiles, dialogue] = loaded.map(({ value, reason }) => value ?? new Error(reason.message))
  modules = { tiles, objects: tiles, dialogue }
  const claimed = await claimDrafts()
  if (claimed) await restoreDraft()
  keepDrafts = claimed
  for (const control of controls) control.disabled = false
  refresh()
  showTab(tab)
  if (!claimed) message('The editor is open in another tab. Use one tab, or changes here could be lost if it closes.', true)
  else if (!$('#message').textContent) message(`${doc.live.maps[roomId].name} is open. Paint its tiles, add people and things in Objects, or edit what they say in Dialogue.`)
} catch (error) {
  console.error(error)
  message(`The editor could not start. ${error.message}`, true)
}
