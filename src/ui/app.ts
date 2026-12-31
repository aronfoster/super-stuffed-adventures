// Application controller. Chooses the screen for the engine's current mode.
import type { Action, GameEvent, GameState, GameView, Point } from '../engine/types.ts'
import type { GameArt, MapRenderer } from '../map/index.ts'
import { BattleScreen } from './battle.ts'
import { button, h, picture } from './dom.ts'
import { icon } from './icons.ts'
import { createMenu, createShop } from './menu.ts'
import { ask, card, dialogue, hud, settingsPanel } from './panels.ts'
import { pixelText, titleWords } from './pixel-text.ts'
import { follow, Session, type GameLike } from './session.ts'
import type { SaveResult, Settings, Store } from './storage.ts'

export interface AppParts {
  ui: HTMLElement
  notices: HTMLElement
  renderer: MapRenderer
  art: GameArt
  title: string
  store: Store
  settings: Settings
  createGame(state?: GameState): GameLike
  /** Throws when the text is not a usable save. */
  readSave(text: string): GameState
}

const arrows: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
}
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)')

export const wantsLessMotion = (settings: Settings) =>
  settings.motion === 'reduced' || (settings.motion === 'system' && lessMotion.matches)

export class App {
  private readonly parts: AppParts
  private settings: Settings
  private session: Session | null = null
  private battle: BattleScreen | null = null
  /** Includes a menu requested while the current tile is still animating. */
  private menuOpen = false
  private walking = false
  /** Newest tap made during a walk. */
  private redirect: Point | null = null
  private mapId = ''
  private shownAt = 0
  private saveFailed = false
  private noticeTimer = 0

  constructor(parts: AppParts, state?: GameState) {
    this.parts = parts
    this.settings = parts.settings
    parts.renderer.onTap(tile => void this.tap(tile))
    lessMotion.addEventListener('change', () => this.applySettings())
    document.addEventListener('keydown', event => this.key(event))
    // Focus rings appear only once somebody uses a keyboard.
    document.addEventListener('pointerdown', () => { delete document.documentElement.dataset.keys }, true)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.session?.view().canSave && !this.walking) this.autosaved(this.session.save())
        parts.renderer.pause()
      } else if (!this.battle) parts.renderer.resume()
    })
    this.applySettings()
    if (state) this.play(parts.createGame(state))
    else this.title()
  }

  private applySettings() {
    const reduced = wantsLessMotion(this.settings)
    document.documentElement.dataset.text = this.settings.textSize
    document.documentElement.dataset.motion = reduced ? 'reduced' : 'full'
    this.parts.renderer.setReducedMotion(reduced)
  }

  private changeSettings(settings: Settings) {
    this.settings = settings
    this.applySettings()
    const result = this.parts.store.saveSettings(settings)
    if (!result.ok) this.notify(result.message)
  }

  private mount(...content: (Node | null)[]) {
    this.parts.ui.replaceChildren(...content.filter(node => node !== null))
    this.shownAt = performance.now()
  }

  private focus(selector: string) {
    this.parts.ui.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
  }

  private notify(text: string) {
    clearTimeout(this.noticeTimer)
    this.parts.notices.replaceChildren(h('p', { class: 'notice' }, text))
    this.noticeTimer = window.setTimeout(() => this.parts.notices.replaceChildren(), 5000)
  }

  private clearNotice() {
    clearTimeout(this.noticeTimer)
    this.parts.notices.replaceChildren()
  }

  private autosaved(result: SaveResult) {
    // Say it once per run of failures. The Save page always shows the current result.
    if (!result.ok && !this.saveFailed) this.notify(result.message)
    this.saveFailed = !result.ok
  }

  // ---------------------------------------------------------------- title

  private title() {
    this.session = null
    this.battle?.destroy()
    this.battle = null
    this.menuOpen = false
    this.mapId = ''
    const { renderer, store, createGame, readSave, title } = this.parts
    renderer.setInputEnabled(false)
    renderer.resume()
    renderer.showTitle()
    const saved = store.load(text => {
      const state = readSave(text)
      return { state, view: createGame(state).view() }
    })
    const newGame = async () => {
      if ((saved.status === 'ok' || (saved.status === 'error' && saved.exists))
        && !await ask('Start a new game?', 'The new adventure will replace the saved one.', 'Start new', 'Keep my game')) return
      this.play(createGame())
    }
    const hero = saved.status === 'ok' ? saved.value.view.party[0] : null
    const words = titleWords(title)
    this.mount(h('div', { class: 'title' },
      h('h1', { class: words ? 'title-words' : 'title-words panel', 'aria-label': title },
        words?.over && h('span', { class: 'title-over' }, pixelText(words.over)),
        words ? h('span', { class: 'title-main' }, ...words.main.map(word => pixelText(word))) : title),
      h('nav', { class: 'title-buttons', 'aria-label': 'Title menu' },
        saved.status === 'ok' && button([
          h('strong', {}, 'Continue'),
          h('span', { class: 'button-note' }, `${hero ? `Level ${hero.level}, ` : ''}${saved.value.view.map.name}`),
        ], () => this.play(createGame(saved.value.state)), { class: 'button primary big' }),
        button('New Game', () => void newGame(), { class: `button big${saved.status === 'ok' ? '' : ' primary'}` }),
        button('Settings', () => this.titleSettings(), { class: 'button big' }),
        saved.status === 'error' && h('p', { class: 'title-problem', role: 'alert' }, saved.message),
        saved.status === 'ok' && saved.recovered
          && h('p', { class: 'title-problem', role: 'status' }, 'The newest save was damaged, so this one is a little older.'))))
    this.focus('button')
  }

  private titleSettings() {
    this.mount(h('div', { class: 'overlay overlay-full' },
      h('section', { class: 'panel window window-plain', role: 'dialog', 'aria-label': 'Settings' },
        h('header', { class: 'window-head' },
          button([icon('back'), h('span', {}, 'Back')], () => this.title(), { class: 'button back' }), h('h1', {}, 'Settings')),
        h('div', { class: 'window-body' }, settingsPanel(this.settings, settings => this.changeSettings(settings))))))
    this.focus('.back')
  }

  // ---------------------------------------------------------------- play

  private play(game: GameLike) {
    const isReadable = (text: string) => {
      try { this.parts.readSave(text); return true } catch { return false }
    }
    this.session = new Session(game, this.parts.store, isReadable, result => this.autosaved(result))
    this.saveFailed = false
    this.render()
  }

  private send(action: Action): GameEvent[] {
    const events = this.session!.send(action)
    const refusal = events.find(event => event.t === 'rejected')
    if (refusal) this.notify(refusal.reason)
    return events
  }

  /** Ignores the second half of a double tap, so no line is skipped unread. */
  private advance(action: Action) {
    if (performance.now() - this.shownAt < 250) return
    this.send(action)
    this.render()
  }

  private async tap(to: Point) {
    const session = this.session
    if (!session || this.menuOpen || session.view().mode !== 'explore') return
    if (this.walking) {
      this.redirect = to
      return
    }
    this.walking = true
    try {
      for (let goal: Point | null = to; goal; goal = this.redirect) {
        this.redirect = null
        const route = session.game.route(goal.x, goal.y)
        if (!route) break
        await follow(session, this.parts.renderer, route, () => this.redirect !== null || this.menuOpen)
        if (this.session !== session || session.view().mode !== 'explore') break
        // Put the picture back in step with the engine before the next leg.
        this.parts.renderer.showMap(session.view())
        if (this.menuOpen) break
      }
    } finally {
      this.walking = false
      this.redirect = null
    }
    if (this.session !== session) return
    if (this.menuOpen && session.view().mode === 'explore') return this.showMenu(session)
    this.menuOpen = false
    this.render()
  }

  private key(event: KeyboardEvent) {
    document.documentElement.dataset.keys = ''
    if (document.querySelector('dialog[open]')) return
    if (event.key === 'Escape') {
      if (event.repeat) return
      const back = this.parts.ui.querySelector<HTMLButtonElement>('button.back')
      if (back?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) back.click()
      else this.menu()
      return
    }
    if (!this.session) return
    const direction = arrows[event.key]
    if (direction && !this.menuOpen && this.session.view().mode === 'explore') {
      event.preventDefault()
      const { x, y } = this.session.view().player
      if (!this.walking) void this.tap({ x: x + direction.x, y: y + direction.y })
    }
  }

  private render() {
    const session = this.session
    if (!session) return
    const view = session.view()
    const { renderer, art } = this.parts
    if (view.mode === 'battle' || view.mode === 'results' || view.mode === 'defeat') {
      renderer.setInputEnabled(false)
      renderer.pause()
      if (!this.battle) {
        this.battle = new BattleScreen({
          art,
          view: () => session.view(),
          send: action => session.send(action),
          leave: () => {
            this.battle?.destroy()
            this.battle = null
            renderer.resume()
            this.render()
          },
        })
        this.mount(this.battle.root)
      }
      return
    }
    // A walk still in progress redraws the map itself when it stops.
    if (!this.walking) renderer.showMap(view)
    renderer.setInputEnabled(view.mode === 'explore' && !this.menuOpen)
    // Talking covers more of the screen, so whoever is speaking moves up into view.
    const talking = view.mode === 'say' || view.mode === 'choice'
    renderer.setInsets({ top: talking ? 0 : 88, right: 0, bottom: talking ? Math.min(300, innerHeight * 0.36) : 84, left: 0 })
    const next = () => this.advance({ t: 'next' })
    const backdrop = view.backdrop ? picture(art.getBattleBackdrop(view.backdrop), 'cutscene') : null
    switch (view.mode) {
      case 'explore': this.mount(hud(view, art, () => this.menu()), this.arrival(view)); break
      case 'card': this.mount(backdrop, card(view.card!, next)); this.focus('.next'); break
      case 'shop':
        this.mount(createShop({ view: () => session.view(), send: action => session.send(action), notify: text => this.notify(text) },
          () => { this.clearNotice(); this.send({ t: 'closeShop' }); this.render() }))
        break
      default:
        this.mount(backdrop, dialogue(view, art, next, index => this.advance({ t: 'choose', index })))
        this.focus('.next, .choice')
    }
  }

  /** Names a place on arrival. The goal bar keeps the name after this fades. */
  private arrival(view: GameView): HTMLElement | null {
    if (view.map.id === this.mapId) return null
    this.mapId = view.map.id
    return h('p', { class: 'arrival', 'aria-hidden': 'true' }, view.map.name)
  }

  private menu() {
    const session = this.session
    if (!session || this.menuOpen || session.view().mode !== 'explore') return
    this.menuOpen = true
    if (!this.walking) this.showMenu(session)
  }

  private showMenu(session: Session) {
    this.parts.renderer.setInputEnabled(false)
    this.mount(createMenu({
      art: this.parts.art,
      view: () => session.view(),
      send: action => session.send(action),
      save: () => session.save(),
      settings: () => this.settings,
      changeSettings: settings => this.changeSettings(settings),
      notify: text => this.notify(text),
      close: () => { this.menuOpen = false; this.clearNotice(); this.render() },
      toTitle: () => void this.leaveForTitle(session),
    }))
  }

  private async leaveForTitle(session: Session) {
    const saved = session.save()
    const leave = await ask('Go to the title screen?',
      saved.ok ? 'Your game is saved.' : `${saved.message} Anything since the last save will be lost.`, 'Go to title', 'Keep playing')
    if (leave) this.title()
  }
}
