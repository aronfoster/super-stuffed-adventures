/**
 * SSA-23 Tiles & Objects map tab. Paints the tile letters of one room in src/data/maps.json with
 * the game's own art, or hosts the Objects panel on the same canvas when `{ objects: true }`.
 *
 * In Tiles mode only `tiles` rows change. One drag (or tap) is one `api.edit`, so one undo per
 * stroke. The stroke previews locally while it is drawn and commits on release.
 *
 * mount(root, api, { objects = false, entityId } = {}) -> { refresh(), destroy() }
 *   api.get() -> { maps, story, roomId }   live objects, read only
 *   api.edit(label, fn)                   snapshots, then fn({ maps, story }) mutates
 *   api.selectRoom(id), api.message(text)
 *   api.palette?() -> string[]            active legend chars for the current tileset
 *   api.showObjects?(entityId)            switch to Objects tab focusing entityId
 */

import { decorArt, SHEETS } from '../../src/art/lotus/kits.ts'
import { exitArrowDir, exitArrowTurn } from '../../src/art/lotus/world.ts'
import { mountObjects } from './objects.mjs'

export const TILE = 16
/** Art pixels drawn around the room so tree crowns and the shoreline stay visible. */
const PAD = 16
/** Maximum room tile count for live full-border preview while dragging a brush stroke. */
const LIVE_BORDER_MAX_TILES = 2500
export const ZOOM_STEPS = [0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 8]
const MIN_ZOOM = 0.125
const MAX_ZOOM = 10
export const BRUSH_SIZES = [1, 3, 5, 7]
const RULER_TOP = 22
const RULER_LEFT = 30
const FONT = "'Avenir Next', 'Nunito Sans', 'Segoe UI', system-ui, -apple-system, sans-serif"
const ARROW_GLYPHS = { up: '↑', right: '→', down: '↓', left: '←' }
const cellKey = (x, y) => y * 65536 + x

export const TOOLS = [
  { id: 'brush', label: 'Paint', key: 'B', hint: 'Tap or drag to paint. Each stroke is one undo. Alt+click picks a tile.' },
  { id: 'fill', label: 'Fill', key: 'F', hint: 'Tap to fill the connected area of matching tiles.' },
  { id: 'pick', label: 'Pick', key: 'I', hint: 'Tap a tile to paint with it.' },
  { id: 'inspect', label: 'Inspect', key: 'V', hint: 'Tap a tile, object or entrance to see its details. Tap again to cycle.' },
  { id: 'pan', label: 'Pan', key: 'H', hint: 'Drag to move around the room.' },
]
export const LAYERS = [
  { id: 'grid', label: 'Grid', key: 'G' },
  { id: 'solid', label: 'Solid', key: 'S' },
  { id: 'road', label: 'Roads', key: 'R' },
  { id: 'objects', label: 'Objects', key: 'O' },
]
const PAN_HINT = 'Two fingers pan and pinch. Space-drag or middle-drag pans. Ctrl+wheel zooms.'

const KINDS = {
  exit: { label: 'Entrance', color: '#c7780f' },
  trigger: { label: 'Trigger', color: '#7a5aa8' },
  chest: { label: 'Chest', color: '#a0522d' },
  prop: { label: 'Object', color: '#2f6f4f' },
  person: { label: 'Character', color: '#0f6f7c' },
  decor: { label: 'Decoration', color: '#7a542e' },
}

// ---------------------------------------------------------------- pure helpers (tested without a DOM)

export function mapSize(map) {
  const tiles = Array.isArray(map?.tiles) ? map.tiles : []
  return { width: tiles.reduce((w, row) => Math.max(w, String(row).length), 0), height: tiles.length }
}

/** `tile.water.ripple` -> `Water ripple`. */
export function tileLabel(asset) {
  if (!asset) return 'Unknown'
  const words = String(asset).replace(/^tile\./, '').split(/[._\-\s]+/).filter(Boolean).join(' ')
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : String(asset)
}

export function tileInfo(map, char) {
  const def = char != null && Object.hasOwn(map?.legend ?? {}, char) ? map.legend[char] : null
  const rate = typeof def?.rate === 'number' ? def.rate : 1
  return {
    char,
    known: !!def,
    asset: def?.asset ?? null,
    label: def ? tileLabel(def.asset) : 'Not in legend',
    solid: !!def?.solid,
    rate,
    road: !!def && !def.solid && rate < 1,
  }
}

/** Legend entries in authoring order (or `activeChars` order when provided) with usage counts. */
export function legendEntries(map, activeChars) {
  const counts = new Map()
  for (const row of map?.tiles ?? []) for (let i = 0; i < row.length; i++) counts.set(row[i], (counts.get(row[i]) ?? 0) + 1)
  const legend = map?.legend ?? {}
  const chars = Array.isArray(activeChars)
    ? [...new Set(activeChars)].filter(char => Object.hasOwn(legend, char))
    : Object.keys(legend)
  return chars.map(char => ({ ...tileInfo(map, char), count: counts.get(char) ?? 0 }))
}

/** Map view matching runtime `buildView`, forwarding optional tileset, outside and decor settings. */
export function terrainView(map, tiles = map?.tiles) {
  const rows = Array.isArray(tiles) ? tiles : []
  const { width, height } = mapSize({ tiles: rows })
  return {
    width,
    height,
    tiles: rows,
    legend: map?.legend ?? {},
    indoor: !!map?.indoor,
    ...(map?.tileset !== undefined && { tileset: map.tileset }),
    ...(map?.outside !== undefined && { outside: map.outside }),
    ...(map?.decor !== undefined && { decor: map.decor }),
  }
}

/** 3×3 map view for drawing a single legend swatch with the room's tileset and outside. */
export function swatchTerrainView(map, char) {
  const row = String(char ?? '').repeat(3)
  return {
    width: 3,
    height: 3,
    tiles: [row, row, row],
    legend: map?.legend ?? {},
    indoor: !!map?.indoor,
    ...(map?.tileset !== undefined && { tileset: map.tileset }),
    ...(map?.outside !== undefined && { outside: map.outside }),
    ...(map?.decor !== undefined && { decor: [] }),
  }
}

const FLAT = {
  water: '#4d9fc4', lotus_water: '#4a8fb0', sand: '#ead8a2', grass: '#7dba5a', clover: '#5ea85a',
  path: '#d2ad78', dock: '#a87549', bridge: '#b2824f', cliff: '#8c7b69', tree: '#3d8448', palm: '#5d9f55',
  rock: '#9b978f', flowers: '#e48fb4', roof: '#bf543f', wall: '#cdb999', door: '#7b4c2b', counter: '#a2713f',
  floor: '#d8bd8c', rug: '#b24b5e', marble: '#e6e1d6', petals: '#d79ac6',
}

/** Fallback colour while the sprite sheets load or when a tile has no art. */
export function flatColor(asset) {
  const id = String(asset ?? '').replace(/^tile\./, '')
  const base = id.split('.')[0]
  if (Object.hasOwn(FLAT, id)) return FLAT[id]
  if (Object.hasOwn(FLAT, base)) return FLAT[base]
  let hash = 7
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0
  return `hsl(${Math.abs(hash) % 360} 42% 62%)`
}

/** Cells on a 4-connected line, so dragged roads and rivers stay continuous. */
export function lineCells(x0, y0, x1, y1) {
  const cells = [[x0, y0]]
  const ax = Math.abs(x1 - x0), ay = Math.abs(y1 - y0)
  const sx = x1 > x0 ? 1 : -1, sy = y1 > y0 ? 1 : -1
  let x = x0, y = y0, ix = 0, iy = 0
  while (ix < ax || iy < ay) {
    if ((0.5 + ix) / ax < (0.5 + iy) / ay) { x += sx; ix++ } else { y += sy; iy++ }
    cells.push([x, y])
  }
  return cells
}

/** The 4-connected region of the letter at (x, y). */
export function floodCells(tiles, x, y) {
  const target = tiles?.[y]?.[x]
  if (target === undefined) return []
  const key = (i, j) => j * 65536 + i
  const seen = new Set([key(x, y)])
  const stack = [[x, y]]
  const out = []
  while (stack.length) {
    const [i, j] = stack.pop()
    out.push([i, j])
    for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (v < 0 || u < 0 || v >= tiles.length || u >= tiles[v].length || tiles[v][u] !== target) continue
      const k = key(u, v)
      if (!seen.has(k)) { seen.add(k); stack.push([u, v]) }
    }
  }
  return out
}

/** How many [x, y, char] cells would change these rows. */
export function countChanges(tiles, cells) {
  let n = 0
  for (const [x, y, char] of cells) {
    const row = tiles?.[y]
    if (typeof row === 'string' && x >= 0 && x < row.length && row[x] !== char) n++
  }
  return n
}

function patchRows(tiles, cells, write) {
  const rows = new Map()
  let changed = 0
  for (const [x, y, char] of cells) {
    const row = tiles[y]
    if (typeof row !== 'string' || x < 0 || x >= row.length || typeof char !== 'string' || char.length !== 1) continue
    let chars = rows.get(y)
    if (!chars) rows.set(y, chars = row.split(''))
    if (chars[x] === char) continue
    chars[x] = char
    changed++
  }
  for (const [y, chars] of rows) write(y, chars.join(''))
  return changed
}

/** Write cells into map.tiles in place, replacing only the affected row strings. */
export function applyCells(map, cells) {
  return patchRows(map.tiles, cells, (y, row) => { map.tiles[y] = row })
}

/** A copy of the rows with the cells applied, for previews. */
export function previewTiles(tiles, cells) {
  const copy = tiles.slice()
  patchRows(tiles, cells, (y, row) => { copy[y] = row })
  return copy
}

/** Apply cells as one undoable edit. Returns the number of tiles changed (0 means no edit). */
export function commitCells(api, roomId, cells, label) {
  cells = [...cells]
  const map = api.get()?.maps?.[roomId]
  if (!map) return 0
  const n = countChanges(map.tiles, cells)
  if (!n) return 0
  api.edit(typeof label === 'function' ? label(n) : label, data => {
    applyCells(data.maps[roomId], cells)
  })
  return n
}

/** Square brush footprint centered on (cx, cy), optionally clipped to `{ width, height }`. */
export function brushCells(cx, cy, brushSize = 1, bounds = null) {
  const size = Math.max(1, Math.floor(Number(brushSize) || 1))
  const start = -Math.floor((size - 1) / 2)
  const end = start + size - 1
  const out = []
  for (let dy = start; dy <= end; dy++) {
    const y = cy + dy
    if (bounds && (y < 0 || y >= bounds.height)) continue
    for (let dx = start; dx <= end; dx++) {
      const x = cx + dx
      if (bounds && (x < 0 || x >= bounds.width)) continue
      out.push([x, y])
    }
  }
  return out
}

export function createStroke(char, brushSize = 1) {
  return { char, size: Math.max(1, Math.floor(Number(brushSize) || 1)), cells: new Map(), last: null }
}

/** Add the brushed line from the previous point to (x, y), clipped to the room. Returns new cells. */
export function extendStroke(stroke, size, x, y) {
  const from = stroke.last ?? [x, y]
  const brushSize = stroke.size ?? 1
  const start = -Math.floor((brushSize - 1) / 2)
  const end = start + brushSize - 1
  let added = 0
  for (const [cx, cy] of lineCells(from[0], from[1], x, y)) {
    for (let dy = start; dy <= end; dy++) {
      const j = cy + dy
      if (j < 0 || j >= size.height) continue
      for (let dx = start; dx <= end; dx++) {
        const i = cx + dx
        if (i < 0 || i >= size.width) continue
        const k = cellKey(i, j)
        if (!stroke.cells.has(k)) { stroke.cells.set(k, [i, j, stroke.char]); added++ }
      }
    }
  }
  stroke.last = [x, y]
  return added
}

export function footprint(e) {
  return {
    x: Number(e?.x) || 0,
    y: Number(e?.y) || 0,
    w: Math.max(1, Number(e?.w) || 1),
    h: Math.max(1, Number(e?.h) || 1),
  }
}

export function coversCell(e, x, y) {
  const f = footprint(e)
  return x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h
}

export function entitiesAt(map, x, y) {
  return (map?.entities ?? []).filter(e => coversCell(e, x, y))
}

export function decorAt(map, x, y) {
  return (map?.decor ?? []).filter(d => coversCell(d, x, y))
}

/** Mirrors the engine default: solid when it has art and no walk-on trigger. */
export function blocksWalking(e) {
  return e.solid ?? (!!e.asset && !e.touch)
}

/** Every `{ t: 'travel', to }` target anywhere inside a script tree. */
export function findTravel(node, out = []) {
  if (Array.isArray(node)) for (const value of node) findTravel(value, out)
  else if (node && typeof node === 'object') {
    if (node.t === 'travel' && node.to && typeof node.to.map === 'string') out.push(node.to)
    for (const value of Object.values(node)) findTravel(value, out)
  }
  return out
}

export function entityKind(e) {
  if (findTravel(e?.touch).length || (!e?.asset && findTravel(e).length)) return 'exit'
  if (e?.chest) return 'chest'
  if (!e?.asset) return 'trigger'
  if (/^(prop|chest)\./.test(e.asset)) return 'prop'
  return 'person'
}

/** Where other rooms and story scenes place the player in this room. */
export function arrivals(maps, story, roomId) {
  const out = []
  for (const [mapId, map] of Object.entries(maps ?? {})) {
    for (const e of map?.entities ?? []) {
      findTravel(e).forEach((to, i) => {
        if (to.map === roomId) out.push({ key: `${mapId}:${e.id}:${i}`, fromMap: mapId, fromId: e.id, x: to.x, y: to.y, dir: to.dir })
      })
    }
  }
  for (const [sceneId, scene] of Object.entries(story?.scenes ?? {})) {
    findTravel(scene).forEach((to, i) => {
      if (to.map === roomId) out.push({ key: `story:${sceneId}:${i}`, fromMap: null, fromId: sceneId, x: to.x, y: to.y, dir: to.dir })
    })
  }
  return out
}

/** Entities sharing one footprint, such as broken and repaired variants. */
export function groupByFootprint(entities) {
  const groups = new Map()
  for (const e of entities ?? []) {
    const f = footprint(e)
    const k = `${f.x},${f.y},${f.w},${f.h}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(e)
  }
  return [...groups.values()]
}

export function describeWhen(when) {
  if (!when || typeof when !== 'object') return 'Always'
  const parts = []
  if (when.flags?.length) parts.push(`after ${when.flags.join(', ')}`)
  if (when.notFlags?.length) parts.push(`until ${when.notFlags.join(', ')}`)
  for (const [k, v] of Object.entries(when)) if (k !== 'flags' && k !== 'notFlags') parts.push(`${k}: ${JSON.stringify(v)}`)
  return parts.join('; ') || 'Always'
}

function describeActions(e) {
  const parts = []
  if (e.use?.length) parts.push(`Tap (${e.use.length} ${e.use.length === 1 ? 'branch' : 'branches'})`)
  if (e.touch?.length) parts.push('Walk onto')
  if (e.chest) {
    const items = Object.entries(e.chest.items ?? {}).map(([id, n]) => (n > 1 ? `${id} ×${n}` : id))
    if (e.chest.gold) items.push(`${e.chest.gold} gold`)
    parts.push(`Chest: ${items.join(', ') || 'empty'}`)
  }
  return parts.join(' · ') || 'Nothing'
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// ---------------------------------------------------------------- art

let artPromise = null
let loadedArt = null

/** The game's own terrain and sprite drawing, with the cleared public sheets. */
function loadArt() {
  if (!artPromise) {
    artPromise = (async () => {
      const base = import.meta.env?.BASE_URL ?? '/'
      const [environment, characters] = await Promise.all([
        import('../../src/art/lotus/lotusEnvironment.ts'),
        import('../../src/art/lotus/characters.ts'),
      ])
      const images = await Promise.all(SHEETS.map(async name => {
        const image = new Image()
        image.src = `${base}lotus-${name}.png`
        await image.decode()
        return [name, image]
      }))
      loadedArt = {
        terrain: environment.terrain,
        drawDecor: environment.drawDecor,
        fixture: environment.fixture,
        drawSprite: characters.drawSprite,
        sprite: characters.sprite,
        sheets: Object.fromEntries(images),
      }
      return loadedArt
    })()
    artPromise.catch(() => { artPromise = null; loadedArt = null })
  }
  return artPromise
}

const ICONS = {
  brush: '<path d="M4 20l1.2-4.2L16 5l3 3L8.2 18.8z"/><path d="M14 7l3 3"/>',
  fill: '<path d="M4.5 12.5L11 6l7 7-6.5 6.5z"/><path d="M4.5 12.5h13.5"/><path d="M8 3l3 3"/><path d="M20.5 16.5s1.5 1.9 1.5 3a1.5 1.5 0 0 1-3 0c0-1.1 1.5-3 1.5-3z"/>',
  pick: '<path d="M14.5 4.5l5 5-2 2-5-5z"/><path d="M13 8l-8 8v3h3l8-8"/>',
  inspect: '<circle cx="10.5" cy="10.5" r="6"/><path d="M20 20l-5-5"/>',
  pan: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  grid: '<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9.33h16M4 14.66h16M9.33 4v16M14.66 4v16"/>',
  solid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12l8-8M4 20L20 4M12 20l8-8"/>',
  road: '<path d="M8.5 3L5 21M15.5 3L19 21M12 4v3M12 10.5v3M12 17v3"/>',
  objects: '<path d="M3.5 12V4h8l9 9-8 8z"/><circle cx="8" cy="8.5" r="1.6"/>',
  out: '<path d="M5 12h14"/>',
  in: '<path d="M12 5v14M5 12h14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  go: '<path d="M7 17L17 7M9 7h8v8"/>',
}

// ---------------------------------------------------------------- DOM helpers

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'text') el.textContent = v
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false) el.append(child)
  return el
}

function icon(name) {
  const span = h('span', { class: 'st-icon', 'aria-hidden': 'true' })
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`
  return span
}

function badges(info) {
  if (!info.known) return [h('span', { class: 'st-badge st-badge-warn', text: 'Not in legend' })]
  return [
    info.solid
      ? h('span', { class: 'st-badge st-badge-solid', title: 'Blocks walking', text: 'Solid' })
      : h('span', { class: 'st-badge st-badge-walk', title: 'Baba can walk here', text: 'Walkable' }),
    ...info.road ? [h('span', { class: 'st-badge st-badge-road', title: `Road: danger ×${info.rate}, preferred by tap-to-walk`, text: `Road ×${info.rate}` })] : [],
  ]
}

// ---------------------------------------------------------------- mount

export function mount(root, api, { objects = false, entityId } = {}) {
  const objectsMode = !!objects
  const state = {
    tool: objectsMode ? 'objects' : 'brush',
    paintTool: 'brush',
    brushSize: 1,
    char: null,
    zoom: 2,
    layers: { grid: true, solid: false, road: false, objects: true },
    hover: null,
    selection: null,
    stroke: null,
    roomId: undefined,
    roomSize: { width: 0, height: 0 },
    legendKey: '',
    needsFit: true,
    arrivals: [],
    groups: [],
    focus: null,
  }
  const theme = {
    ink: '#17333b', muted: '#4f6b72', line: '#dccdb2', paper: '#f7f0df', panel: '#fffdf7',
    accent: '#d9821f', accentInk: '#fffdf7', sea: '#0f6f7c',
  }
  let art = loadedArt
  let artFailed = false
  let destroyed = false
  let frame = 0
  let lay = null
  let spaceHeld = false
  let gesture = null
  let noteTimer = 0
  let shownTiles = []
  let unknownCells = []
  let tilesVersion = 0
  let fillCache = null
  let objectsPanel = null
  const pointers = new Map()
  const missingSprites = new Set()
  const swatchArt = new Map()
  const baseCanvas = document.createElement('canvas')
  const strokeCanvas = document.createElement('canvas')
  let strokePreviewKey = ''
  let baseDirty = true
  let hatch = null

  // ---------------------------------------------------------------- structure
  const toolButtons = new Map()
  const brushSizeButtons = new Map()
  const layerButtons = new Map()
  const toolGroup = h('div', { class: 'st-group', role: 'group', 'aria-label': 'Tools' },
    TOOLS.map(t => {
      const b = h('button', {
        type: 'button', class: 'st-btn st-tool', 'data-tiles-tool': t.id, 'aria-pressed': 'false',
        title: `${t.label} (${t.key})`, onclick: () => setTool(t.id),
      }, icon(t.id), h('span', { class: 'st-btn-text', text: t.label }))
      toolButtons.set(t.id, b)
      return b
    }))
  const brushGroup = h('div', { class: 'st-group st-brush-sizes', role: 'group', 'aria-label': 'Brush size', 'data-tiles-brush-sizes': '' },
    BRUSH_SIZES.map(n => {
      const b = h('button', {
        type: 'button', class: 'st-btn st-size-btn', 'data-tiles-brush-size': String(n), 'aria-pressed': String(n === state.brushSize),
        'aria-label': `${n}×${n} brush`, title: `${n}×${n} square brush ([ / ])`, onclick: () => setBrushSize(n, true),
        text: `${n}×${n}`,
      })
      brushSizeButtons.set(n, b)
      return b
    }))
  const currentArt = h('canvas', { class: 'st-current-art', width: 48, height: 48, 'aria-hidden': 'true' })
  const currentLabel = h('span', { class: 'st-current-label' })
  const current = h('div', { class: 'st-current', 'data-tiles-current': '', title: 'Tile you are painting with' }, currentArt, currentLabel)
  const layerGroup = h('div', { class: 'st-group', role: 'group', 'aria-label': 'Show on map' },
    LAYERS.map(l => {
      const b = h('button', {
        type: 'button', class: 'st-btn st-layer', 'data-tiles-layer': l.id, 'aria-pressed': 'false',
        title: `Show ${l.label.toLowerCase()} (${l.key})`, onclick: () => toggleLayer(l.id),
      }, icon(l.id), h('span', { class: 'st-btn-text', text: l.label }))
      layerButtons.set(l.id, b)
      return b
    }))
  const zoomLabel = h('output', { class: 'st-zoom-label', 'data-tiles-zoom-label': '', 'aria-live': 'polite' })
  const zoomGroup = h('div', { class: 'st-group st-zoom', role: 'group', 'aria-label': 'Zoom' },
    h('button', { type: 'button', class: 'st-btn st-icon-btn', 'data-tiles-zoom': 'out', title: 'Zoom out (−)', 'aria-label': 'Zoom out', onclick: () => zoomStep(-1) }, icon('out')),
    zoomLabel,
    h('button', { type: 'button', class: 'st-btn st-icon-btn', 'data-tiles-zoom': 'in', title: 'Zoom in (+)', 'aria-label': 'Zoom in', onclick: () => zoomStep(1) }, icon('in')),
    h('button', { type: 'button', class: 'st-btn', 'data-tiles-zoom': 'fit', title: 'Fit the room (0)', onclick: () => fit() }, icon('fit'), h('span', { class: 'st-btn-text', text: 'Fit' })))
  const toolbar = h('div', { class: 'st-toolbar', role: 'toolbar', 'aria-label': objectsMode ? 'Map view' : 'Tile painting' },
    ...(objectsMode ? [layerGroup, h('span', { class: 'st-spacer' }), zoomGroup]
      : [toolGroup, brushGroup, current, h('span', { class: 'st-spacer' }), layerGroup, zoomGroup]))

  const canvas = h('canvas', {
    class: 'st-canvas', 'data-tiles-canvas': '', tabindex: '0', role: 'application',
    'aria-label': objectsMode
      ? 'Room objects map. Arrow keys move the cursor, Enter selects or places an object.'
      : 'Room tiles. Arrow keys move the cursor, Enter uses the current tool.',
  })
  const content = h('div', { class: 'st-content' }, canvas)
  const scroller = h('div', { class: 'st-scroller', 'data-tiles-scroller': '' }, content)
  const empty = h('div', { class: 'st-empty', hidden: true },
    h('strong', { text: 'No room selected' }), h('span', { text: objectsMode ? 'Choose a room to edit objects.' : 'Choose a room to start painting.' }))
  const statusMain = h('div', { class: 'st-status-main' })
  const note = h('span', { class: 'st-note', role: 'status' })
  const statusSide = h('div', { class: 'st-status-side' }, note)
  const status = h('div', { class: 'st-status', 'data-tiles-status': '', 'aria-live': 'polite' }, statusMain, statusSide)
  const stage = h('div', { class: 'st-stage' }, scroller, empty)

  const swatchList = h('div', { class: 'st-swatches', role: 'radiogroup', 'aria-label': 'Tiles in this room' })
  const paletteCount = h('span', { class: 'st-count' })
  const palette = h('section', { class: 'st-section st-palette' },
    h('h3', { class: 'st-heading' }, 'Tiles ', paletteCount), swatchList)
  const inspector = h('div', { class: 'st-inspector', 'data-tiles-inspector': '' })
  const inspectorSection = h('section', { class: 'st-section' }, h('h3', { class: 'st-heading', text: 'Details' }), inspector)
  const objectCount = h('span', { class: 'st-count' })
  const objectList = h('div', { class: 'st-objects' })
  const objectsSection = h('details', { class: 'st-section st-details', open: true },
    h('summary', { class: 'st-heading' }, 'Objects & entrances ', objectCount), objectList)
  const side = objectsMode
    ? h('aside', { class: 'st-side st-objects-host', 'aria-label': 'Objects' })
    : h('aside', { class: 'st-side', 'aria-label': 'Tiles, details and objects' }, palette, inspectorSection, objectsSection)

  const el = h('div', {
    class: objectsMode ? 'ssa-tiles is-objects' : 'ssa-tiles',
    'data-tiles-root': '',
    'data-mode': objectsMode ? 'objects' : 'tiles',
  }, toolbar, h('div', { class: 'st-body' }, h('div', { class: 'st-main' }, stage, status), side))
  root.append(el)

  // ---------------------------------------------------------------- data access
  const data = () => api.get() ?? {}
  const room = () => {
    const d = data()
    return d.roomId != null && d.maps ? d.maps[d.roomId] ?? null : null
  }
  const roomId = () => data().roomId
  const activePalette = () => {
    if (typeof api.palette !== 'function') return null
    const chars = api.palette()
    return Array.isArray(chars) ? chars : null
  }
  const selectedEntityId = () => (objectsMode ? objectsPanel?.selection?.() ?? null : state.selection?.entityId ?? state.selection?.decorId ?? null)

  function readTheme() {
    const css = getComputedStyle(el)
    for (const [key, name] of [['ink', '--ink'], ['muted', '--muted'], ['line', '--line'], ['paper', '--paper'],
      ['panel', '--panel'], ['accent', '--accent'], ['accentInk', '--accent-ink']]) {
      const value = css.getPropertyValue(name).trim()
      if (value) theme[key] = value
    }
  }

  function flash(text) {
    note.textContent = text
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => { note.textContent = '' }, 3200)
  }

  function say(text) {
    flash(text)
    api.message(text)
  }

  // ---------------------------------------------------------------- base art (native resolution)
  const FLAT_OUTSIDE = { darkness: '#3a2c25', water: '#9cc9d8', grass: '#7dba5a', sand: '#ead8a2', floor: '#d8bd8c' }

  function drawFlat(ctx, view) {
    ctx.fillStyle = FLAT_OUTSIDE[view.outside] ?? (view.indoor ? '#3a2c25' : '#9cc9d8')
    ctx.fillRect(-PAD, -PAD, view.width * TILE + PAD * 2, view.height * TILE + PAD * 2)
    for (let y = 0; y < view.height; y++) {
      const row = view.tiles[y] ?? ''
      for (let x = 0; x < view.width; x++) {
        const char = row[x]
        const def = Object.hasOwn(view.legend, char) ? view.legend[char] : null
        ctx.fillStyle = def ? flatColor(def.asset) : '#e0479e'
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE)
        if (def?.solid) {
          ctx.fillStyle = 'rgba(30, 20, 10, .2)'
          ctx.fillRect(x * TILE, y * TILE + TILE - 3, TILE, 3)
        }
      }
    }
  }

  function renderTerrainCanvas(target, map, tiles, recordMissing) {
    const view = terrainView(map, tiles)
    const { width, height } = view
    target.width = Math.max(1, width * TILE + PAD * 2)
    target.height = Math.max(1, height * TILE + PAD * 2)
    const ctx = target.getContext('2d')
    const p = { canvas: target, ctx }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, target.width, target.height)
    ctx.setTransform(1, 0, 0, 1, PAD, PAD)
    let drewArt = false
    if (art) {
      try {
        ctx.save()
        art.terrain(view, art.sheets)(p, -PAD, -PAD, 0)
        drewArt = true
      } catch (error) {
        console.warn('Tiles: falling back to flat colours.', error)
      } finally {
        ctx.restore()
      }
    }
    ctx.globalAlpha = 1
    ctx.setTransform(1, 0, 0, 1, PAD, PAD)
    if (!drewArt) drawFlat(ctx, view)
    for (const group of state.groups) {
      const e = group.find(g => g.asset) ?? group[0]
      const f = footprint(e)
      const x = (f.x + f.w / 2) * TILE, y = (f.y + f.h) * TILE
      if (!e.asset) {
        if (drewArt && entityKind(e) === 'exit') {
          const turn = exitArrowTurn(e, { width, height })
          ctx.save()
          ctx.translate(x, y - f.h * TILE / 2)
          ctx.rotate(turn * Math.PI / 2)
          try { art.fixture(p, art.sheets.village, 'arrow', -8, -8) } catch { if (recordMissing) missingSprites.add(e.id) }
          ctx.restore()
        } else if (entityKind(e) === 'exit' && recordMissing) missingSprites.add(e.id)
        continue
      }
      if (!drewArt) { if (recordMissing) missingSprites.add(e.id); continue }
      try {
        art.sprite(e.asset)
        ctx.save()
        ctx.globalAlpha = 0.35
        art.fixture(p, art.sheets.village, 'shadow', x - 9, y - 5)
        ctx.restore()
        art.drawSprite(p, art.sheets, e.asset, x, y)
      } catch {
        if (recordMissing) missingSprites.add(e.id)
      }
    }
    return view
  }

  function buildBase() {
    baseDirty = false
    strokePreviewKey = ''
    tilesVersion++
    fillCache = null
    missingSprites.clear()
    unknownCells = []
    const map = room()
    if (!map) { shownTiles = []; baseCanvas.width = baseCanvas.height = 1; return }
    const view = renderTerrainCanvas(baseCanvas, map, map.tiles, true)
    const { width, height } = view
    shownTiles = view.tiles
    for (let y = 0; y < height; y++) {
      const row = shownTiles[y] ?? ''
      for (let x = 0; x < width; x++) {
        if (!Object.hasOwn(view.legend, row[x])) unknownCells.push([x, y])
      }
    }
  }

  function drawSwatch(target, map, char) {
    const ctx = target.getContext('2d')
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, target.width, target.height)
    const def = map?.legend?.[char]
    if (art && def) {
      try {
        const mini = swatchTerrainView(map, char)
        ctx.save()
        art.terrain(mini, art.sheets)({ canvas: target, ctx }, 0, 0, 0)
        return
      } catch { /* flat below */ } finally {
        ctx.restore()
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = def ? flatColor(def.asset) : '#e0479e'
    ctx.fillRect(0, 0, target.width, target.height)
    ctx.fillStyle = 'rgba(255, 255, 255, .85)'
    ctx.font = `700 20px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(char ?? '?', target.width / 2, target.height / 2 + 1)
  }

  function drawSwatches() {
    if (objectsMode) return
    const map = room()
    for (const [char, target] of swatchArt) drawSwatch(target, map, char)
    updateCurrent()
  }

  // ---------------------------------------------------------------- layout and view
  function layout() {
    const map = room()
    const { width, height } = map ? mapSize(map) : { width: 0, height: 0 }
    const cell = TILE * state.zoom
    const mw = width * cell, mh = height * cell
    const padPx = Math.min(PAD * state.zoom, 48)
    const mx = RULER_LEFT + 24 + padPx, my = RULER_TOP + 24 + padPx
    // Collapse canvas CSS box briefly so it never props scrollbars open when measuring scroller.
    canvas.style.width = '0px'
    canvas.style.height = '0px'
    const cw0 = scroller.clientWidth, ch0 = scroller.clientHeight
    content.style.width = `${Math.max(cw0, Math.ceil(mw + mx * 2))}px`
    content.style.height = `${Math.max(ch0, Math.ceil(mh + my * 2))}px`
    const cw = scroller.clientWidth, ch = scroller.clientHeight
    const contentW = Math.max(cw, Math.ceil(mw + mx * 2))
    const contentH = Math.max(ch, Math.ceil(mh + my * 2))
    content.style.width = `${contentW}px`
    content.style.height = `${contentH}px`
    const dpr = window.devicePixelRatio || 1
    canvas.style.width = `${cw}px`
    canvas.style.height = `${ch}px`
    const bw = Math.max(1, Math.round(cw * dpr)), bh = Math.max(1, Math.round(ch * dpr))
    if (canvas.width !== bw) canvas.width = bw
    if (canvas.height !== bh) canvas.height = bh
    lay = {
      cw, ch, dpr, width, height, cell, mw, mh, contentW, contentH,
      originX: Math.round(RULER_LEFT / 2 + (contentW - mw) / 2),
      originY: Math.round(RULER_TOP / 2 + (contentH - mh) / 2),
    }
    zoomLabel.textContent = `${Math.round(state.zoom * 100)}%`
  }

  const origin = () => ({ x: lay.originX - scroller.scrollLeft, y: lay.originY - scroller.scrollTop })

  function artAt(point) {
    const o = origin()
    return { x: (point.px - o.x) / state.zoom, y: (point.py - o.y) / state.zoom }
  }

  /** Zoom so that `art` (art pixels) sits under `screen` (canvas CSS pixels). */
  function placeArt(z, artPoint, screen) {
    state.zoom = clamp(z, MIN_ZOOM, MAX_ZOOM)
    layout()
    scroller.scrollLeft = lay.originX + artPoint.x * state.zoom - screen.px
    scroller.scrollTop = lay.originY + artPoint.y * state.zoom - screen.py
    requestRender()
  }

  function setZoom(z, anchor = { px: lay.cw / 2, py: lay.ch / 2 }) {
    if (!lay) return
    placeArt(z, artAt(anchor), anchor)
  }

  function zoomStep(direction) {
    const z = state.zoom
    const next = direction > 0 ? ZOOM_STEPS.find(s => s > z + 1e-6) ?? MAX_ZOOM : [...ZOOM_STEPS].reverse().find(s => s < z - 1e-6) ?? MIN_ZOOM
    setZoom(next)
  }

  function fit(schedule = true) {
    if (!lay) layout()
    if (!lay.cw || !lay.ch || !lay.width) return
    const availW = lay.cw - RULER_LEFT - 48, availH = lay.ch - RULER_TOP - 48
    const exact = Math.min(availW / (lay.width * TILE), availH / (lay.height * TILE))
    state.zoom = clamp([...ZOOM_STEPS].reverse().find(s => s <= exact) ?? exact, MIN_ZOOM, MAX_ZOOM)
    layout()
    scroller.scrollLeft = (lay.contentW - lay.cw) / 2
    scroller.scrollTop = (lay.contentH - lay.ch) / 2
    state.needsFit = false
    if (schedule) requestRender()
  }

  /** Scroll only if the cells are out of view. */
  function reveal(x, y, w = 1, h = 1) {
    if (!lay) return
    const o = origin()
    const left = o.x + x * lay.cell, top = o.y + y * lay.cell
    const right = left + w * lay.cell, bottom = top + h * lay.cell
    if (left >= RULER_LEFT && top >= RULER_TOP && right <= lay.cw && bottom <= lay.ch) return
    scroller.scrollLeft = lay.originX + (x + w / 2) * lay.cell - (lay.cw + RULER_LEFT) / 2
    scroller.scrollTop = lay.originY + (y + h / 2) * lay.cell - (lay.ch + RULER_TOP) / 2
    requestRender()
  }

  /** Center tile (x, y) in the visible viewport. */
  function focusCell(x, y) {
    if (destroyed) return
    if (!lay || !lay.cw || !lay.ch) layout()
    if (!lay || !lay.cw || !lay.ch) return
    scroller.scrollLeft = clamp(lay.originX + (x + 0.5) * lay.cell - (lay.cw + RULER_LEFT) / 2, 0, Math.max(0, lay.contentW - lay.cw))
    scroller.scrollTop = clamp(lay.originY + (y + 0.5) * lay.cell - (lay.ch + RULER_TOP) / 2, 0, Math.max(0, lay.contentH - lay.ch))
    requestRender()
  }

  function requestRender() {
    if (!frame && !destroyed) frame = requestAnimationFrame(render)
  }

  // ---------------------------------------------------------------- screen drawing
  function hatchPattern(ctx) {
    if (!hatch) {
      const c = document.createElement('canvas')
      c.width = c.height = 10
      const g = c.getContext('2d')
      g.fillStyle = 'rgba(176, 56, 40, .22)'
      g.fillRect(0, 0, 10, 10)
      g.strokeStyle = 'rgba(140, 32, 24, .62)'
      g.lineWidth = 1.6
      g.beginPath()
      g.moveTo(0, 10); g.lineTo(10, 0)
      g.moveTo(-5, 5); g.lineTo(5, -5)
      g.moveTo(5, 15); g.lineTo(15, 5)
      g.stroke()
      hatch = c
    }
    return ctx.createPattern(hatch, 'repeat')
  }

  function chip(ctx, x, y, text, color, strong) {
    ctx.font = `${strong ? 700 : 600} 11px ${FONT}`
    const w = Math.ceil(ctx.measureText(text).width) + 14, hgt = 18
    const top = Math.max(RULER_TOP + 2, y - hgt)
    x = clamp(x, RULER_LEFT + 2, Math.max(RULER_LEFT + 2, lay.cw - w - 2))
    ctx.fillStyle = strong ? theme.accent : 'rgba(255, 253, 247, .95)'
    ctx.beginPath()
    ctx.roundRect(x, top, w, hgt, 5)
    ctx.fill()
    ctx.fillStyle = color
    ctx.fillRect(x, top + 3, 3, hgt - 6)
    ctx.fillStyle = strong ? theme.accentInk : theme.ink
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, x + 8, top + hgt / 2 + 0.5)
  }

  function render() {
    frame = 0
    if (destroyed) return
    const map = room()
    const size = map ? mapSize(map) : { width: 0, height: 0 }
    const cwNow = scroller.clientWidth, chNow = scroller.clientHeight
    const dpr = window.devicePixelRatio || 1
    if (!lay || lay.cw !== cwNow || lay.ch !== chNow || lay.dpr !== dpr || lay.width !== size.width || lay.height !== size.height) {
      layout()
      if (state.needsFit && lay.cw > 0 && lay.ch > 0 && lay.width > 0) fit(false)
    }
    if (!lay || !lay.cw || !lay.ch) return
    if (baseDirty) buildBase()
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = false
    const { cw, ch, cell, mw, mh, width, height } = lay
    ctx.fillStyle = theme.paper
    ctx.fillRect(0, 0, cw, ch)
    if (!map) return
    const o = origin()
    const ox = Math.round(o.x), oy = Math.round(o.y), z = state.zoom
    canvas.dataset.originX = String(ox)
    canvas.dataset.originY = String(oy)
    canvas.dataset.cell = String(cell)
    canvas.dataset.zoom = String(z)

    ctx.save()
    ctx.shadowColor = 'rgba(23, 51, 59, .28)'
    ctx.shadowBlur = 26
    ctx.shadowOffsetY = 8
    ctx.fillStyle = theme.ink
    ctx.fillRect(ox, oy, mw, mh)
    ctx.restore()
    const stroke = state.stroke
    const liveBorders = !!(stroke && stroke.cells.size && art && width * height <= LIVE_BORDER_MAX_TILES)
    let sourceCanvas = baseCanvas
    if (liveBorders) {
      const key = `${tilesVersion}|${stroke.char}|${stroke.cells.size}`
      if (strokePreviewKey !== key) {
        renderTerrainCanvas(strokeCanvas, map, previewTiles(map.tiles, stroke.cells.values()), false)
        strokePreviewKey = key
      }
      sourceCanvas = strokeCanvas
    }
    ctx.drawImage(sourceCanvas, ox - PAD * z, oy - PAD * z, sourceCanvas.width * z, sourceCanvas.height * z)
    const pz = PAD * z
    ctx.fillStyle = 'rgba(247, 240, 223, .6)'
    ctx.fillRect(ox - pz, oy - pz, mw + 2 * pz, pz)
    ctx.fillRect(ox - pz, oy + mh, mw + 2 * pz, pz)
    ctx.fillRect(ox - pz, oy, pz, mh)
    ctx.fillRect(ox + mw, oy, pz, mh)

    const x0 = Math.max(0, Math.floor((RULER_LEFT - ox) / cell)), x1 = Math.min(width, Math.ceil((cw - ox) / cell))
    const y0 = Math.max(0, Math.floor((RULER_TOP - oy) / cell)), y1 = Math.min(height, Math.ceil((ch - oy) / cell))

    ctx.save()
    ctx.beginPath()
    ctx.rect(ox, oy, mw, mh)
    ctx.clip()

    // Large rooms (>2500 tiles) stamp swatch tiles directly during drag so 128×128 stays quick.
    if (stroke && stroke.cells.size && !liveBorders) {
      const swatch = swatchArt.get(stroke.char)
      const fallback = flatColor(map.legend?.[stroke.char]?.asset)
      const visibleCount = Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
      const paintCell = (x, y) => {
        const sx = ox + x * cell, sy = oy + y * cell
        if (swatch) ctx.drawImage(swatch, 16, 16, 16, 16, sx, sy, cell, cell)
        else { ctx.fillStyle = fallback; ctx.fillRect(sx, sy, cell, cell) }
      }
      if (stroke.cells.size <= visibleCount) {
        for (const [x, y] of stroke.cells.values()) {
          if (x >= x0 && x < x1 && y >= y0 && y < y1) paintCell(x, y)
        }
      } else {
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            if (stroke.cells.has(cellKey(x, y))) paintCell(x, y)
          }
        }
      }
    }

    if (unknownCells.length) {
      ctx.strokeStyle = '#c0267a'
      ctx.lineWidth = 2
      for (const [x, y] of unknownCells) {
        if (x < x0 || x >= x1 || y < y0 || y >= y1) continue
        if (stroke?.cells.has(cellKey(x, y))) continue
        ctx.strokeRect(ox + x * cell + 2, oy + y * cell + 2, cell - 4, cell - 4)
      }
    }

    if (state.layers.solid || state.layers.road) {
      const infos = new Map()
      const infoOf = char => {
        if (!infos.has(char)) infos.set(char, tileInfo(map, char))
        return infos.get(char)
      }
      const pattern = state.layers.solid ? hatchPattern(ctx) : null
      for (let y = y0; y < y1; y++) {
        const row = shownTiles[y] ?? ''
        for (let x = x0; x < x1; x++) {
          const char = stroke?.cells.get(cellKey(x, y))?.[2] ?? row[x]
          const info = infoOf(char)
          const sx = ox + x * cell, sy = oy + y * cell
          if (pattern && info.solid) {
            ctx.fillStyle = pattern
            ctx.fillRect(sx, sy, cell, cell)
          }
          if (state.layers.road && info.road) {
            ctx.fillStyle = 'rgba(240, 166, 40, .36)'
            ctx.fillRect(sx, sy, cell, cell)
            if (cell >= 14) {
              const r = Math.max(2, cell * 0.1)
              ctx.fillStyle = 'rgba(150, 84, 8, .85)'
              ctx.beginPath()
              ctx.moveTo(sx + cell / 2, sy + cell / 2 - r)
              ctx.lineTo(sx + cell / 2 + r, sy + cell / 2)
              ctx.lineTo(sx + cell / 2, sy + cell / 2 + r)
              ctx.lineTo(sx + cell / 2 - r, sy + cell / 2)
              ctx.fill()
            }
          }
        }
      }
    }

    const hover = state.hover
    const inside = hover && hover.x >= 0 && hover.y >= 0 && hover.x < width && hover.y < height
    if (!objectsMode && state.tool === 'fill' && inside && !gesture) {
      const key = `${hover.x},${hover.y},${tilesVersion}`
      if (fillCache?.key !== key) fillCache = { key, cells: floodCells(shownTiles, hover.x, hover.y) }
      ctx.fillStyle = 'rgba(217, 130, 31, .3)'
      for (const [x, y] of fillCache.cells) {
        if (x >= x0 && x < x1 && y >= y0 && y < y1) ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell)
      }
    }
    if (state.layers.grid && cell >= 6) {
      const minor = new Path2D(), major = new Path2D()
      for (let x = x0; x <= x1; x++) {
        const path = x % 5 === 0 ? major : minor
        const sx = Math.round(ox + x * cell) + 0.5
        path.moveTo(sx, oy + y0 * cell)
        path.lineTo(sx, oy + y1 * cell)
      }
      for (let y = y0; y <= y1; y++) {
        const path = y % 5 === 0 ? major : minor
        const sy = Math.round(oy + y * cell) + 0.5
        path.moveTo(ox + x0 * cell, sy)
        path.lineTo(ox + x1 * cell, sy)
      }
      ctx.lineWidth = 1
      ctx.strokeStyle = 'rgba(16, 40, 44, .2)'
      ctx.stroke(minor)
      ctx.strokeStyle = 'rgba(16, 40, 44, .42)'
      ctx.stroke(major)
    }
    ctx.restore()

    ctx.strokeStyle = theme.ink
    ctx.lineWidth = 1.5
    ctx.strokeRect(ox - 0.75, oy - 0.75, mw + 1.5, mh + 1.5)

    const hoverIds = new Set(inside ? entitiesAt(map, hover.x, hover.y).map(e => e.id) : [])
    const hoverDecorIds = new Set(inside ? decorAt(map, hover.x, hover.y).map(d => d.id) : [])
    const activeEntityId = selectedEntityId()
    if (state.layers.objects || (objectsMode && activeEntityId)) {
      const labels = []
      for (const d of map.decor ?? []) {
        const selected = !!activeEntityId && d.id === activeEntityId
        if (!state.layers.objects && !selected) continue
        const f = footprint(d)
        const color = KINDS.decor.color
        const rx = ox + f.x * cell, ry = oy + f.y * cell, rw = f.w * cell, rh = f.h * cell
        const hovered = hoverDecorIds.has(d.id)
        if (selected) {
          ctx.setLineDash([])
          ctx.lineWidth = 5
          ctx.strokeStyle = 'rgba(255, 253, 247, .95)'
          ctx.beginPath()
          ctx.roundRect(rx + 1, ry + 1, rw - 2, rh - 2, Math.min(6, cell / 5))
          ctx.stroke()
        }
        ctx.setLineDash(selected ? [] : [4, 3])
        ctx.lineWidth = selected ? 3 : hovered ? 2.5 : 1.5
        ctx.strokeStyle = selected ? theme.accent : color
        ctx.beginPath()
        ctx.roundRect(rx + 1, ry + 1, rw - 2, rh - 2, Math.min(6, cell / 5))
        ctx.stroke()
        ctx.setLineDash([])
        if (selected || hovered) {
          const text = decorArt[d.asset]?.label ?? d.id
          labels[hovered ? 'unshift' : 'push']([rx, ry - 3, text, color, selected])
        }
      }
      for (const group of state.groups) {
        const selected = !!activeEntityId && group.some(g => g.id === activeEntityId)
        if (!state.layers.objects && !selected) continue
        const e = (selected ? group.find(g => g.id === activeEntityId) : null) ?? group.find(g => g.asset) ?? group[0]
        const f = footprint(e)
        const kind = entityKind(e)
        const color = KINDS[kind].color
        const rx = ox + f.x * cell, ry = oy + f.y * cell, rw = f.w * cell, rh = f.h * cell
        const hovered = group.some(g => hoverIds.has(g.id))
        if (state.layers.objects && missingSprites.has(e.id)) {
          ctx.fillStyle = color
          ctx.globalAlpha = 0.55
          ctx.beginPath()
          ctx.roundRect(rx + 2, ry + 2, rw - 4, rh - 4, Math.min(8, cell / 4))
          ctx.fill()
          ctx.globalAlpha = 1
          if (cell >= 12) {
            ctx.fillStyle = '#fffdf7'
            ctx.font = `700 ${Math.round(clamp(cell * 0.45, 9, 18))}px ${FONT}`
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            const glyph = kind === 'exit' ? ARROW_GLYPHS[exitArrowDir(e, { width, height })] : KINDS[kind].label[0]
            ctx.fillText(glyph, rx + rw / 2, ry + rh / 2 + 1)
          }
        }
        if (selected) {
          ctx.setLineDash([])
          ctx.lineWidth = 5
          ctx.strokeStyle = 'rgba(255, 253, 247, .95)'
          ctx.beginPath()
          ctx.roundRect(rx + 1, ry + 1, rw - 2, rh - 2, Math.min(6, cell / 5))
          ctx.stroke()
        }
        ctx.setLineDash(kind === 'exit' || kind === 'trigger' ? [6, 4] : [])
        ctx.lineWidth = selected ? 3 : hovered ? 2.5 : 1.5
        ctx.strokeStyle = selected ? theme.accent : color
        ctx.beginPath()
        ctx.roundRect(rx + 1, ry + 1, rw - 2, rh - 2, Math.min(6, cell / 5))
        ctx.stroke()
        ctx.setLineDash([])
        if (selected || hovered) {
          const text = group.length > 1 ? `${e.id} +${group.length - 1}` : e.id
          labels[hovered ? 'unshift' : 'push']([rx, ry - 3, text, color, selected])
        }
      }
      if (state.layers.objects) {
        for (const a of state.arrivals) {
          if (typeof a.x !== 'number' || typeof a.y !== 'number') continue
          const cx = ox + (a.x + 0.5) * cell, cy = oy + (a.y + 0.5) * cell
          const r = Math.max(5, cell * 0.26)
          const selected = !objectsMode && state.selection?.arrivalKey === a.key
          ctx.beginPath()
          ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy)
          ctx.closePath()
          ctx.fillStyle = 'rgba(255, 242, 214, .92)'
          ctx.fill()
          ctx.lineWidth = selected ? 3 : 2
          ctx.strokeStyle = theme.accent
          ctx.stroke()
          const turn = { up: 0, right: 1, down: 2, left: 3 }[a.dir]
          if (turn !== undefined && r >= 7) {
            ctx.save()
            ctx.translate(cx, cy)
            ctx.rotate(turn * Math.PI / 2)
            ctx.fillStyle = KINDS.exit.color
            ctx.beginPath()
            ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 0.4, r * 0.2); ctx.lineTo(-r * 0.4, r * 0.2)
            ctx.fill()
            ctx.restore()
          }
          if (selected || (inside && hover.x === a.x && hover.y === a.y)) {
            labels.push([cx + r + 2, cy + 9, `from ${a.fromId}`, KINDS.exit.color, selected])
          }
        }
      }
      // One ID at a time, the one under the pointer first, so names never overlap.
      if (labels.length) chip(ctx, ...labels[0])
    }

    const sel = !objectsMode ? state.selection : null
    if (sel && !sel.entityId && !sel.decorId && !sel.arrivalKey) {
      ctx.setLineDash([5, 3])
      ctx.lineWidth = 2.5
      ctx.strokeStyle = theme.accent
      ctx.strokeRect(ox + sel.x * cell + 1, oy + sel.y * cell + 1, cell - 2, cell - 2)
      ctx.setLineDash([])
    }

    if (hover && gesture?.type !== 'pan' && gesture?.type !== 'pinch' && state.tool !== 'pan' && !spaceHeld) {
      if (objectsMode) {
        if (inside) {
          const target = objectsPanel?.target?.()
          const tw = Math.max(1, target?.w ?? 1), th = Math.max(1, target?.h ?? 1)
          const sx = ox + hover.x * cell, sy = oy + hover.y * cell
          const sw = tw * cell, sh = th * cell
          if (target?.asset && art) {
            try {
              ctx.save()
              try {
                ctx.globalAlpha = 0.65
                ctx.translate(ox, oy)
                ctx.scale(z, z)
                if (target.decor) {
                  art.drawDecor({ canvas, ctx }, art.sheets, { asset: target.asset, x: hover.x, y: hover.y, w: tw, h: th })
                } else {
                  art.sprite(target.asset)
                  art.drawSprite({ canvas, ctx }, art.sheets, target.asset, (hover.x + tw / 2) * TILE, (hover.y + th) * TILE)
                }
              } finally {
                ctx.restore()
              }
            } catch { /* fallback to box */ }
          }
          ctx.lineWidth = 3
          ctx.strokeStyle = 'rgba(255, 253, 247, .95)'
          ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2)
          ctx.lineWidth = 2
          ctx.strokeStyle = theme.accent
          ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2)
        }
      } else if (state.tool === 'brush') {
        const cells = brushCells(hover.x, hover.y, state.brushSize, { width, height })
        if (cells.length) {
          let minX = width, minY = height, maxX = -1, maxY = -1
          for (const [bx, by] of cells) {
            if (bx < minX) minX = bx
            if (by < minY) minY = by
            if (bx > maxX) maxX = bx
            if (by > maxY) maxY = by
          }
          const ghost = swatchArt.get(state.char)
          if (ghost && !gesture && !(state.brushSize === 1 && state.layers.objects && hoverIds.size)) {
            ctx.globalAlpha = 0.72
            for (const [bx, by] of cells) {
              ctx.drawImage(ghost, 16, 16, 16, 16, ox + bx * cell, oy + by * cell, cell, cell)
            }
            ctx.globalAlpha = 1
          }
          const rx = ox + minX * cell, ry = oy + minY * cell
          const rw = (maxX - minX + 1) * cell, rh = (maxY - minY + 1) * cell
          ctx.lineWidth = 3
          ctx.strokeStyle = 'rgba(255, 253, 247, .95)'
          ctx.strokeRect(rx - 1, ry - 1, rw + 2, rh + 2)
          ctx.lineWidth = 2
          ctx.strokeStyle = theme.accent
          ctx.strokeRect(rx - 1, ry - 1, rw + 2, rh + 2)
        }
      } else if (inside) {
        const sx = ox + hover.x * cell, sy = oy + hover.y * cell
        ctx.lineWidth = 3
        ctx.strokeStyle = 'rgba(255, 253, 247, .95)'
        ctx.strokeRect(sx - 1, sy - 1, cell + 2, cell + 2)
        ctx.lineWidth = 2
        ctx.strokeStyle = theme.accent
        ctx.strokeRect(sx - 1, sy - 1, cell + 2, cell + 2)
      }
    }

    drawRulers(ctx, ox, oy, inside ? hover : null)
  }

  function drawRulers(ctx, ox, oy, hover) {
    const { cw, ch, cell, width, height } = lay
    ctx.fillStyle = theme.panel
    ctx.fillRect(0, 0, cw, RULER_TOP)
    ctx.fillRect(0, 0, RULER_LEFT, ch)
    ctx.fillStyle = theme.line
    ctx.fillRect(0, RULER_TOP - 1, cw, 1)
    ctx.fillRect(RULER_LEFT - 1, 0, 1, ch)
    const step = cell >= 24 ? 1 : cell >= 12 ? 2 : cell >= 6 ? 5 : cell >= 3 ? 10 : 20
    ctx.font = `650 10px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const mark = (cx, cy, text, active, w) => {
      if (active) {
        ctx.fillStyle = theme.accent
        ctx.beginPath()
        ctx.roundRect(cx - w / 2, cy - 8, w, 16, 8)
        ctx.fill()
        ctx.fillStyle = theme.accentInk
      } else ctx.fillStyle = theme.muted
      ctx.fillText(text, cx, cy + 0.5)
    }
    for (let x = Math.max(0, Math.floor((RULER_LEFT - ox) / cell)); x < Math.min(width, Math.ceil((cw - ox) / cell)); x++) {
      const cx = ox + (x + 0.5) * cell
      const active = hover?.x === x
      if (cx < RULER_LEFT + 6 || (!active && x % step)) continue
      if (cell >= 8 && !active) { ctx.fillStyle = theme.line; ctx.fillRect(Math.round(ox + x * cell), RULER_TOP - 5, 1, 4) }
      mark(cx, RULER_TOP / 2, String(x), active, Math.max(20, String(x).length * 7 + 8))
    }
    for (let y = Math.max(0, Math.floor((RULER_TOP - oy) / cell)); y < Math.min(height, Math.ceil((ch - oy) / cell)); y++) {
      const cy = oy + (y + 0.5) * cell
      const active = hover?.y === y
      if (cy < RULER_TOP + 6 || (!active && y % step)) continue
      mark(RULER_LEFT / 2, cy, String(y), active, RULER_LEFT - 6)
    }
    ctx.fillStyle = theme.panel
    ctx.fillRect(0, 0, RULER_LEFT - 1, RULER_TOP - 1)
    ctx.fillStyle = theme.muted
    ctx.font = `700 9px ${FONT}`
    ctx.fillText('x·y', RULER_LEFT / 2, RULER_TOP / 2 + 0.5)
  }

  // ---------------------------------------------------------------- panels
  function updateCurrent() {
    if (objectsMode) return
    const map = room()
    const info = tileInfo(map, state.char)
    const ctx = currentArt.getContext('2d')
    ctx.clearRect(0, 0, 48, 48)
    const source = swatchArt.get(state.char)
    if (source) { ctx.imageSmoothingEnabled = false; ctx.drawImage(source, 0, 0) }
    else if (state.char != null && map?.legend && Object.hasOwn(map.legend, state.char)) drawSwatch(currentArt, map, state.char)
    currentLabel.replaceChildren(
      h('span', { class: 'st-current-name', text: state.char == null ? 'No tile' : info.label }),
      ...state.char == null ? [] : [h('kbd', { class: 'st-key', text: state.char })])
    current.title = state.char == null ? 'No tile selected' : `Painting with ${info.label} (${state.char})`
    for (const b of swatchList.querySelectorAll('[data-tiles-swatch]')) {
      const on = b.dataset.tilesSwatch === state.char
      b.setAttribute('aria-checked', String(on))
      b.tabIndex = on ? 0 : -1
    }
  }

  function renderPalette() {
    if (objectsMode) return
    const map = room()
    swatchArt.clear()
    const entries = map ? legendEntries(map, activePalette()) : []
    if (!entries.some(e => e.char === state.char)) {
      state.char = [...entries].sort((a, b) => b.count - a.count)[0]?.char ?? null
    }
    swatchList.replaceChildren(...entries.map((entry, i) => {
      const thumb = h('canvas', { class: 'st-swatch-art', width: 48, height: 48, 'aria-hidden': 'true' })
      swatchArt.set(entry.char, thumb)
      return h('button', {
        type: 'button', role: 'radio', class: 'st-swatch', 'data-tiles-swatch': entry.char,
        'aria-checked': 'false', title: `${entry.label} (${entry.char})${i < 9 ? ` · key ${i + 1}` : ''}`,
        onclick: () => selectChar(entry.char, true),
      },
      thumb,
      h('span', { class: 'st-swatch-text' },
        h('span', { class: 'st-swatch-name' }, h('span', { text: entry.label }), h('kbd', { class: 'st-key', text: entry.char })),
        h('span', { class: 'st-swatch-meta' }, badges(entry), h('span', { class: 'st-swatch-count', 'data-count': '', text: `×${entry.count}` }))),
      i < 9 ? h('span', { class: 'st-swatch-num', 'aria-hidden': 'true', text: String(i + 1) }) : null)
    }))
    paletteCount.textContent = entries.length ? String(entries.length) : ''
    if (!entries.length) swatchList.append(h('p', { class: 'st-muted', text: map ? 'This room has no legend yet.' : 'No room selected.' }))
    drawSwatches()
  }

  function updateCounts() {
    if (objectsMode) return
    const map = room()
    if (!map) return
    const counts = new Map(legendEntries(map, activePalette()).map(e => [e.char, e.count]))
    for (const b of swatchList.querySelectorAll('[data-tiles-swatch]')) {
      const span = b.querySelector('[data-count]')
      if (span) span.textContent = `×${counts.get(b.dataset.tilesSwatch) ?? 0}`
    }
  }

  function swatchKeys(event) {
    const buttons = [...swatchList.querySelectorAll('[data-tiles-swatch]')]
    const i = buttons.indexOf(event.target.closest?.('[data-tiles-swatch]'))
    if (i < 0) return
    const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    if (!delta) return
    event.preventDefault()
    event.stopPropagation()
    const next = buttons[(i + delta + buttons.length) % buttons.length]
    selectChar(next.dataset.tilesSwatch, true)
    next.focus()
  }

  function goButton(label, target, focus) {
    return h('button', {
      type: 'button', class: 'st-btn st-link', 'data-tiles-go': target,
      onclick: () => { state.focus = focus; api.selectRoom(target) },
    }, h('span', { text: label }), icon('go'))
  }

  function keyLegend() {
    const row = (swatch, text) => h('li', {}, h('span', { class: `st-key-swatch ${swatch}`, 'aria-hidden': 'true' }), h('span', { text }))
    return h('div', { class: 'st-legend-key' },
      h('p', { class: 'st-muted', text: 'Use Inspect and tap the map to see a tile, object or entrance here.' }),
      h('ul', { class: 'st-key-list' },
        row('is-solid', 'Hatched: solid, blocks walking'),
        row('is-road', 'Amber: road, lower danger, preferred route'),
        row('is-exit', 'Dashed: entrance or exit'),
        row('is-object', 'Solid outline: character or object'),
        row('is-arrival', 'Diamond: where a door or scene arrives'),
        row('is-unknown', 'Pink box: letter missing from the legend')))
  }

  function entityCard(e) {
    const kind = entityKind(e)
    const f = footprint(e)
    const maps = data().maps ?? {}
    const rows = [
      ['Name', e.name ?? '—'],
      ['Art', e.asset ?? 'None (invisible)'],
      ['Position', `${f.x}, ${f.y}${f.w > 1 || f.h > 1 ? ` · ${f.w}×${f.h} tiles` : ''}`],
      ['Blocks', blocksWalking(e) ? 'Yes' : 'No'],
      ['Shown', describeWhen(e.when)],
      ['Does', describeActions(e)],
    ]
    return h('div', { class: 'st-card', 'data-tiles-entity-card': e.id },
      h('div', { class: 'st-card-head' },
        h('span', { class: `st-kind st-kind-${kind}`, text: KINDS[kind].label }),
        h('code', { class: 'st-id', text: e.id })),
      h('dl', { class: 'st-facts' }, rows.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
      typeof api.showObjects === 'function'
        ? h('button', { type: 'button', class: 'st-btn st-edit-object', 'data-tiles-edit-object': e.id, onclick: () => api.showObjects(e.id) },
            h('span', { text: 'Edit object' }), icon('go'))
        : null,
      findTravel(e).map(to => goButton(`To ${maps[to.map]?.name ?? to.map} · ${to.x}, ${to.y}`, to.map, { x: to.x, y: to.y })))
  }

  function decorCard(d) {
    const f = footprint(d)
    const art = Object.hasOwn(decorArt, d.asset) ? decorArt[d.asset] : null
    const rows = [
      ['Name', art?.label ?? d.id],
      ['Art', d.asset ?? 'None'],
      ['Position', `${f.x}, ${f.y} · ${f.w}×${f.h} tiles`],
      ['Type', art ? (art.flat ? 'Walkable (flat)' : 'Standing (needs solid ground under it)') : 'Unknown'],
    ]
    return h('div', { class: 'st-card', 'data-tiles-decor-card': d.id },
      h('div', { class: 'st-card-head' },
        h('span', { class: 'st-kind st-kind-decor', text: KINDS.decor.label }),
        h('code', { class: 'st-id', text: d.id })),
      h('dl', { class: 'st-facts' }, rows.map(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
      typeof api.showObjects === 'function'
        ? h('button', { type: 'button', class: 'st-btn st-edit-object', 'data-tiles-edit-decor': d.id, onclick: () => api.showObjects(d.id) },
            h('span', { text: 'Edit decoration' }), icon('go'))
        : null)
  }

  function arrivalCard(a) {
    const maps = data().maps ?? {}
    const from = a.fromMap ? `${maps[a.fromMap]?.name ?? a.fromMap}` : 'Story scene'
    const source = a.fromMap ? (maps[a.fromMap]?.entities ?? []).find(e => e.id === a.fromId) : null
    return h('div', { class: 'st-card', 'data-tiles-arrival-card': a.key },
      h('div', { class: 'st-card-head' }, h('span', { class: 'st-kind st-kind-arrival', text: 'Arrival' }), h('code', { class: 'st-id', text: a.fromId })),
      h('dl', { class: 'st-facts' },
        h('dt', { text: 'From' }), h('dd', { text: from }),
        h('dt', { text: 'Lands' }), h('dd', { text: `${a.x}, ${a.y}${a.dir ? ` facing ${a.dir}` : ''}` })),
      a.fromMap ? goButton(`Open ${from}`, a.fromMap, source ? { ...footprint(source), entityId: source.id } : null) : null)
  }

  function renderInspector() {
    if (objectsMode) return
    const map = room()
    inspector.replaceChildren()
    if (!map) return
    const sel = state.selection
    if (!sel) { inspector.append(keyLegend()); return }
    const char = map.tiles[sel.y]?.[sel.x]
    const info = tileInfo(map, char)
    const mini = h('canvas', { class: 'st-swatch-art st-mini', width: 48, height: 48, 'aria-hidden': 'true' })
    const source = swatchArt.get(char)
    if (source) { const c = mini.getContext('2d'); c.imageSmoothingEnabled = false; c.drawImage(source, 0, 0) }
    else if (info.known) drawSwatch(mini, map, char)
    inspector.append(h('div', { class: 'st-card st-cell-card', 'data-tiles-cell-card': `${sel.x},${sel.y}` },
      h('div', { class: 'st-card-head' }, mini,
        h('span', { class: 'st-cell-title' },
          h('strong', {}, info.label, ' ', h('kbd', { class: 'st-key', text: char ?? '?' })),
          h('span', { class: 'st-muted', text: `Column ${sel.x}, row ${sel.y}` }))),
      h('div', { class: 'st-badges' }, badges(info)),
      info.known && char !== state.char
        ? h('button', { type: 'button', class: 'st-btn', 'data-tiles-use-tile': char, onclick: () => selectChar(char, true) }, icon('brush'), h('span', { text: 'Paint with this' }))
        : null))
    const here = entitiesAt(map, sel.x, sel.y)
    const decors = decorAt(map, sel.x, sel.y)
    const arr = state.arrivals.filter(a => a.x === sel.x && a.y === sel.y)
    if (here.length + decors.length + arr.length > 1) {
      inspector.append(h('div', { class: 'st-chips', role: 'group', 'aria-label': 'Also here' },
        here.map(e => h('button', {
          type: 'button', class: 'st-chip', 'aria-pressed': String(e.id === sel.entityId), 'data-tiles-pick-entity': e.id,
          onclick: () => selectEntity(e, false), text: e.id,
        })),
        decors.map(d => h('button', {
          type: 'button', class: 'st-chip', 'aria-pressed': String(d.id === sel.decorId), 'data-tiles-pick-decor': d.id,
          onclick: () => selectDecor(d, false), text: decorArt[d.asset]?.label ?? d.id,
        })),
        arr.map(a => h('button', {
          type: 'button', class: 'st-chip', 'aria-pressed': String(a.key === sel.arrivalKey),
          onclick: () => selectArrival(a, false), text: `from ${a.fromId}`,
        }))))
    }
    const entity = here.find(e => e.id === sel.entityId)
    if (entity) inspector.append(entityCard(entity))
    const decor = decors.find(d => d.id === sel.decorId)
    if (decor) inspector.append(decorCard(decor))
    const arrival = arr.find(a => a.key === sel.arrivalKey)
    if (arrival) inspector.append(arrivalCard(arrival))
  }

  function renderObjects() {
    if (objectsMode) return
    const map = room()
    objectList.replaceChildren()
    if (!map) { objectCount.textContent = ''; return }
    const entities = map.entities ?? []
    const decor = map.decor ?? []
    objectCount.textContent = String(entities.length + decor.length + state.arrivals.length)
    const row = (e) => {
      const kind = entityKind(e)
      const f = footprint(e)
      return h('li', {}, h('button', {
        type: 'button', class: 'st-object', 'data-tiles-entity': e.id,
        'aria-current': String(state.selection?.entityId === e.id), onclick: () => selectEntity(e, true),
      },
      h('span', { class: `st-dot st-kind-${kind}`, title: KINDS[kind].label }),
      h('span', { class: 'st-object-text' }, h('code', { text: e.id }), e.name ? h('span', { class: 'st-muted', text: e.name }) : null),
      h('span', { class: 'st-object-pos', text: `${f.x},${f.y}` })))
    }
    const section = (title, items) => items.length ? [h('h4', { class: 'st-subheading', text: title }), h('ul', { class: 'st-object-list' }, items)] : []
    const exits = entities.filter(e => entityKind(e) === 'exit')
    const others = entities.filter(e => entityKind(e) !== 'exit')
    objectList.append(
      ...section('Entrances', exits.map(row)),
      ...section('Characters & objects', others.map(row)),
      ...section('Decorations', decor.map(d => {
        const f = footprint(d)
        const label = decorArt[d.asset]?.label ?? d.id
        return h('li', {}, h('button', {
          type: 'button', class: 'st-object', 'data-tiles-decor': d.id,
          'aria-current': String(state.selection?.decorId === d.id), onclick: () => selectDecor(d, true),
        },
        h('span', { class: 'st-dot st-kind-decor', title: KINDS.decor.label }),
        h('span', { class: 'st-object-text' }, h('code', { text: d.id }), h('span', { class: 'st-muted', text: label })),
        h('span', { class: 'st-object-pos', text: `${f.x},${f.y}` })))
      })),
      ...section('Arrivals', state.arrivals.map(a => h('li', {}, h('button', {
        type: 'button', class: 'st-object', 'data-tiles-arrival': a.key,
        'aria-current': String(state.selection?.arrivalKey === a.key), onclick: () => selectArrival(a, true),
      },
      h('span', { class: 'st-dot st-kind-arrival' }),
      h('span', { class: 'st-object-text' }, h('code', { text: a.fromId }), h('span', { class: 'st-muted', text: a.fromMap ? `from ${data().maps?.[a.fromMap]?.name ?? a.fromMap}` : 'story scene' })),
      h('span', { class: 'st-object-pos', text: `${a.x},${a.y}` }))))))
    if (!entities.length && !decor.length && !state.arrivals.length) objectList.append(h('p', { class: 'st-muted', text: 'Nothing placed in this room.' }))
  }

  function markObjects() {
    for (const b of objectList.querySelectorAll('[data-tiles-entity]')) b.setAttribute('aria-current', String(b.dataset.tilesEntity === state.selection?.entityId))
    for (const b of objectList.querySelectorAll('[data-tiles-decor]')) b.setAttribute('aria-current', String(b.dataset.tilesDecor === state.selection?.decorId))
    for (const b of objectList.querySelectorAll('[data-tiles-arrival]')) b.setAttribute('aria-current', String(b.dataset.tilesArrival === state.selection?.arrivalKey))
  }

  function select(selection) {
    state.selection = selection
    renderInspector()
    markObjects()
    requestRender()
  }

  function selectEntity(e, scroll) {
    const f = footprint(e)
    select({ x: f.x, y: f.y, entityId: e.id })
    if (scroll) reveal(f.x, f.y, f.w, f.h)
  }

  function selectDecor(d, scroll) {
    const f = footprint(d)
    select({ x: f.x, y: f.y, decorId: d.id })
    if (scroll) reveal(f.x, f.y, f.w, f.h)
  }

  function selectArrival(a, scroll) {
    select({ x: a.x, y: a.y, arrivalKey: a.key })
    if (scroll) reveal(a.x, a.y)
  }

  function updateStatus() {
    const map = room()
    const parts = []
    if (map && lay) {
      const c = state.hover
      const inside = c && c.x >= 0 && c.y >= 0 && c.x < lay.width && c.y < lay.height
      if (!objectsMode && gesture?.type === 'stroke' && state.stroke) {
        parts.push(h('span', { class: 'st-status-strong', text: `Painting ${plural(state.stroke.cells.size, 'tile')} with ${tileInfo(map, state.stroke.char).label}…` }))
      } else if (inside) {
        const char = map.tiles[c.y]?.[c.x]
        const info = tileInfo(map, char)
        parts.push(h('span', { class: 'st-coord', 'data-tiles-coords': `${c.x},${c.y}`, text: `${c.x}, ${c.y}` }))
        if (objectsMode) {
          const target = objectsPanel?.target?.()
          if (target) parts.push(h('span', { class: 'st-status-strong', text: `Tap to place ${target.label}` }))
        }
        parts.push(h('span', { class: 'st-status-tile' }, h('kbd', { class: 'st-key', text: char ?? '?' }), ` ${info.label}`))
        parts.push(...badges(info))
        const ids = entitiesAt(map, c.x, c.y).map(e => e.id)
        const decs = decorAt(map, c.x, c.y).map(d => decorArt[d.asset]?.label ?? d.id)
        const arr = state.arrivals.filter(a => a.x === c.x && a.y === c.y).map(a => `from ${a.fromId}`)
        if (ids.length || decs.length || arr.length) parts.push(h('span', { class: 'st-status-ids', text: [...ids, ...decs, ...arr].join(' · ') }))
      } else if (objectsMode) {
        const target = objectsPanel?.target?.()
        const hint = target ? `Tap the map to place ${target.label}.` : 'Tap an object on the map to select it. Drag to pan.'
        parts.push(h('span', { class: 'st-muted', text: `${hint} ${PAN_HINT}` }))
      } else {
        const tool = TOOLS.find(t => t.id === state.tool)
        parts.push(h('span', { class: 'st-muted', text: `${tool.hint} ${PAN_HINT}` }))
      }
    }
    statusMain.replaceChildren(...parts)
    const size = map ? mapSize(map) : null
    const artState = artFailed ? 'Flat colours (game art unavailable)' : art ? null : 'Loading game art…'
    statusSide.replaceChildren(note,
      ...artState ? [h('span', { class: 'st-muted', text: artState })] : [],
      ...size ? [h('span', { class: 'st-muted st-size', text: `${size.width} × ${size.height}` })] : [])
  }

  // ---------------------------------------------------------------- actions
  function setTool(id) {
    if (objectsMode || !TOOLS.some(t => t.id === id)) return
    if (state.stroke) cancelStroke(false)
    state.tool = id
    if (id === 'brush' || id === 'fill') state.paintTool = id
    for (const [tid, b] of toolButtons) b.setAttribute('aria-pressed', String(tid === id))
    el.dataset.tool = id
    updateStatus()
    requestRender()
  }

  function setBrushSize(size, activateBrush = false) {
    if (objectsMode || !BRUSH_SIZES.includes(size)) return
    state.brushSize = size
    for (const [n, b] of brushSizeButtons) b.setAttribute('aria-pressed', String(n === size))
    el.dataset.brushSize = String(size)
    if (activateBrush && state.tool !== 'brush') setTool('brush')
    else { updateStatus(); requestRender() }
  }

  function toggleLayer(id) {
    state.layers[id] = !state.layers[id]
    for (const [lid, b] of layerButtons) b.setAttribute('aria-pressed', String(!!state.layers[lid]))
    requestRender()
  }

  function selectChar(char, fromPalette) {
    if (objectsMode || !room()?.legend || !Object.hasOwn(room().legend, char)) return
    state.char = char
    if (fromPalette && state.tool !== 'brush' && state.tool !== 'fill') setTool(state.paintTool)
    updateCurrent()
    requestRender()
  }

  function afterEdit(cells, n, verb) {
    baseDirty = true
    if (n) {
      updateCounts()
      const map = room()
      const info = tileInfo(map, cells[0]?.[2])
      flash(`${verb} ${plural(n, 'tile')} with ${info.label}`)
      if (state.selection) renderInspector()
    }
    updateStatus()
    requestRender()
  }

  function edit(cells, label) {
    try {
      return commitCells(api, roomId(), cells, label)
    } catch (error) {
      say(`Couldn't change tiles: ${error?.message ?? error}`)
      return 0
    }
  }

  function commitStroke() {
    const stroke = state.stroke
    state.stroke = null
    strokePreviewKey = ''
    if (!stroke) return
    const map = room()
    const cells = [...stroke.cells.values()]
    const label = tileInfo(map, stroke.char).label
    const n = map ? edit(cells, k => `Paint ${plural(k, 'tile')} with ${label}`) : 0
    afterEdit(cells, n, 'Painted')
  }

  function cancelStroke(notify) {
    if (!state.stroke) return
    state.stroke = null
    strokePreviewKey = ''
    if (gesture?.type === 'stroke') gesture = null
    if (notify) say('Stroke cancelled. Nothing changed.')
    updateStatus()
    requestRender()
  }

  function fillAt(c) {
    const map = room()
    if (!map || state.char == null) return
    const char = state.char
    const cells = floodCells(map.tiles, c.x, c.y).map(([x, y]) => [x, y, char])
    const label = tileInfo(map, char).label
    const n = edit(cells, k => `Fill ${plural(k, 'tile')} with ${label}`)
    afterEdit(cells, n, 'Filled')
    if (n) say(`Filled ${plural(n, 'tile')} with ${label}.`)
  }

  function pickAt(c) {
    const map = room()
    const char = map?.tiles[c.y]?.[c.x]
    if (char == null) return
    if (!Object.hasOwn(map.legend ?? {}, char)) { say(`“${char}” is not in this room's legend.`); return }
    selectChar(char)
    setTool(state.paintTool)
    flash(`Picked ${tileInfo(map, char).label} (${char})`)
  }

  function inspectAt(c) {
    const map = room()
    const here = entitiesAt(map, c.x, c.y)
    const decors = decorAt(map, c.x, c.y)
    const arr = state.arrivals.filter(a => a.x === c.x && a.y === c.y)
    const choices = [
      ...here.map(e => ({ entityId: e.id })),
      ...decors.map(d => ({ decorId: d.id })),
      ...arr.map(a => ({ arrivalKey: a.key })),
    ]
    const sel = state.selection
    let next = choices[0] ?? {}
    if (sel && sel.x === c.x && sel.y === c.y && choices.length) {
      const i = choices.findIndex(k =>
        (k.entityId && k.entityId === sel.entityId)
        || (k.decorId && k.decorId === sel.decorId)
        || (k.arrivalKey && k.arrivalKey === sel.arrivalKey))
      next = i < 0 ? choices[0] : i + 1 < choices.length ? choices[i + 1] : {}
    }
    select({ x: c.x, y: c.y, ...next })
  }

  function useTool(tool, c) {
    if (!lay || !c || c.x < 0 || c.y < 0 || c.x >= lay.width || c.y >= lay.height) {
      if (!objectsMode && tool === 'inspect') select(null)
      return
    }
    if (objectsMode) {
      objectsPanel?.pick?.(c.x, c.y)
      return
    }
    if (tool === 'brush') {
      if (state.char == null) return
      const cells = brushCells(c.x, c.y, state.brushSize, lay).map(([x, y]) => [x, y, state.char])
      const label = tileInfo(room(), state.char).label
      afterEdit(cells, edit(cells, k => `Paint ${plural(k, 'tile')} with ${label}`), 'Painted')
    } else if (tool === 'fill') fillAt(c)
    else if (tool === 'pick') pickAt(c)
    else if (tool === 'inspect') inspectAt(c)
  }

  // ---------------------------------------------------------------- input
  function local(e) {
    const r = canvas.getBoundingClientRect()
    return { px: e.clientX - r.left, py: e.clientY - r.top }
  }

  function cellAt(point) {
    const o = origin()
    return { x: Math.floor((point.px - o.x) / lay.cell), y: Math.floor((point.py - o.y) / lay.cell) }
  }

  const sameCell = (a, b) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y)

  function startPinch() {
    const [a, b] = [...pointers.values()]
    const mid = { px: (a.px + b.px) / 2, py: (a.py + b.py) / 2 }
    gesture = { type: 'pinch', dist: Math.hypot(a.px - b.px, a.py - b.py) || 1, zoom: state.zoom, art: artAt(mid) }
    el.classList.add('is-panning')
  }

  function onDown(e) {
    if (destroyed || !room() || !lay) return
    canvas.focus({ preventScroll: true })
    const p = local(e)
    pointers.set(e.pointerId, p)
    try { canvas.setPointerCapture(e.pointerId) } catch { /* synthetic events */ }
    e.preventDefault()
    if (pointers.size === 2) {
      if (state.stroke) cancelStroke(false)
      startPinch()
      return
    }
    if (pointers.size > 2 || gesture) return
    const panButton = e.pointerType === 'mouse' && (e.button === 1 || e.button === 2)
    if (panButton || spaceHeld || (!objectsMode && state.tool === 'pan')) {
      gesture = { type: 'pan', id: e.pointerId, last: p }
      el.classList.add('is-panning')
      requestRender()
      return
    }
    if (e.button !== 0) return
    const c = cellAt(p)
    state.hover = c
    if (objectsMode) {
      gesture = { type: 'tap', id: e.pointerId, tool: 'objects', cell: c, start: p }
      updateStatus()
      requestRender()
      return
    }
    const tool = e.altKey && (state.tool === 'brush' || state.tool === 'fill') ? 'pick' : state.tool
    if (tool === 'brush') {
      // A stroke may start just outside the room; cells are clipped to the room.
      if (state.char == null) return
      state.stroke = createStroke(state.char, state.brushSize)
      extendStroke(state.stroke, lay, c.x, c.y)
      gesture = { type: 'stroke', id: e.pointerId }
    } else {
      gesture = { type: 'tap', id: e.pointerId, tool, cell: c, start: p }
    }
    updateStatus()
    requestRender()
  }

  function onMove(e) {
    if (destroyed || !lay) return
    const p = local(e)
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p)
    if (gesture?.type === 'pinch') {
      if (pointers.size < 2) return
      const [a, b] = [...pointers.values()]
      const mid = { px: (a.px + b.px) / 2, py: (a.py + b.py) / 2 }
      placeArt(gesture.zoom * Math.hypot(a.px - b.px, a.py - b.py) / gesture.dist, gesture.art, mid)
      return
    }
    if (gesture?.type === 'pan' && gesture.id === e.pointerId) {
      scroller.scrollLeft -= p.px - gesture.last.px
      scroller.scrollTop -= p.py - gesture.last.py
      gesture.last = p
      return
    }
    if (gesture?.type === 'wait') return
    // Dragging with a tap tool moves the view instead, which suits touch.
    if (gesture?.type === 'tap' && gesture.id === e.pointerId && Math.hypot(p.px - gesture.start.px, p.py - gesture.start.py) > 12) {
      gesture = { type: 'pan', id: e.pointerId, last: p }
      el.classList.add('is-panning')
      requestRender()
      return
    }
    const c = cellAt(p)
    let dirty = false
    if (!objectsMode && gesture?.type === 'stroke' && gesture.id === e.pointerId && state.stroke) {
      if (extendStroke(state.stroke, lay, c.x, c.y)) dirty = true
    }
    if (!sameCell(c, state.hover)) { state.hover = c; dirty = true }
    if (dirty) { updateStatus(); requestRender() }
  }

  function onUp(e) {
    if (destroyed) return
    pointers.delete(e.pointerId)
    const g = gesture
    if (!g) return
    if (g.type === 'pinch' || g.type === 'wait') {
      gesture = pointers.size ? { type: 'wait' } : null
      if (!gesture) el.classList.remove('is-panning')
      return
    }
    if (g.id !== e.pointerId) return
    gesture = null
    el.classList.remove('is-panning')
    if (g.type === 'stroke') commitStroke()
    else if (g.type === 'tap') useTool(g.tool, g.cell)
    updateStatus()
    requestRender()
  }

  function onCancel(e) {
    if (destroyed) return
    pointers.delete(e.pointerId)
    const g = gesture
    if (!g) return
    if (g.type === 'stroke' && g.id === e.pointerId) cancelStroke(true)
    if (g.type === 'pinch' || g.type === 'wait') gesture = pointers.size ? { type: 'wait' } : null
    else if (g.id === e.pointerId) gesture = null
    if (!gesture) el.classList.remove('is-panning')
    requestRender()
  }

  function onLeave(e) {
    // A lifted finger leaves too. Its brush preview would hide what is really there, such as after Undo.
    if (destroyed || gesture) return
    state.hover = null
    updateStatus()
    requestRender()
  }

  function onWheel(e) {
    if (destroyed || !(e.ctrlKey || e.metaKey) || !lay) return
    e.preventDefault()
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1
    setZoom(state.zoom * Math.exp(-e.deltaY * scale * 0.0022), local(e))
  }

  function onKey(e) {
    if (destroyed || e.defaultPrevented || e.ctrlKey || e.metaKey) return
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return
    const onMap = e.target === canvas
    const key = e.key
    if (key === ' ' && onMap) {
      e.preventDefault()
      if (!spaceHeld) { spaceHeld = true; el.classList.add('is-pan-ready'); requestRender() }
      return
    }
    if (onMap && key.startsWith('Arrow') && lay?.width) {
      e.preventDefault()
      const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[key]
      const from = state.hover && state.hover.x >= 0 && state.hover.x < lay.width && state.hover.y >= 0 && state.hover.y < lay.height
        ? state.hover : { x: Math.floor(lay.width / 2), y: Math.floor(lay.height / 2) }
      state.hover = { x: clamp(from.x + d[0], 0, lay.width - 1), y: clamp(from.y + d[1], 0, lay.height - 1) }
      reveal(state.hover.x, state.hover.y)
      updateStatus()
      requestRender()
      return
    }
    if (onMap && key === 'Enter' && state.hover) {
      e.preventDefault()
      useTool(objectsMode ? 'objects' : state.tool === 'pan' ? 'inspect' : state.tool, state.hover)
      return
    }
    if (key === 'Escape') {
      if (!objectsMode) {
        if (state.stroke) cancelStroke(true)
        else if (state.selection) select(null)
      }
      return
    }
    if (e.altKey) return
    const lower = key.toLowerCase()
    const layer = LAYERS.find(l => l.key.toLowerCase() === lower)
    if (layer) { e.preventDefault(); toggleLayer(layer.id); return }
    if (key === '+' || key === '=') { e.preventDefault(); zoomStep(1); return }
    if (key === '-' || key === '_') { e.preventDefault(); zoomStep(-1); return }
    if (key === '0') { e.preventDefault(); fit(); return }
    if (objectsMode) return
    const tool = TOOLS.find(t => t.key.toLowerCase() === lower)
    if (tool) { e.preventDefault(); setTool(tool.id); return }
    if (key === '[' || key === ']') {
      const i = BRUSH_SIZES.indexOf(state.brushSize)
      const next = BRUSH_SIZES[clamp(i + (key === ']' ? 1 : -1), 0, BRUSH_SIZES.length - 1)]
      if (next != null) { e.preventDefault(); setBrushSize(next, true) }
      return
    }
    if (/^[1-9]$/.test(key)) {
      const entry = legendEntries(room(), activePalette())[Number(key) - 1]
      if (entry) { e.preventDefault(); selectChar(entry.char, true) }
    }
  }

  function onKeyUp(e) {
    if (destroyed) return
    if (e.key === ' ' && spaceHeld) {
      spaceHeld = false
      el.classList.remove('is-pan-ready')
      requestRender()
    }
  }

  function onBlur() {
    if (destroyed) return
    if (spaceHeld) { spaceHeld = false; el.classList.remove('is-pan-ready') }
  }

  function onWindowResize() {
    if (destroyed) return
    layout()
    if (state.needsFit) fit()
    requestRender()
  }

  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onCancel)
  canvas.addEventListener('pointerleave', onLeave)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('contextmenu', e => e.preventDefault())
  scroller.addEventListener('scroll', requestRender, { passive: true })
  if (!objectsMode) swatchList.addEventListener('keydown', swatchKeys)
  el.addEventListener('keydown', onKey)
  el.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  window.addEventListener('resize', onWindowResize)
  const observer = new ResizeObserver(() => {
    if (destroyed) return
    layout()
    if (state.needsFit) fit()
    requestRender()
  })
  observer.observe(scroller)

  function onObjectsRedraw() {
    if (destroyed) return
    const d = data()
    const map = room()
    state.arrivals = map ? arrivals(d.maps, d.story, d.roomId) : []
    state.groups = map ? groupByFootprint(map.entities) : []
    baseDirty = true
    updateStatus()
    requestRender()
  }

  // ---------------------------------------------------------------- lifecycle
  function refresh(syncObjects = true) {
    if (destroyed) return
    if (state.stroke) { state.stroke = null; gesture = null }
    readTheme()
    const d = data()
    const map = room()
    const changed = d.roomId !== state.roomId
    const nextSize = map ? mapSize(map) : { width: 0, height: 0 }
    const resized = nextSize.width !== state.roomSize.width || nextSize.height !== state.roomSize.height
    state.roomId = d.roomId
    state.roomSize = nextSize
    if (changed || resized) state.needsFit = true
    if (changed) {
      state.selection = null
      state.hover = null
    } else if (resized) {
      if (state.hover && (state.hover.x >= nextSize.width || state.hover.y >= nextSize.height)) state.hover = null
      if (state.selection && (state.selection.x >= nextSize.width || state.selection.y >= nextSize.height)) state.selection = null
    }
    state.arrivals = map ? arrivals(d.maps, d.story, d.roomId) : []
    state.groups = map ? groupByFootprint(map.entities) : []
    if (!objectsMode) {
      const paletteChars = activePalette()
      const legendKey = map
        ? `${d.roomId}|${map.indoor ? 1 : 0}|${map.tileset ?? ''}|${map.outside ?? ''}|${map.decor !== undefined ? 1 : 0}|${JSON.stringify(paletteChars)}|${JSON.stringify(map.legend ?? {})}`
        : ''
      if (changed || legendKey !== state.legendKey) { state.legendKey = legendKey; renderPalette() } else { updateCounts(); updateCurrent() }
      const sel = state.selection
      if (sel && (!map || (sel.entityId && !(map.entities ?? []).some(e => e.id === sel.entityId)) ||
        (sel.decorId && !(map.decor ?? []).some(d => d.id === sel.decorId)) ||
        (sel.arrivalKey && !state.arrivals.some(a => a.key === sel.arrivalKey)))) state.selection = null
    }
    const focus = state.focus
    state.focus = null
    renderObjects()
    empty.hidden = !!map
    el.classList.toggle('is-empty', !map)
    baseDirty = true
    layout()
    if (state.needsFit) fit()
    if (!objectsMode && changed && focus && map) {
      state.selection = { x: focus.x, y: focus.y, entityId: focus.entityId }
      reveal(focus.x, focus.y, focus.w ?? 1, focus.h ?? 1)
      markObjects()
    }
    renderInspector()
    if (objectsMode && syncObjects) objectsPanel?.refresh?.()
    updateStatus()
    requestRender()
  }

  for (const [lid, b] of layerButtons) b.setAttribute('aria-pressed', String(!!state.layers[lid]))
  if (objectsMode) {
    el.dataset.tool = 'objects'
    objectsPanel = mountObjects(side, api, { entityId, redraw: onObjectsRedraw, focusCell })
    refresh(false)
  } else {
    setBrushSize(state.brushSize)
    setTool('brush')
    refresh()
  }

  if (!art) {
    loadArt().then(loaded => {
      if (destroyed) return
      art = loaded
      baseDirty = true
      drawSwatches()
      renderInspector()
      updateStatus()
      requestRender()
    }, error => {
      if (destroyed) return
      artFailed = true
      console.warn('Tiles: game art failed to load.', error)
      updateStatus()
    })
  }

  return {
    refresh: () => refresh(true),
    destroy() {
      if (destroyed) return
      destroyed = true
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      clearTimeout(noteTimer)
      pointers.clear()
      gesture = null
      state.stroke = null
      spaceHeld = false
      observer.disconnect()
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('resize', onWindowResize)
      try { objectsPanel?.destroy?.() } finally { objectsPanel = null }
      el.remove()
    },
  }
}
