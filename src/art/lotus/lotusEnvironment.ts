import { TILE_SIZE as T } from '../../engine/types.ts'
import type { MapView } from '../../map/index.ts'
import { noise, pixels, type Pixels } from '../../map/pixels.ts'
import { drawSprite, type Sheets } from './characters.ts'

type Island = MapView['map']
type Landscape = Sheets & Record<'environment' | 'edges' | 'village', HTMLImageElement>

export const LOTUS_OUTSIDES = ['water', 'grass', 'sand', 'darkness', 'floor'] as const
export type LotusOutside = typeof LOTUS_OUTSIDES[number]
export const LOTUS_TILESETS = ['harbor_cove', 'lotus_village', 'teahouse_interior', 'sunlit_meadow', 'lotus_grove'] as const
export type LotusTileset = typeof LOTUS_TILESETS[number]

export function isLotusOutside(value: unknown): value is LotusOutside {
  return typeof value === 'string' && (LOTUS_OUTSIDES as readonly string[]).includes(value)
}

export function isLotusTileset(value: unknown): value is LotusTileset {
  return typeof value === 'string' && (LOTUS_TILESETS as readonly string[]).includes(value)
}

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
  boathouse: [0, 0, 112, 64], porthole: [112, 0, 16, 16], lantern: [112, 16, 16, 16],
  pillar: [112, 32, 8, 16], post: [120, 38, 8, 10], arrow: [112, 49, 16, 15],
  rug: [0, 64, 128, 48], workbench: [0, 120, 48, 24], workshop: [48, 112, 80, 32],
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

function neighborAt(map: Island, i: number, j: number, outside: LotusOutside) {
  return baseAt(map, i, j) || (outside === 'darkness' || outside === 'water' ? '' : outside)
}

// Each row has four north-facing 16×8 edges followed by a northwest 8×8
// corner. Rotate those PNG frames for the other sides. A diagonal gets a
// rounded corner only when neither of its two bordering sides is present.
function borders(p: Pixels, sheet: HTMLImageElement, map: Island, i: number, j: number, id: string, dusk: boolean, outside: LotusOutside) {
  function row(neighbor: string) {
    if (!neighbor || water(neighbor)) return -1
    if (id === 'path' && neighbor === 'sand') return 5
    if (!water(id)) return lawn(neighbor) ? 1 : -1
    if (deck(neighbor)) return 4
    if (dusk) return 3
    return id === 'lotus_water' || lawn(neighbor) ? 2 : 0
  }
  const sides = directions.map(([dx, dy]) => row(neighborAt(map, i + dx, j + dy, outside)))
  directions.forEach(([dx, dy], turn) => {
    const previous = (turn + 3) % 4
    const corner = sides[turn] < 0
    if (corner && sides[previous] >= 0) return
    const [px, py] = directions[previous]
    const edge = corner ? row(neighborAt(map, i + dx + px, j + dy + py, outside)) : sides[turn]
    if (edge < 0) return
    const width = corner ? T / 2 : T
    const u = corner ? swatch : (Math.abs(dx ? j : i) % 4) * T
    p.ctx.save()
    p.ctx.translate(i * T + T / 2, j * T + T / 2)
    p.ctx.rotate(turn * Math.PI / 2)
    p.ctx.drawImage(sheet, u, edge * 8, width, 8, -T / 2, -T / 2, width, 8)
    p.ctx.restore()
  })
}

// Fit a complete prop to its rectangle in the map, anchored to its bottom edge.
function building(p: Pixels, sheets: Landscape, map: Island, i: number, j: number, id: string) {
  if (tileAt(map, i - 1, j) === id || tileAt(map, i, j - 1) === id) return
  let w = 1, h = 1
  while (tileAt(map, i + w, j) === id) w++
  while (tileAt(map, i, j + h) === id) h++
  const x = i * T, y = j * T
  if (id === 'roof') {
    while (tileAt(map, i, j + h) === 'wall') h++
    // Keep the modular roof and wall tiles for buildings without a central entrance.
    if (tileAt(map, i + Math.floor(w / 2), j + h - 1) !== 'door') return
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) {
      texture(p, sheets.environment, 'grass', x + dx * T, y + dy * T)
    }
    fixture(p, sheets.village, 'boathouse', x, y, w * T, h * T)
  } else if (id === 'rug') {
    fixture(p, sheets.village, 'rug', x, y, w * T, h * T)
  } else if (map.indoor) {
    fixture(p, sheets.village, 'workbench', x, y + h * T - 24, w * T)
  } else {
    drawSprite(p, sheets, 'prop.stall', x + w * T / 2, y + h * T)
  }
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
  if (id === 'roof' || id === 'counter' || id === 'rug') building(p, sheets, map, i, j, id)
  if (id === 'wall' && map.indoor) {
    if (j === 0 || j === map.height - 1) {
      if (i % 3 === 0) fixture(p, sheets.village, i % 2 ? 'porthole' : 'lantern', x, y)
    } else if (j % 3 === 0) fixture(p, sheets.village, 'lantern', x, y)
    else fixture(p, sheets.village, 'pillar', x + 4, y)
  }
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
  const dusk = map.tileset !== undefined
    ? map.tileset === 'lotus_grove'
    : Object.values(map.legend).some(tile => tile.asset === 'tile.petals')
  const outside: LotusOutside = map.outside ?? (indoor ? 'darkness' : 'water')
  const surroundGround = outside === 'darkness' ? null : surface(outside, indoor, dusk)
  // Leave space for the tree crowns and shoreline at the outer map boundary.
  const pad = indoor ? 0 : T
  const layer = pixels(map.width * T + pad * 2, map.height * T + pad * 2)
  layer.ctx.translate(pad, pad)
  const waves: { x: number, y: number, offset: number }[] = []
  const margin = pad / T
  for (let j = -margin; j < map.height + margin; j++) for (let i = -margin; i < map.width + margin; i++) {
    const id = baseAt(map, i, j) || (outside === 'darkness' ? '' : outside)
    if (!id) continue
    texture(layer, sheets.environment, surface(id, indoor, dusk), i * T, j * T)
    if (water(id) || id === 'path' || id === 'sand') borders(layer, sheets.edges, map, i, j, id, dusk, outside)
    if (id === 'water') waves.push({ x: i * T, y: j * T, offset: noise(i, j) })
  }
  for (let j = 0; j < map.height; j++) for (let i = 0; i < map.width; i++) {
    decorate(layer, sheets, map, i, j, tileAt(map, i, j), dusk)
  }
  if (indoor && map.width >= 5 && tileAt(map, Math.floor(map.width / 2), 0) === 'wall') {
    fixture(layer, sheets.village, 'workshop', (map.width * T - 80) / 2, 0, 80, 20)
  }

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
    for (const wave of waves) {
      const phase = (frame + wave.offset) % 43
      if (phase < 3) fixture(p, sheets.village, 'wave', wave.x + phase, wave.y + 6, 12, 5)
      if (phase === 21 || phase === 22) fixture(p, sheets.village, 'sparkle', wave.x + 4, wave.y + 4, 8, 8)
    }
  }
}
