/**
 * SSA-23 Tiles tab. Paints the tile letters of one room in src/data/maps.json with the game's own art.
 *
 * Only `tiles` rows change. Entities, links, scripts, legends and the rest of the data stay untouched.
 * One drag (or tap) is one `api.edit`, so one undo per stroke. The stroke previews locally while it
 * is drawn and commits on release.
 *
 * mount(root, api) -> { refresh(), destroy() }
 *   api.get() -> { maps, story, roomId }   live objects, read only
 *   api.edit(label, fn)                   snapshots, then fn({ maps, story }) mutates
 *   api.selectRoom(id), api.message(text)
 */

export const TILE = 16
/** Art pixels drawn around the room so tree crowns and the shoreline stay visible. */
const PAD = 16
export const ZOOM_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 8]
const MIN_ZOOM = 0.25
const MAX_ZOOM = 10
const RULER_TOP = 22
const RULER_LEFT = 30
const SHEETS = ['environment', 'edges', 'scenery', 'village', 'field', 'party', 'villagers', 'props', 'enemies', 'boss']
const FONT = "'Avenir Next', 'Nunito Sans', 'Segoe UI', system-ui, -apple-system, sans-serif"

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

/** Legend entries in authoring order with how often each letter is used. */
export function legendEntries(map) {
  const counts = new Map()
  for (const row of map?.tiles ?? []) for (let i = 0; i < row.length; i++) counts.set(row[i], (counts.get(row[i]) ?? 0) + 1)
  return Object.keys(map?.legend ?? {}).map(char => ({ ...tileInfo(map, char), count: counts.get(char) ?? 0 }))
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

export function createStroke(char) {
  return { char, cells: new Map(), last: null }
}

/** Add the line from the previous point to (x, y), clipped to the room. Returns new cells. */
export function extendStroke(stroke, size, x, y) {
  const from = stroke.last ?? [x, y]
  let added = 0
  for (const [i, j] of lineCells(from[0], from[1], x, y)) {
    if (i < 0 || j < 0 || i >= size.width || j >= size.height) continue
    const k = `${i},${j}`
    if (!stroke.cells.has(k)) { stroke.cells.set(k, [i, j, stroke.char]); added++ }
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
      return {
        terrain: environment.terrain,
        fixture: environment.fixture,
        drawSprite: characters.drawSprite,
        sprite: characters.sprite,
        sheets: Object.fromEntries(images),
      }
    })()
    artPromise.catch(() => { artPromise = null })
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

export function mount(root, api) {
  const state = {
    tool: 'brush',
    paintTool: 'brush',
    char: null,
    zoom: 2,
    layers: { grid: true, solid: false, road: false, objects: true },
    hover: null,
    selection: null,
    stroke: null,
    roomId: undefined,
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
  let art = null
  let artFailed = false
  let destroyed = false
  let frame = 0
  let lay = null
  let spaceHeld = false
  let gesture = null
  let noteTimer = 0
  let shownTiles = []
  let tilesVersion = 0
  let fillCache = null
  const pointers = new Map()
  const missingSprites = new Set()
  const swatchArt = new Map()
  const baseCanvas = document.createElement('canvas')
  let baseDirty = true
  let hatch = null

  // ---------------------------------------------------------------- structure
  const toolButtons = new Map()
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
  const toolbar = h('div', { class: 'st-toolbar', role: 'toolbar', 'aria-label': 'Tile painting' },
    toolGroup, current, h('span', { class: 'st-spacer' }), layerGroup, zoomGroup)

  const canvas = h('canvas', {
    class: 'st-canvas', 'data-tiles-canvas': '', tabindex: '0', role: 'application',
    'aria-label': 'Room tiles. Arrow keys move the cursor, Enter uses the current tool.',
  })
  const content = h('div', { class: 'st-content' }, canvas)
  const scroller = h('div', { class: 'st-scroller', 'data-tiles-scroller': '' }, content)
  const empty = h('div', { class: 'st-empty', hidden: true },
    h('strong', { text: 'No room selected' }), h('span', { text: 'Choose a room to start painting.' }))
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
  const side = h('aside', { class: 'st-side', 'aria-label': 'Tiles, details and objects' }, palette, inspectorSection, objectsSection)

  const el = h('div', { class: 'ssa-tiles', 'data-tiles-root': '' },
    toolbar, h('div', { class: 'st-body' }, h('div', { class: 'st-main' }, stage, status), side))
  root.append(el)

  // ---------------------------------------------------------------- data access
  const data = () => api.get() ?? {}
  const room = () => {
    const d = data()
    return d.roomId != null && d.maps ? d.maps[d.roomId] ?? null : null
  }
  const roomId = () => data().roomId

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
  function drawFlat(ctx, view) {
    ctx.fillStyle = view.indoor ? '#3a2c25' : '#9cc9d8'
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

  function buildBase() {
    baseDirty = false
    tilesVersion++
    fillCache = null
    missingSprites.clear()
    const map = room()
    if (!map) { shownTiles = []; baseCanvas.width = baseCanvas.height = 1; return }
    const { width, height } = mapSize(map)
    shownTiles = state.stroke ? previewTiles(map.tiles, state.stroke.cells.values()) : map.tiles
    baseCanvas.width = width * TILE + PAD * 2
    baseCanvas.height = height * TILE + PAD * 2
    const ctx = baseCanvas.getContext('2d')
    const p = { canvas: baseCanvas, ctx }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, baseCanvas.width, baseCanvas.height)
    ctx.setTransform(1, 0, 0, 1, PAD, PAD)
    const view = { width, height, tiles: shownTiles, legend: map.legend ?? {}, indoor: !!map.indoor }
    let drewArt = false
    if (art) {
      try {
        ctx.save()
        art.terrain(view, art.sheets)(p, -PAD, -PAD, 0)
        ctx.restore()
        drewArt = true
      } catch (error) {
        console.warn('Tiles: falling back to flat colours.', error)
      }
    }
    ctx.setTransform(1, 0, 0, 1, PAD, PAD)
    if (!drewArt) drawFlat(ctx, view)
    for (const group of state.groups) {
      const e = group.find(g => g.asset) ?? group[0]
      const f = footprint(e)
      const x = (f.x + f.w / 2) * TILE, y = (f.y + f.h) * TILE
      if (!e.asset) {
        if (drewArt && entityKind(e) === 'exit') {
          const turn = f.x === 0 ? -1 : f.x + f.w === width ? 1 : f.y + f.h === height ? 2 : 0
          ctx.save()
          ctx.translate(x, y - f.h * TILE / 2)
          ctx.rotate(turn * Math.PI / 2)
          try { art.fixture(p, art.sheets.village, 'arrow', -8, -8) } catch { missingSprites.add(e.id) }
          ctx.restore()
        } else if (entityKind(e) === 'exit') missingSprites.add(e.id)
        continue
      }
      if (!drewArt) { missingSprites.add(e.id); continue }
      try {
        art.sprite(e.asset)
        ctx.save()
        ctx.globalAlpha = 0.35
        art.fixture(p, art.sheets.village, 'shadow', x - 9, y - 5)
        ctx.restore()
        art.drawSprite(p, art.sheets, e.asset, x, y)
      } catch {
        missingSprites.add(e.id)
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
        const row = char.repeat(3)
        const mini = { width: 3, height: 3, tiles: [row, row, row], legend: map.legend, indoor: !!map.indoor }
        ctx.save()
        art.terrain(mini, art.sheets)({ canvas: target, ctx }, 0, 0, 0)
        ctx.restore()
        return
      } catch { /* flat below */ }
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
    const map = room()
    for (const [char, target] of swatchArt) drawSwatch(target, map, char)
    updateCurrent()
  }

  // ---------------------------------------------------------------- layout and view
  function layout() {
    const map = room()
    const cw = scroller.clientWidth, ch = scroller.clientHeight
    const { width, height } = map ? mapSize(map) : { width: 0, height: 0 }
    const cell = TILE * state.zoom
    const mw = width * cell, mh = height * cell
    const padPx = Math.min(PAD * state.zoom, 48)
    const mx = RULER_LEFT + 24 + padPx, my = RULER_TOP + 24 + padPx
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
      cw, ch, width, height, cell, mw, mh, contentW, contentH,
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

  function fit() {
    if (!lay) layout()
    if (!lay.cw || !lay.ch || !lay.width) return
    const availW = lay.cw - RULER_LEFT - 48, availH = lay.ch - RULER_TOP - 48
    const exact = Math.min(availW / (lay.width * TILE), availH / (lay.height * TILE))
    state.zoom = clamp([...ZOOM_STEPS].reverse().find(s => s <= exact) ?? exact, MIN_ZOOM, MAX_ZOOM)
    layout()
    scroller.scrollLeft = (lay.contentW - lay.cw) / 2
    scroller.scrollTop = (lay.contentH - lay.ch) / 2
    state.needsFit = false
    requestRender()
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
    if (destroyed || !lay) return
    if (baseDirty) buildBase()
    const map = room()
    const dpr = window.devicePixelRatio || 1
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
    ctx.drawImage(baseCanvas, ox - PAD * z, oy - PAD * z, baseCanvas.width * z, baseCanvas.height * z)
    const pz = PAD * z
    ctx.fillStyle = 'rgba(247, 240, 223, .6)'
    ctx.fillRect(ox - pz, oy - pz, mw + 2 * pz, pz)
    ctx.fillRect(ox - pz, oy + mh, mw + 2 * pz, pz)
    ctx.fillRect(ox - pz, oy, pz, mh)
    ctx.fillRect(ox + mw, oy, pz, mh)

    const x0 = Math.max(0, Math.floor((RULER_LEFT - ox) / cell)), x1 = Math.min(width, Math.ceil((cw - ox) / cell))
    const y0 = Math.max(0, Math.floor((RULER_TOP - oy) / cell)), y1 = Math.min(height, Math.ceil((ch - oy) / cell))
    const infos = new Map()
    const infoOf = char => {
      if (!infos.has(char)) infos.set(char, tileInfo(map, char))
      return infos.get(char)
    }

    ctx.save()
    ctx.beginPath()
    ctx.rect(ox, oy, mw, mh)
    ctx.clip()
    const pattern = state.layers.solid ? hatchPattern(ctx) : null
    for (let y = y0; y < y1; y++) {
      const row = shownTiles[y] ?? ''
      for (let x = x0; x < x1; x++) {
        const info = infoOf(row[x])
        const sx = ox + x * cell, sy = oy + y * cell
        if (!info.known) {
          ctx.strokeStyle = '#c0267a'
          ctx.lineWidth = 2
          ctx.strokeRect(sx + 2, sy + 2, cell - 4, cell - 4)
        }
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
    const hover = state.hover
    const inside = hover && hover.x >= 0 && hover.y >= 0 && hover.x < width && hover.y < height
    if (state.tool === 'fill' && inside && !gesture) {
      const key = `${hover.x},${hover.y},${tilesVersion}`
      if (fillCache?.key !== key) fillCache = { key, cells: floodCells(shownTiles, hover.x, hover.y) }
      ctx.fillStyle = 'rgba(217, 130, 31, .3)'
      for (const [x, y] of fillCache.cells) ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell)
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
    if (state.layers.objects) {
      const labels = []
      for (const group of state.groups) {
        const e = group.find(g => g.asset) ?? group[0]
        const f = footprint(e)
        const kind = entityKind(e)
        const color = KINDS[kind].color
        const rx = ox + f.x * cell, ry = oy + f.y * cell, rw = f.w * cell, rh = f.h * cell
        const selected = group.some(g => g.id === state.selection?.entityId)
        const hovered = group.some(g => hoverIds.has(g.id))
        if (missingSprites.has(e.id)) {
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
            ctx.fillText(kind === 'exit' ? '➜' : KINDS[kind].label[0], rx + rw / 2, ry + rh / 2 + 1)
          }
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
      for (const a of state.arrivals) {
        if (typeof a.x !== 'number' || typeof a.y !== 'number') continue
        const cx = ox + (a.x + 0.5) * cell, cy = oy + (a.y + 0.5) * cell
        const r = Math.max(5, cell * 0.26)
        const selected = state.selection?.arrivalKey === a.key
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
      // One ID at a time, the one under the pointer first, so names never overlap.
      if (labels.length) chip(ctx, ...labels[0])
    }

    const sel = state.selection
    if (sel && !sel.entityId && !sel.arrivalKey) {
      ctx.setLineDash([5, 3])
      ctx.lineWidth = 2.5
      ctx.strokeStyle = theme.accent
      ctx.strokeRect(ox + sel.x * cell + 1, oy + sel.y * cell + 1, cell - 2, cell - 2)
      ctx.setLineDash([])
    }

    if (inside && gesture?.type !== 'pan' && gesture?.type !== 'pinch' && state.tool !== 'pan' && !spaceHeld) {
      const sx = ox + hover.x * cell, sy = oy + hover.y * cell
      const ghost = swatchArt.get(state.char)
      if (state.tool === 'brush' && ghost && !gesture && !(state.layers.objects && hoverIds.size)) {
        ctx.globalAlpha = 0.75
        ctx.drawImage(ghost, 16, 16, 16, 16, sx, sy, cell, cell)
        ctx.globalAlpha = 1
      }
      ctx.lineWidth = 3
      ctx.strokeStyle = 'rgba(255, 253, 247, .95)'
      ctx.strokeRect(sx - 1, sy - 1, cell + 2, cell + 2)
      ctx.lineWidth = 2
      ctx.strokeStyle = theme.accent
      ctx.strokeRect(sx - 1, sy - 1, cell + 2, cell + 2)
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
    const step = cell >= 24 ? 1 : cell >= 12 ? 2 : cell >= 6 ? 5 : 10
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
    const map = room()
    const info = tileInfo(map, state.char)
    const ctx = currentArt.getContext('2d')
    ctx.clearRect(0, 0, 48, 48)
    const source = swatchArt.get(state.char)
    if (source) { ctx.imageSmoothingEnabled = false; ctx.drawImage(source, 0, 0) }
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
    const map = room()
    swatchArt.clear()
    const entries = map ? legendEntries(map) : []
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
    const map = room()
    if (!map) return
    const counts = new Map(legendEntries(map).map(e => [e.char, e.count]))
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
      findTravel(e).map(to => goButton(`To ${maps[to.map]?.name ?? to.map} · ${to.x}, ${to.y}`, to.map, { x: to.x, y: to.y })))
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
    const arr = state.arrivals.filter(a => a.x === sel.x && a.y === sel.y)
    if (here.length + arr.length > 1) {
      inspector.append(h('div', { class: 'st-chips', role: 'group', 'aria-label': 'Also here' },
        here.map(e => h('button', {
          type: 'button', class: 'st-chip', 'aria-pressed': String(e.id === sel.entityId), 'data-tiles-pick-entity': e.id,
          onclick: () => selectEntity(e, false), text: e.id,
        })),
        arr.map(a => h('button', {
          type: 'button', class: 'st-chip', 'aria-pressed': String(a.key === sel.arrivalKey),
          onclick: () => selectArrival(a, false), text: `from ${a.fromId}`,
        }))))
    }
    const entity = here.find(e => e.id === sel.entityId)
    if (entity) inspector.append(entityCard(entity))
    const arrival = arr.find(a => a.key === sel.arrivalKey)
    if (arrival) inspector.append(arrivalCard(arrival))
  }

  function renderObjects() {
    const map = room()
    objectList.replaceChildren()
    if (!map) { objectCount.textContent = ''; return }
    const entities = map.entities ?? []
    objectCount.textContent = String(entities.length + state.arrivals.length)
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
      ...section('Arrivals', state.arrivals.map(a => h('li', {}, h('button', {
        type: 'button', class: 'st-object', 'data-tiles-arrival': a.key,
        'aria-current': String(state.selection?.arrivalKey === a.key), onclick: () => selectArrival(a, true),
      },
      h('span', { class: 'st-dot st-kind-arrival' }),
      h('span', { class: 'st-object-text' }, h('code', { text: a.fromId }), h('span', { class: 'st-muted', text: a.fromMap ? `from ${data().maps?.[a.fromMap]?.name ?? a.fromMap}` : 'story scene' })),
      h('span', { class: 'st-object-pos', text: `${a.x},${a.y}` }))))))
    if (!entities.length && !state.arrivals.length) objectList.append(h('p', { class: 'st-muted', text: 'Nothing placed in this room.' }))
  }

  function markObjects() {
    for (const b of objectList.querySelectorAll('[data-tiles-entity]')) b.setAttribute('aria-current', String(b.dataset.tilesEntity === state.selection?.entityId))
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
      if (gesture?.type === 'stroke' && state.stroke) {
        parts.push(h('span', { class: 'st-status-strong', text: `Painting ${plural(state.stroke.cells.size, 'tile')} with ${tileInfo(map, state.stroke.char).label}…` }))
      } else if (inside) {
        const char = map.tiles[c.y]?.[c.x]
        const info = tileInfo(map, char)
        parts.push(h('span', { class: 'st-coord', 'data-tiles-coords': `${c.x},${c.y}`, text: `${c.x}, ${c.y}` }))
        parts.push(h('span', { class: 'st-status-tile' }, h('kbd', { class: 'st-key', text: char ?? '?' }), ` ${info.label}`))
        parts.push(...badges(info))
        const ids = entitiesAt(map, c.x, c.y).map(e => e.id)
        const arr = state.arrivals.filter(a => a.x === c.x && a.y === c.y).map(a => `from ${a.fromId}`)
        if (ids.length || arr.length) parts.push(h('span', { class: 'st-status-ids', text: [...ids, ...arr].join(' · ') }))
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
    if (!TOOLS.some(t => t.id === id)) return
    if (state.stroke) cancelStroke(false)
    state.tool = id
    if (id === 'brush' || id === 'fill') state.paintTool = id
    for (const [tid, b] of toolButtons) b.setAttribute('aria-pressed', String(tid === id))
    el.dataset.tool = id
    updateStatus()
    requestRender()
  }

  function toggleLayer(id) {
    state.layers[id] = !state.layers[id]
    for (const [lid, b] of layerButtons) b.setAttribute('aria-pressed', String(!!state.layers[lid]))
    requestRender()
  }

  function selectChar(char, fromPalette) {
    if (!room()?.legend || !Object.hasOwn(room().legend, char)) return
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
    if (gesture?.type === 'stroke') gesture = null
    baseDirty = true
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
    const arr = state.arrivals.filter(a => a.x === c.x && a.y === c.y)
    const choices = [...here.map(e => ({ entityId: e.id })), ...arr.map(a => ({ arrivalKey: a.key }))]
    const sel = state.selection
    let next = choices[0] ?? {}
    if (sel && sel.x === c.x && sel.y === c.y && choices.length) {
      const i = choices.findIndex(k => (k.entityId && k.entityId === sel.entityId) || (k.arrivalKey && k.arrivalKey === sel.arrivalKey))
      next = i < 0 ? choices[0] : i + 1 < choices.length ? choices[i + 1] : {}
    }
    select({ x: c.x, y: c.y, ...next })
  }

  function useTool(tool, c) {
    if (!lay || !c || c.x < 0 || c.y < 0 || c.x >= lay.width || c.y >= lay.height) {
      if (tool === 'inspect') select(null)
      return
    }
    if (tool === 'brush') {
      if (state.char == null) return
      const cells = [[c.x, c.y, state.char]]
      const label = tileInfo(room(), state.char).label
      afterEdit(cells, edit(cells, `Paint 1 tile with ${label}`), 'Painted')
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
    if (!room() || !lay) return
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
    if (panButton || spaceHeld || state.tool === 'pan') {
      gesture = { type: 'pan', id: e.pointerId, last: p }
      el.classList.add('is-panning')
      requestRender()
      return
    }
    if (e.button !== 0) return
    const c = cellAt(p)
    state.hover = c
    const tool = e.altKey && (state.tool === 'brush' || state.tool === 'fill') ? 'pick' : state.tool
    if (tool === 'brush') {
      // A stroke may start just outside the room; cells are clipped to the room.
      if (state.char == null) return
      state.stroke = createStroke(state.char)
      extendStroke(state.stroke, lay, c.x, c.y)
      gesture = { type: 'stroke', id: e.pointerId }
      baseDirty = true
    } else {
      gesture = { type: 'tap', id: e.pointerId, tool, cell: c, start: p }
    }
    updateStatus()
    requestRender()
  }

  function onMove(e) {
    if (!lay) return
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
    if (gesture?.type === 'stroke' && gesture.id === e.pointerId && state.stroke) {
      if (extendStroke(state.stroke, lay, c.x, c.y)) { baseDirty = true; dirty = true }
    }
    if (!sameCell(c, state.hover)) { state.hover = c; dirty = true }
    if (dirty) { updateStatus(); requestRender() }
  }

  function onUp(e) {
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
    if (e.pointerType !== 'mouse' || gesture) return
    state.hover = null
    updateStatus()
    requestRender()
  }

  function onWheel(e) {
    if (!(e.ctrlKey || e.metaKey) || !lay) return
    e.preventDefault()
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1
    setZoom(state.zoom * Math.exp(-e.deltaY * scale * 0.0022), local(e))
  }

  function onKey(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return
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
      useTool(state.tool === 'pan' ? 'inspect' : state.tool, state.hover)
      return
    }
    if (key === 'Escape') {
      if (state.stroke) cancelStroke(true)
      else if (state.selection) select(null)
      return
    }
    if (e.altKey) return
    const lower = key.toLowerCase()
    const tool = TOOLS.find(t => t.key.toLowerCase() === lower)
    if (tool) { e.preventDefault(); setTool(tool.id); return }
    const layer = LAYERS.find(l => l.key.toLowerCase() === lower)
    if (layer) { e.preventDefault(); toggleLayer(layer.id); return }
    if (key === '+' || key === '=') { e.preventDefault(); zoomStep(1); return }
    if (key === '-' || key === '_') { e.preventDefault(); zoomStep(-1); return }
    if (key === '0') { e.preventDefault(); fit(); return }
    if (/^[1-9]$/.test(key)) {
      const entry = legendEntries(room())[Number(key) - 1]
      if (entry) { e.preventDefault(); selectChar(entry.char, true) }
    }
  }

  function onKeyUp(e) {
    if (e.key === ' ' && spaceHeld) {
      spaceHeld = false
      el.classList.remove('is-pan-ready')
      requestRender()
    }
  }

  function onBlur() {
    if (spaceHeld) { spaceHeld = false; el.classList.remove('is-pan-ready') }
  }

  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onCancel)
  canvas.addEventListener('pointerleave', onLeave)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  canvas.addEventListener('contextmenu', e => e.preventDefault())
  scroller.addEventListener('scroll', requestRender, { passive: true })
  swatchList.addEventListener('keydown', swatchKeys)
  el.addEventListener('keydown', onKey)
  el.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  const observer = new ResizeObserver(() => {
    if (destroyed) return
    layout()
    if (state.needsFit) fit()
    requestRender()
  })
  observer.observe(scroller)

  // ---------------------------------------------------------------- lifecycle
  function refresh() {
    if (destroyed) return
    if (state.stroke) { state.stroke = null; gesture = null }
    readTheme()
    const d = data()
    const map = room()
    const changed = d.roomId !== state.roomId
    state.roomId = d.roomId
    if (changed) {
      state.selection = null
      state.hover = null
      state.needsFit = true
    }
    state.arrivals = map ? arrivals(d.maps, d.story, d.roomId) : []
    state.groups = map ? groupByFootprint(map.entities) : []
    const legendKey = map ? `${d.roomId}|${map.indoor ? 1 : 0}|${JSON.stringify(map.legend ?? {})}` : ''
    if (changed || legendKey !== state.legendKey) { state.legendKey = legendKey; renderPalette() } else { updateCounts(); updateCurrent() }
    const sel = state.selection
    if (sel && (!map || (sel.entityId && !(map.entities ?? []).some(e => e.id === sel.entityId)) ||
      (sel.arrivalKey && !state.arrivals.some(a => a.key === sel.arrivalKey)))) state.selection = null
    const focus = state.focus
    state.focus = null
    renderObjects()
    empty.hidden = !!map
    el.classList.toggle('is-empty', !map)
    baseDirty = true
    layout()
    if (state.needsFit) fit()
    if (changed && focus && map) {
      state.selection = { x: focus.x, y: focus.y, entityId: focus.entityId }
      reveal(focus.x, focus.y, focus.w ?? 1, focus.h ?? 1)
      markObjects()
    }
    renderInspector()
    updateStatus()
    requestRender()
  }

  setTool('brush')
  for (const [lid, b] of layerButtons) b.setAttribute('aria-pressed', String(!!state.layers[lid]))
  refresh()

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

  return {
    refresh,
    destroy() {
      if (destroyed) return
      destroyed = true
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      clearTimeout(noteTimer)
      observer.disconnect()
      window.removeEventListener('blur', onBlur)
      el.remove()
    },
  }
}
