import { BlendModes, Scene } from 'phaser'
import type { GameObjects, Tweens } from 'phaser'
import { drawMap, lightHome, makeToken, mendBridge } from './art'
import { interact, newQuest, spots, targets, walk } from './quest'
import type { Point, Quest, Target } from './quest'

type Patch = 'rose' | 'sky'
type Walker = {
  root: GameObjects.Container
  body: GameObjects.Container // hops above the shadow
  shadow: GameObjects.Ellipse
  last: Point
  stride: number
  joyUntil: number
}

const doorstep: Point = { x: 267, y: 112 }
const banks = { left: { x: 173, y: 112 }, right: { x: 233, y: 112 } }

// Touch areas are far larger than the art and include the arrow bobbing above it.
const reach: Record<Target, { x: number, up: number, down: number }> = {
  star: { x: 27, up: 46, down: 27 },
  rose: { x: 27, up: 46, down: 27 },
  sky: { x: 27, up: 46, down: 27 },
  bridge: { x: 31, up: 52, down: 26 },
  home: { x: 36, up: 62, down: 48 },
}
const arrowHeight: Record<Target, number> = { star: 21, rose: 21, sky: 21, bridge: 27, home: 37 }

const msPerPixel = 12
const followGap = 18
const party = [0xffcb62, 0xfff2cf, 0xe58189, 0x8fd3ff]

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const at = ({ x, y }: Point): Point => ({ x, y })
const inside = (t: Target, p: Point) =>
  Math.abs(p.x - spots[t].x) <= reach[t].x &&
  p.y >= spots[t].y - reach[t].up && p.y <= spots[t].y + reach[t].down

/** Shows the quest and turns touches into moves. The rules live in quest.ts. */
export class Adventure extends Scene {
  private quest!: Quest
  private busy = false
  private goal?: Target
  private journey?: Tweens.Tween
  private hero!: Walker
  private friend!: Walker
  private following = false
  private trail: Point[] = []
  private hints: GameObjects.Container[] = []
  private patches!: Record<Patch, GameObjects.Container>
  private carried: Partial<Record<Patch, GameObjects.Image>> = {}

  constructor(
    private readonly onChange: (quest: Quest) => void,
    private readonly onLost: () => void,
  ) {
    super('adventure')
  }

  create() {
    this.quest = newQuest()
    this.busy = false
    this.goal = undefined
    this.journey = undefined
    this.following = false
    this.trail = []
    this.hints = []
    this.carried = {}

    this.makeGlow()
    drawMap(this)
    this.patches = { rose: this.makePatch('rose'), sky: this.makePatch('sky') }
    this.friend = this.makeWalker('star', spots.star)
    this.hero = this.makeWalker('heart', spots.start)

    this.input.on('pointerdown', (pointer: { worldX: number, worldY: number }) =>
      this.tap({ x: pointer.worldX, y: pointer.worldY }))
    this.showHints()
    this.onChange(this.quest)
  }

  update(time: number, delta: number) {
    if (this.following) this.follow(delta)
    for (const walker of [this.hero, this.friend]) this.animate(walker, time)
  }

  /** Makes the current goal stand out, for anyone who cannot hear the guidance. */
  nudge() {
    for (const hint of this.hints) {
      this.ring(hint, 0xffcb62, 34)
      this.time.delayedCall(260, () => { if (hint.active) this.ring(hint, 0xfff2cf, 34) })
    }
  }

  private tap(point: Point) {
    if (this.busy) return
    if (this.quest.home) {
      // The journey is over. Touches add to the party and everyone stays home.
      this.sparkle(point, 8, 18)
      this.cheer(this.hero, 700)
      this.cheer(this.friend, 700)
      return
    }
    const target = targets(this.quest)
      .filter(t => inside(t, point))
      .sort((a, b) => distance(spots[a], point) - distance(spots[b], point))[0]

    if (target) {
      if (target === this.goal) return // extra taps change nothing on the way
      this.goal = target
      this.ring(spots[target], 0xffcb62, 30)
      this.travel(this.route(target), () => this.arrive(target))
      return
    }

    this.goal = undefined
    // The bridge and cottage look inviting before their turn, so answer with a reminder.
    const early = !this.quest.mended && (inside('bridge', point) || inside('home', point))
    const path = this.path(this.ground(point))
    this.ring(path[path.length - 1], 0xfff2cf, 11)
    this.travel(path, () => {
      this.sparkle(this.hero.root, 3, 9)
      if (!early) return
      this.nudge()
      this.onLost()
    })
  }

  private ground(point: Point) {
    if (inside('home', point)) return doorstep
    if (!this.quest.mended || !inside('bridge', point)) return point
    // Once mended, touching the bridge crosses it.
    return this.hero.root.x < spots.bridge.x ? banks.right : banks.left
  }

  private route(target: Target) {
    if (target === 'bridge') return this.path(banks.left)
    if (target === 'home') return this.path(doorstep)
    const path = this.path(spots[target])
    if (target !== 'star') return path

    // Stop beside the star, not on top of it.
    const end = path[path.length - 1]
    const from = path[path.length - 2] ?? at(this.hero.root)
    const length = distance(from, end)
    const keep = Math.max(0, length - followGap) / (length || 1)
    path[path.length - 1] = { x: from.x + (end.x - from.x) * keep, y: from.y + (end.y - from.y) * keep }
    return path
  }

  private path(to: Point) {
    // Keep feet out of the cottage walls.
    const goal = to.x > banks.right.x - 11 ? { x: to.x, y: Math.max(to.y, doorstep.y) } : to
    const from = at(this.hero.root)
    const path = walk(this.quest, from, goal)
    if (from.x <= banks.left.x || from.x >= banks.right.x) return path

    // A change of mind halfway over still leaves by one end of the bridge.
    const end = path[path.length - 1]
    return [end.x < spots.bridge.x ? banks.left : banks.right, end]
  }

  private travel(path: Point[], done: () => void) {
    this.journey?.stop()
    this.journey = undefined
    const [next, ...rest] = path
    if (!next) return done()
    this.journey = this.tweens.add({
      targets: this.hero.root,
      x: next.x,
      y: next.y,
      duration: Math.max(1, distance(this.hero.root, next) * msPerPixel),
      onComplete: () => {
        this.journey = undefined
        this.travel(rest, done)
      },
    })
  }

  private arrive(target: Target) {
    this.goal = undefined
    const next = interact(this.quest, target)
    if (next === this.quest) return
    this.quest = next
    this.busy = true
    this.clearHints()

    const ready = (delay: number) => this.time.delayedCall(delay, () => {
      this.busy = false
      this.showHints()
      this.onChange(this.quest)
    })
    switch (target) {
      case 'star': this.meet(); return ready(900)
      case 'bridge': this.mend(); return ready(2200)
      case 'home': this.celebrate(); return ready(1000)
      default: this.collect(target); return ready(650)
    }
  }

  private meet() {
    this.cheer(this.hero, 800)
    this.cheer(this.friend, 800)
    this.sparkle(this.friend.root, 14, 24)
    this.trail = []
    this.following = true
    for (const kind of ['rose', 'sky'] as const) {
      const patch = this.patches[kind].setVisible(true).setScale(0)
      this.tweens.add({ targets: patch, scale: 1, duration: 420, delay: 380, ease: 'Back.Out' })
      this.time.delayedCall(480, () => this.sparkle(patch, 8, 18))
    }
  }

  private collect(kind: Patch) {
    const patch = this.patches[kind]
    this.sparkle(patch, 12, 22)
    patch.setVisible(false)
    // The patch rides along, so progress stays visible on the map.
    const token = makeToken(this, kind).setPosition(0, 0)
    this.carried[kind] = token
    this.hero.body.add(token)
    this.tweens.add({
      targets: token, x: kind === 'rose' ? -8 : 8, y: 5, scale: 0.5, duration: 420, ease: 'Back.In',
    })
    this.cheer(this.hero, 520)
  }

  private mend() {
    const { x, y } = spots.bridge
    const pieces = (['rose', 'sky'] as const).map((kind, i) => {
      this.carried[kind]?.destroy()
      const piece = makeToken(this, kind)
        .setPosition(this.hero.root.x, this.hero.root.y).setScale(0.5).setDepth(700)
      this.tweens.add({ targets: piece, x: x - 9 + i * 18, scale: 1.1, duration: 550, delay: i * 180 })
      this.tweens.add({ targets: piece, y: y - 26, duration: 275, delay: i * 180, ease: 'Sine.Out' })
      this.tweens.add({ targets: piece, y, duration: 275, delay: 275 + i * 180, ease: 'Sine.In' })
      return piece
    })
    this.carried = {}

    const thread: GameObjects.Rectangle[] = []
    for (let i = 0; i < 6; i++) {
      this.time.delayedCall(800 + i * 110, () => {
        const stitch = this.add.rectangle(x, y - 10 + i * 4, 7, 2, 0xfff2cf).setDepth(710)
        stitch.setAngle(i % 2 ? 20 : -20)
        thread.push(stitch)
        this.sparkle(stitch, 2, 9)
      })
    }
    this.time.delayedCall(1550, () => {
      mendBridge(this)
      for (const piece of [...pieces, ...thread]) piece.destroy()
      this.sparkle(spots.bridge, 24, 38)
      this.cheer(this.hero, 600)
      this.cheer(this.friend, 600)
    })
  }

  private celebrate() {
    lightHome(this)
    this.following = false
    this.tweens.add({ targets: this.hero.root, x: doorstep.x + 17, y: doorstep.y + 2, duration: 300 })
    this.tweens.add({ targets: this.friend.root, x: doorstep.x - 17, y: doorstep.y + 2, duration: 450 })
    this.cheer(this.hero, 5000)
    this.cheer(this.friend, 5000)

    const porch = this.add.image(spots.home.x, spots.home.y, 'glow')
      .setBlendMode(BlendModes.ADD).setTint(0xffcb62).setScale(3).setAlpha(0).setDepth(60)
    this.tweens.add({ targets: porch, alpha: 0.4, duration: 900 })
    this.tweens.add({ targets: porch, scale: 3.4, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.InOut' })
    this.sparkle(spots.home, 26, 48)
    this.time.addEvent({
      delay: 420,
      loop: true,
      callback: () => this.sparkle({
        x: spots.home.x - 36 + Math.random() * 72,
        y: spots.home.y - 34 + Math.random() * 44,
      }, 5, 16),
    })
  }

  // The friend retraces the hero's steps, which keeps it on the bridge too.
  private follow(delta: number) {
    const hero = at(this.hero.root)
    const tip = this.trail[this.trail.length - 1]
    if (!tip || distance(tip, hero) >= 1.5) this.trail.push(hero)

    let previous = at(this.friend.root)
    let remaining = 0
    for (const point of this.trail) {
      remaining += distance(previous, point)
      previous = point
    }
    let step = Math.min(remaining - followGap, delta * 0.13)
    while (step > 0 && this.trail.length) {
      const next = this.trail[0]
      const gap = distance(this.friend.root, next)
      if (gap <= step) {
        this.friend.root.setPosition(next.x, next.y)
        this.trail.shift()
        step -= gap
      } else {
        this.friend.root.x += (next.x - this.friend.root.x) * step / gap
        this.friend.root.y += (next.y - this.friend.root.y) * step / gap
        step = 0
      }
    }
  }

  private animate(walker: Walker, time: number) {
    const { root, body, shadow, last } = walker
    const moved = distance(root, last)
    walker.last = at(root)
    walker.stride = moved > 0.01 ? walker.stride + moved : 0
    let lift = -body.y * 0.7
    if (time < walker.joyUntil) lift = Math.abs(Math.sin(time / 130)) * 8
    else if (moved > 0.01) lift = Math.abs(Math.sin(walker.stride * Math.PI / 17)) * 6
    body.y = lift < 0.1 ? 0 : -lift
    // A little squash on landing gives each hop some weight.
    body.setScale(1 + 0.08 * Math.max(0, 1 - lift / 2) * (moved > 0.01 ? 1 : 0), 1)
    shadow.setScale(1 - lift / 16)
    root.setDepth(100 + root.y)
  }

  private cheer(walker: Walker, duration: number) {
    walker.joyUntil = Math.max(walker.joyUntil, this.time.now + duration)
  }

  private makeWalker(kind: 'heart' | 'star', point: Point): Walker {
    const shadow = this.add.ellipse(0, 9, 16, 6, 0x161735, 0.4)
    const body = this.add.container(0, 0, [makeToken(this, kind)])
    const root = this.add.container(point.x, point.y, [shadow, body])
    return { root, body, shadow, last: at(point), stride: 0, joyUntil: 0 }
  }

  private makePatch(kind: Patch) {
    const { x, y } = spots[kind]
    return this.add.container(x, y, [
      this.add.ellipse(0, 9, 17, 6, 0x161735, 0.35),
      makeToken(this, kind),
    ]).setDepth(100 + y).setVisible(false)
  }

  private makeGlow() {
    if (this.textures.exists('glow')) return
    const texture = this.textures.createCanvas('glow', 32, 32)
    if (!texture) return
    const shade = texture.context.createRadialGradient(16, 16, 2, 16, 16, 16)
    shade.addColorStop(0, 'rgba(255,255,255,.9)')
    shade.addColorStop(1, 'rgba(255,255,255,0)')
    texture.context.fillStyle = shade
    texture.context.fillRect(0, 0, 32, 32)
    texture.refresh()
  }

  private showHints() {
    this.clearHints()
    this.hints = targets(this.quest).map(target => {
      const { x, y } = spots[target]
      const size = target === 'home' || target === 'bridge' ? 2.2 : 1.5
      const glow = this.add.image(0, 0, 'glow').setBlendMode(BlendModes.ADD).setTint(0xffcb62).setScale(size)
      const arrow = this.add.graphics({ y: -arrowHeight[target] })
      arrow.fillStyle(0x211938).fillTriangle(-11, -11, 11, -11, 0, 4)
      arrow.fillStyle(0xffcb62).fillTriangle(-7, -9, 7, -9, 0, 1)
      // The glow sits under the walkers, the arrow above everything.
      const under = this.add.container(x, y, [glow]).setDepth(60)
      const over = this.add.container(x, y, [arrow]).setDepth(800)
      over.once('destroy', () => {
        this.tweens.killTweensOf([glow, arrow])
        under.destroy()
      })
      this.tweens.add({ targets: glow, alpha: { from: 0.45, to: 0.95 }, scale: size * 1.25, duration: 750, yoyo: true, repeat: -1 })
      this.tweens.add({ targets: arrow, y: arrow.y - 5, duration: 480, yoyo: true, repeat: -1, ease: 'Sine.InOut' })
      return over
    })
  }

  private clearHints() {
    for (const hint of this.hints) hint.destroy()
    this.hints = []
  }

  private ring({ x, y }: Point, color: number, size: number) {
    const ring = this.add.circle(x, y, size).setStrokeStyle(2, color).setScale(0.2).setDepth(750)
    this.tweens.add({ targets: ring, scale: 1, alpha: 0, duration: 520, ease: 'Quad.Out', onComplete: () => ring.destroy() })
  }

  private sparkle({ x, y }: Point, count: number, spread: number) {
    for (let i = 0; i < count; i++) {
      const angle = (i + Math.random()) / count * Math.PI * 2
      const far = spread * (0.6 + Math.random() * 0.4)
      const bit = this.add.rectangle(x, y, 3, 3, party[i % party.length]).setDepth(760)
      this.tweens.add({
        targets: bit, x: x + Math.cos(angle) * far, y: y + Math.sin(angle) * far,
        angle: 90, alpha: 0, duration: 450 + Math.random() * 350, ease: 'Quad.Out',
        onComplete: () => bit.destroy(),
      })
    }
  }
}
