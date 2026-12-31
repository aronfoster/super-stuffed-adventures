import './ui/theme.css'
import { Game, loadSave, type GameData, type GameState } from './engine/index.ts'
import { createMapRenderer, type GameArt } from './map/index.ts'
import { App, wantsLessMotion } from './ui/app.ts'
import { createStore, type StorageKeys, type StorageLike } from './ui/storage.ts'

export interface LaunchOptions {
  data: GameData
  art: GameArt
  storageKeys: StorageKeys
  storage: () => StorageLike
  /** Translate quest progress and pending dialogue when the story changes. */
  resumeStory?: (state: GameState) => void
  /** Start in play instead of showing the title screen. */
  state?: GameState
}

export async function launch({ data, art, storageKeys, storage, state, resumeStory }: LaunchOptions) {
  const world = document.querySelector<HTMLElement>('#world')!
  const ui = document.querySelector<HTMLElement>('#ui')!
  const notices = document.querySelector<HTMLElement>('#notices')!
  const store = createStore(storage, storageKeys)
  const settings = store.loadSettings()
  const renderer = await createMapRenderer(world, { reducedMotion: wantsLessMotion(settings), art })
  new App({
    ui, notices, renderer, art, store, settings, title: data.title,
    createGame: state => new Game(data, { state }),
    readSave: text => loadSave(JSON.parse(text), data, undefined, resumeStory),
  }, state)
}
