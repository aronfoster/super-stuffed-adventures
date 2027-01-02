/**
 * The named sets of tiles a room can be painted with. Categories and labels come from `src/art/lotus/kits.ts`.
 *
 * Each kind of tile has one letter in every set. Switching sets leaves the painted letters alone: a tile the new set
 * lacks keeps its letter, look and rules, so switching back returns the room exactly as it was. No DOM.
 */
import { kitKey, kits } from '../../src/art/lotus/kits.ts'

const standard = {
  water: { char: 'w', solid: true },
  sand: { char: '.' },
  grass: { char: ',' },
  clover: { char: ';' },
  path: { char: 'p', rate: 0.5 },
  dock: { char: 'd', rate: 0.5 },
  bridge: { char: '=', rate: 0.5 },
  cliff: { char: '^', solid: true },
  tree: { char: 'T', solid: true },
  palm: { char: 'P', solid: true },
  rock: { char: 'R', solid: true },
  flowers: { char: 'f' },
  roof: { char: 'A', solid: true },
  wall: { char: '#', solid: true },
  door: { char: 'D' },
  counter: { char: 'C', solid: true },
  floor: { char: '_' },
  rug: { char: 'r' },
  marble: { char: 'm', rate: 0.5 },
  petals: { char: '*' },
}

const kitTiles = {
  beach: { ground: 'sand', tiles: ['water', 'sand', 'grass', 'path', 'dock', 'cliff', 'tree', 'palm', 'rock', 'flowers'] },
  village: { ground: 'grass', tiles: ['grass', 'path', 'water', 'bridge', 'cliff', 'tree', 'palm', 'flowers', 'roof', 'wall', 'door', 'counter'] },
  interior: { ground: 'floor', indoor: true, tiles: ['wall', 'floor', 'counter', 'door'] },
  meadow: { ground: 'grass', tiles: ['grass', 'clover', 'path', 'water', 'bridge', 'cliff', 'tree', 'rock', 'flowers'] },
  ruins: { ground: 'grass', tiles: ['grass', 'marble', 'petals', 'water', 'bridge', 'cliff', 'tree', 'flowers'] },
}
const fallbackKit = { ground: 'grass', tiles: ['grass', 'path', 'water', 'cliff', 'tree', 'flowers'] }

/** `map.tileset` holds one of these category keys (or a legacy room key mapped via `kitKey`). */
export const tilesets = Object.fromEntries(Object.entries(kits).map(([id, kit]) => [
  id,
  { name: kit.name, ...(kitTiles[id] ?? fallbackKit) },
]))

const define = name => {
  const { char, ...rules } = standard[name]
  return { asset: `tile.${name}`, ...rules }
}
const sameTile = (a, b) => a.asset === b.asset && !!a.solid === !!b.solid && (a.rate ?? 1) === (b.rate ?? 1)
  && [a, b].every(tile => Object.keys(tile).every(key => ['asset', 'solid', 'rate'].includes(key)))
const isStandard = tile => {
  const name = tile.asset.replace(/^tile\./, '')
  return Object.hasOwn(standard, name) && sameTile(tile, define(name))
}

/** The letters of a set for a new room. */
export const legendOf = id => Object.fromEntries(tilesets[id].tiles.map(name => [standard[name].char, define(name)]))
/** The letter a new room is filled with unless someone picks another. */
export const groundOf = id => standard[tilesets[id].ground].char

/** Which set a room uses. Rooms with old keys or no stored key are matched without rewriting them. */
export function tilesetOf(map) {
  const stored = kitKey(map.tileset)
  if (stored && Object.hasOwn(tilesets, stored)) return stored
  if (map.indoor) return 'interior'
  const assets = new Set(Object.values(map.legend).map(tile => tile.asset.replace(/^tile\./, '')))
  // The game already draws any older room that lists petals at dusk.
  if (assets.has('petals')) return 'ruins'
  const preferred = ['meadow', 'beach', 'village']
  const candidates = [
    ...preferred.filter(id => Object.hasOwn(tilesets, id)),
    ...Object.keys(tilesets).filter(id => !preferred.includes(id) && !tilesets[id].indoor && kits[id]?.mood !== 'dusk'),
  ]
  let best
  for (const id of candidates) {
    const { tiles } = tilesets[id]
    const shared = tiles.filter(name => assets.has(name)).length
    const score = shared / (tiles.length + assets.size - shared)
    if (!best || score > best.score) best = { id, score }
  }
  return best.id
}

/** Every letter that can be painted: the room's set in order, then anything else the room still lists. */
export function paletteOf(map) {
  const chars = Object.keys(map.legend)
  const rank = char => {
    const at = tilesets[tilesetOf(map)].tiles.findIndex(name => sameTile(map.legend[char], define(name)))
    return at < 0 ? Infinity : at
  }
  const ranks = new Map(chars.map(char => [char, rank(char)]))
  return chars.sort((a, b) => ranks.get(a) === ranks.get(b) ? 0 : ranks.get(a) - ranks.get(b))
}

// No digits: objects sort those keys first, which would reorder the file.
const spares = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ~!$%&()+-/:<>?@[]_{|}']

const solidChars = { grass: 'G', sand: 'S', floor: 'F', marble: 'M' }
/** What a tile is apart from its walking rules. */
const pictureOf = ({ solid, rate, ...tile }) => JSON.stringify(Object.entries(tile).sort(([a], [b]) => a < b ? -1 : 1))

/** The letter of the solid tile that looks the same, added to the legend if the room has none. */
export function solidTwin(map, char) {
  const tile = map.legend[char]
  if (tile.solid) return char
  const found = Object.keys(map.legend).find(other => map.legend[other].solid && pictureOf(map.legend[other]) === pictureOf(tile))
  if (found) return found
  const taken = new Set([...Object.keys(map.legend), ...map.tiles.flatMap(row => [...row])])
  const usual = new Set(Object.values(standard).map(({ char }) => char))
  // Leave the usual letters free for a later change of tileset while there are others.
  const letter = [solidChars[tile.asset.replace(/^tile\./, '')], ...spares.filter(char => !usual.has(char)), ...spares].find(char => char && !taken.has(char))
  if (!letter) throw new Error('This room has no letters left for more tiles.')
  const { rate, ...rest } = tile
  map.legend[letter] = { ...rest, solid: true }
  return letter
}

/** Ground that is normally open but blocks here. */
export const isBlockedGround = tile => {
  const name = tile?.asset.replace(/^tile\./, '')
  return !!tile?.solid && Object.hasOwn(standard, name) && !standard[name].solid
}

/** Only unused standard tiles can be removed or replaced, even when returning to a saved set. */
function retainedTiles({ legend, tiles }) {
  const used = new Set(tiles.flatMap(row => [...row]))
  return Object.entries(legend).filter(([char, tile]) => used.has(char) || !isStandard(tile))
}

function switchLegend(legend, kept, id) {
  const taken = new Set(kept.map(([char]) => char))
  const next = []
  for (const name of tilesets[id].tiles) {
    const tile = define(name)
    const match = kept.find(([, old]) => sameTile(old, tile)) ?? Object.entries(legend).find(([char, old]) => !taken.has(char) && sameTile(old, tile))
    const char = match?.[0] ?? [standard[name].char, ...spares].find(char => !taken.has(char))
    if (!char) throw new Error('This room has no letters left for more tiles.')
    taken.add(char)
    next.push([char, match?.[1] ?? tile])
  }
  return Object.fromEntries([...next, ...kept.filter(([char]) => !next.some(([other]) => other === char))])
}

/**
 * The same room with another set. No painted tile, object or exit changes. `original` is the room as last saved:
 * going back to its set also brings back its exact letters and order, so nothing is left to save.
 */
export function withTileset(map, id, original) {
  if (!Object.hasOwn(tilesets, id)) throw new Error('Choose one of the tilesets.')
  const { name, indoor, tileset, outside, tiles, legend, ...rest } = map
  const kept = retainedTiles(map)
  const next = {
    name,
    ...(tilesets[id].indoor && { indoor: true }),
    tileset: id,
    ...(outside !== undefined && { outside }),
    tiles,
    legend: switchLegend(legend, kept, id),
    ...rest,
  }
  if (!original || tilesetOf(original) !== id || ![undefined, id].includes(original.tileset)) return next

  if (Object.hasOwn(original, 'indoor')) next.indoor = original.indoor
  else delete next.indoor
  const extra = kept.filter(([char]) => !Object.hasOwn(original.legend, char))
  const clash = kept.some(([char, tile]) => Object.hasOwn(original.legend, char) && JSON.stringify(tile) !== JSON.stringify(original.legend[char]))
  if (!clash) next.legend = { ...structuredClone(original.legend), ...Object.fromEntries(extra) }
  // An older room goes without a stored set again, unless a tile painted meanwhile would make it look like another.
  if (!Object.hasOwn(original, 'tileset') && tilesetOf({ ...next, tileset: undefined }) === id) delete next.tileset
  return Object.fromEntries([...new Set([...Object.keys(original), ...Object.keys(next)])]
    .filter(key => Object.hasOwn(next, key)).map(key => [key, next[key]]))
}

/** The same room with other terrain beyond its edges. An empty choice goes back to the game's default. */
export function withOutside(map, value) {
  const { name, indoor, tileset, outside, ...rest } = map
  if (!value) {
    const next = { ...map }
    delete next.outside
    return next
  }
  if (Object.hasOwn(map, 'outside')) return { ...map, outside: value }
  return { name, ...(indoor !== undefined && { indoor }), ...(tileset !== undefined && { tileset }), outside: value, ...rest }
}
