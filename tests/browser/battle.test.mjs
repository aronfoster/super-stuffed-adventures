import assert from 'node:assert/strict'
import test from 'node:test'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

// Read the visible numbers and convert actual bar widths back to points.
// Reduced motion makes the final geometry available on the same frame as the text.
function readHud(hud, watchHits) {
  function meter(kind) {
    const root = hud.querySelector(`.meter-${kind}`)
    const value = root.querySelector('.meter-value')
    const track = root.querySelector('.meter-track')
    const fill = root.querySelector('.meter-fill')
    const visible = element => element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    if (!visible(value) || !visible(fill) || !fill.getBoundingClientRect().height) return null
    const style = getComputedStyle(track)
    const edges = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth']
    const width = edges.reduce((sum, edge) => sum - parseFloat(style[edge]), track.getBoundingClientRect().width)
    const text = value.innerText
    const points = Number(text.split('/')[1]) * fill.getBoundingClientRect().width / width
    return { text, points: Number(points.toFixed(1)) }
  }
  const read = () => ({ hp: meter('hp'), mp: meter('mp') })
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

const expected = (hp, mp, maxHp = 38, maxMp = 16) => ({
  hp: { text: `${hp}/${maxHp}`, points: hp },
  mp: { text: `${mp}/${maxMp}`, points: mp },
})

function practice(t, hp, mp, viewport) {
  return startBattle(t, { encounter: 'practice_sparring', hp, mp, bag: { sun_berry_tart: 1 } }, viewport)
}

async function startBattle(t, options, viewport) {
  const save = lotusGame(options).save()
  const page = await openGame(t, { save, viewport })
  const button = name => page.getByRole('button', { name, exact: true })
  const hud = page.locator('.battle-status')
  async function atCommands(hp, mp) {
    await page.locator('.commands .command:enabled').first().waitFor()
    assert.deepEqual(await hud.evaluate(readHud), expected(hp, mp))
  }

  await button(/^Continue/).tap()
  await button('Ready').tap()
  await atCommands(options.hp ?? 38, options.mp)
  const hits = await hud.evaluateHandle(readHud, true)
  return { page, button, hud, hits, atCommands }
}

test('Escape backs out of targeting and Skills one step at a time and stays in battle', async t => {
  const { page, button, atCommands } = await practice(t, 38, 16)
  await button('Skills').tap()
  await button(/^Ear Thump/).tap()
  await page.locator('.figure-enemy:enabled').waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await button(/^Ear Thump/).isVisible())
  await page.keyboard.press('Escape')
  await atCommands(38, 16)
  await page.keyboard.press('Escape')
  await atCommands(38, 16)
})

test('Small Elixir and Cozy Breath update both meters through the enemy turn and return to the map', async t => {
  const { page, button, hud, hits, atCommands } = await practice(t, 1, 2)
  await button('Items').tap()
  await button(/^Small Elixir/).tap()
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
    expected(37, 8), expected(32, 8), // Small Elixir, then Commercial TV
    expected(38, 4), expected(33, 4), // Cozy Breath caps HP, then Commercial TV
  ])

  for (let i = 0; i < 2; i++) {
    await button('Attack').tap()
    await page.locator('.figure-enemy').tap()
  }
  await button('Next').tap()
  assert.deepEqual(await page.locator('.hud').evaluate(readHud), expected(28, 4))
})

test('capped Small Elixir and targeted Ear Thump show the caster’s MP at impact in portrait', async t => {
  const { page, button, hits, atCommands } = await practice(t, 36, 15, { width: 800, height: 1280 })
  await button('Items').tap()
  await button(/^Small Elixir/).tap()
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

test('victory rewards and the map show the same level-up gains after spending the last MP', async t => {
  const { page, button, hud, atCommands } = await startBattle(t, { encounter: 'wild_village_ad', mp: 6 })
  async function thump() {
    await button('Skills').tap()
    await button(/^Ear Thump/).tap()
    await page.locator('.figure-enemy').tap()
  }
  await thump()
  await atCommands(29, 3)
  await thump()
  await page.getByRole('dialog', { name: 'Battle results' }).waitFor()
  const levelTwo = expected(38, 3, 47, 19)
  assert.deepEqual(await hud.evaluate(readHud), levelTwo)
  await button('Next').tap()
  const card = page.getByRole('dialog', { name: 'Level 2!' })
  // App.advance ignores double taps for the first 250 ms of each new card.
  const shown = await card.evaluate(() => performance.now())
  await page.waitForFunction(start => performance.now() - start >= 250, shown)
  await card.getByRole('button', { name: 'Next' }).tap()
  assert.deepEqual(await page.locator('.hud').evaluate(readHud), levelTwo)
})

for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]) {
  test(`the boss warns before Just One More and Defend halves the hit offline at ${viewport.width}×${viewport.height}`, async t => {
    const gear = { hat: 'star_bonnet', tool: 'sunbeam_bell_staff', charm: 'patchwork_charm' }
    const save = lotusGame({ encounter: 'boss_great_lotus', level: 4, gear }).save()
    const page = await openGame(t, { save, viewport })
    const button = name => page.getByRole('button', { name, exact: true })
    await button('Settings').tap()
    await page.getByRole('radio', { name: 'Largest' }).tap()
    await button('Back').tap()
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.context().setOffline(true)
    assert.ok((await page.reload()).fromServiceWorker())
    await button(/^Continue/).tap()
    await button('Ready').tap()
    const warning = page.locator('.battle-warning')
    for (let i = 0; i < 2; i++) {
      await button('Skills').tap()
      await button(/^Brave Chime/).tap()
      await page.locator('.figure-enemy').tap()
      await button('Attack').waitFor()
      assert.equal(await warning.isVisible(), i === 1)
    }
    assert.match(await warning.innerText(), /Just One More.*Defend/)
    assert.ok(await warning.locator('.icon').isVisible())
    assert.ok(await warning.evaluate(node => {
      const box = node.getBoundingClientRect()
      const panel = node.parentElement.getBoundingClientRect()
      return box.top >= panel.top && box.bottom <= panel.bottom
    }))
    await button('Skills').tap()
    await button('Back').tap()
    assert.ok(await warning.isVisible())
    assert.ok(await button('Defend').evaluate(el => el.classList.contains('primary')))
    const hp = async () => parseInt(await page.locator('.battle-status .meter-hp .meter-value').innerText())
    const before = await hp()
    await button('Defend').tap()
    await button('Attack').waitFor()
    const damage = before - await hp()
    assert.ok(damage >= 17 && damage <= 20, `blocked hit: ${damage}`)
    assert.match(await page.locator('.battle-message').innerText(), /used Just One More/)
    assert.equal(await warning.count(), 0)
    assert.equal(await page.locator('.command.primary').count(), 0)
  })
}
