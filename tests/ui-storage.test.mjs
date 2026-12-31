import assert from 'node:assert/strict'
import test from 'node:test'
import { storageKeys } from '../src/data/index.ts'
import { createStore, defaultSettings, readSettings } from '../src/ui/storage.ts'

function memory() {
  const map = new Map()
  return {
    map,
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
    removeItem: key => { map.delete(key) },
  }
}
const readable = text => { try { JSON.parse(text); return true } catch { return false } }
const keys = { save: 'game.progress', settings: 'preferences' }

test('a save round-trips and an empty tablet reports empty', () => {
  const store = createStore(() => backend, keys)
  const backend = memory()
  assert.deepEqual(store.load(JSON.parse), { status: 'empty' })
  assert.deepEqual(store.save('{"hp":3}'), { ok: true })
  assert.deepEqual(store.load(JSON.parse), { status: 'ok', value: { hp: 3 }, recovered: false })
})

test('two games sharing storage keep independent saves, backups and settings', () => {
  const backend = memory()
  const first = createStore(() => backend, keys)
  const second = createStore(() => backend, { save: 'other', settings: 'options' })
  const settings = { textSize: 'large', motion: 'reduced' }
  first.save('1')
  first.save('2')
  first.saveSettings(settings)
  assert.deepEqual(second.load(JSON.parse), { status: 'empty' })
  assert.deepEqual(second.loadSettings(), defaultSettings)
  second.save('3')
  second.save('4')
  second.saveSettings(defaultSettings)
  assert.equal(backend.map.get('game.progress.backup'), '1')
  assert.equal(backend.map.get('other.backup'), '3')
  assert.equal(first.load(JSON.parse).value, 2)
  assert.deepEqual(first.loadSettings(), settings)
})

test('the shipped game still reads existing save, backup and settings keys', () => {
  const backend = memory()
  const key = 'super-stuffed-adventures.lotus.save'
  backend.setItem(key, '2')
  backend.setItem(`${key}.backup`, '1')
  backend.setItem('super-stuffed-adventures.settings', '{"textSize":"largest"}')
  const store = createStore(() => backend, storageKeys)
  assert.equal(store.load(JSON.parse).value, 2)
  assert.equal(store.loadSettings().textSize, 'largest')
  backend.removeItem(key)
  assert.deepEqual(store.load(JSON.parse), { status: 'ok', value: 1, recovered: true })
})

test('a damaged newest save falls back to the one before it', () => {
  const backend = memory()
  const store = createStore(() => backend, keys)
  store.save('{"n":1}', readable)
  store.save('{"n":2}', readable)
  backend.map.set(keys.save, '{broken')
  assert.deepEqual(store.load(JSON.parse), { status: 'ok', value: { n: 1 }, recovered: true })
  // Saving over the damaged copy must not replace the good backup with it.
  store.save('{"n":3}', readable)
  backend.map.set(keys.save, '{broken')
  assert.equal(store.load(JSON.parse).value.n, 1)
})

test('two damaged saves report an error and stay in place', () => {
  const backend = memory()
  const store = createStore(() => backend, keys)
  store.save('bad one')
  store.save('bad two')
  const loaded = store.load(JSON.parse)
  assert.equal(loaded.status, 'error')
  assert.equal(loaded.exists, true)
  assert.equal(backend.map.size, 2)
})

test('blocked and full storage give readable messages', () => {
  const blocked = createStore(() => { throw new DOMException('no', 'SecurityError') }, keys)
  assert.match(blocked.load(JSON.parse).message, /private browsing/)
  assert.equal(blocked.load(JSON.parse).exists, false)
  assert.deepEqual(blocked.loadSettings(), defaultSettings)
  const full = createStore(() => ({ ...memory(), setItem() { throw new DOMException('full', 'QuotaExceededError') } }), keys)
  const result = full.save('{}')
  assert.equal(result.ok, false)
  assert.match(result.message, /storage space/)
})

test('unknown settings fall back one field at a time', () => {
  assert.deepEqual(readSettings({ textSize: 'large', motion: 'wobbly' }), { textSize: 'large', motion: 'system' })
  assert.deepEqual(readSettings(null), defaultSettings)
})
