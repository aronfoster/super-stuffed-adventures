import './ui/theme.css'
import { data } from './data/index.ts'
import { Game, loadSave } from './engine/index.ts'
import { createMapRenderer } from './map/index.ts'
import { App, wantsLessMotion } from './ui/app.ts'
import { button, h } from './ui/dom.ts'
import { createStore } from './ui/storage.ts'

const world = document.querySelector<HTMLElement>('#world')!
const ui = document.querySelector<HTMLElement>('#ui')!
const notices = document.querySelector<HTMLElement>('#notices')!

async function start() {
  const store = createStore(() => localStorage)
  const settings = store.loadSettings()
  const renderer = await createMapRenderer(world, { reducedMotion: wantsLessMotion(settings) })
  new App({
    ui, notices, renderer, store, settings,
    createGame: state => new Game(data, state ? { state } : {}),
    readSave: text => loadSave(JSON.parse(text), data),
  })
}

start().catch(error => {
  console.error('The game could not start', error)
  ui.replaceChildren(h('div', { class: 'boot', role: 'alert' },
    h('p', {}, 'The island is hiding behind a cloud.'),
    button('Try again', () => location.reload(), { class: 'button primary big' })))
})

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(error => {
    console.warn('Offline play unavailable', error)
  })
}
