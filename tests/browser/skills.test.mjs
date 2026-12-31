import assert from 'node:assert/strict'
import test from 'node:test'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]) {
  test(`Largest text shows all five skills without scrolling at ${viewport.width}×${viewport.height}`, async t => {
    const save = lotusGame({ encounter: 'wild_grove_pair', level: 4, hp: 30 }).save()
    const page = await openGame(t, { save, viewport })
    const tap = name => page.getByRole('button', { name, exact: true }).tap()
    await tap('Settings')
    await page.getByRole('radio', { name: 'Largest' }).tap()
    await tap('Back')
    await tap(/^Continue/)
    await tap('Ready')
    await tap('Skills')

    // Hit-test before a Playwright tap could scroll a clipped skill into view.
    const reachable = await page.locator('.options').evaluate(list =>
      [...list.querySelectorAll('button')].filter(button => {
        const { left, right, top, bottom, height } = button.getBoundingClientRect()
        return height >= 56 && [left + 1, right - 1].every(x =>
          [top + 1, bottom - 1].every(y => button.contains(document.elementFromPoint(x, y))))
      }).map(button => button.querySelector('strong').innerText))
    assert.deepEqual(reachable, ['Ear Thump', 'Cozy Breath', 'Hop Whirl', 'Brave Chime', 'Homeward Heart'])
  })
}
