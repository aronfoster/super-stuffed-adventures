import {
  addRoom, connectedRooms, connectRooms, createDocument, exitSpots, findNotes, findProblems, gameData, nameLimit, names, openTiles, playtestState, readFile, sizes, talkers,
} from './document.mjs'
import { covers } from '../../src/engine/rules.ts'
import { canWriteFolders, chooseFolder, download } from './files.mjs'

const $ = selector => document.querySelector(selector)
const workspace = $('#workspace')
const roomSelect = $('#room')
const draftKey = 'ssa-room-editor.draft'
const fileList = list => list.map(name => `${name}.json`).join(' and ')

let doc
let roomId = 'sunlit_meadow'
let tab = 'tiles'
let mounted
let modules
let folder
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
}

function showTab(name) {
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
    mounted = modules[name].mount(root, api)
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
  $('#connect-room').hidden = connectedRooms(maps).has(roomId)
  const dirty = doc.dirty()
  $('#saved').textContent = dirty.length ? `Unsaved: ${fileList(dirty)}` : 'No unsaved changes'
  $('#saved').classList.toggle('dirty', dirty.length > 0)
  $('#save').disabled = busy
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
    localStorage.setItem(draftKey, JSON.stringify({ base: doc.base, live: doc.live, roomId }))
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
  let draft
  let edited
  try {
    draft = JSON.parse(localStorage.getItem(draftKey))
    if (!draft) return
    const theirs = createDocument(draft.base)
    edited = names.filter(name => {
      const { value } = readFile(JSON.stringify(draft.live[name]))
      return JSON.stringify(value) !== JSON.stringify(theirs.live[name])
    })
  } catch (error) {
    console.warn('Unreadable draft', error)
    return message('Unsaved work from last time could not be read.', true)
  }
  const changed = doc.edit('Restore unsaved work', live => { for (const name of edited) live[name] = draft.live[name] }, { roomId: draft.roomId })
  if (!changed) return
  const stale = edited.filter(name => draft.base[name] !== doc.base[name])
  if (stale.length) {
    const choice = await ask('Use your unsaved work?', paragraphs(
      `You have unsaved work from last time, but ${fileList(stale)} changed since then.`,
      'Saving your work would replace those newer changes.',
    ), { draft: 'Use my unsaved work', files: 'Use the newer files' })
    if (choice !== 'draft') {
      doc.undo()
      return message('Using the newer files. Redo brings your unsaved work back.')
    }
  }
  if (typeof draft.roomId === 'string') roomId = draft.roomId
  message('Your unsaved work is back. Undo returns to the saved files.')
}

// ---------------------------------------------------------------- files

function downloadFiles(list) {
  for (const name of list) download(name, doc.serialize(name).text)
  message(`Downloaded ${fileList(list)}. To keep the changes, put the download in the game's src/data folder.`)
}

/** Bring in anything that changed on disk. Returns false if the person needs to look first. */
async function reconcile() {
  const disk = await folder.read()
  const changed = names.filter(name => disk[name] !== doc.base[name])
  if (!changed.length) return true
  const next = Object.fromEntries(changed.map(name => [name, disk[name]]))
  const clash = changed.filter(name => doc.dirty().includes(name))
  if (!clash.length) {
    doc.adopt(next)
    refresh()
    return true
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
  }
  return false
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

const save = () => withFiles(async () => {
  if (!doc.dirty().length) return message('Everything is saved.')
  check()
  if (problems.length || notes.length) {
    const choice = await ask('This is not ready for the project', close => [
      ...issues(close), el('p', { textContent: 'Your work is kept in this browser while you finish it.' }),
    ], { save: 'Save anyway', cancel: 'Keep editing' })
    if (choice !== 'save') return
  }
  if (!canWriteFolders) return downloadFiles(doc.dirty())
  if (!folder) {
    message('Choose the game folder or its src/data folder.')
    folder = await chooseFolder()
  }
  await folder.allow()
  if (!await reconcile()) return
  const written = []
  for (const name of doc.dirty()) {
    const file = doc.serialize(name)
    if (!await folder.write(name, file.text, doc.base[name])) {
      await reconcile()
      return
    }
    doc.markSaved(name, file)
    written.push(name)
  }
  storeDraft()
  message(`Saved ${fileList(written)}.`)
})

const openFolder = () => withFiles(async () => {
  folder = await chooseFolder()
  if (await reconcile()) message(doc.dirty().length ? 'Folder opened. Your unsaved changes are still here.' : 'Folder opened.')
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

// ---------------------------------------------------------------- new room

const roomDialog = $('#room-dialog')
const roomForm = $('#room-dialog form')
const fields = roomForm.elements

function showTemplate() {
  const map = doc.live.maps[fields.template.value]
  fields.fill.replaceChildren(...openTiles(map).map(([value, tile]) => el('option', {
    value, textContent: tile.asset.replace(/^tile\./, '').replaceAll(/[._]/g, ' '),
  })))
  const least = sizes(map.indoor)
  for (const name of ['width', 'height']) {
    fields[name].min = least[name]
    fields[name].max = least.max
  }
  fields.width.value = map.indoor ? 14 : 24
  fields.height.value = map.indoor ? 11 : 16
}

/** A small map of the other room. Only tiles that can safely take an exit are buttons. */
let spot
function showSpots() {
  const from = fields.from.value
  const map = doc.live.maps[from]
  const grid = $('#spots')
  spot = null
  $('#way-in').hidden = !from
  grid.replaceChildren()
  if (!from) return
  const free = new Map(exitSpots(doc.live, from).map(spot => [`${spot.x},${spot.y}`, spot]))
  const say = text => { $('#way-in-text').textContent = text }
  say(free.size ? `Pick a tile in ${map.name} that leads to the new place. Pale tiles are free.` : `${map.name} has no free tile for a way in.`)
  grid.style.gridTemplateColumns = `repeat(${map.tiles[0].length}, 1fr)`
  const cells = new Map()
  map.tiles.forEach((row, y) => [...row].forEach((char, x) => {
    const place = free.get(`${x},${y}`)
    const cell = place ? el('button', {
      type: 'button', ariaLabel: `Column ${x}, row ${y}`, ariaPressed: 'false',
      onclick() {
        for (const other of cells.values()) {
          other.classList.remove('back')
          if (other.ariaPressed) other.ariaPressed = 'false'
        }
        cell.ariaPressed = 'true'
        cells.get(`${place.back.x},${place.back.y}`).classList.add('back')
        spot = place
        say(`The way in is at column ${x}, row ${y}. Baba comes back to the teal tile beside it.`)
      },
    }) : el('i', { className: map.legend[char]?.solid ? 'solid' : map.entities.some(e => covers(e, x, y)) ? 'taken' : '' })
    cells.set(`${x},${y}`, cell)
    grid.append(cell)
  }))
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
    fields.template.replaceChildren(...Object.entries(maps).map(([value, map]) => el('option', { value, textContent: map.name })))
    fields.template.value = roomId
    fields.talker.replaceChildren(el('option', { value: '', textContent: 'Nobody yet' }),
      ...talkers(maps).map(({ id, name }) => el('option', { value: id, textContent: name })))
    fields.text.closest('label').hidden = true
    showTemplate()
  }
  showSpots()
  roomDialog.showModal()
  fields[creating ? 'name' : 'from'].focus()
}

fields.template.onchange = showTemplate
fields.from.onchange = showSpots
fields.talker.onchange = () => { fields.text.closest('label').hidden = !fields.talker.value }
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
        name: fields.name.value, template: fields.template.value, fill: fields.fill.value, talker: fields.talker.value, text: fields.text.value,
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
  modules = Object.fromEntries(['tiles', 'dialogue'].map((name, i) => [name, loaded[i].value ?? new Error(loaded[i].reason.message)]))
  const claimed = await claimDrafts()
  if (claimed) await restoreDraft()
  keepDrafts = claimed
  for (const control of controls) control.disabled = false
  refresh()
  showTab(tab)
  if (!claimed) message('The editor is open in another tab. Use one tab, or changes here could be lost if it closes.', true)
  else if (!$('#message').textContent) message(`${doc.live.maps[roomId].name} is open. Paint its tiles, or choose Dialogue to edit what people say.`)
} catch (error) {
  console.error(error)
  message(`The editor could not start. ${error.message}`, true)
}
