import type { Dir } from '../../engine/types.ts'
import type { BattlePose } from '../../map/index.ts'
import { pixels, type Pixels } from '../../map/pixels.ts'

// Four columns per PNG, numbered from zero in reading order.
type Sheet = 'scenery' | 'field' | 'party' | 'villagers' | 'props' | 'enemies' | 'boss'
export type Sheets = Record<Sheet, HTMLImageElement>
type Sprite = readonly [sheet: Sheet, cell: number, fieldSize: number]

const sprites: Record<string, Sprite> = {
  'chest.closed': ['scenery', 12, 20],
  'chest.open': ['scenery', 13, 20],
  'prop.sign': ['scenery', 14, 20],
  baba: ['party', 0, 32],
  beebee: ['party', 4, 32],
  green_dragon: ['party', 5, 32],
  'prop.tablet': ['party', 6, 32],
  'prop.screen_off': ['boss', 3, 40],
  lotus_screen: ['boss', 0, 44],

  'npc.babysitter_screen': ['villagers', 0, 32],
  'npc.red_screen': ['villagers', 1, 32],
  'npc.lilac_screen': ['villagers', 2, 32],
  'npc.cap_screen': ['villagers', 3, 32],
  'npc.babysitter': ['villagers', 4, 32],
  'npc.red': ['villagers', 5, 32],
  'npc.lilac': ['villagers', 6, 32],
  'npc.cap': ['villagers', 7, 32],
  'npc.shopkeeper': ['villagers', 8, 32],
  'npc.shopkeeper_screen': ['villagers', 9, 32],
  'npc.sailor_screen': ['villagers', 10, 32],
  'npc.sailor': ['villagers', 11, 32],

  'prop.ship_damaged': ['props', 0, 48],
  'prop.ship_repaired': ['props', 1, 48],
  'prop.boathouse': ['props', 2, 64],
  'prop.oars': ['props', 3, 32],
  'prop.jungle_gym_broken': ['props', 4, 48],
  'prop.jungle_gym_repaired': ['props', 5, 48],
  'prop.trampoline_broken': ['props', 6, 48],
  'prop.trampoline_repaired': ['props', 7, 48],
  'prop.swings_broken': ['props', 8, 48],
  'prop.swings_repaired': ['props', 9, 48],
  'prop.couch': ['props', 10, 36],
  'prop.stall': ['props', 11, 48],
  'prop.brick_red': ['props', 12, 16],
  'prop.brick_blue': ['props', 13, 16],
  'prop.brick_yellow': ['props', 14, 16],
  'prop.workbench': ['props', 15, 36],
  'chest.bricks': ['props', 16, 24],
  beebee_screen: ['props', 17, 32],
  green_dragon_screen: ['props', 18, 32],
  'prop.tablet_off': ['props', 19, 32],

  television: ['enemies', 0, 30],
  gaming_system: ['enemies', 1, 32],
  video_tablet: ['enemies', 2, 30],
  interactive_ad: ['enemies', 3, 32],
}

// Keep established character, encounter and prop keys usable in existing data.
const aliases: Record<string, string> = {
  'npc.villager': 'npc.red', 'npc.merchant': 'npc.shopkeeper', 'npc.innkeeper': 'npc.babysitter',
  'prop.hut': 'prop.boathouse',
  pebble: 'npc.cap_screen', pippa: 'npc.shopkeeper_screen', mira: 'npc.lilac_screen',
  nori: 'npc.babysitter_screen', toby: 'npc.red_screen', elder_calla: 'npc.sailor_screen',
  'prop.boat': 'prop.ship_damaged', 'prop.cushion': 'prop.couch', 'prop.lotus_bowl': 'prop.tablet',
  'prop.star': 'prop.brick_yellow', 'prop.lotus_arch': 'television', 'prop.briar': 'interactive_ad',
  'prop.lotus_bud': 'prop.screen_off', great_lotus: 'lotus_screen',
  petal_puff: 'television', clover_hopper: 'gaming_system', tide_pinchy: 'video_tablet',
  drowsy_dew: 'interactive_ad', sweetvine_snare: 'gaming_system', dream_moth: 'video_tablet',
  clinging_briar: 'interactive_ad',
}

export function sprite(asset: string): Sprite {
  const key = aliases[asset] ?? asset
  if (!Object.hasOwn(sprites, key)) throw Error('Missing Lotus sprite: ' + asset)
  return sprites[key]
}

const portraits: Record<string, number> = { baba: 8, beebee: 9, green_dragon: 10 }
const poses = { idle: 0, attack: 1, hurt: 2, down: 3 }

const cellSize = (sheet: Sheet) => sheet === 'field' || sheet === 'scenery' ? 32 : sheet === 'boss' ? 96 : 64

function paint(p: Pixels, sheets: Sheets, sheet: Sheet, cell: number, x: number, y: number, size: number) {
  const width = cellSize(sheet)
  p.ctx.drawImage(sheets[sheet], cell % 4 * width, Math.floor(cell / 4) * width, width, width,
    x - size / 2, y - size, size, size)
}

// The UI uses individual <img> sources. Copy each requested cell once, at native size.
export function pictures(sheets: Sheets) {
  const urls = new Map<string, string>()
  function url(sheet: Sheet, cell: number) {
    const key = sheet + cell
    const cached = urls.get(key)
    if (cached) return cached
    const size = cellSize(sheet)
    const p = pixels(size)
    paint(p, sheets, sheet, cell, size / 2, size, size)
    const result = p.canvas.toDataURL()
    urls.set(key, result)
    return result
  }
  return {
    getPortrait(asset: string) {
      const [sheet, cell] = sprite(asset)
      return url(sheet, portraits[asset] ?? cell)
    },
    getBattleSprite(asset: string, pose: BattlePose = 'idle') {
      const [sheet, cell] = sprite(asset)
      if (asset === 'baba') return url('party', 12 + poses[pose])
      if (sheet === 'boss') return url(sheet, poses[pose])
      // Defeated small enemies fade out on their damaged frame.
      if (sheet === 'enemies') return url(sheet, cell + Math.min(poses[pose], 2) * 4)
      return url(sheet, cell)
    },
  }
}

export function drawSprite(p: Pixels, sheets: Sheets, asset: string, x: number, y: number, dir: Dir = 'down', stride = 0) {
  const [sheet, cell, size] = sprite(asset)
  // The first two rows of field match party. The next three match villagers.
  if (sheet === 'villagers') return paint(p, sheets, 'field', 8 + cell, x, y, size)
  if (asset !== 'baba') return paint(p, sheets, sheet === 'party' ? 'field' : sheet, cell, x, y, size)
  const stepping = stride % 2 === 1
  const facing = dir === 'up' ? 3 : dir === 'down' ? (stepping ? 1 : 0) : (stepping ? 2 : 7)
  p.ctx.save()
  p.ctx.translate(x, y - Number(stepping))
  // The placeholder sheet uses the matching side view for diagonal steps.
  if (dir.endsWith('left') || (dir === 'down' && stride === 3)) p.ctx.scale(-1, 1)
  paint(p, sheets, 'field', facing, 0, 0, size)
  p.ctx.restore()
}
