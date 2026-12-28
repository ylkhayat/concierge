// The demo build: pnpm demo:build -> docs/demo/app/ (the app, with the mock as its API; demo.html is its page, renamed index.html)
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
const here = (p) => new URL(p, import.meta.url).pathname
export default defineConfig({
  root: here('../..'),
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      // the mock reads Storybook captures with server/tokens.ts, which needs Node: the demo has none
      name: 'demo-no-tokens',
      load: (id) => (id.endsWith('/server/tokens.ts') ? 'export const booksIn = async () => []' : undefined),
    },
    {
      // the front desk's rules (who gets the words) quote a text for a model with the assistant's scrubber, which reads
      // this machine's home folder as it loads: the demo asks no model
      name: 'demo-no-scrub',
      load: (id) => (id.endsWith('/server/assistantSnapshot.ts') ? 'export const datum = (text) => text' : undefined),
    },
    {
      // the one fixture the mock reads from disk as it loads goes into the bundle
      name: 'demo-static-health',
      transform: (code, id) =>
        id.endsWith('/preview/mock.mjs')
          ? code.replace(
              "const healthMock = JSON.parse(readFileSync(new URL('./mock/skillHealth.json', import.meta.url), 'utf8'))",
              "import healthMock from './mock/skillHealth.json'",
            )
          : undefined,
    },
    {
      // what the server's own modules load only when they work (the store, the runs' logs) needs Node, and the mock uses
      // their pure parts alone: an empty module in the demo, so the server isn't bundled with it
      name: 'demo-no-lazy-server',
      resolveDynamicImport: (_, importer) => (importer?.includes('/server/') ? '\0lazy-server' : undefined),
      load: (id) => (id === '\0lazy-server' ? 'export {}' : undefined),
    },
    {
      // the mock's fixtures await a module at their top: a static import does the same in a bundle without the wait
      name: 'demo-static-card',
      transform: (code, id) =>
        id.endsWith('/preview/mock/cards.mjs')
          ? code.replace(
              "export const { cardOf } = await import('../../../server/card.ts')",
              "import { cardOf as card_ } from '../../../server/card.ts'\nexport const cardOf = card_",
            )
          : undefined,
    },
  ],
  define: { __VERSION__: '"preview"', 'process.env': 'globalThis.process.env' }, // (the mock reads its settings from process.env; env.mjs sets them)
  resolve: {
    alias: [
      { find: /^node:http$/, replacement: here('http.mjs') },
      { find: /^node:fs$/, replacement: here('fs.mjs') },
      { find: /^node:path$/, replacement: here('path.mjs') },
      { find: /^node:crypto$/, replacement: here('crypto.mjs') },
    ],
  },
  build: {
    outDir: here('../../docs/demo/app'),
    emptyOutDir: true,
    cssCodeSplit: false, // one stylesheet, linked from the page: no per-chunk CSS preload
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: { index: here('../../demo.html') } },
  },
})
