import { AUTO, Game, Scale, Scene } from 'phaser'
import { Adventure } from './adventure'
import type { Quest } from './quest'
import { createNarrator } from './speech'
import type { VoiceState } from './speech'

class Title extends Scene {
  constructor() {
    super('title')
  }

  create() {
    const sky = this.add.graphics()
    const block = (x: number, y: number, w: number, h: number, color: number) =>
      sky.fillStyle(color).fillRect(x, y, w, h)

    const bands = [0x161735, 0x21204a, 0x302961, 0x493575, 0x704381, 0xa8598a, 0xe58189, 0xffbc91]
    bands.forEach((color, i) => block(0, i * 18, 320, 18, color))

    // Fixed positions make screenshots comparable across devices.
    for (let i = 1; i <= 84; i++) {
      const x = (i * 113) % 320
      const y = (i * i * 31 + 11 * i) % 106
      if (i % 7 === 0) {
        block(x - 1, y, 3, 1, 0xffd485)
        block(x, y - 2, 1, 5, 0xffd485)
      }
      block(x, y, 1, 1, 0xfff2cf)
    }

    for (let x = 0; x < 320; x += 2) {
      const hill = Math.round(127 - 12 * Math.cos(x / 48) + 5 * Math.sin(x / 10))
      block(x, hill, 2, 180 - hill, 0x543369)
      const ridge = Math.round(146 - 16 * Math.cos(x / 52) + 4 * Math.cos(x / 13))
      block(x, ridge, 2, 180 - ridge, 0x2a214e)
    }

    for (const x of [6, 18, 34, 55, 66, 255, 268, 289, 301, 315]) {
      const y = 88 + (x * 17) % 24 + Math.round(Math.min(x, 320 - x) / 2)
      for (let i = 0; i < 4; i++) {
        const radius = 4 + i * 2
        for (let j = 0; j < radius; j++) {
          block(x - j, y + i * 7 + j * 2, j * 2 + 1, 2, 0x161735)
        }
      }
      block(x - 1, y + 28, 3, 50, 0x161735)
    }
    block(0, 159, 320, 21, 0x161735)

    const label = (text: string, y: number, size: number, color: string) =>
      this.add.text(160, y, text, {
        fontFamily: 'monospace', fontStyle: 'bold', fontSize: size, color,
        stroke: '#211938', strokeThickness: 4,
        shadow: { offsetY: 3, color: '#211938', fill: true, stroke: true },
      }).setOrigin(0.5)

    label('S U P E R', 31, 15, '#fff2cf')
    label('STUFFED', 63, 46, '#ffcb62')
    label('ADVENTURES', 100, 34, '#fff2cf')
    label('•  PREVIEW  •', 145, 11, '#ffcf98')
  }
}

const find = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const app = find('app')
const map = find('map')
const words = find('words')
const play = find<HTMLButtonElement>('play')
const playLabel = find('play-label')
const hear = find<HTMLButtonElement>('hear')
const hearLabel = find('hear-label')
const progress = find('progress')

const voiceLabels: Record<Exclude<VoiceState, 'missing'>, string> = {
  ready: 'Hear it',
  waiting: 'Finding a voice…',
  speaking: 'Speaking…',
  failed: 'Voice stopped. Try again',
}
// Without a voice, point to whatever is glowing on this screen.
const silentLabels: Record<string, string> = {
  title: 'No voice. Tap Play!',
  quest: 'No voice. Follow the arrow!',
  end: 'No voice. Play again!',
}
let voice: VoiceState = 'waiting'
const narrator = createNarrator(state => {
  voice = state
  showVoice()
})

function showVoice() {
  hear.dataset.voice = voice
  hearLabel.textContent = voice === 'missing' ? silentLabels[app.dataset.screen!] : voiceLabels[voice]
}

function showScreen(screen: 'quest' | 'end') {
  app.dataset.screen = screen
  showVoice()
}

let spoken = ''

// Everything a player must read is also spoken, and stays available to hear again.
function guide(text: string, before = '') {
  words.textContent = text
  spoken = before + text
}

function nextStep(q: Quest) {
  if (!q.met) return 'A little star is lost! Tap the star.'
  if (!q.rose && !q.sky) return 'The bridge is broken! Find the pink patch and the blue patch.'
  if (!q.rose) return 'One patch! Now find the pink patch.'
  if (!q.sky) return 'One patch! Now find the blue patch.'
  if (!q.mended) return 'Two patches! Tap the bridge to fix it.'
  if (!q.home) return 'The bridge is fixed! Tap the house to take the star home.'
  return 'You did it! The star is home. Tap Play again for another try!'
}

function showQuest(q: Quest) {
  const done = [q.met, q.rose, q.sky, q.mended, q.home]
  const next = q.met && !q.mended && !(q.rose && q.sky) ? [1, 2] : [done.indexOf(false)]
  ;[...progress.children].forEach((step, i) => {
    step.classList.toggle('done', done[i])
    step.classList.toggle('next', !done[i] && next.includes(i))
  })
  progress.setAttribute('aria-label', `${done.filter(Boolean).length} of ${done.length} steps done`)

  showScreen(q.home ? 'end' : 'quest')
  if (q.home) playLabel.textContent = 'Play again'
  guide(nextStep(q))
  narrator.say(spoken)
}

const title = new Title()
const adventure = new Adventure(showQuest, () => {
  if (!narrator.speaking()) narrator.say(spoken)
})

const game = new Game({
  type: AUTO,
  width: 320,
  height: 180,
  scale: { mode: Scale.FIT, autoCenter: Scale.CENTER_BOTH, parent: map },
  input: { activePointers: 3 }, // a resting palm must not block a tapping finger
  disableContextMenu: true,
  banner: false,
  pixelArt: true,
  backgroundColor: '#161735',
  scene: [title, adventure],
})
new ResizeObserver(() => {
  game.scale.getParentBounds()
  game.scale.refresh()
}).observe(map)

guide('A little star is lost. Tap Play to help!', 'Super Stuffed Adventures. ')
play.disabled = true
game.events.once('ready', () => { play.disabled = false })

play.addEventListener('click', () => {
  if (app.dataset.screen === 'quest') return
  showScreen('quest')
  hear.focus({ preventScroll: true })
  const scene = game.scene.isActive('adventure') ? adventure : title
  scene.scene.start('adventure')
})

hear.addEventListener('click', () => {
  narrator.say(spoken)
  if (app.dataset.screen === 'quest') adventure.nudge()
})

map.addEventListener('pointerup', () => {
  if (app.dataset.screen === 'title') narrator.say(spoken)
})

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(error => {
    console.warn('Offline preview unavailable', error)
  })
}
