import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { build, preview } from 'vite'
import { colors, picture } from '../fixtures/shapes/game.ts'
import { openPage } from './game.mjs'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const fixture = 'tests/fixtures/shapes/'
// Everything a game may share. Content such as src/data/ and src/art/ must stay out.
const runtime = ['src/launch.ts', 'src/engine/', 'src/map/', 'src/ui/']

/** Build the fixture away from dist, without public files. Returns every repository module it reaches. */
async function buildShapes(outDir) {
  let modules = []
  await build({
    configFile: false, root: join(repo, fixture), publicDir: false, logLevel: 'error',
    build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: Infinity },
    plugins: [{
      name: 'module-graph',
      // The resolved graph also holds modules that tree shaking later drops.
      buildEnd() { modules = [...this.getModuleIds()] },
    }],
  })
  return modules.map(id => relative(repo, id.split('?')[0]).replaceAll('\\', '/'))
    .filter(id => /^(src|tests|assets)\//.test(id))
}

/** The colors on the map canvas, each with the page position of its middle. */
function readCanvas(canvas) {
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  const box = canvas.getBoundingClientRect()
  const found = {}
  for (let i = 0; i < data.length; i += 4) {
    const color = '#' + [...data.subarray(i, i + 3)].map(n => n.toString(16).padStart(2, '0')).join('')
    const sum = found[color] ??= { n: 0, x: 0, y: 0 }
    sum.n++
    sum.x += i / 4 % width + .5
    sum.y += Math.floor(i / 4 / width) + .5
  }
  return Object.fromEntries(Object.entries(found).map(([color, { n, x, y }]) =>
    [color, { x: box.x + x / n * box.width / width, y: box.y + y / n * box.height / height }]))
}

test('the same runtime plays a different game with no Lotus content', async t => {
  const outDir = await mkdtemp(join(tmpdir(), 'ssa-shapes-'))
  t.after(() => rm(outDir, { recursive: true, force: true }))
  const modules = await buildShapes(outDir)
  for (const part of runtime) assert(modules.some(id => id.startsWith(part)), `${part} is not in the build`)
  assert.deepEqual(modules.filter(id => ![...runtime, fixture].some(part => id.startsWith(part))), [],
    'The runtime reaches these modules outside its own folders')

  // A missing file is a 404 here, so a request for Lotus art fails the test.
  const server = await preview({
    configFile: false, root: join(repo, fixture), appType: 'mpa', logLevel: 'error',
    build: { outDir }, preview: { host: '127.0.0.1', port: 0 },
  })
  const { page, origin } = await openPage(t, server)
  page.setDefaultTimeout(10_000)
  const button = name => page.getByRole('button', { name, exact: true })
  const canvas = page.locator('#world canvas')
  /** Wait until the canvas holds exactly these fixture colors. */
  async function drawn(...names) {
    const expected = names.map(name => colors[name]).sort()
    let seen
    for (let tries = 0; tries < 50; tries++) {
      seen = await canvas.evaluate(readCanvas)
      if (Object.keys(seen).sort().join() === expected.join()) return seen
      await page.waitForTimeout(100)
    }
    assert.deepEqual(Object.keys(seen).sort(), expected)
  }

  await page.goto(origin)
  await page.getByRole('heading', { name: 'Shape Quest' }).waitFor()
  await drawn('title')
  await button('New Game').tap()
  await page.getByRole('region', { name: 'Red Square, level 1' }).waitFor()
  assert.match(await page.locator('.goal').innerText(), /Plain Room/)

  await button('Menu').tap()
  await button('Gear').tap()
  const lens = page.getByRole('region', { name: 'Lens' })
  assert.equal(await page.locator('.gear-slot').count(), 1)
  await lens.getByRole('button', { name: 'Put on Glass Prism' }).tap()
  await lens.getByRole('button', { name: 'Take off Glass Prism' }).waitFor()
  await button('Back').tap()

  const foe = (await drawn('wall', 'floor', 'square', 'circle'))[colors.circle]
  await page.touchscreen.tap(foe.x, foe.y)
  await button('Ready').tap()
  for (const [side, asset] of [['hero', 'square'], ['enemy', 'circle']]) {
    assert.equal(await page.locator(`.figure-${side} .sprite`).getAttribute('src'), picture(asset))
  }
  await button('Attack').tap()
  await page.locator('.figure-enemy', { hasText: 'Blue Circle' }).tap()
  await page.getByRole('dialog', { name: 'Battle results' }).getByRole('button', { name: 'Next' }).tap()
  await drawn('wall', 'floor', 'square')

  await page.reload()
  await button(/^Continue.*Plain Room/).tap()
  await drawn('wall', 'floor', 'square')
  assert.match(await page.locator('.hud .meter-hp').innerText(), /7\/11/)
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).sort()), ['shapes.save', 'shapes.save.backup'])
})
