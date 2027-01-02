/** Quarter turns clockwise: a side from north, a corner from northwest. */
export type Turn = 0 | 1 | 2 | 3
export interface EdgePiece {
  shape: 'side' | 'inner' | 'outer'
  turn: Turn
  edge: string
  /** Sides only: an outer corner takes the place of this end, seen with the side turned to north. */
  trimStart?: boolean
  trimEnd?: boolean
}

const directions = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const
const turns = [0, 1, 2, 3] as const

/**
 * The border pieces one tile needs, from its eight neighbors. Knows nothing about art or walking.
 *
 * A side has an edge where that neighbor does. An inner corner marks a neighbor that only touches diagonally.
 * An outer corner joins two sides with the same edge. Two different edges meet without a corner piece.
 */
export function resolveEdges(edgeAt: (dx: number, dy: number) => string | null): EdgePiece[] {
  const sides = directions.map(([dx, dy]) => edgeAt(dx, dy))
  const joins = (turn: number) => sides[turn] !== null && sides[turn] === sides[(turn + 3) % 4]
  const pieces: EdgePiece[] = []
  const corners: EdgePiece[] = []
  for (const turn of turns) {
    const previous = (turn + 3) % 4
    const edge = sides[turn]
    if (edge !== null) {
      pieces.push({ shape: 'side', turn, edge, ...(joins(turn) && { trimStart: true }), ...(joins((turn + 1) % 4) && { trimEnd: true }) })
      if (joins(turn)) corners.push({ shape: 'outer', turn, edge })
    } else if (sides[previous] === null) {
      const inner = edgeAt(directions[turn][0] + directions[previous][0], directions[turn][1] + directions[previous][1])
      if (inner !== null) pieces.push({ shape: 'inner', turn, edge: inner })
    }
  }
  return [...pieces, ...corners]
}
