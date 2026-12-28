// A component of the app as the HTML it draws, for a test: node reads no JSX, so vite loads it (as it does for the
// page) and React draws it once, with no browser. Effects do not run and nothing is asked of a server: what a page
// has read is given to it by path (`reads`; what the event stream says, by its name: `live/alerts`). Enough to say which controls a state shows; how they look is `pnpm verify:ui`.
import { createRequire } from 'node:module'
import type { ComponentType } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { createServer } from 'vite'

// React asks each store for a value of its own when it draws with no browser. The app is only ever drawn in one, so its
// stores name none: the one they have is given. Set before anything imports React by name, which is why the rest of
// what draws is imported in `drawer`.
const React = createRequire(import.meta.url)('react') as typeof import('react')
const { createElement, useSyncExternalStore } = React
Object.assign(React, {
  useSyncExternalStore: <T>(subscribe: (f: () => void) => () => void, get: () => T, server = get) =>
    useSyncExternalStore(subscribe, get, server),
})
// (what is drawn elsewhere on the page, a sheet over it, is drawn where it is written: here there is no elsewhere)
Object.assign(createRequire(import.meta.url)('react-dom'), { createPortal: (children: unknown) => children })

/** The few parts of a browser the app's modules read as they load. */
function standIn() {
  const nothing = () => {}
  const node = () => ({
    style: { setProperty: nothing },
    dataset: {},
    classList: { add: nothing, remove: nothing, toggle: nothing, contains: () => false },
    setAttribute: nothing,
    getAttribute: () => null,
    appendChild: nothing,
  })
  const root = node()
  const kept = new Map<string, string>()
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  }
  const parts = {
    window: globalThis,
    localStorage: storage,
    sessionStorage: storage,
    location: new URL('http://localhost/'),
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener: nothing,
    removeEventListener: nothing,
    getComputedStyle: () => ({ direction: 'ltr' }),
    matchMedia: () => ({ matches: false, addEventListener: nothing, removeEventListener: nothing }),
    document: {
      documentElement: root,
      head: root,
      body: root,
      addEventListener: nothing,
      removeEventListener: nothing,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementsByTagName: () => [root],
      createElement: node,
      createTextNode: node,
    },
  }
  for (const [name, value] of Object.entries(parts))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}

/** `file` (from the repository's root), loaded once: `draw` gives the HTML of one of its components, `close` ends it. */
export async function drawer(file: string) {
  standIn()
  const { renderToString } = await import('react-dom/server')
  const { QueryClientProvider } = await import('@tanstack/react-query')
  const vite = await createServer({
    configFile: false,
    root: new URL('../..', import.meta.url).pathname,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    define: { __VERSION__: '"test"' },
  })
  const page = await vite.ssrLoadModule(`/${file}`)
  const { queryClient } = (await vite.ssrLoadModule('/src/query.ts')) as { queryClient: QueryClient }
  return {
    page, // what the file exports, for a test of a function that lives beside a component
    /** another file, as the page itself has it: what a test changes there the page draws with */
    load: (other: string) => vite.ssrLoadModule(`/${other}`),
    draw(name: string, props: object, reads: Record<string, unknown> = {}) {
      queryClient.clear()
      for (const [path, data] of Object.entries(reads))
        queryClient.setQueryData(path.startsWith('/') ? [path] : path.split('/'), data)
      return renderToString(
        createElement(QueryClientProvider, { client: queryClient }, createElement(page[name] as ComponentType, props)),
      )
    },
    async close() {
      queryClient.clear()
      await vite.close()
    },
  }
}

/** The words of each button that can be pressed, in the order they are drawn. */
export const buttonsOf = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)]
    .filter(([, attrs]) => !/\sdisabled(=|\s|$)/.test(attrs))
    .map(([, , inside]) =>
      inside
        .replace(/<[^>]*>/g, '')
        .replace(/&amp;/g, '&')
        .trim(),
    )
