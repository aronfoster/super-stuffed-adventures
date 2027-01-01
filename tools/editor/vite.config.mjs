import { mergeConfig } from 'vite'
import base from '../../vite.config.ts'

// Saving writes to src/data. Without this, Vite would reload the page and lose the undo history.
export default mergeConfig(base, {
  cacheDir: 'node_modules/.vite-editor',
  server: { host: '127.0.0.1', open: '/tools/editor.html', hmr: false },
})
