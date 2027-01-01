// Panels that do not hold state of their own.
import type { CardView, GameView } from '../engine/types.ts'
import type { GameArt } from '../map/index.ts'
import { button, h, meter, picture } from './dom.ts'
import { icon, type IconName } from './icons.ts'
import { menuIcon } from './menu-icons.ts'
import { pixelText } from './pixel-text.ts'
import type { Settings } from './storage.ts'

export function nextButton(onclick: () => void, label = 'Next'): HTMLButtonElement {
  return button([h('span', {}, label), h('span', { class: 'next-arrow', 'aria-hidden': 'true' })], onclick, { class: 'button primary next' })
}

/** A whole page over the dimmed world: a header, then one scrolling body. Belongs inside .menu-root.fg. */
export function screen(label: string, head: Node[], body: Node): HTMLElement {
  return h('div', { class: 'fg-screen', role: 'dialog', 'aria-label': label },
    h('header', { class: 'fg-head' }, ...head), h('div', { class: 'fg-body fg-scroll', tabindex: '-1' }, body))
}

export const coinTotal = (gold: number) =>
  h('div', { class: 'fg-coins' }, menuIcon('coin'), h('span', {}, 'Coins'), h('strong', {}, gold.toLocaleString('en-US')))

/** Repeat the battle icon as danger rises. The arrows show terrain speed, not time left. */
export function dangerPanel({ level, rate }: NonNullable<GameView['danger']>): HTMLElement {
  const count = { calm: 1, rising: 2, near: 3 }[level]
  const label = rate === 0 ? 'Safe here' : { calm: 'Calm', rising: 'Watch out', near: 'Battle soon!' }[level]
  const terrain = rate === 0 ? 'Paused' : rate === 0.5 ? 'Road' : 'Off road'
  return h('section', { class: 'panel danger', 'data-level': level, 'data-rate': rate, 'aria-label': 'Battle danger' },
    h('strong', {}, label),
    h('div', { class: 'danger-trail' },
      h('span', {}, terrain),
      h('b', { 'aria-hidden': 'true' }, rate === 0 ? 'Ⅱ' : rate === 0.5 ? '›' : '››'),
      h('span', { class: 'danger-swords', 'aria-hidden': 'true' }, ...Array.from({ length: count }, () => icon('sword')))))
}

export function hud(view: GameView, art: GameArt, openMenu: () => void): HTMLElement {
  const hero = view.party[0]
  const quest = view.quests.find(quest => !quest.done && quest.goal)
  return h('div', { class: 'hud' },
    h('div', { class: 'hud-top' },
      hero && h('section', { class: 'panel hero-chip', 'aria-label': `${hero.name}, level ${hero.level}` },
        picture(art.getPortrait(hero.portrait ?? hero.asset), 'portrait-small'),
        h('div', { class: 'hero-chip-body' },
          h('p', { class: 'hero-chip-name' }, h('strong', {}, hero.name), h('span', {}, `Level ${hero.level}`)),
          h('div', { class: 'hero-chip-meters' },
            meter('HP', hero.hp, hero.stats.hp, 'hp'), meter('MP', hero.mp, hero.stats.mp, 'mp')))),
      view.danger && dangerPanel(view.danger),
      button([icon('menu'), h('span', {}, 'Menu')], openMenu, { class: 'button menu-button' })),
    h('section', { class: 'panel goal', 'aria-label': 'What to do' },
      icon('flag'),
      h('p', {}, h('span', { class: 'goal-place' }, view.map.name),
        h('strong', {}, quest?.goal ?? 'Tap anywhere to explore'))))
}

export function dialogue(view: GameView, art: GameArt, next: () => void, choose: (index: number) => void): HTMLElement {
  if (view.mode === 'pause') {
    return h('div', { class: 'scene scene-pause' }, nextButton(next, 'Go on'))
  }
  const { name = '', portrait = null, text = '' } = view.say ?? {}
  const choosing = view.mode === 'choice'
  return h('div', { class: 'scene' },
    h('section', { class: `panel speech${portrait ? '' : ' speech-plain'}`, 'aria-label': name || 'Story' },
      portrait && h('div', { class: 'speech-portrait' }, picture(art.getPortrait(portrait), 'portrait')),
      h('div', { class: 'speech-body' },
        name && h('h2', { class: 'nameplate' }, name),
        h('p', { class: 'speech-text', 'aria-live': 'polite' }, text),
        choosing
          ? h('div', { class: 'choices' }, ...view.choices.map((choice, index) =>
            button(choice, () => choose(index), { class: 'tile choice' })))
          : h('div', { class: 'speech-next' }, nextButton(next)))))
}

const cardIcons: Record<CardView['kind'], IconName> = { found: 'gift', level: 'star', quest: 'flag', note: 'heart' }

export function card(view: CardView, next: () => void): HTMLElement {
  return h('div', { class: 'overlay' },
    view.kind === 'level' && confetti(),
    h('section', { class: `panel card card-${view.kind}`, role: 'dialog', 'aria-label': view.title || 'Note' },
      h('div', { class: 'card-icon' }, icon(cardIcons[view.kind])),
      view.kind === 'level' ? pixelText('LEVEL UP!', 'banner-text') : null,
      view.title && h('h2', {}, view.title),
      h('ul', { class: 'card-lines' }, ...view.lines.map(line => h('li', {}, line))),
      nextButton(next)))
}

/** Falling petals. Hidden entirely when motion is reduced. */
export function confetti(): HTMLElement {
  return h('div', { class: 'petals', 'aria-hidden': 'true' }, ...Array.from({ length: 22 }, (_, i) =>
    h('i', { style: { '--x': `${(i * 37) % 100}%`, '--delay': `${(i * 0.29) % 2.4}s`, '--spin': `${(i % 5) * 70}deg` } })))
}

export function settingsPanel(settings: Settings, change: (settings: Settings) => void): HTMLElement {
  const group = <K extends keyof Settings>(key: K, title: string, hint: string, options: [Settings[K], string][]) =>
    h('fieldset', { class: 'setting' },
      h('legend', {}, title),
      h('p', { class: 'hint' }, hint),
      h('div', { class: 'segments' }, ...options.map(([value, label]) =>
        h('label', { class: 'segment' },
          h('input', {
            type: 'radio', name: key, value, checked: settings[key] === value,
            onchange: () => { settings = { ...settings, [key]: value }; change(settings) },
          }),
          h('span', {}, label)))))
  return h('div', { class: 'settings' },
    group('textSize', 'Text size', 'Changes all the words in the game.',
      [['normal', 'Normal'], ['large', 'Large'], ['largest', 'Largest']]),
    group('motion', 'Movement', 'Less movement turns off shaking, drifting and flashing.',
      [['system', 'Same as tablet'], ['full', 'Full'], ['reduced', 'Less']]),
    group('route', 'Tap to walk', 'Shortest route ignores danger. Roads can take longer, but danger grows half as fast there.',
      [['roads', 'Prefer roads'], ['shortest', 'Shortest route']]),
    h('div', { class: 'danger-guide' },
      h('p', {}, 'More arrows mean danger grows faster. More swords mean a battle is closer.'),
      dangerPanel({ level: 'calm', rate: 0.5 }), dangerPanel({ level: 'rising', rate: 1 }), dangerPanel({ level: 'near', rate: 0.5 })))
}

/** A question with a safe way out. Resolves false for Cancel, Escape or a tap on Back. */
export function ask(title: string, text: string, yes: string, no: string): Promise<boolean> {
  return new Promise(resolve => {
    const finish = (answer: boolean) => { dialog.close(); dialog.remove(); resolve(answer) }
    const dialog = h('dialog', { class: 'panel ask', 'aria-label': title, oncancel: (event: Event) => { event.preventDefault(); finish(false) } },
      h('div', { class: 'fg-popup-body fg-scroll' },
        h('h2', {}, title), h('p', {}, text),
        h('div', { class: 'row' },
          button(no, () => finish(false), { class: 'button', autofocus: true }),
          button(yes, () => finish(true), { class: 'button primary' }))))
    document.body.append(dialog)
    dialog.showModal()
    // Focus starts on the safe answer. A long question still starts at its first line.
    dialog.firstElementChild!.scrollTop = 0
  })
}
