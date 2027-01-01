// Sample party for the menu preview. It reproduces the walkthroughs in PLANNING.md.
// The numbers, gear and effects are illustrative. None of them belong to the game.
import { data as lotus } from '../src/data/index.ts'

const still = { hp: 0, mp: 0, attack: 0, magic: 0, defense: 0, speed: 0 }
const stats = (hp, mp, attack, magic, defense, speed) => ({ hp, mp, attack, magic, defense, speed })

const gems = [
  ['tide', 2, 6, 'Basic hits restore 1 MP.', 'A tiny wave laps against the glass.'],
  ['honey', 5, 2, 'The first basic hit restores 2 HP.', 'A drop of honey gleams inside.'],
  ['mist', 1, 8, 'Restores 2 MP when you defend.', 'Fog curls around the stone at dawn.'],
  ['fire', 5, 2, 'Basic hits burn foes for 2 HP per turn for 3 turns.', 'A little flame dances inside, even in the rain.'],
  ['spark', 4, 4, 'A basic attack can stun for 1 turn.', 'Tiny sparks tickle your paws.'],
  ['frost', 3, 8, 'Slows enemies for 1 turn on a basic hit.', 'A snowflake hangs in the center.'],
  ['jet', 6, 1, 'The first basic hit deals 2 extra damage.', 'As dark as the mouth of a cave.'],
  ['rose', 1, 10, 'Recover 2 HP when you defend.', 'The petals have never wilted.'],
  ['ember', 7, 0, 'The first basic hit burns for 1 turn.', 'A coal from an ever-burning fire.'],
  ['dawn', 3, 5, 'Recover 3 HP at the start of a battle.', 'Its edges catch the first light of day.'],
]
const ribbons = [
  ['star', 5, '', 'Silver stitches trace the stars.'],
  ['wind', 2, 'Blocks the first hit.', 'This knot never comes undone in a gale.'],
  ['moss', 4, 'Protects against poison.', 'It smells like the forest after rain.'],
  ['cloud', 3, 'Blocks sleep.', 'Soft as a cloud and twice as light.'],
  ['snow', 6, '', 'The silk stays cold all summer.'],
  ['lake', 4, 'Restores 2 HP after a battle.', 'A ripple runs through the weave.'],
]
const title = word => word[0].toUpperCase() + word.slice(1)
const gear = (kind, color, bonus, effect, description) => [`${color}_${kind}`, {
  name: `${title(color)} ${title(kind)}`, description, asset: `${kind}.${color}`, gear: { slot: kind, bonus, ...(effect && { effect }) },
}]

const skill = (name, cost, description, rest) => ({ name, cost, description, target: 'enemy', ...rest })
const skills = {
  thump: skill('Ear Thump', 3, 'A double bop with both ears.', { power: 1.45 }),
  breath: skill('Cozy Breath', 4, 'Restore 16 HP to Baba.', { target: 'self', heal: 16 }),
  whirl: skill('Hop Whirl', 5, 'Spin and hit every enemy.', { target: 'enemies', power: 1.2 }),
  chime: skill('Brave Chime', 6, 'A ringing leap lands a powerful hit.', { power: 1.85 }),
  sting: skill('Quick Sting', 2, 'A fast jab at one enemy.', { power: 1.2 }),
  honey: skill('Honey Drop', 4, 'Give a friend 12 HP.', { target: 'ally', heal: 12 }),
  beat: skill('Wing Beat', 5, 'A gust hits every enemy.', { target: 'enemies', power: 1.1 }),
  spark: skill('Spark', 3, 'A small burst of magic.', { power: 1.3 }),
}
const hero = (base, known, asset) => ({
  asset, base, growth: still, skills: known.map(id => ({ level: 1, skill: id })),
})

export const data = {
  ...lotus,
  title: 'Menu Preview',
  levels: [0, 30, 60, 100],
  slots: { gem: 'Gem', ribbon: 'Ribbon' },
  slotPlurals: { gem: 'Gems', ribbon: 'Ribbons' },
  skills: { ...lotus.skills, ...skills },
  heroes: {
    baba: hero(stats(56, 22, 19, 13, 10, 12), ['thump', 'breath', 'whirl', 'chime'], 'baba'),
    beebee: hero(stats(32, 14, 22, 12, 5, 19), ['sting', 'honey', 'beat'], 'beebee'),
    green_dragon: hero(stats(44, 30, 12, 24, 8, 9), ['spark'], 'green_dragon'),
  },
  items: {
    // Keep the story's items so every scene and shop still resolves. Drop its three gear slots.
    ...Object.fromEntries(Object.entries(lotus.items).map(([id, { gear: _, ...item }]) => [id, item])),
    healing_potion: { name: 'Healing Potion', description: 'Restores up to 18 HP to one hero.', price: 10, use: { hp: 18 } },
    mana_potion: { name: 'Mana Potion', description: 'Restores up to 10 MP to one hero.', price: 14, use: { mp: 10 } },
    sea_glass: { name: 'Sea Glass', description: "Pip buys these. He's saving up for a window.", price: 20, sell: 15, asset: 'glass' },
    ...Object.fromEntries(gems.map(([color, attack, mp, effect, note]) => gear('gem', color, { attack, mp }, effect, note))),
    ...Object.fromEntries(ribbons.map(([color, defense, effect, note]) => gear('ribbon', color, { defense }, effect, note))),
  },
}

const party = [
  { id: 'baba', xp: 78, hp: 42, mp: 19, gear: { gem: 'tide_gem', ribbon: 'star_ribbon' } },
  { id: 'beebee', xp: 69, hp: 7, mp: 13, gear: { gem: 'honey_gem', ribbon: 'wind_ribbon' } },
  { id: 'green_dragon', xp: 83, hp: 39, mp: 8, gear: { gem: 'mist_gem', ribbon: 'moss_ribbon' } },
]
const places = {
  harbor_cove: { x: 12, y: 8 }, lotus_village: { x: 11, y: 12 }, sunlit_meadow: { x: 18, y: 10 },
}
export const maps = Object.keys(places)

/** A fresh game state. `spares` false leaves nothing in Items but supplies and treasures. */
export function sampleState({ size = 3, map = 'lotus_village', battle = false, spares = true } = {}) {
  const worn = new Set(party.flatMap(hero => Object.values(hero.gear)))
  const at = { map, dir: 'down', ...places[map] }
  return {
    at, safe: { ...at }, gold: 1248, seed: 1, danger: 0, backdrop: null, battle: null, checkpoint: null, opened: [],
    flags: ['met_nori', 'learned_truth'], quests: { lotus_island: 9 },
    queue: battle ? [{ t: 'battle', encounter: 'practice_sparring' }] : [],
    bag: {
      healing_potion: 3, mana_potion: 2,
      ...(spares && Object.fromEntries(Object.entries(data.items).filter(([id, item]) => item.gear && !worn.has(id)).map(([id]) => [id, 1]))),
      sea_glass: 3,
    },
    party: party.slice(0, size).map(hero => ({ ...hero, level: 3, gear: { ...hero.gear } })),
  }
}
