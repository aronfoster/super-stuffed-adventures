import assert from 'node:assert/strict'
import test from 'node:test'
import { follow, Session } from '../src/ui/session.ts'
import { bonusText, readingTime, spriteScale, targetChoices } from '../src/ui/view-model.ts'

/** Records actions. `replies` maps a step count to the events and mode that step causes. */
function setup(replies = {}, save = () => ({ ok: true })) {
  const actions = []
  const saves = []
  const autosaves = []
  let mode = 'explore'
  const game = {
    view: () => ({ mode }),
    dispatch(action) {
      actions.push(action)
      const reply = replies[actions.length] ?? {}
      mode = reply.mode ?? mode
      return reply.events ?? []
    },
    route: () => null,
    save: () => ({ format: 'ssa-save', version: 1, savedAt: '', state: { n: actions.length } }),
  }
  const store = { save(text) { saves.push(JSON.parse(text)); return save() } }
  const session = new Session(game, store, () => true, result => autosaves.push(result))
  const renderer = {
    async walk(path, onStep) {
      for (const [index, tile] of path.entries()) if (onStep(tile, index) === false) return tile
      return path.at(-1)
    },
  }
  return { session, renderer, actions, saves, autosaves }
}
const steps = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }]
const kinds = actions => actions.map(action => action.t)

test('a finished walk reports every tile, then interacts', async () => {
  const { session, renderer, actions } = setup()
  await follow(session, renderer, { steps, interact: 'nori' })
  assert.deepEqual(kinds(actions), ['step', 'step', 'step', 'interact'])
  assert.deepEqual(actions[1].to, { x: 2, y: 0 })
})

test('standing beside someone interacts without walking', async () => {
  const { session, renderer, actions } = setup()
  await follow(session, renderer, { steps: [], interact: 'nori' })
  assert.deepEqual(actions, [{ t: 'interact', id: 'nori' }])
})

test('battles, exits and blocked tiles stop the walk before the interaction', async () => {
  for (const reply of [
    { mode: 'battle' },
    { events: [{ t: 'travelled', to: { map: 'b', x: 0, y: 0 } }] },
    { events: [{ t: 'rejected', reason: 'That way is blocked.' }] },
  ]) {
    const { session, renderer, actions } = setup({ 2: reply })
    await follow(session, renderer, { steps, interact: 'nori' })
    assert.deepEqual(kinds(actions), ['step', 'step'])
  }
})

test('a new tap interrupts after the current tile', async () => {
  const { session, renderer, actions } = setup()
  await follow(session, renderer, { steps, interact: 'nori' }, () => actions.length === 1)
  assert.deepEqual(kinds(actions), ['step'])
})

test('autosave events write the engine save once and report failures', () => {
  const autosave = { t: 'autosave', reason: 'travel' }
  const { session, saves, autosaves } = setup({ 2: { events: [autosave, autosave] } }, () => ({ ok: false, message: 'full' }))
  session.send({ t: 'next' })
  assert.equal(saves.length, 0)
  session.send({ t: 'next' })
  assert.equal(saves.length, 1)
  assert.equal(saves[0].state.n, 2)
  assert.deepEqual(autosaves, [{ ok: false, message: 'full' }])
})

test('targets follow the skill and skip anyone knocked out', () => {
  const fighters = [
    { id: 'baba', side: 'hero', ko: false }, { id: 'crab#1', side: 'enemy', ko: true }, { id: 'crab#2', side: 'enemy', ko: false },
  ]
  assert.deepEqual(targetChoices('enemy', fighters), ['crab#2'])
  assert.deepEqual(targetChoices('ally', fighters), ['baba'])
  assert.equal(targetChoices('enemies', fighters), null)
  assert.equal(targetChoices('self', fighters), null)
})

test('bonuses, reading time and sprite sizes', () => {
  assert.equal(bonusText({ attack: 3, speed: -1, hp: 0 }), 'Attack +3, Speed −1')
  assert.ok(readingTime('A long line about lotus flowers.') > readingTime('Hop!'))
  assert.equal(spriteScale({ width: 700, height: 330 }, { width: 200, height: 96 }), 3)
  assert.equal(spriteScale({ width: 50, height: 50 }, { width: 200, height: 96 }), 1)
})
