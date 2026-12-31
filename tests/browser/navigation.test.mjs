import assert from 'node:assert/strict'
import test from 'node:test'
import { data } from '../../src/data/index.ts'
import { lotusGame } from '../helpers/lotus.mjs'
import { openGame } from './game.mjs'

test('Escape returns from title Settings to the pixel title', async t => {
  const page = await openGame(t)
  await page.getByRole('button', { name: 'Settings' }).tap()
  await page.getByRole('dialog', { name: 'Settings' }).waitFor()
  await page.keyboard.press('Escape')
  const title = page.getByRole('heading', { name: data.title, exact: true })
  assert.ok(await title.isVisible())
  assert.equal(await title.getByRole('img').count(), 3)
})

test('Escape leaves the shop, opens the menu and cancels a confirmation before closing the menu', async t => {
  const save = lotusGame().save()
  save.state.queue = [{ t: 'shop', shop: 'shop_pippa' }]
  const page = await openGame(t, { save })
  const button = name => page.getByRole('button', { name, exact: true })
  await button(/^Continue/).tap()
  await button('Leave').waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await button('Menu').isVisible())
  await page.keyboard.press('Escape')
  await button('Save').tap()
  await button('Title screen').tap()
  await button('Keep playing').waitFor()
  await page.keyboard.press('Escape')
  await button('Keep playing').waitFor({ state: 'hidden' })
  assert.ok(await button('Title screen').isVisible())
  await page.keyboard.press('Escape')
  assert.ok(await button('Menu').isVisible())
})
