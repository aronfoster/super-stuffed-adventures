import assert from 'node:assert/strict'
import test from 'node:test'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

for (const viewport of [{ width: 1280, height: 800 }, { width: 800, height: 1280 }]) {
  test(`Largest text shows all skills and usable items without scrolling at ${viewport.width}×${viewport.height}`, async t => {
    const game = lotusGame({ encounter: 'wild_grove_pair', level: 4, hp: 30, mp: 20, item: 'sun_berry_tart' })
    const [{ hp, mp, stats }] = game.view().party
    const vitals = `HP ${hp}/${stats.hp} · MP ${mp}/${stats.mp}`
    const page = await openGame(t, { save: game.save(), viewport })
    const tap = name => page.getByRole('button', { name, exact: true }).tap()
    const prompt = text => page.getByText(`${text} ${vitals}`, { exact: true }).waitFor({ state: 'visible' })
    await tap('Settings')
    await page.getByRole('radio', { name: 'Largest' }).tap()
    await tap('Back')
    await tap(/^Continue/)
    await tap('Ready')
    await tap('Skills')
    await prompt('Choose a skill.')

    // Hit-test before a Playwright tap could scroll a clipped option into view.
    const reachable = () => page.locator('.options').evaluate(list =>
      [...list.querySelectorAll('button')].filter(button => {
        const { left, right, top, bottom, height } = button.getBoundingClientRect()
        return height >= 56 && [left + 1, right - 1].every(x =>
          [top + 1, bottom - 1].every(y => button.contains(document.elementFromPoint(x, y))))
      }).map(button => button.querySelector('strong').innerText))
    assert.deepEqual(await reachable(), ['Ear Thump', 'Cozy Breath', 'Hop Whirl', 'Brave Chime', 'Homeward Heart'])
    await tap('Back')
    await tap('Items')
    await prompt('Choose an item.')
    assert.deepEqual(await reachable(), ['Sm Healing Potion', 'Small Mana Potion', 'Small Elixir'])
  })
}
