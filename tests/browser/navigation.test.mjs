import assert from 'node:assert/strict'
import test from 'node:test'
import { data, storageKeys } from '../../src/data/index.ts'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

async function savedPosition(page) {
  for (const name of ['Menu', 'System', 'Save now']) await page.getByRole('button', { name, exact: true }).tap()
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
      // Baba is centered between the header and the goal, even with a second HUD row.
      const screenY = await hud.evaluate(el => (el.querySelector('.hud-top').getBoundingClientRect().bottom
        + el.querySelector('.goal').getBoundingClientRect().top) / 2)
      await page.touchscreen.tap(screenX, screenY)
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

test('the village north arrow stays clear of Largest text after rotation and leads to Signal Hill', async t => {
  const save = lotusGame().save()
  save.state.at = { map: 'lotus_village', x: 16, y: 4, dir: 'up' }
  save.state.flags = ['met_nori', 'grove_opened']
  const page = await openGame(t, { save })
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Settings').tap()
  await page.getByRole('radio', { name: 'Largest' }).tap()
  await button('Back').tap()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.context().setOffline(true)
  assert.ok((await page.reload()).fromServiceWorker())
  await button(/^Continue/).tap()
  await page.locator('.hud .danger').waitFor()
  // Find the arrow by its opaque middle row in the actual canvas, independent of camera padding.
  const row = await page.evaluate(async () => {
    const sheet = new Image()
    sheet.src = '/lotus-village.png'
    await sheet.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(sheet, 0, 0)
    return [...new Uint32Array(ctx.getImageData(112, 49 + 7, 16, 1).data.buffer)]
  })
  let arrow
  for (const [width, height] of [[1280, 800], [800, 1280], [720, 1280], [600, 1024]]) {
    await page.setViewportSize({ width, height })
    const marker = await page.waitForFunction(row => {
      const canvas = document.querySelector('#world canvas')
      const { width, height } = canvas
      // The viewport can resize a frame before Phaser replaces the old canvas pixels.
      if (Math.abs(height - innerHeight * width / innerWidth) >= 1) return
      const pixels = new Uint32Array(canvas.getContext('2d').getImageData(0, 0, width, height / 2).data.buffer)
      const i = pixels.findIndex((pixel, i) => pixel === row[0] && row.every((color, x) => pixels[i + x] === color))
      if (i < 0) return
      const y = Math.floor(i / width)
      const top = (y - 7) * innerHeight / height
      return { top, x: (i % width + 8) * innerWidth / width, y: y * innerHeight / height }
    }, row, { timeout: 3000 })
    arrow = await marker.jsonValue()
    const bottom = await page.locator('.hud-top').evaluate(el => el.getBoundingClientRect().bottom)
    assert.ok(arrow.top >= bottom, `${width}×${height}: arrow starts at ${arrow.top}, HUD ends at ${bottom}`)
  }
  await page.touchscreen.tap(arrow.x, arrow.y)
  await page.locator('.goal-place', { hasText: 'Signal Hill' }).waitFor()
})

async function walkIntoWarning(t) {
  const save = lotusGame().save()
  save.state.at = { map: 'harbor_cove', x: 11, y: 1, dir: 'up' }
  save.state.flags = ['met_nori']
  save.state.danger = 23.5
  save.state.seed = 7
  const page = await openGame(t, { save })
  await page.getByRole('button', { name: /^Continue/ }).tap()
  await page.getByText('Watch out').waitFor()
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelectorAll('.hud .danger .icon').length === 3) {
        if (!performance.getEntriesByName('three swords').length) performance.mark('three swords')
      } else if (performance.getEntriesByName('three swords').length) {
        performance.measure('warning', 'three swords')
        observer.disconnect()
      }
    })
    observer.observe(document.querySelector('#ui'), { childList: true, subtree: true })
  })
  await page.touchscreen.tap(192, 536) // (4, 5), seven steps away
  await page.getByText('Battle soon!').waitFor()
  return page
}

test('reduced motion leaves three swords visible for at least a second before the same TV fight', async t => {
  const page = await walkIntoWarning(t)
  await page.getByRole('button', { name: 'Ready' }).waitFor()
  const ms = await page.evaluate(() => performance.getEntriesByName('warning')[0].duration)
  assert.ok(ms >= 1000, `three swords shown for ${ms} ms`)
  const state = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).state, storageKeys.save)
  assert.deepEqual(state.at, { map: 'harbor_cove', x: 4, y: 5, dir: 'left' })
  assert.deepEqual(state.queue, [{ t: 'battle', encounter: 'wild_cove_tv' }])
})

test('time away from the game does not consume the three-sword warning', async t => {
  const page = await walkIntoWarning(t)
  await page.evaluate(async () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise(resolve => setTimeout(resolve, 1500)) // longer than the warning pause
    delete document.hidden
    performance.mark('three swords')
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.getByRole('button', { name: 'Ready' }).waitFor()
  const ms = await page.evaluate(() => performance.getEntriesByName('warning')[0].duration)
  assert.ok(ms >= 1000, `three swords shown for ${ms} ms after returning`)
})

test('Menu interrupts the reduced-motion warning on the first three-sword tile', async t => {
  const page = await walkIntoWarning(t)
  assert.deepEqual(await savedPosition(page), { map: 'harbor_cove', x: 10, y: 2, dir: 'down-left' })
})

test('a new tap during the warning replaces the rest of the walk', async t => {
  const page = await walkIntoWarning(t)
  const hud = await page.locator('.hud').elementHandle()
  await page.touchscreen.tap(704, 280) // back to the starting tile
  await page.waitForFunction(el => !el.isConnected, hud)
  assert.deepEqual(await savedPosition(page), { map: 'harbor_cove', x: 11, y: 1, dir: 'up-right' })
})

test('field healing survives reload and the Boathouse encounter still resumes offline and leads inside', async t => {
  const save = lotusGame({ level: 4, gear: { tool: 'sunbeam_bell_staff' }, hp: 19, mp: 10 }).save()
  save.state.at = { map: 'lotus_village', x: 8, y: 7, dir: 'up' }
  save.state.flags = ['met_nori']
  save.state.danger = 47
  const page = await openGame(t, { save })
  const button = name => page.getByRole('button', { name, exact: true })
  const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKeys.save)
  await button(/^Continue/).tap()
  await button('Menu').tap()
  await page.locator('.fg-row', { hasText: 'Baba Bunny' }).tap()
  await page.locator('.fg-skill', { hasText: 'Cozy Breath' }).tap()
  await button('Use on Baba Bunny').tap()
  await button('System').tap()
  await button('Save now').tap()
  const healed = await saved()
  assert.equal(healed.version, 3)
  assert.deepEqual(healed.state, { ...save.state, party: [{ ...save.state.party[0], hp: 35, mp: 6 }] },
    'only HP and MP change, including no change to danger, seed or queued events')
  await page.reload()
  await button(/^Continue/).tap()
  await page.getByText('Battle soon!').waitFor()
  assert.deepEqual(await page.locator('.hud .meter-value').allInnerTexts(), ['35/65', '6/29'])
  await page.keyboard.press('ArrowUp')
  await button('Ready').waitFor()
  const checkpoint = await saved()
  assert.deepEqual(checkpoint.state.queue[0], { t: 'battle', encounter: 'wild_village_game' })
  assert.deepEqual(checkpoint.state.party, healed.state.party)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.context().setOffline(true)
  assert.ok((await page.reload()).fromServiceWorker())
  await button(/^Continue/).tap()
  await button('Ready').waitFor()
  assert.deepEqual(await page.locator('.battle-status .meter-value').allInnerTexts(), ['35/65', '6/29'])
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
    assert.equal(await page.locator('.fg').count(), 0)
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
  await button('System').tap()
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
  await button('System').tap()
  await button('Title screen').tap()
  await button('Keep playing').waitFor()
  await page.keyboard.press('Escape')
  await button('Keep playing').waitFor({ state: 'hidden' })
  assert.ok(await button('Title screen').isVisible())
  await page.keyboard.press('Escape')
  assert.ok(await button('Menu').isVisible())
})
