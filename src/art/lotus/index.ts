import './effects.css'
import type { GameArt } from '../../map/index.ts'
import { pictures } from './characters.ts'
import { getBattleBackdrop } from './scenery.ts'
import { createHitMask, drawActors, sea, terrain } from './world.ts'

async function load(name: string) {
  const image = new Image()
  image.src = import.meta.env.BASE_URL + 'lotus-' + name + '.png'
  await image.decode()
  return image
}

// launch() awaits loadMapArt before mounting any portraits or battle panels.
let ui: ReturnType<typeof pictures>
export const lotusArt: GameArt = {
  getBattleBackdrop,
  getPortrait: asset => ui.getPortrait(asset),
  getBattleSprite: (asset, pose) => ui.getBattleSprite(asset, pose),
  async loadMapArt() {
    const [atlas, title, field, party, villagers, props, enemies, boss] = await Promise.all([
      load('environment'), load('title'), load('field'), load('party'), load('villagers'),
      load('props'), load('enemies'), load('boss'),
    ])
    const sheets = { field, party, villagers, props, enemies, boss }
    ui = pictures(sheets)
    return {
      hitMask: createHitMask(sheets),
      createTitle(width, height) {
        const scale = Math.max(width / title.width, height / title.height)
        const w = Math.ceil(title.width * scale), h = Math.ceil(title.height * scale)
        return p => p.ctx.drawImage(title, Math.floor((width - w) / 2), Math.floor((height - h) / 2), w, h)
      },
      createMap(map) {
        const backdrop = terrain(map, atlas)
        return (p, view, { x, y }, stride, frame) => {
          if (map.indoor) p.box('#293454', x, y, p.canvas.width, p.canvas.height)
          else sea(p, x, y, frame, backdrop)
          p.ctx.drawImage(backdrop, 0, 0)
          drawActors(p, view, stride, frame, atlas, sheets)
        }
      },
    }
  },
}
