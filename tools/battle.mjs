import { lotusArt } from '../src/art/lotus/index.ts'
import { data, storageKeys } from '../src/data/index.ts'
import { launch } from '../src/launch.ts'
import { lotusState } from '../tests/helpers/lotus.mjs'

const form = document.querySelector('#setup form')
const { encounter, hp, mp } = form.elements
const item = form.elements.namedItem('item')
const hero = lotusState().party[0]
for (const [id, fight] of Object.entries(data.encounters)) {
  const enemies = fight.enemies.map(key => data.enemies[key].name).join(' + ')
  encounter.add(new Option(`${id.replaceAll('_', ' ')} — ${enemies}`, id))
}
for (const [id, entry] of Object.entries(data.items)) {
  if (entry.use) item.add(new Option(entry.name, id))
}
for (const field of [hp, mp]) {
  field.max = hero[field.name]
  field.placeholder = `Full (${field.max})`
}

// A new document gives every run its own renderer, event listeners and store.
form.addEventListener('submit', event => {
  event.preventDefault()
  const params = new URLSearchParams(new FormData(form))
  for (const field of [hp, mp, item]) if (!field.value) params.delete(field.name)
  location.search = params.toString()
})
document.querySelector('#trial button').onclick = () => location.reload()
document.querySelector('#trial a').hash = location.hash

function readSetup(params) {
  for (const key of params.keys()) {
    if (!['encounter', 'hp', 'mp', 'item'].includes(key) || params.getAll(key).length !== 1) {
      return 'Use encounter, hp, mp and item at most once each.'
    }
  }
  encounter.value = params.get('encounter') ?? ''
  if (!encounter.value) return 'Choose a valid encounter.'
  if (params.has('item')) {
    item.value = params.get('item')
    if (!item.value) return 'Choose a valid consumable.'
  }
  for (const field of [hp, mp]) {
    if (!params.has(field.name)) continue
    const raw = params.get(field.name)
    field.value = raw
    if (!/^\d+$/.test(raw) || !field.validity.valid) {
      return `${field.name.toUpperCase()} must be a whole number from ${field.min} to ${field.max}.`
    }
  }
}

const params = new URLSearchParams(location.search)
const error = params.size && readSetup(params)
if (!params.size || error) {
  document.querySelector('#setup').hidden = false
  if (error) {
    const alert = form.querySelector('[role=alert]')
    alert.textContent = error
    alert.hidden = false
  }
} else {
  document.querySelector('#trial').hidden = false
  const state = lotusState({
    encounter: encounter.value, item: item.value,
    hp: hp.value ? hp.valueAsNumber : undefined,
    mp: mp.value ? mp.valueAsNumber : undefined,
  })
  const memory = new Map()
  const storage = {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: key => memory.delete(key),
  }
  await launch({ data, art: lotusArt, storageKeys, storage: () => storage, state })
}
