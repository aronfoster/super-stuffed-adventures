import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../../src/engine/index.ts'
import { data } from '../../src/data/index.ts'
import { lotusGame, lotusState } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

const tablets = [[1280, 800], [800, 1280]]
const small = [[1024, 600], [600, 1024]]
const phones = [[640, 360], [360, 640]]
const largest = { textSize: 'largest' }

function saveAt(at, flags = [], stage, options) {
  const state = lotusState(options)
  Object.assign(state, { at, flags })
  if (stage !== undefined) state.quests.lotus_island = stage
  return new Game(data, { state }).save()
}
const village = () => {
  const save = saveAt({ map: 'lotus_village', x: 11, y: 12, dir: 'down' }, ['met_nori'], undefined, { hp: 8, mp: 9 })
  save.state.danger = 30
  return save
}
const shop = bag => {
  const save = lotusGame({ bag }).save()
  save.state.queue = [{ t: 'shop', shop: 'shop_pippa' }]
  return save
}

const named = (page, name) => page.getByRole('button', { name, exact: true })

/** Start from a saved game, already offline. */
async function openOffline(t, options) {
  const page = await openGame(t, options)
  page.setDefaultTimeout(10_000)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.context().setOffline(true)
  assert.ok((await page.reload()).fromServiceWorker())
  return page
}

/** Every control can be scrolled to, is big enough, and is what a finger would hit. No words spill out. */
async function assertReachable(page, label, sizes) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    const problems = await page.evaluate(async () => {
      const found = []
      const top = document.querySelector('dialog[open]') ?? document.querySelector('.battle-layer > .overlay') ?? document.querySelector('#ui')
      const controls = [...top.querySelectorAll('button:enabled, .segment')].filter(el => el.checkVisibility({ visibilityProperty: true }))
      if (!controls.length) found.push('there is nothing to tap')
      for (const el of controls) {
        el.scrollIntoView({ block: 'nearest' })
        const box = el.getBoundingClientRect()
        const name = el.getAttribute('aria-label') ?? el.textContent.trim()
        if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) found.push(`${name} is off the screen`)
        if (box.width < 43.5 || box.height < 43.5) found.push(`${name} is ${Math.round(box.width)}×${Math.round(box.height)}`)
        if (!el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) found.push(`${name} is covered`)
        if (el.scrollWidth > el.clientWidth + 2) found.push(`${name} is cut off`)
      }
      for (const el of top.querySelectorAll('.panel, .fg-pane, .fg-head, .entry, .speech-text, .goal strong, .hero-chip strong, .meter')) {
        if (!el.checkVisibility({ visibilityProperty: true })) continue
        const box = el.getBoundingClientRect()
        if (box.left < -1 || box.right > innerWidth + 1) found.push(`${el.className} leaves the screen`)
        if (el.scrollWidth > el.clientWidth + 2) found.push(`${el.className} overflows`)
      }
      return found
    })
    assert.deepEqual(problems, [], `${label} at ${width}×${height}`)
  }
}

/** Talk until the wanted control appears. */
async function readUntil(page, selector) {
  const wanted = page.locator(selector)
  for (let i = 0; i < 40; i++) {
    await page.locator(`.next, ${selector}`).first().waitFor()
    if (await wanted.count()) return
    await page.waitForTimeout(300) // Pass the double-tap guard.
    await page.locator('.next').tap()
  }
  assert.fail(`${selector} never appeared`)
}

// Each opens a real screen from a save. The same checks run with both text sizes.
const screens = {
  'the title and its question': {
    save: village(),
    async show(page, check) {
      await check('Title')
      await named(page, 'New Game').tap()
      await check('Question')
      await named(page, 'Keep my game').tap()
      await named(page, 'Settings').tap()
      await check('Settings')
    },
  },
  'exploring, with low health and danger near': {
    save: village(),
    async show(page, check) {
      await named(page, /^Continue/).tap()
      await page.getByText('Battle soon!').waitFor()
      await check('Map')
      // The world stays in view between the status and the goal.
      const room = await page.evaluate(() =>
        (document.querySelector('.goal').getBoundingClientRect().top - document.querySelector('.hud-top').getBoundingClientRect().bottom) / innerHeight)
      assert.ok(room > 0.45, `the world keeps ${Math.round(room * 100)}% of the height`)
    },
  },
  'a conversation and a found item': {
    save: saveAt({ map: 'lotus_village', x: 22, y: 14, dir: 'up' }, ['met_nori', 'learned_truth'], 6, { bag: { legos: 1 } }),
    async show(page, check) {
      await named(page, /^Continue/).tap()
      await named(page, 'Menu').waitFor()
      await page.keyboard.press('ArrowUp')
      await named(page, 'Next').waitFor()
      await check('Dialogue')
      await readUntil(page, '.card')
      await check('Found item')
    },
  },
  'a choice over an illustrated scene': {
    save: saveAt({ map: 'lotus_grove', x: 11, y: 14, dir: 'up' }, ['grove_opened'], 9),
    async show(page, check) {
      await named(page, /^Continue/).tap()
      await named(page, 'Menu').waitFor()
      await page.keyboard.press('ArrowUp')
      await readUntil(page, '.choice')
      await check('Choice')
    },
  },
  'the shop': {
    save: shop({ pearl_pebble: 2, clover_ribbon: 1 }),
    async show(page, check) {
      await named(page, /^Continue/).tap()
      await named(page, 'Leave').waitFor()
      await check('Buy')
      await named(page, 'Sell').tap()
      await check('Sell')
      await named(page, 'Sell Sea Glass for 15 coins').tap()
      await page.getByText('Sold Sea Glass.').waitFor()
      assert.match(await page.locator('.fg-coins').innerText(), /40/)
      await named(page, 'Buy').tap()
      await named(page, 'Buy Spare Oar for 36 coins').tap()
      await page.getByText('Bought Spare Oar.').waitFor()
      assert.match(await page.locator('.fg-coins').innerText(), /\b4$/)
      assert.ok(await named(page, 'Buy Spare Oar for 36 coins').isDisabled())
    },
  },
  'a battle with two enemies': {
    save: lotusGame({ encounter: 'wild_meadow_duo', level: 4, item: 'sun_berry_tart' }).save(),
    async show(page, check) {
      await named(page, /^Continue/).tap()
      await named(page, 'Ready').waitFor()
      await check('Battle intro')
      await named(page, 'Ready').tap()
      await named(page, 'Attack').waitFor()
      await check('Commands')
      for (const list of ['Skills', 'Items']) {
        await named(page, list).tap()
        await check(list)
        await named(page, 'Back').tap()
      }
      await named(page, 'Attack').tap()
      await check('Targets')
    },
  },
  'defeat': {
    save: lotusGame({ encounter: 'boss_great_lotus', hp: 1, bag: {} }).save(),
    async show(page, check) {
      await named(page, /^Continue/).tap()
      await named(page, 'Ready').tap()
      await named(page, 'Attack').or(named(page, 'Try again')).waitFor()
      if (await named(page, 'Attack').isVisible()) {
        await named(page, 'Attack').tap()
        await page.locator('.figure-enemy').tap()
      }
      await named(page, 'Try again').waitFor()
      await check('Defeat')
    },
  },
  'battle results': {
    save: lotusGame({ encounter: 'wild_village_ad', level: 4, gear: { tool: 'sunbeam_bell_staff' } }).save(),
    async show(page, check) {
      await named(page, /^Continue/).tap()
      await named(page, 'Ready').tap()
      const results = page.getByRole('dialog', { name: 'Battle results' })
      await named(page, 'Attack').waitFor()
      while (!await results.isVisible()) {
        await named(page, 'Attack').tap()
        await page.locator('.figure-enemy').tap()
        await results.or(named(page, 'Attack')).waitFor()
      }
      await check('Results')
    },
  },
}

for (const [name, { save, show }] of Object.entries(screens)) {
  test(`${name}: every control is in reach offline on tablets and phones`, async t => {
    const page = await openOffline(t, { save })
    await show(page, async label => {
      await assertReachable(page, label, [...phones, ...tablets])
      await page.setViewportSize({ width: 1280, height: 800 })
    })
  })

  test(`${name}: every control is in reach offline with the Largest text`, async t => {
    const page = await openOffline(t, { save, settings: largest, viewport: { width: 800, height: 1280 } })
    assert.equal(await page.locator('html').getAttribute('data-text'), 'largest')
    await show(page, async label => {
      await assertReachable(page, label, [...small, ...tablets])
      await page.setViewportSize({ width: 800, height: 1280 })
    })
  })
}

test('other screens use the same frames, buttons, meters and lettering as the menu', async t => {
  const page = await openGame(t, { save: village() })
  const frame = selector => page.locator(selector).first().evaluate(el => {
    const edge = getComputedStyle(el, '::after')
    const face = getComputedStyle(el, '::before')
    return { ring: edge.borderImageSource, slice: edge.borderImageSlice, face: face.backgroundImage, corners: face.clipPath.startsWith('polygon'), color: getComputedStyle(el).color }
  })
  const font = selector => page.locator(selector).first().evaluate(el => getComputedStyle(el).fontFamily)
  const fill = kind => page.locator(`.meter-${kind} .meter-fill`).first().evaluate(el => getComputedStyle(el).backgroundImage)
  await named(page, /^Continue/).tap()
  await page.locator('.hud').waitFor()
  const hud = { button: await frame('.menu-button'), name: await font('.hero-chip-name strong'), mp: await fill('mp'), chip: await frame('.hero-chip') }
  await named(page, 'Menu').tap()
  assert.deepEqual(hud.button, await frame('.fg-close'))
  assert.equal(hud.name, await font('.fg-row .fg-name'))
  assert.equal(hud.mp, await fill('mp'))
  const panel = await frame('.fg-row')
  assert.equal(hud.chip.face, panel.face)
  await named(page, 'System').tap()
  await named(page, 'Title screen').tap()
  const question = { yes: await frame('.ask .button.primary'), no: await frame('.ask .button:not(.primary)'), ring: (await frame('.ask')).ring }
  await named(page, 'Keep playing').tap()
  assert.deepEqual(question, { yes: await frame('.fg-btn.is-prime'), no: hud.button, ring: panel.ring })
})
