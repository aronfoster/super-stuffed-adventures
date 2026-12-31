// Plain helpers for turning engine views into words and choices. No DOM here.
import type { FighterView, HeroView, ItemView, Slot, Stats, Targeting } from '../engine/types.ts'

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
