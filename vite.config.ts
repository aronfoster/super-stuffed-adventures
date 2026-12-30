import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: 'assets/files',
  build: { assetsInlineLimit: 0, license: { fileName: 'dependencies.md' } },
})
