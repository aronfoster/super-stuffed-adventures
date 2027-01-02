import { CANVAS, Game, Scene, type GameObjects, type Input } from 'phaser'
import { TILE_SIZE as T, type EntityView, type GameView, type Point } from '../engine/types.ts'
import { stepDirection } from '../engine/rules.ts'
import { pixels, type Pixels } from './pixels.ts'
import { pickTile, type HitMask } from './picking.ts'

export type { Pixels, HitMask }

type Tile = Point
type TapHandler = (tile: Tile, client: Point) => void
type Insets = { top: number; right: number; bottom: number; left: number }
export type BattlePose = 'idle' | 'attack' | 'hurt' | 'down'
export type MapView = Pick<GameView, 'map' | 'player' | 'entities'>

export interface GameArt {
  getBattleBackdrop(asset: string): string
  getPortrait(asset: string): string
  getBattleSprite(asset: string, pose?: BattlePose): string
  /** Picture for an item that names its own art. The menu draws a plain icon otherwise. */
  getItemIcon?(asset: string): string | undefined
  loadMapArt(): Promise<MapArt>
}

/** Prepare static layers once per resize or map change. Map drawing uses world pixels. */
export interface MapArt {
  createTitle(width: number, height: number): (surface: Pixels, frame: number) => void
  createMap(map: MapView['map']): (surface: Pixels, view: MapView, origin: Point, stride: number, frame: number) => void
  hitMask?(entity: EntityView, frame: number): HitMask | undefined
}

export interface MapRenderer {
  showTitle(): void
  showMap(view: GameView): void
  onTap(cb: TapHandler): () => void
  walk(path: Tile[], onStep?: (tile: Tile, index: number) => boolean | void): Promise<Tile>
  setInputEnabled(on: boolean): void
  setReducedMotion(on: boolean): void
  setInsets(insets: Insets): void
  pause(): void
  resume(): void
  resize(): void
  destroy(): void
}

// Let the camera travel a little beyond each edge so edge tiles remain tappable.
function scroll(focus: number, size: number, visible: number, inset: number) {
  const padding = 24
  const start = size + 2 * padding <= visible ? (size - visible) / 2
    : Math.max(-padding, Math.min(size - visible + padding, focus - visible / 2))
  return Math.round(start - inset)
}

function sameMap(a: MapView['map'] | undefined, b: MapView['map']) {
  return !!a && a.id === b.id && a.indoor === b.indoor && a.outside === b.outside && a.tileset === b.tileset &&
    a.width === b.width && a.height === b.height && a.tiles === b.tiles && a.legend === b.legend && a.decor === b.decor
}

export async function createMapRenderer(container: HTMLElement, opts: { reducedMotion: boolean; art: GameArt }): Promise<MapRenderer> {
  if (!document.createElement('canvas').getContext('2d')) throw Error('Canvas unavailable')
  const art = await opts.art.loadMapArt()
  let reduced = opts.reducedMotion
  let enabled = true
  let paused = false
  let insets = { top: 0, bottom: 0, left: 0, right: 0 }
  const taps = new Set<TapHandler>()
  let view: MapView | undefined
  let last = { x: 0, y: 0 }
  let advance: ((delta: number) => void) | undefined
  let finish: (() => void) | undefined
  let stride = 0
  let time = 0
  let drawnFrame = 0
  let dirty = true
  let pan: { x: number; y: number; elapsed: number } | undefined
  let mapVisible = false
  let scale = 1
  let surface: Pixels
  let drawTitle: ReturnType<MapArt['createTitle']>
  let drawMap: ReturnType<MapArt['createMap']>
  let overlay: GameObjects.Image

  return new Promise((resolve, reject) => {
    class MapScene extends Scene {
      create() {
        try {
          const camera = this.cameras.main
          const resize = () => {
            pan = undefined
            mapVisible = false
            const w = container.clientWidth || 320
            const h = container.clientHeight || 180
            scale = Math.max(2, Math.round(Math.min(w, h) / 208))
            const width = Math.ceil(w / scale)
            const height = Math.ceil(h / scale)
            this.scale.resize(width, height)
            if (overlay) {
              overlay.destroy()
              this.textures.remove('viewport')
            }
            surface = pixels(width, height)
            this.textures.addCanvas('viewport', surface.canvas)
            overlay = this.add.image(0, 0, 'viewport').setOrigin(0).setScrollFactor(0)
            if (!view) drawTitle = art.createTitle(width, height)
            dirty = true
          }
          Object.assign(this.game.canvas.style, { width: '100%', height: '100%', display: 'block', touchAction: 'none', imageRendering: 'pixelated' })
          resize()
          const observer = new ResizeObserver(resize)
          observer.observe(container)
          this.input.on('pointerup', (pointer: Input.Pointer) => {
            if (!enabled || paused || !view || pointer.getDistance() > 12) return
            const { x, y } = pickTile(view.entities, pointer.x + camera.scrollX, pointer.y + camera.scrollY,
              entity => art.hitMask?.(entity, drawnFrame))
            if (x < 0 || y < 0 || x >= view.map.width || y >= view.map.height) return
            // The UI compares taps in viewport pixels, independent of camera scroll and canvas scale.
            const event = pointer.event
            const source = 'changedTouches' in event
              ? Array.from(event.changedTouches).find(touch => touch.identifier === pointer.identifier)!
              : event
            taps.forEach(cb => cb({ x, y }, { x: source.clientX, y: source.clientY }))
          })
          resolve({
            showTitle() {
              finish?.()
              pan = undefined
              mapVisible = false
              if (view) drawTitle = art.createTitle(surface.canvas.width, surface.canvas.height)
              view = undefined
              dirty = true
            },
            showMap(next) {
              finish?.()
              const switched = view?.map.id !== next.map.id
              if (switched || !sameMap(view?.map, next.map)) {
                drawMap = art.createMap(next.map)
                if (switched) {
                  pan = undefined
                  mapVisible = false
                }
              }
              const player = { ...next.player }
              view = { map: next.map, entities: next.entities, player }
              last = { x: player.x, y: player.y }
              dirty = true
            },
            onTap(cb) { taps.add(cb); return () => taps.delete(cb) },
            walk(path, step) {
              finish?.()
              if (!view || !path.length) return Promise.resolve(last)
              const { player } = view
              return new Promise<Tile>((done, fail) => {
                let index = 0
                let elapsed = 0
                finish = () => {
                  advance = finish = undefined
                  stride = 0
                  Object.assign(player, last)
                  dirty = true
                  done(last)
                }
                advance = delta => {
                  elapsed += delta
                  const to = path[index]
                  const dx = to.x - last.x, dy = to.y - last.y
                  player.dir = stepDirection(dx, dy)
                  const duration = 150 * (dx && dy ? Math.SQRT2 : 1)
                  const t = reduced ? 1 : Math.min(1, elapsed / duration)
                  player.x = last.x + dx * t
                  player.y = last.y + dy * t
                  stride = reduced ? 0 : Math.floor(t * 4) % 4
                  dirty = true
                  if (t < 1) return
                  elapsed = reduced ? 0 : elapsed - duration
                  last = to
                  try {
                    if (step?.(to, index) === false || ++index === path.length) finish?.()
                  } catch (error) {
                    fail(error)
                    finish?.()
                  }
                }
              })
            },
            setInputEnabled(on) { enabled = on },
            setReducedMotion(on) { reduced = on; dirty = true },
            setInsets(value) {
              if (value.top === insets.top && value.bottom === insets.bottom &&
                  value.left === insets.left && value.right === insets.right) return
              if (mapVisible && !reduced) pan = { x: camera.scrollX, y: camera.scrollY, elapsed: 0 }
              insets = value
              dirty = true
            },
            pause() { paused = true },
            resume() { paused = false; dirty = true },
            resize,
            destroy: () => {
              observer.disconnect()
              finish?.()
              taps.clear()
              this.game.destroy(true)
            },
          })
        } catch (error) {
          this.game.destroy(true)
          reject(error)
        }
      }

      update(_: number, delta: number) {
        if (paused) return
        advance?.(delta)
        const frame = reduced ? 0 : Math.floor(time / 140)
        time += delta
        if (!dirty && !pan && (reduced || frame === Math.floor(time / 140))) return
        dirty = false
        const { ctx, canvas } = surface
        const { width, height } = canvas
        const camera = this.cameras.main
        if (!view) {
          camera.setScroll(0, 0)
          drawTitle(surface, frame)
          return
        }
        const { top, left, right, bottom } = insets
        const { player, map } = view
        let x = scroll((player.x + .5) * T, map.width * T, width - (left + right) / scale, left / scale)
        let y = scroll((player.y + .5) * T, map.height * T, height - (top + bottom) / scale, top / scale)
        if (pan) {
          pan.elapsed += delta
          const t = reduced ? 1 : Math.min(1, pan.elapsed / 250)
          const ease = t * t * (3 - 2 * t)
          x = Math.round(pan.x + (x - pan.x) * ease)
          y = Math.round(pan.y + (y - pan.y) * ease)
          if (t === 1) pan = undefined
        }
        camera.setScroll(x, y)
        mapVisible = true
        ctx.save()
        ctx.translate(-x, -y)
        drawnFrame = frame
        drawMap(surface, view, { x, y }, stride, frame)
        ctx.restore()
      }
    }
    new Game({
      type: CANVAS, parent: container, width: 320, height: 180, pixelArt: true,
      scene: MapScene, banner: false, audio: { noAudio: true }, input: { keyboard: false },
    })
  })
}
