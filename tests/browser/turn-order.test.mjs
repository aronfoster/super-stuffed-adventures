import assert from 'node:assert/strict'
import test from 'node:test'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

const baba = 'Baba Bunny'
const hopper = 'Clover Hopper'
const puff = 'Petal Puff'
const opening = [baba, hopper, puff, baba, hopper, puff]

// Capture the strip with each live message and HP change, before the summary
// can replace them. Identify the upcoming pictures by the idle fighters.
function watchTurns(battle) {
  const all = selector => [...battle.querySelectorAll(selector)]
  const sprites = new Map(all('.figure').map(figure =>
    [figure.querySelector('.sprite').src, figure.querySelector('strong').textContent]))
  const frames = []
  const observer = new MutationObserver(() => {
    const message = battle.querySelector('.battle-message')
    const phase = battle.querySelector('.victory') ? 'victory'
      : battle.querySelector('[role=dialog]') ? 'results'
      : battle.querySelector('.command:enabled') ? 'commands'
      : battle.querySelector('.commands.is-waiting') ? message.innerText : null
    if (!phase) return // choosing a target
    frames.push({
      phase,
      now: all('.turn-label:not(.quiet)').filter(label => label.checkVisibility()).map(label => label.innerText),
      current: all('.turn[aria-current]').map(turn => [turn.getAttribute('aria-current'), turn.innerText]),
      pictures: all('.turn-picture').filter(img => img.checkVisibility()).map(img => sprites.get(img.src)),
      highlight: all('.figure.is-turn strong').map(name => name.textContent),
    })
  })
  for (const node of all('.battle-message, .figure .meter-hp .meter-value, .battle-layer')) {
    observer.observe(node, { childList: true })
  }
  return frames
}

function turn(phase, ...pictures) {
  const now = pictures.length ? [`Now: ${pictures[0]}`] : []
  return { phase, now, current: now.map(label => ['step', label]), pictures, highlight: pictures.slice(0, 1) }
}

async function meadow(t, options, viewport) {
  const save = lotusGame({ encounter: 'wild_meadow_duo', ...options }).save()
  const page = await openGame(t, { save, viewport })
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  await button('Ready').tap()
  await button('Attack').waitFor()
  const frames = await page.locator('.battle').evaluateHandle(watchTurns)
  return { page, button, frames }
}

test('turns skip a knocked-out foe at impact and clear before victory and results', async t => {
  const { page, button, frames } = await meadow(t, { level: 4, gear: { tool: 'sunbeam_bell_staff' } })
  for (const name of [hopper, puff]) {
    await button('Attack').tap()
    await page.locator('.figure-enemy', { hasText: name }).tap()
  }
  await page.getByRole('dialog', { name: 'Battle results' }).waitFor()
  const reply = turn('Petal Puff attacked Baba Bunny.', puff, baba, puff)
  assert.deepEqual(await frames.jsonValue(), [
    turn('Baba Bunny attacked Clover Hopper.', ...opening),
    turn('Baba Bunny attacked Clover Hopper.', baba, puff, baba, puff),
    reply, reply,
    turn('commands', baba, puff, baba, puff),
    turn('Baba Bunny attacked Petal Puff.', baba, puff, baba, puff),
    turn('Baba Bunny attacked Petal Puff.', baba),
    turn('victory'),
    turn('results'),
  ])
})

test('automatic revival keeps the attacking foe’s turn and Continue restarts the battle', async t => {
  const { page, button, frames } = await meadow(t, { level: 2, hp: 1, item: 'home_bell' }, { width: 800, height: 1280 })
  const hp = page.locator('.battle-status .meter-hp .meter-value')
  const initial = await hp.innerText()
  await button('Defend').tap()
  await button('Attack').waitFor()
  const attack = 'Clover Hopper attacked Baba Bunny.'
  const revive = 'Second-Wind Bell helped Baba Bunny back up!'
  const reply = turn('Petal Puff attacked Baba Bunny.', puff, baba, hopper, puff)
  assert.deepEqual(await frames.jsonValue(), [
    turn('Baba Bunny is ready to block.', ...opening),
    turn(attack, hopper, puff, baba, hopper, puff),
    turn(attack, hopper),
    turn(revive, hopper),
    turn(revive, hopper, puff, baba, hopper, puff),
    reply, reply,
    turn('commands', ...opening),
  ])
  assert.notEqual(await hp.innerText(), initial)
  await page.reload()
  await button(/^Continue/).tap()
  await button('Ready').waitFor()
  assert.equal(await hp.innerText(), initial)
})
