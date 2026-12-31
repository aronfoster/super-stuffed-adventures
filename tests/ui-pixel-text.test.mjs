import assert from 'node:assert/strict'
import test from 'node:test'
import { pixelRuns, titleWords } from '../src/ui/pixel-text.ts'

test('the title uses the last two words for emphasis, with plain text for unsupported glyphs', () => {
  assert.deepEqual(titleWords('The Island of Lotus Eaters'), { over: 'THE ISLAND OF', main: ['LOTUS', 'EATERS'] })
  assert.deepEqual(titleWords('Star Trail'), { over: '', main: ['STAR', 'TRAIL'] })
  assert.deepEqual(titleWords('Orbit'), { over: '', main: ['ORBIT'] })
  assert.equal(titleWords('Étoile'), null)
})

test('every glyph is ten even rows with a gap between letters', () => {
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!+-') {
    const { runs, width, height } = pixelRuns(letter)
    assert.ok(runs.length, letter)
    assert.ok(runs.every(run => run.x >= 0 && run.x + run.width <= width && run.y < height), letter)
  }
  assert.equal(pixelRuns('II').width, 15)
  assert.deepEqual(pixelRuns('i'), pixelRuns('I'))
})
