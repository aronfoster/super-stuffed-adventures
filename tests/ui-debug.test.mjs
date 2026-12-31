import assert from 'node:assert/strict'
import test from 'node:test'
import { debug, describeAction, describeBeat, heroVitals } from '../src/ui/debug.ts'
import { Session } from '../src/ui/session.ts'
import { emptyBaseline } from '../src/ui/storage.ts'

const baba = (hp, mp) => ({ id: 'baba', side: 'hero', hp, mp, name: 'Baba Bunny' })
const field = (hp, mp, mode = 'explore') => ({ mode, party: [baba(hp, mp)], battle: null })

/** Runs with a chosen address ending and returns what reached the console. */
function capture(t, hash, run) {
  const lines = []
  t.mock.method(console, 'debug', (...parts) => lines.push(parts))
  const old = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { value: { hash }, configurable: true })
  try { run() } finally {
    if (old) Object.defineProperty(globalThis, 'location', old)
    else delete globalThis.location
  }
  return lines
}

test('only #debug turns lines on, and nothing is worked out otherwise', t => {
  for (const hash of ['', '#', '#debug=1', '#Debug', '#debugging']) {
    assert.deepEqual(capture(t, hash, () => debug('beat', () => assert.fail('worked out'))), [], hash)
  }
  assert.deepEqual(capture(t, '#debug', () => debug('beat', () => ({ mp: 8 }))), [['[ssa] beat {"mp":8}']])
})

test('a session reports a used item with health and magic before and after', t => {
  const run = () => {
    let views = 0
    let hero = field(1, 2)
    const game = { view: () => { views++; return hero }, dispatch: () => { hero = field(37, 8); return [] } }
    new Session(game, {}, emptyBaseline(), () => {}).send({ t: 'useItem', item: 'sun_berry_tart', hero: 'baba' })
    return views
  }
  let views
  assert.deepEqual(capture(t, '', () => { views = run() }), [])
  assert.equal(views, 0)
  assert.deepEqual(capture(t, '#debug', run), [[
    '[ssa] action {"action":{"t":"useItem","item":"sun_berry_tart","hero":"baba"},"mode":["explore","explore"],'
    + '"before":{"baba":{"hp":1,"mp":2}},"after":{"baba":{"hp":37,"mp":8}}}',
  ]])
})

test('quiet steps are skipped, but refusals and mode changes are kept', () => {
  const step = { t: 'step', to: { x: 1, y: 0 } }
  assert.equal(describeAction(step, field(9, 9), field(9, 9), []), null)
  assert.deepEqual(describeAction(step, field(9, 9), field(9, 9, 'say'), []).mode, ['explore', 'say'])
  assert.equal(describeAction(step, field(9, 9), field(9, 9), [{ t: 'rejected', reason: 'That way is blocked.' }]).rejected, 'That way is blocked.')
})

test('battles report the live fighter until the results settle into the party', () => {
  const view = { mode: 'battle', party: [baba(38, 16)], battle: { fighters: [baba(20, 4), { id: 'crab', side: 'enemy', hp: 5, mp: 5 }] } }
  assert.deepEqual(heroVitals(view), { baba: { hp: 20, mp: 4 } })
  assert.deepEqual(heroVitals({ ...view, mode: 'results' }), { baba: { hp: 38, mp: 16 } })
})

test('beats leave out their sentence', () => {
  const beat = { actor: 'baba', kind: 'defend', text: 'Baba Bunny is ready to block.', actorMp: 4, hits: [] }
  assert.deepEqual(describeBeat(beat, { baba: { hp: '9/38', mp: '4/16' } }),
    { actor: 'baba', kind: 'defend', id: undefined, actorMp: 4, hits: [], shown: { baba: { hp: '9/38', mp: '4/16' } } })
})
