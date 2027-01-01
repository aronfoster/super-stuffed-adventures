// Shop counter. Keeps one frame while switching between buying and selling.
import type { Action, GameEvent, GameView, ItemView } from '../engine/types.ts'
import type { GameArt } from '../map/index.ts'
import { button, h } from './dom.ts'
import { itemIcon, menuIcon } from './menu-icons.ts'
import { coinTotal, screen } from './panels.ts'
import { bonusText } from './view-model.ts'

export interface ShopHost {
  art: GameArt
  view(): GameView
  send(action: Action): GameEvent[]
  notify(text: string): void
}

export function createShop(host: ShopHost, done: () => void): HTMLElement {
  const root = h('div', { class: 'menu-root fg' })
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
    const scroll = root.querySelector('.fg-list')?.scrollTop ?? 0
    const focused = root.querySelector<HTMLButtonElement>('button:focus')?.dataset.key
    const items = selling ? view.shop.sellable : view.shop.stock
    const list = items.length
      ? h('ul', { class: 'list' }, ...items.map(item => h('li', { class: 'entry' },
        itemIcon(host.art, item),
        h('div', { class: 'entry-text' },
          h('strong', {}, item.name, h('span', { class: 'count' }, `You have ${item.count}`)),
          h('p', { class: 'fg-mut' }, item.description),
          item.slot && h('p', { class: 'fg-perk' }, `${view.slots[item.slot]}: ${bonusText(item.bonus)}`)),
        h('div', { class: 'deal' },
          h('span', { class: 'price' }, menuIcon('coin'), h('strong', {}, String((selling ? item.sell : item.buy) ?? 0))),
          button(selling ? 'Sell' : 'Buy', () => trade(item), {
            class: 'button', 'data-key': `trade:${item.id}`, disabled: !selling && !item.canBuy,
            'aria-label': `${selling ? 'Sell' : 'Buy'} ${item.name} for ${(selling ? item.sell : item.buy) ?? 0} coins`,
          })))))
      : h('p', { class: 'fg-mut' }, selling ? 'Nothing in the bag to sell.' : 'Nothing for sale today.')
    const tab = (label: string, sell: boolean) => button(label, () => { selling = sell; draw() },
      { class: 'fg-tab', 'data-key': label, 'aria-current': selling === sell && 'page' })
    root.replaceChildren(screen(view.shop.name, [
      h('h1', { class: 'page-title' }, view.shop.name),
      h('nav', { class: 'fg-tabs is-pair', 'aria-label': 'Buy or sell' }, tab('Buy', false), tab('Sell', true)),
      coinTotal(view.gold),
      button([menuIcon('close'), h('span', {}, 'Leave')], done, { class: 'button fg-close back' }),
    ], h('section', { class: 'fg-pane fg-frame' }, h('div', { class: 'fg-list fg-scroll' }, list))))
    root.querySelector('.fg-list')!.scrollTop = scroll
    const same = focused && root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]:enabled`)
    ;(same || root.querySelector<HTMLElement>('.back'))?.focus({ preventScroll: true })
  }
  draw()
  return root
}
