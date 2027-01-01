/**
 * Rewrites JSON text to hold a new value while keeping the source of everything
 * that did not change, so a small edit makes a small diff.
 */
export function patchJson(source, value) {
  const text = source.replaceAll('\r\n', '\n')
  const root = scan(text)
  const result = text.slice(0, root.start) + render(text, root, value, 0) + text.slice(root.end)
  if (JSON.stringify(JSON.parse(result)) !== JSON.stringify(value)) throw new Error('The file could not be rewritten safely.')
  return source.includes('\r\n') ? result.replaceAll('\n', '\r\n') : result
}

const isContainer = value => typeof value === 'object' && value !== null
const step = '  '

/** Record where each value sits. JSON.parse has already rejected malformed text. */
function scan(text) {
  const all = JSON.parse(text)
  let at = 0
  const space = () => { while (' \n\r\t'.includes(text[at])) at++ }
  const scalar = /"(?:[^"\\]|\\.)*"|[^\s,\]}]+/y
  const token = () => {
    scalar.lastIndex = at
    const [match] = scalar.exec(text)
    at += match.length
    return match
  }
  const read = value => {
    space()
    const node = { start: at, json: JSON.stringify(value), array: Array.isArray(value), items: null, multiline: false }
    if (isContainer(value)) {
      node.items = []
      at++
      const first = at
      space()
      node.multiline = text.slice(first, at).includes('\n')
      let gap = first
      while (text[at] !== ']' && text[at] !== '}') {
        const lead = text.slice(gap, at)
        let key = node.items.length
        if (!node.array) {
          key = JSON.parse(token())
          space()
          at++ // colon
        }
        node.items.push({ key, lead, node: read(value[key]) })
        space()
        if (text[at] === ',') at++
        gap = at
        space()
      }
      at++
    } else token()
    node.end = at
    return node
  }
  return read(all)
}

/** Match JSON.stringify: skip undefined fields, but keep every array position. */
const entriesOf = value => Array.isArray(value)
  ? Array.from(value, (item, key) => [key, item ?? null])
  : Object.entries(value).filter(([, item]) => item !== undefined)

function render(text, node, value, depth) {
  const json = JSON.stringify(value)
  if (node.json === json) return text.slice(node.start, node.end)
  if (!node.items?.length || !isContainer(value) || Array.isArray(value) !== node.array) return format(value, depth)
  const old = node.items
  const entries = entriesOf(value)
  const match = node.array
    ? pair(old.map(item => item.node.json), entries.map(([, item]) => JSON.stringify(item)))
    : entries.map(([key]) => old.findIndex(item => item.key === key))
  const parts = entries.map(([key, item], i) => {
    const source = old[match[i]]
    const body = source ? render(text, source.node, item, depth + 1) : format(item, depth + 1)
    return node.array ? body : `${JSON.stringify(key)}: ${body}`
  })
  // Neighbours that shared a line still do.
  const leads = match.map((from, i) => i > 0 && from > 0 && match[i - 1] === from - 1 ? old[from].lead : undefined)
  return join(parts, node.array, node.multiline || parts.join(', ').length > 170, depth, node.multiline ? leads : [])
}

/** For each new item, the index of the old one it came from: equal items first, then edits in place. */
function pair(before, after) {
  const common = Array.from({ length: before.length + 1 }, () => new Array(after.length + 1).fill(0))
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      common[i][j] = before[i] === after[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  const match = new Array(after.length)
  for (let i = 0, j = 0; j < after.length;) {
    if (i < before.length && before[i] === after[j]) match[j++] = i++
    else if (i < before.length && common[i + 1][j] >= common[i][j + 1]) i++
    else j++
  }
  for (let j = 0, next = 0; j < after.length; j++) {
    if (match[j] === undefined) {
      const moved = before.indexOf(after[j])
      if (moved >= 0) match[j] = moved
      else if (next < before.length && !match.includes(next)) match[j] = next
    }
    if (match[j] !== undefined) next = match[j] + 1
  }
  return match
}

function join(parts, array, multiline, depth, leads = []) {
  if (!parts.length) return array ? '[]' : '{}'
  if (!multiline && !parts.some(part => part.includes('\n'))) {
    return array ? `[${parts.join(', ')}]` : `{ ${parts.join(', ')} }`
  }
  const indent = '\n' + step.repeat(depth + 1)
  const body = parts.map((part, i) => (leads[i] ?? indent) + part).join(',')
  return `${array ? '[' : '{'}${body}\n${step.repeat(depth)}${array ? ']' : '}'}`
}

/** New values follow the house style: short records on one line, longer structures opened out. */
function format(value, depth) {
  if (!isContainer(value)) return JSON.stringify(value)
  const array = Array.isArray(value)
  const parts = entriesOf(value).map(([key, item]) => {
    const body = format(item, depth + 1)
    return array ? body : `${JSON.stringify(key)}: ${body}`
  })
  const words = array && value.every(item => typeof item === 'string')
  const open = parts.join(', ').length > (words ? 60 : 100) && (array || Object.values(value).some(isContainer))
  return join(parts, array, open, depth)
}
