// Icons for the Fine gold screens, always shown beside a word. Drawn on a 24-pixel grid.
// The artwork comes from docs/SSA-Fine-Gold.html. See ASSETS.md for its terms.
import type { ItemView } from '../engine/types.ts'
import type { GameArt } from '../map/index.ts'
import { picture } from './dom.ts'
import { icon } from './icons.ts'

type Layer = readonly [fill: string, path: string]
const art = {
  back: [
    ['currentColor', 'M2 12L12 2V9H22V15H12V22Z'],
  ],
  party: [
    ['currentColor', 'M10 2H14V4H16V9H8V4H10Z M6 13H8V11H16V13H18V22H6Z M0 7H5V12H0Z M0 14H4V20H0Z M19 7H24V12H19Z M20 14H24V20H20Z'],
  ],
  hp: [
    ['#f96d85', 'M2 5H4V3H10V5H14V3H20V5H22V12L12 22L2 12Z'],
    ['#ffbcc5', 'M5 6H9V8H7V10H5Z'],
  ],
  mp: [
    ['#579eff', 'M12 0L21 13V18L17 22H7L3 18V13Z'],
    ['#b5e5ff', 'M11 6L8 14V18H6V13Z'],
  ],
  attack: [
    ['#ffae77', 'M0 9L7 8L6 0L12 6L17 1L16 9L24 7L18 14L23 18L15 17L13 24L9 17L1 22L6 14Z'],
    ['#fff0b5', 'M0 2L15 13L10 15Z'],
  ],
  magic: [
    ['#c79bff', 'M12 0L15 9L24 12L15 15L12 24L9 15L0 12L9 9Z'],
    ['#fff1ff', 'M12 5L14 12L12 19L10 12Z M19 0H21V2H23V4H21V6H19V4H17V2H19Z'],
  ],
  defense: [
    ['#7fe3cb', 'M2 4L12 1L22 4V12L19 17L12 23L5 17L2 12Z'],
    ['#19979e', 'M12 4L19 6V12L16 16L12 20Z'],
  ],
  speed: [
    ['#ffd274', 'M12 1H21L14 10H20L5 24L9 14H3Z'],
  ],
  coin: [
    ['#a75c1b', 'M7 1H17V3H20V6H22V17H20V20H17V23H7V21H4V18H2V6H4V3H7Z'],
    ['#ffcf52', 'M7 1H17V3H20V6H22V15H20V18H17V20H7V18H4V15H2V6H4V3H7Z'],
    ['#fff5ac', 'M7 1H17V3H8V5H5V9H2V6H4V3H7Z'],
    ['#c07a1a', 'M9 4H15V6H18V15H15V17H9V15H6V6H9Z'],
    ['#ffe68b', 'M11 6H14V15H11V9H9V8H11Z'],
  ],
  empty: [
    ['currentColor', 'M2 3H10V5H4V10H2Z M14 3H22V10H20V5H14Z M2 14H4V19H10V21H2Z M20 14H22V21H14V19H20Z'],
  ],
  items: [
    ['#ebb76c', 'M8 2H16L14 7L18 9L22 15V20L18 22H6L2 20V15L6 9L10 7Z'],
    ['#945633', 'M8 6H16V9H8Z M9 12H15V14H9Z M9 16H15V18H9Z'],
  ],
  adventure: [
    ['#ffe7a7', 'M1 5L8 2L16 5L23 2V19L16 22L8 19L1 22Z'],
    ['#c49258', 'M8 2L16 5V22L8 19Z'],
    ['#984532', 'M6 10L9 7L11 9L8 12L11 15L9 17L6 14L3 17L1 15L4 12L1 9L3 7Z'],
  ],
  system: [
    ['#b3cde9', 'M9 1H15V4L18 5L20 4L23 9L20 11V14L23 16L20 21L17 19L15 20V23H9V20L6 19L4 21L1 16L4 14V11L1 9L4 4L6 5L9 4Z'],
    ['#193264', 'M9 8H15V10H17V14H15V16H9V14H7V10H9Z'],
  ],
  close: [
    ['currentColor', 'M3 6L6 3L12 9L18 3L21 6L15 12L21 18L18 21L12 15L6 21L3 18L9 12Z'],
  ],
  potion: [
    ['#f1dcc7', 'M8 1H16V5H15V8L21 13V20L18 23H6L3 20V13L9 8V5H8Z'],
    ['#e35168', 'M5 14H19V19L17 21H7L5 19Z'],
  ],
  ether: [
    ['#daefff', 'M8 1H16V5H15V8L21 13V20L18 23H6L3 20V13L9 8V5H8Z'],
    ['#427adb', 'M5 14H19V19L17 21H7L5 19Z'],
  ],
} as const satisfies Record<string, readonly Layer[]>
export type MenuIcon = keyof typeof art

const SVG = 'http://www.w3.org/2000/svg'

export function menuIcon(name: MenuIcon): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', 'icon fg-icon')
  svg.setAttribute('aria-hidden', 'true')
  for (const [fill, d] of art[name]) {
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('fill', fill)
    path.setAttribute('d', d)
    svg.append(path)
  }
  return svg
}

/** The game's own picture when it has one. */
export function itemIcon(art: GameArt, item: ItemView): Node {
  const own = item.asset && art.getItemIcon?.(item.asset)
  if (own) return picture(own, 'icon fg-icon')
  if (item.kind === 'supply') return menuIcon(item.use?.mp && !item.use.hp ? 'ether' : 'potion')
  return icon(item.kind === 'gear' ? 'star' : 'gift')
}
