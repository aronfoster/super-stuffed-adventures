import { AUTO, Game, Scale, Scene } from 'phaser'

// A small, static display test. No input, save data or game rules.
class TitlePreview extends Scene {
  create() {
    const sky = this.add.graphics()
    const block = (x: number, y: number, w: number, h: number, color: number) =>
      sky.fillStyle(color).fillRect(x, y, w, h)

    const bands = [0x161735, 0x21204a, 0x302961, 0x493575, 0x704381, 0xa8598a, 0xe58189, 0xffbc91]
    bands.forEach((color, i) => block(0, i * 18, 320, 18, color))

    // Fixed positions make screenshots comparable across devices.
    for (let i = 1; i <= 84; i++) {
      const x = (i * 113) % 320
      const y = (i * i * 31 + 11 * i) % 106
      if (i % 7 === 0) {
        block(x - 1, y, 3, 1, 0xffd485)
        block(x, y - 2, 1, 5, 0xffd485)
      }
      block(x, y, 1, 1, 0xfff2cf)
    }

    for (let x = 0; x < 320; x += 2) {
      const hill = Math.round(127 - 12 * Math.cos(x / 48) + 5 * Math.sin(x / 10))
      block(x, hill, 2, 180 - hill, 0x543369)
      const ridge = Math.round(146 - 16 * Math.cos(x / 52) + 4 * Math.cos(x / 13))
      block(x, ridge, 2, 180 - ridge, 0x2a214e)
    }

    for (const x of [6, 18, 34, 55, 66, 255, 268, 289, 301, 315]) {
      const y = 88 + (x * 17) % 24 + Math.round(Math.min(x, 320 - x) / 2)
      for (let i = 0; i < 4; i++) {
        const radius = 4 + i * 2
        for (let j = 0; j < radius; j++) {
          block(x - j, y + i * 7 + j * 2, j * 2 + 1, 2, 0x161735)
        }
      }
      block(x - 1, y + 28, 3, 50, 0x161735)
    }
    block(0, 159, 320, 21, 0x161735)

    const label = (text: string, y: number, size: number, color: string) =>
      this.add.text(160, y, text, {
        fontFamily: 'monospace', fontStyle: 'bold', fontSize: size, color,
        stroke: '#211938', strokeThickness: 4,
        shadow: { offsetY: 3, color: '#211938', fill: true, stroke: true },
      }).setOrigin(0.5)

    label('S U P E R', 31, 15, '#fff2cf')
    label('STUFFED', 63, 46, '#ffcb62')
    label('ADVENTURES', 100, 34, '#fff2cf')
    label('•  PREVIEW  •', 145, 11, '#ffcf98')
  }
}

new Game({
  type: AUTO,
  width: 320,
  height: 180,
  scale: { mode: Scale.FIT, parent: 'preview' },
  pixelArt: true,
  backgroundColor: '#161735',
  scene: TitlePreview,
})

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(error => {
    console.warn('Offline preview unavailable', error)
  })
}
