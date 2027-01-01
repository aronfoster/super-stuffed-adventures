import { DIRECTIONS, type GameData, type GameState, type Point, type Route } from './types.ts';
import { canStep, covers, distanceTo, holds, present, tappable } from './rules.ts';

interface Node {
  point: Point;
  cost: number;
  remaining: number;
  previous?: Node;
}

/** A* to a tile, or to the nearest reachable side of a tappable footprint. */
export function findRoute(data: GameData, s: GameState, x: number, y: number): Route | null {
  const map = data.maps[s.at.map];
  const entities = present(map, s);
  const target = entities.find((e) => tappable(e, s) && covers(e, x, y));
  const goal = target ?? { x, y };
  // Interactions still require edge contact. A diagonal alone leaves a gap.
  const estimate = (p: Point) => Math.max(0, distanceTo(goal, p.x, p.y) - (target ? 1 : 0));
  // Never leave the map by accident on the way somewhere else.
  const exits = entities.filter((e) => e.touch?.find((b) => holds(b.when, s))?.steps.some((step) => step.t === 'travel'));

  const start: Point = { x: s.at.x, y: s.at.y };
  const key = (p: Point) => `${p.x},${p.y}`;
  const best = new Map([[key(start), 0]]);
  const open: Node[] = [{ point: start, cost: 0, remaining: estimate(start) }];
  while (open.length) {
    // Small maps. Break ties toward the goal so walks continue in a straight line.
    open.sort((a, b) => (b.cost + b.remaining) - (a.cost + a.remaining) || b.remaining - a.remaining);
    const here = open.pop()!;
    if (here.cost !== best.get(key(here.point))) continue;
    if (here.remaining === 0) {
      const steps: Point[] = [];
      for (let node = here; node.previous; node = node.previous) steps.unshift(node.point);
      return target ? { steps, interact: target.id } : { steps };
    }
    for (const { dx, dy } of DIRECTIONS) {
      const next = { x: here.point.x + dx, y: here.point.y + dy };
      const cost = here.cost + (dx && dy ? Math.SQRT2 : 1);
      if (cost >= (best.get(key(next)) ?? Infinity) || !canStep(map, s, here.point, next.x, next.y)) continue;
      if ((target || next.x !== x || next.y !== y) && exits.some((e) => covers(e, next.x, next.y))) continue;
      best.set(key(next), cost);
      open.push({ point: next, cost, remaining: estimate(next), previous: here });
    }
  }
  return null;
}
