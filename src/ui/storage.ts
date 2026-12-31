// Keeps saves and settings on this tablet. The engine decides what a save contains.
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type LoadResult<T> =
  | { status: 'empty' }
  | { status: 'ok'; value: T; recovered: boolean }
  /** `exists` means a damaged save is still stored. Otherwise storage could not be opened. */
  | { status: 'error'; message: string; exists: boolean }
export type SaveResult = { ok: true } | { ok: false; message: string }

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
  return {
    /** Tries the newest save, then the one before it. `decode` throws on bad data. */
    load<T>(decode: (text: string) => T): LoadResult<T> {
      let current: string | null
      let backup: string | null
      try {
        const storage = open()
        current = storage.getItem(saveKey)
        backup = storage.getItem(backupKey)
      } catch (error) {
        return { status: 'error', message: describe(error), exists: false }
      }
      if (current === null && backup === null) return { status: 'empty' }
      for (const [text, recovered] of [[current, false], [backup, true]] as const) {
        if (text === null) continue
        try {
          return { status: 'ok', value: decode(text), recovered }
        } catch (error) {
          console.warn('Skipping an unreadable save', error)
        }
      }
      return { status: 'error', message: 'The saved game could not be read. It is still on this tablet.', exists: true }
    },

    /** Keeps the previous readable save as a backup before replacing it. */
    save(text: string, isReadable: (text: string) => boolean = () => true): SaveResult {
      try {
        const storage = open()
        const previous = storage.getItem(saveKey)
        if (previous !== null && previous !== text && isReadable(previous)) storage.setItem(backupKey, previous)
        storage.setItem(saveKey, text)
        if (storage.getItem(saveKey) !== text) throw new Error('Save did not persist')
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
export interface Settings { textSize: TextSize; motion: Motion }
export const defaultSettings: Settings = { textSize: 'normal', motion: 'system' }

/** Ignores anything unknown, so old or damaged settings never block the game. */
export function readSettings(value: unknown): Settings {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Partial<Settings>
  return {
    textSize: textSizes.includes(saved.textSize as TextSize) ? saved.textSize as TextSize : defaultSettings.textSize,
    motion: motionChoices.includes(saved.motion as Motion) ? saved.motion as Motion : defaultSettings.motion,
  }
}
