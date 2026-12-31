import { lotusArt } from '../src/art/lotus/index.ts'
import { data, storageKeys } from '../src/data/index.ts'
import { heroSkills } from '../src/engine/rules.ts'
import { launch } from '../src/launch.ts'
import { lotusState } from '../tests/helpers/lotus.mjs'

const form = document.querySelector('#setup form')
const { encounter, level, hp, mp } = form.elements
const item = form.elements.namedItem('item')
for (const [id, fight] of Object.entries(data.encounters)) {
  const enemies = fight.enemies.map(key => data.enemies[key].name).join(' + ')
  encounter.add(new Option(`${id.replaceAll('_', ' ')} — ${enemies}`, id))
}
for (const index of data.levels.keys()) level.add(new Option(index + 1, index + 1))
const slots = new Map()
for (const [slot, name] of Object.entries(data.slots)) {
  const label = document.createElement('label')
  const select = document.createElement('select')
  select.name = `gear.${slot}`
  select.add(new Option('None', ''))
  slots.set(slot, select)
  label.append(name, select)
  form.querySelector('#gear').append(label)
}
for (const [id, entry] of Object.entries(data.items)) {
  if (entry.use) item.add(new Option(entry.name, id))
  if (entry.gear) slots.get(entry.gear.slot).add(new Option(entry.name, id))
}

function loadout() {
  const gear = Object.create(null)
  for (const [slot, select] of slots) if (select.value) gear[slot] = select.value
  return { level: Number(level.value), gear }
}

function updateStats() {
  const [hero] = lotusState(loadout()).party
  for (const field of [hp, mp]) {
    field.max = hero[field.name]
    field.placeholder = `Full (${field.max})`
  }
  const skills = heroSkills(data, hero).map(id => data.skills[id].name)
  form.querySelector('#skills').textContent = `Skills: ${skills.join(', ')}`
}
for (const select of [level, ...slots.values()]) select.onchange = updateStats

// A new document gives every run its own renderer, event listeners and store.
form.addEventListener('submit', event => {
  event.preventDefault()
  const params = new URLSearchParams(new FormData(form))
  for (const field of [hp, mp]) if (field.value) params.set(field.name, field.valueAsNumber)
  for (const [key, value] of [...params]) if (!value) params.delete(key)
  if (level.selectedIndex === 0) params.delete('level')
  location.search = params.toString()
})
document.querySelector('#trial button').onclick = () => location.reload()
document.querySelector('#trial a').hash = location.hash

function readSetup(params) {
  const fields = new FormData(form)
  for (const key of params.keys()) {
    if (!fields.has(key) || params.getAll(key).length !== 1) {
      return 'Use only the setup fields, at most once each.'
    }
  }
  if (!params.has('encounter')) return 'Choose a valid encounter.'
  for (const select of form.querySelectorAll('select')) {
    if (!params.has(select.name)) continue
    select.value = params.get(select.name)
    if (!select.value) {
      select.selectedIndex = 0
      return `Invalid choice for ${select.name}.`
    }
  }
  updateStats()
  for (const field of [hp, mp]) {
    if (!params.has(field.name)) continue
    const raw = params.get(field.name)
    field.value = raw
    if (!/^\d+$/.test(raw) || !field.value || !field.validity.valid) {
      return `${field.name.toUpperCase()} must be a whole number from ${field.min} to ${field.max}.`
    }
  }
}

const params = new URLSearchParams(location.search)
const error = params.size && readSetup(params)
if (!params.size || error) {
  updateStats()
  document.querySelector('#setup').hidden = false
  if (error) {
    const alert = form.querySelector('[role=alert]')
    alert.textContent = error
    alert.hidden = false
  }
} else {
  document.querySelector('#trial').hidden = false
  const state = lotusState({
    ...loadout(), encounter: encounter.value, item: item.value,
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
