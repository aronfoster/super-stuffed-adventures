// Opt-in console diagnostics. Open the game with #debug at the end of its address, with no saved setting.
// Lines hold ids, numbers and the game's own refusal notes. Never saves, story text or addresses.
import type { Action, Beat, GameEvent, GameView } from '../engine/types.ts'

export type DebugKind = 'action' | 'beat'

export const debugOn = (): boolean => globalThis.location?.hash === '#debug'

/** One line per entry: `[ssa] <kind> <json>`. The details are only worked out when debugging is on. */
export function debug(kind: DebugKind, details: () => object | null): void {
  if (!debugOn()) return
  const value = details()
  if (value) console.debug(`[ssa] ${kind} ${JSON.stringify(value)}`)
}

/** Live health and magic: the fighters during a battle, otherwise the party. */
export function heroVitals({ mode, battle, party }: GameView): Record<string, { hp: number; mp: number }> {
  const heroes = battle && mode !== 'results' ? battle.fighters.filter(fighter => fighter.side === 'hero') : party
  return Object.fromEntries(heroes.map(({ id, hp, mp }) => [id, { hp, mp }]))
}

/** Walking and reading on are left out unless they change the mode or are refused. */
export function describeAction(action: Action, before: GameView, after: GameView, events: GameEvent[]): object | null {
  const refusal = events.find(event => event.t === 'rejected')
  if ((action.t === 'step' || action.t === 'next') && before.mode === after.mode && !refusal) return null
  return {
    action, mode: [before.mode, after.mode], before: heroVitals(before), after: heroVitals(after),
    ...(refusal && { rejected: refusal.reason }),
  }
}

/** `shown` is read back from the screen, to compare with the engine's numbers beside it. */
export function describeBeat({ actor, kind, id, actorMp, hits }: Beat, shown: object): object {
  return { actor, kind, id, actorMp, hits, shown }
}
