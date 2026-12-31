import type { GameObjects, Scene } from 'phaser'

// PROVISIONAL placeholder art for SSA-6. Original pixels, drawn once into textures.
// To replace a piece, swap its painter or pixel grid and keep the four exports.

type Pen = (x: number, y: number, w: number, h: number, color: string) => void
type Token = 'heart' | 'star' | 'rose' | 'sky'

const INK = '#211938'
const NIGHT = '#161735'
const CREAM = '#fff2cf'
const GOLD = '#ffcb62'
const GRASS = ['#24414f', '#2f5656', '#3f6e5b', '#54855c', '#6b9a60']
const PATCH = {
  rose: { base: '#f0709b', light: '#ffa9bd', dark: '#b43f78' },
  sky: { base: '#4f9be8', light: '#9bd4ff', dark: '#3563b4' },
}

// One character is one pixel. Dots are transparent.
const COLORS: Record<string, string> = {
  o: INK, w: CREAM, y: GOLD, h: '#ffeaa0', g: '#e08a45',
  r: '#ee5360', l: '#ff8a7c', d: '#b23358', p: '#ffb096',
  b: '#8fc7f5', v: '#b98be0', s: '#2f5656', t: '#4b3a68', m: '#8571a0',
}
const HEART = [
  '...ooooo...ooooo...',
  '..olllrro.orrrrro..',
  '.olwwlrrrorrrrrrdo.',
  'olwwlrrrrrrrrrrrrdo',
  'olwlrrrrrrrrrrrrrdo',
  'ollrrrorrrrrorrrrdo',
  'olrrrrorrrrrorrrrdo',
  'olrrpprrororrpprrdo',
  '.orrrrrrrorrrrrrdo.',
  '..orrrrrrrrrrrrdo..',
  '...orrrrrrrrrrdo...',
  '....orrrrrrrrdo....',
  '.....orrrrrrdo.....',
  '....ooorrrrdooo....',
  '...olldorrdolldo...',
  '...orrdo.o.orrdo...',
  '....ooo.....ooo....',
]
const STAR = [
  '.........ooo.........',
  '.........oho.........',
  '........ohyyo........',
  '........ohyyo........',
  '.......ohyyyyo.......',
  'oooooooohyyyyoooooooo',
  'ohhhhhhhyyyyyyyyyyygo',
  '.ohyyyyyyyyyyyyyyygo.',
  '..oyyyyoyyyyyoyyygo..',
  '...oyyyoyyyyyoyygo...',
  '....oyppyoyoyppgo....',
  '....oyyyyyoyyyygo....',
  '....oyyyyyyyyyygo....',
  '...ohyyyyyyyyyyygo...',
  '...ohyyyyyoyyyyygo...',
  '..ohyyyyoo.ooyyyygo..',
  '..oyyyoo.....ooyygo..',
  '..oyoo.........ooyo..',
  '..oo.............oo..',
]
const DAISY = ['.w.', 'wyw', '.w.', '.s.']
const TULIP = ['l.l', 'lrl', '.r.', '.s.']
const BELL = ['.v.', 'vbv', 'v.v', '.s.']
const MUSHROOM = ['.lll.', 'lwlrr', 'rrrwd', '.ww..', '.wm..']
const ROCK = ['..mmmm..', '.mmmttt.', 'mmmttttt', 'tttttooo']

const FLOWER = ['.ww.ww.', 'wwwwwww', 'wwyyyww', '..yyy..', 'wwyyyww', 'wwwwwww', '.ww.ww.']
const MOON = ['..www..', '.www...', 'www..y.', 'www.yyy', 'www..y.', '.www..w', '..wwww.']

const stamp = (p: Pen, grid: string[], x: number, y: number) =>
  grid.forEach((row, j) => [...row].forEach((c, i) => c !== '.' && p(x + i, y + j, 1, 1, COLORS[c])))

// Repeatable scatter, so every visit and screenshot matches.
const noise = (x: number, y: number) => {
  const n = Math.imul(Math.imul(x, 374761393) + Math.imul(y, 668265263) ^ 0x5bf03635, 1274126177)
  return ((n ^ n >>> 15) >>> 0) / 2 ** 32
}

function disc(p: Pen, x: number, y: number, rx: number, ry: number, color: string) {
  for (let j = -ry; j <= ry; j++) {
    const w = Math.round(rx * Math.sqrt(1 - (j / (ry + 0.5)) ** 2))
    p(x - w, y + j, w * 2 + 1, 1, color)
  }
}

function patch(p: Pen, kind: 'rose' | 'sky', x: number, y: number) {
  const { base, light, dark } = PATCH[kind]
  p(x + 1, y, 15, 17, INK)
  p(x, y + 1, 17, 15, INK)
  p(x + 1, y + 1, 15, 15, dark)
  p(x + 1, y + 1, 14, 14, light)
  p(x + 2, y + 2, 13, 13, base)
  for (let i = 3; i < 14; i += 3) {
    p(x + i, y + 3, 2, 1, CREAM)
    p(x + i, y + 13, 2, 1, CREAM)
    p(x + 3, y + i, 1, 2, CREAM)
    p(x + 13, y + i, 1, 2, CREAM)
  }
  stamp(p, kind === 'rose' ? FLOWER : MOON, x + 5, y + 5)
}

// Title-screen pine, with an optional moonlit edge.
function pine(p: Pen, x: number, base: number, tiers: number, color: string, rim = color) {
  p(x - 1, base - 5, 3, 5, color)
  for (let i = 0; i < tiers; i++) {
    const top = base - 6 - (tiers - i) * 6
    for (let j = 0; j < 4 + i; j++) {
      p(x - j, top + j * 2, j * 2 + 1, 2, color)
      p(x - j, top + j * 2, 1, 1, rim)
    }
  }
}

// The river winds out of the woods, then keeps clear of both walking areas.
const riverLeft = (y: number) => Math.round(y < 66
  ? 187 + (66 - y) ** 2 / 48 + Math.sin(y / 4)
  : 186.5 + 1.6 * Math.sin(y / 10))
const riverRight = (y: number) => Math.round(y < 66
  ? 219 - (66 - y) ** 2 / 60 + Math.sin(y / 5)
  : 219.5 + 2 * Math.sin(y / 13))

function sky(p: Pen) {
  const bands = [NIGHT, '#21204a', '#302961', '#493575', '#704381', '#a8598a', '#e58189', '#ffbc91']
  bands.forEach((color, i) => p(0, i * 6, 320, 6, color))
  for (let i = 1; i < 44; i++) {
    const x = i * 113 % 320
    const y = (i * i * 31 + 11 * i) % 27
    p(x, y, 1, 1, CREAM)
    if (i % 9 === 0) {
      p(x - 1, y, 3, 1, '#ffd485')
      p(x, y - 1, 1, 3, '#ffd485')
    }
  }
  disc(p, 203, 20, 12, 12, '#a8598a')
  disc(p, 203, 20, 9, 9, '#ffd485')
  disc(p, 202, 19, 7, 7, CREAM)
  p(205, 17, 3, 2, '#ffe3aa')
  p(199, 22, 2, 2, '#ffe3aa')
  for (let x = 0; x < 320; x++) {
    const hill = Math.round(33 - 5 * Math.cos((x - 60) / 38) + 2 * Math.sin(x / 11))
    p(x, hill, 1, 52 - hill, '#543369')
  }
}

function meadow(p: Pen) {
  // Two pools of evening light, broken into small clumps at their edges.
  for (let y = 52; y < 180; y++) {
    for (let x = 0; x < 320; x += 2) {
      const left = Math.hypot((x - 100) / 108, (y - 114) / 68)
      const right = Math.hypot((x - 266) / 62, (y - 118) / 66)
      const edge = Math.min(left, right) + noise(x >> 2, y >> 1) * 0.16
        + 0.05 * Math.sin(x / 9 + y / 5) + 0.04 * Math.sin(x / 17 - y / 7)
      p(x, y, 2, 1, GRASS[edge < 0.5 ? 4 : edge < 0.76 ? 3 : edge < 0.96 ? 2 : edge < 1.1 ? 1 : 0])
    }
  }
  for (let i = 0; i < 230; i++) {
    const x = Math.floor(noise(i, 7) * 316)
    const y = 58 + Math.floor(noise(i, 19) * 110)
    const color = GRASS[i % 3 ? 2 : 3]
    p(x, y, 1, 2, color)
    p(x + 2, y, 1, 2, color)
    p(x + 1, y + 1, 1, 2, color)
  }
}

function path(p: Pen) {
  // A ribbon trail sewn into the grass.
  const trail = (x: number) => x < 185
    ? 118 + 7 * Math.cos((x - 60) / 36)
    : 112 + 3 * Math.sin((x - 222) / 14)
  const run = (from: number, to: number) => {
    for (let x = from; x < to; x++) {
      const y = Math.round(trail(x))
      const tip = Math.min(x - 34, 276 - x)
      const half = tip < 5 ? tip + 1 : 6 // Rounded ends
      p(x, y - half, 1, half * 2 + 1, '#75735f')
      if (half > 1) p(x, y - half + 1, 1, half * 2 - 1, '#a58c72')
      if (half > 2) p(x, y - half + 2, 1, half * 2 - 4, '#b99d7c')
      if (half > 5 && x % 6 < 3) {
        p(x, y - 4, 1, 1, '#ead3a2')
        p(x, y + 4, 1, 1, '#ead3a2')
      }
    }
  }
  run(34, 188)
  run(219, 277)
  p(259, 101, 17, 6, '#a58c72')
  p(260, 101, 15, 12, '#b99d7c')
}

function river(p: Pen) {
  for (let y = 42; y < 180; y++) {
    const l = riverLeft(y)
    const r = riverRight(y)
    p(l - 3, y, r - l + 7, 1, '#2a3553')
    p(l - 1, y, r - l + 3, 1, '#7fb6dc')
    p(l, y, r - l + 1, 1, '#39609f')
    p(l + 3, y, r - l - 5, 1, '#315089')
  }
  // Moonlight, then short ripples that follow the current.
  for (let y = 43; y < 100; y++) {
    const fade = (100 - y) / 57
    const w = Math.round((2 + noise(y, 3) * 11) * fade)
    const x = 203 - (w >> 1) + Math.round(noise(y, 11) * 6 - 3)
    if (noise(y, 23) < 0.35 + fade * 0.5) p(x, y, w, 1, y < 54 ? '#ffbc91' : y % 3 ? '#ffd485' : CREAM)
  }
  for (let i = 0; i < 46; i++) {
    const y = 64 + Math.floor(noise(i, 31) * 114)
    const x = riverLeft(y) + 3 + Math.floor(noise(i, 47) * 25)
    p(x, y, 3 + i % 4, 1, i % 3 ? '#5f93cf' : '#a5d8f0')
  }
  for (const [x, y] of [[193, 79], [215, 148], [195, 160]]) {
    p(x, y - 2, 1, 5, CREAM)
    p(x - 2, y, 5, 1, CREAM)
  }
}

function plants(p: Pen) {
  for (const [grid, x, y] of [
    [DAISY, 18, 74], [DAISY, 24, 79], [TULIP, 15, 83], [BELL, 25, 70], [DAISY, 100, 65],
    [BELL, 107, 69], [TULIP, 94, 69], [DAISY, 163, 74], [TULIP, 169, 79], [BELL, 157, 71],
    [DAISY, 16, 150], [TULIP, 23, 155], [BELL, 30, 151], [TULIP, 80, 154], [DAISY, 87, 158],
    [DAISY, 160, 151], [BELL, 167, 156], [TULIP, 153, 157], [DAISY, 238, 151], [TULIP, 245, 156],
    [BELL, 232, 157], [TULIP, 298, 147], [DAISY, 304, 152], [BELL, 292, 154], [BELL, 238, 71],
    [DAISY, 232, 76], [DAISY, 302, 120], [TULIP, 21, 107], [BELL, 118, 89], [DAISY, 61, 95],
    [MUSHROOM, 11, 120], [MUSHROOM, 305, 131], [ROCK, 176, 140], [ROCK, 223, 86], [ROCK, 175, 63],
  ] as [string[], number, number][]) stamp(p, grid, x, y)
  // Cattails keep to the water's edge.
  for (const [x, y] of [[182, 82], [185, 78], [225, 142], [222, 146], [182, 168]]) {
    p(x, y, 1, 10, '#77a35d')
    p(x + 2, y + 3, 1, 7, '#54855c')
    p(x - 1, y - 2, 2, 4, '#8a4b5d')
  }
}

function woods(p: Pen) {
  for (let x = 3; x < 320; x += 13) {
    if (x < 190 || x > 216) pine(p, x, 52, 3 + Math.floor(noise(x, 2) * 3), '#302961')
  }
  for (let x = -3; x < 324; x += 17) {
    if (x < 182 || x > 228) pine(p, x, 56, 2 + Math.floor(noise(x, 9) * 3), NIGHT, '#493575')
  }
  for (let x = 0; x < 320; x += 5) {
    if (x < 184 || x > 224) disc(p, x, 53, 5, 3 + x % 3, NIGHT)
  }
  // Dark side boughs and a low hedge leave the walking area clear.
  for (let y = 58; y < 180; y += 9) {
    disc(p, -2, y, 8 + y % 4, 7, NIGHT)
    disc(p, 322, y, 8 + y % 5, 7, NIGHT)
  }
  for (let x = 0; x < 320; x += 6) {
    if (x > 181 && x < 226) continue
    disc(p, x, 178, 6, 6 + x % 5, NIGHT)
    if (x % 4 === 0) p(x - 2, 173 - x % 5, 3, 1, '#493575')
  }
}

const DECK = { left: 174, right: 232, top: 102, bottom: 121 }
const CLOTH = ['#d98a8f', '#8d78c4', '#e8b57d', '#6f9fbf']

function bridgeEnds(p: Pen) {
  const { left, right, top, bottom } = DECK
  for (let y = top; y <= bottom; y++) {
    const tear = Math.floor(noise(y >> 1, 5) * 6)
    for (let x = left; x <= right; x++) {
      if (x > 190 + tear && x < 215 + tear) continue
      const hem = y === top || y === bottom
      const seam = (x - left) % 10 === 0 || y === 111
      const cloth = CLOTH[(Math.floor((x - left) / 10) + (y > 111 ? 2 : 0)) % 4]
      p(x, y, 1, 1, hem ? INK : y === top + 1 ? CREAM : seam ? (x + y) % 3 ? CREAM : cloth : cloth)
    }
    // Loose threads reach into the gap.
    if (y % 4 === 0) {
      p(190 + tear, y, 4, 1, CREAM)
      p(193 + tear, y + 1, 1, 2, CREAM)
      p(211 + tear, y, 4, 1, CREAM)
      p(211 + tear, y - 2, 1, 2, CREAM)
    }
  }
  p(left, bottom + 1, 20, 2, '#20284f')
  p(213, bottom + 1, 20, 2, '#20284f')
  posts(p)
}

function posts(p: Pen) {
  for (const x of [DECK.left - 2, DECK.right - 1]) {
    for (const y of [DECK.top - 6, DECK.bottom - 6]) {
      p(x, y, 5, 10, INK)
      p(x + 1, y + 1, 3, 8, '#9b6a63')
      p(x + 1, y + 1, 1, 8, '#d79a7a')
      p(x, y + 3, 5, 1, CREAM)
    }
  }
}

function mendedBridge(p: Pen) {
  const { left, right, top, bottom } = DECK
  p(left + 4, bottom + 1, right - left - 7, 3, '#20284f')
  p(187, top, 35, bottom - top + 1, INK)
  p(187, top + 1, 35, bottom - top - 1, GOLD)
  patch(p, 'rose', 187, 103)
  patch(p, 'sky', 204, 103)
  for (let y = top + 2; y < bottom; y += 4) {
    p(185, y, 5, 1, CREAM)
    p(202, y + 1, 5, 1, CREAM)
    p(219, y, 5, 1, CREAM)
  }
  // Scalloped hem and hand ropes finish the crossing.
  for (let x = left + 5; x < right - 4; x += 6) {
    p(x, bottom + 1, 5, 2, '#e58189')
    p(x + 1, bottom + 3, 3, 1, '#a8598a')
  }
  for (let x = left; x <= right; x++) {
    const sag = Math.round(3 * Math.sin((x - left) / (right - left) * Math.PI))
    p(x, top - 4 + sag, 1, 1, x % 5 ? CREAM : '#e08a45')
  }
  posts(p)
}

function cottage(p: Pen, lit: boolean) {
  const wall = lit ? '#e8a878' : '#7b6090'
  const beam = lit ? '#91505c' : '#473461'
  const roof = lit ? ['#c65370', '#e07a78', '#a94a78', '#d8896a'] : ['#53376f', '#654580', '#48346a', '#5d4378']
  const glass = lit ? '#ffd96f' : '#252650'

  disc(p, 267, 101, 30, 3, lit ? '#8a8a55' : '#2f5656')
  p(281, 38, 9, 20, INK) // Chimney
  p(282, 40, 7, 17, lit ? '#b56a70' : '#69507f')
  p(280, 37, 11, 4, INK)
  p(281, 38, 9, 2, lit ? '#e8a878' : '#8571a0')
  for (let y = 43; y < 56; y += 4) p(282 + y % 3, y, 4, 1, beam)

  p(244, 70, 47, 32, INK) // Timber walls
  p(245, 70, 45, 31, wall)
  p(245, 70, 45, 4, beam)
  p(245, 98, 45, 3, beam)
  for (const x of [245, 258, 274, 288]) p(x, 72, 2, 29, beam)

  for (let y = 45; y < 74; y++) { // Patchwork roof
    const half = 15 + Math.floor((y - 45) * 0.55)
    p(267 - half, y, half * 2 + 1, 1, INK)
    for (let x = 268 - half; x < 267 + half; x++) {
      const col = Math.floor((x - 235) / 8)
      const row = Math.floor((y - 45) / 7)
      const seam = (x - 235) % 8 === 0 && y % 3 > 0 || (y - 45) % 7 === 0 && x % 3 > 0
      p(x, y, 1, 1, seam ? lit ? '#ffd6a0' : '#9378a5' : roof[(col + row * 3) % 4])
    }
  }
  p(252, 44, 31, 2, INK)
  p(253, 44, 29, 1, lit ? '#ffd6a0' : '#9378a5')
  for (let x = 237; x < 296; x += 5) p(x, 74, 4, 2, lit ? '#ffbc91' : '#8571a0')

  for (const x of [248, 278]) { // Windows and flower boxes
    p(x - 1, 79, 10, 12, INK)
    p(x, 80, 8, 10, glass)
    if (lit) p(x + 1, 82, 6, 7, CREAM)
    else p(x + 1, 81, 2, 3, '#5a5c91')
    p(x + 3, 80, 1, 10, beam)
    p(x, 84, 8, 1, beam)
    p(x - 2, 91, 12, 3, INK)
    p(x - 1, 91, 10, 2, lit ? '#a8644f' : '#5c4569')
    for (let i = 0; i < 9; i += 3) p(x + i, 89, 2, 2, i % 2 ? '#ff8a7c' : '#ffb7c8')
  }
  p(261, 82, 13, 20, INK) // Round-topped door
  p(263, 80, 9, 2, INK)
  p(262, 82, 11, 19, lit ? '#ffcb62' : '#574078')
  p(263, 81, 9, 1, lit ? '#ffcb62' : '#574078')
  if (lit) p(264, 84, 7, 17, CREAM)
  else {
    p(265, 83, 1, 18, '#473461')
    p(269, 83, 1, 18, '#473461')
    p(271, 92, 1, 2, '#ffd485')
  }
  p(259, 101, 17, 3, INK)
  p(260, 101, 15, 2, lit ? '#ffdf9a' : '#9a87a7')
}

function litHome(p: Pen) {
  // Coordinates match the map. Broad flat steps suit the pixel look.
  for (const [rx, ry] of [[46, 40], [39, 34], [32, 28]]) disc(p, 267, 80, rx, ry, 'rgba(255,150,90,.12)')
  for (let y = 102; y < 136; y++) {
    const half = 7 + Math.floor((y - 102) / 2) - Math.max(0, y - 131) * 4
    p(267 - half, y, half * 2 + 1, 1, y < 116 ? 'rgba(255,220,130,.45)' : 'rgba(255,220,130,.24)')
  }
  cottage(p, true)
  for (let i = 0; i < 10; i++) { // Lantern garland
    const x = 241 + i * 6
    const y = 76 + [0, 2, 3, 2, 0][i % 5]
    p(x, y, 2, 3, ['#ffcb62', '#ffa9bd', '#9bd4ff'][i % 3])
    p(x, y, 1, 1, CREAM)
  }
  // Chimney smoke turns into stars.
  for (const [x, y, r] of [[286, 31, 3], [290, 24, 3], [287, 17, 2]]) {
    disc(p, x, y, r, r, '#e0a0ad')
    disc(p, x - 1, y - 1, r - 1, r - 1, '#ffd9c0')
  }
  for (const [x, y] of [[293, 9], [278, 12], [235, 60], [301, 69], [234, 92], [300, 98], [244, 39]]) {
    p(x - 2, y, 5, 1, GOLD)
    p(x, y - 2, 1, 5, GOLD)
    p(x, y, 1, 1, CREAM)
  }
}

function texture(scene: Scene, key: string, w: number, h: number, paint: (p: Pen) => void) {
  if (scene.textures.exists(key)) return
  const canvas = scene.textures.createCanvas(key, w, h)!
  paint((x, y, width, height, color) => {
    canvas.context.fillStyle = color
    canvas.context.fillRect(x, y, width, height)
  })
  canvas.refresh()
}

// Textures survive scene restarts. Names stop a repeated call stacking images.
function layer(scene: Scene, key: string, depth: number, paint: (p: Pen) => void) {
  texture(scene, key, 320, 180, paint)
  if (!scene.children.getByName(key)) scene.add.image(0, 0, key).setOrigin(0).setDepth(depth).setName(key)
}

export function drawMap(scene: Scene): void {
  layer(scene, 'art-map', -10, p => {
    for (const paint of [sky, meadow, woods, path, river, plants, bridgeEnds]) paint(p)
    cottage(p, false)
  })
}

export function mendBridge(scene: Scene): void {
  layer(scene, 'art-bridge', -8, mendedBridge)
}

export function lightHome(scene: Scene): void {
  layer(scene, 'art-home', -7, litHome)
}

export function makeToken(scene: Scene, kind: Token): GameObjects.Image {
  const key = 'art-' + kind
  if (kind === 'rose' || kind === 'sky') texture(scene, key, 17, 17, p => patch(p, kind, 0, 0))
  else {
    const grid = kind === 'heart' ? HEART : STAR
    texture(scene, key, grid[0].length, grid.length, p => stamp(p, grid, 0, 0))
  }
  return scene.add.image(0, 0, key)
}
