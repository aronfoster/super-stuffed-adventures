import { DIRECTIONS, type GameData, type GameState, type Point, type Route, type RoutePreference } from './types.ts';
import { canStep, covers, distanceTo, holds, present, stepCost, tappable, terrainRate } from './rules.ts';

interface Node {
  point: Point;
  cost: number;
  remaining: number;
  previous?: Node;
}

/** A* to a tile, or to the cheapest reachable side of a tappable footprint. */
export function findRoute(data: GameData, s: GameState, x: number, y: number, preference: RoutePreference): Route | null {
  const map = data.maps[s.at.map];
  const entities = present(map, s);
  const target = entities.find((e) => tappable(e, s) && covers(e, x, y));
  const goal = target ?? { x, y };
  // Bound the remaining cost even if every step is on a road. Interactions require edge contact.
  const cheapest = preference === 'roads' ? Math.min(...Object.values(map.legend).map(tile => tile.rate ?? 1)) : 1;
  const estimate = (p: Point) => cheapest * Math.max(0, distanceTo(goal, p.x, p.y) - (target ? 1 : 0));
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
      if (!canStep(map, s, here.point, next.x, next.y)) continue;
      const rate = preference === 'roads' ? terrainRate(map, next.x, next.y) : 1;
      const cost = here.cost + stepCost(dx, dy, rate);
      if (cost >= (best.get(key(next)) ?? Infinity)) continue;
      if ((target || next.x !== x || next.y !== y) && exits.some((e) => covers(e, next.x, next.y))) continue;
      best.set(key(next), cost);
      open.push({ point: next, cost, remaining: estimate(next), previous: here });
    }
  }
  return null;
}
