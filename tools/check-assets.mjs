import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

function files(root, prefix = '') {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const path = prefix + entry.name
    assert(!entry.name.startsWith('.'), 'Hidden asset: ' + path)
    if (entry.isDirectory()) return files(join(root, entry.name), path + '/')
    assert(entry.isFile(), 'Expected a regular asset file: ' + path)
    return [path]
  })
}

const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8'))
const paths = manifest.map(record => {
  for (const field of ['path', 'creator', 'source', 'license', 'evidence', 'credit']) {
    assert(typeof record[field] === 'string' && record[field].trim(),
      'Missing ' + field + ' for ' + (record.path || 'unnamed asset'))
  }
  return record.path
})

// Compare sorted lists so duplicate records and missing files both fail.
assert.deepEqual(paths.sort(), files('assets/files').sort(),
  'Each file in assets/files needs exactly one record in assets/manifest.json')
