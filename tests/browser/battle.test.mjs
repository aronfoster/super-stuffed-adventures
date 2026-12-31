import assert from 'node:assert/strict'
import test from 'node:test'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

// Read the visible numbers and convert actual bar widths back to points.
// Reduced motion makes the final geometry available on the same frame as the text.
function readHud(hud, watchHits) {
  function meter(kind, max) {
    const root = hud.querySelector(`.meter-${kind}`)
    const value = root.querySelector('.meter-value')
    const track = root.querySelector('.meter-track')
    const fill = root.querySelector('.meter-fill')
    const visible = element => element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    if (!visible(value) || !visible(fill) || !fill.getBoundingClientRect().height) return null
    const style = getComputedStyle(track)
    const width = track.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    const points = max * fill.getBoundingClientRect().width / width
    return { text: value.innerText, points: Number(points.toFixed(1)) }
  }
  const read = () => ({ hp: meter('hp', 38), mp: meter('mp', 16) })
  if (!watchHits) return read()

  // Each hit updates a fighter's HP plate. Sample the separate HUD in the
  // same DOM update, before the command menu can redraw over a stale meter.
  const battle = hud.closest('.battle')
  const hits = []
  const observer = new MutationObserver(() => {
    if (battle.querySelector('.commands.is-waiting')) hits.push(read())
  })
  for (const value of battle.querySelectorAll('.figure .meter-hp .meter-value')) {
    observer.observe(value, { childList: true })
  }
  return hits
}

const expected = (hp, mp) => ({
  hp: { text: `${hp}/38`, points: hp },
  mp: { text: `${mp}/16`, points: mp },
})

async function practice(t, hp, mp, viewport) {
  const save = lotusGame({ encounter: 'practice_sparring', hp, mp, bag: { sun_berry_tart: 1 } }).save()
  const page = await openGame(t, { save, viewport })
  const button = name => page.getByRole('button', { name, exact: true })
  const hud = page.locator('.battle-status')
  async function atCommands(hp, mp) {
    await page.locator('.commands .command:enabled').first().waitFor()
    assert.deepEqual(await hud.evaluate(readHud), expected(hp, mp))
  }

  await button(/^Continue/).tap()
  await button('Ready').tap()
  await atCommands(hp, mp)
  const hits = await hud.evaluateHandle(readHud, true)
  return { page, button, hud, hits, atCommands }
}

test('Sun-Berry Tart and Cozy Breath update both meters through the enemy turn and return to the map', async t => {
  const { page, button, hud, hits, atCommands } = await practice(t, 1, 2)
  await button('Items').tap()
  await button(/^Sun-Berry Tart/).tap()
  await atCommands(32, 8)

  // A targeted skill costs nothing until the player commits to a target.
  await button('Skills').tap()
  await button(/^Ear Thump/).tap()
  await page.locator('.figure-enemy:enabled').waitFor()
  assert.deepEqual(await hud.evaluate(readHud), expected(32, 8))
  await button('Back').tap()
  await button('Back').tap()
  await atCommands(32, 8)

  await button('Skills').tap()
  await button(/^Cozy Breath/).tap()
  await atCommands(33, 4)
  assert.deepEqual(await hits.jsonValue(), [
    expected(37, 8), expected(32, 8), // Tart, then Petal Puff
    expected(38, 4), expected(33, 4), // Cozy Breath caps HP, then Petal Puff
  ])

  for (let i = 0; i < 2; i++) {
    await button('Attack').tap()
    await page.locator('.figure-enemy').tap()
  }
  await button('Next').tap()
  assert.deepEqual(await page.locator('.hud').evaluate(readHud), expected(28, 4))
})

test('capped Tart and targeted Ear Thump show the caster’s MP at impact in portrait', async t => {
  const { page, button, hits, atCommands } = await practice(t, 36, 15, { width: 800, height: 1280 })
  await button('Items').tap()
  await button(/^Sun-Berry Tart/).tap()
  await atCommands(33, 16)
  await button('Skills').tap()
  await button(/^Ear Thump/).tap()
  await page.locator('.figure-enemy').tap()
  await atCommands(28, 13)
  assert.deepEqual(await hits.jsonValue(), [
    expected(38, 16), expected(33, 16),
    expected(33, 13), expected(28, 13),
  ])
})
