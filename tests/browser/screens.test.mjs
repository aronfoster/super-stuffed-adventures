import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../../src/engine/index.ts'
import { data, storageKeys } from '../../src/data/index.ts'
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

/** Every control can be scrolled to, is big enough, and is what a finger would hit. Nothing spills out or overlaps. */
async function assertReachable(page, label, sizes) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    const problems = await page.evaluate(async () => {
      const found = []
      const seen = el => el.checkVisibility({ visibilityProperty: true })
      const top = document.querySelector('dialog[open]') ?? document.querySelector('.battle-layer > .overlay') ?? document.querySelector('#ui')
      const controls = [...top.querySelectorAll('button:enabled, .segment')].filter(seen)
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
      for (const el of top.querySelectorAll('.panel, .fg-pane, .fg-head, .entry, .speech-text, .goal strong, .hero-chip strong, .meter, .turns, .turn, .figure-plate, .battle-message, .status-body, .fg-popup-body')) {
        if (!seen(el)) continue
        const box = el.getBoundingClientRect()
        if (box.left < -1 || box.right > innerWidth + 1) found.push(`${el.className} leaves the screen`)
        if (el.scrollWidth > el.clientWidth + 2) found.push(`${el.className} overflows`)
      }
      // The map and battle show these side by side, so each must stay whole and clear of the others.
      if (top.id === 'ui') {
        const parts = [...top.querySelectorAll('.hero-chip, .hud .danger, .menu-button, .goal, .turn, .battle-menu, .battle-panel, .figure-enemy .figure-plate')]
          .filter(seen).map(el => ({ name: `${el.className} "${el.textContent.trim().slice(0, 24)}"`, box: el.getBoundingClientRect() }))
        for (const [i, { name, box }] of parts.entries()) {
          if (box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) found.push(`${name} is not all on the screen`)
          for (const other of parts.slice(i + 1)) {
            const across = Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left)
            const down = Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top)
            if (across > 1 && down > 1) found.push(`${name} overlaps ${other.name}`)
          }
        }
        const battle = top.querySelector('.battle')
        if (battle) {
          if (!seen(battle.querySelector('.turn[aria-current]'))) found.push('nobody has the turn')
          if (battle.querySelectorAll('.figure-enemy:not(.is-ko) .figure-plate').length !== 2) found.push('an enemy is missing')
          const roof = battle.querySelector('.battle-top').getBoundingClientRect().bottom
          const floor = battle.querySelector('.battle-panel').getBoundingClientRect().top
          for (const el of [...battle.querySelectorAll('.figure .sprite')].filter(seen)) {
            const box = el.getBoundingClientRect()
            const shown = Math.min(box.bottom, floor) - Math.max(box.top, roof)
            if (shown < box.height * 0.8 || box.left < -1 || box.right > innerWidth + 1) found.push(`${el.closest('.figure').textContent} is hidden`)
          }
        }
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

test('keyboard focus follows the active shop tab, then the trade or Leave when it becomes unavailable', async t => {
  const page = await openGame(t, { save: shop({ pearl_pebble: 2 }) })
  const focused = name => named(page, name).evaluate(button => button === document.activeElement)
  const sell = 'Sell Sea Glass for 15 coins'
  await named(page, /^Continue/).tap()
  await named(page, 'Sell').press('Enter')
  assert.ok(await focused('Sell'))
  assert.equal(await named(page, 'Sell').getAttribute('aria-current'), 'page')
  await named(page, sell).press('Enter')
  assert.ok(await focused(sell), 'one piece left')
  await page.keyboard.press('Enter')
  assert.equal(await named(page, sell).count(), 0)
  assert.ok(await focused('Leave'))
  await named(page, 'Buy').press('Space')
  assert.ok(await focused('Buy'))
  assert.equal(await named(page, 'Buy').getAttribute('aria-current'), 'page')
  await named(page, 'Buy Spare Oar for 36 coins').press('Enter')
  assert.ok(await named(page, 'Buy Spare Oar for 36 coins').isDisabled())
  assert.ok(await focused('Leave'))
})

test('a long question about a changed save scrolls to its first line and both answers', async t => {
  const page = await openOffline(t, { save: village(), settings: largest, viewport: { width: 800, height: 1280 } })
  await named(page, /^Continue/).tap()
  await named(page, 'Menu').tap()
  await named(page, 'System').tap()
  // Another tab saves first.
  await page.evaluate(key => {
    const save = JSON.parse(localStorage.getItem(key))
    save.state.party[0].hp = 20
    localStorage.setItem(key, JSON.stringify(save))
  }, storageKeys.save)
  await named(page, 'Save now').tap()
  const question = page.getByRole('dialog', { name: 'Saved game changed' })
  await question.waitFor()
  await assertReachable(page, 'Save conflict', [...phones, ...small, ...tablets])
  for (const [width, height] of phones) {
    await page.setViewportSize({ width, height })
    const inside = await question.evaluate(dialog => {
      const body = dialog.querySelector('.fg-scroll')
      const view = dialog.getBoundingClientRect()
      body.scrollTop = 0
      const title = body.querySelector('h2').getBoundingClientRect()
      body.scrollTop = body.scrollHeight
      const answers = body.querySelector('.row').getBoundingClientRect()
      return view.top >= 0 && view.bottom <= innerHeight && title.top >= view.top && answers.bottom <= view.bottom
    })
    assert.ok(inside, `the question stays in its frame at ${width}×${height}`)
  }
  await page.setViewportSize({ width: 640, height: 360 })
  await named(page, 'Reload save').tap()
  await page.locator('.hud').waitFor()
  assert.match(await page.locator('.hud .meter-hp').innerText(), /20\//)
})

for (const battle of [false, true]) {
  test(`${battle ? 'battle' : 'map'} and Party agree on HP and MP colors and warnings at one quarter`, async t => {
    const save = lotusGame({
      gear: { charm: 'clover_ribbon' }, hp: battle ? 11 : 12, mp: 4,
      encounter: battle ? 'practice_sparring' : undefined,
    }).save()
    const page = await openGame(t, { save })
    const meters = selector => page.locator(`${selector} .meter`).evaluateAll(bars => bars.map(bar => ({
      value: bar.querySelector('.meter-value').textContent,
      low: bar.classList.contains('is-low'),
      color: getComputedStyle(bar.querySelector('.meter-value')).color,
    })))
    await named(page, /^Continue/).tap()
    await named(page, 'Menu').waitFor()
    const visible = await meters(battle ? '.battle-status' : '.hud')
    await named(page, 'Menu').tap()
    assert.deepEqual(await meters('.fg-row'), visible)
    const low = 'rgb(255, 160, 132)'
    assert.deepEqual(visible, [
      { value: battle ? '11/44' : '12/44', low: battle, color: battle ? low : 'rgb(255, 246, 223)' },
      { value: '4/16', low: true, color: low },
    ])
    assert.equal(await page.locator('.fg-tag').innerText(), battle ? 'Low HP & MP' : 'Low MP')
    await page.locator('.fg-row').tap()
    assert.equal(await page.locator('.meter-xp.is-low').count(), 0, 'zero XP is never a warning')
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
