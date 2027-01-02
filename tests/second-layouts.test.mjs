import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { decorArt, kits, SHEETS } from '../src/art/lotus/kits.ts'
import { terrain } from '../src/art/lotus/lotusEnvironment.ts'
import { data } from '../src/data/index.ts'
import { checkData } from '../src/engine/check.ts'
import { canStep, walkable } from '../src/engine/rules.ts'

const secondLayouts = JSON.parse(readFileSync('tests/fixtures/second-layouts.json', 'utf8'))

const pngSize = name => {
  const file = readFileSync(`assets/files/lotus-${name}.png`)
  return [file.readUInt32BE(16), file.readUInt32BE(20)]
}

function minimalWorld(maps) {
  return {
    version: 1,
    title: 'Second Layouts Fixture',
    start: { at: { map: 'beach_second', x: 13, y: 1, dir: 'down' }, party: ['hero'], gold: 0 },
    levels: [0],
    characters: { hero: { name: 'Hero' } },
    heroes: {
      hero: {
        asset: 'baba',
        base: { hp: 20, mp: 10, attack: 5, defense: 3, speed: 4 },
        growth: { hp: 2, mp: 1, attack: 1, defense: 1, speed: 1 },
        skills: [],
      },
    },
    skills: {},
    slots: { tool: 'Tool' },
    items: {},
    enemies: {},
    encounters: {},
    shops: {},
    quests: {},
    scenes: {},
    maps,
  }
}

function reachableFrom(map, start) {
  const state = { flags: [], opened: [], quests: {}, bag: {}, gold: 0 }
  assert.ok(walkable(map, state, start.x, start.y), `${map.name}: arrival (${start.x},${start.y}) is walkable`)
  const seen = new Set([`${start.x},${start.y}`])
  const queue = [start]
  for (const from of queue) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = from.x + dx
        const ny = from.y + dy
        const key = `${nx},${ny}`
        if (seen.has(key)) continue
        if (!canStep(map, state, from, nx, ny)) continue
        seen.add(key)
        queue.push({ x: nx, y: ny })
      }
    }
  }
  return seen
}

test('second layouts cover all five general kits and stay strictly test-only', () => {
  const ids = Object.keys(secondLayouts)
  assert.equal(ids.length, 5)
  assert.deepEqual(
    Object.values(secondLayouts).map(m => m.tileset).sort(),
    Object.keys(kits).sort(),
    'one second layout per general tileset kit',
  )
  for (const id of ids) {
    assert.ok(!Object.hasOwn(data.maps, id), `${id} must not be shipped in src/data/maps.json`)
  }
  // Shipped indoor map has no terrain rug left; second layouts also avoid tile.rug
  assert.ok(!Object.values(data.maps.teahouse_interior.legend).some(t => t.asset === 'tile.rug'))
  for (const [id, map] of Object.entries(secondLayouts)) {
    assert.ok(!Object.values(map.legend).some(t => t.asset === 'tile.rug'), `${id} uses decor rather than tile.rug`)
  }
})

test('second layouts pass engine checkData and all decoration contracts', () => {
  const world = minimalWorld(secondLayouts)
  assert.deepEqual(checkData(world), [])

  for (const [id, map] of Object.entries(secondLayouts)) {
    assert.ok(Array.isArray(map.decor) && map.decor.length > 0, `${id} has explicit decorations`)
    for (const d of map.decor) {
      const art = decorArt[d.asset]
      assert.ok(art, `${id} ${d.id}: known decoration ${d.asset}`)
      assert.ok(d.w === art.tiles[0] || art.resize, `${id} ${d.id}: valid width`)
      assert.ok(d.h === art.tiles[1] || art.resize === 'both', `${id} ${d.id}: valid height`)
      if (art.flat) continue
      for (let x = d.x; x < d.x + d.w; x++) {
        const tile = map.legend[map.tiles[d.y + d.h - 1][x]]
        if (!art.open?.includes(x - d.x)) {
          assert.ok(tile.solid || tile.asset === 'tile.door', `${id} ${d.id} needs solid base at (${x},${d.y + d.h - 1})`)
        }
      }
      if (d.asset === 'decor.arch') {
        for (let y = d.y; y < d.y + d.h - 1; y++) {
          for (let x = d.x; x < d.x + d.w; x++) {
            assert.ok(map.legend[map.tiles[y][x]].solid, `${id} ${d.id} needs solid lintel cell at (${x},${y})`)
          }
        }
      }
    }
  }
})

test('second layouts draw cleanly with in-bounds PNG frames and borders', t => {
  const sizes = Object.fromEntries(SHEETS.map(name => [name, pngSize(name)]))
  const sheets = Object.fromEntries(SHEETS.map(name => [name, name]))
  const calls = []
  const ignore = () => {}
  const ctx = {
    drawImage: (...args) => calls.push(args),
    save: ignore, restore: ignore, translate: ignore, rotate: ignore,
  }
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) }
  t.after(() => { delete globalThis.document })

  for (const [id, map] of Object.entries(secondLayouts)) {
    calls.length = 0
    const width = map.tiles[0].length
    const height = map.tiles.length
    terrain({ ...map, indoor: !!map.indoor, width, height }, sheets)

    let groundDraws = 0
    let borderDraws = 0
    let decorDraws = 0
    for (const [sheet, u, v, w, h] of calls) {
      const [pngW, pngH] = sizes[sheet]
      assert.ok(u >= 0 && v >= 0 && w > 0 && h > 0 && u + w <= pngW && v + h <= pngH,
        `${id}: ${sheet} rect [${u},${v},${w},${h}] out of bounds (${pngW}x${pngH})`)
      if (sheet === 'environment') groundDraws++
      if (sheet === 'edges') borderDraws++
      if (sheet === 'decor' || sheet === 'village' || sheet === 'props') decorDraws++
    }
    assert.ok(groundDraws >= width * height, `${id}: drew ground tiles`)
    assert.ok(borderDraws > 0, `${id}: drew smart borders`)
    assert.ok(decorDraws >= map.decor.length, `${id}: drew decorations`)
  }
})

test('every second layout is walkable from every arrival to every exit', () => {
  // Collect all arrival points (start + every travel destination targeting each room)
  const arrivals = new Map(Object.keys(secondLayouts).map(id => [id, []]))
  arrivals.get('beach_second').push({ x: 13, y: 1 })
  for (const map of Object.values(secondLayouts)) {
    for (const ent of map.entities) {
      for (const branch of ent.touch ?? []) {
        for (const step of branch.steps) {
          if (step.t === 'travel') arrivals.get(step.to.map).push({ x: step.to.x, y: step.to.y })
        }
      }
    }
  }

  for (const [id, map] of Object.entries(secondLayouts)) {
    const starts = arrivals.get(id)
    assert.ok(starts.length > 0, `${id} has at least one arrival`)
    const exits = map.entities.filter(e => e.touch)
    assert.ok(exits.length > 0, `${id} has at least one exit`)
    for (const start of starts) {
      const seen = reachableFrom(map, start)
      for (const exit of exits) {
        const w = exit.w ?? 1
        const h = exit.h ?? 1
        let reached = false
        for (let y = exit.y; y < exit.y + h; y++) {
          for (let x = exit.x; x < exit.x + w; x++) {
            if (seen.has(`${x},${y}`)) reached = true
          }
        }
        assert.ok(reached, `${id}: exit ${exit.id} reachable from arrival (${start.x},${start.y})`)
      }
    }
  }
})

test('interior second layout reuses Boathouse parts with a distinct floor plan', () => {
  const boathouse = data.maps.teahouse_interior
  const loft = secondLayouts.interior_second
  assert.equal(loft.indoor, true)
  assert.equal(loft.tileset, 'interior')
  assert.notDeepEqual(
    [loft.tiles[0].length, loft.tiles.length],
    [boathouse.tiles[0].length, boathouse.tiles.length],
    'distinct room dimensions',
  )
  assert.notDeepEqual(loft.tiles, boathouse.tiles, 'distinct floor plan')

  const loftAssets = new Set(loft.decor.map(d => d.asset))
  for (const asset of [
    'decor.rug', 'decor.workbench', 'decor.workshop_banner',
    'decor.porthole', 'decor.lantern', 'decor.pillar',
  ]) {
    assert.ok(loftAssets.has(asset), `interior_second reuses ${asset}`)
  }
})
