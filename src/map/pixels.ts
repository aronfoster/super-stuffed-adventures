// Integer scanlines keep curves crisp at tablet scale.
export function pixels(width: number, height = width) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = false
  function box(color: string, x: number, y: number, w = 1, h = 1) {
    ctx.fillStyle = color
    ctx.fillRect(Math.round(x), Math.round(y), w, h)
  }
  function oval(color: string, x: number, y: number, rx: number, ry = rx) {
    for (let i = -ry; i <= ry; i++) {
      const span = Math.round(rx * Math.sqrt(1 - (i / (ry + 0.25)) ** 2))
      box(color, x - span, y + i, 2 * span + 1)
    }
  }
  function line(color: string, x: number, y: number, u: number, v: number, size = 1) {
    const n = Math.max(1, Math.abs(x - u), Math.abs(y - v))
    for (let i = 0; i <= n; i++) box(color, x + (u - x) * i / n, y + (v - y) * i / n, size, size)
  }
  return { canvas, ctx, box, oval, line }
}

export type Pixels = ReturnType<typeof pixels>

export function noise(x: number, y: number) {
  let n = Math.imul(x + 53, 374761393) + Math.imul(y + 79, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return (n ^ (n >>> 16)) >>> 0
}
