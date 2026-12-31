// Pause menu and shop. Every page keeps the same frame, tabs and Back button.
import type { Action, GameEvent, GameView, HeroView, ItemView, Slot, Stats } from '../engine/types.ts'
import { getPortrait } from '../map/index.ts'
import { button, h, meter, picture } from './dom.ts'
import { icon, type IconName } from './icons.ts'
import { settingsPanel } from './panels.ts'
import type { SaveResult, Settings } from './storage.ts'
import { bonusText, gearFor, levelProgress, slotNames, statNames } from './view-model.ts'

const pages = {
  group: ['Group', 'heart'], bag: ['Bag', 'bag'], gear: ['Gear', 'shield'], save: ['Save', 'disk'], settings: ['Settings', 'gear'],
} as const satisfies Record<string, readonly [string, IconName]>
type Page = keyof typeof pages

export interface MenuHost {
  view(): GameView
  send(action: Action): GameEvent[]
  save(): SaveResult
  settings(): Settings
  changeSettings(settings: Settings): void
  notify(text: string): void
  close(): void
  toTitle(): void
}

const coins = (gold: number) => h('p', { class: 'coins' }, icon('coin'), h('strong', {}, String(gold)), gold === 1 ? ' coin' : ' coins')

function frame(title: string, extra: HTMLElement | null, body: HTMLElement, back: HTMLButtonElement, nav?: HTMLElement): HTMLElement {
  return h('div', { class: 'overlay overlay-full' },
    h('section', { class: `panel window${nav ? '' : ' window-plain'}`, role: 'dialog', 'aria-label': title },
      h('header', { class: 'window-head' }, back, h('h1', {}, title), extra), nav, body))
}

const empty = (text: string) => h('p', { class: 'empty' }, text)

export function createMenu(host: MenuHost): HTMLElement {
  const root = h('div', { class: 'menu-root' })
  let page: Page = 'group'
  let heroId: string | null = null
  let saveNote = ''

  const act = (action: Action): boolean => {
    const refusal = host.send(action).find(event => event.t === 'rejected')
    if (refusal) host.notify(refusal.reason)
    return !refusal
  }
  const open = (next: Page) => { page = next; heroId = null; saveNote = ''; draw(); root.querySelector<HTMLElement>('.window-body')!.scrollTop = 0 }

  function group(view: GameView): HTMLElement {
    const hero = view.party.find(hero => hero.id === heroId)
    if (hero) return details(hero)
    return h('div', { class: 'stack' }, ...view.party.map(hero =>
      button([
        picture(getPortrait(hero.portrait ?? hero.asset), 'portrait'),
        h('span', { class: 'hero-card-body' },
          h('strong', { class: 'hero-card-name' }, hero.name), h('span', {}, `Level ${hero.level}`),
          meter('HP', hero.hp, hero.stats.hp, 'hp'), meter('MP', hero.mp, hero.stats.mp, 'mp')),
        h('span', { class: 'hero-card-more' }, 'Details'),
      ], () => { heroId = hero.id; draw() }, { class: 'button hero-card' })))
  }

  function details(hero: HeroView): HTMLElement {
    return h('div', { class: 'details' },
      h('div', { class: 'details-who' },
        picture(getPortrait(hero.portrait ?? hero.asset), 'portrait'),
        h('div', {}, h('h2', {}, hero.name), h('p', {}, hero.description))),
      h('div', { class: 'details-growth' },
        h('p', {}, h('strong', {}, `Level ${hero.level}`),
          h('span', {}, hero.nextXp === null ? 'Highest level' : `${hero.xp} of ${hero.nextXp} experience`)),
        h('div', { class: 'xp-track', 'aria-hidden': 'true' }, h('span', { style: { '--fill': String(levelProgress(hero)) } })),
        meter('HP', hero.hp, hero.stats.hp, 'hp'), meter('MP', hero.mp, hero.stats.mp, 'mp')),
      h('dl', { class: 'stats' }, ...(['attack', 'defense', 'speed'] as (keyof Stats)[]).map(stat =>
        h('div', {}, h('dt', {}, statNames[stat]), h('dd', {}, hero.stats[stat])))),
      h('div', { class: 'traits' },
        hero.strengths && h('p', {}, h('strong', {}, 'Strength: '), hero.strengths),
        hero.weaknesses && h('p', {}, h('strong', {}, 'Weakness: '), hero.weaknesses)),
      h('h3', {}, 'Skills'),
      hero.skills.length
        ? h('ul', { class: 'list' }, ...hero.skills.map(skill => h('li', { class: 'entry' },
          h('div', { class: 'entry-text' }, h('strong', {}, skill.name), h('p', {}, skill.description)),
          h('span', { class: 'cost' }, `${skill.cost} MP`))))
        : empty('No skills yet.'))
  }

  function use(item: ItemView, hero: HeroView) {
    if (!act({ t: 'useItem', item: item.id, hero: hero.id })) return
    const after = host.view().party.find(other => other.id === hero.id)!
    const changes = [
      after.hp !== hero.hp && `Health ${hero.hp} → ${after.hp}`,
      after.mp !== hero.mp && `Magic ${hero.mp} → ${after.mp}`,
    ].filter(Boolean).join(', ')
    host.notify(`${hero.name} used ${item.name}.${changes ? ` ${changes}.` : ''}`)
    draw()
  }

  function bag(view: GameView): HTMLElement {
    if (!view.bag.length) return empty('The bag is empty. Look for chests around the island.')
    return h('ul', { class: 'list' }, ...view.bag.map(item => h('li', { class: 'entry' },
      h('div', { class: 'entry-text' },
        h('strong', {}, item.name, h('span', { class: 'count' }, `× ${item.count}`)),
        h('p', {}, item.description),
        item.slot && h('p', { class: 'bonus' }, `${slotNames[item.slot]}: ${bonusText(item.bonus)}`)),
      item.usable && h('div', { class: 'entry-actions' }, ...view.party.map(hero =>
        button(view.party.length > 1 ? `Use on ${hero.name}` : 'Use', () => use(item, hero), { class: 'button primary', 'aria-label': `Use ${item.name} on ${hero.name}` }))),
      item.slot && button('Wear', () => open('gear'), { class: 'button', 'aria-label': `Open Gear to wear ${item.name}` }))))
  }

  function gear(view: GameView): HTMLElement {
    return h('div', { class: 'stack' }, ...view.party.map(hero => h('div', { class: 'gear-hero' },
      h('p', { class: 'gear-stats' }, h('strong', {}, hero.name), ...(Object.keys(statNames) as (keyof Stats)[]).map(stat =>
        h('span', {}, `${statNames[stat]} ${hero.stats[stat]}`))),
      ...(Object.keys(slotNames) as Slot[]).map(slot => {
        const worn = hero.gear[slot]
        const spare = gearFor(view.bag, slot)
        return h('section', { class: 'gear-slot', 'aria-label': slotNames[slot] },
          h('h3', {}, slotNames[slot]),
          h('div', { class: `entry${worn ? ' entry-worn' : ' entry-bare'}` },
            h('div', { class: 'entry-text' },
              h('strong', {}, worn ? worn.name : 'Nothing yet'),
              worn && h('p', {}, worn.description), worn && h('p', { class: 'bonus' }, bonusText(worn.bonus))),
            worn && button('Take off', () => { if (act({ t: 'unequip', hero: hero.id, slot })) draw() }, { class: 'button', 'aria-label': `Take off ${worn.name}` })),
          ...spare.map(item => h('div', { class: 'entry' },
            h('div', { class: 'entry-text' }, h('strong', {}, item.name, item.count > 1 && h('span', { class: 'count' }, `× ${item.count}`)),
              h('p', {}, item.description), h('p', { class: 'bonus' }, bonusText(item.bonus))),
            button('Put on', () => { if (act({ t: 'equip', hero: hero.id, item: item.id })) draw() }, { class: 'button primary', 'aria-label': `Put on ${item.name}` }))))
      }))))
  }

  function save(view: GameView): HTMLElement {
    return h('div', { class: 'save-page' },
      h('p', {}, 'The game also saves by itself when you travel, before battles and after big moments.'),
      button([icon('disk'), h('span', {}, 'Save now')], () => {
        const result = host.save()
        saveNote = result.ok ? `Saved in ${view.map.name}.` : result.message
        draw()
      }, { class: 'button primary big', disabled: !view.canSave }),
      h('p', { class: 'save-note', role: 'status' }, saveNote || (view.canSave ? '' : 'You can save after this moment ends.')),
      h('hr', {}),
      button([icon('home'), h('span', {}, 'Title screen')], host.toTitle, { class: 'button big' }))
  }

  function draw() {
    const view = host.view()
    const scroll = root.querySelector('.window-body')?.scrollTop ?? 0
    const focused = document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent
    const content = page === 'group' ? group(view)
      : page === 'bag' ? bag(view)
        : page === 'gear' ? gear(view)
          : page === 'save' ? save(view)
            : settingsPanel(host.settings(), host.changeSettings)
    const inDetails = page === 'group' && heroId !== null
    const nav = h('nav', { class: 'tabs', 'aria-label': 'Menu pages' }, ...(Object.keys(pages) as Page[]).map(id =>
      button([icon(pages[id][1]), h('span', {}, pages[id][0])], () => open(id), { class: 'tab', 'aria-current': id === page && 'page' })))
    root.replaceChildren(frame(pages[page][0], coins(view.gold), h('div', { class: 'window-body', tabindex: '-1' }, content),
      button([icon('back'), h('span', {}, 'Back')], () => { if (inDetails) { heroId = null; draw() } else host.close() }, { class: 'button back' }), nav))
    const body = root.querySelector<HTMLElement>('.window-body')!
    body.scrollTop = scroll
    const same = [...root.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') ?? button.textContent) === focused)
    ;(same ?? root.querySelector<HTMLElement>('.back'))?.focus({ preventScroll: true })
  }
  draw()
  return root
}

export function createShop(host: Pick<MenuHost, 'view' | 'send' | 'notify'>, done: () => void): HTMLElement {
  const root = h('div', { class: 'menu-root' })
  let selling = false

  function trade(item: ItemView) {
    const refusal = host.send(selling ? { t: 'sell', item: item.id, count: 1 } : { t: 'buy', item: item.id, count: 1 })
      .find(event => event.t === 'rejected')
    host.notify(refusal ? refusal.reason : `${selling ? 'Sold' : 'Bought'} ${item.name}.`)
    draw()
  }

  function draw() {
    const view = host.view()
    if (!view.shop) return
    const scroll = root.querySelector('.window-body')?.scrollTop ?? 0
    const focused = document.activeElement?.getAttribute('aria-label')
    const items = selling ? view.shop.sellable : view.shop.stock
    const list = items.length
      ? h('ul', { class: 'list' }, ...items.map(item => h('li', { class: 'entry' },
        h('div', { class: 'entry-text' },
          h('strong', {}, item.name, h('span', { class: 'count' }, `You have ${item.count}`)),
          h('p', {}, item.description), item.slot && h('p', { class: 'bonus' }, `${slotNames[item.slot]}: ${bonusText(item.bonus)}`)),
        h('span', { class: 'price' }, icon('coin'), h('strong', {}, String((selling ? item.sell : item.buy) ?? 0))),
        button(selling ? 'Sell' : 'Buy', () => trade(item), {
          class: 'button primary', disabled: !selling && !item.canBuy,
          'aria-label': `${selling ? 'Sell' : 'Buy'} ${item.name} for ${(selling ? item.sell : item.buy) ?? 0} coins`,
        }))))
      : empty(selling ? 'Nothing in the bag to sell.' : 'Nothing for sale today.')
    const tab = (label: string, sell: boolean) => button(label, () => { selling = sell; draw() },
      { class: 'tab', 'aria-current': selling === sell && 'page' })
    root.replaceChildren(frame(view.shop.name, coins(view.gold), h('div', { class: 'window-body', tabindex: '-1' }, list),
      button([icon('back'), h('span', {}, 'Leave')], done, { class: 'button back' }),
      h('nav', { class: 'tabs tabs-shop', 'aria-label': 'Buy or sell' }, tab('Buy', false), tab('Sell', true))))
    root.querySelector('.window-body')!.scrollTop = scroll
    ;([...root.querySelectorAll<HTMLButtonElement>('button:enabled')].find(button => button.getAttribute('aria-label') === focused)
      ?? root.querySelector<HTMLElement>('.back'))?.focus({ preventScroll: true })
  }
  draw()
  return root
}
