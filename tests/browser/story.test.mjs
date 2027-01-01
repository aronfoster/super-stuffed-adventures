import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../../src/engine/index.ts'
import { data, storageKeys } from '../../src/data/index.ts'
import { lotusState } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

// Record what the player actually reads, stopping at a choice, battle or the map.
async function readScene(page) {
  const lines = []
  const next = page.getByRole('button', { name: /^(Next|Go on)$/ })
  while (await next.isVisible()) {
    assert.ok(lines.length < 40, 'scene should end')
    lines.push(await page.locator('#ui').innerText())
    await page.clock.fastForward(500) // Pass the double-tap guard.
    await next.tap()
  }
  await page.clock.fastForward(500)
  return lines.join('\n')
}

test('the crew lands for repairs and Baba goes to find the missing sailors', async t => {
  const page = await openGame(t)
  await page.clock.install()
  await page.getByRole('button', { name: 'New Game' }).tap()
  const lines = await readScene(page)
  assert.match(lines, /fish through the bottom/)
  assert.match(lines, /two new planks and a box of nails/)
  assert.match(await page.locator('.goal').innerText(), /Honeyblossom Village/)
})

test('Pip and the party menu use the new names for items in an existing save', async t => {
  const state = lotusState({
    bag: { pearl_pebble: 1, clover_ribbon: 1 },
    gear: { hat: 'star_bonnet', tool: 'sunbeam_bell_staff', charm: 'patchwork_charm' },
  })
  state.at = { map: 'lotus_village', x: 6, y: 15, dir: 'up' }
  const page = await openGame(t, { save: new Game(data, { state }).save() })
  await page.clock.install()
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  await page.keyboard.press('ArrowUp')
  await readScene(page)
  assert.ok(await button('Buy Sm Healing Potion for 10 coins').isVisible())
  assert.ok(await button("Buy Sailor's Cap for 24 coins").isVisible())
  assert.ok(await button('Buy Seashell Locket for 28 coins').isVisible())
  await button('Sell').tap()
  await button('Sell Sea Glass for 15 coins').tap()
  await button('Buy').tap()
  await button('Buy Spare Oar for 36 coins').tap()
  await button('Leave').tap()
  await button('Menu').tap()
  await page.locator('.fg-row', { hasText: 'Baba Bunny' }).tap()
  for (const name of ["Hat: Captain's Hat", 'Tool: The Lost Remote', 'Charm: Lego Heart']) {
    assert.ok(await button(new RegExp(`^${name}`)).isVisible(), name)
  }
  await button(/^Charm/).tap()
  await button('Equip First Prize Ribbon').tap()
  assert.ok(await button(/^Charm: First Prize Ribbon/).isVisible())
  await button(/^Tool/).tap()
  assert.ok(await button('Equip Spare Oar').isVisible())
})

test('Bee-Bee puts down the screen after Baba delivers the Legos', async t => {
  const state = lotusState({ bag: { legos: 1 } })
  state.at = { map: 'lotus_village', x: 22, y: 14, dir: 'up' }
  state.flags = ['met_nori', 'learned_truth']
  state.quests.lotus_island = 6
  const page = await openGame(t, { save: new Game(data, { state }).save() })
  await page.clock.install()
  await page.getByRole('button', { name: /^Continue/ }).tap()
  await page.keyboard.press('ArrowUp')
  const lines = await readScene(page)
  assert.match(lines, /drawbridge/)
  assert.match(lines, /his screen face down/)
  assert.match(lines, /leftover bricks! A Lego Heart\. To put it on, tap Menu, then Items, then Charms\./)
  assert.match(lines, /You found\.\.\.\s+Lego Heart/)
  assert.match(await page.locator('.goal').innerText(), /playground/)
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).state, storageKeys.save)
  assert.ok(saved.flags.includes('bee_rescued'))
  assert.equal(saved.bag.legos, undefined)
  assert.equal(saved.bag.patchwork_charm, 1)
  const tap = name => page.getByRole('button', { name, exact: true }).tap()
  for (const name of ['Menu', 'Items', 'Charms', 'Lego Heart']) await tap(name)
  await page.locator('.fg-target', { hasText: 'Baba Bunny' }).tap()
  await tap('Equip Lego Heart')
  await tap('Party')
  assert.match(await page.locator('.fg-row').innerText(), /Lego Heart/)
})

test('the last playground repair saves immediately and Green Dragon joins in after reload', async t => {
  const state = lotusState()
  state.at = { map: 'sunlit_meadow', x: 17, y: 5, dir: 'left' }
  state.flags = ['met_nori', 'bee_rescued', 'trampoline_fixed', 'swings_fixed']
  state.quests.lotus_island = 7
  const page = await openGame(t, { save: new Game(data, { state }).save() })
  await page.clock.install()
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  await page.keyboard.press('ArrowLeft')
  await page.clock.fastForward(500)
  await button('Maybe later').tap()
  assert.ok(await page.locator('.goal').isVisible())
  await page.keyboard.press('ArrowLeft')
  await page.clock.fastForward(500)
  await button('Repair').tap()
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).state, storageKeys.save)
  assert.ok(saved.flags.includes('gym_fixed'))
  await page.reload()
  await button(/^Continue/).tap()
  assert.match(await readScene(page), /All three fixed/)
  assert.match(await page.locator('.goal').innerText(), /Green Dragon/)
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('ArrowRight')
    await page.clock.fastForward(500)
  }
  await page.keyboard.press('ArrowUp')
  const scene = await readScene(page)
  assert.match(scene, /Don't wake the dragon/)
  assert.match(scene, /puts down his tablet/)
  assert.match(await page.locator('.goal').innerText(), /Signal Hill/)
})

test('Baba can watch, step back and face the Autoplay Gate', async t => {
  const state = lotusState()
  state.at = { map: 'lotus_grove', x: 11, y: 14, dir: 'up' }
  state.flags = ['grove_opened']
  state.quests.lotus_island = 9
  const page = await openGame(t, { save: new Game(data, { state }).save() })
  await page.clock.install()
  await page.getByRole('button', { name: /^Continue/ }).tap()
  await page.keyboard.press('ArrowUp')
  assert.match(await readScene(page), /across a bathtub/)
  await page.getByRole('button', { name: 'Watch one race.' }).tap()
  assert.match(await readScene(page), /I only picked one/)
  assert.ok(await page.locator('.goal').isVisible())
  await page.keyboard.press('ArrowUp')
  await readScene(page)
  await page.getByRole('button', { name: 'Put it down and cross.' }).tap()
  await readScene(page)
  assert.equal(await page.locator('.figure-enemy strong').innerText(), 'Autoplay Gate')
})

test('an earlier draft checkpoint at the summit still reaches the Giant Lotus Screen', async t => {
  const state = lotusState({ level: 3 })
  state.at = { map: 'lotus_grove', x: 11, y: 5, dir: 'up' }
  state.flags = ['intro_done', 'grove_opened', 'lotus_refused', 'briar_cleared']
  state.quests.lotus_island = 8
  const page = await openGame(t, { save: new Game(data, { state }).save() })
  await page.clock.install()
  await page.getByRole('button', { name: /^Continue/ }).tap()
  assert.match(await page.locator('.goal').innerText(), /Giant Lotus Screen/)
  await page.keyboard.press('ArrowUp')
  assert.match(await readScene(page), /There isn't a last one/)
  assert.equal(await page.locator('.figure-enemy strong').innerText(), 'Giant Lotus Screen')
})

test('the friends mend the ship offline and the boat offers a replay', async t => {
  const state = lotusState()
  state.at = { map: 'harbor_cove', x: 12, y: 13, dir: 'down' }
  state.flags = ['lotus_defeated', 'watched_race']
  state.quests.lotus_island = 11
  const save = new Game(data, { state }).save()
  const page = await openGame(t, { save, viewport: { width: 800, height: 1280 } })
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.context().setOffline(true)
  assert.ok((await page.reload()).fromServiceWorker())
  await page.clock.install()
  await page.getByRole('button', { name: /^Continue/ }).tap()
  await page.keyboard.press('ArrowDown')
  const ending = await readScene(page)
  assert.match(ending, /Goodbye, fish/)
  assert.match(ending, /I got stuck watching races/)
  assert.match(ending, /Quest complete!/)
  await page.keyboard.press('ArrowDown')
  await page.getByRole('button', { name: 'Keep exploring.' }).waitFor()
})
