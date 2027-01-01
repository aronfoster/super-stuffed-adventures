import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { storageKeys } from '../../src/data/index.ts'

/** Open the production build in a disposable touch browser, optionally with a saved game and settings. */
export async function openGame(t, options) {
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build before the browser tests.')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  const { page, origin } = await openPage(t, server, options)
  await page.goto(origin)
  return page
}

/** Close the menu from any of its screens. It ignores the second half of a double tap on Menu. */
export async function closeMenu(page) {
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Close Menu', exact: true }).tap()
  await page.locator('.fg').waitFor({ state: 'detached' })
}

/** Take ownership of a loopback Vite server. The caller chooses where to navigate. */
export async function openPage(t, server, { save, settings, viewport = { width: 1280, height: 800 } } = {}) {
  const errors = []
  let browser
  t.after(async () => {
    try {
      await browser?.close()
    } finally {
      await server.close()
    }
    assert.deepEqual(errors, [])
  })
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' })
  const localStorage = Object.entries({ save, settings }).filter(([, value]) => value)
    .map(([key, value]) => ({ name: storageKeys[key], value: JSON.stringify(value) }))
  const context = await browser.newContext({
    viewport, hasTouch: true, reducedMotion: 'reduce',
    storageState: { cookies: [], origins: [{ origin, localStorage }] },
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  })
  return { page, origin }
}
