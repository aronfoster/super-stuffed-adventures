import type { Pixels } from '../../map/pixels.ts'

const backdrops: Record<string, string> = {
  opening: 'opening', temptation: 'temptation', ending: 'ending',
  arrival: 'opening', dream_nest: 'temptation', sail_home: 'ending',
  cove: 'cove', meadow: 'meadow', grove: 'grove', boathouse: 'boathouse',
}

export function getBattleBackdrop(asset: string) {
  const name = asset.replace(/^backdrop\./, '')
  if (!Object.hasOwn(backdrops, name)) throw Error('Missing Lotus backdrop: ' + asset)
  return import.meta.env.BASE_URL + 'lotus-' + backdrops[name] + '.png'
}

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
