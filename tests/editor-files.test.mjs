import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createDocument } from '../tools/editor/document.mjs'
import { backupDirName, inspectFolder, maxBackups, planDraftReconnect, readDraft } from '../tools/editor/files.mjs'
import { patchJson } from '../tools/editor/json.mjs'
import { withTileset } from '../tools/editor/tilesets.mjs'
import { withTestField } from './helpers/editor.mjs'

const shipped = Object.fromEntries(['maps', 'story'].map(name => [name, readFileSync(`src/data/${name}.json`, 'utf8')]))

function edited(text, change) {
  const value = JSON.parse(text)
  change(value)
  return patchJson(text, value)
}

const mapNamed = name => edited(shipped.maps, maps => { maps.sunlit_meadow.name = name })
const storyNamed = name => edited(shipped.story, story => { story.quests.lotus_island.name = name })

test('an unused imported tile keeps its letter and rules when returning to the saved tileset', () => {
  const { texts, id } = withTestField(shipped)
  const original = JSON.parse(texts.maps)[id]
  const imported = structuredClone(original)
  imported.tiles = imported.tiles.map(row => row.replaceAll(';', 'c'))
  imported.legend.c = imported.legend[';']
  imported.legend[';'] = { asset: 'tile.grass', solid: true }
  const hill = withTileset(imported, 'ruins', original)
  const back = withTileset(hill, 'meadow', original)
  assert.deepEqual(back.tiles, imported.tiles)
  assert.deepEqual(back.legend, imported.legend)
})

test('legacy drafts with old tileset keys, custom letters and no decor restore cleanly', () => {
  const projectDoc = createDocument(shipped)
  const legacyLive = JSON.parse(shipped.maps)
  legacyLive.harbor_cove.tileset = 'harbor_cove'
  legacyLive.harbor_cove.name = 'Old Cove Draft'
  delete legacyLive.harbor_cove.decor
  const restored = readDraft(projectDoc, {
    base: shipped,
    live: { maps: legacyLive, story: JSON.parse(shipped.story) },
    roomId: 'harbor_cove',
  })
  assert.ok(restored)
  assert.equal(restored.doc.live.maps.harbor_cove.tileset, 'harbor_cove', 'opening a legacy draft keeps its old tileset key')
  assert.equal(restored.doc.live.maps.harbor_cove.decor, undefined, 'opening a legacy draft keeps decor omitted')
  assert.ok(Object.hasOwn(restored.doc.live.maps.harbor_cove.legend, '~'), 'custom water letter stays intact')
})

test('patchJson omits undefined object properties and writes null for undefined array entries and holes', () => {
  const source = '{\n  "keep": "same",\n  "drop": 2,\n  "list": [1, 2, 3],\n  "nested": { "a": 1, "b": 2 }\n}\n'
  const rendered = JSON.parse(source)
  rendered.drop = undefined
  rendered.list[1] = undefined
  delete rendered.list[2]
  rendered.nested.b = undefined
  rendered.fresh = { skip: undefined, hold: [undefined, , 'ok'] }
  const renderedText = patchJson(source, rendered)
  assert.deepEqual(JSON.parse(renderedText), JSON.parse(JSON.stringify(rendered)))
  assert.match(renderedText, /"keep": "same"/)
  assert.doesNotMatch(renderedText, /"drop"/)
  assert.match(renderedText, /"list": \[1, null, null\]/)
  assert.match(renderedText, /"nested": \{ "a": 1 \}/)
  assert.match(renderedText, /"hold": \[null, null, "ok"\]/)

  const formatted = patchJson('{}', { skip: undefined, list: [undefined, , 3], nested: { gone: undefined, stay: 1 } })
  assert.deepEqual(JSON.parse(formatted), { list: [null, null, 3], nested: { stay: 1 } })
})

function domError(name, message = name) {
  const error = new Error(message)
  error.name = name
  return error
}

/**
 * In-memory FileSystemDirectoryHandle / FileSystemFileHandle mock.
 * Strictly forbids `{ recursive: true }` on `removeEntry` and forbids removing non-empty directories,
 * so any accidental recursive deletion immediately fails the test.
 */
function createMemoryFs(name = 'root', tree = {}, hooks = {}) {
  const entries = new Map()
  let permission = hooks.permission ?? 'granted'
  let requestResult = hooks.requestPermission ?? 'granted'
  let requestCount = 0

  function makeFile(fileName, initialText, path) {
    let content = initialText
    const handle = {
      kind: 'file',
      name: fileName,
      async getFile() {
        await hooks.onRead?.(path, handle)
        return { async text() { return content } }
      },
      async createWritable() {
        let next = ''
        let closed = false
        return {
          async write(data) {
            await hooks.onWrite?.(path, String(data), handle)
            next += String(data)
          },
          async close() {
            await hooks.onClose?.(path, next, handle)
            content = hooks.corruptReadback?.(path, next) ?? next
            closed = true
          },
          async abort() {
            if (!closed) next = ''
          },
        }
      },
      setRaw(text) { content = text },
      getRaw() { return content },
    }
    return handle
  }

  function makeDir(dirName, map, pathPrefix) {
    const dir = {
      kind: 'directory',
      name: dirName,
      async queryPermission() { return permission },
      async requestPermission() {
        requestCount++
        permission = requestResult
        return permission
      },
      async isSameEntry(other) { return other === dir },
      async getDirectoryHandle(child, { create = false } = {}) {
        const existing = map.get(child)
        if (existing) {
          if (existing.kind !== 'directory') throw domError('TypeMismatchError', `${child} is not a directory`)
          return existing
        }
        if (!create) throw domError('NotFoundError', `${child} not found`)
        const childPath = pathPrefix ? `${pathPrefix}/${child}` : child
        await hooks.onMkdir?.(childPath)
        const sub = makeDir(child, new Map(), childPath)
        map.set(child, sub)
        return sub
      },
      async getFileHandle(child, { create = false } = {}) {
        const existing = map.get(child)
        if (existing) {
          if (existing.kind !== 'file') throw domError('TypeMismatchError', `${child} is not a file`)
          return existing
        }
        if (!create) throw domError('NotFoundError', `${child} not found`)
        const childPath = pathPrefix ? `${pathPrefix}/${child}` : child
        await hooks.onCreateFile?.(childPath)
        const file = makeFile(child, '', childPath)
        map.set(child, file)
        return file
      },
      async removeEntry(child, options = {}) {
        if (options?.recursive) {
          throw new Error(`Forbidden recursive removeEntry(${child})`)
        }
        const existing = map.get(child)
        if (!existing) throw domError('NotFoundError', `${child} not found`)
        if (existing.kind === 'directory' && existing._entries.size > 0) {
          throw domError('InvalidModificationError', `${child} is not empty`)
        }
        const childPath = pathPrefix ? `${pathPrefix}/${child}` : child
        await hooks.onRemove?.(childPath)
        map.delete(child)
      },
      async *entries() {
        for (const entry of map.entries()) yield entry
      },
      _entries: map,
      _requestCount: () => requestCount,
    }
    return dir
  }

  function populate(dir, obj, prefix) {
    for (const [key, value] of Object.entries(obj)) {
      const path = prefix ? `${prefix}/${key}` : key
      if (typeof value === 'string') {
        dir._entries.set(key, makeFile(key, value, path))
      } else {
        const sub = makeDir(key, new Map(), path)
        dir._entries.set(key, sub)
        populate(sub, value, path)
      }
    }
  }

  const root = makeDir(name, entries, '')
  populate(root, tree, '')
  return root
}

async function listNames(dir) {
  const out = []
  for await (const [name] of dir.entries()) out.push(name)
  return out.sort()
}

test('inspectFolder classifies existing project/data folders, plain folders, partial pairs and foreign files', async () => {
  const direct = await inspectFolder(createMemoryFs('my-data', { 'maps.json': shipped.maps, 'story.json': shipped.story }))
  assert.equal(direct.status, 'existing')
  assert.equal(direct.label, 'my-data')

  const checkout = createMemoryFs('super-stuffed-adventures', {
    'package.json': '{}',
    src: { data: { 'maps.json': shipped.maps, 'story.json': shipped.story } },
  })
  const fromRoot = await inspectFolder(checkout)
  assert.equal(fromRoot.status, 'existing')
  assert.equal(fromRoot.label, 'super-stuffed-adventures/src/data')
  const srcDataHandle = await (await checkout.getDirectoryHandle('src')).getDirectoryHandle('data')
  const fromSub = await inspectFolder(srcDataHandle)
  assert.equal(await fromRoot.folder.isSame(fromSub.folder), true, 'checkout root and src/data point to the same target directory')

  const viaData = await inspectFolder(createMemoryFs('pack', { data: { 'maps.json': shipped.maps, 'story.json': shipped.story } }))
  assert.equal(viaData.status, 'existing')
  assert.equal(viaData.label, 'pack/data')

  const empty = await inspectFolder(createMemoryFs('brand-new', {}))
  assert.equal(empty.status, 'plain')
  assert.equal(empty.hasOtherFiles, false)
  assert.equal(empty.label, 'brand-new')

  const unnamedPlain = await inspectFolder(createMemoryFs('', {}))
  assert.equal(unnamedPlain.label, 'chosen folder')

  const unnamedCheckout = await inspectFolder(createMemoryFs('', { src: { data: { 'maps.json': shipped.maps, 'story.json': shipped.story } } }))
  assert.equal(unnamedCheckout.label, 'src/data')

  const plainWithOther = await inspectFolder(createMemoryFs('notes-dir', { 'notes.txt': 'hi', src: 'not-a-dir' }))
  assert.equal(plainWithOther.status, 'plain')
  assert.equal(plainWithOther.hasOtherFiles, true)

  const partialMaps = await inspectFolder(createMemoryFs('half', { 'maps.json': shipped.maps }))
  assert.deepEqual([partialMaps.status, partialMaps.present, partialMaps.missing], ['partial', 'maps', 'story'])

  const partialInSrc = await inspectFolder(createMemoryFs('half-checkout', { src: { data: { 'story.json': shipped.story } } }))
  assert.deepEqual([partialInSrc.status, partialInSrc.present, partialInSrc.missing, partialInSrc.label],
    ['partial', 'story', 'maps', 'half-checkout/src/data'])

  const foreignJson = await inspectFolder(createMemoryFs('foreign', { 'maps.json': '{"hello":1}', 'story.json': shipped.story }))
  assert.equal(foreignJson.status, 'foreign')
  assert.match(foreignJson.reason, /maps\.json/)

  const swapped = await inspectFolder(createMemoryFs('swapped', { 'maps.json': shipped.story, 'story.json': shipped.maps }))
  assert.equal(swapped.status, 'foreign')
  assert.match(swapped.reason, /holds story\.json data/)

  const dirNamedJson = await inspectFolder(createMemoryFs('weird', { 'maps.json': { 'nested.txt': 'x' } }))
  assert.equal(dirNamedJson.status, 'invalid')
  assert.match(dirNamedJson.reason, /folder, not a file/)
})

test('allow requests write permission only when needed and fails cleanly when denied', async () => {
  const granted = createMemoryFs('ok', { 'maps.json': shipped.maps, 'story.json': shipped.story }, { permission: 'granted' })
  await (await inspectFolder(granted)).folder.allow()
  assert.equal(granted._requestCount(), 0)

  const prompted = createMemoryFs('ask', { 'maps.json': shipped.maps, 'story.json': shipped.story }, { permission: 'prompt', requestPermission: 'granted' })
  await (await inspectFolder(prompted)).folder.allow()
  assert.equal(prompted._requestCount(), 1)

  const denied = createMemoryFs('no', { 'maps.json': shipped.maps, 'story.json': shipped.story }, { permission: 'prompt', requestPermission: 'denied' })
  await assert.rejects(() => inspectFolder(denied).then(r => r.folder.allow()), /not allowed to write/)
})

test('saveNewPair creates a complete pair in a plain folder with no backup, and catches races and partial writes', async () => {
  const root = createMemoryFs('exports', { 'readme.txt': 'keep me' })
  const inspected = await inspectFolder(root)
  assert.equal(inspected.status, 'plain')
  const created = await inspected.folder.saveNewPair({ maps: shipped.maps, story: shipped.story })
  assert.equal(created.ok, true)
  assert.deepEqual(created.written, ['maps', 'story'])
  assert.deepEqual(await listNames(root), ['maps.json', 'readme.txt', 'story.json'], 'no .ssa-backups created on initial write, other files kept')
  assert.deepEqual(await created.folder.read(), shipped)

  // Race before first write: maps.json appears while waiting for confirmation.
  const raceRoot = createMemoryFs('race', {})
  const racePlain = await inspectFolder(raceRoot)
  await (await raceRoot.getFileHandle('maps.json', { create: true })).createWritable().then(async s => { await s.write('foreign'); await s.close() })
  const raceResult = await racePlain.folder.saveNewPair({ maps: shipped.maps, story: shipped.story })
  assert.deepEqual(raceResult, { ok: false, stale: ['maps'], written: [] })
  assert.equal(raceRoot._entries.get('maps.json').getRaw(), 'foreign')

  // Partial write: maps.json succeeds, story.json fails.
  const partialRoot = createMemoryFs('partial', {}, {
    onWrite(path) { if (path === 'story.json') throw new Error('disk full') },
  })
  const partialResult = await (await inspectFolder(partialRoot)).folder.saveNewPair({ maps: shipped.maps, story: shipped.story })
  assert.equal(partialResult.ok, false)
  assert.deepEqual(partialResult.written, ['maps'])
  assert.equal(partialResult.failed, 'story')
  assert.match(partialResult.error.message, /disk full/)
})

test('saveExisting creates one verified snapshot of both previous originals, leaves root clean and skips backup on no-op', async () => {
  const root = createMemoryFs('game', { 'maps.json': shipped.maps, 'story.json': shipped.story })
  const { folder } = await inspectFolder(root)

  const noop = await folder.saveExisting({}, shipped)
  assert.deepEqual(noop, { ok: true, written: [], backup: null })
  assert.deepEqual(await listNames(root), ['maps.json', 'story.json'], 'no backup directory on no-op')

  const maps2 = mapNamed('Meadow Two')
  const first = await folder.saveExisting({ maps: maps2 }, shipped)
  assert.equal(first.ok, true)
  assert.deepEqual(first.written, ['maps'])
  assert.match(first.backup, /^ssa-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-\d{2}$/)
  assert.deepEqual(await listNames(root), [backupDirName, 'maps.json', 'story.json'], 'no root clutter')
  assert.deepEqual(await folder.read(), { maps: maps2, story: shipped.story })

  // The snapshot itself holds BOTH previous originals and opens directly as a valid game folder.
  const backupsDir = await root.getDirectoryHandle(backupDirName)
  const snapDir = await backupsDir.getDirectoryHandle(first.backup)
  assert.deepEqual(await listNames(snapDir), ['maps.json', 'story.json'])
  const snapInspected = await inspectFolder(snapDir)
  assert.equal(snapInspected.status, 'existing')
  assert.deepEqual(await snapInspected.folder.read(), shipped)

  // Updating both files in one save creates only ONE additional snapshot.
  const maps3 = mapNamed('Meadow Three')
  const story2 = storyNamed('Quest Two')
  const second = await folder.saveExisting({ maps: maps3, story: story2 }, { maps: maps2, story: shipped.story })
  assert.equal(second.ok, true)
  assert.deepEqual(second.written, ['maps', 'story'])
  assert.equal((await listNames(backupsDir)).length, 2)
  const snap2 = await inspectFolder(await backupsDir.getDirectoryHandle(second.backup))
  assert.deepEqual(await snap2.folder.read(), { maps: maps2, story: shipped.story })
})

test('saveExisting fails closed when backup creation or verification fails', async () => {
  // .ssa-backups exists as a regular file.
  const blocked = createMemoryFs('blocked', { 'maps.json': shipped.maps, 'story.json': shipped.story, [backupDirName]: 'not a dir' })
  const { folder: blockedFolder } = await inspectFolder(blocked)
  await assert.rejects(
    () => blockedFolder.saveExisting({ maps: mapNamed('Should Not Write') }, shipped),
    /Nothing was overwritten/,
  )
  assert.deepEqual(await blockedFolder.read(), shipped)

  // Mid-backup write failure cleans up partial snapshot without recursive delete and leaves originals untouched.
  const failing = createMemoryFs('failing', { 'maps.json': shipped.maps, 'story.json': shipped.story }, {
    onWrite(path) {
      if (path.startsWith(`${backupDirName}/`) && path.endsWith('/story.json')) throw new Error('quota exceeded')
    },
  })
  const { folder: failingFolder } = await inspectFolder(failing)
  await assert.rejects(
    () => failingFolder.saveExisting({ maps: mapNamed('Should Not Write') }, shipped),
    /Nothing was overwritten/,
  )
  assert.deepEqual(await failingFolder.read(), shipped)
  assert.deepEqual(await listNames(await failing.getDirectoryHandle(backupDirName)), [], 'partial snapshot cleaned up')

  // Backup read-back mismatch fails closed too.
  const corrupt = createMemoryFs('corrupt', { 'maps.json': shipped.maps, 'story.json': shipped.story }, {
    corruptReadback(path, text) {
      if (path.startsWith(`${backupDirName}/`) && path.endsWith('/maps.json')) return text.slice(0, 10)
      return text
    },
  })
  const { folder: corruptFolder } = await inspectFolder(corrupt)
  await assert.rejects(
    () => corruptFolder.saveExisting({ maps: mapNamed('Should Not Write') }, shipped),
    /Nothing was overwritten/,
  )
  assert.deepEqual(await corruptFolder.read(), shipped)
})

test('archive keeps latest ten successful generations and never deletes arbitrary or modified entries', async () => {
  const root = createMemoryFs('archive', {
    'maps.json': shipped.maps,
    'story.json': shipped.story,
    [backupDirName]: {
      'keep-me.txt': 'user note',
      'manual-backup': { 'maps.json': shipped.maps, 'story.json': shipped.story },
      'ssa-2020-01-01T00-00-00-000Z-00': { 'maps.json': shipped.maps, 'story.json': shipped.story, 'notes.txt': 'keep' },
      'ssa-2020-01-01T00-00-00-001Z-00': { 'maps.json': shipped.maps, 'story.json': shipped.story, extra: { 'a.txt': 'keep' } },
      'ssa-2020-01-01T00-00-00-002Z-00': { 'maps.json': shipped.maps },
      'ssa-2020-01-01T00-00-00-003Z-00': { 'maps.json': '{"unrelated":1}', 'story.json': shipped.story },
    },
  })
  const { folder } = await inspectFolder(root)
  const expected = { ...shipped }
  const created = []

  for (let i = 1; i <= 13; i++) {
    const nextMaps = mapNamed(`Meadow ${i}`)
    const result = await folder.saveExisting({ maps: nextMaps }, expected)
    assert.equal(result.ok, true)
    assert.equal(result.pruneError, null)
    created.push(result.backup)
    expected.maps = nextMaps
  }

  const backupsDir = await root.getDirectoryHandle(backupDirName)
  const namesInArchive = await listNames(backupsDir)
  const adversarial = [
    'keep-me.txt',
    'manual-backup',
    'ssa-2020-01-01T00-00-00-000Z-00',
    'ssa-2020-01-01T00-00-00-001Z-00',
    'ssa-2020-01-01T00-00-00-002Z-00',
    'ssa-2020-01-01T00-00-00-003Z-00',
  ]
  for (const keep of adversarial) assert.ok(namesInArchive.includes(keep), `${keep} must never be pruned`)

  const ownRemaining = namesInArchive.filter(n => !adversarial.includes(n))
  assert.equal(ownRemaining.length, maxBackups)
  assert.deepEqual(ownRemaining, created.slice(-maxBackups))

  // Even if existing snapshots have future timestamps (clock skew), the just-created snapshot is protected.
  const futureRoot = createMemoryFs('skew', {
    'maps.json': shipped.maps,
    'story.json': shipped.story,
    [backupDirName]: Object.fromEntries(Array.from({ length: maxBackups }, (_, i) => [
      `ssa-2099-01-01T00-00-${String(i).padStart(2, '0')}-000Z-00`,
      { 'maps.json': shipped.maps, 'story.json': shipped.story },
    ])),
  })
  const { folder: futureFolder } = await inspectFolder(futureRoot)
  const skewed = await futureFolder.saveExisting({ maps: mapNamed('Skewed') }, shipped)
  assert.equal(skewed.ok, true)
  const afterSkew = await listNames(await futureRoot.getDirectoryHandle(backupDirName))
  assert.equal(afterSkew.length, maxBackups)
  assert.ok(afterSkew.includes(skewed.backup), 'newly created snapshot survives backwards clock skew')
})

test('failed and partial writes keep at most ten verified backups, including the latest usable pair', async () => {
  for (const fail of ['maps.json', 'story.json']) {
    const root = createMemoryFs('archive', {
      'maps.json': shipped.maps, 'story.json': shipped.story, [backupDirName]: { 'keep.txt': 'unrelated' },
    }, {
      onWrite(path) { if (path === fail) throw new Error('write failed') },
    })
    const { folder } = await inspectFolder(root)
    const backups = await root.getDirectoryHandle(backupDirName)
    const created = []
    for (let i = 0; i < maxBackups + 2; i++) {
      const before = await folder.read()
      const result = await folder.saveExisting({ maps: mapNamed(`Meadow ${i}`), story: storyNamed('Mine') }, before)
      assert.equal(result.failed, fail.slice(0, -5))
      assert.deepEqual(result.written, fail === 'maps.json' ? [] : ['maps'])
      assert.match(result.error.message, /write failed/)
      created.push(result.backup)
      const latest = await inspectFolder(await backups.getDirectoryHandle(result.backup))
      assert.deepEqual(await latest.folder.read(), before)
      assert.deepEqual(await listNames(backups), ['keep.txt', ...created.slice(-maxBackups)])
    }
  }
})

test('saveExisting checks clean counterpart, catches races during backup and reports partial writes honestly', async () => {
  // Stale clean counterpart (story.json) before backup blocks writing maps.json and creates no backup.
  const staleRoot = createMemoryFs('stale', { 'maps.json': shipped.maps, 'story.json': shipped.story })
  const { folder: staleFolder } = await inspectFolder(staleRoot)
  staleRoot._entries.get('story.json').setRaw(storyNamed('External'))
  const staleResult = await staleFolder.saveExisting({ maps: mapNamed('Mine') }, shipped)
  assert.deepEqual(staleResult, { ok: false, stale: ['story'], written: [], backup: null })
  assert.equal(staleRoot._entries.get('maps.json').getRaw(), shipped.maps)
  assert.equal(staleRoot._entries.has(backupDirName), false)

  // Race during backup on clean counterpart cleans up the unused backup and writes nothing.
  let raceTriggered = false
  const raceRoot = createMemoryFs('race', { 'maps.json': shipped.maps, 'story.json': shipped.story }, {
    onClose(path) {
      if (!raceTriggered && path.startsWith(`${backupDirName}/`) && path.endsWith('/story.json')) {
        raceTriggered = true
        raceRoot._entries.get('story.json').setRaw(storyNamed('Raced During Backup'))
      }
    },
  })
  const { folder: raceFolder } = await inspectFolder(raceRoot)
  const raceResult = await raceFolder.saveExisting({ maps: mapNamed('Mine') }, shipped)
  assert.deepEqual(raceResult, { ok: false, stale: ['story'], written: [], backup: null })
  assert.equal(raceRoot._entries.get('maps.json').getRaw(), shipped.maps)
  assert.deepEqual(await listNames(await raceRoot.getDirectoryHandle(backupDirName)), [], 'unused backup cleaned up on pre-write race')

  // Partial write race: maps.json writes, then story.json changes before it is written.
  let betweenTriggered = false
  const betweenRoot = createMemoryFs('between', { 'maps.json': shipped.maps, 'story.json': shipped.story }, {
    onClose(path) {
      if (!betweenTriggered && path === 'maps.json') {
        betweenTriggered = true
        betweenRoot._entries.get('story.json').setRaw(storyNamed('Raced Between Writes'))
      }
    },
  })
  const { folder: betweenFolder } = await inspectFolder(betweenRoot)
  const mapsNext = mapNamed('Written First')
  const betweenResult = await betweenFolder.saveExisting({ maps: mapsNext, story: storyNamed('Mine') }, shipped)
  assert.equal(betweenResult.ok, false)
  assert.deepEqual(betweenResult.written, ['maps'])
  assert.equal(betweenResult.failed, 'story')
  assert.deepEqual(betweenResult.stale, ['story'])
  assert.ok(betweenResult.backup, 'backup is preserved after partial write')
  assert.equal(betweenRoot._entries.get('maps.json').getRaw(), mapsNext)
  assert.equal(betweenRoot._entries.get('story.json').getRaw(), storyNamed('Raced Between Writes'))

  // Partial write I/O error: maps.json writes, story.json fails to write.
  const ioRoot = createMemoryFs('io', { 'maps.json': shipped.maps, 'story.json': shipped.story }, {
    onWrite(path) { if (path === 'story.json') throw new Error('write failed') },
  })
  const { folder: ioFolder } = await inspectFolder(ioRoot)
  const ioResult = await ioFolder.saveExisting({ maps: mapsNext, story: storyNamed('Mine') }, shipped)
  assert.equal(ioResult.ok, false)
  assert.deepEqual(ioResult.written, ['maps'])
  assert.equal(ioResult.failed, 'story')
  assert.ok(ioResult.backup)
  assert.match(ioResult.error.message, /write failed/)

  // Externally deleted file produces a clear message instead of a raw NotFoundError.
  const missingRoot = createMemoryFs('missing', { 'maps.json': shipped.maps, 'story.json': shipped.story })
  const { folder: missingFolder } = await inspectFolder(missingRoot)
  await missingRoot.removeEntry('maps.json')
  await assert.rejects(() => missingFolder.read(), /maps\.json is missing from missing.*Save As/)
})

test('unusable drafts leave the open project alone, while broken references can still be repaired', () => {
  const { texts, id } = withTestField(shipped)
  const malformed = edited(texts.maps, maps => {
    const exit = maps[id].entities.find(e => e.touch)
    exit.touch = exit.touch[0]
  })
  const project = createDocument(texts)
  const live = { maps: JSON.parse(malformed), story: JSON.parse(texts.story) }
  for (const destination of [null, 'side-copy']) {
    assert.throws(() => readDraft(project, { base: texts, live, destination }), /could not be checked/)
    assert.deepEqual(project.dirty(), [])
    assert.equal(project.canUndo, undefined)
  }
  const fixable = JSON.parse(texts.maps)
  const travel = fixable[id].entities.flatMap(e => e.touch ?? []).flatMap(b => b.steps).find(s => s.t === 'travel')
  travel.to.map = 'missing_room'
  const restored = readDraft(project, { base: texts, live: { ...live, maps: fixable } })
  assert.deepEqual(restored.doc.live.maps, fixable)
})

test('readDraft restores side-copy base and full working pair without false conflicts, mixing, or silent project overwrite', async () => {
  // Scenario A: add a room, Save As to side-copy, edit again in that room, then reload against unchanged served project.
  const beforeReload = createDocument(shipped)
  beforeReload.edit('Add side room', ({ maps }) => {
    maps.room_side_copy = structuredClone(maps.sunlit_meadow)
    maps.room_side_copy.name = 'Side Room'
  })
  const sideSavedMaps = beforeReload.serialize('maps')
  const sideSavedStory = beforeReload.serialize('story')
  beforeReload.markSaved('maps', sideSavedMaps)
  beforeReload.markSaved('story', sideSavedStory)

  beforeReload.edit('Rename side room', ({ maps }) => { maps.room_side_copy.name = 'Side Room V2' })
  const draftA = {
    base: beforeReload.base,
    live: structuredClone(beforeReload.live),
    roomId: 'room_side_copy',
    destination: 'side-copy',
  }

  // Reload: served project is unchanged (`shipped`), so draftA.base differs from served project.
  const reloadedA = readDraft(createDocument(shipped), draftA)
  assert.ok(reloadedA)
  assert.equal(reloadedA.destination, 'side-copy')
  assert.equal(reloadedA.roomId, 'room_side_copy')
  assert.deepEqual(reloadedA.stale, [], 'side-copy saved base must not be marked stale against served project')
  assert.deepEqual(reloadedA.doc.dirty(), ['maps'])
  assert.equal(reloadedA.doc.live.maps.room_side_copy.name, 'Side Room V2')
  assert.equal(reloadedA.doc.base.maps, sideSavedMaps.text)

  // Reconnecting to the unchanged side-copy saves cleanly with zero false conflict.
  const sideFs = createMemoryFs('side-copy', { 'maps.json': sideSavedMaps.text, 'story.json': sideSavedStory.text })
  const { folder: sideFolder } = await inspectFolder(sideFs)
  const v2Text = reloadedA.doc.serialize('maps').text
  const savedSide = await sideFolder.saveExisting({ maps: v2Text }, reloadedA.doc.base)
  assert.equal(savedSide.ok, true)
  assert.deepEqual(savedSide.written, ['maps'])
  assert.equal(JSON.parse((await sideFolder.read()).maps).room_side_copy.name, 'Side Room V2')

  // Newer external edits on side-copy are still detected against the recovered saved base.
  const externFs = createMemoryFs('side-copy', { 'maps.json': mapNamed('External Edit'), 'story.json': sideSavedStory.text })
  const { folder: externFolder } = await inspectFolder(externFs)
  const externResult = await externFolder.saveExisting({ maps: v2Text }, reloadedA.doc.base)
  assert.deepEqual(externResult, { ok: false, stale: ['maps'], written: [], backup: null })
  assert.equal(JSON.parse((await externFolder.read()).maps).sunlit_meadow.name, 'External Edit')

  // Choosing the served project folder detects mismatch vs recovered saved base and does not overwrite project files.
  const projectFs = createMemoryFs('project', { 'maps.json': shipped.maps, 'story.json': shipped.story })
  const { folder: projectFolder } = await inspectFolder(projectFs)
  const projectResult = await projectFolder.saveExisting({ maps: v2Text }, reloadedA.doc.base)
  assert.deepEqual(projectResult, { ok: false, stale: ['maps'], written: [], backup: null })
  assert.deepEqual(await projectFolder.read(), shipped)

  // Scenario B: after saving the changed map to side-copy, edit ONLY story, then reload.
  const beforeStoryReload = createDocument({ maps: sideSavedMaps.text, story: sideSavedStory.text })
  beforeStoryReload.edit('Edit story', ({ story }) => { story.quests.lotus_island.name = 'Side Quest' })
  const draftB = {
    base: beforeStoryReload.base,
    live: structuredClone(beforeStoryReload.live),
    roomId: 'room_side_copy',
    destination: 'side-copy',
  }
  const reloadedB = readDraft(createDocument(shipped), draftB)
  assert.ok(reloadedB)
  assert.deepEqual(reloadedB.stale, [])
  assert.deepEqual(reloadedB.doc.dirty(), ['story'])
  assert.equal(reloadedB.doc.live.maps.room_side_copy.name, 'Side Room', 'side-copy saved map persists instead of mixing served map')
  assert.equal(reloadedB.doc.live.story.quests.lotus_island.name, 'Side Quest')

  // Saving story to unchanged side-copy succeeds and preserves side-copy maps; choosing served project detects clean-counterpart mismatch.
  const sideFsB = createMemoryFs('side-copy', { 'maps.json': sideSavedMaps.text, 'story.json': sideSavedStory.text })
  const { folder: sideFolderB } = await inspectFolder(sideFsB)
  const storyNext = reloadedB.doc.serialize('story').text
  const savedStory = await sideFolderB.saveExisting({ story: storyNext }, reloadedB.doc.base)
  assert.equal(savedStory.ok, true)
  assert.deepEqual(savedStory.written, ['story'])
  assert.equal((await sideFolderB.read()).maps, sideSavedMaps.text)

  const projectResultB = await projectFolder.saveExisting({ story: storyNext }, reloadedB.doc.base)
  assert.deepEqual(projectResultB, { ok: false, stale: ['maps'], written: [], backup: null })
  assert.deepEqual(await projectFolder.read(), shipped)

  // Undo returns to side-copy's saved pair, still keeping the side-copy room.
  reloadedB.doc.undo()
  assert.deepEqual(reloadedB.doc.dirty(), [])
  assert.equal(reloadedB.doc.live.maps.room_side_copy.name, 'Side Room')

  // Legacy draft without destination keeps legacy behavior: layers onto projectDoc and reports stale project files.
  const legacyLive = createDocument(shipped)
  legacyLive.edit('Legacy edit', ({ maps }) => { maps.sunlit_meadow.name = 'Legacy Draft' })
  const legacyDraft = { base: shipped, live: legacyLive.live, roomId: 'sunlit_meadow' }
  const newerProject = createDocument({ ...shipped, maps: mapNamed('Newer Project') })
  const legacyRestored = readDraft(newerProject, legacyDraft)
  assert.ok(legacyRestored)
  assert.equal(legacyRestored.destination, null)
  assert.deepEqual(legacyRestored.stale, ['maps'])
  assert.equal(legacyRestored.doc, newerProject)
  assert.equal(newerProject.live.maps.sunlit_meadow.name, 'Legacy Draft')
  newerProject.undo()
  assert.equal(newerProject.live.maps.sunlit_meadow.name, 'Newer Project')

  // Swapped or malformed live draft payload is rejected cleanly.
  assert.throws(() => readDraft(createDocument(shipped), {
    base: shipped,
    live: { maps: JSON.parse(shipped.story), story: JSON.parse(shipped.maps) },
    destination: 'side-copy',
  }), /holds something else/)
})

test('planDraftReconnect guards same-label divergence (including clean counterpart) and routes different destinations to Save As', () => {
  const base = { maps: mapNamed('Side Base'), story: shipped.story }

  // Same-label exact match -> happy-path reconnect.
  assert.deepEqual(
    planDraftReconnect({ ...base }, base, { targetLabel: 'side-copy', draftDestination: 'side-copy' }),
    { action: 'reconnect' },
  )

  // Same-label divergence on dirty OR clean counterpart -> conflict (never silent adopt).
  assert.deepEqual(
    planDraftReconnect({ maps: mapNamed('Changed On Disk'), story: shipped.story }, base, { targetLabel: 'side-copy', draftDestination: 'side-copy' }),
    { action: 'conflict', changed: ['maps'] },
  )
  assert.deepEqual(
    planDraftReconnect({ maps: base.maps, story: storyNamed('Clean Counterpart Changed') }, base, { targetLabel: 'side-copy', draftDestination: 'side-copy' }),
    { action: 'conflict', changed: ['story'] },
  )
  assert.deepEqual(
    planDraftReconnect({ maps: shipped.maps, story: storyNamed('Both Changed') }, base, { targetLabel: 'side-copy', draftDestination: 'side-copy' }),
    { action: 'conflict', changed: ['maps', 'story'] },
  )

  // Different label OR generic unnamed 'chosen folder' -> Save As flow (explicit replace or identical no-op).
  assert.deepEqual(
    planDraftReconnect({ ...shipped }, base, { targetLabel: 'project/src/data', draftDestination: 'side-copy' }),
    { action: 'save-as' },
  )
  assert.deepEqual(
    planDraftReconnect({ ...base }, base, { targetLabel: 'chosen folder', draftDestination: 'chosen folder' }),
    { action: 'save-as' },
  )

  // Undo to clean then Redo / new edit keeps side-copy base & destination on subsequent reload.
  const sideDoc = createDocument(base)
  sideDoc.edit('Temp edit', ({ story }) => { story.quests.lotus_island.name = 'Side Quest' })
  const draft1 = { base: sideDoc.base, live: structuredClone(sideDoc.live), roomId: 'sunlit_meadow', destination: 'side-copy' }
  const recovered = readDraft(createDocument(shipped), draft1)
  recovered.doc.undo()
  assert.deepEqual(recovered.doc.dirty(), [])
  assert.equal(recovered.doc.base.maps, base.maps, 'base remains side-copy when clean')
  recovered.doc.redo()
  assert.deepEqual(recovered.doc.dirty(), ['story'])
  // Re-persisting draft with the preserved disconnected destination reloads cleanly without mixing served project maps.
  const draft2 = { base: recovered.doc.base, live: structuredClone(recovered.doc.live), roomId: 'sunlit_meadow', destination: recovered.destination }
  const reloadedAgain = readDraft(createDocument(shipped), draft2)
  assert.equal(reloadedAgain.destination, 'side-copy')
  assert.deepEqual(reloadedAgain.stale, [])
  assert.equal(reloadedAgain.doc.live.maps.sunlit_meadow.name, 'Side Base')
  assert.equal(reloadedAgain.doc.live.story.quests.lotus_island.name, 'Side Quest')
})
