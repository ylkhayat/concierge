// Server state, cached: what the app reads once (a PR's explanation, its turns, the skills, Settings' pages) is kept,
// shared between the views that read it, and refreshed in the background, so going back to something shows it at
// once instead of a spinner. Live data (the PR list, the board, activity) still streams over /api/events, and its
// events mark the reads that depend on it as stale (useLiveInvalidation).
import { QueryClient, useQuery, type UseQueryOptions } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { api } from './lib.ts'
import { views, type View } from './act.ts'
import { names, touches } from './liveState.ts'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, // fresh for 30s: switching back and forth asks nothing
      gcTime: 15 * 60_000, // kept 15 minutes after the last view
      refetchOnWindowFocus: false, // live data comes over the event stream; a focus needn't ask again
      retry: 1,
    },
  },
})

/** A GET of the API, cached under its path. `enabled: false` (or no path) waits. */
export function useApi<T>(path: string | undefined, opts: Omit<UseQueryOptions<T>, 'queryKey' | 'queryFn'> = {}) {
  return useQuery<T>({
    queryKey: [path],
    queryFn: () => api(path!) as Promise<T>,
    enabled: !!path && (opts.enabled ?? true),
    ...opts,
  })
}

// live state (live.ts) is kept here too, under ['live', …]: the stream says it, nothing asks for it, and it is kept
// for as long as the page is. A feed is only ever added to, so it isn't compared line by line with the one before
queryClient.setQueryDefaults(['live'], { staleTime: Infinity, gcTime: Infinity })
queryClient.setQueryDefaults(['live', 'feed'], { structuralSharing: false })

const pathOf = (q: { queryKey: readonly unknown[] }) =>
  typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/') ? q.queryKey[0] : undefined

/** Mark the reads `said` names stale (refetched if on screen): after a change you made. See `names`. */
export const refresh = (said: string) =>
  queryClient.invalidateQueries({
    predicate: (q) => {
      const p = pathOf(q)
      return p !== undefined && names(said, p)
    },
  })

/** Put a known answer in the cache (a POST that returns the new state), so nothing waits for a refetch. */
export const remember = <T>(path: string, data: T) => queryClient.setQueryData([path], data)

/**
 * A write's answer carried the new state of some reads (`view`, act.ts): each is put in the cache at once, under its
 * path and under the same path with a query (a versioned read), so the page shows it in that same answer. A read
 * nobody made yet is remembered too, so opening it later asks nothing.
 */
export function applyViews(views: View[] | undefined) {
  for (const v of views ?? []) {
    if (!v || typeof v.path !== 'string') continue
    queryClient.setQueryData([v.path], v.data)
    queryClient.setQueriesData(
      { predicate: (q) => typeof q.queryKey[0] === 'string' && (q.queryKey[0] as string).startsWith(`${v.path}?`) },
      v.data,
    )
  }
}
views.apply = applyViews // useAct's answers land here (act.ts)

/**
 * Something changed (the server said so over /api/events, or one of the stream's own events implies it): each word is
 * an API path and names that read and the ones under it, or `=<path>` for that one read alone (`names`). The cached
 * reads it names are refetched if on screen, and the pages that read by hand (useLive) read again.
 */
// A thing said stale is read again at once, and then at most once more two seconds later however often it is said in
// between: a run's every step patches the list, and each patch named the same few reads (the machine's load, which the
// server answers by listing its processes) in every open tab.
const SPACING = 2000
const readAt = new Map<string, number>(),
  later = new Map<string, ReturnType<typeof setTimeout>>()
export function staleNow(prefixes: string[]) {
  const now = Date.now(),
    go: string[] = []
  for (const p of prefixes) {
    const since = now - (readAt.get(p) ?? 0)
    if (since >= SPACING) {
      readAt.set(p, now)
      go.push(p)
    } else if (!later.has(p))
      later.set(
        p,
        setTimeout(() => {
          later.delete(p)
          staleNow([p])
        }, SPACING - since),
      )
  }
  if (!go.length) return
  for (const p of go) void refresh(p)
  dispatchEvent(new CustomEvent('deck-stale', { detail: go }))
}
/**
 * Every read may have changed: the stream was down, and what the server said changed meanwhile is lost. The ones on
 * screen are read again now, the others when they are next shown.
 */
export function staleAll() {
  void queryClient.invalidateQueries({ predicate: (q) => pathOf(q) !== undefined })
  dispatchEvent(new CustomEvent('deck-stale', { detail: ['/', '/load'] })) // '/load' by name too: its reader looks for that very word (Load.tsx)
}
/**
 * Read now, and again whenever something under `prefixes` changes; a slow `fallback` read covers a change no event
 * names. A burst of changes is one read.
 */
export function useLive(prefixes: string[], read: () => unknown, fallback = 60_000) {
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const soon = () => {
      t ??= setTimeout(() => {
        t = undefined
        void read()
      }, 150)
    }
    void read()
    const on = (e: Event) => {
      if (touches((e as CustomEvent<string[]>).detail, prefixes)) soon()
    }
    addEventListener('deck-stale', on)
    const slow = setInterval(() => {
      if (document.visibilityState === 'visible') void read()
    }, fallback)
    return () => {
      removeEventListener('deck-stale', on)
      clearInterval(slow)
      if (t) clearTimeout(t)
    }
  }, [prefixes.join()])
}

/**
 * placeholderData that keeps showing what a read said last while its next version loads, only for the same thing
 * (`prefix`): switching to another PR shows its own loading, never the previous PR's answer for a moment.
 */
export const keepSame =
  (prefix: string) =>
  <T>(prev: T | undefined, q?: { queryKey: readonly unknown[] }) =>
    typeof q?.queryKey[0] === 'string' && q.queryKey[0].startsWith(prefix) ? prev : undefined
/** A PR's explanation, one read for Explain, Overview and the cards: versioned by its run and push, so a new one reads again. */
export const explainPath = (pr: {
  id: string
  headSha: string
  explain?: { state?: string; endedAt?: string; landed?: number }
}) =>
  `/prs/${encodeURIComponent(pr.id)}/explain?v=${pr.explain?.state ?? ''}:${pr.explain?.endedAt ?? ''}:${pr.headSha}:${pr.explain?.landed ?? ''}`

/** Read again when the server says `path` changed (while `on`): for a page that keeps its own answer. */
export function useStale(path: string, read: () => unknown, on = true) {
  const now = useRef(read)
  useEffect(() => {
    now.current = read
  })
  useEffect(() => {
    if (!on) return
    const said = (e: Event) => {
      if (touches((e as CustomEvent<string[]>).detail, [path])) void now.current()
    }
    addEventListener('deck-stale', said)
    return () => removeEventListener('deck-stale', said)
  }, [path, on])
}
