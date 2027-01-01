import assert from 'node:assert/strict'
import test from 'node:test'
import { storageKeys } from '../../src/data/index.ts'
import { SAVE_VERSION } from '../../src/engine/index.ts'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true })
const slots = page => page.evaluate(key => [
  localStorage.getItem(key), localStorage.getItem(key + '.backup'),
], storageKeys.save)

async function otherTab(page) {
  const other = await page.context().newPage()
  await other.goto(page.url())
  return other
}

async function reloadOffline(page) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.context().setOffline(true)
  const response = await page.reload()
  assert.ok(response.fromServiceWorker())
}

async function hide(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

async function saveNow(page) {
  await button(page, 'Save').tap()
  await button(page, 'Save now').tap()
}

// Healing gives us a visible difference between the two saves, even on the same map.
async function healInOtherTab(page) {
  const other = await otherTab(page)
  await button(other, /^Continue/).tap()
  await button(other, 'Menu').tap()
  await button(other, 'Bag').tap()
  await button(other, /^Use Sm Healing Potion/).tap()
  await saveNow(other)
  const saved = await slots(other)
  assert.deepEqual(saved.map(text => JSON.parse(text).state.party[0].hp), [38, 20])
  return saved
}

test('Continue from an open title resumes the other tab’s latest save offline', { timeout: 30000 }, async t => {
  const page = await openGame(t, { save: lotusGame({ hp: 20 }).save() })
  await reloadOffline(page)
  await button(page, /^Continue/).waitFor()
  await healInOtherTab(page)
  await button(page, /^Continue/).tap()
  await button(page, 'Menu').waitFor()
  assert.ok(await page.getByText('38/38', { exact: true }).isVisible())
})

test('New Game asks before replacing a save made since the title opened', { timeout: 30000 }, async t => {
  const page = await openGame(t)
  await button(page, 'New Game').waitFor()
  await page.clock.install()
  const other = await otherTab(page)
  await button(other, 'New Game').tap()
  const next = button(other, /^(Next|Go on)$/)
  while (await next.isVisible()) {
    await other.clock.fastForward(1000) // Advance past the story’s double-tap guard.
    await next.tap()
  }
  await button(other, 'Menu').tap()
  await saveNow(other)
  const saved = await slots(other)
  assert.ok(saved[0])
  await button(page, 'New Game').tap()
  assert.ok(await button(page, 'Start new').isVisible())
  await button(page, 'Keep my game').tap()
  assert.deepEqual(await slots(page), saved)
})

for (const action of ['Save now', 'hide']) {
  test(`${action} in a stale game protects both saves and offers to reload`, async t => {
    const page = await openGame(t, { save: lotusGame({ hp: 20 }).save() })
    await button(page, /^Continue/).tap()
    await button(page, 'Menu').waitFor()
    const saved = await healInOtherTab(page)
    if (action === 'hide') await hide(page)
    else {
      await button(page, 'Menu').tap()
      await saveNow(page)
    }
    assert.deepEqual(await slots(page), saved)
    await button(page, 'Reload save').tap()
    await button(page, 'Menu').waitFor()
    assert.ok(await page.getByText('38/38', { exact: true }).isVisible())
    assert.deepEqual(await slots(page), saved)
  })
}

async function replacePrimary(page, primary) {
  return page.evaluate(({ key, primary }) => {
    const backup = localStorage.getItem(key)
    localStorage.setItem(key + '.backup', backup)
    localStorage.setItem(key, primary)
    return [primary, backup]
  }, { key: storageKeys.save, primary })
}

test('a newer save with a readable backup survives hiding and an offline reload', { timeout: 30000 }, async t => {
  const page = await openGame(t, { save: lotusGame().save(), viewport: { width: 800, height: 1280 } })
  await button(page, /^Continue/).tap()
  await button(page, 'Menu').waitFor()
  const other = await otherTab(page)
  const newer = { ...lotusGame({ level: 4 }).save(), version: SAVE_VERSION + 1 }
  const saved = await replacePrimary(other, JSON.stringify(newer))
  await hide(page)
  assert.deepEqual(await slots(page), saved)

  async function checkTitle() {
    await page.getByRole('navigation', { name: 'Title menu' }).waitFor()
    assert.ok(await page.getByRole('alert').filter({ hasText: /update the game/i }).isVisible())
    assert.equal(await button(page, /^(Continue|New Game)/).count(), 0)
    await hide(page)
    assert.deepEqual(await slots(page), saved)
  }
  await page.reload()
  await checkTitle()
  await reloadOffline(page)
  await checkTitle()
})

test('corrupt JSON still offers the backup and lets the player save again', async t => {
  const page = await openGame(t, { save: lotusGame({ level: 4 }).save() })
  const [, backup] = await replacePrimary(page, '{')
  await page.reload()
  await button(page, /^Continue/).waitFor()
  assert.ok(await page.getByRole('status').filter({ hasText: /older/i }).isVisible())
  await button(page, /^Continue/).tap()
  await button(page, 'Menu').tap()
  await saveNow(page)
  const [primary, previous] = await slots(page)
  assert.deepEqual(JSON.parse(primary).state, JSON.parse(backup).state)
  assert.equal(previous, backup)
})

for (const action of ['Save now', 'Keep playing']) {
  test(`a save that works before ${action} lets the next failure warn again`, async t => {
    const page = await openGame(t, { save: lotusGame().save() })
    const notice = page.locator('#notices .notice')
    const setFull = full => page.evaluate(full => {
      if (full) Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
      else Storage.prototype.setItem = window.workingSetItem
    }, full)
    // Hiding the game autosaves. Leaving the menu clears the old notice.
    async function autosaveFails({ warns }) {
      assert.equal(await notice.count(), 0)
      const saved = await slots(page)
      await hide(page)
      assert.deepEqual(await slots(page), saved)
      assert.deepEqual(await notice.allInnerTexts(),
        warns ? ['This tablet is out of storage space. Free some space, then save again.'] : [])
    }
    await page.evaluate(() => { window.workingSetItem = Storage.prototype.setItem })
    await button(page, /^Continue/).tap()
    await button(page, 'Menu').waitFor()

    await setFull(true)
    await autosaveFails({ warns: true })
    await button(page, 'Menu').tap()
    await button(page, 'Back').tap()
    await autosaveFails({ warns: false })

    await setFull(false)
    const before = await slots(page)
    await button(page, 'Menu').tap()
    if (action === 'Save now') {
      await saveNow(page)
      await page.getByRole('status').filter({ hasText: /^Saved in / }).waitFor()
    } else {
      await button(page, 'Save').tap()
      await button(page, 'Title screen').tap()
      await page.getByText('Your game is saved.', { exact: true }).waitFor()
      await button(page, 'Keep playing').tap()
    }
    assert.notDeepEqual(await slots(page), before)
    await button(page, 'Back').tap()

    await setFull(true)
    await autosaveFails({ warns: true })
  })
}
