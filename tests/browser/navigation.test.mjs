import assert from 'node:assert/strict'
import test from 'node:test'
import { data, storageKeys } from '../../src/data/index.ts'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

async function interruptStep(t, direction, input) {
  const save = lotusGame().save()
  save.state.at = { map: 'sunlit_meadow', x: 18, y: 10, dir: 'right' }
  save.state.flags = ['lotus_refused']
  save.state.seed = 7 // The first step right into clover starts a Petal Puff battle.
  const page = await openGame(t, { save })
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  // Both inputs must arrive before the renderer can finish even a reduced-motion step.
  const stillWalking = await button('Menu').evaluate((menu, { direction, input }) => {
    const press = key => document.dispatchEvent(new KeyboardEvent('keydown', { key }))
    press(direction)
    if (input === 'Menu') menu.click()
    else press('Escape')
    return menu.isConnected
  }, { direction, input })
  return { page, button, save, stillWalking }
}

for (const input of ['Menu', 'Escape']) {
  test(`${input} during a wild encounter step leaves only the automatic checkpoint`, async t => {
    const { page, button, save } = await interruptStep(t, 'ArrowRight', input)
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).state.queue[0]?.t === 'battle', storageKeys.save)
    assert.equal(await button('Save').isVisible(), false)
    await button('Ready').waitFor()
    const slots = () => page.evaluate(key => [
      JSON.parse(localStorage.getItem(key)), JSON.parse(localStorage.getItem(key + '.backup')),
    ], storageKeys.save)
    const [checkpoint, backup] = await slots()
    assert.deepEqual(checkpoint.state.queue, [{ t: 'battle', encounter: 'wild_meadow_puff' }])
    assert.deepEqual(backup, save)
    await button('Ready').tap()
    await button('Attack').waitFor()
    await page.reload()
    await button(/^Continue/).tap()
    await button('Ready').waitFor()
    assert.deepEqual(await slots(), [checkpoint, save])
  })
}

test('Menu during an ordinary step opens at the new tile', async t => {
  const { page, button, save, stillWalking } = await interruptStep(t, 'ArrowLeft', 'Menu')
  assert.ok(stillWalking, 'Keep the HUD until the step finishes')
  await button('Save').tap()
  await button('Save now').tap()
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKeys.save)
  assert.deepEqual(saved.state.at, { ...save.state.at, x: 17, dir: 'left' })
})

test('Escape returns from title Settings to the pixel title', async t => {
  const page = await openGame(t)
  await page.getByRole('button', { name: 'Settings' }).tap()
  await page.getByRole('dialog', { name: 'Settings' }).waitFor()
  await page.keyboard.press('Escape')
  const title = page.getByRole('heading', { name: data.title, exact: true })
  assert.ok(await title.isVisible())
  assert.equal(await title.getByRole('img').count(), 3)
})

test('Escape leaves the shop, opens the menu and cancels a confirmation before closing the menu', async t => {
  const save = lotusGame().save()
  save.state.queue = [{ t: 'shop', shop: 'shop_pippa' }]
  const page = await openGame(t, { save })
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  await button('Leave').waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await button('Menu').isVisible())
  await page.keyboard.press('Escape')
  await button('Save').tap()
  await button('Title screen').tap()
  await button('Keep playing').waitFor()
  await page.keyboard.press('Escape')
  await button('Keep playing').waitFor({ state: 'hidden' })
  assert.ok(await button('Title screen').isVisible())
  await page.keyboard.press('Escape')
  assert.ok(await button('Menu').isVisible())
})
