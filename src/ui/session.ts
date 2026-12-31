// Connects engine actions to saving and walking. No DOM and no game rules here.
import type { Action, GameEvent, GameView, Route, SaveFile } from '../engine/types.ts'
import type { MapRenderer } from '../map/index.ts'
import { debug, debugOn, describeAction } from './debug.ts'
import type { SaveResult, Store } from './storage.ts'

export interface GameLike {
  view(): GameView
  dispatch(action: Action): GameEvent[]
  route(x: number, y: number): Route | null
  save(): SaveFile
}

export class Session {
  readonly game: GameLike
  private readonly store: Pick<Store, 'save'>
  private readonly isReadable: (text: string) => boolean
  private readonly onAutosave: (result: SaveResult) => void

  constructor(
    game: GameLike, store: Pick<Store, 'save'>,
    isReadable: (text: string) => boolean, onAutosave: (result: SaveResult) => void,
  ) {
    this.game = game
    this.store = store
    this.isReadable = isReadable
    this.onAutosave = onAutosave
  }

  view(): GameView { return this.game.view() }

  send(action: Action): GameEvent[] {
    const before = debugOn() ? this.game.view() : null
    const events = this.game.dispatch(action)
    if (before) debug('action', () => describeAction(action, before, this.game.view(), events))
    // One write covers several autosave events from the same action.
    if (events.some(event => event.t === 'autosave')) this.onAutosave(this.save())
    return events
  }

  save(): SaveResult {
    return this.store.save(JSON.stringify(this.game.save()), this.isReadable)
  }
}

/** Walks a route, letting the engine approve each tile, then interacts if the route asks for it. */
export async function follow(
  session: Session, renderer: Pick<MapRenderer, 'walk'>, route: Route, interrupted: () => boolean = () => false,
): Promise<GameEvent[]> {
  const events: GameEvent[] = []
  let stopped = false
  if (route.steps.length) {
    await renderer.walk(route.steps, to => {
      if (stopped) return false
      const latest = session.send({ t: 'step', to: { x: to.x, y: to.y } })
      events.push(...latest)
      stopped = session.view().mode !== 'explore'
        || latest.some(event => event.t === 'travelled' || event.t === 'rejected')
        || interrupted()
      return !stopped
    })
  }
  if (!stopped && !interrupted() && route.interact !== undefined) {
    events.push(...session.send({ t: 'interact', id: route.interact }))
  }
  return events
}
