import { TILE_SIZE as T } from '../../engine/types.ts'
import type { MapView } from '../../map/index.ts'
import { resolveEdges } from '../../map/autotile.ts'
import { noise, pixels, type Pixels } from '../../map/pixels.ts'
import { counterArt, decorArt, edgeBetween, edgeRows, kitKey, kits, legacyDecor, type EdgeKey, type Mood, type SheetKey } from './kits.ts'

type Island = MapView['map']
type Landscape = Record<SheetKey, HTMLImageElement>

export const LOTUS_OUTSIDES = ['water', 'grass', 'sand', 'darkness', 'floor'] as const
export type LotusOutside = typeof LOTUS_OUTSIDES[number]

export function isLotusOutside(value: unknown): value is LotusOutside {
  return typeof value === 'string' && (LOTUS_OUTSIDES as readonly string[]).includes(value)
}

export const isLotusTileset = (value: unknown) => kitKey(value) !== undefined

// The ground sheet has four columns of 64 px swatches. Sample at world
// coordinates so the pattern continues over tile boundaries as the camera pans.
const ground = {
  grass: 0, clover: 1, sand: 2, path: 3,
  water: 4, lotus_water: 5, night: 6, shade: 7,
  floor: 8, dock: 9, marble: 10, petals: 11,
  cliff: 12, crag: 13, roof: 14, wall: 15,
}
type Ground = keyof typeof ground
const swatch = 4 * T

const fixtures = {
  post: [120, 38, 8, 10], arrow: [112, 49, 16, 15],
  surround: [50, 42, 12, 8], wave: [0, 146, 14, 6], sparkle: [16, 146, 10, 10], shadow: [32, 146, 18, 5],
} as const

export function fixture(p: Pixels, sheet: HTMLImageElement, name: keyof typeof fixtures,
  x: number, y: number, width?: number, height?: number) {
  const [u, v, w, h] = fixtures[name]
  p.ctx.drawImage(sheet, u, v, w, h, x, y, width ?? w, height ?? h)
}

function texture(p: Pixels, sheet: HTMLImageElement, name: Ground, x: number, y: number, size = T) {
  const cell = ground[name]
  const u = cell % 4 * swatch + (x % swatch + swatch) % swatch
  const v = Math.floor(cell / 4) * swatch + (y % swatch + swatch) % swatch
  p.ctx.drawImage(sheet, u, v, size, size, x, y, size, size)
}

const water = (id: string) => id === 'water' || id === 'lotus_water'
const lawn = (id: string) => ['grass', 'clover', 'tree', 'flowers', 'counter'].includes(id)
const deck = (id: string) => id === 'dock' || id === 'bridge'
const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const
const tileAt = (map: Island, i: number, j: number) => map.legend[map.tiles[j]?.[i]]?.asset.slice(5) ?? ''

function baseAt(map: Island, i: number, j: number) {
  const id = tileAt(map, i, j)
  if (id === 'water.ripple') return 'water'
  // A palm or boulder can sit on the beach or inland.
  if (id === 'palm' || id === 'rock') {
    const beach = directions.some(([dx, dy]) => tileAt(map, i + dx, j + dy) === 'sand')
    return beach ? 'sand' : 'grass'
  }
  return id
}

function surface(id: string, indoor: boolean, dusk: boolean): Ground {
  if (dusk && water(id)) return 'night'
  if (dusk && id === 'cliff') return 'crag'
  if (id === 'clover') return 'clover'
  if ((id === 'counter' && indoor) || id === 'rug') return 'floor'
  if (lawn(id)) return dusk ? 'shade' : 'grass'
  if (deck(id) || id === 'door') return 'dock'
  if (Object.hasOwn(ground, id)) return id as Ground
  throw Error('Missing Lotus terrain: ' + id)
}

// Borders care about the ground, whatever stands on it.
function materialOf(id: string, indoor: boolean) {
  if (id === 'rug' || (id === 'counter' && indoor)) return 'floor'
  if (id === 'clover') return id
  if (lawn(id)) return 'grass'
  return deck(id) ? 'deck' : id
}

// Art faces north, or northwest for a corner. Turn it for the other sides.
function borders(p: Pixels, sheet: HTMLImageElement, i: number, j: number, edgeAt: (dx: number, dy: number) => EdgeKey | null) {
  for (const { shape, turn, edge, trimStart, trimEnd } of resolveEdges(edgeAt)) {
    const half = T / 2
    const start = shape === 'side' && trimStart ? half : 0
    const width = shape === 'side' ? T - start - (trimEnd ? half : 0) : half
    if (!width) continue
    const u = shape === 'side' ? (turn % 2 ? j : i) : 0
    const frame = shape === 'side' ? (u % 4 + 4) % 4 * T : swatch + (shape === 'outer' ? half : 0)
    p.ctx.save()
    p.ctx.translate(i * T + half, j * T + half)
    p.ctx.rotate(turn * Math.PI / 2)
    p.ctx.drawImage(sheet, frame + start, edgeRows.indexOf(edge as EdgeKey) * half, width, half, start - half, -half, width, half)
    p.ctx.restore()
  }
}

type Decor = NonNullable<Island['decor']>[number]
function artOf(d: Pick<Decor, 'asset'>) {
  if (!Object.hasOwn(decorArt, d.asset)) throw Error('Missing Lotus decoration: ' + d.asset)
  return decorArt[d.asset]
}

/** Where a decoration's picture goes, in pixels. It can be larger than its box. */
function pictureBox(d: Pick<Decor, 'asset' | 'x' | 'y' | 'w' | 'h'>) {
  const { rect, size, tiles, drop = 0, resize } = artOf(d)
  let [w, h] = size ?? [rect[2], rect[3]]
  if (resize) w *= d.w / tiles[0]
  if (resize === 'both') h *= d.h / tiles[1]
  return { x: (d.x + d.w / 2) * T - w / 2, y: (d.y + d.h) * T - h + drop, w, h }
}

/** Draw one decoration in its box. The editor uses this for previews too. */
export function drawDecor(p: Pixels, sheets: Pick<Landscape, 'village' | 'props' | 'decor'>, d: Pick<Decor, 'asset' | 'x' | 'y' | 'w' | 'h'>) {
  const { sheet, rect } = artOf(d)
  const { x, y, w, h } = pictureBox(d)
  p.ctx.drawImage(sheets[sheet as 'decor'], ...rect, x, y, w, h)
}

function decorate(p: Pixels, sheets: Landscape, map: Island, i: number, j: number, id: string, dusk: boolean) {
  const x = i * T, y = j * T, n = noise(i, j)
  const plant = (cell: number, size: number, bottom = T) =>
    p.ctx.drawImage(sheets.scenery, cell % 4 * 32, Math.floor(cell / 4) * 32, 32, 32,
      x + (T - size) / 2, y + bottom - size, size, size)
  if (id === 'tree') {
    const tree = dusk ? [4, 4, 7, 3][n % 4] : [2, 3, 5, 3][n % 4]
    plant(tree, tree === 5 || tree === 7 ? 22 : 28)
  }
  if (id === 'palm') plant(dusk ? 4 : n % 2, 32)
  if (id === 'rock') plant(n % 2 ? 6 : 7, 20)
  if (id === 'flowers') plant(8 + n % 2, 14, 13)
  if (id === 'lotus_water' && n % 3 === 0) plant(10, dusk ? 16 : 12, 13)
  if (id === 'sand' && n % 11 === 0) plant(11, 12, 12)
  if (deck(id)) {
    for (const dx of [-1, 1]) {
      if (tileAt(map, i + dx, j) === id) continue
      fixture(p, sheets.village, 'post', x + (dx === 1 ? 10 : -2), y - 3)
    }
  }
}

export function terrain(map: Island, sheets: Landscape) {
  const indoor = !!map.indoor
  if (map.tileset !== undefined && !isLotusTileset(map.tileset)) throw Error('Missing Lotus tileset: ' + map.tileset)
  if (map.outside !== undefined && !isLotusOutside(map.outside)) throw Error('Missing Lotus outside: ' + map.outside)
  const kit = kitKey(map.tileset)
  const mood: Mood = kit ? kits[kit].mood : Object.values(map.legend).some(tile => tile.asset === 'tile.petals') ? 'dusk' : 'day'
  const dusk = mood === 'dusk'
  const outside: LotusOutside = map.outside ?? (indoor ? 'darkness' : 'water')
  const surroundGround = outside === 'darkness' ? null : surface(outside, indoor, dusk)
  // Leave space for the tree crowns and shoreline at the outer map boundary.
  const pad = indoor ? 0 : T
  const layer = pixels(map.width * T + pad * 2, map.height * T + pad * 2)
  layer.ctx.translate(pad, pad)
  const decor = map.decor ?? legacyDecor(map)
  // A whole building or bench stands in for the plain tiles that carry its walking rules.
  const replaced = new Set<string>()
  for (const d of decor) {
    if (!artOf(d).replaces) continue
    for (let j = d.y; j < d.y + d.h; j++) for (let i = d.x; i < d.x + d.w; i++) replaced.add(i + ',' + j)
  }
  const around = (i: number, j: number) => baseAt(map, i, j) || (outside === 'darkness' || outside === 'water' ? '' : outside)
  const waves: { x: number, y: number, offset: number }[] = []
  const margin = pad / T
  for (let j = -margin; j < map.height + margin; j++) for (let i = -margin; i < map.width + margin; i++) {
    const id = baseAt(map, i, j) || (outside === 'darkness' ? '' : outside)
    if (!id) continue
    const plain = replaced.has(i + ',' + j) && ['roof', 'wall', 'door'].includes(id)
    texture(layer, sheets.environment, surface(plain ? indoor ? 'floor' : 'grass' : id, indoor, dusk), i * T, j * T)
    const self = materialOf(id, indoor)
    borders(layer, sheets.edges, i, j, (dx, dy) => edgeBetween(mood, self, materialOf(around(i + dx, j + dy), indoor)))
    if (id === 'water') waves.push({ x: i * T, y: j * T, offset: noise(i, j) })
  }
  for (let j = 0; j < map.height; j++) for (let i = 0; i < map.width; i++) {
    decorate(layer, sheets, map, i, j, tileAt(map, i, j), dusk)
  }
  // A counter with nothing on it. Older rooms always got a stall or bench instead.
  if (map.decor) for (let j = 0; j < map.height; j++) for (let i = 0; i < map.width; i++) {
    if (tileAt(map, i, j) !== 'counter' || replaced.has(i + ',' + j)) continue
    const joined = (dx: number) => tileAt(map, i + dx, j) === 'counter' && !replaced.has(i + dx + ',' + j)
    const x = counterArt.x[joined(-1) ? joined(1) ? 2 : 3 : joined(1) ? 1 : 0]
    layer.ctx.drawImage(sheets.decor, x, counterArt.y, T, T, i * T, j * T, T, T)
  }
  for (const d of decor) drawDecor(layer, sheets, d)
  // Waves and sparkles move over the finished room, so keep them off anything standing in the water.
  const covers = decor.map(pictureBox)
  const ripples = waves.filter(({ x, y }) => !covers.some(box => box.x < x + 14 && box.x + box.w > x && box.y < y + 12 && box.y + box.h > y + 4))

  return (p: Pixels, x: number, y: number, frame: number) => {
    const { width, height } = p.canvas
    if (surroundGround === null) {
      // Surround the room with the dark interior of the doorway.
      fixture(p, sheets.village, 'surround', x, y, width, height)
    } else {
      for (let v = Math.floor(y / swatch) * swatch; v < y + height; v += swatch)
        for (let u = Math.floor(x / swatch) * swatch; u < x + width; u += swatch)
          texture(p, sheets.environment, surroundGround, u, v, swatch)
    }
    p.ctx.drawImage(layer.canvas, -pad, -pad)
    for (const wave of ripples) {
      const phase = (frame + wave.offset) % 43
      if (phase < 3) fixture(p, sheets.village, 'wave', wave.x + phase, wave.y + 6, 12, 5)
      if (phase === 21 || phase === 22) fixture(p, sheets.village, 'sparkle', wave.x + 4, wave.y + 4, 8, 8)
    }
  }
}
