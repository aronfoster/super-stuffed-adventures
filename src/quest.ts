// Provisional Starlight Bridge rules. Plain data in, plain data out: no Phaser, storage or input.
export type Point = { x: number, y: number }
export type Target = 'star' | 'rose' | 'sky' | 'bridge' | 'home'
export type Quest = { met: boolean, rose: boolean, sky: boolean, mended: boolean, home: boolean }

export const spots: Record<Target | 'start', Point> = {
  start: { x: 76, y: 128 },
  star: { x: 146, y: 100 },
  rose: { x: 48, y: 72 },
  sky: { x: 128, y: 148 },
  bridge: { x: 204, y: 112 },
  home: { x: 267, y: 76 },
}

const river = { left: 185, right: 222 }
const meadows = {
  left: { min: 20, max: 173, bank: { x: 173, y: 112 } },
  right: { min: 233, max: 301, bank: { x: 233, y: 112 } },
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y

export const newQuest = (): Quest =>
  ({ met: false, rose: false, sky: false, mended: false, home: false })

/** What the player can usefully touch now. Empty once the star is home. */
export function targets(q: Quest): Target[] {
  if (q.home) return []
  if (!q.met) return ['star']
  if (!q.rose || !q.sky) return (['rose', 'sky'] as const).filter(patch => !q[patch])
  return q.mended ? ['home'] : ['bridge']
}

/** Returns the next state, or the same object when the target is not available. */
export function interact(q: Quest, t: Target): Quest {
  if (!targets(q).includes(t)) return q
  switch (t) {
    case 'star': return { ...q, met: true }
    case 'bridge': return { ...q, mended: true }
    default: return { ...q, [t]: true }
  }
}

/**
 * Waypoints after `from`, always ending with the destination. Taps on the river
 * stop on the walker's own side, as do taps across it until the bridge is mended.
 */
export function walk(q: Quest, from: Point, to: Point): Point[] {
  const here = from.x < spots.bridge.x ? 'left' : 'right'
  const wanted = to.x < river.left ? 'left' : to.x > river.right ? 'right' : here
  const there = q.mended ? wanted : here
  const { min, max } = meadows[there]
  const end = { x: clamp(to.x, min, max), y: clamp(to.y, 62, 157) }
  if (here === there) return [end]

  const crossing = [{ ...meadows[here].bank }, { ...meadows[there].bank }]
  if (same(from, crossing[0])) crossing.shift()
  if (same(end, meadows[there].bank)) crossing.pop()
  return [...crossing, end]
}
