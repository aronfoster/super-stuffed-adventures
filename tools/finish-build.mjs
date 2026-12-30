import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const read = path => readFileSync(path, 'utf8')
writeFileSync('dist/credits.txt', [
  read('LICENSE'),
  read('assets/manifest.json'),
  read('dist/dependencies.md'),
  read('node_modules/eventemitter3/LICENSE'),
].join('\n'))

// Cache this small preview as a unit. Revisit the download size before adding voice packs.
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => entry.parentPath.slice('dist'.length) + '/' + entry.name)
  .sort()
const worker = read('src/offline.js')
const hash = createHash('sha256').update(worker).update(JSON.stringify(files))
for (const file of files) hash.update(readFileSync('dist' + file))

writeFileSync('dist/sw.js', [
  'const version = "' + hash.digest('hex') + '"',
  'const files = ' + JSON.stringify(files),
  worker,
].join('\n'))
