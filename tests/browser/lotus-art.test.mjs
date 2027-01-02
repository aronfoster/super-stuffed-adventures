import assert from 'node:assert/strict'
import test from 'node:test'
import { openGame } from './game.mjs'

test('the title, story and every sprite sheet are available after an offline reload', async t => {
  const page = await openGame(t)
  const start = page.getByRole('button', { name: 'New Game', exact: true })
  await start.waitFor()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.context().setOffline(true)
  assert.ok((await page.reload()).fromServiceWorker())
  await start.tap()
  const illustration = page.locator('.cutscene')
  await illustration.evaluate(image => image.decode())
  assert.equal(await illustration.getAttribute('src'), '/lotus-opening.png')
  for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]) {
    await page.setViewportSize(viewport)
    const art = await illustration.boundingBox()
    const text = await page.locator('.speech').boundingBox()
    assert.ok(art.height > 0 && art.y + art.height <= text.y && text.y + text.height <= viewport.height)
    assert.equal(await illustration.evaluate(image => getComputedStyle(image).objectFit), 'contain')
  }

  // Decode even the frames reserved for later maps. Transparent gutters prevent atlas bleed.
  const problems = await page.evaluate(async () => {
    const issues = []
    const rows = { scenery: 4, field: 5, party: 4, villagers: 3, enemies: 3, props: 5, effects: 1, boss: 1 }
    const landscape = { environment: [256, 256], edges: [80, 120], village: [128, 160], decor: [256, 176] }
    for (const name of [...Object.keys(rows), ...Object.keys(landscape), 'title', 'ending', 'temptation', 'cove', 'meadow', 'grove', 'boathouse']) {
      const image = new Image()
      image.src = '/lotus-' + name + '.png'
      await image.decode()
      if (landscape[name]) {
        const [w, h] = landscape[name]
        if (image.width !== w || image.height !== h) issues.push(name)
      }
      if (!rows[name]) continue
      const size = name === 'field' || name === 'scenery' ? 32 : name === 'boss' ? 96 : 64
      if (image.width !== size * 4 || image.height !== size * rows[name]) issues.push(name)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      for (let i = 0; i < 4 * rows[name]; i++) {
        ctx.clearRect(0, 0, size, size)
        ctx.drawImage(image, -(i % 4) * size, -Math.floor(i / 4) * size)
        const rgba = ctx.getImageData(0, 0, size, size).data
        if (!rgba.some((v, j) => j % 4 === 3 && v)) issues.push(name + ' blank ' + i)
        if (rgba[3] || rgba[4 * size - 1]) issues.push(name + ' opaque corner ' + i)
      }
    }
    return issues
  })
  assert.deepEqual(problems, [])
})
