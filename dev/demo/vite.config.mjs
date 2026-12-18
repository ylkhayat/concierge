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
