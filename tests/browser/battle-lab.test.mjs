import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { data, storageKeys } from '../../src/data/index.ts'
import { openPage } from './game.mjs'

async function lab(t) {
  const server = await createServer({
    cacheDir: 'node_modules/.vite-battle-lab',
    server: { host: '127.0.0.1', port: 0, watch: null },
  })
  await server.listen()
  const { page, origin } = await openPage(t, server)
  const button = name => page.getByRole('button', { name, exact: true })
  return { page, button, url: `${origin}/tools/battle.html` }
}

test('the dev form lists the game data, rejects invalid links and starts a chosen encounter', async t => {
  const { page, button, url } = await lab(t)
  await page.setViewportSize({ width: 800, height: 1280 })
  for (const query of [
    'encounter=constructor', 'hp=5', 'encounter=practice_sparring&hp=0',
    'encounter=practice_sparring&mp=17', 'encounter=practice_sparring&hp=1.5',
    'encounter=practice_sparring&mp=0&mp=1', 'encounter=practice_sparring&item=pearl_pebble',
  ]) {
    await page.goto(`${url}?${query}`)
    await page.getByRole('alert').waitFor()
    assert.equal(await page.locator('#world canvas').count(), 0)
  }

  await page.goto(`${url}#debug`)
  const encounter = page.getByLabel('Encounter')
  assert.deepEqual(await encounter.locator('option').evaluateAll(options => options.map(o => o.value)),
    Object.keys(data.encounters))
  await encounter.selectOption('wild_grove_dew')
  await page.getByLabel('MP').fill('0')
  await page.getByLabel('Extra item').selectOption('mint_tea')
  await button('Start battle').tap()
  await button('Ready').waitFor()
  assert.equal(page.url(), `${url}?encounter=wild_grove_dew&mp=0&item=mint_tea#debug`)
  assert.equal(await page.locator('.battle-message').innerText(), data.encounters.wild_grove_dew.intro)
  assert.deepEqual(await page.locator('.battle-status .meter-value').allTextContents(), ['38/38', '0/16'])
  await page.getByRole('link', { name: 'Change setup' }).tap()
  await button('Start battle').waitFor()
})

test('a direct battle link restarts cleanly and keeps autosaves and settings in memory', async t => {
  const { page, button, url } = await lab(t)
  const link = `${url}?encounter=practice_sparring&hp=1&mp=2&item=sun_berry_tart#debug`
  const saved = {
    [storageKeys.save]: 'existing save',
    [storageKeys.save + '.backup']: 'previous save',
    [storageKeys.settings]: JSON.stringify({ textSize: 'largest' }),
  }
  await page.addInitScript(values => {
    if (!localStorage.length) Object.assign(localStorage, values)
    // Detect reads too, even if the store catches the exception.
    for (const method of ['getItem', 'setItem', 'removeItem', 'clear']) {
      Storage.prototype[method] = () => console.error(`Unexpected storage call: ${method}`)
    }
  }, saved)
  const logs = []
  page.on('console', message => {
    if (message.text().startsWith('[ssa] action')) logs.push(message.text())
  })
  async function checkIntro() {
    await button('Ready').waitFor()
    assert.equal(page.url(), link)
    assert.equal(await page.locator('html').getAttribute('data-text'), 'normal')
    assert.deepEqual(await page.locator('.battle-status .meter-value').allTextContents(), ['1/38', '2/16'])
  }
  await page.goto(link)
  await checkIntro()
  await button('Ready').tap()
  await button('Items').tap()
  await button(/^Sun-Berry Tart/).tap()
  for (let i = 0; i < 2; i++) {
    await button('Attack').tap()
    await page.locator('.figure-enemy').tap()
  }
  await button('Next').tap()
  await button('Menu').waitFor()
  assert.ok(logs.some(line => line.includes('sun_berry_tart')))
  // The map is saveable, so hiding the document also exercises the visibility handler.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await button('Menu').tap()
  await button('Settings').tap()
  await page.getByRole('radio', { name: 'Large', exact: true }).tap()
  assert.equal(await page.locator('html').getAttribute('data-text'), 'large')
  assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), saved)
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0)
  await button('Restart').tap()
  await checkIntro()
})
