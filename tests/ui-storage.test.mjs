import assert from 'node:assert/strict'
import test from 'node:test'
import { data, storageKeys } from '../src/data/index.ts'
import { loadSave, SAVE_VERSION } from '../src/engine/save.ts'
import { createStore, defaultSettings, emptyBaseline, readSettings } from '../src/ui/storage.ts'
import { lotusGame } from './helpers/lotus.mjs'

function memory() {
  const map = new Map()
  return {
    map,
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value) },
    removeItem: key => { map.delete(key) },
  }
}
const keys = { save: 'game.progress', settings: 'preferences' }
const backupKey = keys.save + '.backup'

test('a save round-trips and an empty tablet reports empty', () => {
  const store = createStore(() => backend, keys)
  const backend = memory()
  const loaded = store.load(JSON.parse)
  assert.deepEqual(loaded, { status: 'empty', baseline: emptyBaseline() })
  assert.deepEqual(store.save('{"hp":3}', loaded.baseline), { ok: true })
  assert.deepEqual(store.load(JSON.parse), {
    status: 'ok', value: { hp: 3 }, recovered: false,
    baseline: { current: '{"hp":3}', backup: null, readable: true },
  })
})

test('two games sharing storage keep independent saves, backups and settings', () => {
  const backend = memory()
  const first = createStore(() => backend, keys)
  const second = createStore(() => backend, { save: 'other', settings: 'options' })
  const settings = { textSize: 'large', motion: 'reduced', route: 'shortest' }
  const a = first.load(JSON.parse).baseline
  first.save('1', a)
  first.save('2', a)
  first.saveSettings(settings)
  const b = second.load(JSON.parse)
  assert.equal(b.status, 'empty')
  assert.deepEqual(second.loadSettings(), defaultSettings)
  second.save('3', b.baseline)
  second.save('4', b.baseline)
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
  const recovered = store.load(JSON.parse)
  assert.equal(recovered.recovered, true)
  assert.equal(recovered.value, 1)
  assert.equal(store.save('3', recovered.baseline).ok, true)
  assert.equal(backend.getItem(`${key}.backup`), '1')
})

test('a damaged newest save falls back to the one before it', () => {
  const backend = memory()
  const store = createStore(() => backend, keys)
  backend.map.set(backupKey, '{"n":1}')
  backend.map.set(keys.save, '{broken')
  const recovered = store.load(JSON.parse)
  assert.equal(recovered.recovered, true)
  assert.equal(recovered.value.n, 1)
  // Saving over the damaged copy must not replace the good backup with it.
  assert.equal(store.save('{"n":3}', recovered.baseline).ok, true)
  backend.map.set(keys.save, '{broken')
  assert.equal(store.load(JSON.parse).value.n, 1)
})

test('two damaged saves report an error and stay in place', () => {
  const backend = memory()
  const store = createStore(() => backend, keys)
  backend.map.set(backupKey, 'bad one')
  backend.map.set(keys.save, 'bad two')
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
  const result = full.save('{}', emptyBaseline())
  assert.equal(result.ok, false)
  assert.match(result.message, /storage space/)
})

test('a newer version in either copy requires an update, even alongside a playable save', () => {
  const good = JSON.stringify(lotusGame().save())
  const newer = JSON.stringify({ ...lotusGame({ level: 4 }).save(), version: SAVE_VERSION + 1 })
  for (const [current, backup] of [[newer, good], [good, newer], ['{', newer], [null, newer]]) {
    const backend = memory()
    if (current !== null) backend.map.set(keys.save, current)
    backend.map.set(backupKey, backup)
    const store = createStore(() => backend, keys)
    const decoded = []
    const loaded = store.load(text => {
      decoded.push(text)
      return loadSave(JSON.parse(text), data)
    })
    assert.equal(loaded.status, 'newer')
    assert.match(loaded.message, /update the game/i)
    assert.doesNotMatch(loaded.message, /damaged/i)
    if (current === newer) assert.deepEqual(decoded, [newer])
    // A direct launch with supplied state has no permission to replace either copy.
    assert.equal(store.save(good, emptyBaseline()).conflict, true)
    assert.deepEqual([backend.getItem(keys.save), backend.getItem(backupKey)], [current, backup])
  }
})

test('any change to either copy blocks both writes, including recovery and the first save', () => {
  for (const [current, backup] of [[null, null], ['2', '1'], ['{', '1'], [null, '1'], ['{', '{']]) {
    for (const changed of [keys.save, backupKey]) {
      const backend = memory()
      if (current !== null) backend.map.set(keys.save, current)
      if (backup !== null) backend.map.set(backupKey, backup)
      const store = createStore(() => backend, keys)
      const { baseline } = store.load(JSON.parse)
      backend.map.set(changed, '3')
      const writes = []
      backend.setItem = key => writes.push(key)
      assert.equal(store.save('4', baseline).conflict, true)
      assert.deepEqual(writes, [])
    }
  }
})

test('the primary is checked again after rotating the backup', () => {
  const backend = memory()
  backend.map.set(keys.save, '2')
  const store = createStore(() => backend, keys)
  const { baseline } = store.load(JSON.parse)
  const writes = []
  backend.setItem = (key, value) => {
    writes.push(key)
    backend.map.set(key, value)
    backend.map.set(keys.save, '3')
  }
  assert.equal(store.save('4', baseline).conflict, true)
  assert.deepEqual(writes, [backupKey])
  assert.equal(backend.getItem(keys.save), '3')
})

test('a failed primary write after backup rotation can retry only against that exact pair', () => {
  for (const changed of [false, true]) {
    const backend = memory()
    backend.map.set(keys.save, '2')
    backend.map.set(backupKey, '1')
    const store = createStore(() => backend, keys)
    const { baseline } = store.load(JSON.parse)
    const write = backend.setItem
    backend.setItem = (key, value) => {
      if (key === keys.save) throw new DOMException('full', 'QuotaExceededError')
      write(key, value)
    }
    assert.match(store.save('3', baseline).message, /storage space/)
    assert.deepEqual([backend.getItem(keys.save), backend.getItem(backupKey)], ['2', '2'])
    backend.setItem = write
    if (changed) backend.map.set(keys.save, '4')
    assert.equal(store.save('3', baseline).ok, !changed)
    assert.equal(backend.getItem(keys.save), changed ? '4' : '3')
  }
})

test('blocked reads never authorize replacing a slot when access returns', () => {
  const backend = memory()
  backend.map.set(keys.save, '1')
  let blocked = true
  const store = createStore(() => {
    if (blocked) throw new DOMException('no', 'SecurityError')
    return backend
  }, keys)
  const { baseline } = store.load(JSON.parse)
  assert.match(store.save('2', baseline).message, /private browsing/)
  blocked = false
  assert.equal(store.save('2', baseline).conflict, true)
  assert.equal(backend.getItem(keys.save), '1')
  assert.equal(backend.getItem(backupKey), null)
})

test('unknown settings fall back one field at a time', () => {
  assert.deepEqual(readSettings({ textSize: 'large', motion: 'wobbly' }), { textSize: 'large', motion: 'system', route: 'roads' })
  assert.equal(readSettings({ route: 'bogus' }).route, 'roads')
  assert.deepEqual(readSettings(null), defaultSettings)
})
