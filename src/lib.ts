import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { chosen } from './scope.ts'
import type { Me } from '../server/github.ts'
import type { ExecView, Health, PrView, TicketView } from '../server/index.ts'
import type { Activity } from '../server/runner.ts'
import { reachable, reachableIn, serverHost, type Reach } from './hosts.ts'

export type { Activity, ExecView, Health, Me, PrView, TicketView }

// the role this page reads as (role.ts): what a request starts runs that role's commands
export const roleHeader = (): Record<string, string> => {
  const s = chosen() // this machine or the fleet, when picked in this tab (scope.ts); else the server's default
  try {
    const r = localStorage.getItem('role')
    return { ...(r && { 'x-concierge-role': r }), ...(s && { 'x-concierge-scope': s }) }
  } catch {
    return s ? { 'x-concierge-scope': s } : {}
  }
}
// What every page reads as it starts (the setup in short, your roles, what is held): asked for in one request, and
// each of those reads takes its answer from it the first time.
const BOOT = ['/setup?light=1', '/roles', '/repos/held'] // the quick ones: who you are and the version ask GitHub and git, and must not hold these back
let boot: Promise<Record<string, unknown>> | undefined
const booted = new Set<string>()
const fromBoot = (path: string): Promise<unknown> | undefined => {
  if (!BOOT.includes(path) || booted.has(path)) return undefined
  booted.add(path)
  boot ??= fetch('/api/boot', { headers: roleHeader() })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
  // not in it (an older server, or that read failed there): asked for on its own
  return boot.then((b) => (b && typeof b === 'object' && path in b ? b[path] : api(path)))
}

// the reads under way, numbered in the order they were asked: a page that waits to be shown whole (ui/Settled.tsx)
// knows by them that what it asked for when it opened is in
let readSeq = 0
const underWay = new Set<number>()
export const reads = {
  /** The number of the last read asked: one asked after it is "since" it. */
  mark: () => readSeq,
  /** Whether a read asked after `mark` is still under way. */
  pendingSince: (mark: number) => {
    for (const n of underWay) if (n > mark) return true
    return false
  },
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
// something said to an agent (a reply, a steer, an action, a hand-over): the open conversation is read again at once and
// once the run has had time to start, so it shows even when the live stream has dropped (it said "Sent" and nothing moved)
// Every click answers at once: the button a click came from is marked busy (data-busy: a spinner over its label, its
// width kept, no second click) from the write it starts until the server answers. One place, so no button is forgotten
// (most only showed a toast, seconds later). recipes.css draws it.
// ponytail: the first write a click starts in the same tick; one started after an await isn't marked
let clicked: HTMLElement | undefined
const from = (el: HTMLElement | null | undefined) => {
  clicked = el ?? undefined
  setTimeout(() => {
    clicked = undefined
  }, 0)
}
if (typeof document !== 'undefined') {
  document.addEventListener(
    'click',
    (e) => from((e.target as Element | null)?.closest?.('button, [role="button"]') as HTMLElement | null),
    true,
  )
  // the keyboard starts writes too, and not always through a click: Enter or Space on a button whose handler listens
  // for the key, and Enter in a field of a form (its submit button is the one to mark, the one a click would have hit)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      const el = (e.target as Element | null)?.closest?.('button, [role="button"]') as HTMLElement | null
      if (el) from(el)
    },
    true,
  )
  document.addEventListener(
    'submit',
    (e) => {
      const f = e.target as HTMLFormElement | null
      from(
        ((e as SubmitEvent).submitter as HTMLElement | null) ??
          f?.querySelector?.<HTMLElement>('button[type="submit"], button:not([type])'),
      )
    },
    true,
  )
}
const busy = (sent: Promise<unknown>) => {
  const el = clicked
  clicked = undefined
  // a Btn (data-act) shows its own state from its act, for as long as the whole act takes: not marked a second time here
  if (!el || el.dataset.busy || el.dataset.act) return
  // going somewhere is not doing something: a view in the rail, a tab, a row of a list. The write that happened to follow
  // the click (a view marked seen, a list asked to refresh) is not the click's, and the button spun for it
  if (
    el.closest('nav, [role="tablist"], [data-nav]') ||
    el.matches('[aria-current], [aria-selected], [role="tab"], [role="option"]')
  )
    return
  el.dataset.busy = getComputedStyle(el).position === 'static' ? 'rel' : '1'
  el.setAttribute('aria-busy', 'true')
  const since = Date.now(),
    done = () =>
      setTimeout(
        () => {
          delete el.dataset.busy
          el.removeAttribute('aria-busy')
        },
        Math.max(0, 250 - (Date.now() - since)),
      ) // long enough to be seen
  void sent.then(done, done)
}

const SAID =
  /^\/(prs\/[^/]+\/(reply|steer)|exec\/[^/]+\/(reply|steer)|exec\/tickets\/[^/]+\/(steer|actions|route)|exec\/action|handover\/new|discussions\/ask)(\?|$)/
export const api = (path: string, body?: unknown): Promise<any> => {
  if (body !== undefined) {
    const sent = ask(path, body)
    busy(sent)
    if (SAID.test(path))
      void sent.then(
        () => {
          for (const ms of [300, 4000]) setTimeout(() => dispatchEvent(new Event('feed-reread')), ms)
        },
        () => {},
      )
    return sent
  }
  const n = ++readSeq
  underWay.add(n)
  return ask(path).finally(() => {
    underWay.delete(n)
    dispatchEvent(new Event('api-read'))
  })
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ask = (path: string, body?: unknown, asIs = false): Promise<any> =>
  (body === undefined ? fromBoot(path) : undefined) ??
  fetch(
    `/api${path}`,
    body === undefined
      ? { headers: roleHeader() }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...roleHeader() },
          body: JSON.stringify(body),
        },
  ).then(async (r) => {
    // an answer that isn't JSON (a proxy's error page, a server that fell over) is said as it is, not as a parse error
    const text = await r.text()
    let json: any
    try {
      json = text ? JSON.parse(text) : {}
    } catch {
      throw new Error(r.ok ? `Unreadable answer from ${path}` : `${r.status} ${text.slice(0, 200) || r.statusText}`)
    }
    // the sentence to show, with the code and status to decide on (server: every refusal carries a code)
    // (body: the whole answer, for a refusal that says how things are now: a go for an older card comes back with the offer as it is)
    if (!r.ok)
      throw Object.assign(new Error(json.error ?? r.statusText), {
        code: json.code as string | undefined,
        status: r.status,
        body: json as Record<string, unknown>,
      })
    // a read never pays: when what it wants isn't worked out yet, the server says where to ask for it, and that is asked
    if (body === undefined && !asIs && json?.pending === true && typeof json.ask === 'string') return ask(json.ask, {})
    return json
  })
/** A refusal as `api` throws it: the sentence, and what the server said with it. */
export type ApiError = Error & { code?: string; status?: number; body?: Record<string, unknown> }
/** A read that never asks further: an answer that says "not worked out yet, ask here" (`pending`, `ask`) comes back as
 *  it is, for a page that offers the asking as a button (the dock's Next card: asking may cost a model call). */
export const peek = (path: string): Promise<any> => ask(path, undefined, true) // eslint-disable-line @typescript-eslint/no-explicit-any

export const enc = (id: string) => encodeURIComponent(id)

/** UI state that survives a reload: read from the URL query… */
export const param = (k: string): string | undefined => new URLSearchParams(location.search).get(k) ?? undefined
/** …and written back in place (no history entries). Empty clears it. */
export function setParam(k: string, v?: string | number | null) {
  const u = new URL(location.href)
  if (v == null || v === '') u.searchParams.delete(k)
  else u.searchParams.set(k, String(v))
  history.replaceState(history.state, '', u)
}

// the live stream, the lists it keeps and the feeds live in live.ts; re-exported for the callers that import them from here
export { prefetchFeed, useDeck, useFeedLoading, wholeFeed } from './live.ts'

/** One function for the component's whole life that always runs the newest `f`: a list's rows, memoized on their props,
 *  don't all draw again because the parent made a new closure (a click re-renders the two rows it changes, not 40). */
export function useStable<A extends unknown[], R>(f: (...a: A) => R): (...a: A) => R {
  const at = useRef(f)
  at.current = f
  return useCallback((...a: A) => at.current(...a), [])
}

// dates and times live in time.ts (date-fns); re-exported here for the callers that import them from lib
export { ago, duration } from './time.ts'

// One clock per pace for the whole page: every part that shows a relative time hears the same tick, together, from one
// timer (each had its own before, and the app's own redrew everything with it). It stops when nobody is listening.
type Clock = {
  now: number
  subs: Set<() => void>
  timer?: ReturnType<typeof setInterval>
  sub: (f: () => void) => () => void
  get: () => number
}
const clocks = new Map<number, Clock>()
const clockOf = (ms: number) => {
  let c = clocks.get(ms)
  if (!c) {
    const made: Clock = {
      now: Date.now(),
      subs: new Set(),
      sub: (f) => {
        if (!made.subs.size)
          made.timer = setInterval(() => {
            made.now = Date.now()
            for (const s of [...made.subs]) s()
          }, ms)
        made.subs.add(f)
        return () => {
          made.subs.delete(f)
          if (!made.subs.size) clearInterval(made.timer)
        }
      },
      get: () => made.now,
    }
    clocks.set(ms, (c = made))
  }
  return c
}
/** The time, told again every `ms`, so relative times stay fresh: only the part that asks is drawn again. */
export function useNow(ms = 15000) {
  const [born] = useState(Date.now) // never earlier than when this part was first drawn (the shared clock may be a tick behind)
  const c = clockOf(ms)
  return Math.max(useSyncExternalStore(c.sub, c.get), born)
}

// crit runs where the server does: the machine running Concierge, as reached from this page (it must listen
// there, CRIT_HOST). See hosts.ts, also for the localhost links agents print.
let reach: Reach | undefined
/** How this page reaches the server's machine, once /me said it (live.ts). */
export const knowReach = (r?: Reach) => {
  reach = r
}
// a review another machine ran has its crit there: that machine's tailnet address (several machines), else this server's
export const critUrl = (pr: PrView) =>
  pr.crit?.live && pr.crit.port
    ? `http://${pr.crit.host ?? serverHost(location.hostname, reach)}:${pr.crit.port}`
    : undefined
export const here = (url: string) => reachable(url, location.hostname, reach)
export const hereIn = (text: string) => reachableIn(text, location.hostname, reach)

export type Theme = 'system' | 'light' | 'dark'
/** The palettes (design/tokens.css): each tints the neutrals and sets how deep they go, in light and in dark. `swatch`
 *  is its look in a picker: page, card, tint, as [lightness, chroma, hue] for light and for dark. */
export const PALETTES = [
  {
    id: '',
    label: 'Concierge',
    hint: 'The default: a quiet violet grey',
    swatch: { h: 265, c: 0.013, d: 0.225, l: 0.975 },
  },
  {
    id: 'midnight',
    label: 'Midnight',
    hint: 'Deep blue-black, for late hours',
    swatch: { h: 262, c: 0.022, d: 0.175, l: 0.975 },
  },
  {
    id: 'paper',
    label: 'Paper',
    hint: 'Warm cream and sepia: for long reading',
    swatch: { h: 80, c: 0.02, d: 0.235, l: 0.965 },
  },
] as const
export type Palette = (typeof PALETTES)[number]['id']
// one saved before the list was cut to three falls back to the default
export const paletteNow = (): Palette => {
  try {
    const p = localStorage.getItem('palette') ?? ''
    return (PALETTES.some((x) => x.id === p) ? p : '') as Palette
  } catch {
    return ''
  }
}
export function setPalette(p: Palette) {
  const root = document.documentElement
  root.classList.add('theming')
  if (p) root.dataset.palette = p
  else delete root.dataset.palette
  try {
    localStorage.setItem('palette', p)
  } catch {
    /* private window */
  }
  setTimeout(() => root.classList.remove('theming'), 300)
}
if (paletteNow()) document.documentElement.dataset.palette = paletteNow() // before the first paint

/** Which design the desktop app wears: 'next' is the new shell (src/next) and the default; the earlier one stays behind a
 *  switch for now (Settings → Preferences, or ?design=old / ?design=next in the address). Per browser: only an explicit
 *  'old' keeps the earlier design. */
export type Design = 'next' | ''
export const designNow = (): Design => {
  try {
    return localStorage.getItem('design') === 'old' ? '' : 'next'
  } catch {
    return 'next'
  }
}
export function setDesign(d: Design) {
  try {
    localStorage.setItem('design', d ? 'next' : 'old')
  } catch {
    /* private window */
  }
  if (d) document.documentElement.dataset.design = d
  else delete document.documentElement.dataset.design
}
if (typeof location !== 'undefined') {
  // the address can set it, so the preview can be tried and left without finding the setting; the word then leaves the address
  const u = new URL(location.href),
    asked = u.searchParams.get('design')
  if (asked === 'next' || asked === 'old') {
    setDesign(asked === 'next' ? 'next' : '')
    u.searchParams.delete('design')
    history.replaceState(history.state, '', u)
  }
  if (designNow()) document.documentElement.dataset.design = designNow() // before the first paint
}

/** A grain over the whole app (index.css, "Textures"): the touch of film. */
export const TEXTURES = [
  { id: '', label: 'None', hint: 'Clean surfaces' },
  { id: 'grain', label: 'Grain', hint: 'Fine film grain, barely there' },
  { id: 'film', label: 'Film', hint: 'Coarser, warmer grain' },
] as const
export type Texture = (typeof TEXTURES)[number]['id']
export const textureNow = (): Texture => {
  try {
    const t = localStorage.getItem('texture') ?? ''
    return (TEXTURES.some((x) => x.id === t) ? t : '') as Texture
  } catch {
    return ''
  }
}
export function setTexture(t: Texture) {
  const root = document.documentElement
  if (t) root.dataset.texture = t
  else delete root.dataset.texture
  try {
    localStorage.setItem('texture', t)
  } catch {
    /* private window */
  }
}
if (textureNow()) document.documentElement.dataset.texture = textureNow() // before the first paint
const dark = matchMedia('(prefers-color-scheme: dark)')

/** Per-browser preference, so localStorage (guarded: it can throw in private windows). */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (localStorage.getItem('theme') as Theme) || 'system'
    } catch {
      return 'system'
    }
  })
  useEffect(() => {
    const apply = () =>
      document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && dark.matches))
    apply()
    try {
      localStorage.setItem('theme', theme)
    } catch {}
    if (theme !== 'system') return
    dark.addEventListener('change', apply)
    return () => dark.removeEventListener('change', apply)
  }, [theme])
  const change = (t: Theme) => {
    const root = document.documentElement
    root.classList.add('theming')
    setTheme(t)
    setTimeout(() => root.classList.remove('theming'), 300)
  }
  return [theme, change] as const
}

/** True while the page is in dark mode; follows theme switches live (the canvases need it as a prop). */
export function useIsDark() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const o = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')))
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => o.disconnect()
  }, [])
  return dark
}

/** React Flow's zoom controls, restyled to match the app's quiet rounded buttons in both themes. */
export const flowControls =
  '!m-3 !overflow-hidden !rounded-ctl !border-0 !shadow-sm ring-1 ring-line-strong ' +
  '[&_button]:!size-7 [&_button]:!border-zinc-100 [&_button]:!bg-white [&_button]:!text-zinc-500 [&_button:hover]:!bg-zinc-50 [&_button:hover]:!text-zinc-900 [&_button_svg]:!fill-current [&_button_svg]:!max-h-3 [&_button_svg]:!max-w-3 ' +
  'dark:[&_button]:!border-zinc-800 dark:[&_button]:!bg-zinc-900 dark:[&_button]:!text-zinc-400 dark:[&_button:hover]:!bg-zinc-800 dark:[&_button:hover]:!text-zinc-100'

/** True when a key press is going into a field (input, textarea, select, contenteditable): shortcuts must not take it. */
/** Motion asked to be reduced (the system's setting): scripted motion (a smooth scroll, a map gliding) is then a jump. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const smooth = (): ScrollBehavior => (calm() ? 'auto' : 'smooth')

/**
 * The key that sends, the same in every box you write to an agent in: Enter (Shift+Enter is a new line; ⌘/Ctrl+Enter
 * sends too). On a touch keyboard, which has no Shift+Enter, Enter is a new line and the button sends.
 */
export const sendKey = (e: {
  key: string
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
  nativeEvent?: { isComposing?: boolean }
}) =>
  e.key === 'Enter' &&
  !e.nativeEvent?.isComposing &&
  (e.metaKey || e.ctrlKey || (!e.shiftKey && !matchMedia('(pointer: coarse)').matches))

export const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  return (
    !!el &&
    (el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      el.isContentEditable)
  )
}

/** Resume on a server you are not sitting at: the server hands back the command; copy it (or show it). */
export const resumed =
  (ok: string, toast: (m: string, tone?: 'ok' | 'error') => void) => (r?: { opened?: boolean; command?: string }) => {
    if (!r?.command || r.opened) return toast(ok)
    navigator.clipboard?.writeText(r.command).then(
      () => toast('Copied the resume command. Run it in a terminal on the server (over SSH from here).'),
      () => toast(r.command!),
    ) ?? toast(r.command)
  }

/**
 * A ticket as its page shows it: the board carries only the start of its long texts (cut: its description, last comment
 * and the run's last words), so the page reads the rest once, when it opens. Until then, the start shows.
 */
export function useWholeTicket<T extends TicketView | undefined>(t: T): T {
  const [whole, setWhole] = useState<{ id: string; description: string; lastComment?: string; summary?: string }>()
  const id = t?.id,
    cut = !!t?.cut
  useEffect(() => {
    if (!id || !cut) return
    let on = true
    api(`/exec/tickets/${encodeURIComponent(id)}/text`).then(
      (x: { description: string; lastComment?: string; summary?: string }) => {
        if (on) setWhole({ id, ...x })
      },
      () => {},
    )
    return () => {
      on = false
    }
  }, [id, cut, t?.lastComment?.at, t?.run?.endedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!t || !t.cut || whole?.id !== t.id) return t
  return {
    ...t,
    description: whole.description,
    ...(t.lastComment &&
      whole.lastComment !== undefined && { lastComment: { ...t.lastComment, body: whole.lastComment } }),
    ...(t.run && whole.summary !== undefined && { run: { ...t.run, summary: whole.summary } }),
  }
}
