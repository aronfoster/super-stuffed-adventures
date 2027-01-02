import type { DecorDef } from '../../engine/types.ts'

/**
 * The one list of Lotus tilesets, borders and decorations. The game and the room editor both read it.
 * A tileset is a general category. Rooms keep their own names, and any room may use any decoration.
 */
export const kits = {
  beach: { name: 'Beach', mood: 'day' },
  village: { name: 'Village', mood: 'day' },
  interior: { name: 'Interior', mood: 'day' },
  meadow: { name: 'Meadow', mood: 'day' },
  ruins: { name: 'Ruins', mood: 'dusk' },
} as const
export type KitKey = keyof typeof kits
export type Mood = typeof kits[KitKey]['mood']

/** Tilesets were first named after rooms. Files and drafts that say so still open and look the same. */
export const oldKits: Readonly<Record<string, KitKey>> = {
  harbor_cove: 'beach', lotus_village: 'village', teahouse_interior: 'interior', sunlit_meadow: 'meadow', lotus_grove: 'ruins',
}

/** The current key for a stored tileset, or undefined if there is no such set. */
export function kitKey(value: unknown): KitKey | undefined {
  if (typeof value !== 'string') return undefined
  if (Object.hasOwn(kits, value)) return value as KitKey
  return Object.hasOwn(oldKits, value) ? oldKits[value] : undefined
}

/** PNG sheets that map drawing needs, each `lotus-<name>.png`. */
export const SHEETS = ['environment', 'edges', 'scenery', 'village', 'field', 'party', 'villagers', 'props', 'enemies', 'boss', 'decor'] as const
export type SheetKey = typeof SHEETS[number]

// ---------------------------------------------------------------- borders

/**
 * Rows of the edge sheet, 8 px each: four 16 px north sides, then an inner and an outer northwest corner.
 * Each is drawn inside the tile that the second half of its comment names.
 */
export const edgeRows = [
  'surf', // shore in water
  'grass', // grass on a path or sand
  'riverbank', // grass in water
  'marble_water', // marble in night water
  'pier', // deck in water
  'sand', // sand on a path
  'grass_clover',
  'petals', // petals on marble
  'shade', // night grass on marble, petals, a path or sand
  'cliff', // cliff on ground
  'crag', // night cliff on ground
  'wall', // wall on a floor
  'cliff_water',
  'crag_water',
  'shade_water', // night grass in water
] as const
export type EdgeKey = typeof edgeRows[number]
type EdgeTable = Record<string, Record<string, EdgeKey | null>>

// The outer key is the ground that gets the border, the inner one its neighbor, and * any other neighbor.
// List each pair one way around, so a join never gets two borders.
const dayWater = { water: null, lotus_water: null, deck: 'pier', cliff: 'cliff_water' } as const
const nightWater = { water: null, lotus_water: null, deck: 'pier', cliff: 'crag_water', grass: 'shade_water', clover: 'shade_water', '*': 'marble_water' } as const
const edges: Record<Mood, EdgeTable> = {
  day: {
    water: { ...dayWater, grass: 'riverbank', clover: 'riverbank', '*': 'surf' },
    lotus_water: { ...dayWater, '*': 'riverbank' },
    path: { sand: 'sand', grass: 'grass', clover: 'grass', cliff: 'cliff' },
    sand: { grass: 'grass', clover: 'grass', cliff: 'cliff' },
    clover: { grass: 'grass_clover', cliff: 'cliff' },
    grass: { cliff: 'cliff' },
    marble: { petals: 'petals', grass: 'grass', clover: 'grass', cliff: 'cliff' },
    petals: { grass: 'grass', clover: 'grass', cliff: 'cliff' },
    floor: { wall: 'wall' },
  },
  dusk: {
    water: nightWater,
    lotus_water: nightWater,
    path: { sand: 'sand', grass: 'shade', clover: 'shade', cliff: 'crag' },
    sand: { grass: 'shade', clover: 'shade', cliff: 'crag' },
    clover: { grass: 'grass_clover', cliff: 'crag' },
    grass: { cliff: 'crag' },
    marble: { petals: 'petals', grass: 'shade', clover: 'shade', cliff: 'crag' },
    petals: { grass: 'shade', clover: 'shade', cliff: 'crag' },
    floor: { wall: 'wall' },
  },
}

/** The border drawn inside `self` where it meets `neighbor`. An empty neighbor is open darkness. */
export function edgeBetween(mood: Mood, self: string, neighbor: string): EdgeKey | null {
  if (!neighbor || neighbor === self) return null
  const row = Object.hasOwn(edges[mood], self) ? edges[mood][self] : undefined
  if (!row) return null
  return Object.hasOwn(row, neighbor) ? row[neighbor] : row['*'] ?? null
}

// ---------------------------------------------------------------- decorations

export interface DecorArt {
  label: string
  /** Where the editor lists it. */
  group: KitKey
  sheet: SheetKey
  rect: readonly [x: number, y: number, w: number, h: number]
  /** Drawn size in map pixels, if not the size on the sheet. */
  size?: readonly [w: number, h: number]
  /** The box it needs in a room. The picture is centered there and stands on the bottom edge. */
  tiles: readonly [w: number, h: number]
  /** Something to walk over, such as a rug. Other decorations belong on solid tiles. */
  flat: boolean
  /** Columns of the box that stay open at the bottom, such as the way through an arch. */
  open?: readonly number[]
  /** Pixels to lower the picture below its box. */
  drop?: number
  /** Stretches with its box. Anything else keeps its size. */
  resize?: 'both' | 'width'
  /** Takes the place of roof, wall, door and counter tiles in its box. They keep their walking rules. */
  replaces?: boolean
}

const part = (group: KitKey, flat: boolean, label: string, rect: DecorArt['rect'], open?: number[]): DecorArt =>
  ({ label, group, sheet: 'decor', rect, tiles: [Math.ceil(rect[2] / 16), Math.ceil(rect[3] / 16)], flat, ...(open && { open }) })
const flat = true, standing = false

export const decorArt: Record<string, DecorArt> = {
  'decor.boathouse': { label: 'Boathouse', group: 'village', sheet: 'village', rect: [0, 0, 112, 64], tiles: [7, 4], flat: false, resize: 'both', replaces: true },
  'decor.stall': { label: 'Market stall', group: 'village', sheet: 'props', rect: [192, 128, 64, 64], size: [48, 48], tiles: [3, 3], flat: false, replaces: true },
  'decor.rug': { label: 'Compass rug', group: 'interior', sheet: 'village', rect: [0, 64, 128, 48], tiles: [8, 3], flat: true, resize: 'both' },
  'decor.workbench': { label: 'Workbench', group: 'interior', sheet: 'village', rect: [0, 120, 48, 24], tiles: [3, 2], flat: false, resize: 'width', replaces: true },
  'decor.workshop_banner': { label: 'Workshop banner', group: 'interior', sheet: 'village', rect: [48, 112, 80, 32], size: [80, 20], tiles: [6, 1], flat: false, drop: 4 },
  'decor.porthole': { label: 'Porthole', group: 'interior', sheet: 'village', rect: [112, 0, 16, 16], tiles: [1, 1], flat: false },
  'decor.lantern': { label: 'Wall lantern', group: 'interior', sheet: 'village', rect: [112, 16, 16, 16], tiles: [1, 1], flat: false },
  'decor.pillar': { label: 'Wall pillar', group: 'interior', sheet: 'village', rect: [112, 32, 8, 16], tiles: [1, 1], flat: false },

  'decor.driftwood': part('beach', standing, 'Driftwood', [0, 0, 32, 16]),
  'decor.tidepool': part('beach', flat, 'Tide pool', [32, 0, 32, 32]),
  'decor.parasol': part('beach', standing, 'Parasol', [64, 0, 32, 32]),
  'decor.barrel': part('beach', standing, 'Barrel', [96, 0, 16, 24]),
  'decor.rope': part('beach', flat, 'Rope', [112, 0, 16, 16]),
  'decor.seaweed': part('beach', flat, 'Seaweed', [128, 0, 16, 16]),
  'decor.pebbles': part('beach', flat, 'Pebbles', [144, 0, 16, 16]),
  'decor.towel': part('beach', flat, 'Towel', [160, 0, 16, 32]),
  'decor.sandcastle': part('beach', standing, 'Sandcastle', [176, 0, 16, 16]),

  'decor.flower_bed_left': part('village', standing, 'Flower bed, left', [0, 32, 16, 16]),
  'decor.flower_bed_middle': part('village', standing, 'Flower bed, middle', [16, 32, 16, 16]),
  'decor.flower_bed_right': part('village', standing, 'Flower bed, right', [32, 32, 16, 16]),
  'decor.fence_left': part('village', standing, 'Fence, left', [48, 32, 16, 16]),
  'decor.fence_middle': part('village', standing, 'Fence, middle', [64, 32, 16, 16]),
  'decor.fence_right': part('village', standing, 'Fence, right', [80, 32, 16, 16]),
  'decor.fence_side': part('village', standing, 'Fence, going up', [96, 32, 16, 16]),
  'decor.crate': part('village', standing, 'Crate', [96, 48, 16, 16]),
  'decor.lantern_post': part('village', standing, 'Lantern post', [112, 32, 16, 32]),
  'decor.bench': part('village', standing, 'Bench', [128, 32, 32, 16]),
  'decor.well': part('village', standing, 'Well', [160, 32, 32, 32]),

  'decor.table': part('interior', standing, 'Table', [0, 64, 32, 32]),
  'decor.stool': part('interior', standing, 'Stool', [32, 64, 16, 16]),
  'decor.bookshelf': part('interior', standing, 'Bookshelf', [48, 64, 32, 32]),
  'decor.cabinet': part('interior', standing, 'Cabinet', [80, 64, 16, 32]),
  'decor.plant': part('interior', standing, 'Plant', [96, 64, 16, 32]),
  'decor.window': part('interior', standing, 'Window', [112, 64, 16, 16]),
  'decor.rug_round': part('interior', flat, 'Round rug', [128, 64, 32, 32]),
  'decor.bed': part('interior', standing, 'Bed', [160, 64, 16, 32]),
  'decor.hearth': part('interior', standing, 'Hearth', [176, 64, 32, 32]),
  'decor.mat': part('interior', flat, 'Mat', [208, 64, 32, 16]),

  'decor.tall_grass': part('meadow', flat, 'Tall grass', [0, 96, 16, 16]),
  'decor.reeds': part('meadow', standing, 'Reeds', [16, 96, 16, 32]),
  'decor.mushrooms': part('meadow', flat, 'Mushrooms', [32, 96, 16, 16]),
  'decor.log': part('meadow', standing, 'Log', [48, 96, 32, 16]),
  'decor.stump': part('meadow', standing, 'Stump', [80, 96, 16, 16]),
  'decor.stones': part('meadow', flat, 'Stones', [96, 96, 16, 16]),
  'decor.flowers_blue': part('meadow', flat, 'Blue flowers', [112, 96, 16, 16]),
  'decor.flowers_gold': part('meadow', flat, 'Gold flowers', [128, 96, 16, 16]),
  'decor.bush': part('meadow', standing, 'Bush', [144, 96, 32, 32]),
  'decor.berry_bush': part('meadow', standing, 'Berry bush', [176, 96, 16, 16]),

  'decor.column': part('ruins', standing, 'Column', [0, 128, 16, 48]),
  'decor.column_broken': part('ruins', standing, 'Broken column', [16, 128, 16, 32]),
  'decor.arch': part('ruins', standing, 'Arch', [32, 128, 48, 48], [1]),
  'decor.ruin_wall': part('ruins', standing, 'Ruin wall', [80, 128, 32, 32]),
  'decor.steps': part('ruins', flat, 'Steps', [112, 128, 32, 16]),
  'decor.fallen_column': part('ruins', standing, 'Fallen column', [112, 144, 32, 16]),
  'decor.urn': part('ruins', standing, 'Urn', [144, 128, 16, 32]),
  'decor.brazier': part('ruins', standing, 'Brazier', [160, 128, 16, 32]),
  'decor.cracks': part('ruins', flat, 'Cracks', [176, 128, 16, 16]),
  'decor.moss': part('ruins', flat, 'Moss', [192, 128, 16, 16]),
  'decor.rubble': part('ruins', flat, 'Rubble', [208, 128, 16, 16]),
}

/** Left edges on the decor sheet of a plain counter: alone, left end, middle and right end. */
export const counterArt = { x: [192, 208, 224, 240], y: 32 } as const

export interface DecorRoom {
  indoor?: boolean
  tiles: string[]
  legend: Record<string, { asset: string }>
  decor?: DecorDef[]
}

/**
 * What a room without a `decor` list shows: pictures worked out from its tiles, as every room did at first.
 * The editor starts from this when the first decoration is added, so nothing disappears.
 */
export function legacyDecor({ indoor, tiles, legend }: DecorRoom, prefix = 'decor'): DecorDef[] {
  const width = tiles[0]?.length ?? 0, height = tiles.length
  const at = (x: number, y: number) => legend[tiles[y]?.[x]]?.asset.slice(5) ?? ''
  const list: DecorDef[] = []
  const add = (name: string, x: number, y: number, w: number, h: number) => {
    const asset = `decor.${name}`
    const { tiles: [natural], resize } = decorArt[asset]
    // Art that keeps its size gets its usual box, if that has the same center and fits. An odd gap can't.
    const left = x + (w - natural) / 2
    const box = resize || !Number.isInteger(left) || left < 0 || left + natural > width ? { x, w } : { x: left, w: natural }
    list.push({ id: `${prefix}_${name}_${x}_${y}`, asset, x: box.x, y, w: box.w, h })
  }

  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const id = at(x, y)
    if (id === 'wall' && indoor) {
      if (y === 0 || y === height - 1) {
        if (x % 3 === 0) add(x % 2 ? 'porthole' : 'lantern', x, y, 1, 1)
      } else add(y % 3 === 0 ? 'lantern' : 'pillar', x, y, 1, 1)
    }
    if (!['roof', 'counter', 'rug'].includes(id) || at(x - 1, y) === id || at(x, y - 1) === id) continue
    let w = 1, h = 1
    while (at(x + w, y) === id) w++
    while (at(x, y + h) === id) h++
    if (id === 'rug') add('rug', x, y, w, h)
    else if (id === 'roof') {
      while (at(x, y + h) === 'wall') h++
      // A building without a central door keeps its plain roof and wall tiles.
      if (at(x + Math.floor(w / 2), y + h - 1) === 'door') add('boathouse', x, y, w, h)
    } else {
      // These stand on the counter and rise behind it.
      const tall = Math.min(y + h, indoor ? 2 : 3)
      add(indoor ? 'workbench' : 'stall', x, y + h - tall, w, tall)
    }
  }
  if (indoor && width >= 5 && at(Math.floor(width / 2), 0) === 'wall') add('workshop_banner', 0, 0, width, 1)
  return list
}
