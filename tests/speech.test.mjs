import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNarrator } from '../src/speech.ts'

const local = { name: 'local', lang: 'en-US', localService: true }
const remote = { name: 'remote', lang: 'en-US', localService: false, default: true }

// A fake page and speech engine. Lines start and end only when a test says so.
function setup(t, voices = []) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const page = new EventTarget()
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const synth = Object.assign(new EventTarget(), {
    speaking: false,
    pending: false,
    lines: [],
    getVoices: () => voices,
    resume() {},
    speak(line) {
      this.lines.push(line)
      this.speaking = true
    },
    cancel() {
      this.speaking = false
      this.lines.at(-1).onerror({ error: 'interrupted' })
    },
  })
  Object.assign(globalThis, {
    window: globalThis,
    document: doc,
    speechSynthesis: synth,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text } },
    addEventListener: page.addEventListener.bind(page),
  })

  const states = []
  const narrator = createNarrator(state => states.push(state))
  const showPage = hidden => {
    doc.hidden = hidden
    doc.dispatchEvent(new Event('visibilitychange'))
    page.dispatchEvent(new Event(hidden ? 'pagehide' : 'pageshow'))
  }
  return {
    say: narrator.say,
    state: () => states.at(-1),
    texts: () => synth.lines.map(line => line.text),
    line: () => synth.lines.at(-1),
    end() {
      synth.speaking = false
      synth.lines.at(-1).onend()
    },
    setVoices(next) {
      voices = next
      synth.dispatchEvent(new Event('voiceschanged'))
    },
    hide: () => showPage(true),
    show: () => showPage(false),
    wait: ms => t.mock.timers.tick(ms),
  }
}

test('repeated prompts do not extend the search for a voice', t => {
  const s = setup(t)
  for (const text of ['one', 'two', 'three']) {
    s.wait(1000)
    s.say(text)
    assert.equal(s.state(), 'waiting')
  }
  s.wait(1000)
  assert.equal(s.state(), 'missing')
  s.say('four')
  s.setVoices([])
  assert.equal(s.state(), 'missing')
})

test('hiding and returning neither cancels nor restarts the search', t => {
  const s = setup(t)
  s.wait(1000)
  s.hide()
  s.wait(1000)
  s.show()
  assert.equal(s.state(), 'waiting')
  s.wait(2000)
  assert.equal(s.state(), 'missing')
  s.hide()
  s.show()
  assert.equal(s.state(), 'missing')
})

test('a late local voice speaks only the latest line, once', t => {
  const s = setup(t)
  s.say('old')
  s.wait(5000)
  s.say('new')
  s.setVoices([local])
  s.setVoices([local])
  assert.deepEqual(s.texts(), ['new'])
  s.line().onstart()
  assert.equal(s.state(), 'speaking')
  s.end()
  assert.equal(s.state(), 'ready')
})

test('remote and non-English voices are never used', t => {
  const s = setup(t, [remote, { ...local, lang: 'fr-FR' }])
  s.say('hello')
  s.wait(5000)
  assert.equal(s.state(), 'missing')
  assert.deepEqual(s.texts(), [])
  s.setVoices([remote, local])
  assert.equal(s.line().voice, local)
})

test('nothing is spoken while hidden, and an unheard line waits for the return', t => {
  const s = setup(t)
  s.say('old')
  s.hide()
  s.setVoices([local])
  s.say('new')
  s.wait(5000)
  assert.deepEqual(s.texts(), [])
  s.show()
  assert.deepEqual(s.texts(), ['new'])
})

test('a voice that appeared without an event is found on return', t => {
  const voices = []
  const s = setup(t, voices)
  s.wait(5000)
  s.hide()
  voices.push(local)
  s.show()
  assert.equal(s.state(), 'ready')
})

test('a new line replaces the current one, and hiding cuts speech off', t => {
  const s = setup(t, [local])
  s.say('one')
  s.line().onstart()
  s.say('two')
  s.say('three')
  s.wait(80)
  assert.deepEqual(s.texts(), ['one', 'three'])
  s.line().onstart()
  s.hide()
  assert.equal(s.state(), 'ready')
  s.show()
  s.wait(20000)
  assert.deepEqual(s.texts(), ['one', 'three'])
  assert.equal(s.state(), 'ready')
})
