// Shop counter. Keeps one frame while switching between buying and selling.
import type { Action, GameEvent, GameView, ItemView } from '../engine/types.ts'
import { button, h } from './dom.ts'
import { icon } from './icons.ts'
import { bonusText } from './view-model.ts'

export interface ShopHost {
  view(): GameView
  send(action: Action): GameEvent[]
  notify(text: string): void
}

const coins = (gold: number) => h('p', { class: 'coins' }, icon('coin'), h('strong', {}, String(gold)), gold === 1 ? ' coin' : ' coins')

function frame(title: string, extra: HTMLElement | null, body: HTMLElement, back: HTMLButtonElement, nav: HTMLElement): HTMLElement {
  return h('div', { class: 'overlay overlay-full' },
    h('section', { class: 'panel window', role: 'dialog', 'aria-label': title },
      h('header', { class: 'window-head' }, back, h('h1', {}, title), extra), nav, body))
}

const empty = (text: string) => h('p', { class: 'empty' }, text)

export function createShop(host: ShopHost, done: () => void): HTMLElement {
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
          h('p', {}, item.description), item.slot && h('p', { class: 'bonus' }, `${view.slots[item.slot]}: ${bonusText(item.bonus)}`)),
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
