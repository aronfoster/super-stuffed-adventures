// Gem, Ribbon and Sea Glass icons for the menu preview. The artwork comes from docs/SSA-Fine-Gold.html.
// See ASSETS.md for its terms. The game itself doesn't load this file.
const path = (fill, d) => `<path fill="${fill}" d="${d}"/>`
const colors = {
  honey: ['#ffeb9a', '#d4871a'],
  spark: ['#ffdf8e', '#d97015'],
  frost: ['#befaff', '#4295cc'],
  jet: ['#c9d0fc', '#68538c'],
  rose: ['#ffcee6', '#c84b79'],
  ember: ['#ffd6a6', '#d44520'],
  dawn: ['#fffcac', '#e7a239'],
  cloud: ['#bcddff', '#627ec2'],
  snow: ['#d8f8ff', '#64acc8'],
  lake: ['#81faff', '#1f6fba'],
  tide: ['#7ee7ff', '#3574ee'],
  fire: ['#ffcb8c', '#e13e49'],
  mist: ['#dfbeff', '#8859ea'],
  star: ['#e0abff', '#a353d2'],
  wind: ['#95fcdf', '#18bc98'],
  moss: ['#b9fc80', '#408544'],
}

const gem = (light, dark) => path(dark, 'M1 8L6 2H18L23 8L12 23Z') + path(light, 'M1 8L6 2H18L23 8H16L12 22L7 8Z')
  + path(dark, 'M7 8L12 2L16 8Z') + path('#fff8da', 'M3 7L7 3H10L7 7Z M8 9H11L11 16Z')
const ribbon = (light, dark) => path(dark, 'M9 11L4 23L9 20L12 23L13 13L17 23L19 19H23L15 10Z M1 3L12 9L23 3V17L12 12L1 17Z')
  + path(light, 'M1 3L10 8V11L4 8V15L1 17Z M14 8L23 3V17L20 15V8L14 11Z') + path('#ffdb69', 'M9 7H15V14H9Z')
const glass = path('#48b6ac', 'M2 16L8 3L17 1L22 12L17 21L6 23Z')
  + path('#97efce', 'M2 16L8 3L17 1L16 10L8 18Z')
  + path('#e0ffe4', 'M6 12L9 5L15 3L13 6L10 7L8 12Z')

/** `asset` is "gem.tide", "ribbon.star" or "glass". */
export function itemIcon(asset) {
  const [shape, color] = asset.split('.')
  const body = shape === 'glass' ? glass : shape === 'gem' ? gem(...colors[color]) : ribbon(...colors[color])
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`)}`
}
