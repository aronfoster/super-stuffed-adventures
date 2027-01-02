/**
 * SSA-23 Objects panel: add, choose, move, edit and delete what stands in a room.
 * The Tiles tab owns the map. It calls pick() with cells and draws selection() and target().
 * IDs never change here, and conditions and scripts are only carried along.
 */
import cast from '../../src/data/characters.json' with { type: 'json' }
import goods from '../../src/data/items.json' with { type: 'json' }
import { drawSprite, sprite } from '../../src/art/lotus/characters.ts'
import { decorArt, kits, legacyDecor, SHEETS } from '../../src/art/lotus/kits.ts'
import { drawDecor } from '../../src/art/lotus/lotusEnvironment.ts'
import { exitArrowDir } from '../../src/art/lotus/world.ts'
import { checkData } from '../../src/engine/index.ts'
import { covers, isSolid, tileAt } from '../../src/engine/rules.ts'
import { describeCondition, formatTitle } from './dialogue.mjs'
import { connectedRooms, findNotes, findProblems, gameData, newlyCutOff, roomsWithWayBack, standingWalkable } from './document.mjs'
import { isBlockedGround, solidTwin, tilesetOf } from './tilesets.mjs'

// ---------------------------------------------------------------- data helpers

/** Art already in the game and its asset register, by the kind of object it suits. */
export const SPRITES = {
  character: ['pebble', 'nori', 'pippa', 'mira', 'toby', 'elder_calla', 'beebee', 'beebee_screen', 'green_dragon', 'green_dragon_screen',
    'npc.cap', 'npc.babysitter', 'npc.shopkeeper', 'npc.lilac', 'npc.red', 'npc.sailor'],
  prop: ['prop.sign', 'prop.couch', 'prop.stall', 'prop.workbench', 'prop.oars', 'prop.tablet', 'prop.tablet_off',
    'prop.brick_red', 'prop.brick_blue', 'prop.brick_yellow', 'prop.ship_damaged', 'prop.ship_repaired', 'prop.boathouse',
    'prop.jungle_gym_broken', 'prop.jungle_gym_repaired', 'prop.trampoline_broken', 'prop.trampoline_repaired',
    'prop.swings_broken', 'prop.swings_repaired', 'television', 'gaming_system', 'video_tablet', 'interactive_ad', 'lotus_screen', 'prop.screen_off'],
  chest: ['chest.closed', 'chest.bricks'],
}
export const KINDS = { character: 'Character', prop: 'Prop', chest: 'Chest', exit: 'Exit', trigger: 'Hidden trigger' }
export const ARROWS = { up: '↑', right: '→', down: '↓', left: '←' }
const NAME_LIMIT = 18
const TEXT_LIMIT = 140
const SIDES = [{ dx: 0, dy: -1, dir: 'up' }, { dx: 0, dy: 1, dir: 'down' }, { dx: -1, dy: 0, dir: 'left' }, { dx: 1, dy: 0, dir: 'right' }]

const spriteLabel = asset => Object.hasOwn(cast.characters, asset) ? cast.characters[asset].name : formatTitle(asset.replace(/^(npc|prop|chest)\./, ''))
const spriteName = asset => asset.startsWith('chest.') ? 'Chest' : spriteLabel(asset.replace(/_(screen|broken|repaired|damaged|off)$/, ''))
/** Who speaks for a sprite. Background people have no character entry, so their lines are narration. */
const speaker = asset => [asset, asset.replace(/_screen$/, '')].find(id => Object.hasOwn(cast.characters, id))
const at = (x, y) => `column ${x}, row ${y}`

function* nodes(value) {
  if (!value || typeof value !== 'object') return
  yield value
  for (const item of Object.values(value)) yield* nodes(item)
}
/** The places a script can send the player. The objects returned are live. */
export const travels = value => [...nodes(value)].filter(node => node.t === 'travel' && node.to).map(node => node.to)

export function objectKind(e) {
  if (travels(e.touch).length) return 'exit'
  if (e.chest) return 'chest'
  if (!e.asset) return 'trigger'
  return SPRITES.character.includes(e.asset) || e.asset.startsWith('npc.') || (e.asset !== 'great_lotus' && Object.hasOwn(cast.characters, e.asset)) ? 'character' : 'prop'
}
export function objectName(e, maps) {
  if (e.name) return e.name
  const [to] = travels(e.touch)
  return to ? `Exit to ${maps[to.map]?.name ?? to.map}` : formatTitle(e.id)
}
export function decorLabel(d) {
  if (d?.asset && Object.hasOwn(decorArt, d.asset)) return decorArt[d.asset].label
  const raw = String(d?.asset ?? d?.id ?? '').replace(/^decor\./, '')
  return formatTitle(raw || 'decoration')
}
/** Decorations covering a tile, front (drawn last) first. */
export const decorAt = (map, x, y) => (map?.decor ?? []).filter(d => covers(d, x, y)).reverse()

/** Decorations grouped by kit, with the current room's kit first. */
export function decorGroups(map) {
  const preferred = map ? tilesetOf(map) : null
  const order = [...new Set([preferred, ...Object.keys(kits)].filter(id => id && Object.hasOwn(kits, id)))]
  const byGroup = new Map(order.map(id => [id, []]))
  for (const [asset, art] of Object.entries(decorArt)) {
    if (!byGroup.has(art.group)) byGroup.set(art.group, [])
    byGroup.get(art.group).push(asset)
  }
  return [...byGroup.entries()]
    .filter(([, assets]) => assets.length > 0)
    .map(([id, assets]) => ({ id, name: kits[id]?.name ?? formatTitle(id), assets }))
}

const box = ({ x, y, w = 1, h = 1 }) => ({ x, y, w, h })
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** Never in the room together, such as broken and repaired swings. */
const exclusive = (a, b) => [[a, b], [b, a]].some(([a, b]) => a.when?.flags?.some(flag => b.when?.notFlags?.includes(flag)))

/** An object and the others that take its place as the story moves on. */
export const versionsOf = (map, e) => map.entities.filter(other => other === e || (overlap(box(other), box(e)) && exclusive(other, e)))

/** Objects on a cell. With none, the ones whose picture is drawn over it, front first. */
export function objectsAt(map, x, y) {
  const hits = map.entities.filter(e => covers(e, x, y))
  if (hits.length) return hits
  return map.entities.filter(e => {
    if (!e.asset) return false
    let size
    try {
      size = sprite(e.asset)[2] / 16
    } catch {
      return false // Unknown art has no picture to tap. Its own tiles still work.
    }
    const { x: left, y: top, w, h } = box(e)
    return y < top + h && y + 1 > top + h - size && Math.abs(x + 0.5 - left - w / 2) < size / 2
  }).sort((a, b) => b.y - a.y)
}

const arrivals = ({ start, maps, scenes }, roomId) => [start.at, ...travels([maps, scenes, start.steps])].filter(to => to.map === roomId)
/** A new arrival needs empty ground. An existing one can share a passable prop. */
function free(map, x, y, keepLanding = false) {
  const tile = tileAt(map, x, y)
  return !!tile && !tile.solid && !map.entities.some(e => covers(e, x, y) && (!keepLanding || isSolid(e) || objectKind(e) === 'exit'))
}

/** Throws a plain reason if `e` cannot be at `spot`. `moving` holds objects that go with it. */
function checkSpot(files, roomId, e, spot, moving = [e]) {
  const map = files.maps[roomId]
  const next = { ...e, ...spot }
  const { x, y, w, h } = box(next)
  if (![x, y, w, h].every(Number.isInteger) || w < 1 || h < 1) throw new Error('Use whole numbers.')
  if (x < 0 || y < 0 || x + w > map.tiles[0].length || y + h > map.tiles.length) {
    throw new Error(`That does not fit. The room has columns 0 to ${map.tiles[0].length - 1} and rows 0 to ${map.tiles.length - 1}.`)
  }
  const other = map.entities.find(other => !moving.includes(other) && overlap(box(other), box(next)) && !exclusive(other, e))
  if (other) throw new Error(`${objectName(other, files.maps)} is already there.`)
  const exit = objectKind(e) === 'exit'
  const tile = tileAt(map, x, y)
  if (exit && (!tile || tile.solid)) throw new Error('An exit needs ground that Baba can walk on.')
  const landing = arrivals(gameData(files), roomId).find(to => covers(next, to.x, to.y) && !(map.entities.includes(e) && covers(e, to.x, to.y)))
  if (landing && (exit || (isSolid(e) && !e.when))) throw new Error(`Baba arrives at ${at(landing.x, landing.y)}. Keep that tile clear.`)
}

/** Move and resize objects together. Every one of them must fit. */
export function placeObjects(files, roomId, id, { x, y, w, h }, together = true) {
  const map = files.maps[roomId]
  const e = map.entities.find(e => e.id === id)
  const old = box(e)
  const size = { w: w ?? old.w, h: h ?? old.h }
  const group = (together ? versionsOf(map, e) : [e]).map(e => {
    const now = box(e)
    return { e, spot: { x: e.x + x - old.x, y: e.y + y - old.y, ...(now.w === old.w && now.h === old.h ? size : { w: now.w, h: now.h }) } }
  })
  for (const { e, spot } of group) checkSpot(files, roomId, e, spot, group.map(({ e }) => e))
  for (const { e, spot } of group) {
    for (const key of ['x', 'y', 'w', 'h']) if (spot[key] !== (e[key] ?? 1)) e[key] = spot[key]
  }
}

function newId({ maps, story }, stem) {
  const taken = new Set([
    ...Object.keys(maps),
    ...Object.keys(story.scenes),
    ...Object.values(maps).flatMap(map => [...map.entities, ...(map.decor ?? [])].map(e => e.id)),
  ])
  let id = stem
  for (let n = 2; taken.has(id); n++) id = `${stem}_${n}`
  return id
}
const slug = text => text.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'new'

/** Seed `map.decor` from legacy automatic graphics when a legacy room gets its first decoration. */
export function ensureDecorList(files, roomId) {
  const map = files.maps[roomId]
  if (map.decor !== undefined) return map.decor
  const taken = new Set([
    ...Object.keys(files.maps),
    ...Object.keys(files.story.scenes),
    ...Object.values(files.maps).flatMap(room => [...room.entities, ...(room.decor ?? [])].map(e => e.id)),
  ])
  const seeded = legacyDecor(map, roomId).map(d => {
    let id = d.id
    for (let n = 2; taken.has(id); n++) id = `${d.id}_${n}`
    taken.add(id)
    return { ...d, id }
  })
  map.decor = seeded
  return seeded
}

/** Validate a decoration's position and size. Decorations never block and may overlap entities or arrivals. */
function checkDecorSpot(files, roomId, d, spot) {
  const map = files.maps[roomId]
  const next = { ...d, ...spot }
  const { x, y, w, h } = next
  if (![x, y, w, h].every(Number.isInteger) || w < 1 || h < 1) throw new Error('Use whole numbers.')
  const width = map.tiles[0].length, height = map.tiles.length
  if (x < 0 || y < 0 || x + w > width || y + h > height) {
    throw new Error(`That does not fit. The room has columns 0 to ${width - 1} and rows 0 to ${height - 1}.`)
  }
  const art = Object.hasOwn(decorArt, next.asset) ? decorArt[next.asset] : null
  if (art) {
    // An old room's picture can have an unusual box. It may still move.
    const same = w === d.w && h === d.h && d.id !== undefined
    if (!art.resize && !same && (w !== art.tiles[0] || h !== art.tiles[1])) {
      throw new Error(`${art.label} keeps its ${art.tiles[0]} by ${art.tiles[1]} size.`)
    }
    if (art.resize === 'width' && !same && h !== art.tiles[1]) {
      throw new Error(`${art.label} can change width, while its height stays ${art.tiles[1]}.`)
    }
  }
}

/** Add a decoration to a room and return its permanent ID. */
export function addDecor(files, roomId, { asset, x, y, w, h }) {
  if (!Object.hasOwn(decorArt, asset)) throw new Error('Choose a decoration.')
  const art = decorArt[asset]
  const boxSize = { w: w ?? art.tiles[0], h: h ?? art.tiles[1] }
  checkDecorSpot(files, roomId, { asset, x, y, ...boxSize }, {})
  const list = ensureDecorList(files, roomId)
  const id = newId(files, `decor_${slug(roomId)}_${slug(asset.replace(/^decor\./, ''))}`)
  list.push({ id, asset, x, y, ...boxSize })
  return id
}

/** Move or resize an existing decoration. */
export function placeDecor(files, roomId, id, { x, y, w, h }) {
  const d = (files.maps[roomId].decor ?? []).find(item => item.id === id)
  if (!d) throw new Error('Decoration not found.')
  const spot = { x: x ?? d.x, y: y ?? d.y, w: w ?? d.w, h: h ?? d.h }
  checkDecorSpot(files, roomId, d, spot)
  Object.assign(d, spot)
}

/** Block the walkable ground under a standing decoration. Each tile keeps its look. */
export function blockGround(files, roomId, id) {
  // Blocking one decoration's ground can only help another that shares it, though it may reword its note.
  const checks = () => [...findProblems(files), ...findNotes(files).filter(text => !text.includes('stands on walkable ground'))]
  const known = new Set(checks())
  const map = files.maps[roomId]
  const before = { ...map, tiles: [...map.tiles], legend: { ...map.legend } }
  const d = (map.decor ?? []).find(item => item.id === id)
  if (!d) throw new Error('Decoration not found.')
  for (const { x, y } of standingWalkable(map, d)) {
    const char = map.tiles[y][x]
    if (char === undefined || !Object.hasOwn(map.legend, char)) throw new Error(`Paint the unknown tile at column ${x}, row ${y} first.`)
    map.tiles[y] = map.tiles[y].slice(0, x) + solidTwin(map, char) + map.tiles[y].slice(x + 1)
  }
  const added = checks().find(text => !known.has(text))
  if (added) throw new Error(`Blocking here would cause a problem, so move the decoration. ${added}.`)
  const cut = newlyCutOff(before, map)
  if (cut) throw new Error(`Blocking here would cut off the open ground at column ${cut.x}, row ${cut.y}. Move the decoration.`)
}

/** Whether blocked ground in this box has nothing standing on it. `gone` leaves out the decoration itself. */
export function leavesBlocked(map, d, gone = false) {
  const art = Object.hasOwn(decorArt, d.asset) ? decorArt[d.asset] : null
  if (!art || art.flat) return false
  const y = d.y + d.h - 1
  return Array.from({ length: d.w }, (_, i) => d.x + i).some(x => isBlockedGround(map.legend[map.tiles[y]?.[x]])
    && !(map.decor ?? []).some(o => !(gone && o.id === d.id) && y === o.y + o.h - 1 && x >= o.x && x < o.x + o.w && decorArt[o.asset]?.flat === false))
}

/** Change a decoration's picture, using the new decoration's natural size. */
export function setDecorAsset(files, roomId, id, asset) {
  if (!Object.hasOwn(decorArt, asset)) throw new Error('Choose a decoration.')
  const d = (files.maps[roomId].decor ?? []).find(item => item.id === id)
  if (!d) throw new Error('Decoration not found.')
  const [w, h] = decorArt[asset].tiles
  checkDecorSpot(files, roomId, { ...d, asset }, { x: d.x, y: d.y, w, h })
  d.asset = asset
  d.w = w
  d.h = h
}

/** Move a decoration earlier (-1) or later (+1) in draw order. */
export function moveDecorOrder(files, roomId, id, delta) {
  const list = files.maps[roomId].decor
  if (!Array.isArray(list)) return false
  const i = list.findIndex(item => item.id === id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= list.length) return false
  const [item] = list.splice(i, 1)
  list.splice(j, 0, item)
  return true
}

/** Delete a decoration from a room. */
export function removeDecor(files, roomId, id) {
  const list = files.maps[roomId].decor
  if (!Array.isArray(list)) return
  const i = list.findIndex(item => item.id === id)
  if (i >= 0) list.splice(i, 1)
}

export function checkName(name) {
  name = name.trim()
  if (!name || name.length > NAME_LIMIT || /[—\n]/.test(name)) throw new Error(`Use a name of 1 to ${NAME_LIMIT} letters, without long dashes.`)
  return name
}
export const sayBranch = (asset, text) => {
  const who = asset && speaker(asset)
  return { steps: [{ t: 'say', ...(who && { who }), text }] }
}

/** Add a character, prop or chest and return its permanent ID. */
export function addObject(files, roomId, { kind, asset, name, text = '', x, y }) {
  if (!SPRITES[kind]?.includes(asset)) throw new Error('Choose a picture.')
  name = checkName(name)
  text = text.trim()
  if (text.length > TEXT_LIMIT || /[—\n]/.test(text)) throw new Error(`Use up to ${TEXT_LIMIT} letters on one line, without long dashes.`)
  if (kind === 'character' && !text) throw new Error('Choose something for them to say.')
  const prefix = { character: 'npc', prop: 'prop', chest: 'chest' }[kind]
  const e = {
    id: newId(files, `${prefix}_${slug(roomId)}_${slug(name)}`), name, x, y, asset,
    ...(kind !== 'chest' && text && { use: [sayBranch(asset, text)] }),
    ...(kind === 'chest' && { chest: { items: { clover_cookie: 1 }, opened: 'chest.open' } }),
  }
  checkSpot(files, roomId, e, {})
  files.maps[roomId].entities.push(e)
  return e.id
}

/** Ground joined on foot to where people arrive, or the largest open stretch if nobody does yet. */
function openArea(map, landings) {
  const seen = new Set()
  const width = map.tiles[0].length
  const flood = starts => {
    const area = []
    const queue = starts.filter(([x, y]) => free(map, x, y))
    for (const [x, y] of queue) {
      if (!free(map, x, y) || seen.has(y * width + x)) continue
      seen.add(y * width + x)
      area.push({ x, y })
      for (const { dx, dy } of SIDES) queue.push([x + dx, y + dy])
    }
    return area
  }
  if (landings.length) return flood(landings.map(({ x, y }) => [x, y]))
  let largest = []
  map.tiles.forEach((row, y) => [...row].forEach((_, x) => {
    if (seen.has(y * width + x)) return
    const area = flood([[x, y]])
    if (area.length > largest.length) largest = area
  }))
  return largest
}

/**
 * Arrive near the bottom middle. Only a two-way exit needs a door beside the landing.
 * Routes never cross that door, so its open sides must already join around the corners.
 */
function arrival(files, roomId, withDoor = false) {
  const map = files.maps[roomId]
  const landings = arrivals(gameData(files), roomId)
  const open = (x, y) => free(map, x, y)
  const far = spot => Math.hypot(spot.x - Math.floor(map.tiles[0].length / 2), (map.tiles.length - 1 - spot.y) * 2)
  const around = [[0, -1], [1, 0], [0, 1], [-1, 0]]
  let area = openArea(map, landings)
  if (!withDoor && !area.length && landings.length) area = openArea(map, [])
  for (const { x, y } of area.sort((a, b) => far(a) - far(b))) {
    if (!withDoor) {
      const side = SIDES.find(({ dx, dy }) => open(x + dx, y + dy))
      return { landing: { x, y, dir: side?.dir ?? 'down' } }
    }
    if (landings.some(to => to.x === x && to.y === y)) continue
    if (around.some(([dx, dy]) => map.entities.some(e => covers(e, x + dx, y + dy)))) continue
    const landing = SIDES.map(({ dx, dy, dir }) => ({ x: x + dx, y: y + dy, dir })).find(to => open(to.x, to.y))
    const gaps = around.filter(([dx, dy], i) => {
      const [nx, ny] = around[(i + 1) % 4]
      return open(x + dx, y + dy) && !(open(x + nx, y + ny) && open(x + dx + nx, y + dy + ny))
    })
    if (landing && gaps.length <= 1) return { door: { x, y }, landing }
  }
  throw new Error(`${map.name} has no free ground to arrive on.`)
}

/** Add an exit, and one back if wanted. Returns the ID of the first. */
export function addExit(files, roomId, { to, back, x, y }) {
  const { maps } = files
  if (to === roomId || !Object.hasOwn(maps, to)) throw new Error('Choose another room for the exit.')
  const exit = (room, spot, target, { x, y, dir }) => ({
    id: newId(files, `exit_${room}_to_${target}`), x: spot.x, y: spot.y, w: 1, h: 1, solid: false,
    touch: [{ steps: [{ t: 'travel', to: { map: target, x, y, dir } }] }],
  })
  const { door, landing } = arrival(files, to, back)
  const way = exit(roomId, { x, y }, to, landing)
  checkSpot(files, roomId, way, {})
  if (back) {
    const near = SIDES.map(({ dx, dy, dir }) => ({ x: x + dx, y: y + dy, dir })).find(({ x, y }) => free(maps[roomId], x, y))
    if (!near) throw new Error('An exit needs open ground beside it.')
    maps[to].entities.push(exit(to, door, roomId, near))
  }
  maps[roomId].entities.push(way)
  return way.id
}

/** Point an exit somewhere else. Only its one travel step changes. */
export function setDestination(files, roomId, id, change) {
  const e = files.maps[roomId].entities.find(e => e.id === id)
  const list = travels(e.touch)
  if (list.length !== 1) throw new Error('The story gives this exit more than one destination.')
  const next = { ...list[0], ...change }
  if (!Object.hasOwn(files.maps, next.map)) throw new Error('Choose an existing room for the exit.')
  if (change.map && change.map !== list[0].map && change.x === undefined && change.y === undefined) Object.assign(next, arrival(files, change.map).landing)
  const map = files.maps[next.map]
  const same = next.map === list[0].map && next.x === list[0].x && next.y === list[0].y
  if (!Number.isInteger(next.x) || !Number.isInteger(next.y) || !free(map, next.x, next.y, same)) {
    throw new Error(`Baba cannot stand there. Choose open ground in ${map.name}.`)
  }
  Object.assign(list[0], next)
  if (!next.dir) delete list[0].dir
}

/** Where the game points an exit with no chosen arrow. */
export const autoArrow = (map, e) => exitArrowDir({ ...e, arrow: undefined }, { width: map.tiles[0].length, height: map.tiles.length })

export function setArrow(e, arrow) {
  if (Object.hasOwn(ARROWS, arrow)) e.arrow = arrow
  else delete e.arrow
}
export function setSolid(files, roomId, id, solid) {
  const e = files.maps[roomId].entities.find(e => e.id === id)
  const { solid: _, ...rest } = e
  if (isSolid(rest) === solid) delete e.solid
  else e.solid = solid
}

// ---------------------------------------------------------------- protection

/** What the player can still get or make happen, following scenes only from where they are run. */
function outcomes(data) {
  const found = new Set()
  const scenes = new Set()
  const item = id => found.add(`item ${id}`)
  const walk = value => {
    for (const step of nodes(value)) {
      if (step.t === 'flag' && !step.off) found.add(`flag ${step.flag}`)
      if (step.t === 'battle') found.add(`battle ${step.encounter}`)
      if (step.t === 'give') item(step.item)
      if (step.t === 'shop') data.shops[step.shop]?.stock.forEach(item)
      if (step.t === 'quest') {
        found.add(`quest ${step.id}`)
        Object.keys(data.quests[step.id]?.reward?.items ?? {}).forEach(item)
      }
      if (step.t === 'run' && !scenes.has(step.scene)) {
        scenes.add(step.scene)
        walk(data.scenes[step.scene])
      }
    }
  }
  walk(data.start.steps)
  Object.keys(data.start.items ?? {}).forEach(item)
  for (const map of Object.values(data.maps)) {
    for (const e of map.entities) {
      walk([e.use, e.touch])
      Object.keys(e.chest?.items ?? {}).forEach(item)
    }
  }
  return found
}
function needs(data) {
  const wanted = new Set()
  for (const node of nodes([data.maps, data.scenes, data.start.steps, data.quests])) {
    if (node.when?.item) wanted.add(`item ${node.when.item.id}`)
    if (node.t === 'take') wanted.add(`item ${node.item}`)
    if (node.goal?.item) wanted.add(`item ${node.goal.item}`)
    if (node.goal?.encounter) wanted.add(`battle ${node.goal.encounter}`)
  }
  return wanted
}

/** Why a change would break the story, in plain words. Problems that were already there do not count. */
export function findBreaks(before, after) {
  const [old, next] = [before, after].map(gameData)
  const reasons = []
  const ids = new Set(Object.values(next.maps).flatMap(map => map.entities.map(e => e.id)))
  const gone = new Set(Object.values(old.maps).flatMap(map => map.entities.map(e => e.id)).filter(id => !ids.has(id)))
  const stages = Object.values(next.quests).flatMap(quest => quest.stages).filter(({ goal }) => gone.has(goal.entity))
  for (const { text } of stages) reasons.push(`The quest needs it: “${text}”`)
  const wanted = needs(next)
  const left = outcomes(next)
  for (const lost of outcomes(old)) {
    const [, type, id] = /^(\w+) (.*)$/.exec(lost)
    if (left.has(lost)) continue
    if (type === 'flag' || type === 'quest') reasons.push(`Nothing else moves the story on to “${formatTitle(id)}”.`)
    else if (wanted.has(lost)) reasons.push(type === 'item' ? `The story needs ${goods.items[id]?.name ?? id}, and nothing else gives it.` : 'The story needs its battle.')
  }
  for (const [find, way] of [[data => connectedRooms(data.maps), 'into'], [roomsWithWayBack, 'out of']]) {
    const kept = find(next)
    const cut = [...find(old)].filter(id => !kept.has(id) && Object.hasOwn(next.maps, id)).map(id => next.maps[id].name)
    if (cut.length) reasons.push(`It is the only way ${way} ${new Intl.ListFormat('en').format(cut)}. Add another exit first.`)
  }
  if (!reasons.length) {
    const known = new Set(checkData(old))
    reasons.push(...checkData(next).filter(text => !known.has(text)).map(text => `It would break the game: ${text}`))
  }
  return [...new Set(reasons)]
}

const remove = (files, roomId, id) => {
  const { entities } = files.maps[roomId]
  entities.splice(entities.findIndex(e => e.id === id), 1)
}

/** Try a change on a copy. Returns why it cannot be made, or an empty list. */
export function tryChange(files, change) {
  const copy = structuredClone({ maps: files.maps, story: files.story })
  change(copy)
  return findBreaks(files, copy)
}
export const deleteBlocks = (files, roomId, id) => tryChange(files, copy => remove(copy, roomId, id))

// ---------------------------------------------------------------- pictures

const LEFT_BLOCKED = 'The ground where it stood still blocks Baba. Paint over it in Tiles to open it.'

let sheets
/** The cleared public sheets used for objects and decorations on the map. */
function loadSheets() {
  return sheets ??= Promise.all(SHEETS.map(async name => {
    const image = new Image()
    image.src = `${import.meta.env?.BASE_URL ?? '/'}lotus-${name}.png`
    await image.decode()
    return [name, image]
  })).then(Object.fromEntries).catch(error => { sheets = undefined; throw error })
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value
    else if (value != null) node.setAttribute(key, value)
  }
  node.append(...children.flat().filter(child => child != null && child !== false))
  return node
}

function picture(asset) {
  const canvas = h('canvas', { 'aria-hidden': 'true' })
  let size
  try {
    size = sprite(asset)[2]
  } catch {
    return canvas // Unknown art is for the checks to report.
  }
  canvas.width = canvas.height = size
  loadSheets().then(sheets => {
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    drawSprite({ canvas, ctx }, sheets, asset, size / 2, size)
  }).catch(error => console.warn('Objects: no pictures', error))
  return canvas
}

function decorPicture(asset) {
  const canvas = h('canvas', { 'aria-hidden': 'true' })
  const art = Object.hasOwn(decorArt, asset) ? decorArt[asset] : null
  if (!art) return canvas
  const [pw, ph] = art.size ?? [art.rect[2], art.rect[3]]
  const drop = art.drop ?? 0
  const bw = art.tiles[0] * 16, bh = art.tiles[1] * 16
  const cw = Math.max(16, pw, bw), ch = Math.max(16, ph, bh + drop)
  canvas.width = cw
  canvas.height = ch
  loadSheets().then(sheets => {
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    ctx.save()
    ctx.translate((cw - bw) / 2, ch - bh - drop)
    drawDecor({ canvas, ctx }, sheets, { asset, x: 0, y: 0, w: art.tiles[0], h: art.tiles[1] })
    ctx.restore()
  }).catch(error => console.warn('Objects: no decoration pictures', error))
  return canvas
}

// ---------------------------------------------------------------- panel

export function mountObjects(panel, api, options = {}) {
  let selected = null
  /** What the next tap on the map does: add, move or arrive. Null selects. `room` is where it applies. */
  let mode = null
  let confirming = false
  let together = true
  let destroyed = false

  const root = h('div', { className: 'ssa-objects' })
  panel.append(root)

  const files = () => api.get()
  const room = () => files().maps[files().roomId]
  const current = () => room()?.entities.find(e => e.id === selected) ?? null
  const currentDecor = () => (room()?.decor ?? []).find(d => d.id === selected) ?? null
  const redraw = () => options.redraw?.()
  const center = e => options.focusCell?.(e.x + Math.floor((e.w ?? 1) / 2), e.y + Math.floor((e.h ?? 1) / 2))

  const errorLine = h('p', { className: 'so-error', role: 'alert' })
  const fail = text => { errorLine.textContent = text }

  /** Check a change on a copy, then make it as one undo step. Returns whether it worked. */
  function commit(label, change) {
    fail('')
    try {
      const reasons = tryChange(files(), change)
      if (reasons.length) throw new Error(reasons.join(' '))
      api.edit(label, change)
    } catch (error) {
      fail(error.message)
      return false
    }
    redraw()
    return true
  }
  const editObject = (label, change) => {
    const { roomId } = files()
    const id = selected
    return commit(label, next => change(next.maps[roomId].entities.find(e => e.id === id), next, roomId))
  }

  function show(focus) {
    render()
    redraw()
    if (focus) root.querySelector(focus)?.focus({ preventScroll: true })
  }
  function select(id, { focus, reveal } = {}) {
    selected = id
    mode = null
    confirming = false
    together = true
    fail('')
    show(focus)
    const item = current() ?? currentDecor()
    if (reveal && item) center(item)
  }
  function start(next) {
    mode = { room: files().roomId, ...next }
    confirming = false
    fail('')
    show('.so-cancel')
  }
  function cancel() {
    const { home } = mode
    mode = null
    fail('')
    if (home && home !== files().roomId) api.selectRoom(home)
    show('.so-first')
  }

  // ------------------------------ controls

  const button = (text, onclick, props = {}) => h('button', { type: 'button', textContent: text, onclick, ...props })
  const field = (text, control) => h('label', { className: 'so-field' }, h('span', { textContent: text }), control)
  const choices = (entries, value, onchange, props = {}) => {
    const node = h('select', { onchange: () => onchange(node.value), ...props }, entries.map(([value, textContent]) => h('option', { value, textContent })))
    node.value = value
    return node
  }
  /** A whole number that returns to the real value when a change is refused. */
  function number(text, read, write, min = 0) {
    const node = h('input', { type: 'number', inputMode: 'numeric', step: '1', min: String(min), value: String(read()) })
    node.onchange = () => {
      write(node.value.trim() === '' ? NaN : Number(node.value))
      sync()
    }
    node.sync = () => { node.value = String(read()) }
    return field(text, node)
  }
  /** Update numbers in place. Rebuilding here would swallow the tap that ended the typing. */
  const sync = () => { for (const node of root.querySelectorAll('input[type=number], [data-sync]')) node.sync?.() }

  function spritePicker(assets, chosen, onpick) {
    const group = h('div', { className: 'so-sprites', role: 'group', 'aria-label': 'Picture' }, assets.map(asset => h('button', {
      type: 'button', title: spriteLabel(asset), 'aria-label': spriteLabel(asset), 'aria-pressed': String(asset === chosen), 'data-sprite': asset,
      onclick(event) {
        if (onpick(asset) === false) return
        for (const other of group.children) other.setAttribute('aria-pressed', String(other === event.currentTarget))
      },
    }, picture(asset))))
    return group
  }

  function decorPicker(map, chosen, onpick) {
    const container = h('div', { className: 'so-decor-groups', role: 'group', 'aria-label': 'Decoration' })
    for (const group of decorGroups(map)) {
      const buttons = group.assets.map(asset => {
        const art = decorArt[asset]
        return h('button', {
          type: 'button', className: 'so-decor-btn', 'data-decor': asset,
          title: `${art.label} (${art.tiles[0]}×${art.tiles[1]}, ${art.flat ? 'walkable' : 'standing'})`,
          'aria-label': `${art.label}, ${art.tiles[0]} by ${art.tiles[1]}, ${art.flat ? 'walkable' : 'standing'}`,
          'aria-pressed': String(asset === chosen),
          onclick(event) {
            if (onpick(asset) === false) return
            for (const other of container.querySelectorAll('[data-decor]')) {
              other.setAttribute('aria-pressed', String(other === event.currentTarget))
            }
          },
        }, decorPicture(asset), h('span', { textContent: art.label }))
      })
      container.append(h('section', { className: 'so-decor-group' }, h('h3', { textContent: group.name }), h('div', { className: 'so-decor-grid' }, buttons)))
    }
    return container
  }

  // ------------------------------ views

  function listView() {
    const { maps } = files()
    const map = room()
    const { entities } = map
    const decor = map.decor ?? []
    const groups = Object.keys(KINDS).map(kind => [kind, entities.filter(e => objectKind(e) === kind)]).filter(([, list]) => list.length)
    const plural = { character: 'Characters', prop: 'Props', chest: 'Chests', exit: 'Exits', trigger: 'Hidden triggers' }
    const hasLegacy = map.decor === undefined && legacyDecor(map).length > 0
    return [
      h('h2', { textContent: 'Add an object' }),
      h('div', { className: 'so-add' }, [
        ...['character', 'prop', 'chest', 'exit'].map((kind, i) =>
          button(`+ ${KINDS[kind]}`, () => startAdding(kind), { className: i ? '' : 'so-first', 'data-add': kind })),
        button('+ Decoration', startAddingDecor, { 'data-add': 'decor' }),
      ]),
      h('h2', { textContent: 'In this room' }),
      h('p', { className: 'so-hint', textContent: entities.length || decor.length ? 'Tap an object or decoration here or on the map. Tap the map again for another one in the same place.' : 'Nothing here yet.' }),
      groups.map(([kind, list]) => h('section', {}, h('h3', { textContent: plural[kind] }), h('ul', {}, list.map(e => h('li', {}, objectRow(e, maps)))))),
      decor.length > 0 && h('section', {}, h('h3', { textContent: 'Decorations' }), h('ul', {}, decor.map(d => h('li', {}, decorRow(d, map))))),
      hasLegacy && h('p', { className: 'so-hint', textContent: 'This room uses automatic decorations from its tiles. Adding a decoration keeps them as editable decorations.' }),
    ]
  }
  function objectRow(e, maps) {
    const when = describeCondition(e.when)
    return h('button', { type: 'button', className: 'so-row', 'data-object': e.id, onclick: () => select(e.id, { focus: '.so-first', reveal: true }) },
      e.asset ? picture(e.asset) : h('i', { 'aria-hidden': 'true', textContent: objectKind(e) === 'exit' ? ARROWS[e.arrow] ?? ARROWS[autoArrow(room(), e)] : '?' }),
      h('span', {}, h('strong', { textContent: objectName(e, maps) }), h('small', { textContent: `Column ${e.x}, row ${e.y}${when ? `. When: ${when}` : ''}` })))
  }
  function decorRow(d, map) {
    const open = standingWalkable(map, d).length > 0
    return h('button', { type: 'button', className: 'so-row', 'data-decor-item': d.id, onclick: () => select(d.id, { focus: '.so-first', reveal: true }) },
      decorPicture(d.asset),
      h('span', {},
        h('strong', { textContent: decorLabel(d) }),
        h('small', { textContent: `Column ${d.x}, row ${d.y} · ${d.w}×${d.h}${open ? ' · Walkable ground under it' : ''}` })))
  }

  function startAdding(kind) {
    selected = null
    const asset = SPRITES[kind]?.[0]
    const { maps, roomId } = files()
    start({
      t: 'add', kind, asset, name: asset && spriteName(asset), text: kind === 'character' ? 'Hello!' : '',
      to: Object.keys(maps).find(id => id !== roomId), back: true,
    })
  }
  function startAddingDecor() {
    selected = null
    const first = decorGroups(room())[0]?.assets[0] ?? Object.keys(decorArt)[0]
    start({ t: 'add-decor', asset: first })
  }
  function addDecorView() {
    const map = room()
    const draft = mode
    const art = decorArt[draft.asset]
    const sizeText = art ? `${art.tiles[0]}×${art.tiles[1]} ${art.tiles[0] === 1 && art.tiles[1] === 1 ? 'tile' : 'tiles'}` : ''
    const hint = h('p', { className: 'so-hint' })
    const describe = asset => {
      const a = decorArt[asset]
      if (!a) return ''
      const tiles = `${a.tiles[0]}×${a.tiles[1]} ${a.tiles[0] === 1 && a.tiles[1] === 1 ? 'tile' : 'tiles'}`
      return a.flat
        ? `${a.label} (${tiles}). Walkable floor decoration; never blocks walking.`
        : `${a.label} (${tiles}). Standing decoration. On open ground, place it and then choose Block ground under it.`
    }
    hint.textContent = describe(draft.asset)
    const notice = map.decor === undefined && legacyDecor(map).length > 0
      ? h('p', { className: 'so-hint', textContent: 'Placing this also turns the room’s existing automatic decorations into editable items.' })
      : null
    return [
      h('h2', { textContent: 'New decoration' }),
      banner(sizeText && art.tiles[0] * art.tiles[1] > 1 ? 'Tap the map for its top left tile.' : 'Tap the map where it should go.'),
      errorLine,
      hint,
      notice,
      decorPicker(map, draft.asset, asset => {
        draft.asset = asset
        hint.textContent = describe(asset)
        const bannerText = root.querySelector('.so-banner strong')
        const a = decorArt[asset]
        if (bannerText && a) bannerText.textContent = a.tiles[0] * a.tiles[1] > 1 ? 'Tap the map for its top left tile.' : 'Tap the map where it should go.'
        redraw()
      }),
    ]
  }
  function addView() {
    const { maps, roomId } = files()
    const draft = mode
    const parts = []
    if (draft.kind === 'exit') {
      parts.push(
        field('Leads to', choices(Object.entries(maps).filter(([id]) => id !== roomId).map(([id, map]) => [id, map.name]), draft.to, value => { draft.to = value })),
        h('label', { className: 'so-check' }, h('input', { type: 'checkbox', checked: draft.back, onchange: event => { draft.back = event.target.checked } }), 'Add an exit back too'),
      )
    } else {
      const name = h('input', { type: 'text', maxLength: NAME_LIMIT, value: draft.name, autocomplete: 'off', oninput: () => { draft.name = name.value; draft.named = true } })
      parts.push(spritePicker(SPRITES[draft.kind], draft.asset, asset => {
        draft.asset = asset
        if (!draft.named) name.value = draft.name = spriteName(asset)
        redraw()
      }), field('Name', name))
      if (draft.kind !== 'chest') {
        const text = h('input', { type: 'text', maxLength: TEXT_LIMIT, value: draft.text, autocomplete: 'off', oninput: () => { draft.text = text.value } })
        parts.push(field(draft.kind === 'character' ? 'Says' : 'Says when tapped (optional)', text))
      } else parts.push(h('p', { className: 'so-hint', textContent: 'Choose what is inside after you place it.' }))
    }
    return [h('h2', { textContent: `New ${KINDS[draft.kind].toLowerCase()}` }), banner('Tap the map where it should go.'), errorLine, parts]
  }
  const banner = text => h('div', { className: 'so-banner', role: 'status' }, h('strong', { textContent: text }), button('Cancel', cancel, { className: 'so-cancel' }))

  function detailView(e) {
    const { maps } = files()
    const map = room()
    const kind = objectKind(e)
    const versions = versionsOf(map, e).filter(other => other !== e)
    const when = describeCondition(e.when)
    const title = h('h2', { textContent: objectName(e, maps) })
    return [
      button('← All objects', () => { const id = selected; select(null, { focus: `[data-object="${CSS.escape(id)}"]` }) }, { className: 'so-first so-back' }),
      h('header', {}, e.asset && picture(e.asset), h('div', {}, title, h('small', { textContent: `${KINDS[kind]}${when ? `. When: ${when}` : ''}` }))),
      mode?.t === 'move' && banner(`Tap the new ${(e.w ?? 1) * (e.h ?? 1) > 1 ? 'top left tile' : 'place'} on the map.`),
      errorLine,
      versions.length > 0 && h('div', { className: 'so-versions' },
        h('p', { textContent: 'The story swaps these in the same place. Names and pictures change one at a time.' }),
        h('div', { className: 'so-actions' }, versions.map(other => button(`Show ${objectName(other, maps)}: ${describeCondition(other.when) || 'always'}`, () => select(other.id)))),
        h('label', { className: 'so-check' }, h('input', { type: 'checkbox', checked: together, onchange: event => { together = event.target.checked } }), 'Move them together')),
      kind !== 'exit' && kind !== 'trigger' && nameField(e, title),
      dialogue(e, kind),
      kind === 'exit' && exitFields(e),
      positionFields(e, kind),
      SPRITES[kind] && h('details', {}, h('summary', { textContent: 'Change picture' }),
        spritePicker([...new Set([e.asset, ...SPRITES[kind]])], e.asset, asset => {
          const done = editObject('Change picture', e => { e.asset = asset })
          if (done) root.querySelector('header > canvas')?.replaceWith(picture(asset))
          return done
        })),
      kind === 'chest' && chestFields(e),
      deletion(e, kind, versions),
    ]
  }

  function nameField(e, title) {
    const node = h('input', { type: 'text', maxLength: NAME_LIMIT, value: e.name ?? '', autocomplete: 'off' })
    node.oninput = () => {
      if (editObject('Rename object', e => { e.name = checkName(node.value) })) title.textContent = current().name
    }
    node.onblur = () => { node.value = current()?.name ?? '' }
    return field('Name', node)
  }

  function dialogue(e, kind) {
    const speaks = [...nodes([e.use, e.touch])].find(step => ['say', 'choice', 'run'].includes(step.t))
    if (!speaks && (kind === 'exit' || kind === 'chest' || kind === 'trigger' || e.use?.length)) return null
    return h('div', { className: 'so-dialogue' },
      speaks?.text && h('q', { textContent: speaks.text }),
      button(speaks ? 'Edit dialogue' : 'Add dialogue', () => {
        if (speaks || editObject('Add dialogue', e => { e.use = [sayBranch(e.asset, 'Hello!')] })) api.showDialogue(e.id)
      }, { className: 'so-primary' }))
  }

  function positionFields(e, kind) {
    const place = change => editObject('Move object', (e, next, roomId) => placeObjects(next, roomId, e.id, { ...box(e), ...change }, together))
    const size = kind === 'exit' || kind === 'prop'
    return h('fieldset', {}, h('legend', { textContent: 'Place' }),
      h('div', { className: 'so-pair' },
        number('Column', () => current().x, x => place({ x })), number('Row', () => current().y, y => place({ y })),
        size && number('Tiles wide', () => current().w ?? 1, w => place({ w }), 1), size && number('Tiles high', () => current().h ?? 1, h => place({ h }), 1)),
      button('Move on map', () => start({ t: 'move' })),
      kind !== 'exit' && kind !== 'trigger' && h('label', { className: 'so-check' }, h('input', {
        type: 'checkbox', checked: isSolid(e),
        onchange(event) {
          const solid = event.target.checked
          editObject('Change blocking', (e, next, roomId) => {
            setSolid(next, roomId, e.id, solid)
            if (!solid) return
            const landing = !e.when && arrivals(gameData(next), roomId).find(to => covers(e, to.x, to.y))
            if (landing) throw new Error(`Baba arrives at ${at(landing.x, landing.y)}, so this cannot block it.`)
          })
          event.target.checked = isSolid(current())
        },
      }), 'Blocks walking'))
  }

  function exitFields(e) {
    const { maps } = files()
    const list = travels(e.touch)
    const parts = []
    if (!e.asset) {
      const group = h('div', { className: 'so-arrows', role: 'group', 'aria-label': 'Arrow on the map' }, ['auto', ...Object.keys(ARROWS)].map(arrow => button(
        arrow === 'auto' ? 'Auto' : ARROWS[arrow], () => {
          if (!editObject('Change arrow', e => setArrow(e, arrow))) return
          for (const node of group.children) node.setAttribute('aria-pressed', String(node.dataset.arrow === arrow))
        }, {
          'data-arrow': arrow, 'aria-pressed': String((Object.hasOwn(ARROWS, e.arrow ?? '') ? e.arrow : 'auto') === arrow),
          title: formatTitle(arrow), 'aria-label': arrow === 'auto' ? 'Auto' : formatTitle(arrow),
        })))
      parts.push(h('fieldset', {}, h('legend', { textContent: 'Arrow on the map' }), group,
        h('p', { className: 'so-hint', textContent: `Auto points outward on the edge of the room and up elsewhere. Here it points ${autoArrow(room(), e)}. The arrow does not change where the exit leads.` })))
    }
    if (list.length !== 1) return [...parts, h('p', { className: 'so-hint', textContent: 'The story chooses where this exit leads, so that stays as it is.' })]
    const target = () => travels(current().touch)[0]
    const to = list[0]
    const set = (change, label = 'Change destination') => editObject(label, (e, next, roomId) => setDestination(next, roomId, e.id, change))
    const faces = [['', 'Keep walking direction'], ...Object.keys(ARROWS).map(dir => [dir, formatTitle(dir)])]
    if (to.dir && !faces.some(([dir]) => dir === to.dir)) faces.push([to.dir, formatTitle(to.dir)])
    const roomChoice = choices(Object.entries(maps).map(([id, map]) => [id, map.name]), to.map, map => {
      if (set({ map })) show('[data-destination]')
      else roomChoice.value = target().map
    }, { 'data-destination': '' })
    const facing = choices(faces, to.dir ?? '', dir => {
      if (!set({ dir }, 'Change facing')) facing.value = target().dir ?? ''
    })
    return [...parts, h('fieldset', {}, h('legend', { textContent: 'Where it leads' }),
      field('Room', roomChoice),
      h('div', { className: 'so-pair' },
        number('Arrive at column', () => target().x, x => set({ x })), number('Arrive at row', () => target().y, y => set({ y }))),
      api.selectRoom && button('Choose arrival on map', () => {
        const { roomId } = files()
        const { map: room } = target()
        mode = { t: 'arrive', room, home: roomId, id: selected }
        fail('')
        if (room === roomId) show('.so-cancel')
        else api.selectRoom(room)
      }),
      field('Baba faces', facing))]
  }

  function chestFields(e) {
    const { items = {} } = e.chest
    const more = Object.entries(goods.items).filter(([id]) => !Object.hasOwn(items, id)).map(([id, item]) => [id, item.name])
    const setItem = (id, count) => editObject('Change chest', e => {
      if (!Number.isInteger(count) || count < 0 || count > 99) throw new Error('Use a whole number from 0 to 99.')
      e.chest.items ??= {}
      if (count) e.chest.items[id] = count
      else delete e.chest.items[id]
    })
    return h('fieldset', {}, h('legend', { textContent: 'Inside' }),
      h('div', { className: 'so-pair' },
        Object.keys(items).map(id => number(goods.items[id]?.name ?? id, () => current().chest.items?.[id] ?? 0, count => setItem(id, count))),
        number('Coins', () => current().chest.gold ?? 0, gold => editObject('Change chest', e => {
          if (!Number.isInteger(gold) || gold < 0 || gold > 9999) throw new Error('Use a whole number from 0 to 9999.')
          if (gold) e.chest.gold = gold
          else delete e.chest.gold
        }))),
      more.length > 0 && field('Add an item', choices([['', 'Choose…'], ...more], '', id => { if (id && setItem(id, 1)) show('.so-add-item') }, { className: 'so-add-item' })))
  }

  function deletion(e, kind, versions) {
    if (!confirming) return button('Delete…', () => { confirming = true; fail(''); show('.so-delete button') }, { className: 'so-danger' })
    const { maps, roomId } = files()
    const reasons = deleteBlocks(files(), roomId, e.id)
    const keep = button(reasons.length ? 'OK' : 'Keep it', () => { confirming = false; show('.so-danger') })
    const name = objectName(e, maps)
    if (reasons.length) {
      return h('div', { className: 'so-delete', role: 'group', 'aria-label': 'Delete' },
        h('strong', { textContent: `${name} cannot be deleted.` }), h('ul', {}, reasons.map(textContent => h('li', { textContent }))), keep)
    }
    const notes = [e.use && 'Its dialogue goes too.', e.chest && 'So does what is inside.', versions.length && 'The other version stays.',
      e.when && 'The story decides when this appears, so check that it is not holding a way closed.',
      kind === 'exit' && 'Any exit back stays.', 'Undo brings it back.']
    return h('div', { className: 'so-delete', role: 'group', 'aria-label': 'Delete' }, h('strong', { textContent: `Delete ${name}?` }),
      h('p', { textContent: notes.filter(Boolean).join(' ') }),
      h('div', { className: 'so-actions' }, keep, button('Delete', () => {
        if (!commit('Delete object', next => remove(next, roomId, e.id))) return
        select(null, { focus: '.so-first' })
        api.message(`Deleted ${name}. Undo brings it back.`)
      }, { className: 'so-danger' })))
  }

  function decorDetailView(d) {
    const map = room()
    const art = Object.hasOwn(decorArt, d.asset) ? decorArt[d.asset] : null
    const name = decorLabel(d)
    const list = map.decor ?? []
    const index = list.findIndex(item => item.id === d.id)
    const place = change => {
      const before = { ...currentDecor() }
      if (!commit('Move decoration', next => placeDecor(next, files().roomId, d.id, change))) return
      if (leavesBlocked(room(), before)) api.message(`Moved ${name}. ${LEFT_BLOCKED}`)
    }
    const canWidth = art?.resize === 'width' || art?.resize === 'both'
    const canHeight = art?.resize === 'both'
    const sizeHint = !art ? '' : canHeight
      ? 'Resizes to fit its box.'
      : canWidth
        ? `Width can change. Height stays ${art.tiles[1]} ${art.tiles[1] === 1 ? 'tile' : 'tiles'}.`
        : `Size is fixed at ${art.tiles[0]}×${art.tiles[1]} ${art.tiles[0] === 1 && art.tiles[1] === 1 ? 'tile' : 'tiles'}.`
    return [
      button('← All objects', () => { const id = selected; select(null, { focus: `[data-decor-item="${CSS.escape(id)}"]` }) }, { className: 'so-first so-back' }),
      h('header', {}, decorPicture(d.asset), h('div', {},
        h('h2', { textContent: name }),
        h('small', { textContent: `Decoration · ${art ? (art.flat ? 'Walkable' : 'Standing') : 'Unknown art'} · ${d.w}×${d.h}` }))),
      mode?.t === 'move-decor' && banner(`Tap the new ${d.w * d.h > 1 ? 'top left tile' : 'place'} on the map.`),
      errorLine,
      groundWarning(name),
      h('fieldset', {}, h('legend', { textContent: 'Place' }),
        h('div', { className: 'so-pair' },
          number('Column', () => currentDecor().x, x => place({ x })),
          number('Row', () => currentDecor().y, y => place({ y })),
          canWidth && number('Tiles wide', () => currentDecor().w, w => place({ w }), 1),
          canHeight && number('Tiles high', () => currentDecor().h, h => place({ h }), 1)),
        sizeHint && h('p', { className: 'so-hint', textContent: sizeHint }),
        button('Move on map', () => start({ t: 'move-decor' })),
        list.length > 1 && h('div', { className: 'so-actions' },
          button('Send backward', () => {
            if (commit('Reorder decoration', next => moveDecorOrder(next, files().roomId, d.id, -1))) show()
          }, { disabled: index <= 0 }),
          button('Bring forward', () => {
            if (commit('Reorder decoration', next => moveDecorOrder(next, files().roomId, d.id, 1))) show()
          }, { disabled: index >= list.length - 1 }))),
      h('details', {}, h('summary', { textContent: 'Change picture' }),
        decorPicker(map, d.asset, asset => {
          const before = { ...currentDecor() }
          const done = commit('Change decoration', next => setDecorAsset(next, files().roomId, d.id, asset))
          if (done) show()
          if (done && leavesBlocked(room(), before)) api.message(`Changed the picture. ${LEFT_BLOCKED}`)
          return done
        })),
      decorDeletion(d),
    ]
  }

  /** Shown while Baba can walk through the chosen decoration. */
  function groundWarning(name) {
    const text = h('p', { className: 'so-warn', role: 'status' })
    const node = h('div', { 'data-sync': '' }, text, button('Block ground under it', () => {
      const { roomId } = files()
      const id = selected
      if (!commit('Block ground', next => blockGround(next, roomId, id))) return
      show('.so-first')
      api.message(`Baba can no longer walk through ${name}. The ground looks the same.`)
    }))
    node.sync = () => {
      const open = standingWalkable(room(), currentDecor())
      const list = open.slice(0, 4).map(({ x, y }) => `${x}, ${y}`).join('; ') + (open.length > 4 ? '…' : '')
      node.hidden = !open.length
      text.textContent = open.length ? `Walkable ground under this standing decoration (${list}). npm test and the build fail until it is blocked.` : ''
    }
    node.sync()
    return node
  }

  function decorDeletion(d) {
    if (!confirming) return button('Delete…', () => { confirming = true; fail(''); show('.so-delete button') }, { className: 'so-danger' })
    const name = decorLabel(d)
    const keep = button('Keep it', () => { confirming = false; show('.so-danger') })
    return h('div', { className: 'so-delete', role: 'group', 'aria-label': 'Delete' },
      h('strong', { textContent: `Delete ${name}?` }),
      h('p', { textContent: `${leavesBlocked(room(), d, true) ? `${LEFT_BLOCKED} ` : ''}Undo brings it back.` }),
      h('div', { className: 'so-actions' }, keep, button('Delete', () => {
        const { roomId } = files()
        if (!commit('Delete decoration', next => removeDecor(next, roomId, d.id))) return
        select(null, { focus: '.so-first' })
        api.message(`Deleted ${name}. Undo brings it back.`)
      }, { className: 'so-danger' })))
  }

  function render() {
    if (destroyed) return
    const scroll = root.scrollTop
    const view = `${mode?.t ?? ''} ${selected ?? ''}`
    const e = current()
    const d = !e ? currentDecor() : null
    root.replaceChildren(...[
      !room() ? h('p', { textContent: 'Choose a room first.' })
        : mode?.t === 'add' ? addView()
          : mode?.t === 'add-decor' ? addDecorView()
            : mode?.t === 'arrive' ? [h('h2', { textContent: `Arrive in ${room().name}` }), banner('Tap where Baba should arrive.'), errorLine]
              : e ? detailView(e) : d ? decorDetailView(d) : [errorLine, ...listView()],
    ].flat(2).filter(Boolean))
    root.scrollTop = root.dataset.view === view ? scroll : 0
    root.dataset.view = view
  }

  // ------------------------------ map taps

  function pick(x, y) {
    if (destroyed || !room()) return
    const { maps, roomId } = files()
    fail('')
    if (!mode) {
      const hits = [...objectsAt(room(), x, y), ...decorAt(room(), x, y)]
      const next = hits[(hits.findIndex(item => item.id === selected) + 1) % hits.length]
      return select(next?.id ?? null)
    }
    let done
    if (mode.t === 'add') {
      const draft = { ...mode, x, y }
      let id
      done = commit(`Add ${draft.kind}`, next => { id = draft.kind === 'exit' ? addExit(next, roomId, draft) : addObject(next, roomId, draft) })
      if (done) {
        select(id)
        api.message(`Added ${objectName(current(), files().maps)} at ${at(x, y)}.`)
      }
    } else if (mode.t === 'add-decor') {
      const asset = mode.asset
      let id
      done = commit('Add decoration', next => { id = addDecor(next, roomId, { asset, x, y }) })
      if (done) {
        select(id)
        api.message(`Added ${decorLabel(currentDecor())} at ${at(x, y)}.`)
      }
    } else if (mode.t === 'move') {
      const old = box(current())
      const wasExit = objectKind(current()) === 'exit'
      done = editObject('Move object', (e, next, roomId) => placeObjects(next, roomId, e.id, { ...box(e), x, y }, together))
      if (done) {
        mode = null
        show()
        const near = { x: old.x - 1, y: old.y - 1, w: old.w + 2, h: old.h + 2 }
        const landing = wasExit && arrivals(gameData(files()), roomId).find(to => covers(near, to.x, to.y))
        api.message(`Moved ${objectName(current(), files().maps)} to ${at(x, y)}.${landing ? ` Baba still arrives at ${at(landing.x, landing.y)}.` : ''}`)
      }
    } else if (mode.t === 'move-decor') {
      const before = { ...currentDecor() }
      done = commit('Move decoration', next => placeDecor(next, roomId, selected, { x, y }))
      if (done) {
        mode = null
        show()
        api.message(`Moved ${decorLabel(currentDecor())} to ${at(x, y)}.${leavesBlocked(room(), before) ? ` ${LEFT_BLOCKED}` : ''}`)
      }
    } else {
      const { home, id } = mode
      done = commit('Change destination', next => setDestination(next, home, id, { x, y }))
      if (done) {
        mode = null
        selected = id
        if (home === roomId) show()
        else api.selectRoom(home)
        api.message(`Baba now arrives in ${maps[roomId].name} at ${at(x, y)}.`)
      }
    }
    if (!done) api.message(errorLine.textContent)
  }

  /** The room, the data or both were replaced. */
  function refresh() {
    const { maps, roomId } = files()
    if (mode && mode.room !== roomId) mode = null
    if (mode?.t === 'arrive' && !maps[mode.home]?.entities.some(e => e.id === mode.id)) mode = null
    if (mode?.t === 'arrive') selected = mode.id
    else if (!current() && !currentDecor()) selected = null
    if (mode?.t === 'move' && !current()) mode = null
    if (mode?.t === 'move-decor' && !currentDecor()) mode = null
    confirming = false
    fail('')
    render()
  }

  const onkeydown = event => {
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]') || (!mode && !confirming)) return
    event.preventDefault()
    if (mode) return cancel()
    confirming = false
    show('.so-danger')
  }
  document.addEventListener('keydown', onkeydown)

  if (options.entityId && (room()?.entities.some(e => e.id === options.entityId) || (room()?.decor ?? []).some(d => d.id === options.entityId))) {
    selected = options.entityId
  }
  render()
  // The map is laid out after this returns.
  if (selected) requestAnimationFrame(() => { const item = !destroyed && (current() ?? currentDecor()); if (item) center(item) })

  return {
    pick,
    refresh,
    selection: () => current()?.id ?? currentDecor()?.id ?? null,
    /** What the next tap places, for a ghost on the map. Null when a tap selects. */
    target() {
      if (!mode) return null
      if (mode.t === 'add') return { label: `New ${KINDS[mode.kind].toLowerCase()}`, w: 1, h: 1, asset: mode.asset ?? null }
      if (mode.t === 'add-decor') {
        const art = decorArt[mode.asset]
        return { label: art?.label ?? 'New decoration', w: art?.tiles[0] ?? 1, h: art?.tiles[1] ?? 1, asset: mode.asset, decor: true }
      }
      if (mode.t === 'arrive') return { label: 'Arrival', w: 1, h: 1, asset: null }
      if (mode.t === 'move-decor') {
        const d = currentDecor()
        return d && { label: decorLabel(d), w: d.w, h: d.h, asset: d.asset, decor: true }
      }
      const e = current()
      return e && { label: objectName(e, files().maps), w: e.w ?? 1, h: e.h ?? 1, asset: e.asset ?? null }
    },
    destroy() {
      destroyed = true
      document.removeEventListener('keydown', onkeydown)
      root.remove()
    },
  }
}
