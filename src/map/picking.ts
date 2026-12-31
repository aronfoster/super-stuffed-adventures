import { TILE_SIZE as T, type EntityView, type Point } from '../engine/types.ts'

/** Top-left world pixel and alpha mask of the displayed sprite. */
export type HitMask = Point & { mask: ImageData }

export function pickTile(entities: EntityView[], px: number, py: number,
  maskFor: (entity: EntityView) => HitMask | undefined) {
  const x = Math.floor(px / T), y = Math.floor(py / T)
  // A direct tap on any footprint (including a walk-on exit) takes priority.
  if (entities.some(e => x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h)) return { x, y }

  // Check overhangs in reverse paint order, letting transparent pixels fall through.
  for (let i = entities.length - 1; i >= 0; i--) {
    const e = entities[i]
    if (!e.tappable) continue
    const hit = maskFor(e)
    if (!hit) continue
    const { mask } = hit
    const u = Math.floor(px) - hit.x
    const v = Math.floor(py) - hit.y
    if (u >= 0 && u < mask.width && v >= 0 && v < mask.height && mask.data[(v * mask.width + u) * 4 + 3])
      return { x: e.x, y: e.y }
  }
  return { x, y }
}
