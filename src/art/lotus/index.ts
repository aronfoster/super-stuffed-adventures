import './effects.css'
import type { GameArt } from '../../map/index.ts'
import { pictures } from './characters.ts'
import { getBattleBackdrop } from './scenery.ts'
import { createHitMask, drawActors } from './world.ts'
import { terrain } from './lotusEnvironment.ts'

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
    const [environment, edges, scenery, village, title, field, party, villagers, props, enemies, boss] = await Promise.all([
      load('environment'), load('edges'), load('scenery'), load('village'),
      load('title'), load('field'), load('party'), load('villagers'),
      load('props'), load('enemies'), load('boss'),
    ])
    const sheets = { environment, edges, scenery, village, field, party, villagers, props, enemies, boss }
    ui = pictures(sheets)
    return {
      hitMask: createHitMask(sheets),
      createTitle(width, height) {
        const scale = Math.max(width / title.width, height / title.height)
        const w = Math.ceil(title.width * scale), h = Math.ceil(title.height * scale)
        return p => p.ctx.drawImage(title, Math.floor((width - w) / 2), Math.floor((height - h) / 2), w, h)
      },
      createMap(map) {
        const backdrop = terrain(map, sheets)
        return (p, view, { x, y }, stride, frame) => {
          backdrop(p, x, y, frame)
          drawActors(p, view, stride, frame, sheets)
        }
      },
    }
  },
}
