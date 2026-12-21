// The app against the made-up API: npx vite --config dev/preview/vite.config.mjs (port 5199)
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { realpathSync } from 'node:fs'
const root = new URL('../..', import.meta.url).pathname
export default defineConfig({
  root,
  plugins: [react(), tailwindcss()],
  define: { __VERSION__: '"preview"' },
  // only the app's own page is scanned for dependencies: other .html under the root (dev pages, reports, a worktree's
  // copies) pull Node-only packages (npm-run-path → unicorn-magic) into the browser bundle and stop the optimizer
  optimizeDeps: { entries: ['index.html'] },
  server: {
    port: +(process.env.PREVIEW_PORT ?? 5199),
    strictPort: true,
    // node_modules may be a link (a worktree): its real folder is served too, or the font file is refused and every
    // capture draws a fallback face
    fs: { allow: [root, realpathSync(root + 'node_modules')] },
    proxy: {
      '/api': `http://127.0.0.1:${process.env.MOCK_PORT ?? 4799}`,
      '/mockServiceWorker.js': `http://127.0.0.1:${process.env.MOCK_PORT ?? 4799}`,
    },
  },
})
