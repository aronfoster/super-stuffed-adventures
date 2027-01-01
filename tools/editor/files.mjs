/** Reading and writing the two data files: a chosen folder, or open and download. */
import { names } from './document.mjs'

export const canWriteFolders = 'showDirectoryPicker' in window

const readText = async handle => (await handle.getFile()).text()

/** Ask for the game checkout or its src/data folder. Throws AbortError if the person cancels. */
export async function chooseFolder() {
  const root = await window.showDirectoryPicker({ id: 'ssa-rooms', mode: 'readwrite' })
  for (const path of [[], ['src', 'data'], ['data']]) {
    try {
      let folder = root
      for (const part of path) folder = await folder.getDirectoryHandle(part)
      const handles = {}
      for (const name of names) handles[name] = await folder.getFileHandle(`${name}.json`)
      return createFolder(root, handles)
    } catch (error) {
      if (error.name !== 'NotFoundError' && error.name !== 'TypeMismatchError') throw error
    }
  }
  throw new Error('That folder has no maps.json and story.json. Choose the game folder or its src/data folder.')
}

function createFolder(root, handles) {
  return {
    async allow() {
      const mode = { mode: 'readwrite' }
      if (await root.queryPermission(mode) === 'granted') return
      if (await root.requestPermission(mode) !== 'granted') throw new Error('The browser was not allowed to write to the folder.')
    },
    async read() {
      return Object.fromEntries(await Promise.all(names.map(async name => [name, await readText(handles[name])])))
    },
    /** Replace a file only if it still holds `expected`. Returns false if something else changed it. */
    async write(name, text, expected) {
      if (await readText(handles[name]) !== expected) return false
      const stream = await handles[name].createWritable()
      await stream.write(text)
      await stream.close()
      if (await readText(handles[name]) !== text) throw new Error(`${name}.json did not save correctly.`)
      return true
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
