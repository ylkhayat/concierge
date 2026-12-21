// Slash commands in the composer: typing `/` lists what can be done here (the next step, every tool, the views),
// filtered as you type; ↑↓ to move, Enter to run, Esc to close. A command that pushes, posts or starts something on
// several asks for Enter a second time.
import { CornerDownLeft } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { api } from '../lib.ts'
import { useApi } from '../query.ts'

export type Command = {
  id: string
  label: string
  group: string // the heading it sits under: Next, Read, Tools…
  hint?: string
  /** what is typed for it, exactly ("/pr 104"); none: the slash and its name's first words */
  cmd?: string
  confirm?: boolean // asks for Enter a second time
  run: () => unknown
}

/** A command's name as typed after the slash: /smart-rebase. */
export const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/[:(].*$/, '')
    .replace(/#\d+/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .slice(0, 4)
    .join('-')
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim()

/** The menu's state for a composer's text: open while it starts with `/`; its key handler says whether it took the key. */
export function useSlash(commands: Command[] | undefined, text: string, clear: () => void) {
  const query = commands && /^\/\S*( \S*)*$/.test(text) && !text.includes('\n') ? norm(text.slice(1)) : null
  const items = useMemo(
    () =>
      query === null
        ? []
        : commands!.filter((c) => {
            const words = norm(`${c.cmd ?? ''} ${c.label} ${c.hint ?? ''}`).split(' ')
            return !query || query.split(' ').every((q) => words.some((w) => w.startsWith(q)))
          }),
    [commands, query],
  )
  const [at, setAt] = useState(0)
  const [armed, setArmed] = useState<string>()
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    setAt(0)
    setArmed(undefined)
    setClosed(false)
  }, [query])
  const open = query !== null && !closed

  const pick = (c: Command) => {
    if (c.confirm && armed !== c.id) return setArmed(c.id)
    setArmed(undefined)
    clear()
    void c.run()
  }
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open || !items.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
      setArmed(undefined)
      return true
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      pick(items[Math.min(at, items.length - 1)])
      return true
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      setClosed(true)
      return true
    }
    return false
  }
  // the menu floats in the page's top layer, anchored above the box (the box's own frame may be short and scroll, which
  // would cut it off): the box's wrapper takes `anchor` as its style
  const name = `--slash-${useId().replace(/[^\w-]/g, '')}`
  const menu = open ? (
    <Floating anchor={name}>
      <SlashMenu items={items} at={Math.min(at, items.length - 1)} armed={armed} onPick={pick} onHover={setAt} />
    </Floating>
  ) : null
  return { open, onKeyDown, menu, anchor: { anchorName: name } as CSSProperties }
}

/** In the top layer (a popover), above its anchor and as wide: shown while it is mounted. */
function Floating({ anchor, children }: { anchor: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    try {
      el?.showPopover()
    } catch {
      /* shown */
    }
    return () => {
      try {
        el?.hidePopover()
      } catch {
        /* gone */
      }
    }
  }, [])
  return (
    <div
      ref={ref}
      popover="manual"
      style={
        {
          positionAnchor: anchor,
          positionArea: 'top span-all',
          width: 'anchor-size(width)',
          inset: 'auto',
          margin: 0,
          marginBottom: 8,
          background: 'transparent',
          border: 0,
          padding: 0,
          overflow: 'visible',
        } as CSSProperties
      }
    >
      {children}
    </div>
  )
}

function SlashMenu({
  items,
  at,
  armed,
  onPick,
  onHover,
}: {
  items: Command[]
  at: number
  armed?: string
  onPick: (c: Command) => void
  onHover: (i: number) => void
}) {
  if (!items.length)
    return (
      <div className={FRAME}>
        <p className="slash-none px-2 py-1.5 text-meta text-fg-3">
          No command matches: Enter sends it as words, Esc closes.
        </p>
      </div>
    )
  // the row the keys are on stays in view (the list is as tall as a few rows, the rest is a scroll away)
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at])
  let last = ''
  const rows: ReactNode[] = []
  items.forEach((c, i) => {
    if (c.group !== last) {
      last = c.group
      rows.push(
        <li
          key={`g:${c.group}`}
          role="presentation"
          className="slash-head px-2 pb-0.5 pt-1.5 text-micro font-medium text-fg-4"
        >
          {c.group}
        </li>,
      )
    }
    const on = i === at
    rows.push(
      <li key={c.id} role="option" aria-selected={on}>
        {/* the pointer picks without taking focus from the box. One line a command: what you type, then what it does */}
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault()
            onPick(c)
          }}
          onMouseMove={() => on || onHover(i)}
          data-on={on ? '' : undefined}
          className={`slash-row flex w-full items-baseline gap-3 min-h-7 rounded-chip px-2 py-1 text-left ${on ? 'slash-on bg-hover' : ''}`}
        >
          <span className="slash-cmd w-44 shrink-0 truncate font-mono text-meta text-fg-1">
            {c.cmd ?? `/${slug(c.label)}`}
          </span>
          <span className="slash-say min-w-0 flex-1 truncate text-meta text-fg-3">{say(c)}</span>
          {armed === c.id ? (
            <span className="shrink-0 self-center rounded-chip bg-wait/15 px-1.5 text-micro font-semibold text-wait-text">
              Enter again to confirm
            </span>
          ) : (
            on && <CornerDownLeft aria-hidden className="size-3 shrink-0 self-center text-fg-4" />
          )}
        </button>
      </li>,
    )
  })
  return (
    <ul ref={list} role="listbox" aria-label="Commands" className={FRAME}>
      {rows}
    </ul>
  )
}
/** What a row says after its command: the hint, cut at a word, when the command already names itself; else the label
 *  too (a scope or a number tells two of the same command apart). */
const norm2 = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')
const cut = (t: string, n = 40) =>
  t.length <= n ? t : `${t.slice(0, t.lastIndexOf(' ', n - 1) > 12 ? t.lastIndexOf(' ', n - 1) : n - 1)}…`
export function say(c: Command): ReactNode {
  const own = norm2(c.cmd ?? `/${slug(c.label)}`) === norm2(c.label)
  if (own) return cut(c.hint ?? '')
  return (
    <>
      <span className="text-fg-2">{c.label}</span>
      {c.hint && ` · ${cut(c.hint)}`}
    </>
  )
}
const FRAME =
  'slash-list max-h-[min(264px,45vh)] overflow-y-auto overscroll-contain rounded-card bg-surface-1 p-1 shadow-[var(--e3)] ring-1 ring-line [pointer-events:auto]'

type ToolAction = {
  id: string
  group: string
  label: string
  hint: string
  confirm?: string
  missing?: string[]
  counts: Partial<Record<'this' | 'stack' | 'all', number>>
}

/** The tools of a PR or ticket (the same list as the Tools menu), as commands: one per scope that has something to do. */
export function useToolCommands(
  base: string,
  version: string,
  toast: (m: string, tone?: 'ok' | 'error') => void,
  noun: string,
): Command[] {
  const actions = useApi<ToolAction[]>(`${base}/actions?v=${encodeURIComponent(version)}`).data ?? []
  return actions
    .filter((a) => !a.missing?.length)
    .flatMap((a) =>
      (['this', 'stack', 'all'] as const)
        .filter((s) => a.counts[s])
        .map((s) => ({
          id: `tool:${a.id}:${s}`,
          group: a.group,
          confirm: !!a.confirm,
          label: s === 'this' ? a.label : `${a.label}: ${s === 'stack' ? 'the stack' : 'all'} (${a.counts[s]})`,
          hint:
            s === 'this'
              ? a.hint
              : `On ${s === 'stack' ? 'every PR in the stack' : `every ${noun} it fits`}. ${a.hint}`,
          run: () =>
            api(`${base}/actions`, { action: a.id, scope: s }).then(
              (r: { label: string; count: number }) =>
                toast(`${r.label}: ${r.count === 1 ? 'started' : `started on ${r.count}`}`),
              (e: Error) => toast(e.message, 'error'),
            ),
        })),
    )
}

// --- @ in the composer: name a ticket or PR to link it into this work (server: linkMentions) ------------------
type Candidate = { key: string; kind: 'pr' | 'ticket'; label: string; title: string; repo?: string }
/** The menu for an `@` being typed at the end of the box: the tickets on your board and the tracked PRs, filtered as
 *  you type; ↑↓ Enter picks (it becomes @AI-1500 or @#5201 in your words), Esc closes. Sent, the server links it. */
export function useMention(text: string, setText: (t: string) => void, repo?: string) {
  const m = /(^|\s)@([\w#/.-]*)$/.exec(text)
  const all = useApi<Candidate[]>(m ? '/works/candidates' : undefined, { staleTime: 120_000 }).data ?? []
  const q = m ? m[2].toLowerCase().replace(/^#/, '') : ''
  const items = m ? all.filter((c) => `${c.label} ${c.title}`.toLowerCase().includes(q)).slice(0, 8) : []
  const [at, setAt] = useState(0)
  const [closed, setClosed] = useState<string>()
  useEffect(() => {
    setAt(0)
  }, [q])
  const open = !!m && closed !== text
  const token = (c: Candidate) =>
    c.kind === 'ticket' ? c.label : c.repo && c.repo !== repo ? `${c.repo}${c.label}` : c.label
  const pick = (c: Candidate) => setText(`${text.slice(0, text.length - m![2].length - 1)}@${token(c)} `)
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open || !items.length)
      return !!open && e.key === 'Escape' ? (e.preventDefault(), setClosed(text), true) : false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
      return true
    }
    if ((e.key === 'Enter' && !e.metaKey && !e.ctrlKey) || e.key === 'Tab') {
      e.preventDefault()
      pick(items[Math.min(at, items.length - 1)])
      return true
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      setClosed(text)
      return true
    }
    return false
  }
  const name = `--mention-${useId().replace(/[^\w-]/g, '')}`
  const menu = open ? (
    <Floating anchor={name}>
      <ul role="listbox" aria-label="Link to this work" className={FRAME}>
        <li role="presentation" className="slash-head px-3 pb-1 pt-2.5 label text-fg-4">
          Link to this work
        </li>
        {!items.length && (
          <li role="presentation" className="slash-none px-3 py-1.5 text-meta text-fg-3">
            {q ? 'Nothing to link matches' : 'Nothing to link yet'}
          </li>
        )}
        {items.map((c, i) => (
          <li key={c.key} role="option" aria-selected={i === at}>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                pick(c)
              }}
              onMouseEnter={() => setAt(i)}
              data-on={i === at ? '' : undefined}
              className={`slash-row flex w-full items-center gap-3 rounded-ctl px-3 py-1.5 text-left ${i === at ? 'bg-hover' : ''}`}
            >
              <span
                className={`shrink-0 rounded-chip px-1.5 py-0.5 font-mono text-meta ${c.kind === 'ticket' ? 'bg-accent-soft text-accent-text' : 'bg-fill text-fg-2'}`}
              >
                {token(c)}
              </span>
              <span className="slash-cmd min-w-0 flex-1 truncate text-body text-fg-1">{c.title}</span>
              {i === at && <CornerDownLeft aria-hidden className="size-3.5 shrink-0 text-fg-4" />}
            </button>
          </li>
        ))}
      </ul>
    </Floating>
  ) : null
  return { open, onKeyDown, menu, anchor: { anchorName: name } as CSSProperties }
}
