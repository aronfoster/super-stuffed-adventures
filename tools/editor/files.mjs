/** Reading and writing the two data files: a chosen folder with bounded backups, or open and download. */
import { createDocument, findProblems, names, readFile } from './document.mjs'

export const canWriteFolders = typeof window !== 'undefined' && 'showDirectoryPicker' in window
export const backupDirName = '.ssa-backups'
export const maxBackups = 10

const searchPaths = [[], ['src', 'data'], ['data']]
const backupNamePattern = /^ssa-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-\d{2}$/
const backupFileNames = names.map(name => `${name}.json`)
const backupFileSet = new Set(backupFileNames)
const targetDirs = new WeakMap()

const readText = async handle => (await handle.getFile()).text()

export const pickFolder = () => window.showDirectoryPicker({ id: 'ssa-rooms', mode: 'readwrite' })

function folderLabel(root, subpath = []) {
  const parts = [root?.name, ...subpath].filter(Boolean)
  return parts.length ? parts.join('/') : 'chosen folder'
}

async function allowHandle(root) {
  const mode = { mode: 'readwrite' }
  if (typeof root.queryPermission !== 'function') return
  if (await root.queryPermission(mode) === 'granted') return
  if (typeof root.requestPermission !== 'function' || await root.requestPermission(mode) !== 'granted') {
    throw new Error('The browser was not allowed to write to the folder.')
  }
}

async function probeEntry(dir, entryName) {
  try {
    return { state: 'file', handle: await dir.getFileHandle(entryName) }
  } catch (error) {
    if (error.name === 'NotFoundError') return { state: 'missing' }
    if (error.name === 'TypeMismatchError') return { state: 'not-file' }
    throw error
  }
}

async function entryExists(dir, entryName) {
  return (await probeEntry(dir, entryName)).state !== 'missing'
}

function validateGameFile(name, text) {
  let parsed
  try {
    parsed = readFile(text)
  } catch (error) {
    return `${name}.json: ${error.message}`
  }
  if (parsed.name !== name) return `${name}.json holds ${parsed.name}.json data instead.`
  return null
}

async function writeVerified(handle, name, text) {
  const stream = await handle.createWritable()
  try {
    await stream.write(text)
    await stream.close()
  } catch (error) {
    try { await stream.abort?.() } catch {}
    throw error
  }
  if (await readText(handle) !== text) throw new Error(`${name}.json did not save correctly.`)
}

async function nextBackupName(backupsDir) {
  const stamp = new Date().toISOString().replaceAll(':', '-').replace('.', '-')
  for (let seq = 0; seq < 100; seq++) {
    const candidate = `ssa-${stamp}-${String(seq).padStart(2, '0')}`
    if (!await entryExists(backupsDir, candidate)) return candidate
  }
  throw new Error('Too many backups were created in the same millisecond.')
}

/** Remove only our own known snapshot files, then the now-empty directory. Never uses recursive removal. */
async function removeSnapshotFiles(backupsDir, snapName, snapDir, fileNames = backupFileNames) {
  for (const fileName of fileNames) {
    try {
      await snapDir.removeEntry(fileName)
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error
    }
  }
  await backupsDir.removeEntry(snapName)
}

async function createBackupSnapshot(targetDir, originals) {
  let backupsDir
  try {
    backupsDir = await targetDir.getDirectoryHandle(backupDirName, { create: true })
  } catch (error) {
    throw new Error(`Could not open ${backupDirName}/ for backup: ${error.message} Nothing was overwritten.`)
  }

  let snapName
  let snapDir
  const created = []
  try {
    snapName = await nextBackupName(backupsDir)
    snapDir = await backupsDir.getDirectoryHandle(snapName, { create: true })
    for (const name of names) {
      const fileName = `${name}.json`
      const handle = await snapDir.getFileHandle(fileName, { create: true })
      created.push(fileName)
      await writeVerified(handle, name, originals[name])
    }
    return { backupsDir, snapName, snapDir }
  } catch (error) {
    if (snapDir && snapName) {
      try {
        await removeSnapshotFiles(backupsDir, snapName, snapDir, created)
      } catch {}
    }
    throw new Error(`Could not back up the previous files to ${backupDirName}/: ${error.message} Nothing was overwritten.`)
  }
}

async function isOwnCompleteSnapshot(name, handle) {
  if (handle.kind !== 'directory' || !backupNamePattern.test(name)) return false
  const found = []
  for await (const [childName, childHandle] of handle.entries()) {
    if (childHandle.kind !== 'file' || !backupFileSet.has(childName)) return false
    found.push([childName, childHandle])
  }
  if (found.length !== backupFileSet.size) return false
  for (const [childName, childHandle] of found) {
    const kind = childName.slice(0, -5)
    try {
      if (validateGameFile(kind, await readText(childHandle))) return false
    } catch {
      return false
    }
  }
  return true
}

async function pruneBackups(backupsDir, protect) {
  const own = []
  for await (const [name, handle] of backupsDir.entries()) {
    if (await isOwnCompleteSnapshot(name, handle)) own.push({ name, handle })
  }
  own.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const excess = own.length - maxBackups
  if (excess <= 0) return
  let removed = 0
  for (const snap of own) {
    if (removed >= excess) break
    if (snap.name === protect) continue
    if (!await isOwnCompleteSnapshot(snap.name, snap.handle)) continue
    await removeSnapshotFiles(backupsDir, snap.name, snap.handle)
    removed++
  }
}

/**
 * Inspect a chosen directory to classify it as:
 * - `existing`: valid complete game pair in `[]`, `src/data`, or `data`
 * - `partial`: only one of `maps.json` / `story.json` present
 * - `invalid` / `foreign`: directory or non-game file at `maps.json` / `story.json`
 * - `plain`: neither `maps.json` nor `story.json` in any checked location
 */
export async function inspectFolder(root) {
  for (const subpath of searchPaths) {
    let dir = root
    let missing = false
    for (const part of subpath) {
      try {
        dir = await dir.getDirectoryHandle(part)
      } catch (error) {
        if (error.name === 'NotFoundError' || error.name === 'TypeMismatchError') {
          missing = true
          break
        }
        throw error
      }
    }
    if (missing) continue

    const found = Object.fromEntries(await Promise.all(names.map(async name => [name, await probeEntry(dir, `${name}.json`)])))
    const present = names.filter(name => found[name].state !== 'missing')
    if (!present.length) continue

    const label = folderLabel(root, subpath)
    const notFile = names.find(name => found[name].state === 'not-file')
    if (notFile) {
      return { status: 'invalid', label, reason: `${notFile}.json is a folder, not a file.` }
    }
    if (present.length < names.length) {
      const [has] = present
      const [lacks] = names.filter(name => name !== has)
      return { status: 'partial', label, present: has, missing: lacks }
    }

    const handles = Object.fromEntries(names.map(name => [name, found[name].handle]))
    const texts = Object.fromEntries(await Promise.all(names.map(async name => [name, await readText(handles[name])])))
    const reasons = names.map(name => validateGameFile(name, texts[name])).filter(Boolean)
    if (reasons.length) {
      return { status: 'foreign', label, reason: reasons.join(' ') }
    }
    return { status: 'existing', label, folder: createFolder(root, dir, subpath) }
  }

  let hasOtherFiles = false
  if (typeof root.entries === 'function') {
    for await (const _ of root.entries()) {
      hasOtherFiles = true
      break
    }
  }
  const label = folderLabel(root, [])
  return { status: 'plain', label, hasOtherFiles, folder: createPlainFolder(root, label) }
}

function createFolder(root, targetDir, subpath) {
  const label = folderLabel(root, subpath)

  async function readCurrent() {
    const handles = {}
    const texts = {}
    for (const name of names) {
      const probed = await probeEntry(targetDir, `${name}.json`)
      if (probed.state === 'missing') {
        throw new Error(`${name}.json is missing from ${label}. Use Files › Save As… to save a complete copy.`)
      }
      if (probed.state === 'not-file') {
        throw new Error(`${name}.json in ${label} is a folder, not a file.`)
      }
      handles[name] = probed.handle
      texts[name] = await readText(probed.handle)
    }
    return { handles, texts }
  }

  const folder = {
    label,
    allow: () => allowHandle(root),
    async isSame(other) {
      const otherDir = other && targetDirs.get(other)
      return !!otherDir && typeof targetDir.isSameEntry === 'function' && await targetDir.isSameEntry(otherDir)
    },
    async read() {
      return (await readCurrent()).texts
    },
    /**
     * Back up BOTH previous originals under `.ssa-backups/`, verify the backup, then replace only
     * the requested files while checking BOTH files (including the clean counterpart) for races.
     */
    async saveExisting(filesToWrite, expected) {
      const targets = names.filter(name => Object.hasOwn(filesToWrite, name))
      if (!targets.length) return { ok: true, written: [], backup: null }

      const initial = await readCurrent()
      const staleInitial = names.filter(name => initial.texts[name] !== expected[name])
      if (staleInitial.length) return { ok: false, stale: staleInitial, written: [], backup: null }

      const { backupsDir, snapName, snapDir } = await createBackupSnapshot(targetDir, initial.texts)

      const written = []
      const onDisk = { ...expected }
      // A failed original write can still leave a necessary, complete snapshot.
      // Apply the same bound to every retained generation, protecting this one.
      const finish = async result => {
        let pruneError = null
        try {
          await pruneBackups(backupsDir, snapName)
        } catch (error) {
          pruneError = error
        }
        return { ...result, written, backup: snapName, pruneError }
      }
      for (const name of targets) {
        let current
        try {
          current = await readCurrent()
        } catch (error) {
          if (!written.length) {
            try { await removeSnapshotFiles(backupsDir, snapName, snapDir) } catch {}
            throw error
          }
          return finish({ ok: false, error, failed: name })
        }
        const staleNow = names.filter(file => current.texts[file] !== onDisk[file])
        if (staleNow.length) {
          if (!written.length) {
            try { await removeSnapshotFiles(backupsDir, snapName, snapDir) } catch {}
            return { ok: false, stale: staleNow, written: [], backup: null }
          }
          return finish({ ok: false, stale: staleNow, failed: name })
        }

        try {
          await writeVerified(current.handles[name], name, filesToWrite[name])
        } catch (error) {
          return finish({ ok: false, error, failed: name })
        }
        written.push(name)
        onDisk[name] = filesToWrite[name]
      }

      return finish({ ok: true })
    },
  }
  targetDirs.set(folder, targetDir)
  return folder
}

function createPlainFolder(root, label) {
  return {
    label,
    allow: () => allowHandle(root),
    /** Create a complete `maps.json` + `story.json` pair in a plain folder without overwriting existing entries. */
    async saveNewPair(filesToWrite) {
      for (const name of names) {
        if (typeof filesToWrite[name] !== 'string') throw new Error(`Missing ${name}.json data to save.`)
      }
      const appeared = []
      for (const name of names) {
        if (await entryExists(root, `${name}.json`)) appeared.push(name)
      }
      if (appeared.length) return { ok: false, stale: appeared, written: [] }

      const written = []
      for (const name of names) {
        if (await entryExists(root, `${name}.json`)) {
          return { ok: false, stale: [name], failed: name, written }
        }
        try {
          const handle = await root.getFileHandle(`${name}.json`, { create: true })
          await writeVerified(handle, name, filesToWrite[name])
          written.push(name)
        } catch (error) {
          return { ok: false, error, failed: name, written }
        }
      }
      return { ok: true, written, folder: createFolder(root, root, []) }
    },
  }
}

export function download(name, text) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.download = `${name}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Keep repairable issues for the checks panel. Reject data the editor cannot even inspect. */
export function requireCheckable(files) {
  const fatal = findProblems(files).find(text => text.startsWith('The data could not be checked'))
  if (fatal) throw new Error(fatal)
}

/**
 * Restore a saved draft against the currently served project document.
 * Drafts with a remembered destination keep their own saved base and full working pair
 * (never mixing with served project files or persisting handles). Legacy drafts without
 * a destination layer edited files onto `projectDoc` and report stale project files.
 */
export function readDraft(projectDoc, draft) {
  if (!draft || typeof draft !== 'object') return null
  const saved = createDocument(draft.base)
  const edited = names.filter(name => {
    const file = readFile(JSON.stringify(draft.live?.[name]))
    if (file.name !== name) throw new Error(`${name}.json holds something else.`)
    return JSON.stringify(file.value) !== JSON.stringify(saved.live[name])
  })
  if (!edited.length) return null
  const roomId = typeof draft.roomId === 'string' ? draft.roomId : undefined
  const destination = typeof draft.destination === 'string' && draft.destination ? draft.destination : null
  const doc = destination ? saved : projectDoc
  if (destination) requireCheckable(saved.live) // Undo must also return to a usable pair.
  const changes = Object.fromEntries(edited.map(name => [name, draft.live[name]]))
  requireCheckable({ ...doc.live, ...changes })
  const changed = doc.edit('Restore unsaved work', live => Object.assign(live, changes), { roomId })
  if (!changed) return null
  const stale = destination ? [] : edited.filter(name => draft.base[name] !== projectDoc.base[name])
  return { doc, destination, roomId, stale }
}

/**
 * Plan how Save should handle an existing folder when reconnecting a recovered draft.
 * Same label alone is not identity after reload: any difference from `base` (including a clean
 * counterpart) is treated as a conflict rather than silently adopting or overwriting.
 */
export function planDraftReconnect(disk, base, { targetLabel, draftDestination }) {
  const sameLabel = !!draftDestination && draftDestination !== 'chosen folder' && targetLabel === draftDestination
  if (!sameLabel) return { action: 'save-as' }
  const changed = names.filter(name => disk[name] !== base[name])
  if (changed.length) return { action: 'conflict', changed }
  return { action: 'reconnect' }
}
