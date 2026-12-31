import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

/** Open the production build in a disposable touch browser, optionally with a saved game. */
export async function openGame(t, { save, viewport = { width: 1280, height: 800 } } = {}) {
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build before the browser tests.')
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
  t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`
  const browser = await chromium.launch(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : { channel: 'chrome' })
  t.after(() => browser.close())
  const localStorage = save ? [{ name: 'super-stuffed-adventures.lotus.save', value: JSON.stringify(save) }] : []
  const context = await browser.newContext({
    viewport, hasTouch: true, reducedMotion: 'reduce',
    storageState: { cookies: [], origins: [{ origin, localStorage }] },
  })
  const page = await context.newPage()
  await page.goto(origin)
  return page
}
