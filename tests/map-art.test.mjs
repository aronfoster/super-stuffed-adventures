import assert from 'node:assert/strict'
import test from 'node:test'
import { drawSprite, sprite } from '../src/art/lotus/characters.ts'
import { drawActors } from '../src/art/lotus/world.ts'
import { terrain } from '../src/art/lotus/lotusEnvironment.ts'
import { data, maps } from '../src/data/index.ts'
import { Game } from '../src/engine/index.ts'
import { lotusState } from './helpers/lotus.mjs'

// Record the field drawing commands without Phaser or a browser.
function surface() {
  const calls = []
  const record = name => (...args) => calls.push([name, ...args])
  return {
    calls,
    ctx: {
      drawImage: record('drawImage'), save: record('save'), restore: record('restore'),
      translate: record('translate'), scale: record('scale'), rotate: record('rotate'),
    },
  }
}

function walking(asset, heroId) {
  const p = surface()
  const player = { x: 1.5, y: 2, dir: 'right', asset }
  drawActors(p, { player, party: [{ id: heroId }], map: { width: 0, height: 0 }, entities: [] }, 3, 0, { village: 'village', field: 'field' })
  return p.calls
}

test('the walking asset selects the animated bunny independently of the hero ID', () => {
  const expected = surface()
  expected.ctx.save()
  expected.ctx.drawImage('village', 32, 146, 18, 5, 23, 43, 18, 5)
  expected.ctx.restore()
  drawSprite(expected, { field: 'field' }, 'baba', 32, 48, 'right', 3)
  assert.deepEqual(walking('baba', 'someone_else'), expected.calls)
})

test('a different walking asset replaces the bunny even for the original hero ID', () => {
  const calls = walking('npc.villager', 'baba')
  assert.deepEqual(calls.at(-1), ['drawImage', 'field', 32, 96, 32, 32, 16, 16, 32, 32])
  assert.deepEqual(walking('npc.villager', 'other'), calls)
})

test('Baba walks in profile and faces left by mirroring the right-facing frame', () => {
  const p = surface()
  drawSprite(p, { field: 'field' }, 'baba', 10, 16, 'left', 1)
  assert.deepEqual(p.calls, [
    ['save'], ['translate', 10, 15], ['scale', -1, 1],
    ['drawImage', 'field', 64, 0, 32, 32, -16, -32, 32, 32], ['restore'],
  ])
})

test('each diagonal uses the matching side of the placeholder sheet', () => {
  for (const side of ['left', 'right']) {
    const expected = surface()
    drawSprite(expected, { field: 'field' }, 'baba', 10, 16, side, 1)
    for (const dir of [`up-${side}`, `down-${side}`]) {
      const p = surface()
      drawSprite(p, { field: 'field' }, 'baba', 10, 16, dir, 1)
      assert.deepEqual(p.calls, expected.calls)
    }
  }
})

test('repairs and putting down a screen switch frames without moving the feet', () => {
  function pair(a, b) {
    const [sheet, frame, size] = sprite(a)
    const [other, next, height] = sprite(b)
    assert.equal(sheet, other)
    assert.equal(size, height)
    assert.notEqual(frame, next)
  }
  pair('prop.ship_damaged', 'prop.ship_repaired')
  for (const object of ['jungle_gym', 'trampoline', 'swings'])
    pair('prop.' + object + '_broken', 'prop.' + object + '_repaired')
  for (const npc of ['babysitter', 'red', 'lilac', 'cap', 'shopkeeper', 'sailor'])
    pair('npc.' + npc + '_screen', 'npc.' + npc)
})

test('each island map uses in-bounds PNG frames for its terrain and scenery', t => {
  const sheets = { environment: [256, 256], edges: [80, 120], scenery: [128, 128], village: [128, 160], props: [256, 320], decor: [256, 176] }
  const layer = surface()
  const used = new Set()
  globalThis.document = { createElement: () => ({ getContext: () => layer.ctx }) }
  t.after(() => { delete globalThis.document })
  for (const map of Object.values(maps)) {
    layer.calls.length = 0
    const height = map.tiles.length, width = map.tiles[0].length
    terrain({ ...map, height, width }, sheets)
    let groundTiles = 0
    for (const [op, sheet, x, y, w, h] of layer.calls) {
      if (op !== 'drawImage') continue
      used.add(sheet)
      if (sheet === sheets.environment) groundTiles++
      assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= sheet[0] && y + h <= sheet[1], map.name)
    }
    assert.ok(groundTiles >= width * height, map.name)
  }
  for (const name of ['environment', 'edges', 'scenery', 'village']) assert.ok(used.has(sheets[name]), name)
})

test('story flags change the crew, islanders, equipment and ship independently', () => {
  function view(map, flags, who) {
    const state = lotusState()
    state.at.map = map
    state.flags = flags
    if (who) state.queue = [{ t: 'say', who, text: 'Hello!' }]
    const { entities, say } = new Game(data, { state }).view()
    return {
      field: Object.fromEntries(entities.map(e => [e.id, e.asset])),
      portrait: say?.portrait,
    }
  }
  const village = view('lotus_village', [])
  assert.equal(village.field.npc_beebee, 'beebee_screen')
  const broken = view('sunlit_meadow', [])
  assert.equal(broken.field.chest_legos, 'chest.bricks')
  assert.equal(broken.field.npc_green_dragon, 'green_dragon_screen')
  assert.equal(broken.field.jungle_gym, 'prop.jungle_gym_broken')
  const partial = view('sunlit_meadow', ['bee_rescued', 'gym_fixed'])
  assert.equal(partial.field.npc_beebee_meadow, 'beebee')
  assert.equal(partial.field.gym_ready, 'prop.jungle_gym_repaired')
  assert.equal(partial.field.swings, 'prop.swings_broken')
  assert.equal(partial.field.trampoline, 'prop.trampoline_broken')

  const before = view('teahouse_interior', [], 'nori')
  const after = view('teahouse_interior', ['lotus_defeated'], 'nori')
  assert.equal(before.field.npc_nori, before.portrait)
  assert.equal(after.field.npc_nori, after.portrait)
  assert.notDeepEqual(sprite(before.portrait), sprite(after.portrait))
  assert.equal(after.field.prop_lotus_bowl, 'prop.tablet_off')
  const boat = flags => sprite(view('harbor_cove', flags).field.prop_boat)
  assert.deepEqual(boat(['lotus_defeated']), sprite('prop.ship_damaged'))
  assert.deepEqual(boat(['lotus_defeated', 'sailed_home']), sprite('prop.ship_repaired'))
})
