import { lotusArt } from './art/lotus/index.ts'
import { data, storageKeys } from './data/index.ts'
import { resumeStory } from './data/resume.ts'
import { launch } from './launch.ts'
import { button, h } from './ui/dom.ts'

launch({ data, art: lotusArt, storageKeys, resumeStory, storage: () => localStorage }).catch(error => {
  console.error('The game could not start', error)
  const ui = document.querySelector<HTMLElement>('#ui')!
  ui.replaceChildren(h('div', { class: 'boot', role: 'alert' },
    h('p', {}, 'The island is hiding behind a cloud.'),
    button('Try again', () => location.reload(), { class: 'button primary big' })))
})

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(error => {
    console.warn('Offline play unavailable', error)
  })
}
