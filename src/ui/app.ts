// Application controller. Chooses the screen for the engine's current mode.
import type { Action, GameEvent, GameState, GameView, Point } from '../engine/types.ts'
import type { GameArt, MapRenderer } from '../map/index.ts'
import { BattleScreen } from './battle.ts'
import { button, h, picture } from './dom.ts'
import { createMenu, guardMenuTaps, type Menu } from './menu.ts'
import { menuIcon } from './menu-icons.ts'
import { ask, card, dangerPanel, dialogue, hud, screen, settingsPanel } from './panels.ts'
import { pixelText, titleWords } from './pixel-text.ts'
import { follow, Session, type GameLike } from './session.ts'
import { createShop } from './shop.ts'
import { emptyBaseline, sameSlot, type SaveBaseline, type SaveResult, type Settings, type Store } from './storage.ts'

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
const recoveredNote = 'The newest save could not be opened. You can use this older save.'

export const wantsLessMotion = (settings: Settings) =>
  settings.motion === 'reduced' || (settings.motion === 'system' && lessMotion.matches)

export class App {
  private readonly parts: AppParts
  private settings: Settings
  private session: Session | null = null
  private battle: BattleScreen | null = null
  /** Includes a menu requested while the current tile is still animating. */
  private menuOpen = false
  private menuView: Menu | null = null
  private walking = false
  private endWarningPause?: () => void
  private hudResize?: ResizeObserver
  private heldArrows = new Set<string>()
  private pendingArrow?: number
  /** Newest tap made during a walk. */
  private redirect: Point | null = null
  private mapId = ''
  private shownAt = 0
  private saveFailed = false
  private noticeTimer = 0

  constructor(parts: AppParts, state?: GameState) {
    this.parts = parts
    this.settings = parts.settings
    const repeatsMenuTap = guardMenuTaps(parts.ui)
    parts.renderer.onTap((tile, client) => {
      if (repeatsMenuTap(client)) return
      this.clearArrows()
      void this.tap(tile)
    })
    lessMotion.addEventListener('change', () => this.applySettings())
    document.addEventListener('keydown', event => this.key(event))
    document.addEventListener('keyup', event => {
      if (this.heldArrows.has(event.key) && this.pendingArrow !== undefined) this.walkArrows()
      this.heldArrows.delete(event.key)
    })
    window.addEventListener('blur', () => this.clearArrows())
    // Focus rings appear only once somebody uses a keyboard.
    document.addEventListener('pointerdown', () => { delete document.documentElement.dataset.keys }, true)
    const refreshTitle = () => {
      if (parts.ui.querySelector('.title-buttons') && !document.querySelector('dialog[open]')) this.title()
    }
    window.addEventListener('storage', event => {
      if (parts.store.affectsSave(event.key)) refreshTitle()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.clearArrows()
        const session = this.session
        if (session && !session.savingStopped && !this.walking && !document.querySelector('dialog.ask[open]') && session.view().canSave) {
          this.autosaved(session.save())
        }
        parts.renderer.pause()
      } else if (!this.battle) {
        parts.renderer.resume()
        refreshTitle()
      }
    })
    this.applySettings()
    // A supplied state did not come from this slot. Never replace an existing save with it.
    if (state) this.play(parts.createGame(state), emptyBaseline())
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
    this.menuView = null
    this.hudResize?.disconnect()
    this.hudResize = undefined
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
    if (!result.ok && result.conflict) {
      this.redirect = null
      return void this.offerReload(result.message)
    }
    // Say it once per run of failures. The Save page always shows the current result.
    if (!result.ok && !this.saveFailed) this.notify(result.message)
    this.saveFailed = !result.ok
  }

  // ---------------------------------------------------------------- title

  private endSession() {
    this.session = null
    this.battle?.destroy()
    this.battle = null
    this.menuView = null
    this.menuOpen = false
    this.mapId = ''
    this.clearNotice()
    this.parts.renderer.resume()
  }

  private load() {
    const { store, createGame, readSave } = this.parts
    return store.load(text => {
      const game = createGame(readSave(text))
      return { game, view: game.view() }
    })
  }

  private resumeSave() {
    const saved = this.load()
    if (saved.status !== 'ok') {
      if (!this.session) return this.title(saved)
      // A failed reload must not throw away the game still in memory.
      return this.notify(saved.status === 'empty' ? 'There is no saved game to reload.' : saved.message)
    }
    this.endSession()
    this.play(saved.value.game, saved.baseline)
    if (saved.recovered) this.notify(recoveredNote)
  }

  private async offerReload(message: string) {
    const saved = this.load()
    const canReload = saved.status === 'ok'
    const reason = saved.status === 'empty' ? 'There is no saved game.' : canReload ? '' : saved.message
    const warning = canReload ? 'Reloading will lose unsaved progress here.' : `${reason} Leaving will lose unsaved progress here.`
    const proceed = await ask('Saved game changed', `${message} ${warning}`, canReload ? 'Reload save' : 'Go to title', 'Keep playing')
    if (!proceed) return this.notify('Saving is off. Choose Save now to check for a save to reload.')
    if (canReload) this.resumeSave()
    else this.title()
  }

  private title(saved = this.load()) {
    this.endSession()
    const { renderer, createGame, title } = this.parts
    renderer.setInputEnabled(false)
    renderer.showTitle()
    const newGame = async () => {
      const latest = this.load()
      if (latest.status === 'newer') return this.title(latest)
      if (latest.status === 'error' && !latest.exists && !(saved.status === 'error' && !saved.exists)) return this.title(latest)
      if (latest.status === 'ok' || (latest.status === 'error' && latest.exists)) {
        // Keep the save shown behind the prompt in sync even before a storage event arrives.
        if (saved.status !== 'newer' && !sameSlot(saved.baseline, latest.baseline)) this.title(latest)
        const confirmed = await ask('Start a new game?', 'The new adventure will replace the saved one.', 'Start new', 'Keep my game')
        const check = this.load()
        if (!confirmed || check.status === 'newer' || (check.status === 'error' && !check.exists)) return this.title(check)
        if (!sameSlot(latest.baseline, check.baseline)) {
          this.title(check)
          this.notify('The saved game changed. Choose New Game again to start over.')
          return
        }
      }
      this.play(createGame(), latest.baseline)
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
        ], () => this.resumeSave(), { class: 'button primary big' }),
        saved.status !== 'newer' && button('New Game', () => void newGame(), { class: `button big${saved.status === 'ok' ? '' : ' primary'}` }),
        button('Settings', () => this.titleSettings(), { class: 'button big' }),
        (saved.status === 'error' || saved.status === 'newer') && h('p', { class: 'title-problem', role: 'alert' }, saved.message),
        saved.status === 'ok' && saved.recovered
          && h('p', { class: 'title-problem', role: 'status' }, recoveredNote))))
    this.focus('button')
  }

  private titleSettings() {
    this.mount(h('div', { class: 'menu-root fg' }, screen('Settings', [
      button([menuIcon('back'), h('span', {}, 'Back')], () => this.title(), { class: 'button fg-close back' }),
      h('h1', { class: 'page-title' }, 'Settings'),
    ], h('section', { class: 'settings-page fg-pane fg-frame' }, settingsPanel(this.settings, settings => this.changeSettings(settings))))))
    this.focus('.back')
  }

  // ---------------------------------------------------------------- play

  private play(game: GameLike, baseline: SaveBaseline) {
    this.clearNotice()
    this.session = new Session(game, this.parts.store, baseline, result => this.autosaved(result))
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

  private async tap(to: Point, singleStep = false) {
    const session = this.session
    if (!session || this.menuOpen || session.view().mode !== 'explore') return
    if (this.walking) {
      this.redirect = to
      this.endWarningPause?.()
      return
    }
    this.walking = true
    try {
      for (let goal: Point | null = to; goal; goal = this.redirect) {
        this.redirect = null
        const route = session.game.route(goal.x, goal.y, singleStep && goal === to ? 'shortest' : this.settings.route)
        if (!route) break
        // A blocked diagonal key press must not start a detour. Taps can still redirect us.
        if (singleStep && goal === to && route.steps.length && (route.steps[0].x !== to.x || route.steps[0].y !== to.y)) break
        await follow(session, this.parts.renderer, route,
          () => this.redirect !== null || this.menuOpen,
          ({ danger }, more) => this.updateDanger(danger, more))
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

  /** A long walk can change terrain and warning level before the next full render. */
  private updateDanger(danger: GameView['danger'], more: boolean) {
    const panel = this.parts.ui.querySelector<HTMLElement>('.hud .danger')
    if (!panel || !danger || (panel.dataset.level === danger.level && Number(panel.dataset.rate) === danger.rate)) return
    panel.replaceWith(dangerPanel(danger))
    // At one tile per frame the whole warning could disappear before the player can react.
    if (!more || danger.level !== 'near' || panel.dataset.level === 'near' || !wantsLessMotion(this.settings)) return
    return new Promise<void>(resolve => {
      let timer: number
      const done = () => {
        clearTimeout(timer)
        document.removeEventListener('visibilitychange', restart)
        this.endWarningPause = undefined
        resolve()
      }
      // Give the player time to see the warning again after returning to the game.
      const restart = () => {
        clearTimeout(timer)
        if (!document.hidden) timer = window.setTimeout(done, 1200)
      }
      this.endWarningPause = done
      document.addEventListener('visibilitychange', restart)
      restart()
    })
  }

  private clearArrows() {
    clearTimeout(this.pendingArrow)
    this.pendingArrow = undefined
    this.heldArrows.clear()
  }

  private walkArrows() {
    clearTimeout(this.pendingArrow)
    this.pendingArrow = undefined
    if (this.walking || !this.session || document.querySelector('dialog[open]')) return
    let dx = 0, dy = 0
    for (const key of this.heldArrows) {
      dx += arrows[key].x
      dy += arrows[key].y
    }
    const { x, y } = this.session.view().player
    if (dx || dy) void this.tap({ x: x + dx, y: y + dy }, true)
  }

  private key(event: KeyboardEvent) {
    document.documentElement.dataset.keys = ''
    if (document.querySelector('dialog[open]')) return
    if (event.key === 'Escape') {
      if (event.repeat) return
      if (this.menuView) return this.menuView.back()
      const back = this.parts.ui.querySelector<HTMLButtonElement>('button.back')
      if (back?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) back.click()
      else if (this.battle) this.battle.requestMenu()
      else this.menu()
      return
    }
    if (!this.session) return
    if (Object.hasOwn(arrows, event.key) && !this.menuOpen && this.session.view().mode === 'explore') {
      event.preventDefault()
      this.heldArrows.add(event.key)
      if (this.walking) return
      // Allow a second arrow to join the first. A quick single tap commits on keyup.
      if (event.repeat || this.heldArrows.size > 1) this.walkArrows()
      else this.pendingArrow = window.setTimeout(() => this.walkArrows(), 50)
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
          openMenu: () => this.battleMenu(session),
          leave: () => {
            if (this.session !== session) return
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
    if (view.mode !== 'explore') {
      renderer.setInsets({ top: talking ? 0 : 88, right: 0, bottom: talking ? Math.min(300, innerHeight * 0.36) : 84, left: 0 })
    }
    const next = () => this.advance({ t: 'next' })
    const backdrop = view.backdrop ? picture(art.getBattleBackdrop(view.backdrop), 'cutscene') : null
    switch (view.mode) {
      case 'explore': {
        const overlay = hud(view, art, () => this.menu())
        this.mount(overlay, this.arrival(view))
        // Large text can push the warning onto a second row or wrap the goal.
        const header = overlay.querySelector('.hud-top')!
        const goal = overlay.querySelector('.goal')!
        const fit = () => renderer.setInsets({
          top: Math.ceil(header.getBoundingClientRect().bottom), right: 0,
          bottom: Math.ceil(innerHeight - goal.getBoundingClientRect().top), left: 0,
        })
        fit()
        this.hudResize = new ResizeObserver(fit)
        this.hudResize.observe(header)
        this.hudResize.observe(goal)
        break
      }
      case 'card': this.mount(backdrop, card(view.card!, next)); this.focus('.next'); break
      case 'shop':
        this.mount(createShop({ art, view: () => session.view(), send: action => session.send(action), notify: text => this.notify(text) },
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
    if (this.pendingArrow !== undefined) this.walkArrows()
    this.clearArrows()
    const session = this.session
    if (!session || this.menuOpen || session.view().mode !== 'explore') return
    this.menuOpen = true
    this.endWarningPause?.()
    if (!this.walking) this.showMenu(session)
  }

  private showMenu(session: Session) {
    this.parts.renderer.setInputEnabled(false)
    // The map stays where it is. Closing the menu reveals the same view.
    const menu = this.createMenu(session, false, () => { this.menuOpen = false; this.clearNotice(); this.render() })
    this.mount(menu.root)
    this.menuView = menu
    menu.focus()
  }

  /** Battle keeps its screen, choices and turn underneath. The menu can only look. */
  private battleMenu(session: Session) {
    const battle = this.battle
    if (!battle || this.session !== session || this.menuView) return
    const focused = document.activeElement as HTMLElement | null
    const menu = this.createMenu(session, true, () => {
      if (this.menuView !== menu) return
      this.menuView = null
      menu.root.remove()
      this.clearNotice()
      battle.root.inert = false
      focused?.focus({ preventScroll: true })
    })
    battle.root.inert = true
    this.parts.ui.append(menu.root)
    this.menuView = menu
    menu.focus()
  }

  private createMenu(session: Session, readOnly: boolean, close: () => void): Menu {
    const describe = () => {
      const saved = this.load()
      if (saved.status === 'empty') return { ok: false, text: 'There is no saved game yet.' }
      if (saved.status !== 'ok') return { ok: false, text: saved.message }
      const { party, map } = saved.value.view
      return { ok: true, text: `Level ${party[0].level}, ${map.name}${saved.recovered ? `. ${recoveredNote}` : ''}` }
    }
    return createMenu({
      art: this.parts.art,
      readOnly,
      view: () => session.view(),
      // The engine refuses these during battle too. Nothing in a read-only menu sends one.
      send: action => readOnly ? [] : session.send(action),
      preview: action => session.game.preview(action),
      save: () => {
        const result = session.save()
        if (result.ok) this.saveFailed = false
        if (!result.ok && result.conflict) void this.offerReload(result.message)
        return result
      },
      saved: describe,
      load: () => void this.loadFromMenu(session),
      settings: () => this.settings,
      changeSettings: settings => this.changeSettings(settings),
      notify: text => this.notify(text),
      close,
      toTitle: () => void this.leaveForTitle(session),
    })
  }

  private async loadFromMenu(session: Session) {
    const proceed = await ask('Load your saved game?', 'Anything since that save will be lost.', 'Load game', 'Keep playing')
    if (proceed && this.session === session) this.resumeSave()
  }

  private async leaveForTitle(session: Session) {
    const alreadyWarned = session.savingStopped
    const saved = session.save()
    if (saved.ok) this.saveFailed = false
    if (!saved.ok && saved.conflict && !alreadyWarned) return this.offerReload(saved.message)
    const leave = await ask('Go to the title screen?',
      saved.ok ? 'Your game is saved.' : `${saved.message} Anything since the last save will be lost.`, 'Go to title', 'Keep playing')
    if (leave) this.title()
  }
}
