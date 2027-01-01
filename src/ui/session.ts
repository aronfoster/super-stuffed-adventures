// Connects engine actions to saving and walking. No DOM and no game rules here.
import type { Action, GameEvent, GameView, Route, RoutePreference, SaveFile } from '../engine/types.ts'
import type { MapRenderer } from '../map/index.ts'
import { debug, debugOn, describeAction } from './debug.ts'
import type { SaveBaseline, SaveResult, Store } from './storage.ts'

export interface GameLike {
  view(): GameView
  dispatch(action: Action): GameEvent[]
  route(x: number, y: number, preference: RoutePreference): Route | null
  save(): SaveFile
}

export class Session {
  readonly game: GameLike
  private readonly store: Pick<Store, 'save'>
  private readonly baseline: SaveBaseline
  private conflict: SaveResult | null = null
  private readonly onAutosave: (result: SaveResult) => void

  constructor(
    game: GameLike, store: Pick<Store, 'save'>,
    baseline: SaveBaseline, onAutosave: (result: SaveResult) => void,
  ) {
    this.game = game
    this.store = store
    this.baseline = { ...baseline }
    this.onAutosave = onAutosave
  }

  view(): GameView { return this.game.view() }

  send(action: Action): GameEvent[] {
    const before = debugOn() ? this.game.view() : null
    const events = this.game.dispatch(action)
    if (before) debug('action', () => describeAction(action, before, this.game.view(), events))
    // One write covers several autosave events from the same action.
    if (!this.conflict && events.some(event => event.t === 'autosave')) this.onAutosave(this.save())
    return events
  }

  get savingStopped() { return this.conflict !== null }

  save(): SaveResult {
    // Dismissing the warning never authorizes this session to overwrite the slot.
    if (this.conflict) return this.conflict
    const result = this.store.save(JSON.stringify(this.game.save()), this.baseline)
    if (!result.ok && result.conflict) this.conflict = result
    return result
  }
}

/** Walks a route, letting the engine approve each tile, then interacts if the route asks for it. */
export async function follow(
  session: Session, renderer: Pick<MapRenderer, 'walk'>, route: Route, interrupted: () => boolean = () => false,
  onStep?: (view: GameView) => void,
): Promise<GameEvent[]> {
  const events: GameEvent[] = []
  const savingStoppedAtStart = session.savingStopped
  let stopped = false
  if (route.steps.length) {
    await renderer.walk(route.steps, to => {
      if (stopped) return false
      const latest = session.send({ t: 'step', to: { x: to.x, y: to.y } })
      events.push(...latest)
      const view = session.view()
      stopped = view.mode !== 'explore'
        || session.savingStopped !== savingStoppedAtStart
        || latest.some(event => event.t === 'travelled' || event.t === 'rejected')
        || interrupted()
      if (!stopped) onStep?.(view)
      return !stopped
    })
  }
  if (!stopped && !interrupted() && route.interact !== undefined) {
    events.push(...session.send({ t: 'interact', id: route.interact }))
  }
  return events
}
