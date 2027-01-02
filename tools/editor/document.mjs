/** The editor's model: two JSON files, their undo history, checks and playtest state. No DOM. */
import world from '../../src/data/world.json' with { type: 'json' }
import cast from '../../src/data/characters.json' with { type: 'json' }
import goods from '../../src/data/items.json' with { type: 'json' }
import battles from '../../src/data/battles.json' with { type: 'json' }
import { checkData, Game, newGame } from '../../src/engine/index.ts'
import { covers, distanceTo, hasDirectTravel, isSolid, walkable } from '../../src/engine/rules.ts'
import { patchJson } from './json.mjs'
import { legendOf, tilesets } from './tilesets.mjs'
import { decorArt, kitKey } from '../../src/art/lotus/kits.ts'
import { isLotusOutside } from '../../src/art/lotus/lotusEnvironment.ts'
import { exitArrowDir } from '../../src/art/lotus/world.ts'

export const names = ['maps', 'story']
/** Outdoor rooms must be large enough for the camera to travel. */
export const sizes = indoor => indoor ? { width: 8, height: 8 } : { width: 21, height: 13 }
/**
 * The game and the editor each draw a whole room into one picture at 16 px a tile, 4 bytes a pixel.
 * 16,384 tiles (128 x 128) keeps that near 17 MB, and 250 a side keeps it under the 4,096 px that
 * tablets can draw quickly.
 */
export const limits = { side: 250, tiles: 128 * 128 }
export const nameLimit = 24

export const gameData = ({ maps, story }) => ({ ...world, ...cast, ...goods, ...battles, ...story, maps })

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value)

// Check the containers the editor reads before replacing a document or restoring a draft.
// Leave broken references, unknown steps, missing tiles and other repairable problems to checkData.
function malformed(where) {
  throw new Error(`The data could not be checked: ${where} has the wrong format.`)
}

function records(value, where) {
  if (!Array.isArray(value) || !value.every(isObject)) malformed(where)
  return value
}

function checkWhen(when, where) {
  if (when === undefined) return
  if (!isObject(when)) malformed(`${where}.when`)
  for (const key of ['flags', 'notFlags']) {
    if (when[key] !== undefined && !Array.isArray(when[key])) malformed(`${where}.when.${key}`)
  }
}

function checkSteps(steps, where) {
  for (const [i, step] of records(steps, where).entries()) {
    const here = `${where}[${i}]`
    if (typeof step.t !== 'string') malformed(here)
    if (step.t === 'choice') {
      for (const [n, option] of records(step.options, `${here}.options`).entries()) checkSteps(option.steps, `${here}.options[${n}].steps`)
    } else if (step.t === 'if') {
      checkWhen(step.when, here)
      checkSteps(step.then, `${here}.then`)
      if (step.else !== undefined) checkSteps(step.else, `${here}.else`)
    } else if (step.t === 'travel') {
      if (!isObject(step.to) || !Number.isInteger(step.to.x) || !Number.isInteger(step.to.y)) malformed(`${here}.to`)
      if (step.to.map !== undefined && typeof step.to.map !== 'string') malformed(`${here}.to.map`)
    } else if (step.t === 'card') {
      const card = step.card
      if (!isObject(card) || (card.kind === 'found' && !isObject(card.items)) || (card.kind === 'level' && !Array.isArray(card.skills))) malformed(`${here}.card`)
    }
  }
}

function checkRoom(room, where) {
  for (const [i, e] of records(room.entities, `${where}.entities`).entries()) {
    const here = `${where}.entities[${i}]`
    if (typeof e.id !== 'string' || ![e.x, e.y, e.w ?? 1, e.h ?? 1].every(Number.isInteger)) malformed(here)
    if (e.asset !== undefined && typeof e.asset !== 'string') malformed(`${here}.asset`)
    if (e.chest !== undefined && (!isObject(e.chest) || (e.chest.items !== undefined && !isObject(e.chest.items)))) malformed(`${here}.chest`)
    checkWhen(e.when, here)
    for (const trigger of ['use', 'touch']) {
      if (e[trigger] === undefined) continue
      for (const [n, branch] of records(e[trigger], `${here}.${trigger}`).entries()) {
        const path = `${here}.${trigger}[${n}]`
        checkWhen(branch.when, path)
        checkSteps(branch.steps, `${path}.steps`)
      }
    }
  }
  if (room.decor !== undefined) {
    for (const [i, d] of records(room.decor, `${where}.decor`).entries()) {
      const here = `${where}.decor[${i}]`
      if (typeof d.id !== 'string' || typeof d.asset !== 'string' || ![d.x, d.y, d.w, d.h].every(Number.isInteger)) malformed(here)
    }
  }
  if (room.wild !== undefined) for (const zone of records(room.wild, `${where}.wild`)) {
    checkWhen(zone.when, `${where}.wild`)
    if (!Array.isArray(zone.encounters)) malformed(`${where}.wild.encounters`)
  }
}

/** Parse and recognise a data file by its contents. Throws a message fit to show. */
export function readFile(text) {
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error('This file is not valid JSON.')
  }
  const rooms = isObject(value) ? Object.values(value) : []
  const isMaps = rooms.length > 0 && rooms.every(room => isObject(room) && typeof room.name === 'string'
    && Array.isArray(room.tiles) && room.tiles.length > 0 && room.tiles.every(row => typeof row === 'string' && row.length > 0)
    && isObject(room.legend) && Object.values(room.legend).every(tile => isObject(tile) && typeof tile.asset === 'string')
    && Array.isArray(room.entities))
  if (isMaps) {
    for (const [id, room] of Object.entries(value)) checkRoom(room, `maps.json: ${id}`)
    return { name: 'maps', value }
  }
  if (isObject(value) && isObject(value.quests) && isObject(value.scenes)) {
    for (const [id, scene] of Object.entries(value.scenes)) checkSteps(scene, `story.json: scenes.${id}`)
    for (const [id, quest] of Object.entries(value.quests)) {
      const where = `story.json: quests.${id}.stages`
      if (!records(quest?.stages, where).every(stage => isObject(stage.goal))) malformed(where)
    }
    return { name: 'story', value }
  }
  throw new Error('This is not a maps.json or story.json from the game.')
}

/** `texts` holds the exact contents of both files. Saves are compared with them. */
export function createDocument(texts) {
  const parse = all => Object.fromEntries(names.map(name => {
    const file = readFile(all[name])
    if (file.name !== name) throw new Error(`${name}.json holds something else.`)
    return [name, file.value]
  }))
  const copy = () => JSON.stringify(live)
  let live = parse(texts)
  let base = { ...texts }
  let saved = Object.fromEntries(names.map(name => [name, JSON.stringify(live[name])]))
  let undo = []
  let redo = []

  const travel = (from, to) => {
    const entry = from.pop()
    if (!entry) return null
    to.push({ ...entry, json: copy() })
    live = JSON.parse(entry.json)
    return entry
  }

  return {
    get live() { return live },
    get base() { return { ...base } },
    get canUndo() { return undo.at(-1)?.label },
    get canRedo() { return redo.at(-1)?.label },
    dirty: () => names.filter(name => JSON.stringify(live[name]) !== saved[name]),

    /** Returns whether anything changed. `merge` extends the last entry, for typing. */
    edit(label, fn, { roomId, merge = false } = {}) {
      const json = copy()
      try {
        fn(live)
        if (copy() === json) return false
      } catch (error) {
        live = JSON.parse(json)
        throw error
      }
      if (!merge || !undo.length) undo.push({ label, json, roomId })
      if (undo.length > 100) undo.shift()
      redo = []
      return true
    },
    undo: () => travel(undo, redo),
    redo: () => travel(redo, undo),

    /** The text to write, and what it holds, so later edits stay unsaved. */
    serialize(name) {
      return { text: patchJson(base[name], live[name]), json: JSON.stringify(live[name]) }
    },
    markSaved(name, { text, json }) {
      base[name] = text
      saved[name] = json
    },

    /**
     * Take newer files from disk. Older history holds the superseded files, so it goes.
     * Replaced edits stay one undo away.
     */
    adopt(next) {
      const files = parse({ ...base, ...next })
      const edited = this.dirty().filter(name => name in next)
      const mine = live
      live = { ...mine }
      for (const name of Object.keys(next)) {
        live[name] = files[name]
        base[name] = next[name]
        saved[name] = JSON.stringify(files[name])
      }
      redo = []
      undo = []
      if (edited.length) {
        const kept = { ...live }
        for (const name of edited) kept[name] = mine[name]
        undo.push({ label: 'Load files from disk', json: JSON.stringify(kept) })
      }
    },
  }
}

// ---------------------------------------------------------------- checks

function* travels(value) {
  if (!isContainer(value)) return
  if (value.t === 'travel' && isObject(value.to)) yield value.to
  for (const item of Object.values(value)) yield* travels(item)
}
const isContainer = value => typeof value === 'object' && value !== null

/** Destinations reachable through exits that don't wait for the story. */
function* destinations(e) {
  if (!e.when && e.touch) yield* travels(e.touch.filter(branch => !branch.when))
}

/** Rooms the player can walk to from the start without a story event, which the project's tests require. */
export function connectedRooms(maps) {
  const found = new Set([world.start.at.map])
  for (const id of found) {
    if (!Object.hasOwn(maps, id)) continue
    for (const e of maps[id].entities) for (const to of destinations(e)) found.add(to.map)
  }
  return found
}

/** Follow the exits in reverse, starting at home. */
function waysBack(start, ways) {
  const incoming = new Map()
  for (const [from, destinations] of ways) for (const to of destinations) {
    if (!incoming.has(to)) incoming.set(to, [])
    incoming.get(to).push(from)
  }
  const found = new Set([start])
  for (const to of found) for (const from of incoming.get(to) ?? []) found.add(from)
  return found
}

/** Room links alone protect the last exit during edits. Checks also consider the walks between them. */
export function roomsWithWayBack({ maps, start }) {
  return waysBack(start.at.map, Object.entries(maps).map(([id, map]) =>
    [id, map.entities.flatMap(e => [...destinations(e)].map(to => to.map))]))
}

const arrivalsByRoom = data => Map.groupBy([data.start.at, ...travels([data.maps, data.scenes, data.start.steps])], to => to.map)
const arrivals = (data, roomId) => arrivalsByRoom(data).get(roomId) ?? []

function neighbors(open, x, y) {
  const next = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]
  // A diagonal step needs both sides clear. It only matters between two exits.
  for (const dx of [1, -1]) for (const dy of [1, -1]) if (open(x + dx, y) && open(x, y + dy)) next.push([x + dx, y + dy])
  return next
}

/** Tiles joined on foot to (x, y). Exits are reached but not crossed. */
function flood(open, x, y, seen = new Set(), exits) {
  const queue = [[x, y]]
  while (queue.length) {
    const [x, y] = queue.pop()
    const key = `${x},${y}`
    if (seen.has(key) || !open(x, y)) continue
    seen.add(key)
    if (!exits?.has(key)) queue.push(...neighbors(open, x, y))
  }
  return seen
}

/** Separate stretches of ground that can be walked. */
function areasOf(map, open) {
  const seen = new Set()
  const areas = []
  map.tiles.forEach((row, y) => [...row].forEach((_, x) => {
    if (seen.has(`${x},${y}`)) return
    const area = flood(open, x, y)
    for (const key of area) seen.add(key)
    if (area.size) areas.push(area)
  }))
  return areas
}

/** Whether standing here always leaves the room. Exits that wait for the story may not. */
const alwaysLeaves = e => !e.when && !!e.touch?.[0] && !e.touch[0].when && hasDirectTravel(e.touch[0].steps)

/** Tiles covered by an object, optionally including the sides a player can interact from. */
function* footprint(map, e, margin = 0) {
  for (let y = Math.max(0, e.y - margin); y < Math.min(map.tiles.length, e.y + (e.h ?? 1) + margin); y++) {
    for (let x = Math.max(0, e.x - margin); x < Math.min(map.tiles[y].length, e.x + (e.w ?? 1) + margin); x++) {
      if (!margin || distanceTo(e, x, y) <= margin) yield `${x},${y}`
    }
  }
}

/**
 * Walk each area once, even if many exits lead there. Keep the union for object checks and
 * the separate areas for return routes. `loosely` allows crossing exits, as the project's tests do.
 */
function access(map, landings) {
  // Scenery that comes and goes may open later, so only count what always blocks.
  const fixed = new Set(), exits = new Set(), routes = new Map()
  for (const e of map.entities) {
    if (e.when) continue
    if (isSolid(e)) {
      for (const key of footprint(map, e)) fixed.add(key)
    } else if (e.touch) {
      const ways = [...destinations(e)]
      const leaves = alwaysLeaves(e)
      for (const key of footprint(map, e)) {
        if (leaves) exits.add(key)
        if (!routes.has(key)) routes.set(key, [])
        routes.get(key).push(...ways)
      }
    }
  }
  const open = (x, y) => {
    const char = map.tiles[y]?.[x]
    const tile = char !== undefined && map.legend[char]
    return !!tile && !tile.solid && !fixed.has(`${x},${y}`)
  }
  const ground = new Map(), reached = new Set(), all = new Set()
  const areaAt = (x, y) => {
    const entry = `${x},${y}`
    if (ground.has(entry)) return ground.get(entry)
    if (!open(x, y)) return
    const area = { trips: new Set(), next: new Set() }
    const visit = key => {
      reached.add(key)
      for (const to of routes.get(key) ?? []) area.trips.add(to)
    }
    if (exits.has(entry)) {
      // A script can land directly on an exit. Baba can step off it, but cannot walk across it.
      ground.set(entry, area)
      reached.add(entry)
      for (const [u, v] of neighbors(open, x, y)) {
        if (!open(u, v)) continue
        if (exits.has(`${u},${v}`)) visit(`${u},${v}`)
        else area.next.add(areaAt(u, v))
      }
    } else {
      for (const key of flood(open, x, y, new Set(), exits)) {
        if (!exits.has(key)) ground.set(key, area)
        visit(key)
      }
    }
    return area
  }
  const areas = new Map()
  for (const to of landings) {
    areas.set(to, areaAt(to.x, to.y))
    flood(open, to.x, to.y, all)
  }
  const meets = (e, tiles) => {
    for (const key of footprint(map, e, e.touch ? 0 : 1)) if (tiles.has(key)) return true
    return false
  }
  return {
    areas,
    reach: e => meets(e, e.touch ? reached : ground),
    loosely: e => meets(e, all),
    loose: (x, y) => all.has(`${x},${y}`),
  }
}

/**
 * Open ground that a change cuts off from ground it was joined to, or undefined. Scenery that comes and goes is tried
 * both away and in place, so ground behind a story gate counts too. Islands that no exit reaches are left alone.
 */
export function newlyCutOff(before, after) {
  const walk = (map, shut) => {
    const fixed = new Set(map.entities.filter(e => isSolid(e) && (shut || !e.when)).flatMap(e => [...footprint(map, e)]))
    const open = (x, y) => {
      const tile = map.legend[map.tiles[y]?.[x]]
      return !!tile && !tile.solid && !fixed.has(`${x},${y}`)
    }
    return areasOf(map, open)
  }
  const exits = before.entities.filter(e => e.touch).flatMap(e => [...footprint(before, e)])
  const used = new Set(walk(before, false).filter(area => !exits.length || exits.some(key => area.has(key))).flatMap(area => [...area]))
  for (const shut of [false, true]) {
    const now = walk(after, shut)
    for (const area of walk(before, shut)) {
      const parts = now.map(part => [...part].filter(key => area.has(key) && used.has(key))).filter(part => part.length)
      if (parts.length < 2) continue
      const [x, y] = parts.sort((a, b) => a.length - b.length)[0][0].split(',').map(Number)
      return { x, y }
    }
  }
}

/** Only warn for areas entered by a reachable exit. Keep one actual landing to point to in each. */
function trappedArrivals(areas, start) {
  const home = areas.get(start)
  if (!home) return []
  const found = new Set([home])
  const arrivals = new Map()
  for (const area of found) {
    for (const to of area.trips) {
      const next = areas.get(to)
      if (!next) continue // A broken destination is already a problem.
      area.next.add(next)
      if (!arrivals.has(next)) arrivals.set(next, to)
    }
    for (const next of area.next) found.add(next)
  }
  const back = waysBack(home, [...found].map(area => [area, area.next]))
  return [...arrivals].filter(([area]) => !back.has(area)).map(([, to]) => to)
}

/** Bottom-row tiles of a standing decoration that Baba can still walk through. */
export function standingWalkable(map, d) {
  const art = Object.hasOwn(decorArt, d?.asset) ? decorArt[d.asset] : null
  if (!art || art.flat) return []
  const y = d.y + (d.h ?? 1) - 1
  const row = map?.tiles?.[y]
  if (typeof row !== 'string') return []
  const cells = []
  for (let x = d.x; x < d.x + (d.w ?? 1); x++) {
    if (art.open?.includes(x - d.x)) continue
    const tile = map.legend?.[row[x]]
    if (!tile || (!tile.solid && tile.asset !== 'tile.door')) cells.push({ x, y })
  }
  return cells
}

/** Everything that would break the game or strand something, in plain words. */
export function findProblems(files) {
  const data = gameData(files)
  const problems = []
  try {
    problems.push(...checkData(data))
    const entries = arrivalsByRoom(data)
    for (const [id, map] of Object.entries(data.maps)) {
      if (map.tileset !== undefined && !kitKey(map.tileset)) problems.push(`map ${id}: there is no tileset "${map.tileset}". Choose one in Room settings`)
      if (map.outside !== undefined && !isLotusOutside(map.outside)) problems.push(`map ${id}: there is no outside terrain "${map.outside}". Choose one in Room settings`)
      for (const d of map.decor ?? []) {
        if (typeof d.asset === 'string' && d.asset && !Object.hasOwn(decorArt, d.asset)) {
          problems.push(`map ${id} decor ${d.id}: there is no decoration "${d.asset}". Choose another picture or delete it in Objects`)
        }
      }
      if (!entries.has(id)) continue // A new room with no way in yet.
      const { reach, loosely } = access(map, entries.get(id))
      for (const e of map.entities) {
        if (!e.use && !e.touch && !e.chest || reach(e)) continue
        problems.push(`map ${id} entity ${e.id}: nobody can walk to ${e.name ? `"${e.name}"` : 'this exit'}${loosely(e) ? ' without leaving through an exit' : ''}`)
      }
    }
  } catch (error) {
    problems.push(`The data could not be checked: ${error.message}`)
  }
  return problems
}

/** Things to check before sharing, including the project's build requirements. */
export function findNotes(files) {
  const data = gameData(files)
  const notes = []
  const check = (text, limit, where) => {
    if (typeof text !== 'string' || !text.trim()) notes.push(`${where}: text is empty`)
    else if (text.length > limit) notes.push(`${where}: ${text.length} letters, limit ${limit}: "${text.slice(0, 40)}…"`)
    else if (/[—\n]/.test(text)) notes.push(`${where}: use one line without long dashes: "${text.slice(0, 40)}"`)
  }
  const walk = (value, where) => {
    if (!isContainer(value)) return
    if (value.t === 'say' || value.t === 'choice') check(value.text, 140, where)
    if (value.t === 'choice' && Array.isArray(value.options)) for (const option of value.options) check(option?.text, 60, `${where} answer`)
    if (value.t === 'card' && value.card?.kind === 'note') check(value.card.text, 140, `${where} note`)
    for (const item of Object.values(value)) walk(item, where)
  }
  for (const [id, scene] of Object.entries(data.scenes)) walk(scene, `scene ${id}`)
  if (!Object.values(data.maps).some(map => map.indoor)) {
    notes.push(`No room is indoors, and the game needs at least one. Choose ${tilesets.interior.name} as a room's tileset`)
  }
  const connected = connectedRooms(data.maps)
  const entries = arrivalsByRoom(data)
  const areas = new Map()
  for (const [id, map] of Object.entries(data.maps)) {
    check(map.name, nameLimit, `map ${id} name`)
    const width = map.tiles[0].length, height = map.tiles.length
    if (Math.max(width, height) > limits.side || width * height > limits.tiles) {
      notes.push(`map ${id}: ${width} by ${height} tiles may be too large for a tablet`)
    }
    const least = sizes(false)
    if (!map.indoor && (width < least.width || height < least.height)) {
      notes.push(`map ${id}: outdoor rooms need at least ${least.width} by ${least.height} tiles, and this is ${width} by ${height}. Make it larger in Room settings, or use an indoor tileset`)
    }
    if (!connected.has(id)) notes.push(`map ${id}: no exit leads here yet. Use Connect room`)
    const { reach, loose, areas: local } = access(map, entries.get(id) ?? [])
    for (const [to, area] of local) areas.set(to, area)
    for (const e of map.entities) {
      const where = `map ${id} entity ${e.id}`
      walk([e.use, e.touch], where)
      if (e.touch && reach(e) && !loose(e.x, e.y)) {
        notes.push(`${where}: this exit still works, but npm test needs its first tile open (column ${e.x}, row ${e.y})`)
      }
    }
    for (const d of map.decor ?? []) {
      const art = Object.hasOwn(decorArt, d.asset) ? decorArt[d.asset] : null
      if (!art) continue
      const where = `map ${id} decor ${d.id}`
      if (d.w !== art.tiles[0] && !art.resize) {
        notes.push(`${where}: ${art.label} keeps its width of ${art.tiles[0]} tiles. npm test and the build fail until you choose its picture again in Objects`)
      }
      if (d.h !== art.tiles[1] && art.resize !== 'both') {
        notes.push(`${where}: ${art.label} keeps its height of ${art.tiles[1]} tiles. npm test and the build fail until you choose its picture again in Objects`)
      }
      const open = standingWalkable(map, d)
      if (open.length) {
        const first = open[0]
        notes.push(`${where}: ${art.label} stands on walkable ground at column ${first.x}, row ${first.y}. npm test and the build fail until it is blocked. Select it in Objects and choose Block ground under it`)
      }
    }
  }
  for (const { map, x, y } of trappedArrivals(areas, data.start.at)) {
    const from = entries.get(map).length > 1 ? ` from column ${x}, row ${y}` : ''
    notes.push(`map ${map}: no way back to the starting room${from}. Add an exit in Objects`)
  }
  return notes
}

// ---------------------------------------------------------------- playtest

/** A new game just after the opening scene, standing in the chosen room. */
export function playtestState(data, roomId) {
  const game = new Game(data, { state: newGame(data, 1) })
  for (let i = 0; i < 500 && ['say', 'pause', 'card'].includes(game.view().mode); i++) game.dispatch({ t: 'next' })
  const state = structuredClone(game.state)
  Object.assign(state, { queue: [], backdrop: null, battle: null, checkpoint: null })

  const map = data.maps[roomId]
  const open = (x, y) => walkable(map, state, x, y) && !map.entities.some(e => e.touch && covers(e, x, y))
  let spot = arrivals(data, roomId).find(({ x, y }) => open(x, y))
  if (!spot) {
    // No way in: take the middle of the largest area that can be walked.
    const [largest = []] = areasOf(map, open).sort((a, b) => b.size - a.size)
    const far = ([x, y]) => Math.hypot(x - (map.tiles[0].length - 1) / 2, y - (map.tiles.length - 1) / 2)
    const [nearest] = [...largest].map(key => key.split(',').map(Number)).sort((a, b) => far(a) - far(b))
    if (!nearest) throw new Error('There is no open ground to stand on in this room.')
    spot = { x: nearest[0], y: nearest[1] }
  }
  state.at = { map: roomId, x: spot.x, y: spot.y, dir: spot.dir ?? 'down' }
  state.safe = { ...state.at }
  return state
}

// ---------------------------------------------------------------- new rooms

const sides = [
  { dx: 0, dy: -1, dir: 'up' }, { dx: 0, dy: 1, dir: 'down' }, { dx: -1, dy: 0, dir: 'left' }, { dx: 1, dy: 0, dir: 'right' },
]

/**
 * Tiles that can take a new exit, each with the spot beside it where people come back.
 * Walking routes avoid exits, so an exit may not cut a path, touch anything else or cover an arrival.
 * A room that nothing leads to yet offers its largest open area.
 */
export function exitSpots({ maps, story }, roomId) {
  const map = maps[roomId]
  const height = map.tiles.length, width = Math.max(...map.tiles.map(row => row.length))
  // A blocked border saves checking for the edges. Cells are numbered along each row.
  const across = width + 2
  const at = (x, y) => (y + 1) * across + x + 1
  const steps = sides.map(({ dx, dy }) => dy * across + dx)
  const taken = new Uint8Array(across * (height + 2))
  const open = new Uint8Array(taken.length)
  for (const e of map.entities) {
    for (let y = Math.max(0, e.y); y < Math.min(height, e.y + (e.h ?? 1)); y++) {
      for (let x = Math.max(0, e.x); x < Math.min(width, e.x + (e.w ?? 1)); x++) taken[at(x, y)] = 1
    }
  }
  map.tiles.forEach((row, y) => [...row].forEach((char, x) => {
    const tile = map.legend[char]
    if (tile && !tile.solid && !taken[at(x, y)]) open[at(x, y)] = 1
  }))
  const landings = new Set(arrivals(gameData({ maps, story }), roomId).map(({ x, y }) => at(x, y)))

  // One walk over each open area finds every tile that holds two parts of it together (Tarjan's cut points).
  const order = new Uint32Array(open.length)
  const low = new Uint32Array(open.length)
  const parent = new Uint32Array(open.length)
  const tried = new Uint8Array(open.length)
  const cuts = new Uint8Array(open.length)
  const areas = []
  let count = 0
  for (let root = 0; root < open.length; root++) {
    if (!open[root] || order[root]) continue
    const area = []
    const stack = [root]
    let branches = 0
    order[root] = low[root] = ++count
    while (stack.length) {
      const cell = stack.at(-1)
      if (tried[cell] < 4) {
        const next = cell + steps[tried[cell]++]
        if (!open[next] || next === parent[cell]) continue
        if (order[next]) low[cell] = Math.min(low[cell], order[next])
        else {
          parent[next] = cell
          order[next] = low[next] = ++count
          stack.push(next)
        }
        continue
      }
      stack.pop()
      area.push(cell)
      const above = parent[cell]
      if (!above) continue
      low[above] = Math.min(low[above], low[cell])
      if (above === root) branches++
      else if (low[cell] >= order[above]) cuts[above] = 1
    }
    if (branches > 1) cuts[root] = 1
    areas.push(area)
  }

  const usable = landings.size
    ? areas.filter(area => area.some(cell => landings.has(cell)))
    : areas.sort((a, b) => b.length - a.length).slice(0, 1)
  const spots = []
  for (const cell of usable.flat().sort((a, b) => a - b)) {
    if (cuts[cell] || landings.has(cell) || steps.some(step => taken[cell + step])) continue
    const side = steps.findIndex(step => open[cell + step])
    if (side < 0) continue
    const x = cell % across - 1, y = Math.floor(cell / across) - 1
    const { dx, dy, dir } = sides[side]
    spots.push({ x, y, back: { x: x + dx, y: y + dy, dir } })
  }
  return spots
}

/** Join two rooms with a pair of exits. `x` and `y` choose the tile in `from`. The other end is picked. */
export function connectRooms(files, { from, x, y, to }) {
  const { maps } = files
  if (from === to || !Object.hasOwn(maps, from) || !Object.hasOwn(maps, to) || !connectedRooms(maps).has(from)) {
    throw new Error('Choose a room people can already get to.')
  }
  const near = exitSpots(files, from).find(spot => spot.x === x && spot.y === y)
  if (!near) throw new Error('Pick a free tile for the way in.')
  const map = maps[to]
  // Near the middle of the bottom edge, like a door, unless that is painted over.
  const far = spot => Math.hypot(spot.x - Math.floor(map.tiles[0].length / 2), (map.tiles.length - 1 - spot.y) * 2)
  const [door] = exitSpots(files, to).sort((a, b) => far(a) - far(b))
  if (!door) throw new Error(`${map.name} has no free ground for an exit.`)

  const taken = new Set(Object.values(maps).flatMap(({ entities, decor = [] }) => [...entities, ...decor].map(e => e.id)))
  const exit = (room, spot, target, { x, y, dir }) => {
    let id = `exit_${room}_to_${target}`
    for (let n = 2; taken.has(id); n++) id = `exit_${room}_to_${target}_${n}`
    taken.add(id)
    maps[room].entities.push({
      id, x: spot.x, y: spot.y, w: 1, h: 1, solid: false, touch: [{ steps: [{ t: 'travel', to: { map: target, x, y, dir } }] }],
    })
  }
  exit(from, near, to, door.back)
  exit(to, door, from, near.back)
}

/** Letters that can be walked on. */
export const openTiles = legend => Object.entries(legend).filter(([, tile]) => !tile.solid)

function checkSize({ width, height }, least) {
  for (const [label, size, min] of [['Width', width, least.width], ['Height', height, least.height]]) {
    if (!Number.isInteger(size) || size < min || size > limits.side) {
      throw new Error(`${label} must be a whole number from ${min} to ${limits.side}.`)
    }
  }
  if (width * height > limits.tiles) {
    const count = n => n.toLocaleString('en-US')
    throw new Error(`${width} by ${height} is ${count(width * height)} tiles. A room can have up to ${count(limits.tiles)}, such as 128 by 128.`)
  }
}

/** Add an empty room, optionally joined to another, and return its permanent ID. */
export function addRoom(files, { name, width, height, tileset, fill, from, x, y }) {
  const { maps } = files
  name = name.trim()
  if (!name || name.length > nameLimit) throw new Error(`Give the room a name of up to ${nameLimit} letters.`)
  if (!Object.hasOwn(tilesets, tileset)) throw new Error('Choose one of the tilesets.')
  const { indoor } = tilesets[tileset]
  checkSize({ width, height }, sizes(indoor))
  const legend = legendOf(tileset)
  if (!Object.hasOwn(legend, fill) || legend[fill].solid) throw new Error('Choose a ground tile that can be walked on.')

  const taken = new Set([...Object.keys(maps), ...Object.values(maps).flatMap(({ entities, decor = [] }) => [...entities, ...decor].map(e => e.id))])
  const slug = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'new'
  const stem = `room_${slug}`
  let id = stem
  for (let n = 2; taken.has(id); n++) id = `${stem}_${n}`

  maps[id] = { name, ...(indoor && { indoor }), tileset, tiles: Array(height).fill(fill.repeat(width)), legend, decor: [], entities: [] }
  if (from) connectRooms(files, { from, x, y, to: id })
  return id
}

/**
 * Change a room's size at its right and bottom edges, so nothing already placed moves. New ground is `fill`.
 * Refuses to cut off an object or a place where people arrive. Painted tiles can go, so ask first.
 */
export function resizeRoom(files, roomId, { width, height, fill }) {
  const map = files.maps[roomId]
  const now = { width: map.tiles[0].length, height: map.tiles.length }
  const least = sizes(map.indoor)
  checkSize({ width, height }, { width: Math.min(least.width, now.width), height: Math.min(least.height, now.height) })
  if (!Object.hasOwn(map.legend, fill)) throw new Error('Choose a tile for the new space.')
  const lost = map.entities.find(e => e.x + (e.w ?? 1) > width || e.y + (e.h ?? 1) > height)
  if (lost) throw new Error(`That would cut off ${lost.name || lost.id} at column ${lost.x}, row ${lost.y}. Move it first.`)
  const lostDecor = (map.decor ?? []).find(d => d.x + (d.w ?? 1) > width || d.y + (d.h ?? 1) > height)
  if (lostDecor) {
    const label = decorArt[lostDecor.asset]?.label ?? lostDecor.id
    throw new Error(`That would cut off ${label} at column ${lostDecor.x}, row ${lostDecor.y}. Move or remove it first.`)
  }
  const landing = arrivals(gameData(files), roomId).find(to => to.x >= width || to.y >= height)
  if (landing) throw new Error(`That would cut off column ${landing.x}, row ${landing.y}, where people arrive.`)
  // Moving an edge can turn an automatic arrow. Pin only the ones that would turn.
  const next = { width, height }
  for (const e of map.entities) {
    if (e.arrow !== undefined || travels(e.touch).next().done) continue
    const was = exitArrowDir(e, now)
    if (was !== exitArrowDir(e, next)) e.arrow = was
  }
  map.tiles = Array.from({ length: height }, (_, y) => (map.tiles[y] ?? '').slice(0, width).padEnd(width, fill))
}
