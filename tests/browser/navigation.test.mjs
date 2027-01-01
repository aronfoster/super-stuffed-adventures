import assert from 'node:assert/strict'
import test from 'node:test'
import { data, storageKeys } from '../../src/data/index.ts'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

async function savedPosition(page) {
  for (const name of ['Menu', 'Save', 'Save now']) await page.getByRole('button', { name, exact: true }).tap()
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.at, storageKeys.save)
}

for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]) {
  test(`diagonal taps and Continue work online and offline at ${viewport.width}×${viewport.height}`, async t => {
    const save = lotusGame().save()
    save.version = 1
    delete save.state.danger
    save.state.quiet = 6
    save.state.at = { map: 'harbor_cove', x: 12, y: 8, dir: 'up' }
    const page = await openGame(t, { save, viewport })
    if (viewport.width > viewport.height) await page.emulateMedia({ reducedMotion: 'no-preference' })
    const resume = page.getByRole('button', { name: /^Continue/ })
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    for (const sign of [-1, 1]) {
      await resume.tap()
      await page.getByRole('button', { name: 'Menu' }).waitFor()
      // Both tablet sizes show 64 CSS pixels per tile, with Baba near the center.
      await page.touchscreen.tap(viewport.width / 2 + sign * 64, viewport.height / 2 + sign * 64)
      const at = await savedPosition(page)
      assert.deepEqual(at, sign < 0 ? { map: 'harbor_cove', x: 11, y: 7, dir: 'up-left' }
        : { map: 'harbor_cove', x: 12, y: 8, dir: 'down-right' })
      await page.context().setOffline(true)
      assert.ok((await page.reload()).fromServiceWorker())
    }
    await resume.tap()
    assert.equal((await savedPosition(page)).dir, 'down-right')
  })

  test(`tap routes and battle warnings survive offline reload at ${viewport.width}×${viewport.height}`, async t => {
    const save = lotusGame().save()
    save.state.at = { map: 'lotus_village', x: 11, y: 12, dir: 'left' }
    save.state.flags = ['met_nori']
    save.state.danger = 14
    const page = await openGame(t, { save, viewport })
    const landscape = viewport.width > viewport.height
    if (landscape) await page.emulateMedia({ reducedMotion: 'no-preference' })
    const button = name => page.getByRole('button', { name, exact: true })
    const road = page.getByRole('radio', { name: 'Prefer roads' })
    const shortest = page.getByRole('radio', { name: 'Shortest route' })
    const warning = page.locator('.hud .danger')
    const savedDanger = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.danger, storageKeys.save)
    async function walk(screenX) {
      const hud = await page.locator('.hud').elementHandle()
      // Record the terrain change even when reduced motion takes just one frame per tile.
      await hud.evaluate(el => {
        new MutationObserver(() => {
          if (el.querySelector('.danger[data-rate="0.5"]')) el.dataset.sawRoad = 'yes'
        }).observe(el, { childList: true, subtree: true })
      })
      await page.touchscreen.tap(screenX, viewport.height / 2)
      await page.waitForFunction(el => !el.isConnected, hud)
      return await hud.getAttribute('data-saw-road') === 'yes'
    }
    await button('Settings').tap()
    assert.ok(await road.isChecked())
    if (!landscape) await page.getByRole('radio', { name: 'Largest' }).tap()
    await button('Back').tap()
    await button(/^Continue/).tap()
    await warning.getByText('Calm').waitFor()
    assert.equal(await warning.locator('.icon').count(), 1)
    assert.ok(await page.locator('.hud-top').evaluate(el => el.scrollWidth <= el.clientWidth))
    assert.equal(await walk(viewport.width / 2 - 4 * 64), true, 'take the road one row above the direct walk')
    assert.match(await warning.innerText(), /Watch out/)
    assert.equal(await warning.locator('.icon').count(), 2)
    assert.deepEqual(await savedPosition(page), { ...save.state.at, x: 7, dir: 'down-left' })
    const detour = 14 + 1 + 1.5 * Math.SQRT2
    assert.ok(Math.abs(await savedDanger() - detour) < 1e-10)
    await button('Settings').tap()
    await shortest.tap()
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.context().setOffline(true)
    assert.ok((await page.reload()).fromServiceWorker())
    await button('Settings').tap()
    assert.ok(await shortest.isChecked())
    await button('Back').tap()
    await button(/^Continue/).tap()
    await warning.getByText('Watch out').waitFor()
    // At x=7 the landscape camera is one tile short of centering Baba at the west edge.
    assert.equal(await walk(viewport.width / 2 + (landscape ? 3 : 4) * 64), false, 'return across the grass')
    assert.deepEqual(await savedPosition(page), { ...save.state.at, dir: 'right' })
    assert.ok(Math.abs(await savedDanger() - detour - 4) < 1e-10)
  })
}

test('an encounter at the Boathouse door resumes offline and finishes the walk inside', async t => {
  const save = lotusGame({ level: 4, gear: { tool: 'sunbeam_bell_staff' } }).save()
  save.state.at = { map: 'lotus_village', x: 8, y: 7, dir: 'up' }
  save.state.flags = ['met_nori']
  save.state.danger = 47
  const page = await openGame(t, { save })
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  await page.getByText('Battle soon!').waitFor()
  await page.keyboard.press('ArrowUp')
  await button('Ready').waitFor()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.context().setOffline(true)
  assert.ok((await page.reload()).fromServiceWorker())
  await button(/^Continue/).tap()
  await button('Ready').tap()
  await button('Attack').tap()
  await page.locator('.figure-enemy').tap()
  await button('Next').tap()
  await page.locator('.hud .danger').getByText('Paused').waitFor()
  assert.deepEqual(await savedPosition(page), { map: 'teahouse_interior', x: 7, y: 9, dir: 'up' })
})

test('two arrows together take one diagonal step and never detour around a blocked corner', async t => {
  const save = lotusGame().save()
  save.state.at = { map: 'harbor_cove', x: 8, y: 11, dir: 'up' }
  const page = await openGame(t, { save })
  const resume = page.getByRole('button', { name: /^Continue/ })
  for (const side of ['Left', 'Right']) {
    await resume.tap()
    await page.getByRole('button', { name: 'Menu' }).waitFor()
    await page.evaluate(side => {
      for (const type of ['keydown', 'keyup']) for (const key of ['ArrowUp', `Arrow${side}`])
        document.dispatchEvent(new KeyboardEvent(type, { key }))
    }, side)
    // The palm at (7,11) blocks only the upper-left diagonal.
    assert.deepEqual(await savedPosition(page), side === 'Left' ? save.state.at
      : { map: 'harbor_cove', x: 9, y: 10, dir: 'up-right' })
    await page.reload()
  }
})

async function interruptStep(t, direction, input) {
  const save = lotusGame().save()
  save.state.at = { map: 'sunlit_meadow', x: 18, y: 10, dir: 'right' }
  save.state.flags = ['met_nori']
  save.state.danger = direction === 'ArrowRight' ? 31 : 0
  save.state.seed = 7 // The first step right into clover starts a Commercial TV battle.
  const page = await openGame(t, { save })
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  if (direction === 'ArrowRight') {
    await page.locator('.hud .danger').getByText('Battle soon!').waitFor()
    assert.equal(await page.locator('.hud .danger .icon').count(), 3)
  }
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
