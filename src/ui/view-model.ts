// Plain helpers for turning engine views into words and choices. No DOM here.
import type { Beat, FighterView, HeroView, ItemView, Slot, Stats, Targeting } from '../engine/types.ts'

export const statNames: Record<keyof Stats, string> = {
  hp: 'Health', mp: 'Magic', attack: 'Attack', defense: 'Defense', speed: 'Speed',
}
export const slotNames: Record<Slot, string> = { hat: 'Hat', tool: 'Tool', charm: 'Charm' }

export function bonusText(bonus: Partial<Stats>): string {
  return (Object.entries(bonus) as [keyof Stats, number][])
    .filter(([, amount]) => amount)
    .map(([stat, amount]) => `${statNames[stat]} ${amount > 0 ? '+' : '−'}${Math.abs(amount)}`)
    .join(', ')
}

/** Everyone who may be tapped, or null when the move needs no choice. */
export function targetChoices(target: Targeting, fighters: FighterView[]): string[] | null {
  if (target === 'self' || target === 'enemies') return null
  const side = target === 'enemy' ? 'enemy' : 'hero'
  return fighters.filter(fighter => fighter.side === side && !fighter.ko).map(fighter => fighter.id)
}

/** Health and magic to show as a beat lands. Only targets have a new `hp`, but whoever acts may have spent magic. */
export function beatMeters(beat: Beat): Map<string, { hp?: number; mp: number }> {
  return new Map<string, { hp?: number; mp: number }>([
    [beat.actor, { mp: beat.actorMp }],
    ...beat.hits.map(hit => [hit.target, { hp: hit.hp, mp: hit.mpLeft }] as const),
  ])
}

/** Numbers that rise from someone who was hit or helped. Gains name their meter, so two at once stay clear. */
export function hitFloats(hit: Beat['hits'][number]): { kind: 'damage' | 'heal' | 'magic'; text: string }[] {
  return [
    ...(hit.damage !== undefined ? [{ kind: 'damage' as const, text: String(hit.damage) }] : []),
    ...(hit.heal ? [{ kind: 'heal' as const, text: `+${hit.heal} HP` }] : []),
    ...(hit.mp ? [{ kind: 'magic' as const, text: `+${hit.mp} MP` }] : []),
  ]
}

export function gearFor(bag: ItemView[], slot: Slot): ItemView[] {
  return bag.filter(item => item.slot === slot && item.count > 0)
}

/** Total experience as a fraction of the next level threshold, from 0 to 1. */
export function levelProgress(hero: Pick<HeroView, 'xp' | 'nextXp'>): number {
  return hero.nextXp ? Math.min(1, Math.max(0, hero.xp / hero.nextXp)) : 1
}

/** Long enough for a beginning reader. A tap moves on sooner. */
export function readingTime(text: string): number {
  return Math.min(4200, 1100 + text.length * 34)
}

/** Largest whole-number pixel scale that fits every sprite in the battlefield. */
export function spriteScale(space: { width: number; height: number }, need: { width: number; height: number }): number {
  return Math.max(1, Math.min(6, Math.floor(Math.min(space.width / need.width, space.height / need.height))))
}
