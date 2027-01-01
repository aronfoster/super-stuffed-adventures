// Keeps saves and settings on this tablet. The engine decides what a save contains.
import { NewerSaveError } from '../engine/save.ts'
import type { RoutePreference } from '../engine/types.ts'

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Exact bytes, including missing or unreadable copies. A decoded game may have been migrated. */
interface Slot { current: string | null; backup: string | null }
export interface SaveBaseline extends Slot { readable: boolean }
export const emptyBaseline = (): SaveBaseline => ({ current: null, backup: null, readable: false })
export const sameSlot = (a: Slot, b: Slot) => a.current === b.current && a.backup === b.backup

export type LoadResult<T> =
  | { status: 'empty'; baseline: SaveBaseline }
  | { status: 'ok'; value: T; recovered: boolean; baseline: SaveBaseline }
  | { status: 'newer'; message: string }
  /** `exists` means a damaged save is still stored. Otherwise storage could not be opened. */
  | { status: 'error'; message: string; exists: boolean; baseline: SaveBaseline }
export type SaveResult = { ok: true } | { ok: false; message: string; conflict?: true }

export interface StorageKeys { save: string; settings: string }

function describe(error: unknown): string {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  if (name === 'QuotaExceededError') return 'This tablet is out of storage space. Free some space, then save again.'
  if (name === 'SecurityError') return 'This browser is blocking saved games. Turn off private browsing to save.'
  return 'This tablet could not store the game.'
}

/** `open` is a function because merely touching localStorage can throw. */
export function createStore(open: () => StorageLike, { save: saveKey, settings: settingsKey }: StorageKeys) {
  const backupKey = saveKey + '.backup'
  const read = (storage: StorageLike): Slot => ({
    current: storage.getItem(saveKey), backup: storage.getItem(backupKey),
  })
  return {
    affectsSave: (key: string | null) => key === null || key === saveKey || key === backupKey,

    /** Check both copies: even a readable primary must not displace a newer-format backup. */
    load<T>(decode: (text: string) => T): LoadResult<T> {
      let slot: Slot
      try {
        slot = read(open())
      } catch (error) {
        // If access returns mid-game, only an empty slot can be written without confirmation.
        return { status: 'error', message: describe(error), exists: false, baseline: emptyBaseline() }
      }
      const { current, backup } = slot
      const baseline = { ...slot, readable: false }
      if (current === null && backup === null) return { status: 'empty', baseline }
      let loaded: LoadResult<T> | undefined
      for (const [text, recovered] of [[current, false], [backup, true]] as const) {
        if (text === null) continue
        try {
          const value = decode(text)
          if (!recovered) baseline.readable = true
          loaded ??= { status: 'ok', value, recovered, baseline }
        } catch (error) {
          if (error instanceof NewerSaveError) {
            return { status: 'newer', message: 'This save is from a newer version. Update the game to play it.' }
          }
        }
      }
      return loaded ?? { status: 'error', message: 'The saved game could not be read. It is still on this tablet.', exists: true, baseline }
    },

    /** Advance the session's baseline one verified write at a time. localStorage has no atomic compare-and-set. */
    save(text: string, baseline: SaveBaseline): SaveResult {
      const conflict = { ok: false, conflict: true, message: 'The saved game changed. Saving has stopped in this tab.' } as const
      try {
        const storage = open()
        const { current, backup, readable } = baseline
        if (!sameSlot(read(storage), baseline)) return conflict
        if (readable && current !== null && current !== text && current !== backup) {
          storage.setItem(backupKey, current)
          const after = read(storage)
          if (sameSlot(after, baseline)) throw new Error('Backup did not persist')
          if (after.backup !== current || after.current !== current) return conflict
          baseline.backup = current
        }
        storage.setItem(saveKey, text)
        const after = read(storage)
        if (after.current !== text && sameSlot(after, baseline)) throw new Error('Save did not persist')
        if (after.current !== text || after.backup !== baseline.backup) return conflict
        baseline.current = text
        baseline.readable = true
        return { ok: true }
      } catch (error) {
        return { ok: false, message: describe(error) }
      }
    },

    loadSettings(): Settings {
      try {
        return readSettings(JSON.parse(open().getItem(settingsKey) ?? 'null'))
      } catch {
        return { ...defaultSettings }
      }
    },

    saveSettings(settings: Settings): SaveResult {
      try {
        open().setItem(settingsKey, JSON.stringify(settings))
        return { ok: true }
      } catch (error) {
        return { ok: false, message: describe(error) }
      }
    },
  }
}
export type Store = ReturnType<typeof createStore>

export const textSizes = ['normal', 'large', 'largest'] as const
export type TextSize = typeof textSizes[number]
export const motionChoices = ['system', 'full', 'reduced'] as const
export type Motion = typeof motionChoices[number]
export interface Settings { textSize: TextSize; motion: Motion; route: RoutePreference }
export const defaultSettings: Settings = { textSize: 'normal', motion: 'system', route: 'roads' }

/** Ignores anything unknown, so old or damaged settings never block the game. */
export function readSettings(value: unknown): Settings {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Partial<Settings>
  return {
    textSize: textSizes.includes(saved.textSize as TextSize) ? saved.textSize as TextSize : defaultSettings.textSize,
    motion: motionChoices.includes(saved.motion as Motion) ? saved.motion as Motion : defaultSettings.motion,
    route: saved.route === 'shortest' || saved.route === 'roads' ? saved.route : defaultSettings.route,
  }
}
