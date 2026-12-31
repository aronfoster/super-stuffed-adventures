import { LOTUS_ENVIRONMENT_FRAMES } from './lotusEnvironment.ts'
import { TILE_SIZE as T, type Dir, type EntityView } from '../../engine/types.ts'
import type { MapView } from '../../map/index.ts'
import { pixels, noise, type Pixels } from '../../map/pixels.ts'
import { drawBaba, drawFriend } from './characters.ts'
import { lotus, palm } from './scenery.ts'

type Island = MapView['map']
const water = (id: string) => id === 'water' || id === 'lotus_water'
const tileAt = (map: Island, x: number, y: number) => map.legend[map.tiles[y]?.[x]]?.asset.slice(5)

export async function loadAtlas() {
  const image = new Image()
  image.src = `${import.meta.env.BASE_URL}lotus-environment.png`
  await image.decode()
  return image
}

function stamp(p: Pixels, atlas: HTMLImageElement, asset: string, x: number, y: number) {
  const frame = LOTUS_ENVIRONMENT_FRAMES[asset]
  if (!frame) return false
  const [u, v, w, h] = frame
  p.ctx.drawImage(atlas, u, v, w, h, x - Math.floor(w / 2), y - h, w, h)
  return true
}

function glint({ box }: Pixels, x: number, y: number, frame: number) {
  const t = (frame + noise(x, y)) % 19
  if (t >= 9) return
  box('#c7ffef', x - 2 + Math.floor(t / 3), y, 3)
  if (t > 2 && t < 6) {
    box('#fffde4', x, y - 2, 1, 5)
    box('#fffde4', x - 2, y, 5)
  }
}

export function surf(p: Pixels, frame: number) {
  const { width, height } = p.canvas
  for (let x = 0; x < width; x += 8)
    glint(p, x, Math.floor(height * .56) + noise(x, 2) % Math.floor(height * .16), frame)
}

export function sea(p: Pixels, x: number, y: number, frame: number, land: HTMLCanvasElement) {
  const { width, height } = p.canvas
  p.box('#18b6ba', x, y, width, height)
  for (let v = Math.floor(y / T) * T; v < y + height; v += T) {
    for (let u = Math.floor(x / T) * T; u < x + width; u += T) {
      if (v >= 0 && v < land.height && u >= 0 && u < land.width) continue
      const n = noise(u, v)
      p.box('#38d6cd', u + n % 8, v + 3, 6)
      p.box('#149eb0', u + 2, v + 9 + n % 5, 3 + n % 7)
      glint(p, u + 8, v + 8, frame)
    }
  }
}

function shore(p: Pixels, map: Island, i: number, j: number) {
  const { box } = p
  const x = i * T, y = j * T
  const n = noise(i, j)
  // Round the shallows around exposed corners, including diagonally adjacent sand.
  const banks: number[][] = []
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const id = tileAt(map, i + dx, j + dy)
    if (id && !water(id) && id !== 'bridge' && id !== 'dock') banks.push([dx, dy])
  }
  box('#18b6ba', x, y, T, T)
  if (banks.length) for (let u = 0; u < T; u++) for (let v = 0; v < T; v++) {
    let depth = T
    for (const [dx, dy] of banks) {
      const a = dx ? dx < 0 ? u : 15 - u : 0
      const b = dy ? dy < 0 ? v : 15 - v : 0
      depth = Math.min(depth, Math.sqrt(a * a + b * b))
    }
    depth += Math.sin((x + u + y + v) / 4)
    if (depth < 12) box(depth < 1 ? '#ffeba6' : depth < 3 ? '#fffcee' : depth < 5 ? '#80eed2'
      : depth < 8 ? '#42d6c8' : '#25c5c3', x + u, y + v)
  }
  box('#9efcea', x + n % 8, y + 3, 3 + n % 4)
  box('#08879c55', x + 2, y + 9 + n % 5, 3 + n % 7)
}

function building(p: Pixels, map: Island, i: number, j: number, id: string) {
  const { box, oval } = p
  const x = i * T, y = j * T
  if (id === 'roof') {
    if (tileAt(map, i, j - 1) !== id) {
      box('#853a44', x, y, T, 3)
      box('#ffbd59', x, y + 1, T)
    }
    if (tileAt(map, i, j + 1) !== id) {
      box('#67394c', x, y + 12, T, 4)
      for (let k = 0; k < 16; k += 4) box('#ffad56', x + k, y + 12, 3, 2)
    }
  } else if (id === 'wall') {
    box('#c47753', x, y, T, T)
    box('#f4bb71', x + 1, y, T - 2, T - 1)
    box('#ffd787', x + 1, y + 2, T - 2, 9)
    if (map.indoor ? j === 0 && i % 3 === 0 : tileAt(map, i, j + 1) !== 'wall' && i % 2 === 0) {
      box('#743f49', x + 2, y + 1, 12, 11)
      box('#287186', x + 3, y + 2, 10, 8)
      box('#83e8dc', x + 4, y + 3, 7, 2)
      box('#ffd268', x + 7, y + 2, 2, 9)
      box('#ffaf66', x + 1, y + 11, 14, 2)
    } else if (map.indoor ? j % 3 === 1 && j < map.height - 1 : tileAt(map, i, j - 1) === 'roof' && i % 2) {
      box('#6a3343', x + 7, y, 2, 15)
      oval('#b6424e', x + 8, y + 8, 5, 5)
      oval('#ff7651', x + 8, y + 7, 4, 4)
      oval('#ffdd66', x + 7, y + 7, 2, 4)
    }
  } else if (id === 'counter') {
    box('#5a3343', x, y + 12, T, 4)
    box('#ecaa65', x, y + 12, T, 2)
    if (map.indoor) {
      oval('#823e46', x + 8, y + 8, 6, 3)
      oval('#ffeda4', x + 8, y + 7, 5, 3)
      oval('#bf5b3d', x + 8, y + 6, 3, 2)
    } else {
      for (let k = 0; k < 16; k += 4) {
        box('#78374b', x + k, y - 7, 4, 12)
        box(k % 8 ? '#fff7c8' : '#e95659', x + k, y - 6, 4, 10)
      }
      for (let k = 3; k < 16; k += 5) {
        oval('#994546', x + k, y + 8, 2, 3)
        oval(i % 2 ? '#ffb539' : '#fc6965', x + k, y + 8, 2)
        box('#57bc51', x + k, y + 5, 2)
      }
    }
  } else if (id === 'rug') {
    box('#ba4968', x, y, T, T)
    for (let k = 0; k < T; k++) {
      box('#e27379', x + k, y + Math.abs(8 - k))
      box('#e27379', x + k, y + 15 - Math.abs(8 - k))
    }
    if (tileAt(map, i, j - 1) !== id) box('#ffcf7b', x, y, T, 2)
    if (tileAt(map, i, j + 1) !== id) box('#ffcf7b', x, y + 14, T, 2)
    if (tileAt(map, i - 1, j) !== id) box('#ffcf7b', x, y, 2, T)
    if (tileAt(map, i + 1, j) !== id) box('#ffcf7b', x + 14, y, 2, T)
  }
}

export function terrain(map: Island, atlas: HTMLImageElement) {
  const p = pixels(map.width * T, map.height * T)
  const { box, oval } = p
  const details: (() => void)[] = []
  for (let j = 0; j < map.height; j++) for (let i = 0; i < map.width; i++) {
    const id = tileAt(map, i, j)
    const x = i * T, y = j * T, n = noise(i, j)
    const tile = (name: string) => stamp(p, atlas, 'tile.' + name, x + 8, y + T)
    if (water(id)) {
      shore(p, map, i, j)
      if (id === 'lotus_water' && n % 3) details.push(() => lotus(p, x + 8, y + 10 + n % 4))
      continue
    }
    const green = ['tree', 'grass', 'flowers', 'clover', 'petals'].includes(id)
    const base = map.indoor ? 'floor' : green ? 'grass' : 'sand'
    tile(base)
    if (id === 'palm' || (id === 'tree' && j > 0 && n % 5 === 0)) {
      details.push(() => {
        oval('#d69858', x + 8, y + 13, 8, 2)
        palm(p, x + 8, y + 13, n % 2 ? -4 : 4)
        if (green || tileAt(map, i - 1, j) === 'grass' || tileAt(map, i + 1, j) === 'grass') tile('flowers')
      })
    } else if (id === 'tree') {
      details.push(() => {
        oval('#327a58', x + 8, y + 12, 8, 3)
        if (n % 3 === 0) tile(id)
        else {
          oval('#177459', x + 8, y + 8, 8, 6)
          oval('#41a653', x + 8, y + 6, 8, 5)
          oval('#95d954', x + 6, y + 4, 6, 3)
          if (n % 4 === 1) lotus(p, x + 8, y + 6)
        }
      })
    } else if (id !== base && id !== 'petals') tile(id)
    if (id === 'dock') {
      box('#e7a55c', x, y, 16)
      for (const d of [-1, 1]) {
        if (tileAt(map, i + d, j) === id) continue
        const post = x + (d === 1 ? 13 : 2)
        box('#6d3843', post - 2, y, 5, 16)
        box('#d68f53', post - 1, y, 2, 16)
        oval('#613548', post, y + 3, 3, 4)
        oval('#ffdb84', post, y + 1, 2, 2)
        box('#a65941', post, y + 1)
      }
    }
    if (id === 'sand' && n % 7 === 0) {
      const u = x + 5 + n % 6, v = y + 7 + n % 4
      oval('#db9956', u, v + 1, 4, 1)
      if (n % 2) {
        oval('#f27762', u, v - 1, 3, 2)
        for (const d of [-2, 0, 2]) box('#ffcec0', u + d, v - 3, 1, 3)
      } else {
        for (const [dx, dy] of [[0, -3], [3, -1], [-3, -1], [-2, 2], [2, 2]])
          p.line('#ef7547', u, v - 1, u + dx, v + dy - 1, 2)
        box('#ffe895', u, v - 1, 2)
      }
    }
    if (id === 'petals' || id === 'grass' || id === 'sand' || id === 'path') {
      for (let k = 0; k < (id === 'petals' ? 7 : 2); k++) {
        const u = x + 1 + noise(i * 3 + k, j) % 12, v = y + 2 + noise(j, i + k) % 13
        if (id === 'petals') {
          box('#f45e86', u, v, 3)
          box('#ffcdca', u + 1, v - 1, 2)
        } else if (id === 'grass') {
          box('#3c9843', u, v, 3)
          box('#cdf082', u + 1, v - 1)
        } else box(k ? '#fff2b7' : '#d99855', u, v, 2)
      }
    }
    if (id === 'path' || id === 'sand') {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!['grass', 'flowers', 'tree', 'clover'].includes(tileAt(map, i + dx, j + dy))) continue
        for (let k = 0; k < T; k++) {
          const depth = noise(n, k) % 3
          const u = x + (dx ? dx > 0 ? 15 - depth : depth : k)
          const v = y + (dy ? dy > 0 ? 15 - depth : depth : k)
          box('#b5944b', u, v)
          for (let l = 1; l <= depth; l++) box('#8ac85e', u + l * dx, v + l * dy)
        }
      }
    }
    if (id === 'clover') {
      box('#33844a33', x, y, T, T)
      for (let k = 0; k < 3; k++) {
        const u = x + 3 + k * 5, v = y + 4 + noise(n, k) % 10
        box('#3a964a', u - 2, v, 4, 2)
        box('#bde762', u - 2, v - 1, 2, 2)
        box('#d6f87e', u, v - 2, 2, 2)
      }
    }
    building(p, map, i, j, id)
  }
  details.forEach(draw => draw())
  return p.canvas
}

function prop(p: Pixels, id: string, x: number, y: number) {
  const { box, oval, line } = p
  if (id === 'boat') {
    oval('#116788', x, y - 3, 20, 3)
    for (let k = 0; k < 8; k++) box(k % 3 ? '#c27446' : '#743b49', x - 20 + k, y - 10 + k, 41 - k * 2)
    box('#613847', x - 2, y - 30, 2, 21)
    for (let i = 0; i < 18; i++) {
      box('#fff6cf', x - 3 - Math.floor(i * .75), y - 28 + i, 1 + Math.floor(i * .75))
      box('#e95453', x, y - 28 + i, 1 + Math.floor(i * .65))
    }
    box('#f7445b', x, y - 30, 8, 3)
  } else if (id === 'lotus_bowl') {
    oval('#96444a', x, y - 5, 8, 5)
    oval('#ea8b52', x, y - 6, 8, 4)
    for (const d of [-1, 1, 0]) {
      const v = y - (d ? 9 : 13)
      oval('#f79221', x + d * 5, v, 3)
      oval('#fff07d', x + d * 5, v - 1, 2)
      box('#fff', x + d * 5 - 1, v - 2, 2)
    }
  } else if (id === 'lotus_arch') {
    for (const d of [-1, 1]) {
      box('#237450', x + d * 15 - 1, y - 22, 4, 22)
      line('#57b354', x + d * 15 - 1, y - 22, x - 1, y - 28, 4)
      lotus(p, x + d * 12, y - 21)
    }
    lotus(p, x, y - 26)
  } else if (id === 'cushion') {
    oval('#88394f', x, y - 4, 10, 5)
    oval('#fa7872', x, y - 6, 9, 4)
    box('#ffda78', x - 5, y - 7, 11)
  } else if (id === 'star') {
    for (const [dx, dy] of [[0, -7], [-6, -2], [6, -2], [4, 5], [-4, 5]])
      line('#d07a28', x - 1, y - 9, x + dx - 1, y + dy - 9, 3)
    oval('#ffdc43', x, y - 8, 5, 4)
    box('#fff', x - 2, y - 10, 3)
  } else if (id === 'briar') {
    for (let i = -16; i <= 16; i++) {
      const h = Math.round(4 * Math.sin(i / 3))
      box('#57406a', x + i, y - 10 + h, 1, 8)
      box('#8f5083', x + i, y - 9 + h, 1, 5)
      if (i % 4 === 0) box('#f88689', x + i, y - 13 + h, 2, 4)
    }
  } else {
    for (const d of [-1, 1]) lotus(p, x + d * 7, y - 3)
    lotus(p, x, y - 9)
  }
}

function drawSprite(p: Pixels, asset: string, x: number, y: number, dir: Dir = 'down', stride = 0) {
  const id = asset.split('.').at(-1)!
  if (asset.startsWith('prop.')) prop(p, id, x, y)
  else if (id === 'baba') drawBaba(p, x, y, dir, stride)
  else drawFriend(p, id, x, y)
}

const bobOffset = (frame: number, x: number) => (frame + x) % 10 < 5 ? 0 : 1

// The mask and the drawing must follow the same animation, including stationary props.
function spriteFeet(e: EntityView, frame: number) {
  const bob = e.asset?.startsWith('prop.') ? 0 : bobOffset(frame, e.x)
  return { x: (e.x + e.w / 2) * T, y: (e.y + e.h) * T - bob }
}

// Draw each silhouette once, feet at bottom center. Leave the ground shadow out.
const masks = new Map<string, ImageData>()
function fieldMask(asset: string) {
  const cached = masks.get(asset)
  if (cached) return cached
  const size = 3 * T
  const p = pixels(size)
  drawSprite(p, asset, size / 2, size - 1)
  const mask = p.ctx.getImageData(0, 0, size, size)
  masks.set(asset, mask)
  return mask
}

export function hitMask(e: EntityView, frame: number) {
  if (!e.asset || LOTUS_ENVIRONMENT_FRAMES[e.asset]) return
  const mask = fieldMask(e.asset)
  const { x, y } = spriteFeet(e, frame)
  return { mask, x: x - mask.width / 2, y: y - mask.height + 1 }
}

export function drawActors(p: Pixels, view: MapView, stride: number, frame: number, atlas: HTMLImageElement) {
  const { box, oval } = p
  const { map, player } = view
  for (let j = 0; j < map.height; j++) for (let i = 0; i < map.width; i++) {
    if (tileAt(map, i, j) === 'water') {
      const x = i * T, y = j * T, n = noise(i, j)
      glint(p, x + 8, y + 8, frame)
      const phase = (frame + n) % 22
      if (phase < 12) box('#b8fff0', x + phase, y + 4 + n % 10, 2 + phase % 4)
    }
  }
  for (const e of view.entities) {
    const x = (e.x + e.w / 2) * T, y = (e.y + e.h) * T
    if (!e.asset) {
      if (e.id.startsWith('exit')) {
        const bob = bobOffset(frame, e.x)
        p.ctx.save()
        p.ctx.translate(x, y - e.h * 8)
        const turn = e.x === 0 ? -1 : e.x + e.w === map.width ? 1 : e.y + e.h === map.height ? 2 : 0
        p.ctx.rotate(turn * Math.PI / 2)
        for (let k = 0; k < 6; k++) box('#155969', -k - 1, k - 5 + bob, 2 * k + 3, 3)
        for (let k = 0; k < 5; k++) box('#fff3a6', -k, k - 4 + bob, 2 * k + 1, 2)
        p.ctx.restore()
      }
      continue
    }
    oval('#47355855', x, y - 2, 8, 2)
    if (stamp(p, atlas, e.asset, x, y)) continue
    const feet = spriteFeet(e, frame)
    drawSprite(p, e.asset, feet.x, feet.y)
  }
  const x = Math.round((player.x + .5) * T), y = Math.round((player.y + 1) * T)
  oval('#47355866', x, y - 2, 9, 2)
  if (!stamp(p, atlas, player.asset, x, y)) drawSprite(p, player.asset, x, y, player.dir, stride)
}
