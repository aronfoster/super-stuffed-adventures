// The party menu. Exploring and battle share it, but battle can only look.
import type { Action, MenuAction, ActionPreview, GameEvent, GameView, HeroView, ItemView, Point, SkillView, Slot, StatName } from '../engine/types.ts'
import type { GameArt } from '../map/index.ts'
import { button, h, meter, picture } from './dom.ts'
import { icon } from './icons.ts'
import { itemIcon as itemPicture, menuIcon, type MenuIcon } from './menu-icons.ts'
import { coinTotal, screen, settingsPanel } from './panels.ts'
import type { SaveResult, Settings } from './storage.ts'
import { bonusText, comparedStats, condition, gearFor, itemCategories, levelProgress, signed, statHint, statNames, statsOf } from './view-model.ts'

const tabs = { party: 'Party', items: 'Items', adventure: 'Adventure', system: 'System' } as const satisfies Partial<Record<MenuIcon, string>>
type Tab = keyof typeof tabs
type SystemPage = 'save' | 'load' | 'settings'
type Child = Node | string | false | null | undefined

export interface MenuHost {
  art: GameArt
  /** Battle: inspect anything, change nothing. */
  readOnly: boolean
  view(): GameView
  send(action: Action): GameEvent[]
  /** Runs the real rules on a copy. */
  preview(action: MenuAction): ActionPreview
  save(): SaveResult
  /** The game that Load would open, or why there is none. */
  saved(): { ok: boolean; text: string }
  load(): void
  settings(): Settings
  changeSettings(settings: Settings): void
  notify(text: string): void
  close(): void
  toTitle(): void
}

export interface Menu {
  root: HTMLElement
  /** One level up. Closes the menu from a tab's first screen. */
  back(): void
  /** Call once the menu is on the page. */
  focus(): void
}

interface Comparison { hero: string; slot: Slot; item: string | null; from: 'status' | 'items' }

const statIcon = (stat: StatName): MenuIcon => stat
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const change = (amount: number, unit = '') =>
  h('b', { class: `fg-change ${amount > 0 ? 'is-up' : amount < 0 ? 'is-down' : 'is-same'}` }, `${signed(amount)}${amount && unit ? ` ${unit}` : ''}`)
const readOnlyNote = () => h('p', { class: 'fg-readonly' }, 'View only during battle')
const plain = (content: Child | Child[], onclick: () => void, key: string, props: Record<string, unknown> = {}) =>
  button(content, onclick, { 'data-key': key, ...props })
const framed = (content: Child | Child[], onclick: () => void, key: string, props: Record<string, unknown> = {}) =>
  plain(content, onclick, key, { ...props, class: `fg-btn fg-frame ${props.class ?? ''}`.trim() })

/** A menu tap can uncover another control or a map tile. Both input paths check the same spot. */
export function guardMenuTaps(ui: HTMLElement) {
  let last: { key: string; x: number; y: number; until: number } | undefined
  function repeats({ x, y }: Point, key?: string) {
    const now = performance.now()
    // A single hero's Use button can stay enabled in place. Protect the whole button from a second spend.
    if (last && now < last.until && ((last.key === 'use' && key === 'use') || Math.hypot(x - last.x, y - last.y) <= 16)) return true
    // Allow a little finger movement, but a tap elsewhere starts a new choice immediately.
    const delay = key === 'use' || key === 'use-skill' ? 400
      : key === 'commit' || key === 'open' || key === 'close' || key === 'return' ? 250 : 0
    last = key && delay ? { key, x, y, until: now + delay } : undefined
    return false
  }
  ui.addEventListener('click', event => {
    // Keyboard and assistive clicks have no tap count.
    if (!event.detail) {
      last = undefined
      return
    }
    const button = event.target instanceof Element ? event.target.closest('button') : null
    const key = button?.matches('.menu-button, .battle-menu') ? 'open' : button?.dataset.key
    if (repeats({ x: event.clientX, y: event.clientY }, key)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }, true)
  return repeats
}

export function createMenu(host: MenuHost): Menu {
  const root = h('div', { class: `menu-root fg${host.readOnly ? ' is-battle' : ''}` })
  const scrolls = new Map<string, number>()
  let tab: Tab = 'party'
  let heroId: string | null = null
  let category = 'supply'
  let itemId: string | null = null
  let targetId: string | null = null
  let comparing: Comparison | null = null
  let journal: string | null = null
  let system: SystemPage = 'save'
  let saveNote = ''

  const act = (action: Action): boolean => {
    const refusal = host.send(action).find(event => event.t === 'rejected')
    if (refusal) host.notify(refusal.reason)
    return !refusal
  }
  const heroOf = (view: GameView, id: string) => view.party.find(hero => hero.id === id)!

  /** A tab always opens on its first screen. Anything not confirmed is forgotten. */
  function open(next: Tab) {
    tab = next
    heroId = itemId = targetId = comparing = journal = null
    category = 'supply'
    system = 'save'
    saveNote = ''
    scrolls.clear()
    draw(`tab:${next}`)
  }

  // ---------------------------------------------------------------- shared pieces

  /** The whole figure, so long ears and wings stay recognizable. */
  const portrait = (hero: HeroView) => picture(host.art.getBattleSprite(hero.battleAsset ?? hero.asset, hero.hp > 0 ? 'idle' : 'down'), 'fg-art')

  const itemIcon = (item: ItemView) => itemPicture(host.art, item)

  function slotLine(view: GameView, hero: HeroView, slot: Slot) {
    const worn = hero.gear[slot]
    return worn
      ? h('span', { class: 'fg-slot' }, itemIcon(worn), h('span', {}, worn.name))
      : h('span', { class: 'fg-slot is-empty' }, menuIcon('empty'), h('span', {}, `No ${view.slots[slot]}`))
  }

  function vital(hero: Pick<HeroView, 'hp' | 'mp' | 'stats'>, kind: 'hp' | 'mp') {
    return meter(kind.toUpperCase(), hero[kind], hero.stats[kind], kind)
  }

  function tag(hero: HeroView) {
    const { text, low } = condition(hero)
    return h('span', { class: `fg-tag${low ? ' is-low' : ''}` }, text)
  }

  const level = (hero: HeroView) => h('span', { class: 'fg-level' }, 'Level ', h('b', {}, String(hero.level)))

  const scroller = (key: string, ...children: Child[]) =>
    h('div', { class: 'fg-list fg-scroll', 'data-scroll': key }, ...children)

  const choice = (key: string, pressed: boolean, onclick: () => void, content: Child[], extra = '') =>
    plain(content, onclick, key, { class: `fg-choice ${extra}`.trim(), 'aria-pressed': String(pressed) })

  const split = (side: Child[], detail: Child[]) => h('section', { class: 'fg-split' },
    h('section', { class: 'fg-pane fg-side fg-frame' }, ...side), h('section', { class: 'fg-pane fg-detail fg-frame' }, ...detail))

  /** An explanation above the page. The browser keeps focus inside and gives it back. */
  function popup(label: string, render: (close: () => void, redraw: () => void) => Child[]) {
    const dialog = h('dialog', { class: 'fg-popup fg-frame', 'aria-label': label })
    const close = () => { dialog.close(); dialog.remove() }
    const redraw = () => dialog.replaceChildren(h('div', { class: 'fg-popup-body fg-scroll' },
      ...render(close, redraw).filter(child => child instanceof Node || typeof child === 'string')))
    dialog.addEventListener('cancel', event => { event.preventDefault(); close() })
    dialog.addEventListener('click', event => { if (event.target === dialog) close() })
    redraw()
    root.querySelector('.fg-screen')!.append(dialog)
    dialog.showModal()
  }
  const closing = (close: () => void, ...more: Child[]) =>
    h('div', { class: 'fg-end' }, ...more, framed('Close', close, 'popup-close', { autofocus: true }))
  const sums = (...rows: [Child, Child][]) =>
    h('div', { class: 'fg-sums' }, ...rows.map(([label, value]) => h('div', {}, h('span', {}, label), h('b', {}, value))))

  // ---------------------------------------------------------------- party and status

  function party(view: GameView) {
    return h('section', { class: 'fg-roster', 'data-count': view.party.length }, ...view.party.map(hero =>
      plain([
        portrait(hero),
        h('span', { class: 'fg-who' }, h('strong', { class: 'fg-name' }, hero.name), level(hero), tag(hero)),
        h('span', { class: 'fg-vitals' }, vital(hero, 'hp'), vital(hero, 'mp')),
        h('span', { class: 'fg-outfit' }, ...Object.keys(view.slots).map(slot => slotLine(view, hero, slot))),
        h('span', { class: 'fg-more' }, 'Details'),
      ], () => { heroId = hero.id; draw(`hero:${hero.id}`) }, `hero:${hero.id}`, { class: 'fg-row fg-frame' })))
  }

  function arithmetic(hero: HeroView, stat: StatName): string {
    const { base, gear } = hero.breakdown[stat]!
    return [String(base), ...gear.map(({ amount }) => `${amount < 0 ? '−' : '+'} ${Math.abs(amount)}`)].join(' ')
  }

  function explainStat(hero: HeroView, stat: StatName) {
    const { base, gear } = hero.breakdown[stat]!
    popup(statNames[stat], close => [
      h('h2', {}, menuIcon(statIcon(stat)), statNames[stat]),
      h('p', {}, statHint(stat, hero.stats)),
      sums([`${hero.name} · Level ${hero.level}`, String(base)],
        ...(gear.length ? gear.map(({ name, amount }): [string, string] => [name, `${amount < 0 ? '−' : '+'}${Math.abs(amount)}`])
          : [['Equipment', '+0'] as [string, string]])),
      h('p', { class: 'fg-sum' }, `${gear.length ? arithmetic(hero, stat) : `${base} + 0`} = `, h('strong', {}, String(hero.stats[stat]))),
      (stat === 'hp' || stat === 'mp') && h('p', {}, `${hero[stat]} of ${hero.stats[stat]} ${stat.toUpperCase()} left.`),
      closing(close),
    ])
  }

  function explainXp(hero: HeroView) {
    popup('Experience', close => [
      h('h2', {}, 'Experience'),
      ...(hero.nextXp === null ? [h('p', {}, `${hero.name} is at the highest level.`)] : [
        h('p', {}, `${hero.name} has ${hero.xp} XP. Reach ${hero.nextXp} XP to grow to Level ${hero.level + 1}.`),
        h('p', { class: 'fg-sum' }, `${hero.nextXp} − ${hero.xp} = `, h('strong', {}, `${hero.nextXp - hero.xp} XP to go`)),
      ]),
      closing(close),
    ])
  }

  function about(hero: HeroView) {
    popup(`About ${hero.name}`, close => [
      h('h2', {}, hero.name),
      hero.description && h('p', {}, hero.description),
      hero.strengths && h('p', {}, h('strong', {}, 'Strength: '), hero.strengths),
      hero.weaknesses && h('p', {}, h('strong', {}, 'Weakness: '), hero.weaknesses),
      closing(close),
    ])
  }

  function explainSkill(hero: HeroView, skill: SkillView) {
    const canUse = skill.field && !host.readOnly
    let target: string | null = skill.target === 'self' || host.view().party.length === 1 ? hero.id : null
    popup(skill.name, (close, redraw) => {
      const uses = skill.cost > 0 ? Math.floor(hero.mp / skill.cost) : null
      const preview = canUse && target ? host.preview({ t: 'useSkill', hero: hero.id, skill: skill.id, target }) : null
      return [
        h('h2', {}, skill.name),
        h('p', {}, skill.description),
        sums(['MP cost', `${skill.cost} MP`], ['Current MP', `${hero.mp} / ${hero.stats.mp}`]),
        h('p', { class: 'fg-sum' }, uses === null ? 'Uses no MP' : `${count(uses, 'use')} with current MP`),
        skill.field && host.readOnly && readOnlyNote(),
        canUse && skill.target === 'ally' && host.view().party.length > 1 && h('div', { class: 'fg-targets' }, ...host.view().party.map(other =>
          targetButton(other, target === other.id, host.preview({ t: 'useSkill', hero: hero.id, skill: skill.id, target: other.id }), ['hp'], () => {
            target = other.id
            redraw()
            root.querySelector<HTMLElement>(`dialog [data-key="${CSS.escape(`target:${other.id}`)}"]`)?.focus()
          }))),
        preview && h('p', { class: 'fg-preview' }, ...(preview.reason
          ? [preview.before.hp >= preview.before.stats.hp ? 'Full HP' : preview.reason]
          : recovery(preview, ['hp']))),
        closing(close, canUse && framed(target ? `Use on ${heroOf(host.view(), target).name}` : 'Use skill', () => {
          if (!target) return
          const on = target
          if (!act({ t: 'useSkill', hero: hero.id, skill: skill.id, target: on })) return
          close()
          announce(preview!, skill.name)
          draw()
        }, 'use-skill', { class: 'is-prime', disabled: !preview || preview.reason !== null })),
      ]
    })
  }

  function status(view: GameView, hero: HeroView) {
    const resource = (kind: 'hp' | 'mp') => plain(vital(hero, kind), () => explainStat(hero, kind), `vital:${kind}`, { class: 'fg-vital' })
    const xp = meter('XP', hero.xp, hero.nextXp ?? hero.xp, 'xp')
    xp.style.setProperty('--fill', String(levelProgress(hero)))
    if (hero.nextXp === null) xp.querySelector('.meter-value')!.textContent = 'Top level'
    return h('section', { class: 'fg-status' },
      h('nav', { class: 'fg-heroes', 'aria-label': 'Choose a hero' },
        framed([menuIcon('back'), h('span', {}, 'Party')], back, 'up', { class: 'fg-up', 'aria-label': 'Back to Party' }),
        ...view.party.map(other => plain([portrait(other), h('span', {}, other.name)], () => { heroId = other.id; draw() },
          `hero:${other.id}`, { class: 'fg-hero fg-frame', 'aria-pressed': String(other.id === hero.id) }))),
      h('div', { class: 'fg-sheet' },
        h('section', { class: 'fg-portrait fg-frame', 'aria-label': hero.name },
          h('h2', {}, hero.name), portrait(hero),
          h('div', { class: 'fg-levelline' }, level(hero), tag(hero)),
          resource('hp'), resource('mp'), plain(xp, () => explainXp(hero), 'vital:xp', { class: 'fg-vital' }),
          (hero.description || hero.strengths || hero.weaknesses) && plain(`About ${hero.name}`, () => about(hero), 'about', { class: 'fg-about' })),
        h('section', { class: 'fg-stats fg-frame', 'aria-label': 'Stats' }, h('h3', {}, 'Stats'),
          ...statsOf(hero.stats).map(stat => plain([menuIcon(statIcon(stat)), h('span', {}, statNames[stat]),
            h('strong', {}, String(hero.stats[stat])), h('span', { class: 'fg-info', 'aria-hidden': 'true' }, 'i')],
          () => explainStat(hero, stat), `stat:${stat}`, { class: 'fg-stat' })),
          h('p', { class: 'fg-mut' }, 'Tap a stat to see how it works.')),
        h('section', { class: 'fg-loadout fg-frame' },
          h('div', { class: 'fg-gear' }, h('h3', {}, 'Equipment'), ...Object.keys(view.slots).map(slot => gearLink(view, hero, slot))),
          h('div', { class: 'fg-skills' }, h('h3', {}, 'Skills'),
            ...(hero.skills.length ? hero.skills.map(skill => plain([h('span', {}, skill.name), h('span', { class: 'fg-cost' }, `${skill.cost} MP`)],
              () => explainSkill(heroOf(host.view(), hero.id), skill), `skill:${skill.id}`, { class: 'fg-skill' }))
              : [h('p', { class: 'fg-mut' }, 'No skills yet.')])))))
  }

  const bonuses = (item: ItemView) => bonusText(item.bonus) || 'No bonus'
  const plural = (view: GameView, slot: Slot) => view.slotPlurals[slot] ?? view.slots[slot]

  function gearLink(view: GameView, hero: HeroView, slot: Slot) {
    const worn = hero.gear[slot]
    const label = view.slots[slot]
    return plain([
      // "Tide Gem" already says what it is. "Lego Heart" does not.
      worn && !worn.name.includes(label) && h('span', { class: 'fg-label' }, label),
      slotLine(view, hero, slot),
      h('span', { class: 'fg-bonus' }, worn ? bonuses(worn) : `Compare ${plural(view, slot)}`),
      worn?.effect && h('span', { class: 'fg-effect' }, worn.effect),
    ], () => {
      const spares = gearFor(view.bag, slot)
      if (!spares.length && !worn) {
        return popup(`No spare ${plural(view, slot)}`, close => [
          h('h2', {}, `No spare ${plural(view, slot)}`), h('p', {}, `There is nothing to compare yet.`), closing(close)])
      }
      const item = spares[0]?.id ?? null
      comparing = { hero: hero.id, slot, item, from: 'status' }
      scrolls.delete(`gear:${slot}`)
      draw(item ? `gear:${item}` : 'gear-none')
    }, `slot:${slot}`, { class: 'fg-gearlink', 'aria-label': `${label}: ${worn ? `${worn.name}. ${bonuses(worn)}. ${worn.effect}` : 'empty'}`.trim() })
  }

  // ---------------------------------------------------------------- items

  /** HP and MP before and after, for the meters an item or skill can fill. */
  function recovery({ before, after }: ActionPreview, kinds: ('hp' | 'mp')[]): Child[] {
    return kinds.map(kind => h('span', {}, `${kind.toUpperCase()} ${before[kind]} → ${after[kind]} `, change(after[kind] - before[kind])))
  }

  function announce({ before, after }: ActionPreview, name: string) {
    const changes = (['hp', 'mp'] as const).filter(kind => after[kind] !== before[kind])
      .map(kind => `${kind.toUpperCase()} ${before[kind]} → ${after[kind]} (${signed(after[kind] - before[kind])})`)
    host.notify(`${name}: ${before.name} ${changes.join(', ')}`)
  }

  function targetButton(hero: HeroView, pressed: boolean, { before, after, reason }: ActionPreview, kinds: ('hp' | 'mp')[], onclick: () => void) {
    const gains = kinds.filter(kind => after[kind] !== before[kind])
    const full = kinds.every(kind => before[kind] >= before.stats[kind])
    return plain([portrait(hero), h('span', { class: 'fg-name' }, hero.name),
      h('span', { class: 'fg-vitals' }, ...kinds.map(kind => vital(before, kind))),
      h('span', { class: 'fg-changes' }, ...(gains.length ? gains.map(kind => change(after[kind] - before[kind], kind.toUpperCase()))
        : [h('b', { class: 'fg-change is-same' }, full ? 'Full' : reason ?? 'No effect')]))],
    onclick, `target:${hero.id}`, { class: 'fg-target', 'aria-pressed': String(pressed) })
  }

  function supply(view: GameView, item: ItemView): Child[] {
    const head = [h('h2', {}, itemIcon(item), item.name), h('p', { class: 'fg-mut' }, item.description)]
    if (!item.usable) return [...head, h('p', {}, 'This works by itself. Keep it in Items until someone needs it.')]
    const kinds = (['hp', 'mp'] as const).filter(kind => item.use?.[kind])
    const previewFor = (hero: string) => host.preview({ t: 'useItem', item: item.id, hero })
    const target = targetId ?? (view.party.length === 1 ? view.party[0].id : null)
    const preview = target ? previewFor(target) : null
    return [
      ...head, h('h3', {}, host.readOnly ? 'Recovery preview' : 'Use on'),
      h('div', { class: 'fg-targets' }, ...view.party.map(hero =>
        targetButton(hero, hero.id === target, previewFor(hero.id), kinds, () => { targetId = hero.id; draw() }))),
      h('div', { class: 'fg-end' },
        h('p', { class: 'fg-preview' }, ...(preview ? recovery(preview, kinds) : ['Select a hero'])),
        host.readOnly ? readOnlyNote() : framed(target ? `Use on ${heroOf(view, target).name}` : 'Use item', () => {
          if (!target || !act({ t: 'useItem', item: item.id, hero: target })) return
          announce(preview!, item.name)
          targetId = null
          draw(`target:${target}`)
        }, 'use', { class: 'is-prime', disabled: !preview || preview.reason !== null })),
    ]
  }

  function spare(view: GameView, item: ItemView, slot: Slot): Child[] {
    return [
      h('h2', {}, itemIcon(item), item.name),
      h('p', { class: 'fg-perk' }, bonuses(item)),
      item.effect && h('p', { class: 'fg-effect' }, item.effect),
      item.description && h('p', { class: 'fg-note' }, item.description),
      h('h3', {}, 'Compare for'),
      h('div', { class: 'fg-targets' }, ...view.party.map(hero => plain([portrait(hero), h('span', { class: 'fg-name' }, hero.name), slotLine(view, hero, slot)], () => {
        comparing = { hero: hero.id, slot, item: item.id, from: 'items' }
        scrolls.set(`gear:${slot}`, scrolls.get(`items:${category}`) ?? 0)
        draw(`gear:${item.id}`)
      }, `target:${hero.id}`, { class: 'fg-target' }))),
      host.readOnly ? readOnlyNote() : h('p', { class: 'fg-mut' }, 'Choose a hero to preview the change before equipping.'),
    ]
  }

  const treasure = (item: ItemView): Child[] => [
    h('h2', {}, itemIcon(item), item.name),
    h('p', { class: 'fg-quest' }, item.description),
    h('div', { class: 'fg-sums' },
      h('div', {}, h('span', {}, 'In Items'), h('b', {}, String(item.count))),
      item.sell !== null && h('div', {}, h('span', {}, 'Sell price each'), h('b', {}, menuIcon('coin'), count(item.sell, 'coin')))),
  ]

  const listed = (view: GameView, id: string) => {
    const { slot } = itemCategories(view).find(entry => entry.id === id)!
    return slot ? gearFor(view.bag, slot) : view.bag.filter(item => item.kind === id)
  }

  function items(view: GameView) {
    const categories = itemCategories(view)
    const { slot, label } = categories.find(entry => entry.id === category)!
    const list = listed(view, category)
    const selected = list.find(item => item.id === itemId) ?? list[0]
    return split([
      h('nav', { class: 'fg-cats', 'aria-label': 'Item categories' }, ...categories.map(entry => plain(entry.label, () => {
        category = entry.id
        itemId = targetId = null
        scrolls.delete(`items:${category}`)
        draw()
      }, `category:${entry.id}`, { 'aria-pressed': String(entry.id === category) }))),
      scroller(`items:${category}`, ...list.map(item => choice(`item:${item.id}`, item === selected, () => { itemId = item.id; targetId = null; draw() },
        [itemIcon(item), h('span', {}, item.name), (!slot || item.count > 1) && h('b', { class: 'fg-count' }, `× ${item.count}`)]))),
      slot && h('p', { class: 'fg-mut' }, 'Showing spare gear.'),
    ], !selected ? [h('h2', {}, label), h('p', { class: 'fg-mut' }, slot ? 'No spares right now.' : 'None right now.')]
      : slot ? spare(view, selected, slot) : selected.kind === 'supply' ? supply(view, selected) : treasure(selected))
  }

  // ---------------------------------------------------------------- gear comparison

  function compare(view: GameView, { hero: id, slot, item, from }: Comparison) {
    const hero = heroOf(view, id)
    const label = view.slots[slot]
    const worn = hero.gear[slot]
    const spares = gearFor(view.bag, slot)
    const next = spares.find(entry => entry.id === item) ?? null
    const { after } = next || worn
      ? host.preview(next ? { t: 'equip', hero: id, item: next.id } : { t: 'unequip', hero: id, slot }) : { after: hero }
    const piece = (gear: ItemView | null, title: string, chosen: boolean) => h('div', { class: `fg-piece${chosen ? ' is-chosen' : ''}` },
      h('div', { class: 'fg-label' }, title),
      h('h2', {}, gear ? itemIcon(gear) : menuIcon('empty'), gear ? gear.name : `No ${label}`),
      h('div', { class: 'fg-perk' }, gear ? bonuses(gear) : 'No bonus'),
      h('p', {}, gear?.effect || 'No special ability.'))
    const pick = (next: string | null) => () => { comparing = { hero: id, slot, item: next, from }; draw() }
    return h('section', { class: 'fg-picker', 'aria-label': `${label} for ${hero.name}` },
      h('div', { class: 'fg-pickhead' },
        framed([menuIcon('back'), h('span', {}, from === 'items' ? 'Items' : 'Status')], back, 'up',
          { 'aria-label': `Back to ${from === 'items' ? 'Items' : 'Status'}` }),
        portrait(hero), h('h2', {}, `${hero.name} · ${label}`), h('p', { class: 'fg-mut' }, 'Tap a stat to see the math.')),
      split([
        h('h3', {}, plural(view, slot), h('span', { class: 'fg-count' }, `${spares.reduce((sum, entry) => sum + entry.count, 0)} available`)),
        scroller(`gear:${slot}`, ...spares.map(entry => choice(`gear:${entry.id}`, entry === next, pick(entry.id),
          [itemIcon(entry), h('span', {}, entry.name), entry.count > 1 && h('b', { class: 'fg-count' }, `× ${entry.count}`)]))),
        worn && choice('gear-none', !next, pick(null), [menuIcon('empty'), h('span', {}, `No ${label}`)], 'is-none'),
      ], [
        h('div', { class: 'fg-compare' }, piece(worn, 'Equipped', false), piece(next, 'Selected', true)),
        h('p', { class: 'fg-note' }, next ? next.description : worn && `${worn.name} will go back to Items.`),
        h('div', { class: 'fg-lines' }, ...comparedStats(hero.stats, worn, next).map(stat => plain([
          menuIcon(statIcon(stat)), h('span', {}, statNames[stat]),
          h('span', { class: 'fg-from' }, String(hero.stats[stat])), h('span', { class: 'fg-to' }, '→'),
          h('strong', { class: 'fg-after' }, String(after.stats[stat])), change(after.stats[stat]! - hero.stats[stat]!),
          h('span', { class: 'fg-info', 'aria-hidden': 'true' }, 'i'),
        ], () => explainChange(hero, after, stat, worn, next, label), `line:${stat}`, { class: 'fg-line' }))),
        ...(['hp', 'mp'] as const).filter(kind => after[kind] !== hero[kind]).map(kind =>
          h('p', { class: 'fg-loss' }, `Current ${kind.toUpperCase()} ${hero[kind]} → ${after[kind]} `, change(after[kind] - hero[kind]))),
        h('div', { class: 'fg-end' },
          framed(host.readOnly ? 'Back' : 'Cancel', back, 'cancel'),
          host.readOnly ? readOnlyNote()
            : next ? framed(`Equip ${next.name}`, () => commit({ t: 'equip', hero: id, item: next.id }), 'commit', { class: 'is-prime' })
              : worn && framed(`Take off ${label}`, () => commit({ t: 'unequip', hero: id, slot }), 'commit', { class: 'is-prime' })),
      ]))
  }

  function explainChange(hero: HeroView, after: HeroView, stat: StatName, worn: ItemView | null, next: ItemView | null, label: string) {
    popup(statNames[stat], close => [
      h('h2', {}, menuIcon(statIcon(stat)), statNames[stat]),
      h('p', {}, statHint(stat, hero.stats)),
      h('p', {}, `${hero.name} starts with ${hero.breakdown[stat]!.base} before gear.`),
      sums(...([[worn, hero], [next, after]] as const).map(([item, who]): [string, string] =>
        [item?.name ?? `No ${label}`, `${arithmetic(who, stat)}${who.breakdown[stat]!.gear.length ? '' : ' + 0'} = ${who.stats[stat]}`])),
      h('p', { class: 'fg-sum' }, `${hero.stats[stat]} → ${after.stats[stat]} `, change(after.stats[stat]! - hero.stats[stat]!)),
      closing(close),
    ])
  }

  function commit(action: Extract<Action, { t: 'equip' | 'unequip' }>) {
    const { from, slot, hero } = comparing!
    const old = heroOf(host.view(), hero).gear[slot]
    const before = gearFor(host.view().bag, slot).findIndex(item => item.id === itemId)
    if (!act(action)) return
    comparing = null
    if (from === 'status') return draw(`slot:${slot}`)
    // Keep the same spare selected. If the last one is now worn, stay at that place in the list.
    const spares = gearFor(host.view().bag, slot)
    if (!spares.some(item => item.id === itemId)) itemId = spares[Math.min(Math.max(before, 0), spares.length - 1)]?.id ?? null
    const name = action.t === 'equip' ? heroOf(host.view(), hero).gear[slot]?.name : null
    host.notify([name && `${heroOf(host.view(), hero).name} now wears ${name}.`, old && `${old.name} is back in Items.`].filter(Boolean).join(' '))
    draw(`target:${hero}`)
  }

  // ---------------------------------------------------------------- adventure and system

  function adventure(view: GameView) {
    const current = view.quests.find(quest => !quest.done && quest.goal)
    const quest = journal === null ? null : view.quests.find(quest => quest.id === journal)
    const mark = (done: boolean, text: string) => h('li', { class: done ? 'is-done' : 'is-current' },
      h('b', { 'aria-label': done ? 'Done' : 'Now' }, done ? '✓' : '→'), h('span', {}, text))
    return split([
      h('div', { class: 'fg-chapter' }, h('span', { class: 'fg-label' }, 'You are in'), h('h2', {}, view.map.name)),
      scroller('journal',
        choice('quest-now', !quest, () => { journal = null; draw() }, [icon('flag'), h('span', {}, 'Current goal')]),
        h('h3', {}, 'Journal'),
        ...view.quests.map(entry => choice(`quest:${entry.id}`, entry === quest, () => { journal = entry.id; draw() },
          [menuIcon('adventure'), h('span', {}, entry.name), h('b', { class: 'fg-count' }, entry.done ? '✓ Done' : 'Now')])),
        !view.quests.length && h('p', { class: 'fg-mut' }, 'Your adventures will be listed here.')),
    ], [
      ...(quest ? [
        h('h3', {}, quest.done ? 'Completed' : 'In progress'), h('h2', {}, quest.name),
        h('p', { class: 'fg-quest' }, quest.description),
        h('ul', { class: 'fg-journal' }, ...quest.past.map(text => mark(true, text)), quest.goal && mark(false, quest.goal)),
      ] : [
        h('h3', {}, 'Current goal'),
        current && h('h2', {}, current.name),
        h('p', { class: 'fg-quest' }, current?.goal ?? 'Tap anywhere to explore'),
      ]),
      h('div', { class: 'fg-end' }, framed(host.readOnly ? 'Back to battle' : 'Back to game', host.close, 'return', { class: 'is-prime' })),
    ])
  }

  function systemPage(view: GameView) {
    if (host.readOnly) {
      return split([h('h3', {}, 'System'), readOnlyNote()], [
        h('h2', {}, 'In battle'), h('p', { class: 'fg-quest' }, 'Save, load and change settings after the battle.'),
        h('div', { class: 'fg-end' }, framed('Back to battle', host.close, 'return', { class: 'is-prime' }))])
    }
    const page = (id: SystemPage, label: string) => choice(`system:${id}`, system === id, () => { system = id; saveNote = ''; draw() }, [h('span', {}, label)])
    const side = [h('h3', {}, 'System'), page('save', 'Save'), page('load', 'Load'), page('settings', 'Settings'),
      plain([icon('home'), h('span', {}, 'Title screen')], host.toTitle, 'title', { class: 'fg-choice' })]
    if (system === 'settings') {
      return split(side, [h('h2', {}, 'Settings'),
        h('div', { class: 'fg-scroll', 'data-scroll': 'settings' }, settingsPanel(host.settings(), host.changeSettings))])
    }
    if (system === 'load') {
      const saved = host.saved()
      return split(side, [h('h2', {}, 'Load game'),
        h('p', { class: 'fg-mut' }, 'Go back to your saved game. Anything since then will be lost.'),
        h('p', { class: 'fg-quest' }, saved.text),
        h('div', { class: 'fg-end' }, framed('Load game', host.load, 'load', { class: 'is-prime', disabled: !saved.ok }))])
    }
    return split(side, [h('h2', {}, 'Save game'),
      h('p', { class: 'fg-mut' }, 'The game also saves by itself when you travel, before battles and after big moments.'),
      h('p', { class: 'fg-status', role: 'status' }, saveNote || (view.canSave ? '' : 'You can save after this moment ends.')),
      h('div', { class: 'fg-end' }, framed('Save now', () => {
        const result = host.save()
        saveNote = result.ok ? `Saved in ${view.map.name}.` : result.message
        draw()
      }, 'save', { class: 'is-prime', disabled: !view.canSave }))])
  }

  // ---------------------------------------------------------------- frame

  function back() {
    if (comparing) {
      const { from, slot, hero } = comparing
      comparing = null
      return draw(from === 'status' ? `slot:${slot}` : `target:${hero}`)
    }
    if (heroId) {
      const key = `hero:${heroId}`
      heroId = null
      return draw(key)
    }
    host.close()
  }

  /** Rebuilds the page. Focus stays on the same control, or moves to `key`. */
  function draw(key?: string) {
    const view = host.view()
    const focused = key ?? (document.activeElement as HTMLElement | null)?.dataset.key
    for (const list of root.querySelectorAll<HTMLElement>('[data-scroll]')) {
      if (scrolls.has(list.dataset.scroll!) || list.scrollTop) scrolls.set(list.dataset.scroll!, list.scrollTop)
    }
    const page = comparing ? compare(view, comparing)
      : tab === 'items' ? items(view) : tab === 'adventure' ? adventure(view) : tab === 'system' ? systemPage(view)
        : heroId ? status(view, heroOf(view, heroId)) : party(view)
    root.replaceChildren(screen('Menu', [
      h('nav', { class: 'fg-tabs', 'aria-label': 'Menu sections' }, ...(Object.keys(tabs) as Tab[]).map(id =>
        plain([menuIcon(id), h('span', {}, tabs[id])], () => open(id), `tab:${id}`, { class: 'fg-tab', 'aria-current': id === tab && 'page' }))),
      coinTotal(view.gold),
      framed([menuIcon('close'), h('span', {}, 'Menu')], host.close, 'close', { class: 'fg-close', 'aria-label': 'Close Menu' }),
    ], page))
    for (const list of root.querySelectorAll<HTMLElement>('[data-scroll]')) {
      list.scrollTop = scrolls.get(list.dataset.scroll!) ?? 0
      const chosen = list.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (!chosen) continue
      // A selection made elsewhere must be in view.
      const above = chosen.getBoundingClientRect().top - list.getBoundingClientRect().top
      const below = chosen.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom
      if (above < 0) list.scrollTop += above
      else if (below > 0) list.scrollTop += below
    }
    const same = focused && root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]:not(:disabled)`)
    ;(same || root.querySelector<HTMLElement>('.fg-tab[aria-current]'))?.focus({ preventScroll: true })
  }

  draw()
  return { root, back, focus: () => root.querySelector<HTMLElement>('.fg-tab[aria-current]')?.focus({ preventScroll: true }) }
}
