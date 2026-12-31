import './effects.css'
import type { GameArt } from '../../map/index.ts'
import { getBattleSprite, getPortrait } from './characters.ts'
import { getBattleBackdrop, panorama } from './scenery.ts'
import { drawActors, hitMask, loadAtlas, sea, surf, terrain } from './world.ts'

export const lotusArt: GameArt = {
  getBattleBackdrop,
  getPortrait,
  getBattleSprite,
  async loadMapArt() {
    const atlas = await loadAtlas()
    return {
      hitMask,
      createTitle(width, height) {
        const backdrop = panorama(width, height, true)
        return (p, frame) => {
          p.ctx.drawImage(backdrop, 0, 0)
          surf(p, frame)
        }
      },
      createMap(map) {
        const backdrop = terrain(map, atlas)
        return (p, view, { x, y }, stride, frame) => {
          if (map.indoor) p.box('#293454', x, y, p.canvas.width, p.canvas.height)
          else sea(p, x, y, frame, backdrop)
          p.ctx.drawImage(backdrop, 0, 0)
          drawActors(p, view, stride, frame, atlas)
        }
      },
    }
  },
}
