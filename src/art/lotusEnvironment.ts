export const LOTUS_ENVIRONMENT_URL = `${import.meta.env.BASE_URL}lotus-environment.png`

type Frame = readonly [x: number, y: number, width: number, height: number]

// Pixel rectangles. Sprites with transparency are drawn over a ground tile.
// A lookup can be undefined so the renderer can draw its own art for other keys.
export const LOTUS_ENVIRONMENT_FRAMES: Readonly<Partial<Record<string, Frame>>> = {
  'tile.sand': [0, 0, 16, 16],
  'tile.water': [16, 0, 16, 16],
  'tile.water.ripple': [32, 0, 16, 16],
  'tile.grass': [48, 0, 16, 16],
  'tile.clover': [64, 0, 16, 16],
  'tile.path': [80, 0, 16, 16],
  'tile.dock': [96, 0, 16, 16],
  'tile.bridge': [112, 0, 16, 16],
  'tile.floor': [0, 16, 16, 16],
  'tile.wall': [16, 16, 16, 16],
  'tile.cliff': [32, 16, 16, 16],
  'tile.marble': [48, 16, 16, 16],
  'tile.rug': [64, 16, 16, 16],
  'tile.roof': [80, 16, 16, 16],
  'tile.door': [96, 16, 16, 16],
  'tile.counter': [112, 16, 16, 16],
  'tile.tree': [0, 32, 16, 16],
  'tile.palm': [16, 32, 16, 16],
  'tile.flowers': [32, 32, 16, 16],
  'tile.rock': [48, 32, 16, 16],
  'chest.closed': [64, 32, 16, 16],
  'prop.hut': [80, 32, 48, 48],
  'chest.open': [0, 48, 16, 16],
  'prop.sign': [16, 48, 16, 16],
  'npc.villager': [32, 48, 16, 16],
  'npc.merchant': [48, 48, 16, 16],
  'npc.innkeeper': [64, 48, 16, 16],
}
