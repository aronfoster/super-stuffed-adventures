// Spoken guidance from voices installed on this device. A remote or default voice is never used.
export type VoiceState = 'ready' | 'waiting' | 'speaking' | 'missing' | 'failed'

const patience = 4000

export function createNarrator(onState: (state: VoiceState) => void) {
  const synth = window.speechSynthesis
  const supported = Boolean(synth && window.SpeechSynthesisUtterance)
  let state: VoiceState | undefined
  let searching = true // voices can arrive late, but the search has one deadline per page
  let away = document.hidden
  let wanted: string | undefined // the latest line, until it is heard
  let turn = 0 // events from replaced lines carry an older turn
  let timer = 0 // for the current line only
  let current: SpeechSynthesisUtterance | undefined // some browsers drop events for unreferenced lines

  const show = (next: VoiceState) => {
    if (next !== state) onState(state = next)
  }

  const after = (delay: number, action: () => void) => {
    clearTimeout(timer)
    timer = window.setTimeout(action, delay)
  }

  function localVoice() {
    const voices = synth.getVoices().filter(voice =>
      voice.localService === true && /^en([-_]|$)/i.test(voice.lang))
    return voices.find(voice => voice.default) ?? voices[0]
  }

  function silence() {
    turn++
    clearTimeout(timer)
    current = undefined
    if (synth.speaking || synth.pending) synth.cancel()
  }

  // Matches the state to the voices present now, then speaks a line still waiting to be heard.
  function refresh() {
    const voice = localVoice()
    if (!voice) {
      silence()
      return show(searching ? 'waiting' : 'missing')
    }
    if (state !== 'speaking' && state !== 'failed') show('ready')
    if (wanted && !current && !away) start(wanted, voice)
  }

  function start(text: string, voice: SpeechSynthesisVoice) {
    const mine = ++turn
    const line = current = new SpeechSynthesisUtterance(text)
    line.voice = voice
    line.lang = voice.lang.replace('_', '-')
    line.rate = 0.9
    const finish = (result: VoiceState) => {
      if (mine !== turn) return
      silence()
      wanted = undefined
      show(result)
    }
    line.onstart = () => {
      if (mine !== turn) return
      wanted = undefined
      show('speaking')
      // A stuck engine must not leave the button claiming to speak.
      after(6000 + text.length * 200, () => finish('failed'))
    }
    line.onend = () => finish('ready')
    line.onerror = () => finish('failed')
    after(patience, () => finish('failed'))
    try {
      synth.resume()
      synth.speak(line)
    } catch {
      finish('failed')
    }
  }

  function say(text: string) {
    if (!supported) return
    const interrupted = synth.speaking || synth.pending
    silence()
    wanted = text
    // Chrome can lose a line queued in the same tick as a cancel.
    if (interrupted) after(80, refresh)
    else refresh()
  }

  function leave() {
    away = true
    silence()
    if (state === 'speaking') show('ready')
  }

  function comeBack() {
    away = document.hidden
    if (!away) refresh()
  }

  if (!supported) show('missing')
  else {
    refresh()
    window.setTimeout(() => {
      searching = false
      refresh()
    }, patience)
    synth.addEventListener?.('voiceschanged', refresh)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', comeBack)
    document.addEventListener('visibilitychange', () => document.hidden ? leave() : comeBack())
  }

  return { say, speaking: () => state === 'speaking' }
}
