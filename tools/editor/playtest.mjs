import { lotusArt } from '../../src/art/lotus/index.ts'
import { launch } from '../../src/launch.ts'
import { gameData, playtestState } from './document.mjs'

// The editor leaves the unsaved files on this frame. Saves and settings stay in memory.
try {
  const setup = window.frameElement?.playtest
  if (!setup) throw new Error('Choose Playtest in the room editor to start.')
  const data = gameData(structuredClone(setup.files))
  const memory = new Map()
  const storage = {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key),
  }
  await launch({
    data, art: lotusArt, storage: () => storage,
    storageKeys: { save: 'playtest.save', settings: 'playtest.settings' },
    state: playtestState(data, setup.roomId),
  })
} catch (error) {
  console.warn('The playtest could not start', error)
  const alert = document.createElement('p')
  alert.setAttribute('role', 'alert')
  alert.style.cssText = 'margin: 0; padding: 2rem; background: #fff6df; color: #17333b;'
  alert.textContent = `The playtest could not start. ${error.message}`
  document.querySelector('#ui').replaceChildren(alert)
}
