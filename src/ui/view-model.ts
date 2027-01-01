// Plain helpers for turning engine views into words and choices. No DOM here.
import type { Beat, FighterView, GameView, HeroView, ItemView, Slot, StatName, Stats, Targeting } from '../engine/types.ts'

/** HP and MP bonuses raise the maximum, so the names say so. Magic is a separate stat from MP. */
export const statNames: Record<StatName, string> = {
  hp: 'Max HP', mp: 'Max MP', attack: 'Attack', magic: 'Magic', defense: 'Defense', speed: 'Speed',
}

/** What a hero or a comparison shows, in reading order. A game may leave out Magic. */
export const statsOf = (stats: Stats): StatName[] =>
  (Object.keys(statNames) as StatName[]).filter(stat => stats[stat] !== undefined)

export function statHint(stat: StatName, stats: Stats): string {
  switch (stat) {
    case 'hp': return 'HP shows how much health is left. At zero HP, a hero is knocked out.'
    case 'mp': return 'Spend MP to use skills. A higher maximum lets you use more skills before resting.'
    case 'attack': return `Attack makes ${stats.magic === undefined ? 'hits and attack skills' : 'physical hits'} stronger. The enemy’s Defense also affects how much damage a hit deals.`
    case 'magic': return 'Magic makes magical attacks stronger. Using a spell spends MP. It leaves this stat unchanged.'
    case 'defense': return `Defense reduces damage from ${stats.magic === undefined ? 'every attack' : 'physical and magical attacks'}.`
    case 'speed': return 'Faster fighters take their turns earlier in the round.'
  }
}

/** A direction and a size, so neither depends on color. */
export const signed = (amount: number) =>
  amount > 0 ? `↑ +${amount}` : amount < 0 ? `↓ −${-amount}` : 'No change'

/** Maximums of zero belong to heroes without that resource, who are never short of it. */
export const isLow = (value: number, max: number) => max > 0 && value / max <= 0.25

/** One short line about how somebody is doing. */
export function condition({ hp, mp, stats }: Pick<HeroView, 'hp' | 'mp' | 'stats'>): { text: string; low: boolean } {
  if (hp <= 0) return { text: 'Knocked out', low: true }
  const low = [isLow(hp, stats.hp) && 'HP', isLow(mp, stats.mp) && 'MP'].filter(Boolean)
  return low.length ? { text: `Low ${low.join(' & ')}`, low: true } : { text: 'Ready', low: false }
}

/** Stats either piece of gear touches, even if they cancel out. */
export function comparedStats(before: Stats, worn: ItemView | null, next: ItemView | null): StatName[] {
  return gearStats.filter(stat => before[stat] !== undefined && (worn?.bonus[stat] || next?.bonus[stat]))
}

/** Supplies, one list for each gear slot, then everything else. */
export function itemCategories(view: Pick<GameView, 'slots' | 'slotPlurals'>): { id: string; slot: Slot | null; label: string }[] {
  return [
    { id: 'supply', slot: null, label: 'Supplies' },
    ...Object.keys(view.slots).map(slot => ({ id: `slot:${slot}`, slot, label: view.slotPlurals[slot] ?? view.slots[slot] })),
    { id: 'treasure', slot: null, label: 'Treasures' },
  ]
}

/** Gear leads with what it does in battle. */
const gearStats: StatName[] = ['attack', 'magic', 'defense', 'speed', 'hp', 'mp']

export function bonusText(bonus: Partial<Stats>): string {
  return gearStats
    .filter(stat => bonus[stat])
    .map(stat => `${statNames[stat]} ${bonus[stat]! > 0 ? '+' : '−'}${Math.abs(bonus[stat]!)}`)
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
