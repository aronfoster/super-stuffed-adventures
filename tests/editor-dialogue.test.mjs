import assert from 'node:assert/strict'
import test from 'node:test'
import { checkData } from '../src/engine/check.ts'
import {
  CHARACTERS,
  TEXT_LIMITS,
  checkLineText,
  extractDialogueIndex,
  insertSayStep,
  isValidSpeaker,
  moveSayStep,
  removeSayStep,
  resolveStep,
  resolveStepList,
  searchDialogueIndex,
  updateChoiceOption,
  updateStepSpeaker,
  updateStepText,
} from '../tools/editor/dialogue.mjs'

function syntheticState() {
  return {
    roomId: 'dock_yard',
    maps: {
      dock_yard: {
        name: 'Sunny Dock',
        tiles: ['.....', '.....', '.....'],
        legend: { '.': { asset: 'tile.grass' } },
        entities: [
          { id: 'exit_north', x: 2, y: 0, solid: false, touch: [{ steps: [{ t: 'travel', to: { map: 'hill_top', x: 2, y: 2, dir: 'up' } }] }] },
          { id: 'chest_tools', name: 'Tool Chest', x: 0, y: 1, asset: 'chest.closed', chest: { items: { rope: 1 }, opened: 'chest.open' } },
          {
            id: 'npc_captain', name: 'Captain Maple', x: 2, y: 1, asset: 'baba',
            use: [
              {
                when: { flags: ['bell_rung'] },
                steps: [{ t: 'say', who: 'baba', text: 'The harbor bell sounds cheerful!' }, { t: 'run', scene: 'scene_sail_away' }],
              },
              {
                steps: [
                  { t: 'say', who: 'baba', text: 'Ready to check the ropes?' },
                  {
                    t: 'choice', who: 'baba', text: 'Which chore first?',
                    options: [
                      { text: 'Ring the bell', steps: [{ t: 'flag', flag: 'bell_rung', autosave: true }, { t: 'say', text: 'Clang! A bright chime echoes.' }] },
                      { text: 'Wait a moment', steps: [] },
                    ],
                  },
                ],
              },
            ],
          },
          { id: 'trigger_echo', name: 'Echo Tile', x: 4, y: 1, solid: false, touch: [{ steps: [{ t: 'say', text: 'Boards creak softly.' }] }] },
        ],
      },
      hill_top: {
        name: 'Windy Hill',
        tiles: ['.....', '.....', '.....'],
        legend: { '.': { asset: 'tile.grass' } },
        entities: [{
          id: 'prop_beacon', name: 'Hill Beacon', x: 2, y: 1, asset: 'prop.sign',
          use: [{ steps: [{ t: 'say', who: 'beebee', text: 'Look how far you can see!' }, { t: 'run', scene: 'scene_beacon_check' }] }],
        }],
      },
    },
    story: {
      quests: {},
      scenes: {
        scene_sail_away: [
          { t: 'backdrop', asset: 'backdrop.opening' },
          { t: 'say', text: 'The sails catch a warm breeze.' },
          { t: 'pause' },
          {
            t: 'if', when: { flags: ['bell_rung'] },
            then: [{ t: 'say', who: 'baba', text: 'Everyone heard the bell!' }],
            else: [{ t: 'say', who: 'green_dragon', text: 'Quiet launch today.' }],
          },
          { t: 'run', scene: 'scene_beacon_check' },
          { t: 'card', card: { kind: 'note', text: 'Chapter complete.' } },
        ],
        scene_beacon_check: [
          { t: 'say', who: 'green_dragon', text: 'The beacon is steady.' },
          { t: 'flag', flag: 'beacon_seen' },
        ],
      },
    },
  }
}

function asGameData({ maps, story }) {
  return {
    version: 1, title: 'Synthetic Test',
    start: { at: { map: 'dock_yard', x: 1, y: 1, dir: 'down' }, party: ['baba'], gold: 0 },
    levels: [0, 10], characters: CHARACTERS,
    heroes: { baba: { asset: 'baba', base: { hp: 20, mp: 10, attack: 5, defense: 3, speed: 4 }, growth: { hp: 5, mp: 2, attack: 2, defense: 1, speed: 1 }, skills: [] } },
    skills: {}, slots: { hat: 'Hat' }, items: { rope: { name: 'Rope', description: 'Sturdy twine.' } },
    enemies: {}, encounters: {}, shops: {}, quests: story.quests, scenes: story.scenes, maps,
  }
}

test('extracts room interactions, shared scenes, nested branches, callers, and search results', () => {
  const index = extractDialogueIndex(syntheticState())
  assert.deepEqual(index.roomEntries.map(e => e.entityId), ['npc_captain', 'trigger_echo'])
  assert.deepEqual(index.sceneEntries.map(e => e.sceneId), ['scene_sail_away', 'scene_beacon_check'])

  const sail = index.sceneEntries.find(e => e.sceneId === 'scene_sail_away')
  assert.equal(sail.sayCount, 3)
  assert.equal(sail.usedInCurrentRoom, true)
  assert.equal(index.sceneEntries.find(e => e.sceneId === 'scene_beacon_check').callers.length, 2)

  assert.deepEqual(searchDialogueIndex(index, 'ring the bell').roomEntries.map(e => e.entityId), ['npc_captain'])
  assert.deepEqual(searchDialogueIndex(index, 'quiet launch').sceneEntries.map(e => e.sceneId), ['scene_sail_away'])
  assert.deepEqual(searchDialogueIndex(index, 'how far you can see').otherRoomEntries.map(e => e.entityId), ['prop_beacon'])
})

test('updates, inserts, moves, and removes dialogue safely while preserving engine logic and checkData validity', () => {
  const state = syntheticState()
  const hillBefore = structuredClone(state.maps.hill_top)

  const branch1 = { root: { kind: 'entity', roomId: 'dock_yard', entityId: 'npc_captain', trigger: 'use', branchIndex: 1 }, trail: [] }
  const opt0 = { root: branch1.root, trail: [{ kind: 'option', stepIndex: 1, optionIndex: 0 }] }
  const opt1 = { root: branch1.root, trail: [{ kind: 'option', stepIndex: 1, optionIndex: 1 }] }
  const sceneRoot = { root: { kind: 'scene', sceneId: 'scene_sail_away' }, trail: [] }
  const sceneElse = { root: sceneRoot.root, trail: [{ kind: 'else', stepIndex: 3 }] }
  const beaconRoot = { root: { kind: 'scene', sceneId: 'scene_beacon_check' }, trail: [] }

  assert.equal(updateStepText(state, { listPath: opt0, stepIndex: 1 }, 'Ding-dong! Everyone waves.'), true)
  assert.equal(updateStepSpeaker(state, { listPath: opt0, stepIndex: 1 }, 'beebee'), true)
  assert.equal(updateStepSpeaker(state, { listPath: opt0, stepIndex: 1 }, ''), true)
  assert.equal('who' in resolveStep(state, { listPath: opt0, stepIndex: 1 }), false, 'narration deletes who')

  assert.equal(updateStepText(state, { listPath: branch1, stepIndex: 1 }, 'What first?'), true)
  assert.equal(updateChoiceOption(state, { listPath: branch1, stepIndex: 1 }, 1, 'Hold on'), true)
  assert.equal(updateStepText(state, { listPath: sceneElse, stepIndex: 0 }, 'Calm launch.'), true)
  assert.equal(updateStepText(state, { listPath: sceneRoot, stepIndex: 5 }, 'Finished!'), true)

  assert.equal(insertSayStep(state, opt1, { who: 'baba', text: 'Take your time!' }), 0)
  assert.equal(insertSayStep(state, sceneRoot, { index: 2, who: 'baba', text: 'Here we go!' }), 2)
  assert.deepEqual(resolveStepList(state, opt1), [{ t: 'say', who: 'baba', text: 'Take your time!' }])

  // Move swaps only adjacent say steps and never crosses flags; remove deletes only say steps
  assert.equal(moveSayStep(state, { listPath: beaconRoot, stepIndex: 0 }, 1), false)
  assert.equal(insertSayStep(state, beaconRoot, { index: 1, who: 'baba', text: 'Look up!' }), 1)
  assert.equal(moveSayStep(state, { listPath: beaconRoot, stepIndex: 1 }, -1), true)
  assert.equal(state.story.scenes.scene_beacon_check[0].text, 'Look up!')
  assert.equal(removeSayStep(state, { listPath: beaconRoot, stepIndex: 2 }), false)
  assert.equal(removeSayStep(state, { listPath: beaconRoot, stepIndex: 0 }), true)

  // Preserved flags, conditions, backdrops, pauses, scene calls, and sibling room
  const cap = state.maps.dock_yard.entities.find(e => e.id === 'npc_captain')
  assert.deepEqual(cap.use[0].when, { flags: ['bell_rung'] })
  assert.deepEqual(cap.use[0].steps[1], { t: 'run', scene: 'scene_sail_away' })
  assert.deepEqual(cap.use[1].steps[1].options[0].steps[0], { t: 'flag', flag: 'bell_rung', autosave: true })
  assert.deepEqual(state.story.scenes.scene_sail_away[0], { t: 'backdrop', asset: 'backdrop.opening' })
  assert.deepEqual(state.story.scenes.scene_sail_away[4].when, { flags: ['bell_rung'] })
  assert.deepEqual(state.story.scenes.scene_beacon_check[1], { t: 'flag', flag: 'beacon_seen' })
  assert.deepEqual(state.maps.hill_top, hillBefore)

  assert.deepEqual(checkData(asGameData(state)), [])
})

test('matches actual game text limits and speaker validity rules from tests/data.test.mjs', () => {
  assert.deepEqual(TEXT_LIMITS, { say: 140, choice: 140, option: 60, note: 140 })
  assert.equal(checkLineText('Short line.', 'say').issues.length, 0)
  assert.equal(checkLineText('a'.repeat(140), 'say').issues.length, 0)
  assert.ok(checkLineText('a'.repeat(141), 'say').issues.length > 0)
  assert.equal(checkLineText('a'.repeat(60), 'option').issues.length, 0)
  assert.ok(checkLineText('a'.repeat(61), 'option').issues.length > 0)
  assert.ok(checkLineText('', 'say').issues.length > 0)
  assert.ok(checkLineText('Two\nlines', 'say').issues.length > 0)
  assert.ok(checkLineText('Dash — here', 'say').issues.length > 0)

  assert.equal(isValidSpeaker(undefined), true)
  assert.equal(isValidSpeaker(''), true)
  assert.equal(isValidSpeaker('baba'), true)
  assert.equal(isValidSpeaker('not_a_real_character'), false)
  assert.equal(isValidSpeaker('toString'), false)
})
