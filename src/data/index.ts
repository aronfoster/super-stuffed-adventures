import type { GameData } from '../engine/types.ts'
import world from './world.json' with { type: 'json' }
import cast from './characters.json' with { type: 'json' }
import goods from './items.json' with { type: 'json' }
import battles from './battles.json' with { type: 'json' }
import story from './story.json' with { type: 'json' }
import maps from './maps.json' with { type: 'json' }

export const storageKeys = {
  save: 'super-stuffed-adventures.lotus.save',
  settings: 'super-stuffed-adventures.settings',
}

export const data: GameData = {
  ...world,
  ...cast,
  ...goods,
  ...battles,
  ...story,
  maps,
} as unknown as GameData

export { world, cast, goods, battles, story, maps }
