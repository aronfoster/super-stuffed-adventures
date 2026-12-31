import type { GameData, GameState, Point, Route } from './types.ts';
import { covers, holds, present, tappable, walkable, within } from './rules.ts';

const NEIGHBOURS = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Shortest walk to a tile, or to a tile beside something tappable. */
export function findRoute(data: GameData, s: GameState, x: number, y: number): Route | null {
  const map = data.maps[s.at.map];
  const entities = present(map, s);
  const target = entities.find((e) => tappable(e, s) && covers(e, x, y));
  const arrived = (p: Point) => (target ? within(target, p.x, p.y) : p.x === x && p.y === y);
  // Never leave the map by accident on the way somewhere else.
  const exits = entities.filter((e) => e.touch?.find((b) => holds(b.when, s))?.steps.some((step) => step.t === 'travel'));

  const start: Point = { x: s.at.x, y: s.at.y };
  const key = (p: Point) => `${p.x},${p.y}`;
  const from = new Map<string, Point | null>([[key(start), null]]);
  const open = [start];
  for (const here of open) {
    if (arrived(here)) {
      const steps: Point[] = [];
      for (let p: Point | null | undefined = here; p && p !== start; p = from.get(key(p))) steps.unshift(p);
      return target ? { steps, interact: target.id } : { steps };
    }
    for (const [dx, dy] of NEIGHBOURS) {
      const next = { x: here.x + dx, y: here.y + dy };
      if (from.has(key(next)) || !walkable(map, s, next.x, next.y)) continue;
      if (exits.some((e) => covers(e, next.x, next.y)) && (target || !arrived(next))) continue;
      from.set(key(next), here);
      open.push(next);
    }
  }
  return null;
}
