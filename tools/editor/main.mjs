import {
  addRoom, connectedRooms, connectRooms, createDocument, exitSpots, findNotes, findProblems, gameData, nameLimit, names, limits, openTiles, playtestState, readFile, resizeRoom, sizes,
} from './document.mjs'
import { groundOf, legendOf, paletteOf, tilesetOf, tilesets, withOutside, withTileset } from './tilesets.mjs'
import { LOTUS_OUTSIDES } from '../../src/art/lotus/lotusEnvironment.ts'
import { backupDirName, canWriteFolders, download, inspectFolder, pickFolder, planDraftReconnect, readDraft, requireCheckable } from './files.mjs'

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
let unreadableDraft = false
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
const findObjectOrDecor = id => findEntity(id) ?? doc.live.maps[roomId].decor?.find(d => d.id === id)

function showTab(name, entityId) {
  if (entityId) lastEntity = entityId
  else if (name === 'objects' && lastEntity && findObjectOrDecor(lastEntity)) entityId = lastEntity
  else if (name === 'dialogue' && lastEntity && findEntity(lastEntity)) entityId = lastEntity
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

const issues = close => [[problems, 'These can break the game:'], [notes, 'Check these before sharing. Some can stop the project from building:']]
  .flatMap(([list, text]) => list.length ? [el('p', { textContent: text }), issueList(list, close)] : [])

function showChecks() {
  check()
  ask('Checks', issues, { close: 'Close' })
}

// ---------------------------------------------------------------- unsaved work

function storeDraft() {
  if (!keepDrafts) return
  try {
    if (!doc.dirty().length) {
      if (!unreadableDraft) localStorage.removeItem(draftKey)
      return
    }
    const destination = folder?.label ?? draftDestination ?? null
    localStorage.setItem(draftKey, JSON.stringify({ base: doc.base, live: doc.live, roomId, ...(destination && { destination }) }))
    unreadableDraft = false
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
    unreadableDraft = true
    return message('Unsaved work from last time could not be read. New edits will replace that draft.', true)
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

function downloadFiles(list, serialized) {
  for (const name of list) download(name, (serialized?.[name] ?? doc.serialize(name)).text)
  message(`Downloaded ${fileList(list)}. To keep the changes, put the download in the game's src/data folder.`)
}

/**
 * Open requests a load; Save must ask even about a file we didn't edit.
 * Loading ends the operation. The next Save checks the combined files afresh.
 */
async function loadFolder(targetFolder, disk, { opening = false, recovered = false, stale } = {}) {
  const changed = names.filter(name => disk[name] !== doc.base[name])
  const dirty = doc.dirty()
  if (!changed.length && !opening) {
    if (stale) return message(`${fileList(stale)} changed during save. Nothing was written. Review and save again.`)
    return message('Everything is saved.')
  }

  const replacesEdits = changed.some(name => dirty.includes(name))
  if (changed.length && (!opening || replacesEdits)) {
    const title = recovered ? `${targetFolder.label} does not match your saved draft`
      : changed.length === 1 ? 'The file changed on disk' : 'Files changed on disk'
    const load = recovered ? 'Load folder files' : changed.length === 1 ? 'Load newer file' : 'Load newer files'
    const choice = await ask(title, paragraphs(
      `${fileList(changed)} in ${targetFolder.label} changed. Nothing has been saved.`,
      'Loading replaces the changed files and clears earlier undo history. It does not save anything.',
      ...(replacesEdits ? ['You can Undo the load to get your replaced edits back.'] : []),
    ), { cancel: 'Keep editing', download: 'Download my version', load })
    if (choice === 'download') return downloadFiles(dirty.length ? dirty : changed)
    if (choice !== 'load') return message('Nothing was saved. Your changes are still here.')
    const current = await targetFolder.read()
    const newer = names.filter(name => current[name] !== disk[name])
    if (newer.length) return message(`${fileList(newer)} changed while you were choosing. Nothing was loaded or saved. Please try again.`)
  }

  if (changed.length) {
    const next = Object.fromEntries(changed.map(name => [name, disk[name]]))
    const combined = { ...doc.live }
    for (const name of changed) combined[name] = readFile(next[name]).value
    requireCheckable(combined)
    doc.adopt(next)
  }
  setFolder(targetFolder)
  if (changed.length) {
    refresh()
    const remaining = doc.dirty()
    const undo = doc.canUndo ? ' Undo brings your version back.' : ''
    const kept = remaining.length ? ` Your unsaved ${fileList(remaining)} changes are still here.` : ''
    message(`Loaded ${fileList(changed)} from ${folder.label}. Earlier undo history was cleared.${undo}${kept}`)
  } else {
    message(`Opened ${folder.label}.${dirty.length ? ' Your unsaved changes are still here.' : ''}`)
  }
  storeDraft()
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

/** Keep the checked pair through the picker, confirmation and writes. Later edits stay dirty. */
async function checkedSave() {
  check()
  const snapshot = {
    expected: doc.base,
    toWrite: doc.dirty(),
    serialized: Object.fromEntries(names.map(name => [name, doc.serialize(name)])),
  }
  if (!problems.length && !notes.length) return snapshot
  const choice = await ask('This is not ready for the project', close => [
    ...issues(close), el('p', { textContent: 'Your work is kept in this browser while you finish it.' }),
  ], { save: 'Save anyway', cancel: 'Keep editing' })
  if (choice === 'save') return snapshot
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

/** A switched destination matches the entire checked pair, including unchanged files. */
function finishSave(serialized, written, text, destination) {
  if (destination) setFolder(destination)
  for (const name of destination ? names : written) doc.markSaved(name, serialized[name])
  message(text + (doc.dirty().length ? ' Edits made during the save are still unsaved.' : ''))
  storeDraft()
}

async function createInPlainFolder(target, { serialized }) {
  const otherNote = target.hasOtherFiles
    ? 'Other files already in that folder will be left alone.'
    : 'Both files will be created there.'
  const choice = await ask(`Create files in ${target.label}?`, paragraphs(
    `${target.label} does not have maps.json and story.json yet. Saving here creates both files as they were when you started this save.`,
    otherNote,
  ), { cancel: 'Cancel', create: 'Create files' })
  if (choice !== 'create') {
    message('Cancelled. Your changes are still here.')
    return
  }
  await target.folder.allow()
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
  finishSave(serialized, result.written, `Saved ${fileList(result.written)}. Folder: ${result.folder.label}.`, result.folder)
}

async function saveToExistingFolder(targetFolder, { serialized, toWrite, expected, isProjectSave, switchFolder = false }) {
  const payload = Object.fromEntries(toWrite.map(name => [name, serialized[name].text]))
  const result = await targetFolder.saveExisting(payload, expected)
  const pruneNote = result.pruneError ? ' Old backups could not be pruned.' : ''

  if (result.ok) {
    const folderNote = switchFolder ? ` Folder: ${targetFolder.label}.` : ''
    const backupNote = result.backup ? ` Backup saved in ${backupDirName}/.` : ''
    const text = `Saved ${fileList(result.written)}.${folderNote}${backupNote}${pruneNote}`
    finishSave(serialized, result.written, text, switchFolder ? targetFolder : null)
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
      ? `${fileList(result.stale)} changed on disk during save`
      : result.error.message
    const lead = isProjectSave
      ? `Saved ${fileList(result.written)}, but ${result.failed}.json could not be saved: ${why}.`
      : `Only ${fileList(result.written)} was written to ${targetFolder.label}; ${result.failed}.json could not be saved: ${why}. Your active folder did not change.`
    message(`${lead}${backupNote}${pruneNote} Your unsaved changes are still here.`, true)
    return false
  }

  if (result.stale) {
    if (isProjectSave) {
      await loadFolder(targetFolder, await targetFolder.read(), { stale: result.stale })
    } else {
      message(`${fileList(result.stale)} changed in ${targetFolder.label} before saving. Nothing was overwritten, and your changes are still here.`, true)
    }
    return false
  }

  const backupNote = result.backup ? ` Previous files were backed up in ${backupDirName}/${result.backup}.` : ''
  message(`Could not save ${result.failed}.json: ${result.error.message}${backupNote}${pruneNote} Your changes are still here.`, true)
  return false
}

async function saveAsToExisting(target, snapshot) {
  await target.folder.allow()
  const disk = await target.folder.read()
  const { serialized } = snapshot
  const toWrite = names.filter(name => disk[name] !== serialized[name].text)
  if (!toWrite.length) {
    return finishSave(serialized, [], `Already up to date in ${target.label}. No files changed.`, target.folder)
  }

  const sameAsCurrent = !!folder && await folder.isSame(target.folder)
  if (sameAsCurrent && names.every(name => disk[name] === snapshot.expected[name])) {
    await saveToExistingFolder(target.folder, { ...snapshot, toWrite, isProjectSave: true })
    return
  }

  const fromNote = draftDestination && target.label !== draftDestination
    ? `This recovered draft was last saved in ${draftDestination}, not ${target.label}. `
    : ''
  const choice = await ask(`Replace files in ${target.label}?`, paragraphs(
    `${fromNote}${target.label} already has maps.json and story.json. Saving here replaces ${fileList(toWrite)} with the version from when you started this save.`,
    `A backup of both previous files will be saved in ${backupDirName}/.`,
  ), { cancel: 'Cancel', replace: 'Replace files' })
  if (choice !== 'replace') return message('Cancelled. Your changes are still here.')

  await saveToExistingFolder(target.folder, { serialized, toWrite, expected: disk, isProjectSave: false, switchFolder: true })
}

async function saveRecoveredDraft(target, snapshot) {
  await target.folder.allow()
  const disk = await target.folder.read()
  const plan = planDraftReconnect(disk, snapshot.expected, { targetLabel: target.label, draftDestination })
  if (plan.action === 'save-as') {
    await saveAsToExisting(target, snapshot)
    return
  }
  if (plan.action === 'conflict') {
    return loadFolder(target.folder, disk, { recovered: true })
  }

  const choice = await ask(`Save recovered draft to ${target.label}?`, paragraphs(
    `Reconnect to ${target.label} and save ${fileList(snapshot.toWrite)}? No folder was kept after reload.`,
    `A backup of both previous files will be saved in ${backupDirName}/.`,
  ), { cancel: 'Cancel', save: `Save to ${target.label}` })
  if (choice !== 'save') return message('Cancelled. Your changes are still here.')
  await saveToExistingFolder(target.folder, { ...snapshot, isProjectSave: false, switchFolder: true })
}

const save = () => withFiles(async () => {
  if (!doc.dirty().length) {
    if (folder) return loadFolder(folder, await folder.read())
    return message('Everything is saved.')
  }
  const snapshot = await checkedSave()
  if (!snapshot) return
  if (!canWriteFolders) return downloadFiles(snapshot.toWrite, snapshot.serialized)

  let targetFolder = folder
  if (!targetFolder) {
    message(draftDestination
      ? `Last folder was ${draftDestination}. Choose where to save maps.json and story.json.`
      : 'Choose where to save maps.json and story.json.')
    const target = await inspectFolder(await pickFolder())
    const rejected = describeRejectedTarget(target, { allowPlain: true })
    if (rejected) throw new Error(rejected)
    if (target.status === 'plain') return createInPlainFolder(target, snapshot)
    if (draftDestination) return saveRecoveredDraft(target, snapshot)
    targetFolder = target.folder
  }

  await targetFolder.allow()
  // saveExisting checks both files against the base before backup and again before each write.
  await saveToExistingFolder(targetFolder, { ...snapshot, isProjectSave: true, switchFolder: !folder })
})

const saveAs = () => withFiles(async () => {
  if (!canWriteFolders) return downloadFiles(names)
  const snapshot = await checkedSave()
  if (!snapshot) return

  message('Choose a folder to save maps.json and story.json.')
  const target = await inspectFolder(await pickFolder())
  const rejected = describeRejectedTarget(target, { allowPlain: true })
  if (rejected) throw new Error(rejected)

  if (target.status === 'plain') {
    await createInPlainFolder(target, snapshot)
    return
  }

  await saveAsToExisting(target, snapshot)
})

const openFolder = () => withFiles(async () => {
  const target = await inspectFolder(await pickFolder())
  const rejected = describeRejectedTarget(target, { allowPlain: false })
  if (rejected) throw new Error(rejected)
  await loadFolder(target.folder, await target.folder.read(), { opening: true })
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
  requireCheckable({ ...doc.live, ...opened })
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
