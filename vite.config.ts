import { defineConfig } from 'vite'

export default defineConfig({
  base: '/soarfpv/',
  build: {
    outDir: 'dist/client',
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 750,
  },
})
