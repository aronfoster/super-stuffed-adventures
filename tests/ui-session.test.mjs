import assert from 'node:assert/strict'
import test from 'node:test'
import { follow, Session } from '../src/ui/session.ts'
import { createStore, emptyBaseline } from '../src/ui/storage.ts'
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
  const session = new Session(game, store, emptyBaseline(), result => autosaves.push(result))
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

test('a progress save conflict stops this walk but Keep playing allows the next one', async () => {
  const reward = { events: [{ t: 'autosave', reason: 'progress' }] }
  const { session, renderer, actions, saves } = setup({ 2: reward, 3: reward },
    () => ({ ok: false, conflict: true, message: 'changed' }))
  await follow(session, renderer, { steps, interact: 'nori' })
  assert.deepEqual(kinds(actions), ['step', 'step'])
  assert.equal(session.savingStopped, true)
  await follow(session, renderer, { steps: steps.slice(2), interact: 'nori' })
  assert.deepEqual(kinds(actions), ['step', 'step', 'step', 'interact'])
  assert.equal(saves.length, 1)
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
  assert.equal(session.savingStopped, false)
  session.save()
  assert.equal(saves.length, 2)
})

test('manual and automatic saves share the last successful write and stop after a conflict', () => {
  const slots = new Map([['save', ' 1 ']])
  const store = createStore(() => ({
    getItem: key => slots.get(key) ?? null,
    setItem: (key, value) => slots.set(key, value),
  }), { save: 'save', settings: 'settings' })
  const { baseline } = store.load(JSON.parse)
  const travel = { events: [{ t: 'autosave', reason: 'travel' }] }
  const { session: { game } } = setup({ 1: travel, 2: travel, 3: travel })
  const results = []
  const session = new Session(game, store, baseline, result => results.push(result))
  assert.equal(session.save().ok, true)
  const manual = slots.get('save')
  assert.equal(slots.get('save.backup'), ' 1 ')
  session.send({ t: 'next' })
  assert.deepEqual(results, [{ ok: true }])
  assert.equal(slots.get('save.backup'), manual)
  const own = slots.get('save')
  assert.equal(JSON.parse(own).state.n, 1)
  slots.set('save', '2')
  session.send({ t: 'next' })
  assert.equal(results[1].conflict, true)
  assert.equal(session.savingStopped, true)
  assert.equal(slots.get('save'), '2')
  assert.equal(slots.get('save.backup'), manual)
  // Even if the pair reverts, Keep playing must never resume writes from this session.
  slots.set('save', own)
  session.send({ t: 'next' })
  assert.equal(results.length, 2)
  assert.equal(session.save().conflict, true)
  assert.equal(slots.get('save'), own)
  assert.equal(slots.get('save.backup'), manual)
})

test('a manual conflict prevents even the pre-battle autosave from writing again', () => {
  const { session, saves, autosaves } = setup({
    1: { mode: 'battle', events: [{ t: 'autosave', reason: 'battle' }] },
  }, () => ({ ok: false, conflict: true, message: 'changed' }))
  assert.equal(session.save().conflict, true)
  session.send({ t: 'step', to: steps[0] })
  assert.equal(session.view().mode, 'battle')
  assert.equal(saves.length, 1)
  assert.deepEqual(autosaves, [])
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
