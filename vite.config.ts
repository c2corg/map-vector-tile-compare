import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  // maplibre-gl alone is ~1 MB minified: no point warning about it
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1500 },
  preview: { port: 4173, strictPort: true },
})
