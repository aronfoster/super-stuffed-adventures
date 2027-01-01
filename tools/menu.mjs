// Plays the real engine and menu with a sample party of one to three heroes.
import { lotusArt } from '../src/art/lotus/index.ts'
import { launch } from '../src/launch.ts'
import { memoryStorage } from './memory-storage.mjs'
import { itemIcon } from './menu-art.mjs'
import { data, maps, sampleState } from './menu-data.mjs'

const form = document.querySelector('#preview')
const { party, map, mode, spares } = form.elements
for (const id of maps) map.add(new Option(data.maps[id].name, id))
map.value = 'lotus_village'

const params = new URLSearchParams(location.search)
for (const select of [party, map, mode, spares]) {
  const value = params.get(select.name)
  if ([...select.options].some(option => option.value === value)) select.value = value
}
// A new document gives every choice its own renderer, event listeners and saves.
form.addEventListener('change', () => { location.search = new URLSearchParams(new FormData(form)).toString() })
form.querySelector('button').onclick = () => location.reload()

const storage = memoryStorage()
await launch({
  data, art: { ...lotusArt, getItemIcon: itemIcon },
  storageKeys: { save: 'menu-preview.save', settings: 'menu-preview.settings' }, storage: () => storage,
  state: sampleState({ size: Number(party.value), map: map.value, battle: mode.value === 'battle', spares: spares.value === 'yes' }),
})
