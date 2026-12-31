import type { Dir } from '../../engine/types.ts'
import type { BattlePose as Pose } from '../../map/index.ts'
import { pixels, type Pixels } from '../../map/pixels.ts'

const ink = '#492e45'
const cream = '#fff7d9'
const biscuit = '#e6af88'
const rose = '#fa8b83'
const gold = '#ffbe39'
const teal = '#168595'
const leaf = '#70cd62'
const jade = '#227367'

const key = (id: string) => id.split('.').at(-1)!

// Provisional stuffed toys. All parts share a dark plum seam and top-left light.
function plush({ oval }: Pixels, x: number, y: number, w: number, h: number, fill: string, shade: string) {
  oval(ink, x, y, w, h)
  oval(shade, x, y, w - 1, h - 1)
  oval(fill, x - 1, y - 1, w - 2, h - 2)
}

function face(p: Pixels, x: number, y: number, gap: number, pose: Pose, happy = false) {
  const { box, line, oval } = p
  for (const d of [-1, 1]) {
    const u = x + d * gap
    oval(rose, u + d * 2, y + 5, 3, 1)
    if (pose === 'hurt' || pose === 'down' || happy) {
      const sign = happy ? -1 : 1
      line(ink, u - 3, y, u, y + sign * 2, 2)
      line(ink, u, y + sign * 2, u + 2, y, 2)
    } else {
      oval(ink, u, y, 2, 3)
      box('#fff', u - 1, y - 2, 2, 2)
      box('#be8270', u, y + 2, 2)
    }
    line(ink, x, y + 5, x + d * 3, y + (pose === 'down' ? 6 : 4))
  }
  if (happy || pose === 'attack') {
    oval(ink, x, y + 6, 3, 2)
    box('#ff7581', x - 1, y + 7, 3)
  }
}

function bunny(p: Pixels, pose: Pose, portrait: boolean) {
  const { box, oval, line } = p
  const x = portrait ? 32 : pose === 'attack' ? 26 : 32
  const y = portrait ? 34 : pose === 'hurt' ? 31 : 26
  const r = portrait ? 21 : 16
  const nose = portrait ? x : x - 4
  plush(p, x + 14, y + 24, 7, 6, cream, biscuit)
  plush(p, x, y + 23, 13, 14, cream, biscuit)
  for (const d of [-1, 1]) {
    plush(p, x + d * 9, 58, 8, 5, cream, biscuit)
    oval('#ffb798', x + d * 9 - 2, 59, 3, 2)
    const punch = d === -1 && pose === 'attack'
    plush(p, x + d * (punch ? 18 : 11), y + (punch ? 15 : 21), punch ? 8 : 5, 6, cream, biscuit)
  }
  line(ink, x + 5, y + 14, x + 13, y + 19, 5)
  line(teal, x + 5, y + 14, x + 13, y + 19, 4)
  plush(p, x, y + 14, 13, 5, '#36cbbc', teal)
  oval('#ffbd37', nose, y + 18, 3)
  box('#fff5ab', nose - 1, y + 16, 2, 2)
  for (const d of [-1, 1]) {
    const u = x + d * (r + 2)
    const v = y + (d === -1 ? 3 : 5)
    plush(p, u, v, 8, 19, cream, biscuit)
    oval('#ed827e', u + d, v + 3, 4, 12)
    oval('#ffbaab', u + d, v + 5, 3, 9)
  }
  plush(p, x, y, r, r - 2, cream, biscuit)
  oval('#fffdf0', x - 4, y - r + 6, 6, 2)
  for (let i = 0; i < 3; i++) line('#c78870', x + 5 + i * 3, y - 10 + i, x + 4 + i * 3, y - 8 + i)
  oval('#fffdf0', nose, y + 6, 7, 5)
  face(p, nose, y + 1, portrait ? 10 : 7, pose)
  oval('#a94a59', nose, y + 4, 2, 1)
  box('#ff9290', nose - 1, y + 3, 3)
}

function bee(p: Pixels) {
  const { line, oval } = p
  for (const d of [-1, 1]) {
    plush(p, 32 + d * 21, 40, 10, 15, '#ecffff', '#70c8de')
    for (let j = 0; j < 3; j++)
      plush(p, 32 + d * (19 - j * 2), 45 + j * 7, 4, 3, '#a6593f', ink)
    line(ink, 31 + d * 9, 21, 31 + d * 15, 7, 2)
    plush(p, 32 + d * 15, 6, 4, 4, gold, '#e66c38')
  }
  plush(p, 32, 52, 15, 15, gold, '#c9623c')
  oval('#663849', 32, 55, 14, 4)
  plush(p, 32, 31, 22, 18, '#a65b38', '#6e3641')
  oval('#ce7946', 29, 23, 11, 4)
  oval('#ffda94', 32, 37, 9, 6)
  face(p, 32, 31, 14, 'idle')
}

function dragon(p: Pixels) {
  const { oval, line, box } = p
  line(ink, 25, 53, 56, 42, 8)
  line(leaf, 26, 54, 57, 43, 6)
  plush(p, 34, 54, 21, 12, leaf, jade)
  oval('#ffe684', 26, 59, 11, 6)
  for (const d of [-1, 1]) {
    plush(p, 27 + d * 19, 30, 8, 12, leaf, jade)
    plush(p, 27 + d * 13, 16, 4, 10, '#ffde64', '#f28439')
    plush(p, 27 + d * 15, 58, 7, 5, leaf, jade)
  }
  plush(p, 27, 32, 19, 17, leaf, jade)
  oval('#c9ef6f', 23, 21, 8, 2)
  face(p, 26, 29, 10, 'idle')
  plush(p, 23, 41, 14, 8, '#b6e96c', '#40aa64')
  for (const u of [17, 26]) box(jade, u, 37, 2, 2)
  line(ink, 15, 42, 20, 44)
  line(ink, 20, 44, 32, 42)
  box('#fffbe1', 29, 43, 2, 3)
}

// 32px field frames, feet at (16,32). Ear drag follows the planted paw.
export function drawBaba(p: Pixels, x: number, y: number, dir: Dir, stride: number) {
  const { box, oval, ctx } = p
  const side = dir === 'left' || dir === 'right'
  const step = [0, 1, 0, -1][stride]
  ctx.save()
  ctx.translate(x, y)
  if (dir === 'right') ctx.scale(-1, 1)
  for (const d of [-1, 1]) {
    const u = side ? d * (2 + step * 2) : d * 3
    oval(ink, u, -3 - d * step, 3, 2)
    oval(cream, u, -3 - d * step, 2, 1)
  }
  ctx.translate(0, -Math.abs(step))
  plush(p, 0, -7, 5, 5, cream, biscuit)
  if (side || dir === 'up') plush(p, side ? 5 : 0, -5, 3, 3, cream, biscuit)
  box(ink, -5, -12, 11, 5)
  box(teal, -4, -11, 9, 3)
  box('#69e5d0', -4, -10, 7)
  if (dir !== 'up') box(gold, side ? -4 : -1, -9, 3, 2)
  const ear = (u: number, v: number) => {
    plush(p, u, v, 3, 7, cream, biscuit)
    if (dir !== 'up') oval('#ffa397', u, v + 1, 1, 4)
  }
  if (!side) for (const d of [-1, 1]) ear(d * 8, -14 + step * d)
  plush(p, side ? -2 : 0, -16, 7, 6, cream, biscuit)
  if (side) ear(4 + Math.abs(step), -14 + step)
  if (dir !== 'up') {
    for (const u of side ? [-6] : [-4, 3]) {
      box(ink, u, -17, 2, 3)
      box('#fff', u, -17)
      box(rose, u, -14, 2)
    }
    box('#b65756', side ? -9 : -1, -14, 2)
    box(ink, side ? -8 : 0, -13)
  } else {
    for (let i = -3; i <= 3; i += 3) box('#d39b76', i, -17, 1, 2)
  }
  ctx.restore()
}

function petals(p: Pixels, x: number, y: number, radius: number, color: string, highlight: string) {
  const { line, oval } = p
  for (let i = 0; i < 10; i++) {
    const dx = Math.round(Math.cos(i * Math.PI / 5) * radius)
    const dy = Math.round(Math.sin(i * Math.PI / 5) * radius)
    for (const border of [2, 1, 0]) {
      for (let j = 0; j <= radius; j++) {
        const t = j / radius
        const u = x + Math.round(dx * t), v = y + Math.round(dy * t)
        const r = Math.floor(Math.sin(t * Math.PI) * radius * .28)
        oval(border === 2 ? ink : border === 1 ? '#be456a' : color, u, v, r + border)
      }
    }
    line(highlight, x + dx, y + dy, x + Math.round(dx * .7), y + Math.round(dy * .7), 2)
  }
}

function monster(p: Pixels, id: string, pose: Pose) {
  const { oval, line, box } = p
  const attack = pose === 'attack'
  if (id === 'great_lotus') {
    for (const d of [-1, 1]) {
      for (let i = 0; i <= 36; i++) {
        const x = 48 + i * d, y = 82 - Math.round(12 * Math.sin(i / 6) + i * (attack ? 1.4 : .9))
        plush(p, x, y, 5, 5, leaf, jade)
        if (i === 36) plush(p, x, y, 7, 7, rose, '#d34878')
      }
      plush(p, 48 + d * 19, 85, 22, 10, leaf, jade)
      line(jade, 48, 89, 48 + d * 32, 84, 2)
    }
    plush(p, 48, 67, 12, 23, leaf, jade)
    petals(p, 48, 40, 38, '#ed5e68', '#ffaf78')
    petals(p, 48, 40, 29, '#ffb144', '#fff9a6')
    plush(p, 48, 40, 18, 16, '#ffe463', '#e58339')
    face(p, 51, 39, 9, pose)
    for (const d of [-1, 1]) line(ink, 51 + d * 6, 34, 51 + d * 11, 31, 2)
    return
  }
  const x = attack ? 35 : 32
  const y = pose === 'hurt' ? 43 : 38
  let fill = '#faeb97', shade = '#ec9a4e'
  for (const d of [-1, 1]) {
    if (id === 'dream_moth') {
      fill = '#f4cbff'; shade = '#ab67cd'
      plush(p, x + d * 17, 41, 10, 13, '#56dbdd', teal)
      plush(p, x + d * 17, 24, 11, 17, shade, '#733e95')
      oval('#ffafbd', x + d * 18, 21, 6, 8)
      oval(gold, x + d * 18, 21, 3)
      line(ink, x + d * 5, y, x + d * 8, 14, 2)
      oval(gold, x + d * 8, 14, 3)
    } else if (id === 'tide_pinchy') {
      fill = '#ff925a'; shade = '#d8454f'
      for (let j = 0; j < 3; j++) line(ink, x, 43, x + d * (24 - 4 * j), 51 + 4 * j, 3)
      const u = x + d * 20, v = attack ? 14 : 26
      line(ink, x + d * 12, 43, u, v, 4)
      plush(p, u, v, 8, 9, fill, shade)
      for (const s of [-1, 1]) plush(p, u + s * 4, v - 7, 4, 6, fill, shade)
    } else if (id === 'clover_hopper') {
      fill = '#aee952'; shade = '#449c57'
      plush(p, x + d * 15, 47, 8, 12, fill, shade)
      plush(p, x + d * 8, 23, 7, 8, fill, shade)
    } else if (id === 'drowsy_dew') {
      fill = '#79ebed'; shade = '#4b91d9'
      plush(p, x + d * 12, 34, 10, 6, '#ecfeff', '#90ccd2')
      line(ink, x, 37, x - 6, 11, 7)
      line(fill, x + 1, 37, x - 5, 12, 5)
    } else if (id !== 'petal_puff') {
      const thorn = id === 'clinging_briar'
      fill = thorn ? '#cf94ce' : leaf; shade = thorn ? '#873d87' : jade
      line(ink, x - 4, 42, x + d * 22 - 4, 24, 8)
      line(shade, x - 3, 42, x + d * 22 - 3, 24, 6)
      for (let i = 0; i < 3; i++) plush(p, x + d * (22 - i * 6), 21 + i * 5, 5, 7, thorn ? rose : leaf, shade)
    }
    plush(p, x + d * 10, 58, 8, 5, fill, shade)
  }
  if (id === 'petal_puff') petals(p, x, y - 3, 23, '#ff84ac', '#ffebba')
  plush(p, x, y + 2, 16, 16, fill, shade)
  oval('#fff6d8', x - 5, y - 8, 4, 2)
  face(p, x + 3, y, 8, pose, id === 'drowsy_dew')
  if (id === 'clover_hopper') {
    for (const dx of [-5, 0, 5]) oval(jade, x + dx, 16 + Math.abs(dx), 4)
    box('#d4ed4c', x, 19, 2, 3)
  }
}

export function getBattleSprite(asset: string, pose: Pose = 'idle') {
  const id = key(asset)
  const size = id === 'great_lotus' ? 96 : 64
  const p = pixels(size)
  if (pose === 'down') {
    p.ctx.translate(0, size / 2)
    p.ctx.scale(1, .5)
  }
  if (id === 'baba') bunny(p, pose, false)
  else monster(p, id, pose)
  return p.canvas.toDataURL()
}

// Hair, skin, shirt, trim. The same colors identify a speaker on the field.
const locals: Record<string, string[]> = {
  pebble: ['#63384a', '#d78e5f', '#239bbc', '#ffb72e'],
  nori: ['#3b4160', '#ffc98c', '#168e83', '#fff5cb'],
  pippa: ['#ad4e37', '#ffc18e', '#ec507e', '#ffda64'],
  mira: ['#512c46', '#bd7655', '#9f63ba', '#ffca35'],
  toby: ['#814237', '#e59d62', '#63c145', '#fff38e'],
  elder_calla: ['#f1e2d9', '#c48160', '#8263b5', '#ffbc2e'],
}

function villager(p: Pixels, id: string) {
  const { oval, box, line } = p
  const [hair, skin, shirt, trim] = locals[id] ?? locals.pebble
  const cap = id === 'pebble' || id === 'toby'
  const bun = id === 'nori' || id === 'elder_calla'
  if (bun) plush(p, 32, 12, 13, 11, hair, '#9e686d')
  if (!cap) for (const d of [-1, 1]) plush(p, 32 + d * 17, 38, 10, 18, hair, ink)
  plush(p, 32, 60, 23, 13, shirt, ink)
  for (const d of [-1, 1]) line(trim, 31, 59, 31 + d * 12, 51, 3)
  plush(p, 32, 30, 22, 20, hair, ink)
  for (const d of [-1, 1]) {
    plush(p, 32 + d * 19, 37, 4, 5, skin, '#a75b43')
    oval(trim, 32 + d * 20, 42, 2)
  }
  plush(p, 32, 35, 18, 16, skin, '#ac5a4f')
  for (let i = 0; i < 5; i++) oval(hair, 18 + 7 * i, 23 - i, 6, 6)
  face(p, 32, 35, 9, 'idle', id !== 'elder_calla' && id !== 'nori')
  if (cap) {
    plush(p, 32, 18, 20, 11, shirt, teal)
    box(trim, 13, 18, 38, 4)
    plush(p, 32, 24, 25, 4, trim, '#d78647')
  } else {
    for (let i = -3; i <= 3; i++) oval(trim, 32 + i * 5, 16 + i * i, 2)
    for (const d of [-1, 1]) {
      oval('#f05779', 47 + d * 4, 20, 4)
      oval('#ff96a2', 47, 20 + d * 4, 4)
    }
    oval('#fff8ae', 47, 20, 3)
  }
}

const portraits = new Map<string, HTMLCanvasElement>()
function portrait(id: string) {
  const cached = portraits.get(id)
  if (cached) return cached
  const p = pixels(64)
  if (id === 'baba') bunny(p, 'idle', true)
  else if (id === 'beebee') bee(p)
  else if (id === 'green_dragon') dragon(p)
  else if (id === 'great_lotus') {
    petals(p, 32, 32, 29, '#f48154', '#fff198')
    plush(p, 32, 32, 16, 16, '#ffeb7b', gold)
    face(p, 32, 31, 8, 'idle', true)
  } else villager(p, id)
  portraits.set(id, p.canvas)
  return p.canvas
}

export function getPortrait(asset: string) {
  return portrait(key(asset)).toDataURL()
}

export function drawFriend(p: Pixels, id: string, x: number, y: number) {
  const { box, oval, ctx } = p
  if (id === 'great_lotus') {
    oval(jade, x, y - 5, 19, 5)
    ctx.drawImage(portrait(id), x - 18, y - 37, 36, 36)
  } else if (id === 'green_dragon') {
    for (let i = 0; i < 14; i++) {
      const v = y - 5 + Math.round(Math.sin(i / 3) * 2)
      oval(ink, x + i, v, 3)
      oval(leaf, x + i, v, 2)
    }
    ctx.drawImage(portrait(id), x - 14, y - 20, 22, 20)
  } else if (id === 'beebee') {
    ctx.drawImage(portrait(id), x - 12, y - 25, 24, 22)
  } else {
    const [, skin, shirt, trim] = locals[id] ?? locals.pebble
    box(ink, x - 5, y - 5, 4, 5)
    box(ink, x + 1, y - 5, 4, 5)
    plush(p, x, y - 7, 6, 5, shirt, ink)
    box(trim, x - 4, y - 5, 9)
    for (const d of [-1, 1]) oval(skin, x + 6 * d, y - 7, 1, 2)
    ctx.drawImage(portrait(id), x - 10, y - 24, 20, 18)
  }
}
