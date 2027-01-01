import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { storageKeys } from '../../src/data/index.ts'
import { lotusGame } from '../helpers/lotus.mjs'
import { closeMenu, openGame, openPage } from './game.mjs'

const sizes = [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]
const describe = ({ width, height }) => `${width}×${height}`

/** Short words for what the tests tap and read. */
function menu(page) {
  const button = name => page.getByRole('button', { name, exact: true })
  return {
    button,
    tap: async (...names) => { for (const name of names) await button(name).tap() },
    row: name => page.locator('.fg-row', { hasText: name }),
    target: name => page.locator('.fg-target', { hasText: name }),
    choice: name => page.locator('.fg-list .fg-choice', { hasText: name }),
    gem: page.locator('.fg-gearlink').first(),
    ribbon: page.locator('.fg-gearlink').nth(1),
    line: name => page.locator('.fg-line', { hasText: name }),
    popup: page.locator('dialog.fg-popup'),
    text: selector => page.locator(selector).innerText().then(text => text.replace(/\s+/g, ' ')),
  }
}

/** The development preview: the real engine and menu with a sample party. */
async function openPreview(t, { viewport, query = '' } = {}) {
  const server = await createServer({
    cacheDir: 'node_modules/.vite-menu-preview', logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null },
  })
  await server.listen()
  const { page, origin } = await openPage(t, server, { viewport })
  page.setDefaultTimeout(10_000)
  await page.goto(`${origin}/tools/menu.html${query}`)
  // Give the game the whole tablet size, below the preview's own controls.
  const { width, height } = page.viewportSize()
  const toolbar = await page.locator('#preview').evaluate(el => el.offsetHeight)
  await page.setViewportSize({ width, height: height + toolbar })
  return page
}

/** Tap the same spot again after the control has been replaced. */
async function doubleTap(page, control, offsetX) {
  await control.scrollIntoViewIfNeeded()
  const { x, y, width, height } = await control.boundingBox()
  const tap = () => page.touchscreen.tap(x + (offsetX ?? width / 2), y + height / 2)
  await tap()
  await page.waitForTimeout(100)
  await tap()
  return tap
}

/** Nothing spills sideways, and each control is large enough to tap. At standard sizes only lists scroll. */
async function assertFits(page, label, { fixed = true } = {}) {
  const problems = await page.evaluate(fixed => {
    const found = []
    const screen = document.querySelector('.fg-screen').getBoundingClientRect()
    for (const el of document.querySelectorAll('.fg-screen button, .fg-screen h2, .fg-screen p, .fg-screen .fg-frame')) {
      if (!el.checkVisibility()) continue
      const box = el.getBoundingClientRect()
      const name = `${el.className || el.tagName} "${el.textContent.trim().slice(0, 40)}"`
      if (box.left < screen.left - 1 || box.right > screen.right + 1) found.push(`${name} is off the side`)
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX !== 'visible') found.push(`${name} is cut off`)
      if (el.tagName === 'BUTTON' && (box.height < 43.5 || box.width < 43.5)) found.push(`${name} is ${Math.round(box.width)}×${Math.round(box.height)}`)
    }
    const body = document.querySelector('.fg-body')
    if (body.scrollWidth > body.clientWidth + 1) found.push('the page scrolls sideways')
    if (fixed && body.scrollHeight > body.clientHeight + 1) found.push('the page needs scrolling')
    return found
  }, fixed)
  assert.deepEqual(problems, [], label)
}

for (const viewport of sizes) {
  for (const mode of ['field', 'battle']) {
    test(`double tap on Close Menu returns to ${mode} at ${describe(viewport)}`, async t => {
      const page = await openPreview(t, { viewport, query: `?mode=${mode}` })
      await page.setViewportSize(viewport) // Include the preview toolbar, as in the reported taps.
      const { button, tap } = menu(page)
      if (mode === 'battle') await tap('Ready')
      await tap('Menu')
      await page.waitForTimeout(300)
      const again = await doubleTap(page, button('Close Menu'))
      assert.equal(await page.locator('.menu-root').count(), 0, 'the second tap did not reopen Menu')
      assert.ok(await button('Menu').isVisible())
      if (mode === 'battle') assert.ok(await button('Attack').isVisible())
      await page.waitForTimeout(300)
      await again()
      assert.ok(await button('Party').isVisible(), 'the same spot really does open Menu')
      await button('Close Menu').press('Enter')
      assert.ok(await button('Menu').isVisible(), 'keyboard activation is immediate')
    })
  }

  for (const action of ['Equip Fire Gem', 'Use Honey Drop']) {
    test(`double tap on ${action} stays on Status at ${describe(viewport)}`, async t => {
      const page = await openPreview(t, { viewport })
      await page.setViewportSize(viewport)
      const { button, tap, row, gem, choice, target, popup, text } = menu(page)
      const equip = action === 'Equip Fire Gem'
      await tap('Menu')
      if (equip) {
        await row('Baba Bunny').tap()
        await gem.tap()
        await choice('Fire Gem').tap()
      } else {
        await row('Bee-Bee').tap()
        await page.locator('.fg-skill', { hasText: 'Honey Drop' }).tap()
        await target('Bee-Bee').tap()
      }
      const again = await doubleTap(page, button(equip ? action : 'Use on Bee-Bee'))
      assert.deepEqual(await popup.locator('h2').allInnerTexts(), [], 'no accidental stat or skill explanation')
      if (equip) assert.match(await gem.innerText(), /Fire Gem/)
      else {
        assert.match(await text('.fg-vital .meter-hp'), /19\/32/)
        assert.match(await text('.fg-vital .meter-mp'), /9\/16/)
      }
      await page.waitForTimeout(400)
      await again()
      assert.ok(await popup.isVisible(), 'a later tap can inspect the control underneath')
    })
  }

  test(`walkthrough 1: help Bee-Bee at ${describe(viewport)}`, async t => {
    const page = await openPreview(t, { viewport })
    const { button, tap, row, target, text } = menu(page)
    await tap('Menu')
    assert.equal(await page.locator('.fg-row').count(), 3)
    assert.match(await row('Bee-Bee').innerText(), /Low HP[\s\S]*7\/32/)
    await assertFits(page, 'Party')
    await tap('Items')
    await assertFits(page, 'Items')
    assert.ok(await button('Use item').isDisabled())
    await target('Green Dragon').tap()
    assert.match(await text('.fg-preview'), /HP 39 → 44 ↑ \+5/)
    await target('Bee-Bee').tap()
    assert.match(await text('.fg-preview'), /HP 7 → 25 ↑ \+18/)
    await tap('Use on Bee-Bee')
    assert.match(await text('.fg-choice[aria-pressed=true]'), /Healing Potion × 2/)
    assert.ok(await button('Use item').isDisabled(), 'the next potion needs its own choice')
    await tap('Party')
    assert.match(await row('Bee-Bee').innerText(), /25\/32/)
  })

  test(`walkthroughs 2 to 4: compare, equip and take off gear at ${describe(viewport)}`, async t => {
    const page = await openPreview(t, { viewport })
    const { button, tap, row, target, choice, gem, line, popup, text } = menu(page)
    await tap('Menu')
    await row('Baba Bunny').tap()
    await assertFits(page, 'Status')
    await gem.tap()
    await choice('Fire Gem').tap()
    await assertFits(page, 'Comparison')
    assert.match(await text('.fg-line:nth-child(1)'), /Attack 21 → 24 ↑ \+3/)
    assert.match(await text('.fg-line:nth-child(2)'), /Max MP 28 → 24 ↓ −4/)
    assert.equal(await page.locator('.fg-loss').count(), 0, 'current MP stays at 19')
    assert.match(await text('.fg-compare'), /Basic hits restore 1 MP\..*Basic hits burn foes/)
    await line('Attack').tap()
    assert.match((await popup.innerText()).replace(/\s+/g, ' '), /19 \+ 2 = 21.*19 \+ 5 = 24/)
    await tap('Close')
    assert.ok(await line('Attack').evaluate(el => el === document.activeElement), 'focus returns to the stat')
    await tap('Cancel')
    assert.match(await gem.innerText(), /Tide Gem/)

    await tap('Items', 'Gems')
    await choice('Fire Gem').tap()
    await target('Baba Bunny').tap()
    assert.equal(await choice('Fire Gem').getAttribute('aria-pressed'), 'true')
    await tap('Equip Fire Gem')
    assert.equal(await choice('Fire Gem').count(), 0)
    assert.equal(await choice('Tide Gem').count(), 1)
    assert.deepEqual(await page.locator('.fg-target .fg-slot').allInnerTexts(), ['Fire Gem', 'Honey Gem', 'Mist Gem'])
    await tap('Ribbons')
    await choice('Snow Ribbon').tap()
    await target('Baba Bunny').tap()
    await tap('Party')
    assert.match(await row('Baba Bunny').innerText(), /Star Ribbon/, 'switching tabs discards the preview')

    await tap('Items', 'Gems')
    await choice('Tide Gem').tap()
    await target('Baba Bunny').tap()
    await tap('Equip Tide Gem', 'Supplies')
    await choice('Mana Potion').tap()
    await target('Baba Bunny').tap()
    await tap('Use on Baba Bunny', 'Party')
    assert.match(await row('Baba Bunny').innerText(), /28\/28/)
    await row('Baba Bunny').tap()
    await gem.tap()
    await tap('No Gem')
    assert.match(await text('.fg-lines'), /Attack 21 → 19 ↓ −2.*Max MP 28 → 22 ↓ −6/)
    assert.match(await text('.fg-loss'), /Current MP 28 → 22 ↓ −6/)
    await tap('Take off Gem')
    assert.match(await gem.innerText(), /No Gem/)
    await gem.tap()
    await choice('Tide Gem').tap()
    await tap('Equip Tide Gem')
    assert.match(await text('.fg-vital .meter-mp'), /22\/28/, 'the higher maximum does not refill MP')
    assert.ok(await button('Back to Party').isVisible())
  })
}

for (const tab of ['System', 'Adventure']) {
  test(`double tap on ${tab} → Back to battle leaves Baba's turn untouched`, async t => {
    const page = await openGame(t, { save: lotusGame({ encounter: 'practice_sparring' }).save() })
    const { button, tap, text } = menu(page)
    await tap(/^Continue/, 'Ready')
    await button('Attack').waitFor()
    const before = await text('.battle-panel')
    await tap('Menu', tab)
    const again = await doubleTap(page, button('Back to battle'))
    assert.equal(await page.locator('.menu-root, .battle[inert]').count(), 0)
    assert.equal(await text('.battle-panel'), before, 'the second tap must not choose Defend')
    if (tab === 'System') {
      await page.waitForTimeout(300)
      await again()
      assert.match(await text('.battle-message'), /ready to block/, 'Defend is under the footer and still works')
    } else {
      await tap('Attack')
      assert.ok(await page.locator('.figure-enemy.is-target').isVisible(), 'another command works immediately')
    }
  })
}

for (const exit of ['Back to game', 'Close Menu']) {
  test(`double tap on ${exit} over a walkable map tile leaves Baba in place`, async t => {
    const save = lotusGame().save()
    save.state.at = { map: 'lotus_village', x: 13, y: 12, dir: 'down' }
    const page = await openGame(t, { save })
    const { button, tap } = menu(page)
    const position = async () => {
      await tap('Menu', 'System', 'Save now')
      const at = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).state.at, storageKeys.save)
      await page.keyboard.press('Escape')
      return at
    }
    await tap(/^Continue/, 'Menu', 'Adventure')
    // The left edge of Close extends beyond the HUD button onto the canvas.
    const again = await doubleTap(page, button(exit), exit === 'Close Menu' ? 12 : undefined)
    await page.waitForTimeout(300)
    assert.deepEqual(await position(), save.state.at)
    const hud = await page.locator('.hud').elementHandle()
    await again()
    await page.waitForFunction(el => !el.isConnected, hud, { timeout: 3000 })
    assert.notDeepEqual(await position(), save.state.at, 'a deliberate tap at the same spot walks')
  })
}

test('double taps open Menu once and spend just one potion; a separate choice works immediately', async t => {
  const page = await openGame(t, { save: lotusGame({ hp: 1, mp: 1 }).save() })
  const { button, tap, choice, text } = menu(page)
  await tap(/^Continue/)
  await doubleTap(page, button('Menu'))
  assert.ok(await button('Party').isVisible())
  await tap('Items')
  await doubleTap(page, button('Use on Baba Bunny'))
  assert.match(await text('.fg-choice[aria-pressed=true]'), /Sm Healing Potion × 1/)
  assert.match(await text('.fg-preview'), /HP 19 → 37/)
  await choice('Small Mana Potion').tap()
  await tap('Use on Baba Bunny')
  assert.equal(await choice('Small Mana Potion').count(), 0)
})

test('walkthrough 5: treasures show their price and leave the coins alone', async t => {
  const page = await openPreview(t)
  const { tap, text } = menu(page)
  await tap('Menu')
  assert.match(await text('.fg-coins'), /Coins 1,248/)
  await tap('Items', 'Treasures')
  assert.match(await text('.fg-detail'), /Sea Glass.*In Items 3.*Sell price each 15 coins/)
  assert.match(await text('.fg-coins'), /1,248/)
})

for (const viewport of sizes) {
  test(`walkthrough 6: the battle menu only looks, and returns to the same turn at ${describe(viewport)}`, async t => {
    const page = await openPreview(t, { viewport, query: '?mode=battle' })
    const { button, tap, row, target, choice, gem, popup, text } = menu(page)
    await tap('Ready')
    await page.locator('.command', { hasText: 'Skills' }).tap()
    const option = page.locator('.option', { hasText: 'Quick Sting' })
    await option.tap()
    const aim = page.locator('.figure-enemy.is-target')
    await aim.waitFor()
    const battle = () => page.evaluate(() => {
      const copy = document.querySelector('.battle').cloneNode(true)
      copy.removeAttribute('inert')
      return copy.outerHTML
    })
    const before = await battle()
    await tap('Menu')
    await row('Baba Bunny').tap()
    await page.locator('.fg-skill', { hasText: 'Cozy Breath' }).tap()
    assert.match(await popup.innerText(), /View only during battle/)
    assert.equal(await popup.getByRole('button').count(), 1, 'only Close')
    await tap('Close')
    await gem.tap()
    await choice('Fire Gem').tap()
    assert.match(await text('.fg-lines'), /21 → 24/)
    assert.equal(await page.locator('.fg .is-prime').count(), 0)
    await tap('Items')
    await target('Bee-Bee').tap()
    assert.match(await text('.fg-preview'), /HP 7 → 25/)
    assert.equal(await page.locator('.fg .is-prime').count(), 0)
    await tap('System')
    assert.match(await text('.fg-split'), /View only during battle.*after the battle/)
    for (const name of ['Save', 'Load', 'Settings', 'Title screen', 'Save now']) assert.equal(await button(name).count(), 0, name)
    await closeMenu(page)
    assert.equal(await battle(), before, 'the same turn, prompt and target choice')
    await page.keyboard.press('Escape')
    await option.waitFor()
    await option.tap()
    await aim.tap()
    await page.locator('.battle-message', { hasText: 'Bee-Bee used Quick Sting.' }).waitFor()
  })
}

test('the battle menu shows live HP and MP, and waits for an animation to finish', async t => {
  const page = await openPreview(t, { query: '?mode=battle' })
  const { tap, row } = menu(page)
  await tap('Ready')
  await page.locator('.command', { hasText: 'Skills' }).tap()
  await page.locator('.option', { hasText: 'Honey Drop' }).tap()
  await page.locator('.figure-hero.is-target', { hasText: 'Green Dragon' }).tap()
  await page.locator('.battle-menu').tap()
  await page.locator('.fg').waitFor()
  assert.ok(await page.locator('.battle .options, .battle .command').count() > 0, 'a turn is waiting')
  assert.match(await row('Bee-Bee').innerText(), /9\/16/)
  const shown = await page.locator('.battle-status .meter-hp .meter-value').allInnerTexts()
  assert.deepEqual(await page.locator('.fg-row .meter-hp .meter-value').allInnerTexts(), shown)
})

test('field healing costs MP, previews the real result and never helps somebody at full health', async t => {
  const page = await openPreview(t)
  const { button, tap, row, popup, target, text } = menu(page)
  await tap('Menu')
  await row('Baba Bunny').tap()
  await page.locator('.fg-skill', { hasText: 'Cozy Breath' }).tap()
  assert.match(await text('.fg-popup'), /MP cost 4 MP.*19 \/ 28.*4 uses with current MP.*HP 42 → 56 ↑ \+14/)
  await tap('Use on Baba Bunny')
  assert.equal(await popup.count(), 0)
  assert.match(await text('.fg-vital .meter-hp'), /56\/56/)
  assert.match(await text('.fg-vital .meter-mp'), /15\/28/)
  await page.locator('.fg-skill', { hasText: 'Cozy Breath' }).tap()
  assert.ok(await button('Use on Baba Bunny').isDisabled())
  await tap('Close')
  await page.locator('.fg-skill', { hasText: 'Ear Thump' }).tap()
  assert.equal(await popup.getByRole('button').count(), 1, 'an attack has no target in the field')
  await tap('Close')
  await page.locator('.fg-hero', { hasText: 'Bee-Bee' }).tap()
  await page.locator('.fg-skill', { hasText: 'Honey Drop' }).tap()
  await target('Green Dragon').tap()
  assert.match(await text('.fg-preview'), /HP 39 → 44 ↑ \+5/)
  await tap('Use on Green Dragon')
  await page.locator('.fg-hero', { hasText: 'Green Dragon' }).tap()
  assert.match(await text('.fg-vital .meter-hp'), /44\/44/)
})

test('Honey Drop explains insufficient MP for wounded allies and still identifies full HP', async t => {
  const page = await openPreview(t)
  const { button, tap, row, target, text } = menu(page)
  await tap('Menu')
  await row('Bee-Bee').tap()
  const honey = page.locator('.fg-skill', { hasText: 'Honey Drop' })
  for (const name of ['Green Dragon', 'Baba Bunny', 'Bee-Bee']) {
    await honey.tap()
    await target(name).tap()
    await tap(`Use on ${name}`)
  }
  assert.match(await text('.fg-vital .meter-mp'), /1\/16/)
  await honey.tap()
  for (const name of ['Baba Bunny', 'Bee-Bee', 'Green Dragon']) {
    const full = name === 'Green Dragon'
    assert.equal(await target(name).locator('.fg-change').textContent(), full ? 'Full' : 'Not enough MP.')
    await target(name).tap()
    assert.equal(await text('.fg-preview'), full ? 'Full HP' : 'Not enough MP.')
    assert.ok(await button(`Use on ${name}`).isDisabled())
  }
  await tap('Close')
  assert.match(await text('.fg-vital .meter-mp'), /1\/16/)
})

test('the ally healing preview stays readable and reachable with the Largest text', async t => {
  const page = await openPreview(t)
  const { button, tap, row, popup, target, text } = menu(page)
  await tap('Menu', 'System', 'Settings')
  await page.getByRole('radio', { name: 'Largest' }).tap()
  await tap('Party')
  await row('Bee-Bee').tap()
  await page.locator('.fg-skill', { hasText: 'Honey Drop' }).tap()
  for (const [width, height] of [[1280, 800], [800, 1280], [600, 1024]]) {
    await page.setViewportSize({ width, height })
    const at = `${width}×${height}`
    for (const [name, change] of [['Baba Bunny', /HP 42 → 54 ↑ \+12/], ['Bee-Bee', /HP 7 → 19 ↑ \+12/], ['Green Dragon', /HP 39 → 44 ↑ \+5/]]) {
      await target(name).tap()
      assert.match(await text('.fg-popup .fg-preview'), change, `${name} at ${at}`)
      assert.ok(await button(`Use on ${name}`).isEnabled(), `${name} at ${at}`)
    }
    const problems = await popup.evaluate(async dialog => {
      const found = []
      const targets = [...dialog.querySelectorAll('.fg-target')]
      if (targets.length !== 3) found.push(`${targets.length} targets`)
      for (const card of targets) {
        const name = card.querySelector('.fg-name').textContent
        const edge = card.getBoundingClientRect()
        const parts = ['.fg-art', '.fg-name', '.meter-label', '.meter-track', '.meter-value', '.fg-change'].map(part => {
          const el = card.querySelector(part)
          if (!el) { found.push(`${name} has no ${part}`); return null }
          // Measure the words themselves, which can spill out of their box.
          const range = document.createRange()
          range.selectNodeContents(el)
          const box = el.textContent.trim() ? range.getBoundingClientRect() : el.getBoundingClientRect()
          if (!box.width || !box.height) found.push(`${name}: ${part} is not showing`)
          if (box.left < edge.left - 1 || box.right > edge.right + 1 || box.top < edge.top - 1 || box.bottom > edge.bottom + 1) found.push(`${name}: ${part} leaves its card`)
          return { part, box }
        }).filter(Boolean)
        parts.forEach((a, i) => parts.slice(i + 1).forEach(b => {
          const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left)
          const down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top)
          if (across > 1 && down > 1) found.push(`${name}: ${a.part} overlaps ${b.part}`)
        }))
      }
      const body = dialog.querySelector('.fg-popup-body')
      if (body.scrollWidth > body.clientWidth + 1) found.push('the popup scrolls sideways')
      for (const control of dialog.querySelectorAll('button')) {
        control.scrollIntoView({ block: 'nearest' })
        await new Promise(requestAnimationFrame)
        const box = control.getBoundingClientRect()
        const label = control.textContent.trim()
        if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) found.push(`${label} is off the screen`)
        if (box.height < 43.5 || box.width < 43.5) found.push(`${label} is ${Math.round(box.width)}×${Math.round(box.height)}`)
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        if (!control.contains(hit)) found.push(`${label} is covered`)
      }
      return found
    })
    assert.deepEqual(problems, [], at)
  }
  const fill = await target('Bee-Bee').locator('.meter.is-low .meter-fill').evaluate(el => getComputedStyle(el).backgroundImage)
  assert.match(fill, /rgb\(255, 160, 132\).*rgb\(214, 75, 57\)/, 'a low meter uses the menu colors')
  await tap('Use on Green Dragon')
  assert.equal(await popup.count(), 0)
  assert.match(await text('.fg-vital .meter-mp'), /9\/16/)
})

test('a hero can take off gear with no spares, and an empty slot explains itself', async t => {
  const page = await openPreview(t, { query: '?spares=no&party=2' })
  const { tap, row, gem, popup, text } = menu(page)
  await tap('Menu')
  assert.equal(await page.locator('.fg-row').count(), 2)
  await row('Bee-Bee').tap()
  await gem.tap()
  assert.match(await text('.fg-compare'), /Equipped Honey Gem.*Selected No Gem/)
  await tap('Take off Gem')
  await gem.tap()
  await tap('Equip Honey Gem', 'Items', 'Gems')
  assert.match(await text('.fg-detail'), /No spares right now/)
  await tap('Party')
  await row('Baba Bunny').tap()
  assert.equal(await popup.count(), 0)
})

test('explanations, Escape and the keyboard go up one level at a time', async t => {
  const page = await openPreview(t)
  const { tap, row, popup, text } = menu(page)
  await tap('Menu')
  await row('Green Dragon').tap()
  await page.locator('.fg-stat', { hasText: 'Magic' }).tap()
  assert.match(await text('.fg-popup'), /Magic makes magical attacks stronger.*24 \+ 0 = 24/)
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'detached' })
  await page.locator('.fg-stat', { hasText: 'Max MP' }).tap()
  assert.match(await text('.fg-popup'), /Mist Gem \+8.*30 \+ 8 = 38/)
  await page.keyboard.press('Escape')
  await page.locator('.fg-vital').nth(2).tap()
  assert.match(await text('.fg-popup'), /100 − 83 = 17 XP to go/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  assert.ok(await row('Green Dragon').evaluate(el => el === document.activeElement))
  await page.keyboard.press('Escape')
  await page.locator('.hud').waitFor()
  // The menu always opens on Party.
  await tap('Menu', 'Adventure')
  assert.match(await text('.fg-detail'), /Current goal Two Planks and a Box of Nails Go north from the village/)
  await page.locator('.fg-choice', { hasText: 'Two Planks' }).tap()
  assert.equal(await page.locator('.fg-journal li.is-done').count(), 9)
  await closeMenu(page)
  await tap('Menu')
  assert.equal(await page.locator('.fg-tab[aria-current]').innerText(), 'Party')
})

test('a long gear list scrolls alone and keeps its place', async t => {
  const page = await openPreview(t)
  const { tap, target, choice } = menu(page)
  await tap('Menu', 'Items', 'Gems')
  await choice('Dawn Gem').tap()
  const place = () => page.locator('.fg-list').evaluate(el => el.scrollTop)
  const before = await place()
  await target('Bee-Bee').tap()
  await tap('Cancel')
  assert.equal(await place(), before)
  assert.equal(await choice('Dawn Gem').getAttribute('aria-pressed'), 'true')
  assert.ok(await target('Bee-Bee').evaluate(el => el === document.activeElement))
  assert.equal(await page.locator('.fg-body').evaluate(el => el.scrollTop), 0)
})

for (const viewport of sizes) {
  test(`the real game keeps its three slots, five stats and camera offline at ${describe(viewport)}`, async t => {
    const save = lotusGame({ level: 4, hp: 20, gear: { hat: 'star_bonnet', charm: 'patchwork_charm' }, bag: { clover_cookie: 1, straw_sunhat: 1, pearl_pebble: 2, home_bell: 1 } }).save()
    save.state.at = { map: 'lotus_village', x: 11, y: 12, dir: 'down' }
    const page = await openGame(t, { save, viewport })
    const { button, tap, row, choice, text } = menu(page)
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.context().setOffline(true)
    assert.ok((await page.reload()).fromServiceWorker())
    await tap(/^Continue/)
    await button('Menu').waitFor()
    const canvas = () => page.locator('#world canvas').evaluate(el => el.toDataURL())
    const world = await canvas()
    await tap('Menu')
    const fonts = ['700 20px Fraunces', '700 20px Nunito', '400 20px Nunito']
    assert.deepEqual(await page.evaluate(fonts => Promise.all(fonts.map(async font =>
      (await document.fonts.load(font)).map(face => face.status))), fonts), fonts.map(() => ['loaded']), 'fonts load offline')
    assert.equal(await canvas(), world, 'the camera stays put')
    await assertFits(page, 'Party')
    await row('Baba Bunny').tap()
    await assertFits(page, 'Status')
    assert.equal(await page.locator('.fg-stat').count(), 5)
    assert.equal(await page.locator('.fg-gearlink').count(), 3)
    await tap(/^Hat/)
    assert.match(await text('.fg-lines'), /Defense .* ↓ −2.*Max HP .* ↓ −4.*Max MP .* ↓ −3/)
    await assertFits(page, 'Comparison')
    await tap("Equip Sailor's Cap", 'Items')
    await assertFits(page, 'Items')
    assert.deepEqual(await page.locator('.fg-cats button').allInnerTexts(), ['Supplies', 'Hats', 'Tools', 'Charms', 'Treasures'])
    await choice('Phoenix Feather').tap()
    assert.match(await text('.fg-detail'), /works by itself/)
    await tap('Hats')
    assert.equal(await choice("Captain's Hat").count(), 1)
    await tap('System')
    await assertFits(page, 'System')
    await tap('Save now')
    await page.getByText('Saved in Honeyblossom Village.', { exact: true }).waitFor()
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKeys.save)
    assert.equal(saved.version, 3)
    assert.deepEqual(saved.state.party[0].gear, { hat: 'straw_sunhat', charm: 'patchwork_charm' })
    await closeMenu(page)
    assert.equal(await canvas(), world)
  })
}

test('Load asks first, then brings back the saved game', async t => {
  const page = await openGame(t, { save: lotusGame({ hp: 20 }).save() })
  const { tap, button, row } = menu(page)
  await tap(/^Continue/, 'Menu', 'Items', 'Use on Baba Bunny', 'System', 'Load', 'Load game')
  await tap('Keep playing')
  await tap('Party')
  assert.match(await row('Baba Bunny').innerText(), /38\/38/)
  await tap('System', 'Load', 'Load game')
  await page.locator('dialog.ask').getByRole('button', { name: 'Load game' }).tap()
  await button('Menu').waitFor()
  await tap('Menu')
  assert.match(await row('Baba Bunny').innerText(), /20\/38/)
})

test('every menu page fits with the Largest text on small and large tablets', async t => {
  const page = await openPreview(t)
  const { tap, row, gem } = menu(page)
  await tap('Menu', 'System', 'Settings')
  await page.getByRole('radio', { name: 'Largest' }).tap()
  for (const [width, height] of [[1280, 800], [800, 1280], [1024, 600], [600, 1024]]) {
    await page.setViewportSize({ width, height })
    const at = `${width}×${height}`
    for (const tab of ['Party', 'Items', 'Adventure', 'System']) {
      await tap(tab)
      await assertFits(page, `${tab} at ${at}`, { fixed: false })
    }
    await tap('Party')
    await row('Baba Bunny').tap()
    await assertFits(page, `Status at ${at}`, { fixed: false })
    await gem.tap()
    await assertFits(page, `Comparison at ${at}`, { fixed: false })
  }
})
