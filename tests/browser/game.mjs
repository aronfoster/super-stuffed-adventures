import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

/** Open the production build in a disposable touch browser, optionally with a saved game. */
export async function openGame(t, { save, viewport = { width: 1280, height: 800 } } = {}) {
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build before the browser tests.')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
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
  const localStorage = save ? [{ name: 'super-stuffed-adventures.lotus.save', value: JSON.stringify(save) }] : []
  const context = await browser.newContext({
    viewport, hasTouch: true, reducedMotion: 'reduce',
    storageState: { cookies: [], origins: [{ origin, localStorage }] },
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`)
  })
  await page.goto(origin)
  return page
}
