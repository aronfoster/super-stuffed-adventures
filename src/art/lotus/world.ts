import { TILE_SIZE as T, type ArrowDir, type EntityView } from '../../engine/types.ts'
import { isArrowDir } from '../../engine/rules.ts'
import type { MapView } from '../../map/index.ts'
import { pixels, type Pixels } from '../../map/pixels.ts'
import { drawSprite, sprite, type Sheets } from './characters.ts'
import { fixture } from './lotusEnvironment.ts'

export type ExitArrowTarget = { x: number; y: number; w?: number; h?: number; arrow?: ArrowDir | string }
export type ExitArrowTurn = -1 | 0 | 1 | 2

const ARROW_TURNS: Record<ArrowDir, ExitArrowTurn> = { up: 0, right: 1, down: 2, left: -1 }

/** Effective arrow direction for an exit: explicit override, otherwise inferred from map edges. */
export function exitArrowDir(entity: ExitArrowTarget, map: { width: number; height: number }): ArrowDir {
  if (isArrowDir(entity.arrow)) return entity.arrow
  const w = Math.max(1, Number(entity.w) || 1)
  const h = Math.max(1, Number(entity.h) || 1)
  if (entity.x === 0) return 'left'
  if (entity.x + w === map.width) return 'right'
  if (entity.y + h === map.height) return 'down'
  return 'up'
}

/** Quarter-turns clockwise from up for drawing the exit arrow fixture (`rotate(turn * Math.PI / 2)`). */
export function exitArrowTurn(entity: ExitArrowTarget, map: { width: number; height: number }): ExitArrowTurn {
  return ARROW_TURNS[exitArrowDir(entity, map)]
}

const bobOffset = (frame: number, x: number) => (frame + x) % 10 < 5 ? 0 : 1

// The mask and the drawing must follow the same animation, including stationary props.
function spriteFeet(e: EntityView, frame: number) {
  const bob = e.asset?.startsWith('prop.') || e.asset?.startsWith('chest.') ? 0 : bobOffset(frame, e.x)
  return { x: (e.x + e.w / 2) * T, y: (e.y + e.h) * T - bob }
}

// Cache the same bottom-anchored pixels used for drawing, without the ground shadow.
export function createHitMask(sheets: Sheets) {
  const masks = new Map<string, ImageData>()
  return (e: EntityView, frame: number) => {
    if (!e.asset) return
    let mask = masks.get(e.asset)
    if (!mask) {
      const size = sprite(e.asset)[2]
      const p = pixels(size)
      drawSprite(p, sheets, e.asset, size / 2, size)
      mask = p.ctx.getImageData(0, 0, size, size)
      masks.set(e.asset, mask)
    }
    const { x, y } = spriteFeet(e, frame)
    return { mask, x: x - mask.width / 2, y: y - mask.height }
  }
}

export function drawActors(p: Pixels, view: MapView, stride: number, frame: number,
  sheets: Sheets & { village: HTMLImageElement }) {
  const { map, player } = view
  const shadow = (x: number, y: number) => {
    p.ctx.save()
    p.ctx.globalAlpha = .35
    fixture(p, sheets.village, 'shadow', x - 9, y - 5)
    p.ctx.restore()
  }
  for (const e of view.entities) {
    const x = (e.x + e.w / 2) * T, y = (e.y + e.h) * T
    if (!e.asset) {
      if (e.id.startsWith('exit')) {
        const turn = exitArrowTurn(e, map)
        p.ctx.save()
        p.ctx.translate(x, y - e.h * T / 2)
        p.ctx.rotate(turn * Math.PI / 2)
        fixture(p, sheets.village, 'arrow', -8, -8 + bobOffset(frame, e.x))
        p.ctx.restore()
      }
      continue
    }
    shadow(x, y)
    const feet = spriteFeet(e, frame)
    drawSprite(p, sheets, e.asset, feet.x, feet.y)
  }
  const x = Math.round((player.x + .5) * T), y = Math.round((player.y + 1) * T)
  shadow(x, y)
  drawSprite(p, sheets, player.asset, x, y, player.dir, stride)
}
