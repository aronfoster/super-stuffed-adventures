import type { GameState } from '../engine/types.ts'

/** Both earlier drafts used intro_done and ten stages. Keep their checkpoints
 * out of the two new playground stages, even mid-dialogue or before a fight. */
export function resumeStory(state: GameState) {
  const stage = state.quests.lotus_island
  if (stage === undefined || !state.flags.includes('intro_done')) return

  const flags = new Set(state.flags)
  flags.delete('intro_done')
  flags.add('ship_damaged')
  const progress = stage === 'done' ? 10 : stage
  if (progress >= 3) flags.add('met_nori')
  if (progress >= 5) flags.add('learned_truth')
  // A player who already collected the old quest item gets credit for the box.
  if (progress >= 7 || flags.has('got_star')) {
    state.opened.push('chest_legos')
    if (progress === 6) state.bag.legos = 1
  } else if (progress === 6) {
    state.quests.lotus_island = 5
  }
  if (progress >= 7) {
    for (const flag of ['bee_rescued', 'gym_fixed', 'trampoline_fixed', 'swings_fixed', 'playground_ready', 'grove_opened']) flags.add(flag)
    if (stage !== 'done') state.quests.lotus_island = stage + 2
  }
  if (progress >= 8) flags.add('briar_cleared')
  if (progress >= 9) flags.add('lotus_defeated')
  if (stage === 'done') flags.add('sailed_home')
  flags.delete('got_star')
  state.flags = [...flags]

  // Never resume the old script. Preserve pending rewards and the battle
  // checkpoint; the gate and boss still need their post-victory steps.
  state.backdrop = null
  state.queue = state.queue.filter(step => step.t === 'give' || step.t === 'battle' || step.t === 'card')
  for (const step of state.queue) {
    if (step.t === 'card' && step.card.kind === 'found' && step.card.items.patchwork_star) {
      delete step.card.items.patchwork_star
      step.card.items.legos = 1
    }
  }
  const battle = state.queue.find(step => step.t === 'battle')
  if (battle?.encounter === 'story_clinging_briar') state.queue.push({ t: 'flag', flag: 'briar_cleared' })
  if (battle?.encounter === 'boss_great_lotus') {
    state.queue.push({ t: 'flag', flag: 'lotus_defeated' }, { t: 'run', scene: 'scene_grove_resolution' })
  }
}
