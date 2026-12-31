import { noise, pixels, type Pixels } from '../../map/pixels.ts'
import { drawBaba, drawFriend } from './characters.ts'

export function lotus(p: Pixels, x: number, y: number) {
  const { box, oval, line } = p
  oval('#11686c', x, y, 8, 3)
  oval('#40b470', x, y - 1, 7, 2)
  box('#a1df60', x - 6, y - 2, 5)
  for (const d of [0, -1, 1, -2, 2]) {
    const top = y - 10 + Math.abs(d) * 3
    line('#b13968', x + d * 3, top, x - 1, y - 3, 3)
    line('#ff7c99', x + d * 3, top, x, y - 3, 2)
    line('#ffe0c4', x + d * 3, top, x + d * 2, top + 2)
  }
  oval('#fff4a7', x, y - 3, 2, 1)
  box('#ffb343', x - 1, y - 3, 3)
}

export function palm(p: Pixels, x: number, y: number, lean = 5) {
  const { line, box, oval } = p
  for (let i = 0; i < 22; i++) {
    const u = x + Math.round(lean * (i / 21) ** 2)
    box('#714452', u - 2, y - i, 5)
    box(i % 4 ? '#ca7750' : '#984948', u - 1, y - i, 3)
    if (i % 4 > 1) box('#ffbd68', u - 1, y - i, 2)
  }
  x += lean
  y -= 21
  for (const d of [-1, 1]) {
    for (const [width, rise, drop] of [[10, 10, -4], [17, 6, 4], [10, 2, 11]]) {
      for (let j = 0; j < width; j++) {
        const t = j / width
        const u = x + d * j
        const v = Math.round(y + t * drop - 4 * rise * t * (1 - t))
        const h = Math.round((1 - t) * 4) + (j % 4 === 2 ? 0 : 2)
        box('#125859', u, v, 1, h + 1)
        box('#168565', u, v, 1, h)
        box('#46bc58', u, v, 1, Math.ceil(h / 2))
        if (j < width * .72) box('#bde556', u, v)
      }
    }
    oval('#633649', x + d * 2, y + 3, 2)
    line('#e88337', x + d * 2 - 1, y + 2, x + d * 2, y + 3, 2)
  }
}

export function hut({ box, line }: Pixels, x: number, y: number) {
  box('#824657', x - 11, y - 12, 23, 13)
  box('#ffcf80', x - 10, y - 11, 21, 10)
  box('#ffe6a0', x - 10, y - 8, 20, 6)
  for (const u of [-9, 5]) {
    box('#b85541', x + u, y - 8, 5, 6)
    box('#246677', x + u + 1, y - 7, 3, 4)
    box('#7ae4df', x + u + 1, y - 7, 2)
  }
  box('#643552', x - 3, y - 8, 7, 9)
  box('#3a3451', x - 2, y - 7, 5, 8)
  for (let i = -14; i <= 14; i++) {
    const top = y - 23 + Math.floor(Math.abs(i) * .76)
    box('#77374a', x + i, top, 1, y - 9 - top)
    box('#ce4b43', x + i, top + 1, 1, y - 11 - top)
    box('#ff8942', x + i, top + 1, 1, Math.max(1, y - 13 - top - i % 2))
    box('#ffcd59', x + i, top + 1)
  }
  line('#fff19c', x - 2, y - 22, x + 2, y - 22)
}

function sky(p: Pixels, w: number, horizon: number) {
  const { box, oval } = p
  const bands = ['#2397d8', '#32aee7', '#48c2ec', '#61d4ed', '#80e3ee', '#9eecef', '#baf3ef', '#d4f8e5', '#fff5cd']
  bands.forEach((color, i) => box(color, 0, Math.floor(i * horizon / bands.length), w, Math.ceil(horizon / bands.length) + 1))
  const sun = Math.round(w * .8)
  oval('#fff4af', sun, horizon - 23, 17)
  oval('#fffed7', sun, horizon - 23, 14)
  for (let i = 0; i < 13; i++) {
    const x = noise(i, 5) % w
    const y = horizon - 8 - noise(i, 2) % Math.floor(horizon * (x > w * .24 && x < w * .76 ? .25 : .7))
    oval('#d9fbef', x, y, 27, 2)
    box('#fffce0', x - 29, y - 2, 55)
    for (let j = -2; j <= 2; j++) {
      const r = 4 + noise(i, j) % 7
      oval('#fffde9', x + j * 8, y - 3, r, Math.max(2, r - 3))
    }
  }
  for (let i = 0; i < 5; i++) {
    const x = Math.floor((i < 3 ? .08 : .86) * w + i * 7)
    const y = horizon - 44 + noise(i, 12) % 16
    box('#317696', x - 2, y, 2)
    box('#317696', x, y + 1)
    box('#317696', x + 1, y, 2)
  }
  for (let x = 0; x < w; x++) {
    const h = Math.round(5 + 4 * Math.sin(x / 13) + 3 * Math.cos(x / 6) + noise(x, 0) % 3)
    box('#72c7c3', x, horizon - h, 1, h)
    box('#4cb2b6', x, horizon - Math.floor(h * .6), 1, Math.floor(h * .6) + 1)
  }
}

function beach(p: Pixels, w: number, h: number, start: number, title: boolean) {
  const { box, oval } = p
  for (let x = 0; x < w; x++) {
    const cove = Math.sin(Math.PI * x / w)
    const y = Math.round(start + cove * (title ? h * .21 : 6) + 2 * Math.sin(x / 8))
    box('#dcfff2', x, y - 4, 1, 5)
    box('#ffdda1', x, y, 1, h - y)
    box('#fff0b6', x, y + 3, 1, h - y)
    for (let j = y + 6; j < h; j += 7) {
      const n = noise(x, j)
      if (n % 7 === 0) box(n % 2 ? '#ffda92' : '#fff9d9', x, j, 1 + n % 4)
    }
  }
  for (const d of [-1, 1]) {
    const edge = d === 1 ? 0 : w - 1
    oval('#ebaf69', edge + d * 8, start + 11, 24, 4)
    palm(p, edge + d * 6, start + 10, d * 10)
    for (let x = 0; x < w * .27; x += 4) {
      const y = Math.round(h - (title ? 25 : 13) * (1 - x / (w * .27))) + noise(x, d) % 6
      const u = edge + d * x
      oval('#125660', u, y + 8, 8, 12)
      oval('#119066', u, y + 4, 7, 8)
      oval('#71ce52', u, y, 5, 3)
      if (x % 12 === 4) lotus(p, u, y + 3)
    }
  }
}

export function panorama(w: number, h: number, title: boolean) {
  const p = pixels(w, h)
  const { box, oval } = p
  const horizon = Math.floor(h * (title ? .46 : .4))
  sky(p, w, horizon)
  const shore = Math.round(h * (title ? .68 : .48))
  box('#147eb2', 0, horizon, w, h - horizon)
  box('#139dc0', 0, horizon + 3, w, h - horizon)
  box('#1bc6ca', 0, horizon + 8, w, h - horizon)
  box('#47dfcf', 0, horizon + 18, w, h - horizon)
  box('#7defd2', 0, horizon + 32, w, h - horizon)
  for (let i = 0; i < w; i++) {
    box(i % 4 ? '#ffffff66' : '#008dad44', noise(i, 1) % w, horizon + noise(i, 3) % (shore - horizon + 26), 2 + i % 7)
  }
  if (title) {
    for (const d of [-1, 1]) {
      const x = Math.floor(w * (d === 1 ? .21 : .79))
      const y = horizon + (d === 1 ? 14 : 8)
      oval('#a1fdee', x, y + 2, 52, 5)
      oval('#fff1a4', x, y, 47, 5)
      for (let i = -4; i <= 4; i++) {
        oval('#117768', x + i * 8, y - 4, 8, 5)
        oval('#77c949', x + i * 8, y - 7, 7, 3 + noise(i, d) % 6)
      }
      hut(p, x, y)
      palm(p, x - d * 21, y, -6 * d)
      if (w > 240) palm(p, x + d * 19, y - 1, d * 5)
    }
    const x = Math.floor(w * .5)
    const y = horizon + 8
    box('#864258', x - 7, y, 15, 2)
    box('#5e4056', x - 5, y + 2, 11)
    box('#8c4843', x, y - 15, 1, 15)
    for (let i = 0; i < 11; i++) {
      box('#fffdeb', x - 1 - Math.floor(i * .6), y - 12 + i, 1 + Math.floor(i * .6))
      box('#ff7958', x + 1, y - 11 + i, 1 + Math.floor(i * .45))
    }
    box('#f34662', x + 1, y - 15, 5, 2)
  }
  beach(p, w, h, shore, title)
  return p.canvas
}

function crossing(p: Pixels, home: boolean) {
  const { box, oval, line } = p
  sky(p, 320, 70)
  box('#229cb6', 0, 70, 320, 110)
  for (let y = 74; y < 180; y += 4) {
    for (let x = -16; x < 320; x += 16) {
      const n = noise(x, y)
      box(n % 3 ? '#4bd7cd' : '#96f6dc', x + n % 13, y + n % 4, 8 + n % 13, 2)
    }
  }
  oval('#f9d783', 96, 73, 50, 5)
  hut(p, 109, 71)
  palm(p, 82, 72)
  palm(p, 127, 73)
  oval('#eaffee', 160, 100, 54, 4)
  oval('#166591', 160, 100, 43, 2)
  box('#783c43', 158, 20, 3, 69)
  for (let i = 0; i < 46; i++) {
    const width = 2 + Math.floor(i * .78)
    box(i < 28 ? '#fffbd9' : '#ffcd70', 158 - width, 23 + i, width)
    box(i % 16 < 8 ? '#f95d58' : '#ff9661', 161, 23 + i, width)
  }
  box('#ea405a', 161, 18, 16, 6)
  line('#fff9b9', 161, 24, 198, 69)
  drawBaba(p, 158, 88, home ? 'right' : 'down', 0)
  if (home) {
    drawFriend(p, 'green_dragon', 133, 87)
    drawFriend(p, 'beebee', 181, 88)
  }
  for (let i = 0; i < 16; i++) {
    box(i % 5 ? '#b75a40' : '#713746', 118 + i, 84 + i, 85 - i * 2)
  }
  box('#ffca65', 118, 84, 85, 3)
  for (let x = 137; x < 190; x += 15) oval('#ffe4a3', x, 91, 2)
}

const backdrops = new Map<string, string>()
export function getBattleBackdrop(asset: string) {
  const id = asset.split('.').at(-1)!
  const cached = backdrops.get(id)
  if (cached) return cached
  const p = pixels(320, 180)
  const { box, oval } = p
  if (id === 'arrival' || id === 'sail_home') crossing(p, id === 'sail_home')
  else {
    p.ctx.drawImage(panorama(320, 180, false), 0, 0)
    if (id === 'meadow' || id === 'grove' || id === 'dream_nest') {
      const grove = id === 'grove'
      box(grove ? '#a9d5bf' : '#a4db67', 0, 84, 320, 96)
      for (let x = 0; x < 320; x += 6) {
        const y = 85 + noise(x, 1) % 5
        oval('#227367', x, y - 3, 6, 4)
        oval('#7ecb51', x, y - 5, 5, 3)
        if (x % 18 === 0) lotus(p, x, y - 5)
        if (x % 60 === 0) palm(p, x, y - 4)
        box(grove ? '#e3ffe0' : '#daf88a', x, 92 + noise(x, 2) % 86, 5, 2)
      }
      if (grove) {
        for (let y = 99; y < 180; y += 17) {
          box('#83bfb9', 0, y, 320)
          for (let x = (y % 2) * 20; x < 320; x += 40) box('#83bfb9', x, y - 14, 1, 14)
        }
      }
      if (id === 'dream_nest') {
        oval('#5d9940', 160, 91, 42, 13)
        oval('#ddee57', 160, 87, 39, 11)
        oval('#a6cd53', 160, 86, 33, 7)
        for (const x of [128, 139, 180, 190]) lotus(p, x, 85)
        drawBaba(p, 160, 90, 'down', 0)
        box('#fff29030', 0, 0, 320, 180)
      }
    }
  }
  const url = p.canvas.toDataURL()
  backdrops.set(id, url)
  return url
}
