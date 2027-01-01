// The smallest complete game: one room, one hero, one gear slot and one foe, drawn as flat colors.
import { TILE_SIZE as T, type GameData } from '../../../src/engine/types.ts'
import type { GameArt } from '../../../src/map/index.ts'

export const storageKeys = { save: 'shapes.save', settings: 'shapes.settings' }

export const data: GameData = {
  version: 1,
  title: 'Shape Quest: Duel',
  start: { at: { map: 'room', x: 1, y: 1 }, party: ['square'], gold: 0, items: { prism: 1 } },
  levels: [0],
  characters: { square: { name: 'Red Square', portrait: 'square' } },
  heroes: {
    square: {
      asset: 'square', battleAsset: 'battleSquare', skills: [],
      base: { hp: 7, mp: 0, attack: 9, defense: 1, speed: 2 },
      growth: { hp: 0, mp: 0, attack: 0, defense: 0, speed: 0 },
    },
  },
  skills: {},
  slots: { lens: 'Lens' },
  items: { prism: { name: 'Glass Prism', description: 'It bends light.', gear: { slot: 'lens', bonus: { hp: 4 } } } },
  enemies: { circle: { name: 'Blue Circle', asset: 'circle', stats: { hp: 1, mp: 0, attack: 1, defense: 0, speed: 1 }, xp: 0, gold: 3 } },
  encounters: { duel: { enemies: ['circle'], backdrop: 'wall', intro: 'Blue Circle rolls up.' } },
  shops: {}, quests: {}, scenes: {},
  maps: {
    room: {
      name: 'Plain Room',
      tiles: ['#######', '#.....#', '#.....#', '#######'],
      legend: { '#': { asset: 'wall', solid: true }, '.': { asset: 'floor' } },
      entities: [{
        id: 'rival', x: 5, y: 2, name: 'Blue Circle', asset: 'circle', when: { notFlags: ['won'] },
        use: [{ steps: [{ t: 'battle', encounter: 'duel' }, { t: 'flag', flag: 'won' }] }],
      }],
    },
  },
}

export const colors: Record<string, string> = {
  title: '#102030', wall: '#405060', floor: '#d0c0b0', square: '#e01020', battleSquare: '#ff2020', circle: '#1040f0',
}

export const picture = (asset: string) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><path fill="${colors[asset]}" d="M0 0h64v64H0z"/></svg>`)}`

export const art: GameArt = {
  getBattleBackdrop: picture,
  getPortrait: picture,
  getBattleSprite(asset) {
    if (asset !== 'battleSquare' && asset !== 'circle') throw new Error(`Unknown battle sprite: ${asset}`)
    return picture(asset)
  },
  loadMapArt: async () => ({
    createTitle: (width, height) => ({ box }) => box(colors.title, 0, 0, width, height),
    createMap: map => ({ box, canvas }, { player, entities }, origin) => {
      box(colors.wall, origin.x, origin.y, canvas.width, canvas.height)
      map.tiles.forEach((row, y) => [...row].forEach((tile, x) => box(colors[map.legend[tile].asset], x * T, y * T, T, T)))
      for (const { asset, x, y } of [...entities, player]) if (asset) box(colors[asset], x * T, y * T, T, T)
    },
  }),
}
