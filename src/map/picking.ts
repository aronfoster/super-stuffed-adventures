import { TILE_SIZE as T, type EntityView } from '../engine/types.ts'

export const bobOffset = (frame: number, x: number) => (frame + x) % 10 < 5 ? 0 : 1

export function pickTile(entities: EntityView[], px: number, py: number, frame: number,
  maskFor: (asset: string) => ImageData | undefined) {
  const x = Math.floor(px / T), y = Math.floor(py / T)
  // A direct tap on any footprint (including a walk-on exit) takes priority.
  if (entities.some(e => x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h)) return { x, y }

  // Check overhangs in reverse paint order, letting transparent pixels fall through.
  for (let i = entities.length - 1; i >= 0; i--) {
    const e = entities[i]
    if (!e.tappable || !e.asset) continue
    const mask = maskFor(e.asset)
    if (!mask) continue
    const bob = e.asset.startsWith('prop.') ? 0 : bobOffset(frame, e.x)
    const u = Math.floor(px) - (e.x + e.w / 2) * T + mask.width / 2
    const v = Math.floor(py) - (e.y + e.h) * T + bob + mask.height - 1
    if (u >= 0 && u < mask.width && v >= 0 && v < mask.height && mask.data[(v * mask.width + u) * 4 + 3])
      return { x: e.x, y: e.y }
  }
  return { x, y }
}
