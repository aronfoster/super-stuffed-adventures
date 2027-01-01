// Draws a battle and plays the engine's beats. All outcomes come from the engine.
import type { Action, BattleCommand, BattleView, Beat, FighterView, GameEvent, GameView } from '../engine/types.ts'
import type { BattlePose, GameArt } from '../map/index.ts'
import { debug, describeBeat } from './debug.ts'
import { button, h, meter, picture, setMeter, wait } from './dom.ts'
import { icon, type IconName } from './icons.ts'
import { confetti, nextButton } from './panels.ts'
import { pixelText } from './pixel-text.ts'
import { beatMeters, hitFloats, readingTime, spriteScale, targetChoices } from './view-model.ts'

interface Figure {
  name: string; side: FighterView['side']
  root: HTMLButtonElement; stage: HTMLElement; image: HTMLImageElement; hp: HTMLElement; asset: string; maxHp: number; maxMp: number
}

export interface BattleHost {
  art: GameArt
  view(): GameView
  send(action: Action): GameEvent[]
  openMenu(): void
  /** Called when the engine leaves the battle. */
  leave(): void
}

export class BattleScreen {
  readonly root: HTMLElement
  private readonly host: BattleHost
  private readonly field = h('div', { class: 'field' })
  private readonly order = h('ol', { class: 'turns', 'aria-label': 'Turn order' })
  private readonly message = h('p', { class: 'battle-message', role: 'status' })
  private readonly status = h('div', { class: 'battle-status' })
  private readonly commands = h('div', { class: 'commands' })
  private readonly layer = h('div', { class: 'battle-layer' })
  private readonly figures = new Map<string, Figure>()
  private readonly resize = new ResizeObserver(() => this.fit())
  private round: string[] = []
  private busy = false
  private skip: (() => void) | null = null
  /** Asked for during an animation. It opens when the fighters settle. */
  private menuWanted = false
  private readonly menuButton = button([icon('menu'), h('span', {}, 'Menu')], () => this.requestMenu(), { class: 'button battle-menu' })

  constructor(host: BattleHost) {
    this.host = host
    const battle = host.view().battle!
    this.root = h('div', { class: 'battle', onclick: () => this.skip?.() },
      battle.backdrop && picture(host.art.getBattleBackdrop(battle.backdrop), 'battle-backdrop'),
      h('div', { class: 'battle-top' }, this.order, this.menuButton), this.field,
      h('div', { class: 'panel battle-panel' }, this.message, h('div', { class: 'battle-controls' }, this.status, this.commands)),
      this.layer)
    const side = (name: 'enemy' | 'hero') => h('div', { class: `side side-${name}` },
      ...battle.fighters.filter(fighter => fighter.side === name).map(fighter => this.figure(fighter)))
    this.field.append(side('enemy'), side('hero'))
    this.resize.observe(this.field)
    this.draw()
  }

  /** Opens over the battle without touching the turn. Waits for any animation to finish. */
  requestMenu() {
    if (this.menuButton.hidden) return
    this.menuWanted = true
    if (!this.busy) this.settleMenu()
  }

  private settleMenu() {
    const wanted = this.menuWanted
    this.menuWanted = false
    if (wanted && !this.menuButton.hidden) this.host.openMenu()
  }

  destroy() { this.resize.disconnect(); this.skip?.() }

  private figure(fighter: FighterView): HTMLElement {
    const { art } = this.host
    const image = picture(art.getBattleSprite(fighter.asset, 'idle'), 'sprite')
    image.addEventListener('load', () => this.fit())
    // Fetch the other poses now so the first hit does not flicker.
    for (const pose of ['attack', 'hurt', 'down'] as const) new Image().src = art.getBattleSprite(fighter.asset, pose)
    const hp = meter('HP', fighter.hp, fighter.maxHp, 'hp')
    const stage = h('span', { class: 'stage' }, h('span', { class: 'shadow' }), image)
    const root = h('button', { type: 'button', class: `figure figure-${fighter.side}`, disabled: true },
      stage, h('span', { class: 'figure-plate' }, h('strong', {}, fighter.name), hp))
    const { name, side, asset, maxHp, maxMp } = fighter
    this.figures.set(fighter.id, { root, stage, image, hp, name, side, asset, maxHp, maxMp })
    return root
  }

  private pose(id: string, pose: BattlePose) {
    const figure = this.figures.get(id)
    if (figure) figure.image.src = this.host.art.getBattleSprite(figure.asset, pose)
  }

  /** One whole-number scale for everyone keeps the pixels the same size. */
  private fit() {
    const images = (side: string) => [...this.field.querySelectorAll<HTMLImageElement>(`.side-${side} .sprite`)]
    const width = (list: HTMLImageElement[]) => list.reduce((sum, image) => sum + (image.naturalWidth || 64), 0)
    const height = (list: HTMLImageElement[]) => Math.max(0, ...list.map(image => image.naturalHeight || 64))
    const enemies = images('enemy')
    const heroes = images('hero')
    const { clientWidth, clientHeight } = this.field
    if (!clientWidth || !clientHeight) return
    const plate = this.field.querySelector('.figure-plate')?.clientHeight ?? 60
    // Stack the sides when the screen is tall enough for this text size, or too narrow for everyone in one row.
    const names = [...this.field.querySelectorAll<HTMLElement>('.side-enemy .figure-plate')].reduce((sum, plate) => sum + Math.max(64, plate.offsetWidth), 0)
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const crowded = names + width(heroes) + 24 > clientWidth * 0.9
    const upright = innerHeight > innerWidth && (crowded || innerHeight - 26 * rem > innerWidth * 0.8)
    this.field.classList.toggle('is-tall', upright)
    const scale = upright
      ? spriteScale({ width: clientWidth * 0.92, height: clientHeight - plate * 2 - 24 },
        { width: Math.max(width(enemies), width(heroes)), height: height(enemies) + height(heroes) })
      : spriteScale({ width: clientWidth * 0.86, height: clientHeight - plate - 16 },
        { width: width(enemies) + width(heroes) + 24, height: Math.max(height(enemies), height(heroes)) })
    for (const image of [...enemies, ...heroes]) {
      image.style.width = `${(image.naturalWidth || 64) * scale}px`
      image.style.height = `${(image.naturalHeight || 64) * scale}px`
    }
  }

  private async perform(action: Action) {
    if (this.busy) return
    this.busy = true
    this.layer.replaceChildren()
    this.target(null)
    this.showCommands([], true)
    const events = this.host.send(action)
    const refusal = events.find(event => event.t === 'rejected')
    if (refusal) {
      this.busy = false
      this.draw(refusal.reason)
      return
    }
    this.round = []
    for (const event of events) if (event.t === 'beat') await this.play(event.beat)
    const ended = events.find(event => event.t === 'ended')
    if (ended) {
      this.menuButton.hidden = true
      this.drawOrder([])
    }
    if (ended?.outcome === 'victory') {
      this.layer.replaceChildren(h('div', { class: 'victory' }, confetti(), pixelText('VICTORY!', 'banner-text')))
      await this.pause(1800)
    }
    this.busy = false
    this.draw()
    this.settleMenu()
  }

  /** Waits, unless the player taps to move on. */
  private pause(ms: number): Promise<void> {
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); this.skip = null; resolve() }
      const timer = setTimeout(done, ms)
      this.skip = done
    })
  }

  private async play(beat: Beat) {
    this.drawOrder(beat.order)
    this.round.push(beat.text)
    this.message.textContent = beat.text
    const actor = this.figures.get(beat.actor)
    actor?.root.classList.toggle('is-guarding', beat.actorGuarding)
    actor?.root.classList.add(beat.kind === 'attack' ? 'is-lunging' : 'is-acting')
    if (beat.kind === 'attack' || beat.kind === 'skill') this.pose(beat.actor, 'attack')
    await wait(280)
    for (const hit of beat.hits) {
      const target = this.figures.get(hit.target)
      if (!target) continue
      if (hit.damage !== undefined) {
        this.pose(hit.target, 'hurt')
        target.root.classList.add('is-struck')
        target.stage.append(h('span', { class: `spark spark-${beat.asset?.split('.').pop() ?? 'hit'}`, 'aria-hidden': 'true' }))
      }
      if (hit.heal || hit.mp) target.root.classList.add('is-healed')
      if (hit.heal) target.stage.append(h('span', { class: 'spark spark-heal', 'aria-hidden': 'true' }))
      for (const { kind, text } of hitFloats(hit)) this.float(target, text, `float-${kind}`)
    }
    this.showMeters(beat)
    if (beat.impactOrder) this.drawOrder(beat.impactOrder)
    debug('beat', () => describeBeat(beat, this.shown(beat)))
    await wait(420)
    for (const hit of beat.hits) {
      const figure = this.figures.get(hit.target)
      figure?.root.classList.remove('is-ko')
      if (hit.ko) { this.pose(hit.target, 'down'); figure?.root.classList.add('is-ko') } else this.pose(hit.target, 'idle')
    }
    if (!beat.hits.some(hit => hit.target === beat.actor && hit.ko)) this.pose(beat.actor, 'idle')
    await this.pause(readingTime(beat.text) - 700)
    for (const figure of this.figures.values()) {
      figure.root.classList.remove('is-lunging', 'is-acting', 'is-struck', 'is-healed')
      for (const extra of figure.stage.querySelectorAll('.spark, .float')) extra.remove()
    }
  }

  /** Health and magic move together on every beat, so neither waits for the round to finish. */
  private showMeters(beat: Beat) {
    for (const [id, { hp, mp }] of beatMeters(beat)) {
      const figure = this.figures.get(id)
      if (!figure) continue
      const line = (kind: 'hp' | 'mp') => this.status.querySelector<HTMLElement>(`[data-hero="${CSS.escape(id)}"] .meter-${kind}`)
      const health = line('hp')
      const magic = line('mp')
      if (hp !== undefined) {
        setMeter(figure.hp, hp, figure.maxHp)
        if (health) setMeter(health, hp, figure.maxHp)
      }
      if (magic) setMeter(magic, mp, figure.maxMp)
    }
  }

  /** What the meters of everyone in a beat say right now. Only heroes have a magic meter. */
  private shown(beat: Beat): Record<string, { hp?: string; mp?: string }> {
    const read = (meter?: Element | null) => meter?.querySelector('.meter-value')?.textContent ?? undefined
    return Object.fromEntries([...beatMeters(beat).keys()].map(id => {
      const line = this.status.querySelector(`[data-hero="${CSS.escape(id)}"]`)
      return [id, { hp: read(line?.querySelector('.meter-hp') ?? this.figures.get(id)?.hp), mp: read(line?.querySelector('.meter-mp')) }]
    }))
  }

  private float(figure: Figure, text: string, kind: string) {
    figure.stage.append(h('span', { class: `float ${kind}` }, pixelText(text)))
  }

  private draw(note = '') {
    const view = this.host.view()
    const battle = view.battle
    if (!battle || !['battle', 'results', 'defeat'].includes(view.mode)) return this.host.leave()
    for (const fighter of battle.fighters) {
      const figure = this.figures.get(fighter.id)
      if (!figure) continue
      setMeter(figure.hp, fighter.hp, fighter.maxHp)
      figure.root.classList.toggle('is-ko', fighter.ko)
      figure.root.classList.toggle('is-guarding', fighter.guarding)
      this.pose(fighter.id, fighter.ko ? 'down' : 'idle')
    }
    this.drawOrder(battle.order)
    this.drawStatus(battle, view)
    this.layer.replaceChildren()
    this.menuButton.hidden = view.mode !== 'battle'
    if (view.mode === 'results') return this.results(battle)
    if (view.mode === 'defeat') return this.defeat(view.party[0].name)
    if (battle.phase === 'intro') {
      this.message.textContent = battle.intro
      this.showCommands([nextButton(() => void this.perform({ t: 'begin' }), 'Ready')])
      return
    }
    // The finished round stays readable until the next move is chosen.
    this.message.replaceChildren(...(note ? [note] : this.round.length
      ? this.round.map(line => h('span', { class: 'round-line' }, line))
      : [this.prompt(battle)]))
    this.mainCommands(battle)
  }

  private drawOrder(order: string[]) {
    for (const [id, figure] of this.figures) figure.root.classList.toggle('is-turn', id === order[0])
    this.order.replaceChildren(...order.slice(0, 6).flatMap((id, index) => {
      const fighter = this.figures.get(id)
      return fighter ? [h('li', { class: `turn turn-${fighter.side}`, 'aria-current': index === 0 && 'step' },
        picture(this.host.art.getBattleSprite(fighter.asset, 'idle'), 'turn-picture'),
        h('span', { class: index === 0 ? 'turn-label' : 'turn-label quiet' }, index === 0 ? `Now: ${fighter.name}` : fighter.name))] : []
    }))
  }

  private drawStatus(battle: BattleView, view: GameView) {
    this.status.replaceChildren(...battle.fighters.filter(fighter => fighter.side === 'hero').map(fighter => {
      const hero = view.party.find(hero => hero.id === fighter.id)
      return h('div', { class: 'status-hero', 'data-hero': fighter.id },
        picture(this.host.art.getPortrait(hero?.portrait ?? fighter.asset), 'portrait-small'),
        h('div', { class: 'status-body' }, h('strong', {}, fighter.name, hero && h('span', {}, `Level ${hero.level}`)),
          meter('HP', fighter.hp, fighter.maxHp, 'hp'), meter('MP', fighter.mp, fighter.maxMp, 'mp')))
    }))
  }

  private showCommands(children: HTMLElement[], waiting = false) {
    this.commands.classList.toggle('is-waiting', waiting)
    this.commands.replaceChildren(...children)
    this.root.classList.toggle('is-picking', this.commands.querySelector('.options') !== null)
    this.commands.querySelector<HTMLElement>('button:enabled')?.focus({ preventScroll: true })
  }

  private mainCommands(battle: BattleView) {
    this.target(null)
    const command = (name: IconName, label: string, act: () => void, disabled = false) =>
      button([icon(name), h('span', {}, label)], act, { class: 'button command', disabled })
    const defend = command('shield', 'Defend', () => void this.perform({ t: 'command', command: { kind: 'defend' } }))
    if (battle.warning) {
      this.message.prepend(h('strong', { class: 'battle-warning' }, icon('shield'), `Next: ${battle.warning}. Defend to take half damage.`))
      defend.classList.add('primary')
    }
    this.showCommands([
      command('sword', 'Attack', () => this.choose(battle, 'Attack', 'enemy', target => ({ kind: 'attack', target: target! }))),
      command('star', 'Skills', () => this.skills(battle), !battle.skills.length),
      command('bag', 'Items', () => this.items(battle), !battle.items.some(item => item.usable)),
      defend,
    ])
  }

  private prompt(battle: BattleView) {
    const actor = battle.fighters.find(fighter => fighter.id === battle.actor)
    return actor ? `What should ${actor.name} do?` : ''
  }

  private back(battle: BattleView) {
    return button([icon('back'), h('span', {}, 'Back')], () => { this.message.textContent = this.prompt(battle); this.mainCommands(battle) }, { class: 'button back' })
  }

  private optionPrompt(battle: BattleView, prompt: string) {
    const actor = battle.fighters.find(fighter => fighter.id === battle.actor)
    return actor ? `${prompt} HP ${actor.hp}/${actor.maxHp} · MP ${actor.mp}/${actor.maxMp}` : prompt
  }

  private skills(battle: BattleView) {
    this.message.textContent = this.optionPrompt(battle, 'Choose a skill.')
    this.showCommands([h('div', { class: 'options' }, ...battle.skills.map(skill =>
      button([h('strong', {}, skill.name), h('span', { class: 'cost' }, `${skill.cost} MP`), h('span', { class: 'option-text' }, skill.description)],
        () => this.choose(battle, skill.name, skill.target, target => ({ kind: 'skill', skill: skill.id, target }), () => this.skills(battle)),
        { class: 'tile option', disabled: !skill.ready }))), this.back(battle)])
  }

  private items(battle: BattleView) {
    this.message.textContent = this.optionPrompt(battle, 'Choose an item.')
    this.showCommands([h('div', { class: 'options' }, ...battle.items.filter(item => item.usable).map(item =>
      button([h('strong', {}, item.name), h('span', { class: 'cost' }, `× ${item.count}`), h('span', { class: 'option-text' }, item.description)],
        () => this.choose(battle, item.name, 'ally', target => ({ kind: 'item', item: item.id, target }), () => this.items(battle)),
        { class: 'tile option' }))), this.back(battle)])
  }

  private choose(
    battle: BattleView, label: string, target: Parameters<typeof targetChoices>[0],
    build: (target?: string) => BattleCommand, previous?: () => void,
  ) {
    const send = (id?: string) => void this.perform({ t: 'command', command: build(id) })
    const ids = targetChoices(target, battle.fighters)
    // With one friend on the field there is nothing to choose.
    if (ids === null) return send(target === 'self' ? battle.actor ?? undefined : undefined)
    if (target === 'ally' && ids.length === 1) return send(ids[0])
    this.message.textContent = `${label}: tap who to aim at.`
    const back = this.back(battle)
    if (previous) back.onclick = event => { event.stopImmediatePropagation(); this.target(null); previous() }
    this.showCommands([back])
    this.target(ids, send)
  }

  /** Marks who can be tapped. Each target is a real button, so keys and screen readers work too. */
  private target(ids: string[] | null, pick?: (id: string) => void) {
    this.field.classList.toggle('is-choosing', ids !== null)
    for (const [id, { root }] of this.figures) {
      const allowed = ids?.includes(id) ?? false
      root.disabled = !allowed
      root.classList.toggle('is-target', allowed)
      root.onclick = allowed ? () => pick!(id) : null
    }
    if (ids?.length) this.figures.get(ids[0])?.root.focus({ preventScroll: true })
  }

  private results(battle: BattleView) {
    const { won, xp, gold, items } = battle.results!
    this.message.textContent = won ? 'Well done!' : 'Good try! That was only practice.'
    this.showCommands([], true)
    const row = (name: IconName, label: string, amount: string) =>
      h('div', {}, h('dt', {}, icon(name), label), h('dd', {}, amount))
    const rows = [
      xp && row('star', 'Experience', `+${xp}`),
      gold && row('coin', 'Coins', `+${gold}`),
      ...items.map(item => row('gift', item.name, `× ${item.count}`)),
    ].filter(entry => entry instanceof HTMLElement)
    this.layer.replaceChildren(h('div', { class: 'overlay' },
      h('section', { class: 'panel card card-results', role: 'dialog', 'aria-label': 'Battle results' },
        won ? pixelText('VICTORY!', 'banner-text') : h('h2', {}, 'Good practice!'),
        rows.length ? h('dl', { class: 'rewards' }, ...rows) : h('p', {}, 'Time to carry on.'),
        nextButton(() => void this.perform({ t: 'closeResults' })))))
    this.focusLayer()
  }

  private defeat(name: string) {
    this.message.textContent = `${name} is too tired to go on.`
    this.showCommands([], true)
    this.layer.replaceChildren(h('div', { class: 'overlay overlay-dusk' },
      h('section', { class: 'panel card card-defeat', role: 'dialog', 'aria-label': `${name} needs a rest` },
        h('div', { class: 'card-icon' }, icon('heart')),
        h('h2', {}, `${name} needs a rest`),
        h('p', {}, 'Nothing is lost. Try this battle again, or wake up somewhere safe.'),
        h('div', { class: 'column' },
          button('Try again', () => { this.round = []; void this.perform({ t: 'retry' }) }, { class: 'button primary big' }),
          button('Go somewhere safe', () => void this.perform({ t: 'returnSafe' }), { class: 'button big' })))))
    this.focusLayer()
  }

  private focusLayer() { this.layer.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }) }
}
