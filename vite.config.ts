import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  // no SPA fallback: unknown paths are 404 like on GitHub Pages (tile probes and errors rely on it)
  appType: 'mpa',
  // maplibre-gl alone is ~1 MB minified: no point warning about it
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1500 },
  preview: { port: 4173, strictPort: true },
})
